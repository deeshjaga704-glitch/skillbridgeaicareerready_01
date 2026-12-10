import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Copy, Download, Info, Printer, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  getLocalPublicPassportSlug,
  type Skill,
  type Student,
  type VerificationRecord,
} from "@/lib/skillbridge-store";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import { VerificationBadge } from "@/components/verification-badge";
import { VerificationDepthBadge } from "@/components/verification-depth-badge";
import { ProofPassportShareModal } from "@/components/proof-passport-share-modal";
import {
  buildResumeContent,
  cleanResumeText,
  createResumeMarkdown,
  createResumePlainText,
  RESUME_SIGNATURE,
  type ResumeVoice,
} from "@/lib/resume-content";
import { applyHumanizedResumeFix, scanResume } from "@/lib/resume-scan";

export const Route = createFileRoute("/resume")({
  head: () => ({
    meta: [
      { title: "Verified resume — SkillBridge AI" },
      {
        name: "description",
        content:
          "A resume generated only from skills you've actually verified, with evidence attached.",
      },
      { property: "og:title", content: "Verified resume — SkillBridge AI" },
      {
        property: "og:description",
        content: "Every line on this resume is backed by evidence you can share.",
      },
    ],
  }),
  component: ResumePage,
});

function ResumePage() {
  const [student, setStudent] = useState<Student | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [includeClaimed, setIncludeClaimed] = useState(false);
  const [resumeVoice, setResumeVoice] = useState<ResumeVoice>("direct-technical");
  const [publicProofSlug, setPublicProofSlug] = useState<string | null>(null);
  const [recruiterScanOpen, setRecruiterScanOpen] = useState(false);
  const [humanizedFixApplied, setHumanizedFixApplied] = useState(false);

  useEffect(() => {
    void Promise.all([
      getAuthenticatedProfile(),
      getAuthenticatedSkillProgress(),
      getAuthenticatedVerificationRecords(),
    ])
      .then(([{ student: profileStudent }, authenticatedSkills, authenticatedRecords]) => {
        setStudent(profileStudent);
        setSkills(authenticatedSkills);
        setRecords(authenticatedRecords);
        setPublicProofSlug(getLocalPublicPassportSlug());
      })
      .catch(() => {
        setStudent(null);
        setSkills([]);
        setRecords([]);
        setPublicProofSlug(getLocalPublicPassportSlug());
      });
  }, []);

  const verified = skills.filter((s) => s.status === "verified");
  const claimed = skills.filter((s) => s.status === "claimed");
  const shareRecord = records.find((record) => record.outcome === "verified") ?? null;
  const verifiedRecordCount = records.filter((record) => record.outcome === "verified").length;
  const baseResumeContent = buildResumeContent({
    student,
    skills,
    records,
    voice: resumeVoice,
    includeClaimed,
  });
  const resumeContent = humanizedFixApplied
    ? applyHumanizedResumeFix(baseResumeContent)
    : baseResumeContent;
  const recruiterScanFindings = scanResume(
    resumeContent,
    student?.targetRole ?? "",
    verified.map((skill) => skill.name),
  );
  const markdownResume = createResumeMarkdown(resumeContent);
  const plainTextResume = createResumePlainText(resumeContent);

  const copyResume = async (text: string, format: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${format} copied`);
    } catch {
      toast.error("Couldn't access the clipboard. Select and copy the resume manually.");
    }
  };

  const downloadResume = (text: string, mimeType: string, filename: string, format: string) => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(`${format} resume downloaded`);
    } catch {
      toast.error("Couldn't download the resume on this device.");
    }
  };

  return (
    <AppShell>
      <div className="resume-page-root space-y-6">
        <header className="resume-print-hide glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent />
          <div className="relative z-10 space-y-4">
            <div className="space-y-3">
              <p className="editorial-pill w-fit whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Resume builder / evidence-backed
              </p>
              <div>
                <h1 className="editorial-display">Your verified resume</h1>
                <p className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground">
                  Evidence-backed skills are included by default. Claims stay clearly labelled.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {verified.length} verified
              </span>
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {claimed.length} claims
              </span>
              <ProofPassportShareModal
                student={student}
                record={shareRecord}
                records={records}
                triggerLabel="Share Proof Passport"
                onSlugReady={setPublicProofSlug}
              />
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                aria-expanded={recruiterScanOpen}
                aria-controls="recruiter-scan-panel"
                onClick={() => setRecruiterScanOpen((open) => !open)}
              >
                60-Second Recruiter Scan
              </Button>
              <Button
                className="rounded-full"
                onClick={() =>
                  downloadResume(
                    markdownResume,
                    "text/markdown;charset=utf-8",
                    "skillbridge-resume.md",
                    "Markdown",
                  )
                }
              >
                <Download className="mr-1 h-4 w-4" /> Download Markdown
              </Button>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() =>
                  downloadResume(
                    plainTextResume,
                    "text/plain;charset=utf-8",
                    "skillbridge-resume.txt",
                    "Plain-text",
                  )
                }
              >
                <Download className="mr-1 h-4 w-4" /> Download plain text
              </Button>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => void copyResume(markdownResume, "Markdown resume")}
              >
                <Copy className="mr-1 h-4 w-4" /> Copy Markdown
              </Button>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => void copyResume(plainTextResume, "Plain-text resume")}
              >
                <Copy className="mr-1 h-4 w-4" /> Copy plain text
              </Button>
              <Button variant="outline" className="rounded-full" onClick={() => window.print()}>
                <Printer className="mr-1 h-4 w-4" /> Print resume
              </Button>
            </div>
            <div className="glass-pill rounded-2xl border px-3 py-3">
              <p id="resume-voice-label" className="mb-2 block text-xs font-medium">
                Resume Voice
              </p>
              <div
                role="group"
                aria-labelledby="resume-voice-label"
                className="flex flex-wrap items-center gap-2"
              >
                <button
                  type="button"
                  aria-pressed={resumeVoice === "direct-technical"}
                  onClick={() => setResumeVoice("direct-technical")}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    resumeVoice === "direct-technical"
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  Direct &amp; Technical
                </button>
                <button
                  type="button"
                  aria-pressed={resumeVoice === "fresher-internship"}
                  onClick={() => setResumeVoice("fresher-internship")}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    resumeVoice === "fresher-internship"
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  Concise Fresher / Internship
                </button>
              </div>
            </div>
          </div>
        </header>

        {recruiterScanOpen && (
          <section
            id="recruiter-scan-panel"
            aria-labelledby="recruiter-scan-title"
            className="resume-print-hide glass-card rounded-2xl border p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
                  Local resume check
                </p>
                <h2 id="recruiter-scan-title" className="mt-1 font-display text-lg font-bold">
                  60-Second Recruiter Scan
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Checks project outcomes, measurable evidence, and verified target-role skills. It
                  never invents metrics.
                </p>
              </div>
              <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold">
                {recruiterScanFindings.length} item
                {recruiterScanFindings.length === 1 ? "" : "s"} to review
              </span>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {recruiterScanFindings.map((finding) => (
                <article key={finding.id} className="glass-panel rounded-xl border p-4">
                  <h3 className="text-sm font-semibold">{finding.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{finding.detail}</p>
                  {finding.canApplyFix ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-3 rounded-full"
                      disabled={humanizedFixApplied}
                      onClick={() => setHumanizedFixApplied(true)}
                    >
                      {humanizedFixApplied ? "Humanized fix applied" : "Apply Humanized Fix"}
                    </Button>
                  ) : (
                    <Link
                      to="/mock-interview"
                      className="mt-3 inline-flex text-xs font-semibold text-primary underline"
                    >
                      Practice in Mock HR →
                    </Link>
                  )}
                </article>
              ))}
              {recruiterScanFindings.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No immediate fixes found. Keep each claim tied to verified evidence.
                </p>
              )}
            </div>
          </section>
        )}

        <div aria-hidden="true" className="resume-print-hide editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
          <article className="resume-print-card glass-card rounded-2xl border p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Live preview
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold">
                  {student?.name || "Complete onboarding"}
                </h2>
                <p className="text-muted-foreground">
                  {(student?.targetRole || "Set your target role") +
                    (student?.yearOfStudy ? ` · ${student.yearOfStudy}` : "")}
                </p>
                {student?.email && <p className="text-sm text-muted-foreground">{student.email}</p>}
              </div>
              <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary">
                Evidence-backed
              </span>
            </div>

            <section className="mt-6">
              <h3 className="font-display text-lg font-semibold">Professional Summary</h3>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">
                {resumeContent.summary ||
                  "Add a target role or verify a skill to build a concise evidence-based summary."}
              </p>
            </section>

            <section className="mt-6">
              <h3 className="font-display text-lg font-semibold">Verified Project Work</h3>
              {resumeContent.projects.length ? (
                <div className="mt-3 space-y-3">
                  {resumeContent.projects.map((project) => (
                    <article
                      key={`${project.title}-${project.skillName}`}
                      className="glass-panel rounded-2xl border border-border/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold">{project.title}</h4>
                        <span className="glass-pill rounded-full px-2.5 py-1 text-xs font-medium">
                          {project.verificationDepth}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-sm leading-6 text-muted-foreground">
                        {project.evidenceBullets.map((bullet, index) => (
                          <li key={`${project.skillName}-${index}`}>{bullet}</li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  No verified project records are available yet.
                </p>
              )}
            </section>

            <section className="mt-6">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                <ShieldCheck className="h-4 w-4 text-primary" /> Verified skills
              </h3>
              <ul className="mt-3 space-y-3">
                {verified.map((s) => {
                  const rec = records.find(
                    (r) =>
                      r.id === s.verificationRecordId ||
                      r.skillName.toLowerCase() === s.name.toLowerCase(),
                  );
                  return (
                    <li key={s.id} className="glass-panel rounded-2xl border border-border/60 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{s.name}</span>
                        <VerificationDepthBadge record={rec} />
                        {s.verificationMethod && (
                          <VerificationBadge method={s.verificationMethod} />
                        )}
                      </div>
                      {rec && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {cleanResumeText(rec.evidenceSummary)}
                        </p>
                      )}
                    </li>
                  );
                })}
                {verified.length === 0 && (
                  <li className="text-sm text-muted-foreground">
                    Nothing verified yet —{" "}
                    <Link to="/projects" className="text-primary underline">
                      start a proof project
                    </Link>
                    .
                  </li>
                )}
              </ul>
            </section>

            {includeClaimed && claimed.length > 0 && (
              <section className="mt-6">
                <h3 className="font-display text-lg font-semibold">Self-reported skills</h3>
                <p className="text-sm text-muted-foreground">
                  Not verified yet — be ready to talk about these.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {claimed.map((s) => (
                    <span key={s.id} className="rounded-full bg-muted px-3 py-1 text-sm">
                      {s.name}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-6">
              <h3 className="font-display text-lg font-semibold">Evidence</h3>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                {records.map((r) => (
                  <li key={r.id}>
                    <Link
                      to="/v/$token"
                      params={{ token: r.token }}
                      className="text-primary underline"
                    >
                      {r.skillName} verification record
                    </Link>{" "}
                    — {cleanResumeText(r.reason)}
                  </li>
                ))}
              </ul>
            </section>

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-5">
              <span className="glass-pill inline-flex items-center gap-2 rounded-full border border-border/70 px-3 py-1.5 font-mono text-[10px] font-semibold tracking-wide text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {RESUME_SIGNATURE}
              </span>
              <p className="font-mono text-[10px] text-muted-foreground">
                {verified.length} verified skills · {verifiedRecordCount} proof records
              </p>
              {publicProofSlug && (
                <Link
                  to="/p/$slug"
                  params={{ slug: publicProofSlug }}
                  className="text-xs font-semibold text-primary underline underline-offset-4"
                >
                  View public proof portfolio
                </Link>
              )}
            </footer>
          </article>

          <aside className="resume-print-hide space-y-4 lg:sticky lg:top-24">
            <section className="glass-card rounded-2xl border p-5">
              <div className="flex items-start gap-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold">Include claimed skills</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    These appear in a separate section marked self-reported.
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-4">
                <span className="text-sm text-muted-foreground">Show claimed skills</span>
                <Switch
                  checked={includeClaimed}
                  onCheckedChange={setIncludeClaimed}
                  aria-label="Include claimed skills"
                />
              </div>
            </section>

            <section className="glass-card rounded-2xl border p-5">
              <h2 className="text-sm font-semibold">Resume contents</h2>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-muted/60 p-3">
                  <dt className="text-xs text-muted-foreground">Verified skills</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums">
                    {verified.length}
                  </dd>
                </div>
                <div className="rounded-xl bg-muted/60 p-3">
                  <dt className="text-xs text-muted-foreground">Evidence records</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums">
                    {records.length}
                  </dd>
                </div>
              </dl>
              {includeClaimed && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {claimed.length} self-reported skill{claimed.length === 1 ? "" : "s"} included.
                </p>
              )}
            </section>
          </aside>
        </div>

        <section className="resume-print-hide portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / find the right opportunity
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Take your verified story to the roles that fit.
              </h2>
              <p className="portal-secondary mt-2">
                Explore job matches grounded in your verified skills.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/jobs">
                View job matches <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
