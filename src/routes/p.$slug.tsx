import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BadgeCheck, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { VerificationIntegrityBadge } from "@/components/verification-integrity-badge";
import { Button } from "@/components/ui/button";
import {
  getVerificationDepthTier,
  getVerificationLayers,
  type Skill,
} from "@/lib/skillbridge-store";
import { roleReadiness } from "@/lib/skillbridge-evidence";
import { getPublicProofPassportBySlug, type PublicProofPassport } from "@/lib/supabase/profile";
import type { VerificationRecord } from "@/lib/skillbridge-store";

export const Route = createFileRoute("/p/$slug")({
  head: () => ({
    meta: [
      { title: "Public Proof Passport — SkillBridge AI" },
      {
        name: "description",
        content: "A read-only passport of evidence-backed skills and verification depth.",
      },
    ],
  }),
  component: PublicProofPassportPage,
});

async function hashProofRecord(record: VerificationRecord): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser does not support SHA-256 proof fingerprints.");
  }
  const canonicalSnapshot = [
    "skillbridge-public-proof-v1",
    record.id,
    record.skillName,
    record.outcome,
    record.timestamp,
    getVerificationDepthTier(record),
  ].join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalSnapshot));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function layerLabels(record: VerificationRecord) {
  const layers = getVerificationLayers(record);
  return (
    [
      ["layer1_artifact", "Layer 1 Artifact"],
      ["layer2_assessment", "Layer 2 Timed Check"],
      ["layer3_scenario", "Layer 3 Scenario"],
    ] as const
  ).map(([key, label]) => ({
    label,
    passed: Boolean(layers[key]?.completed && layers[key]?.passed),
  }));
}

function readinessSkills(passport: PublicProofPassport): Skill[] {
  return passport.records.map((record) => ({
    id: record.id,
    name: record.skillName,
    status: "verified",
    source: "project",
    verificationMethod: record.method,
    lastVerifiedAt: record.timestamp,
    verificationRecordId: record.id,
  }));
}

function PublicProofPassportPage() {
  const { slug } = Route.useParams();
  const [passport, setPassport] = useState<PublicProofPassport | null>(null);
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hashError, setHashError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setHashError(null);
    setHashes({});
    void getPublicProofPassportBySlug(slug)
      .then(async (result) => {
        if (!active) return;
        if (!result) {
          setPassport(null);
          return;
        }
        setPassport(result);
        const fingerprintPairs = await Promise.all(
          result.records.map(async (record) => [record.id, await hashProofRecord(record)] as const),
        );
        if (active) setHashes(Object.fromEntries(fingerprintPairs));
      })
      .catch((cause) => {
        if (!active) return;
        setError(
          cause instanceof Error ? cause.message : "The public passport could not be loaded.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const readiness = useMemo(() => {
    if (!passport) return null;
    return roleReadiness(readinessSkills(passport), passport.targetRole ?? undefined);
  }, [passport]);
  const readinessScore = passport?.readinessScore ?? readiness?.pct ?? 0;

  useEffect(() => {
    if (!passport || !readiness) return;
    if (passport.records.length > 0 && Object.keys(hashes).length === 0 && !loading) {
      setHashError("Proof fingerprints could not be generated in this browser.");
    }
  }, [hashes, loading, passport, readiness]);

  return (
    <main className="min-h-screen bg-background">
      <header className="portal-obsidian relative isolate overflow-hidden border-b border-slate-800 px-5 py-5 sm:px-8">
        <div className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <BrandLogo className="shrink-0" />
          <Link to="/">
            <Button variant="outline" className="rounded-full">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> SkillBridge home
            </Button>
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
        {loading ? (
          <p role="status" className="glass-card rounded-2xl border p-6 text-muted-foreground">
            Loading public proof passport…
          </p>
        ) : error ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-destructive"
          >
            {error}
          </p>
        ) : !passport ? (
          <section className="glass-card rounded-2xl border p-8 text-center">
            <h1 className="font-display text-2xl font-bold">Passport not found</h1>
            <p className="mt-2 text-muted-foreground">
              This public proof link may be incorrect or no longer available.
            </p>
          </section>
        ) : (
          <>
            <section className="portal-obsidian portal-frame relative isolate overflow-hidden rounded-3xl border border-slate-800 p-6 sm:p-10">
              <div className="relative z-10 grid gap-8 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center">
                <div>
                  <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                    Public proof passport
                  </p>
                  <h1 className="editorial-display mt-3 text-slate-50">{passport.name}</h1>
                  <p className="mt-3 text-lg text-slate-300">
                    {passport.targetRole || "Career path not selected"}
                  </p>
                  <p className="portal-secondary mt-4 max-w-2xl">
                    Read-only, opt-in proof summaries. Private contact details, source files, and
                    raw assessment responses are not published.
                  </p>
                </div>
                <div className="rounded-2xl border border-cyan-900/70 bg-slate-950/60 p-5 text-center">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-300">
                    Career Readiness Score
                  </p>
                  <div
                    role="meter"
                    aria-label="Career readiness score"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={readinessScore}
                    className="mx-auto mt-4 grid h-28 w-28 place-items-center rounded-full border-[10px] border-cyan-400/80 bg-slate-900 text-3xl font-bold tabular-nums text-slate-50 shadow-[0_0_30px_rgba(34,211,238,0.18)]"
                  >
                    {readinessScore}%
                  </div>
                  <p className="mt-3 text-xs text-slate-300">
                    Based only on the verified skills shared here.
                  </p>
                </div>
              </div>
            </section>

            <div aria-hidden="true" className="editorial-crosshair">
              <span>+</span>
              <span>+</span>
              <span>+</span>
              <span>+</span>
            </div>

            <section aria-labelledby="passport-skills-title" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">
                    Verified evidence
                  </p>
                  <h2 id="passport-skills-title" className="mt-1 font-display text-2xl font-bold">
                    Skills proven with evidence
                  </h2>
                </div>
                <span className="glass-pill rounded-full px-3 py-1 text-xs font-semibold">
                  {passport.records.length} verified skill{passport.records.length === 1 ? "" : "s"}
                </span>
              </div>

              {passport.records.length === 0 ? (
                <div className="glass-card rounded-2xl border p-6 text-sm text-muted-foreground">
                  No verified skills have been shared on this passport yet.
                </div>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {passport.records.map((record) => (
                    <article key={record.id} className="glass-card rounded-2xl border p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
                            Verified skill
                          </p>
                          <h3 className="mt-1 font-display text-xl font-bold">
                            {record.skillName}
                          </h3>
                        </div>
                        <BadgeCheck
                          aria-hidden="true"
                          className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400"
                        />
                      </div>
                      <p className="mt-3 text-sm text-muted-foreground">{record.evidenceSummary}</p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <span className="glass-pill rounded-full px-2.5 py-1 text-xs font-semibold">
                          {getVerificationDepthTier(record)}
                        </span>
                        {record.mentorConfirmed && (
                          <span className="rounded-full border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                            Mentor sign-off confirmed
                          </span>
                        )}
                        {layerLabels(record).map((layer) => (
                          <span
                            key={layer.label}
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                              layer.passed
                                ? "border-emerald-600/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                                : "border-border bg-muted text-muted-foreground"
                            }`}
                          >
                            {layer.label} · {layer.passed ? "Passed" : "Not completed"}
                          </span>
                        ))}
                      </div>
                      <div className="mt-3">
                        <VerificationIntegrityBadge record={record} />
                      </div>
                      <div className="mt-4 border-t border-border/60 pt-4">
                        <p className="text-xs text-muted-foreground">
                          Verified {new Date(record.timestamp).toLocaleString()}
                        </p>
                        <p className="mt-2 text-xs font-semibold">Timestamped proof fingerprint</p>
                        <p className="mt-1 break-all rounded-lg bg-muted/60 p-2 font-mono text-[10px] text-muted-foreground">
                          {hashes[record.id] ??
                            (hashError ? "Fingerprint unavailable" : "Generating SHA-256…")}
                        </p>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          SHA-256 snapshot fingerprint; not a blockchain attestation.
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="editorial-crosshair flex items-center gap-3 text-sm text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              <p>This passport is a public view generated from skills the owner chose to share.</p>
            </section>
            {hashError && (
              <p role="status" className="text-xs text-warning-foreground">
                {hashError}
              </p>
            )}
          </>
        )}
      </div>
      <footer className="border-t border-border/60 px-4 py-6 text-center">
        <span className="glass-pill inline-flex rounded-full border border-border/70 px-3 py-1.5 font-mono text-[10px] font-semibold tracking-wide text-muted-foreground">
          Verified by SkillBridgeAI
        </span>
      </footer>
    </main>
  );
}
