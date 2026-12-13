import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, ShieldCheck, ArrowRight, Users } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  listEmployerStudents,
  readinessFor,
  type EmployerStudent,
} from "@/lib/supabase/student-directory";

export const Route = createFileRoute("/employers/")({
  head: () => ({
    meta: [
      { title: "Hire on evidence — SkillBridge AI for employers" },
      {
        name: "description",
        content:
          "Search students by verified skills and role readiness — every claim links to proof.",
      },
      { property: "og:title", content: "Hire on evidence — SkillBridge AI for employers" },
      {
        property: "og:description",
        content: "Filter students by verified skills and open the evidence behind each one.",
      },
    ],
    links: [{ rel: "canonical", href: "/employers" }],
  }),
  component: EmployersPage,
});

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function EmployersPage() {
  const [q, setQ] = useState("");
  const [minReady, setMinReady] = useState(0);
  const [students, setStudents] = useState<EmployerStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listEmployerStudents()
      .then((result) => {
        if (active) setStudents(result);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(
          cause instanceof Error ? cause.message : "The student directory could not be loaded.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students
      .map((student) => ({ student, readiness: readinessFor(student) }))
      .filter(
        ({ student, readiness }) =>
          readiness >= minReady &&
          (needle === "" ||
            student.name.toLowerCase().includes(needle) ||
            student.targetRole.toLowerCase().includes(needle) ||
            student.verifiedSkills.some((skill) => skill.name.toLowerCase().includes(needle))),
      )
      .sort((a, b) => b.readiness - a.readiness);
  }, [students, q, minReady]);

  return (
    <div className="min-h-screen">
      <header className="border-b border-border/60">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-5">
          <Link to="/" className="flex shrink-0 items-center" aria-label="SkillBridge AI home">
            <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
          </Link>
          <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
            Employers
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-10">
        <div className="page-intro space-y-2">
          <h1 className="font-display text-3xl font-bold">Students you can verify</h1>
          <p className="max-w-2xl text-muted-foreground">
            Every student enrolled in SkillBridge. Search by verified skill or role. Each profile
            opens into the proof behind the claims.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Verified skill, role or name (e.g. Python, backend)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Min readiness</span>
            <input
              type="range"
              min={0}
              max={90}
              step={10}
              value={minReady}
              onChange={(e) => setMinReady(Number(e.target.value))}
              aria-label="Minimum readiness"
            />
            <span className="w-10 font-medium tabular-nums">{minReady}%</span>
          </div>
        </div>

        {loading && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading students…
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        {!loading && !error && students.length === 0 && (
          <div className="rounded-2xl border border-border bg-card p-8 text-center">
            <Users className="mx-auto h-6 w-6 text-muted-foreground" />
            <h2 className="mt-3 font-display text-lg font-bold">No students yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Students appear here as soon as they join SkillBridge.
            </p>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {list.map(({ student, readiness }) => (
            <article key={student.id} className="rounded-3xl border border-border bg-card p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-semibold text-muted-foreground">
                  {student.avatarUrl ? (
                    <img src={student.avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(student.name)
                  )}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-xl font-bold">{student.name}</h2>
                  <p className="truncate text-sm text-muted-foreground">
                    {student.targetRole || "No target role yet"}
                    {student.educationLevel ? ` · ${student.educationLevel}` : ""}
                  </p>
                </div>
                <span className="ml-auto font-display text-lg font-extrabold tabular-nums">
                  {readiness}%
                </span>
              </div>

              <p className="mt-2 text-sm text-muted-foreground">
                {student.verifiedCount} verified skills · {student.evidenceCount} evidence items
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {student.verifiedSkills.length > 0 ? (
                  student.verifiedSkills.slice(0, 6).map((skill) => (
                    <span
                      key={skill.name}
                      className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success"
                    >
                      <ShieldCheck className="h-3 w-3" /> {skill.name}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">No verified skills yet</span>
                )}
                {student.verifiedSkills.length > 6 && (
                  <span className="text-xs text-muted-foreground">
                    +{student.verifiedSkills.length - 6} more
                  </span>
                )}
              </div>

              <Link to="/employers/$id" params={{ id: student.id }}>
                <Button size="sm" className="mt-4 rounded-full">
                  View evidence profile <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </Link>
            </article>
          ))}
        </div>

        {!loading && !error && students.length > 0 && list.length === 0 && (
          <p className="text-sm text-muted-foreground">No students match those filters yet.</p>
        )}
      </main>
    </div>
  );
}
