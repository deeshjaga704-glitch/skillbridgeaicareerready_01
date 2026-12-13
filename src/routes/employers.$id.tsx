import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ShieldCheck, ArrowLeft, ExternalLink, Check, Minus, Mail } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { notifyIntroRequest } from "@/lib/notify.functions";
import { roleReadiness } from "@/lib/skillbridge-evidence";
import type { Skill } from "@/lib/skillbridge-store";
import {
  listEmployerStudents,
  requestStudentIntro,
  type EmployerStudent,
} from "@/lib/supabase/student-directory";

export const Route = createFileRoute("/employers/$id")({
  head: () => ({
    meta: [
      { title: "Student evidence profile — SkillBridge AI" },
      {
        name: "description",
        content: "Verified skills and the proof behind each claim for one SkillBridge student.",
      },
      { property: "og:title", content: "Student evidence profile — SkillBridge AI" },
      { property: "og:description", content: "Validate a student on evidence, not resume claims." },
      { property: "og:type", content: "profile" },
    ],
  }),
  component: StudentProfile,
});

const METHOD_LABELS: Record<string, string> = {
  "in-platform-project": "Uploaded project",
  "github-repo": "GitHub repository",
  "live-coding": "Live-coding check",
  "oral-walkthrough": "Oral walkthrough",
  "instructor-signoff": "Mentor sign-off",
  certificate: "Certificate",
};

function formatDate(value: string | null): string {
  if (!value) return "Date not recorded";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date not recorded";
  return parsed.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function studentSkills(student: EmployerStudent): Skill[] {
  return student.verifiedSkills.map((skill) => ({
    id: `${student.id}:${skill.name}`,
    name: skill.name,
    status: "verified",
    source: "project",
    lastVerifiedAt: skill.timestamp ?? undefined,
  }));
}

function IntroRequestForm({ studentId }: { studentId: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) {
    return (
      <p
        role="status"
        className="mt-4 flex items-start gap-2 rounded-2xl bg-success/15 p-4 text-sm"
      >
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <span>
          Your request was sent. The student sees it in their profile and can reply to you.
        </span>
      </p>
    );
  }

  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSending(true);
        void requestStudentIntro({
          studentId,
          employerName: name.trim(),
          employerEmail: email.trim(),
          message: message.trim(),
        })
          .then(() => {
            setSent(true);
            void notifyIntroRequest({
              data: {
                studentId,
                employerName: name.trim(),
                employerEmail: email.trim(),
              },
            }).catch(() => undefined);
          })
          .catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : "The request could not be sent."),
          )
          .finally(() => setSending(false));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Your name</span>
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Priya Sharma, Talent Lead"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Work email</span>
          <input
            required
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="priya@company.com"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>Short message</span>
        <textarea
          required
          rows={3}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Which role, and why this student fits. At least 20 characters."
          className="w-full rounded-xl border border-input bg-background px-3 py-2 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="rounded-full" disabled={sending}>
        <Mail className="mr-1.5 h-4 w-4" /> {sending ? "Sending…" : "Request an intro"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Your name, email and message are shared with this student only.
      </p>
    </form>
  );
}

function StudentProfile() {
  const { id } = useParams({ from: "/employers/$id" });
  const [student, setStudent] = useState<EmployerStudent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listEmployerStudents()
      .then((students) => {
        if (active) setStudent(students.find((entry) => entry.id === id) ?? null);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "The student profile could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const readiness = useMemo(
    () => (student ? roleReadiness(studentSkills(student), student.targetRole || undefined) : null),
    [student],
  );

  if (loading) {
    return (
      <div className="page-intro mx-auto max-w-3xl px-6 py-20">
        <p role="status" className="text-sm text-muted-foreground">
          Loading student profile…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20">
        <p
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-card p-4 text-sm text-destructive"
        >
          {error}
        </p>
        <Link to="/employers" className="mt-4 inline-block text-sm text-primary underline">
          Back to search
        </Link>
      </div>
    );
  }

  if (!student || !readiness) {
    return (
      <div className="page-intro mx-auto max-w-3xl px-6 py-20 text-center">
        <h1 className="font-display text-2xl font-bold">Student not found</h1>
        <p className="mt-2 text-muted-foreground">
          This profile may have been removed, or the link is not correct.
        </p>
        <Link to="/employers" className="mt-4 inline-block text-primary underline">
          Back to search
        </Link>
      </div>
    );
  }

  const verifiedNames = new Set(student.verifiedSkills.map((skill) => skill.name.toLowerCase()));
  const missingRequirements = readiness.reqs.filter(
    (requirement) => !verifiedNames.has(requirement.skill.toLowerCase()),
  );
  const metRequirements = readiness.reqs.filter((requirement) =>
    verifiedNames.has(requirement.skill.toLowerCase()),
  );

  return (
    <div className="min-h-screen">
      <header className="border-b border-border/60">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-5">
          <Link
            to="/employers"
            className="on-page inline-flex items-center gap-1 text-sm text-muted-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> All students
          </Link>
          <Link
            to="/"
            className="ml-auto flex shrink-0 items-center"
            aria-label="SkillBridge AI home"
          >
            <BrandLogo className="h-8 w-auto shrink-0" />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
        <section className="rounded-3xl border border-border bg-card p-8">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-bold">{student.name}</h1>
            <span className="text-muted-foreground">
              {student.targetRole || "No target role yet"}
              {student.educationLevel ? ` · ${student.educationLevel}` : ""}
            </span>
            <span className="ml-auto font-display text-3xl font-extrabold tabular-nums">
              {readiness.pct}%
            </span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Readiness for their target role, backed by {student.verifiedCount} verified skills and{" "}
            {student.evidenceCount} evidence items.
          </p>
          {student.slug && (
            <Link to="/p/$slug" params={{ slug: student.slug }} className="mt-4 inline-block">
              <Button variant="outline" size="sm" className="rounded-full">
                Open public proof passport <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </Link>
          )}
        </section>

        <section className="rounded-3xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold">
            What the role needs
            {student.targetRole ? ` (${student.targetRole})` : ""}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {metRequirements.length} of {readiness.reqs.length} requirements are verified. Core
            skills count double in the score.
          </p>
          <ul className="mt-3 space-y-2">
            {metRequirements.map((requirement) => (
              <li
                key={requirement.skill}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-success/30 bg-success/10 px-4 py-2.5 text-sm"
              >
                <Check className="h-4 w-4 text-success" />
                <span className="font-medium">{requirement.skill}</span>
                <span className="ml-auto rounded-full bg-success/20 px-2 py-0.5 text-xs text-success">
                  Verified
                </span>
              </li>
            ))}
            {missingRequirements.map((requirement) => (
              <li
                key={requirement.skill}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/60 bg-background/60 px-4 py-2.5 text-sm"
              >
                <Minus className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium text-muted-foreground">{requirement.skill}</span>
                <span className="text-xs text-muted-foreground">{requirement.why}</span>
                <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {requirement.importance === "core" ? "Core · not verified" : "Not verified"}
                </span>
              </li>
            ))}
            {readiness.reqs.length === 0 && (
              <li className="text-sm text-muted-foreground">
                This student has not set a target role yet.
              </li>
            )}
          </ul>
        </section>

        <section className="rounded-3xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold">Verified skills</h2>
          {student.verifiedSkills.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              This student has not verified a skill yet.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {student.verifiedSkills.map((skill) => (
                <li
                  key={skill.name}
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/60 bg-background/60 px-4 py-3 text-sm"
                >
                  <ShieldCheck className="h-4 w-4 text-success" />
                  <span className="font-medium">{skill.name}</span>
                  <span className="text-muted-foreground">{formatDate(skill.timestamp)}</span>
                  <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {METHOD_LABELS[skill.method] ?? "Proof recorded"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-3xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold">Proof summary</h2>
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-border/60 bg-background/60 p-4">
              <dt className="text-xs text-muted-foreground">Verified skills</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">
                {student.verifiedCount}
              </dd>
            </div>
            <div className="rounded-2xl border border-border/60 bg-background/60 p-4">
              <dt className="text-xs text-muted-foreground">Evidence items</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">
                {student.evidenceCount}
              </dd>
            </div>
            <div className="rounded-2xl border border-border/60 bg-background/60 p-4">
              <dt className="text-xs text-muted-foreground">Average proof score</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">
                {student.averageScore}%
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Last verified: {formatDate(student.lastVerifiedAt)}. Private files and notes are never
            shared.
          </p>
        </section>

        <section className="rounded-3xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold">Request an intro</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The student gets your details in their SkillBridge profile. No email address of theirs
            is shared with you.
          </p>
          <IntroRequestForm studentId={student.id} />
        </section>
      </main>
    </div>
  );
}
