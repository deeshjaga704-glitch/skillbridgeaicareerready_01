import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import {
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  Send,
  Sparkles,
  FileCode2,
  ScanSearch,
  FlaskConical,
  FileCheck2,
  BadgeCheck,
  Github,
  ExternalLink,
  BrainCircuit,
  Cloud,
  Code2,
  Database,
  Compass,
  ArrowUp,
} from "lucide-react";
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

const PIPELINE = [
  { icon: FileCode2, title: "Claim a skill", desc: "Say what you think you know." },
  { icon: Github, title: "Submit a project", desc: "A repo, an upload, or an in-platform build." },
  { icon: ScanSearch, title: "Analyse the code", desc: "Commit history, originality, structure." },
  {
    icon: FlaskConical,
    title: "Run tests & checks",
    desc: "Tests, style, and a short live check.",
  },
  { icon: FileCheck2, title: "Generate evidence", desc: "A report anyone can open and read." },
  { icon: BadgeCheck, title: "Verify the skill", desc: "With a level, confidence, and a date." },
];

const FACTORS = [
  { label: "Technical skills", pts: "up to 30", why: "Skills verified with real evidence" },
  { label: "Project evidence", pts: "up to 25", why: "Projects analysed end to end" },
  {
    label: "Problem solving",
    pts: "up to 20",
    why: "Assessment scores for correctness and design",
  },
  { label: "Testing & quality", pts: "up to 15", why: "Tests passing, docs, code health" },
  { label: "Job-role match", pts: "up to 10", why: "Core requirements for your target role" },
];

const TRACKS = [
  {
    icon: Code2,
    tag: "GITHUB · TYPESCRIPT · SYSTEM DESIGN",
    title: "Full-Stack Product Engineer",
    description:
      "Turn coursework and side projects into proof of thoughtful, production-minded engineering.",
    metric: "06",
    metricLabel: "proof signals",
    to: "/skills" as const,
    action: "Explore skill gaps",
    artwork:
      "from-blue-100/80 via-white to-cyan-100/80 dark:from-blue-950 dark:via-slate-950 dark:to-cyan-950",
  },
  {
    icon: BrainCircuit,
    tag: "PYTHON · PYTORCH · RAG",
    title: "Applied AI & ML Systems",
    description: "Show the experiments, evaluation, and practical decisions behind your AI work.",
    metric: "04",
    metricLabel: "evidence items",
    to: "/verify" as const,
    action: "Verify a skill",
    artwork:
      "from-violet-100/80 via-white to-fuchsia-100/80 dark:from-violet-950 dark:via-slate-950 dark:to-fuchsia-950",
  },
  {
    icon: Cloud,
    tag: "CLOUD · APIs · RELIABILITY",
    title: "Cloud & Backend Infrastructure",
    description:
      "Connect architecture choices, working services, and deployment evidence into a clear story.",
    metric: "03",
    metricLabel: "build milestones",
    to: "/roadmap" as const,
    action: "View your roadmap",
    artwork:
      "from-teal-100/80 via-white to-sky-100/80 dark:from-teal-950 dark:via-slate-950 dark:to-sky-950",
  },
  {
    icon: Database,
    tag: "SQL · ANALYTICS · STORYTELLING",
    title: "Data & Analytics Track",
    description: "Make your analysis reproducible and show how it supports a real decision.",
    metric: "08",
    metricLabel: "readiness signals",
    to: "/roadmap" as const,
    action: "Build your next step",
    artwork:
      "from-amber-100/80 via-white to-orange-100/80 dark:from-amber-950 dark:via-slate-950 dark:to-orange-950",
  },
];

const FAQ = [
  {
    q: "What is SkillBridge AI?",
    a: "A career readiness platform for students. It follows you from first year to your first job and proves your skills with evidence instead of resume claims.",
  },
  {
    q: "How are skills verified?",
    a: "You claim a skill, then submit a project. We analyse the code and commit history, run tests and originality checks, and generate an evidence report with a level, confidence range, and date. Live-coding checks, oral walkthroughs, and instructor sign-off carry the same weight.",
  },
  {
    q: "What is a readiness score?",
    a: "A range, never a single number. It is built from technical skills, project evidence, problem solving, testing and quality, and how well you match your target role. Every point is traceable to a piece of evidence.",
  },
  {
    q: "How are projects assessed?",
    a: "Each project is scored across dimensions like correctness, readability, testing, and originality, and is stored as an evidence record showing technologies, tests, documentation, difficulty, and readiness impact.",
  },
  {
    q: "Can employers see my evidence?",
    a: "Only what you share. Each verified skill has a shareable evidence report link, and you control employer visibility in Settings.",
  },
  {
    q: "How is SkillBridge different from LinkedIn?",
    a: "LinkedIn shows what you say about yourself. SkillBridge shows what has been checked — with the projects, tests, and assessments behind every claim.",
  },
];

function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-y-3 px-4 py-4 sm:flex-nowrap sm:px-6 sm:py-5">
        <Link to="/" className="flex shrink-0 items-center" aria-label="SkillBridge AI home">
          <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
        </Link>
        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <ThemeToggle />
          <Link to="/auth" search={{ intent: "login" }}>
            <Button variant="ghost" className="rounded-full">
              <span className="sm:hidden">Log in</span>
              <span className="hidden sm:inline">I already have an account</span>
            </Button>
          </Link>
          <Link to="/auth" search={{ intent: "onboarding" }}>
            <Button className="rounded-full">Get started</Button>
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-6 sm:pb-12 sm:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(19rem,0.85fr)]">
          <div className="relative">
            <KineticRibbon />
            <div className="editorial-pill relative z-10 text-xs font-semibold uppercase tracking-[0.14em]">
              Proof-first career readiness
            </div>
            <h1 className="editorial-display relative z-10 mt-7 max-w-4xl text-balance">
              Real skills,
              <br />
              <span className="bg-gradient-to-r from-blue-700 via-sky-600 to-cyan-500 bg-clip-text text-transparent dark:from-blue-400 dark:via-sky-300 dark:to-cyan-300">
                proven fast.
              </span>
            </h1>
            <p className="relative z-10 mt-6 max-w-2xl text-lg leading-8 text-muted-foreground sm:text-xl">
              Turn GitHub projects, coding practice, and resume claims into employer-trusted proof —
              one skill at a time.
            </p>
            <div className="relative z-10 mt-8 flex flex-wrap gap-3">
              <Link to="/auth" search={{ intent: "onboarding" }}>
                <Button size="lg" className="h-12 rounded-full px-6 text-sm font-bold">
                  • Start resume scan <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
              <Link to="/jobs">
                <Button
                  size="lg"
                  variant="outline"
                  className="glass-panel h-12 rounded-full px-6 text-sm font-bold"
                >
                  Explore live jobs <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            </div>
            <p className="relative z-10 mt-4 text-xs text-muted-foreground">
              Free while in beta. No credit card. Your work stays yours.
            </p>
          </div>

          <aside className="glass-card relative overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-7">
            <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
            <div className="relative">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">
                  Student proof snapshot
                </p>
                <span className="rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-bold uppercase text-success">
                  Evidence linked
                </span>
              </div>
              <div className="mt-8 flex items-end justify-between gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Career readiness</p>
                  <p className="mt-1 font-display text-5xl font-extrabold tabular-nums tracking-tight">
                    68–79<span className="ml-1 text-2xl text-muted-foreground">%</span>
                  </p>
                </div>
                <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-cyan-500/20">
                  <Compass className="h-8 w-8" />
                </div>
              </div>
              <div className="mt-6 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full w-[74%] rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" />
              </div>
              <div className="mt-6 grid grid-cols-3 gap-2">
                {[
                  ["06", "skills assessed"],
                  ["04", "proof items"],
                  ["03", "next actions"],
                ].map(([value, label]) => (
                  <div key={label} className="glass-panel rounded-2xl border px-3 py-3">
                    <p className="font-display text-xl font-bold tabular-nums">{value}</p>
                    <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{label}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Illustrative preview · your score is calculated from your own evidence.
              </p>
            </div>
          </aside>
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair mx-auto max-w-7xl px-4 sm:px-6">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
              Featured student proof
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Choose a track. Show the work.
            </h2>
          </div>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            Build a focused portfolio of evidence for the roles you want — not another list of
            unverified claims.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          {TRACKS.map((track) => (
            <article
              key={track.title}
              className="glass-card group overflow-hidden rounded-3xl border p-3 transition-shadow duration-300 hover:shadow-xl"
            >
              <div
                className={`relative min-h-44 overflow-hidden rounded-2xl bg-gradient-to-br ${track.artwork} p-5 transition-transform duration-300 group-hover:scale-[1.02]`}
              >
                <div className="absolute inset-0 opacity-50">
                  <svg aria-hidden="true" viewBox="0 0 480 180" className="h-full w-full">
                    <path
                      d="M-20 144 C80 28 150 178 252 74 S390 20 500 102"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeDasharray="4 7"
                    />
                    <path
                      d="M0 158 C92 82 164 160 270 88 S400 58 480 22"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1"
                      opacity=".5"
                    />
                    <circle cx="252" cy="74" r="6" fill="currentColor" />
                    <circle cx="390" cy="43" r="4" fill="currentColor" />
                  </svg>
                </div>
                <div className="relative flex items-start justify-between gap-4">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/80 text-slate-900 shadow-sm dark:bg-slate-950/80 dark:text-cyan-200">
                    <track.icon aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="rounded-2xl border border-white/60 bg-white/75 px-3 py-2 text-right shadow-sm backdrop-blur dark:border-white/10 dark:bg-slate-950/70">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                      Sample signal
                    </p>
                    <p className="font-display text-2xl font-extrabold tabular-nums">
                      {track.metric}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{track.metricLabel}</p>
                  </div>
                </div>
                <p className="relative mt-8 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">
                  {track.tag}
                </p>
              </div>
              <div className="p-4 sm:p-5">
                <h3 className="font-display text-xl font-bold tracking-tight">{track.title}</h3>
                <p className="mt-2 min-h-12 text-sm leading-6 text-muted-foreground">
                  {track.description}
                </p>
                <Link
                  to={track.to}
                  className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline"
                >
                  {track.action} <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair mx-auto max-w-7xl px-4 sm:px-6">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      <section className="mx-auto max-w-7xl px-4 pb-14 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <p className="mb-3 text-center text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">
            What "verified" actually looks like
          </p>
          <div className="glass-card rounded-3xl border p-4 shadow-sm sm:p-6">
            <div className="rounded-2xl bg-gradient-to-br from-primary-soft via-card to-teal-soft p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-2xl font-bold">Python</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success ring-1 ring-success/25">
                  <BadgeCheck className="h-3 w-3" /> Verified
                </span>
                <span className="glass-panel rounded-full border border-border/60 px-2 py-0.5 text-[11px] font-medium">
                  Level: Working
                </span>
                <span className="ml-auto text-xs text-muted-foreground">Verified 12 Jul 2026</span>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {[
                  { k: "Evidence items", v: "6" },
                  { k: "Confidence", v: "72–84%" },
                  { k: "Assessment", v: "Passed · 94%" },
                ].map((x) => (
                  <div
                    key={x.k}
                    className="glass-panel rounded-xl border border-border/60 px-3 py-2"
                  >
                    <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      {x.k}
                    </div>
                    <div className="font-semibold">{x.v}</div>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2 text-sm">
                <div className="glass-panel flex flex-wrap items-center gap-2 rounded-xl border border-border/60 px-3 py-2">
                  <Github className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">Data-cleaning CLI</span>
                  <span className="text-muted-foreground">24/24 tests passing</span>
                  <ExternalLink className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                </div>
                <div className="glass-panel flex flex-wrap items-center gap-2 rounded-xl border border-border/60 px-3 py-2">
                  <Github className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">Course scheduler API</span>
                  <span className="text-muted-foreground">Graded walkthrough</span>
                  <ExternalLink className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                </div>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Every verified skill opens as a shareable evidence report — no login needed for the
                recruiter.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Verification pipeline */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="mb-8 text-center sm:mb-10">
          <h2 className="font-display text-3xl font-bold sm:text-4xl">
            How a skill becomes verified
          </h2>
          <p className="mt-2 text-muted-foreground">
            Six visible steps. Nothing happens in a black box.
          </p>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {PIPELINE.map((s, i) => (
            <li
              key={s.title}
              className="glass-card relative rounded-2xl border p-5 transition-shadow hover:shadow-md"
            >
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
                <s.icon className="h-4 w-4" />
              </span>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Step {i + 1}
              </div>
              <div className="font-semibold leading-tight">{s.title}</div>
              <p className="mt-1 text-xs text-muted-foreground">{s.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Score breakdown */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="glass-card rounded-2xl border p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold">Why this score?</h2>
              <p className="mt-2 max-w-xl text-muted-foreground">
                A readiness score is always shown as a range, and always with the factors behind it.
              </p>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-primary-soft to-teal-soft px-5 py-3 text-center">
              <div className="font-display text-4xl font-extrabold tabular-nums">
                68<span className="text-muted-foreground">–</span>79
                <span className="text-xl text-muted-foreground">%</span>
              </div>
              <div className="text-[11px] text-muted-foreground">Sample student</div>
            </div>
          </div>
          <ul className="mt-6 space-y-3">
            {FACTORS.map((f) => (
              <li key={f.label} className="glass-panel rounded-2xl border border-border/60 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{f.label}</span>
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
                    {f.pts} pts
                  </span>
                  <span className="ml-auto text-sm text-muted-foreground">{f.why}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 3 step */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              icon: ShieldCheck,
              title: "Verify",
              desc: "Every claimed skill is proven with a real project — we grade the code, not the resume.",
              tint: "primary",
            },
            {
              icon: TrendingUp,
              title: "Track",
              desc: "Watch your readiness score grow as gaps close. See exactly what to learn next.",
              tint: "teal",
            },
            {
              icon: Send,
              title: "Apply",
              desc: "Tailored applications drafted for you. Nothing is sent without your approval.",
              tint: "coral",
            },
          ].map((step, i) => (
            <div
              key={step.title}
              className="glass-card group relative overflow-hidden rounded-2xl border p-5 transition-shadow hover:shadow-md sm:p-6"
            >
              <div className="absolute right-4 top-4 font-display text-6xl font-extrabold text-muted-foreground/65">
                0{i + 1}
              </div>
              <div
                className={
                  step.tint === "primary"
                    ? "grid h-11 w-11 place-items-center rounded-2xl bg-primary-soft text-primary"
                    : step.tint === "teal"
                      ? "grid h-11 w-11 place-items-center rounded-2xl bg-teal-soft text-teal"
                      : "grid h-11 w-11 place-items-center rounded-2xl bg-coral-soft text-coral"
                }
              >
                <step.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-5 text-xl font-bold">{step.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair mx-auto max-w-7xl px-4 sm:px-6">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      <section className="portal-obsidian portal-frame scroll-reveal full-bleed relative my-12 px-4 py-20 sm:py-28">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-72 w-[min(90vw,56rem)] -translate-x-1/2 -translate-y-1/2 opacity-[0.08]"
          viewBox="0 0 128 84"
          fill="none"
        >
          <path
            d="M22 68C30 37 42 18 53 14M44 68C44 42 53 31 64 28C75 31 84 42 84 68M106 68C98 37 86 18 75 14M22 68Q64 39 106 68"
            stroke="#22D3EE"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path d="M53 14C52 35 58 44 64 48C70 44 76 35 75 14" stroke="#2563EB" strokeWidth="1.5" />
          <circle cx="53" cy="14" r="3" fill="#22D3EE" />
          <circle cx="75" cy="14" r="3" fill="#22D3EE" />
          <circle cx="22" cy="68" r="3" fill="#22D3EE" />
          <circle cx="106" cy="68" r="3" fill="#A855F7" />
        </svg>
        <div className="relative z-10 mx-auto max-w-5xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">
            Your next chapter starts here
          </p>
          <h2 className="editorial-display mx-auto mt-5 max-w-4xl text-balance text-slate-50">
            Step into real roles and let your proof speak.
          </h2>
          <p className="portal-secondary mx-auto mt-5 max-w-2xl text-base leading-7 text-slate-300">
            Build evidence employers can follow from your projects to the skills you bring to work.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {[
              ["01", "Scan resume"],
              ["02", "Verify skills"],
              ["03", "Match India roles"],
            ].map(([number, label]) => (
              <span
                key={number}
                className="editorial-pill text-xs font-bold uppercase tracking-wide"
              >
                {number} · {label}
              </span>
            ))}
          </div>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link to="/auth" search={{ intent: "onboarding" }}>
              <Button className="h-12 rounded-full bg-cyan-300 px-6 font-bold text-slate-950 hover:bg-cyan-200">
                Start building proof <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
            <Link to="/jobs">
              <Button
                variant="outline"
                className="h-12 rounded-full border-slate-500/60 bg-slate-950/30 px-6 text-white hover:bg-slate-800"
              >
                Explore live roles
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair mx-auto max-w-7xl px-4 sm:px-6">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <h2 className="text-center font-display text-3xl font-bold">Questions students ask</h2>
        <Accordion type="single" collapsible className="mt-6">
          {FAQ.map((f) => (
            <AccordionItem key={f.q} value={f.q}>
              <AccordionTrigger className="text-left font-semibold">{f.q}</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-3xl rounded-2xl border border-border/60 bg-gradient-to-br from-primary/95 to-primary p-6 text-center text-primary-foreground shadow-md shadow-primary/10 sm:p-8">
          <h2 className="font-display text-3xl font-bold">Ready to earn a score you can prove?</h2>
          <p className="mt-2 text-primary-foreground">
            Takes 60 seconds to set up. Your first verified project can happen this week.
          </p>
          <Link to="/auth" search={{ intent: "onboarding" }}>
            <Button
              size="lg"
              variant="secondary"
              className="mt-6 h-12 rounded-full bg-background px-6 text-base text-foreground hover:bg-background/90"
            >
              Get started <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </Link>
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair mx-auto max-w-7xl px-4 sm:px-6">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      <footer className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 border-t border-border/70 py-8 md:grid-cols-[1fr_auto] md:items-start">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
              SkillBridge AI · Proof-first career engine
            </p>
            <h2 className="mt-3 font-display text-2xl font-bold tracking-tight">
              Make your next step count.
            </h2>
            <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              Turn what you have learned into evidence you can share with confidence.
            </p>
            <Link
              to="/employers"
              className="mt-4 inline-flex text-sm font-medium text-primary underline"
            >
              For employers
            </Link>
          </div>
          <nav
            aria-label="Student tools"
            className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-3"
          >
            {[
              ["/dashboard", "Dashboard"],
              ["/resume-scan", "Resume scan"],
              ["/skills", "Skill gaps"],
              ["/verify", "Verify proof"],
              ["/evidence", "Evidence"],
              ["/roadmap", "Roadmap"],
              ["/jobs", "Live jobs"],
              ["/interview", "AI interview"],
              ["/connections", "Connections"],
              ["/resume", "Resume"],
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <span>© {new Date().getFullYear()} SkillBridge AI · Verified, not claimed.</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-primary"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            Scroll up to top <ArrowUp className="h-3 w-3" />
          </button>
        </div>
      </footer>
    </div>
  );
}

function KineticRibbon() {
  const pathRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number | null = null;

    const updateRibbon = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        const path = pathRef.current;
        if (!path) return;
        if (motionPreference.matches) {
          path.style.removeProperty("stroke-dashoffset");
          path.style.removeProperty("transform");
          return;
        }

        const bounds = path.ownerSVGElement?.getBoundingClientRect();
        if (!bounds) return;
        const progress = Math.min(
          1,
          Math.max(0, (window.innerHeight - bounds.top) / (window.innerHeight + bounds.height)),
        );
        path.style.strokeDashoffset = String(-progress);
        path.style.transform = `translateY(${(progress * 8).toFixed(1)}px)`;
      });
    };

    window.addEventListener("scroll", updateRibbon, { passive: true });
    window.addEventListener("resize", updateRibbon, { passive: true });
    motionPreference.addEventListener("change", updateRibbon);
    updateRibbon();

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updateRibbon);
      window.removeEventListener("resize", updateRibbon);
      motionPreference.removeEventListener("change", updateRibbon);
    };
  }, []);

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-[30%] h-36 w-full opacity-35 dark:opacity-45"
      viewBox="0 0 1000 220"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="landing-ribbon" x1="0" x2="1">
          <stop stopColor="#2563EB" />
          <stop offset=".52" stopColor="#0EA5E9" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <path
        ref={pathRef}
        className="scroll-ribbon"
        d="M-20 150 C135 185 190 28 355 65 S585 205 730 112 S900 48 1020 74"
        pathLength="1"
        stroke="url(#landing-ribbon)"
        strokeLinecap="round"
        strokeWidth="8"
        fill="none"
      />
    </svg>
  );
}
