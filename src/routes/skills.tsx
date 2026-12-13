import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, BookOpen, Hammer, Dumbbell, ArrowRight } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { Skill, Student } from "@/lib/skillbridge-store";
import { getAuthenticatedProfile, getAuthenticatedSkillProgress } from "@/lib/supabase/profile";
import { requirementsForRole, type Requirement } from "@/lib/skillbridge-roles";
import { VerificationBadge } from "@/components/verification-badge";
import { areJobSkillsEquivalent } from "@/lib/job-match";

export const Route = createFileRoute("/skills")({
  head: () => ({
    meta: [
      { title: "Skill gap — SkillBridge AI" },
      {
        name: "description",
        content:
          "See exactly which skills your target role expects, what you've already verified, and what to work on next.",
      },
      { property: "og:title", content: "Skill gap — SkillBridge AI" },
      {
        property: "og:description",
        content: "Compare your verified skills against what your target role actually asks for.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { role?: string; missing?: string } => ({
    ...(typeof search.role === "string" ? { role: search.role } : {}),
    ...(typeof search.missing === "string" ? { missing: search.missing } : {}),
  }),
  component: SkillGapPage,
});

const KIND_ICON = { course: BookOpen, project: Hammer, practice: Dumbbell } as const;

function matchStatus(req: Requirement, skills: Skill[]) {
  const found = skills.find((s) => areJobSkillsEquivalent(s.name, req.skill));
  if (!found) return { state: "missing" as const, skill: undefined };
  return {
    state:
      found.status === "verified"
        ? ("verified" as const)
        : found.status === "in-review"
          ? ("in-review" as const)
          : ("claimed" as const),
    skill: found,
  };
}

function SkillGapPage() {
  const search = useSearch({ from: "/skills" });
  const [skills, setSkills] = useState<Skill[]>([]);
  const [student, setStudent] = useState<Student | null>(null);

  useEffect(() => {
    void Promise.all([getAuthenticatedSkillProgress(), getAuthenticatedProfile()])
      .then(([authenticatedSkills, { student }]) => {
        setSkills(authenticatedSkills);
        setStudent(student);
      })
      .catch(() => {
        setSkills([]);
        setStudent(null);
      });
  }, []);

  const targetRole = search.role?.trim() || student?.targetRole;
  const requestedMissing = (search.missing ?? "")
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean);
  const reqs = requirementsForRole(targetRole);
  const rows = reqs.map((r) => ({ req: r, ...matchStatus(r, skills) }));
  const verifiedCount = rows.filter((r) => r.state === "verified").length;
  const pct = reqs.length ? Math.round((verifiedCount / reqs.length) * 100) : 0;
  const missing = rows.filter((r) => r.state !== "verified");
  const explicitRequirementMatches = (skill: string) =>
    reqs.some((req) => areJobSkillsEquivalent(req.skill, skill));
  const jobSpecificGaps = requestedMissing.filter((skill) => !explicitRequirementMatches(skill));

  return (
    <AppShell>
      <div className="space-y-7">
        <header className="page-intro relative isolate overflow-hidden border-b border-border/60 pb-6">
          <EditorialRibbonAccent />
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-3">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                Role readiness / your skill gap
              </p>
              <h1 className="editorial-display">Set your target role</h1>
              <p className="max-w-2xl leading-6 text-muted-foreground">
                Compare verified evidence with the skills your target role asks for.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" className="rounded-full">
                <Link to="/roadmap">View roadmap</Link>
              </Button>
              <Button asChild className="rounded-full">
                <Link to="/onboarding">Edit target role</Link>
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

        {requestedMissing.length > 0 ? (
          <div
            role="status"
            className="rounded-2xl border border-primary/25 bg-card p-4 text-sm"
          >
            <p className="font-semibold">
              Focus from job matches{targetRole ? ` for ${targetRole}` : ""}
            </p>
            <p className="mt-1 text-muted-foreground">
              These requirements are currently blocking the match: {requestedMissing.join(", ")}.
            </p>
          </div>
        ) : null}

        <section
          aria-label="Target role and verified coverage"
          className="glass-card rounded-2xl border p-5 sm:p-6"
        >
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Target role
              </p>
              <p className="mt-1 font-display text-xl font-bold">
                {targetRole || "Set your target role"}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Verified coverage
              </p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums">
                {verifiedCount}
                <span className="text-lg font-medium text-muted-foreground">/{reqs.length}</span>
                <span className="ml-1 text-sm font-medium text-muted-foreground">skills</span>
              </p>
            </div>
          </div>
          <Progress value={pct} className="mt-4 h-2" />
          <p className="mt-2 text-sm text-muted-foreground">
            {pct}% verified · {reqs.length - verifiedCount} requirement
            {reqs.length - verifiedCount === 1 ? "" : "s"} still need evidence
          </p>
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Requirement by requirement</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Verified skills count toward coverage; claims still need evidence.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {rows.map(({ req, state, skill }) => (
              <div
                key={req.skill}
                className={`glass-card flex flex-wrap items-center gap-3 rounded-2xl border p-4 transition-colors hover:border-primary/40 sm:p-5 ${
                  requestedMissing.some((requested) =>
                    areJobSkillsEquivalent(requested, req.skill),
                  ) ||
                  (req.importance === "core" && state !== "verified")
                    ? "border-primary/50 bg-primary/[0.03] ring-1 ring-primary/15"
                    : ""
                }`}
              >
                {state === "verified" ? (
                  <CheckCircle2 className="h-5 w-5 text-primary" />
                ) : (
                  <Circle className="h-5 w-5 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{req.skill}</span>
                    <Badge
                      variant={req.importance === "core" ? "secondary" : "outline"}
                      className="rounded-full"
                    >
                      {req.importance === "core" ? "Core" : "Helpful"}
                    </Badge>
                    {skill?.status === "verified" && skill.verificationMethod ? (
                      <VerificationBadge method={skill.verificationMethod} />
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        {skill?.status === "in-review"
                          ? "In review"
                          : skill
                            ? "Claimed — not verified yet"
                            : "Not on your profile"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{req.why}</p>
                </div>
                {state !== "verified" ? (
                  <Button asChild size="sm" className="shrink-0 rounded-full">
                    <Link to="/verify" search={{ skill: req.skill }}>
                      Verify Now <ArrowRight className="ml-1 h-4 w-4" />
                    </Link>
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        {jobSpecificGaps.length > 0 ? (
          <section className="glass-card space-y-3 rounded-2xl border border-primary/30 p-5">
            <h2 className="font-display text-lg font-semibold">Job-specific missing skills</h2>
            <div className="flex flex-wrap gap-2">
              {jobSpecificGaps.map((skill) => (
                <Button key={skill} asChild size="sm" variant="outline" className="rounded-full">
                  <Link to="/verify" search={{ skill }}>
                    Verify {skill} <ArrowRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
              ))}
            </div>
          </section>
        ) : null}

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold">What to work on next</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {missing.map(({ req, state }) => (
              <div
                key={req.skill}
                className="glass-card rounded-2xl border p-5 transition-shadow hover:shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-semibold">{req.skill}</h3>
                  <span className="text-xs text-muted-foreground">
                    {state === "claimed" ? "Claimed — needs proof" : "Not started"}
                  </span>
                </div>
                <ul className="mt-3 space-y-2">
                  {req.resources.map((r) => {
                    const Icon = KIND_ICON[r.kind];
                    return (
                      <li key={r.label} className="flex items-center gap-2 text-sm">
                        <Icon className="h-4 w-4 text-primary" />
                        <span>{r.label}</span>
                      </li>
                    );
                  })}
                </ul>
                <Button asChild variant="secondary" size="sm" className="mt-4 rounded-full">
                  <Link to="/verify" search={{ skill: req.skill }}>
                    Verify Now <ArrowRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
              </div>
            ))}
            {missing.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Everything on the list is verified. Time to look at job matches.
              </p>
            )}
          </div>
        </section>

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / build the missing proof
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Make your next skill gap a roadmap.
              </h2>
              <p className="portal-secondary mt-2">
                Choose a focused project, then bring its evidence back to verification.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/roadmap">
                Open roadmap <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
