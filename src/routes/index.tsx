import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, CircleDashed, FileCheck2, Github } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const TITLE = "SkillBridge AI | Verified Career Readiness for Students";
const DESC =
  "Turn claimed skills into verified ones. SkillBridge AI analyses your projects, builds an evidence-backed resume, and gives you a readiness score employers can actually check.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQ.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
    ],
  }),
  component: Landing,
});

const STEPS = [
  {
    title: "Claim a skill",
    body: "Add the skills you believe you have, from your resume or by hand.",
  },
  {
    title: "Submit a project",
    body: "Send a GitHub repository, an upload, or a build you make here.",
  },
  {
    title: "We check the work",
    body: "We read the commit history, the code, the tests and the documentation.",
  },
  {
    title: "You get a record",
    body: "A skill level, a confidence range, and a report you can share.",
  },
];

const FACTORS = [
  { label: "Technical skills", weight: 30, note: "Skills with evidence behind them" },
  { label: "Project evidence", weight: 25, note: "Projects read end to end" },
  { label: "Problem solving", weight: 20, note: "Assessment scores" },
  { label: "Testing and quality", weight: 15, note: "Tests, docs, code health" },
  { label: "Role match", weight: 10, note: "Core asks for your target role" },
];

const FAQ = [
  {
    q: "What is SkillBridge AI?",
    a: "A career readiness platform for students. It follows you from first year to your first job and proves your skills with evidence instead of resume claims.",
  },
  {
    q: "How are skills verified?",
    a: "You claim a skill, then submit a project. We analyse the code and commit history, run tests and originality checks, and generate an evidence report with a level, a confidence range, and a date. Live coding checks, oral walkthroughs, and instructor sign-off carry the same weight.",
  },
  {
    q: "What is a readiness score?",
    a: "A range, never a single number. It is built from technical skills, project evidence, problem solving, testing and quality, and how well you match your target role. Every point is traceable to a piece of evidence.",
  },
  {
    q: "How are projects assessed?",
    a: "Each project is scored on correctness, readability, testing, and originality. It is stored as an evidence record that shows technologies, tests, documentation, difficulty, and the effect on readiness.",
  },
  {
    q: "Can employers see my evidence?",
    a: "Only what you share. Each verified skill has a shareable evidence link, and you control employer visibility in Settings.",
  },
  {
    q: "How is this different from LinkedIn?",
    a: "LinkedIn shows what you say about yourself. SkillBridge shows what has been checked, with the projects, tests, and assessments behind each claim.",
  },
];

const PREVIEW_SKILLS = [
  { name: "Python", state: "verified", detail: "6 evidence items", level: "Working" },
  { name: "SQL", state: "verified", detail: "3 evidence items", level: "Working" },
  { name: "React", state: "verified", detail: "4 evidence items", level: "Strong" },
  { name: "Docker", state: "claimed", detail: "Needs one project", level: "Claimed" },
];

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
          <Link to="/" aria-label="SkillBridge AI home" className="flex items-center">
            <BrandLogo />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-7 text-sm md:flex">
            <a
              href="#how"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              How it works
            </a>
            <a
              href="#score"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              The score
            </a>
            <Link
              to="/employers"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              For employers
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Link
              to="/auth"
              search={{ intent: "login" }}
              className="rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Log in
            </Link>
            <Link to="/auth" search={{ intent: "onboarding" }}>
              <Button className="px-3 sm:px-4">
                <span className="sm:hidden">Start</span>
                <span className="hidden sm:inline">Get started</span>
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-16 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pb-24">
          <div className="max-w-xl">
            <h1 className="text-balance text-[2.6rem] leading-[1.03] tracking-[-0.02em] sm:text-[3.4rem] lg:text-[3.75rem]">
              The only readiness score employers can trust, because it is earned.
            </h1>

            <p className="mt-6 max-w-lg text-[17px] leading-7 text-muted-foreground">
              SkillBridge reads your projects and turns each claimed skill into a record with
              evidence: a level, a confidence range, and a date. No self-ratings.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/auth" search={{ intent: "onboarding" }}>
                <Button size="lg">
                  Check my resume
                  <ArrowRight aria-hidden="true" />
                </Button>
              </Link>
              <a href="#how">
                <Button size="lg" variant="outline">
                  How it works
                </Button>
              </a>
            </div>

            <p className="mt-5 text-sm text-muted-foreground">
              Free while in beta. Your work stays yours, and nothing is sent without your approval.
            </p>
          </div>

          {/* Record preview */}
          <div className="rounded-xl border border-border bg-card">
            <div className="flex items-start justify-between gap-4 border-b border-border p-5">
              <div>
                <p className="text-sm text-muted-foreground">Readiness</p>
                <p className="mt-1 font-display text-[3.25rem] leading-none tracking-tight">
                  68–79<span className="ml-0.5 font-sans text-xl text-muted-foreground">%</span>
                </p>
                <p className="mt-2 text-sm text-muted-foreground">Based on 4 verified projects</p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-md border border-border bg-primary-soft px-2 py-1 text-[11px] font-medium text-primary sm:text-xs">
                Backed by evidence
              </span>
            </div>

            <div className="border-b border-border px-5 py-4" aria-hidden="true">
              <div className="relative h-1.5 rounded-full bg-muted">
                <div className="absolute inset-y-0 left-[52%] w-[27%] rounded-full bg-primary" />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
                <span>0</span>
                <span>Your range</span>
                <span>100</span>
              </div>
            </div>

            <ul className="divide-y divide-border">
              {PREVIEW_SKILLS.map((skill) => (
                <li key={skill.name} className="flex items-center gap-3 px-5 py-3">
                  {skill.state === "verified" ? (
                    <BadgeCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <CircleDashed
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                    />
                  )}
                  <span className="text-sm font-medium">{skill.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{skill.detail}</span>
                  <span
                    className={
                      skill.state === "verified"
                        ? "w-16 text-right text-xs font-medium text-primary"
                        : "w-16 text-right text-xs text-muted-foreground"
                    }
                  >
                    {skill.level}
                  </span>
                </li>
              ))}
            </ul>

            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Sample record. Your own score comes from your own evidence.
            </p>
          </div>
        </section>

        {/* Steps */}
        <section id="how" className="border-t border-border bg-card">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
            <h2 className="max-w-xl text-[2rem] sm:text-[2.4rem]">How a skill becomes verified</h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              Four steps, all visible. You can open the report at any point.
            </p>

            <ol className="mt-10 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step, index) => (
                <li key={step.title} className="bg-card p-6">
                  <span className="font-display text-2xl text-muted-foreground">{index + 1}</span>
                  <h3 className="mt-4 text-base font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* A verified record */}
        <section className="border-t border-border">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
            <h2 className="max-w-xl text-[2rem] sm:text-[2.4rem]">
              What a verified skill contains
            </h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              Each record shows the level, the confidence range, the evidence behind it, and the
              date of verification.
            </p>

            <div className="mt-10 overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4 sm:px-6">
                <h3 className="font-display text-xl">Python</h3>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-primary-soft px-2 py-1 text-xs font-medium text-primary">
                  <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" />
                  Verified
                </span>
                <span className="text-sm text-muted-foreground">Level: working</span>
                <span className="ml-auto text-sm text-muted-foreground">Verified 12 July 2026</span>
              </div>

              <dl className="grid gap-px bg-border sm:grid-cols-3">
                {[
                  ["Evidence items", "6"],
                  ["Confidence", "72–84%"],
                  ["Assessment", "Passed, 94%"],
                ].map(([label, value]) => (
                  <div key={label} className="bg-card px-5 py-4 sm:px-6">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-lg font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>

              <ul className="divide-y divide-border border-t border-border">
                {[
                  ["Data-cleaning CLI", "24 of 24 tests passing"],
                  ["Course scheduler API", "Graded walkthrough"],
                ].map(([name, meta]) => (
                  <li key={name} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
                    <Github aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{name}</span>
                    <span className="text-sm text-muted-foreground">{meta}</span>
                    <FileCheck2
                      aria-hidden="true"
                      className="ml-auto h-4 w-4 text-muted-foreground"
                    />
                  </li>
                ))}
              </ul>

              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground sm:px-6">
                A recruiter can open this record without an account.
              </p>
            </div>
          </div>
        </section>

        {/* Score */}
        <section id="score" className="border-t border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.85fr_1.15fr]">
            <div>
              <h2 className="text-[2rem] sm:text-[2.4rem]">Why the score is a range</h2>
              <p className="mt-3 text-muted-foreground">
                A single number claims a precision no assessment has. A range tells the truth, and
                each factor behind it can be opened and checked.
              </p>
              <p className="mt-6 font-display text-5xl tabular-nums">
                68–79<span className="font-sans text-xl text-muted-foreground">%</span>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Sample student, 4 verified projects
              </p>
            </div>

            <ul className="divide-y divide-border border-y border-border">
              {FACTORS.map((factor) => (
                <li key={factor.label} className="flex items-baseline gap-4 py-4">
                  <span className="text-[15px] font-medium">{factor.label}</span>
                  <span className="text-sm text-muted-foreground">{factor.note}</span>
                  <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                    {factor.weight} pts
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-border">
          <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
            <h2 className="text-[2rem] sm:text-[2.4rem]">Questions students ask</h2>
            <Accordion type="single" collapsible className="mt-6">
              {FAQ.map((item) => (
                <AccordionItem key={item.q} value={item.q} className="border-b border-border">
                  <AccordionTrigger className="text-left text-[15px] font-medium hover:no-underline">
                    {item.q}
                  </AccordionTrigger>
                  <AccordionContent className="max-w-2xl text-[15px] leading-7 text-muted-foreground">
                    {item.a}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        {/* Close */}
        <section className="border-t border-border bg-card">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-16 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="text-[2rem] sm:text-[2.2rem]">
                Start with the skills you already have
              </h2>
              <p className="mt-2 max-w-xl text-muted-foreground">
                Scan your resume, then verify your first skill with a project you have finished.
              </p>
            </div>
            <Link to="/auth" search={{ intent: "onboarding" }} className="shrink-0">
              <Button size="lg">
                Create your account
                <ArrowRight aria-hidden="true" />
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.2fr_1fr]">
          <div>
            <BrandLogo />
            <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
              Proof-first career readiness. Built for students, checked by evidence, shared only
              when you decide.
            </p>
          </div>

          <nav aria-label="Product" className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
            {[
              ["/dashboard", "Dashboard"],
              ["/resume-scan", "Resume scan"],
              ["/skills", "Skill gaps"],
              ["/verify", "Verify a skill"],
              ["/evidence", "Evidence"],
              ["/roadmap", "Roadmap"],
              ["/jobs", "Jobs"],
              ["/interview", "AI interview"],
            ].map(([to, label]) => (
              <Link
                key={to}
                to={to}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-5 text-xs text-muted-foreground sm:px-8">
          <span>© {new Date().getFullYear()} SkillBridge AI</span>
          <Link to="/employers" className="transition-colors hover:text-foreground">
            For employers
          </Link>
        </div>
      </footer>
    </div>
  );
}
