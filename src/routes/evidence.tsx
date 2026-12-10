import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { VerificationIntegrityBadge } from "@/components/verification-integrity-badge";
import { ProofPassportShareModal } from "@/components/proof-passport-share-modal";
import { GitHubProofImporter } from "@/components/github-proof-importer";
import { Button } from "@/components/ui/button";
import {
  getAuthenticatedProfile,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import {
  getStudent,
  getRecords,
  getVerificationDepthTier,
  getVerificationLayers,
  getVerificationMethodLabel,
  type VerificationLayerKey,
  type VerificationRecord,
  type Student,
} from "@/lib/skillbridge-store";

export const Route = createFileRoute("/evidence")({
  head: () => ({
    meta: [
      { title: "Verified skill evidence — SkillBridge AI" },
      {
        name: "description",
        content: "Your authenticated verified skills and evidence records.",
      },
      { property: "og:title", content: "Verified skill evidence — SkillBridge AI" },
      {
        property: "og:description",
        content: "View the verified skills tied to your authenticated account.",
      },
    ],
  }),
  component: EvidencePage,
});

function verificationAgeInDays(timestamp: string): number | null {
  const verifiedAt = new Date(timestamp).getTime();
  if (!Number.isFinite(verifiedAt)) return null;
  return Math.max(0, Math.floor((Date.now() - verifiedAt) / 86_400_000));
}

function EvidencePage() {
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "verified" | "needs-review">("all");

  useEffect(() => {
    let active = true;

    void (async () => {
      const [profileResult, recordsResult] = await Promise.allSettled([
        getAuthenticatedProfile(),
        getAuthenticatedVerificationRecords(),
      ]);
      const localRecords = getRecords();
      const profileError = profileResult.status === "rejected" ? profileResult.reason : null;
      const recordsError = recordsResult.status === "rejected" ? recordsResult.reason : null;
      const remoteRecords = recordsResult.status === "fulfilled" ? recordsResult.value : null;
      const useLocalRecords =
        remoteRecords === null || (remoteRecords.length === 0 && localRecords.length > 0);
      const nextRecords = useLocalRecords ? localRecords : (remoteRecords ?? []);
      const profileStudent =
        profileResult.status === "fulfilled" ? profileResult.value.student : null;

      if (profileError) {
        console.error("Could not load the authenticated evidence profile.", profileError);
      }
      if (recordsError) {
        console.error("Could not load remote verification records.", recordsError);
      }

      if (!active) return;
      setStudent(profileStudent ?? (useLocalRecords ? getStudent() : null));
      setRecords(nextRecords);

      if (recordsError && localRecords.length === 0) {
        setLoadError("Your evidence records could not be loaded. Please try again later.");
      } else if (useLocalRecords && localRecords.length > 0 && (recordsError || profileError)) {
        setLoadNotice("Showing locally saved evidence while remote account data is unavailable.");
      } else if (profileError && !profileStudent) {
        setLoadNotice("Profile details are unavailable; your evidence records are still shown.");
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, []);

  const verifiedCount = records.filter((record) => record.outcome === "verified").length;
  const reviewCount = records.length - verifiedCount;
  const visibleRecords = records.filter((record) => {
    if (filter === "verified") return record.outcome === "verified";
    if (filter === "needs-review") return record.outcome !== "verified";
    return true;
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent />
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Evidence ledger / verified work
              </p>
              <div>
                <h1 className="editorial-display">Verified skill evidence</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                  Inspect the proof and assessment behind each skill.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {verifiedCount} verified
              </span>
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {reviewCount} to review
              </span>
              <Button asChild className="rounded-full">
                <Link to="/verify" search={{ skill: undefined }}>
                  Verify a skill
                </Link>
              </Button>
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <GitHubProofImporter
          onImported={(importedRecords) => {
            setRecords((current) => {
              const importedIds = new Set(importedRecords.map((record) => record.id));
              return [
                ...importedRecords,
                ...current.filter((record) => !importedIds.has(record.id)),
              ];
            });
          }}
        />

        <section
          aria-label="Filter evidence records"
          className="glass-panel flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 p-4"
        >
          <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Show
          </span>
          {(
            [
              ["all", "All", records.length],
              ["verified", "Verified", verifiedCount],
              ["needs-review", "Needs review", reviewCount],
            ] as const
          ).map(([value, label, count]) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={filter === value ? "default" : "outline"}
              className="rounded-full transition-transform hover:-translate-y-0.5"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label} <span className="ml-1 tabular-nums">{count}</span>
            </Button>
          ))}
        </section>

        {loadNotice ? (
          <p
            role="status"
            className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:text-amber-100"
          >
            {loadNotice}
          </p>
        ) : null}

        {loading ? (
          <div className="glass-card rounded-2xl border border-dashed p-5 text-sm text-muted-foreground sm:p-6">
            Loading your verified evidence…
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="glass-card rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive sm:p-6"
          >
            {loadError}
          </div>
        ) : records.length === 0 ? (
          <div className="glass-card rounded-2xl border border-dashed p-5 text-sm text-muted-foreground sm:p-6">
            No verified skill evidence is available yet for this account.
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className="glass-card rounded-2xl border border-dashed p-5 text-sm text-muted-foreground sm:p-6">
            No records match this filter.
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {visibleRecords.map((record) => {
              const layers = getVerificationLayers(record);
              const verifiedAge =
                record.outcome === "verified" ? verificationAgeInDays(record.timestamp) : null;
              const layerLabels: [VerificationLayerKey, string][] = [
                ["layer1_artifact", "Artifact"],
                ["layer2_assessment", "Timed Check"],
                ["layer3_scenario", "Scenario"],
              ];
              return (
                <article key={record.id} className="glass-card rounded-2xl border p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                        Verified skill
                      </p>
                      <h2 className="mt-1 font-display text-xl font-bold">{record.skillName}</h2>
                    </div>
                    <span
                      className={
                        record.outcome === "verified"
                          ? "rounded-full bg-success/15 px-2.5 py-1 text-xs font-medium text-success"
                          : "rounded-full bg-warning/15 px-2.5 py-1 text-xs font-medium text-warning-foreground"
                      }
                    >
                      {record.outcome === "verified"
                        ? "Verified"
                        : record.outcome === "partial"
                          ? "Partial"
                          : "Not verified"}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded-full border border-border px-2 py-0.5">
                      {getVerificationMethodLabel(record.method)}
                    </span>
                    <span>{new Date(record.timestamp).toLocaleDateString()}</span>
                    {record.outcome === "verified" &&
                      (verifiedAge !== null && verifiedAge <= 14 ? (
                        <span className="rounded-full border border-emerald-700/30 bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-950 dark:border-emerald-300/30 dark:bg-emerald-950 dark:text-emerald-100">
                          Fresh • Verified {verifiedAge}d ago
                        </span>
                      ) : (
                        <Link
                          to="/verify"
                          search={{ skill: record.skillName }}
                          className="rounded-full border border-amber-700/30 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-950 hover:underline dark:border-amber-300/30 dark:bg-amber-950 dark:text-amber-100"
                        >
                          Refresh Ready
                        </Link>
                      ))}
                    {record.evidenceUrl ? (
                      <a
                        href={record.evidenceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        View evidence <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>

                  <div className="mt-3">
                    <VerificationIntegrityBadge record={record} />
                  </div>
                  {record.method === "instructor-signoff" && (
                    <p
                      className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                        record.mentorConfirmed
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                      }`}
                    >
                      {record.mentorConfirmed
                        ? "Mentor sign-off confirmed"
                        : "Mentor sign-off pending"}
                    </p>
                  )}

                  <div aria-label="Verification layers" className="mt-3 flex flex-wrap gap-2">
                    {layerLabels.map(([key, label]) => {
                      const layer = layers[key];
                      return (
                        <span
                          key={key}
                          className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                            layer?.completed && layer.passed
                              ? "border-success/30 bg-success/10 text-success"
                              : "border-border bg-muted text-muted-foreground"
                          }`}
                        >
                          {label} ·{" "}
                          {layer?.completed && layer.passed
                            ? "Passed"
                            : layer?.skipped
                              ? "Skipped"
                              : "Not done"}
                        </span>
                      );
                    })}
                  </div>

                  <p className="mt-4 text-sm text-muted-foreground">{record.evidenceSummary}</p>
                  {record.reason ? <p className="mt-2 text-sm">{record.reason}</p> : null}

                  <details className="mt-4 rounded-xl border border-border/60 bg-background/40 p-3">
                    <summary className="cursor-pointer text-sm font-semibold">
                      Verification layer details · {getVerificationDepthTier(record)}
                    </summary>
                    <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
                      {layerLabels.map(([key, label]) => {
                        const layer = layers[key];
                        return (
                          <li key={key}>
                            <span className="font-semibold text-foreground">{label}:</span>{" "}
                            {layer?.summary ??
                              (layer?.completed && layer.passed
                                ? "Passed"
                                : layer?.skipped
                                  ? "Skipped"
                                  : "Not completed")}
                            {typeof layer?.score === "number" ? ` · ${layer.score}%` : ""}
                          </li>
                        );
                      })}
                    </ul>
                  </details>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      <span className="tabular-nums">
                        {record.signals.filter((signal) => signal.outcome === "pass").length}
                      </span>{" "}
                      checks passed
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {record.outcome === "verified" && (
                        <ProofPassportShareModal
                          student={student}
                          record={record}
                          records={records}
                          triggerLabel="Share Badge"
                        />
                      )}
                      <Link
                        to="/v/$token"
                        params={{ token: record.token }}
                        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                      >
                        View record
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / carry proof forward
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Put verified evidence on your resume.
              </h2>
              <p className="portal-secondary mt-2">
                Your resume brings verified skills and shareable records together.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/resume">
                Build your resume <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
