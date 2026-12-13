import { createFileRoute, Link } from "@tanstack/react-router";
import * as React from "react";
import {
  ArrowDown,
  CheckCircle2,
  ChevronDown,
  Circle,
  ArrowRight,
  ExternalLink,
  Target,
  Clock3,
  LockKeyhole,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { AnimatedCircularProgress } from "@/components/ui/animated-circular-progress";
import { NumberTicker } from "@/components/ui/number-ticker";
import { cn } from "@/lib/utils";
import {
  getConnections,
  loadConnectionsForAuthenticatedUser,
  type Skill,
  type Student,
  type VerificationRecord,
} from "@/lib/skillbridge-store";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import { useServerFn } from "@tanstack/react-start";
import {
  getRoadmapStatus,
  loadOrCreateRoadmap,
  updateRoadmapStep,
  type PersistedRoadmapStep,
} from "@/lib/supabase/roadmap";
import { getConnectionCompletionState } from "@/lib/roadmap-generator";

export const Route = createFileRoute("/roadmap")({
  head: () => ({
    meta: [
      { title: "Your roadmap — SkillBridge AI" },
      {
        name: "description",
        content:
          "A sequenced, checklist-style plan that takes you from where you are to job-ready.",
      },
      { property: "og:title", content: "Your roadmap — SkillBridge AI" },
      {
        property: "og:description",
        content: "One step at a time — a plain-language plan to reach your target role.",
      },
    ],
  }),
  component: RoadmapPage,
});

type Step = PersistedRoadmapStep & { detail: string; appId: string };

type StepAction = {
  label: string;
  to: "/onboarding" | "/connections" | "/projects" | "/resume" | "/interview" | "/jobs";
};

const ROADMAP_PHASES = [
  {
    id: "foundation",
    label: "Foundation",
    title: "Foundation",
    eyebrow: "PHASE 01 · FOUNDATION",
    description: "Set your direction and prove the technical fundamentals your target role needs.",
  },
  {
    id: "build-proof",
    label: "Build Proof",
    title: "Build Proof",
    eyebrow: "PHASE 02 · BUILD PROOF",
    description: "Apply your skills in projects, evaluations, and production-minded work.",
  },
  {
    id: "interview-ready",
    label: "Interview Ready",
    title: "Interview & Career Ready",
    eyebrow: "PHASE 03 · INTERVIEW READY",
    description: "Bring verified evidence into your resume, interviews, and applications.",
  },
] as const;

type PhaseFilter = "all" | number;

function phaseIndexForStep(index: number, total: number) {
  const foundationEnd = Math.round((total * 5) / 13);
  const buildProofEnd = Math.round((total * 10) / 13);
  return index < foundationEnd ? 0 : index < buildProofEnd ? 1 : 2;
}

function roadmapSkillName(step: Step): string | undefined {
  if (!step.appId.startsWith("core-") && !step.appId.startsWith("helpful-")) return undefined;
  return step.title.replace(/^(Verify|Strengthen|Verified)\s+/, "");
}

function suggestedEffort(step: Step) {
  switch (step.appId) {
    case "profile":
    case "connect":
      return "10–20 min";
    case "resume":
      return "20–30 min";
    case "interview":
      return "30–45 min";
    case "apply":
      return "15–30 min";
    default:
      return "1–3 hrs";
  }
}

function estimatedEffortHours(step: Step) {
  switch (step.appId) {
    case "profile":
    case "connect":
      return 0.25;
    case "resume":
      return 0.4;
    case "interview":
      return 0.625;
    case "apply":
      return 0.375;
    default:
      return 2;
  }
}

function proofPreviewForStep(step: Step) {
  const title = step.title.toLowerCase();
  if (step.appId === "profile") return "A complete profile with a clear target role";
  if (step.appId === "connect") return "A linked GitHub, coding, or certificate profile";
  if (step.appId === "resume") return "A resume generated from verified skills and evidence";
  if (step.appId === "interview") return "A focused practice session and notes on your answers";
  if (step.appId === "apply") return "An evidence-backed application reviewed and approved by you";
  if (/statistics|mathematics|math/.test(title))
    return "A timed assessment or reproducible notebook with explained results";
  if (/numpy|pandas|data/.test(title))
    return "A reproducible analysis notebook with clean data and tested transformations";
  if (/deep learning|machine learning|model/.test(title))
    return "A working model, held-out evaluation, and a short error analysis";
  if (/api|fastapi/.test(title)) return "A documented API with working endpoints and passing tests";
  if (/docker|container/.test(title))
    return "A Dockerfile and repeatable run instructions for your project";
  if (/python/.test(title))
    return "A GitHub repo with a clear README, tests, and a working example";
  return "A verified evidence link with a clear explanation of your contribution";
}

function proofTipForStep(step: Step) {
  const title = step.title.toLowerCase();
  if (/statistics|mathematics|math/.test(title))
    return "Show your reasoning, assumptions, and how you checked the result—not just the final answer.";
  if (/numpy|pandas|data/.test(title))
    return "Include the source data, reproducible steps, and checks for missing or invalid values.";
  if (/deep learning|machine learning|model/.test(title))
    return "Compare against a baseline and explain the metrics, data split, and errors you found.";
  if (/api|fastapi/.test(title))
    return "Include endpoint docs, input validation, error handling, and automated tests.";
  if (/docker|container/.test(title))
    return "Document the build and run commands so another person can reproduce the environment.";
  if (/python/.test(title))
    return "Keep the repository focused: a readable README, meaningful tests, and one runnable example.";
  if (step.appId === "resume")
    return "Keep each claim tied to verified evidence and make the result easy to scan.";
  if (step.appId === "interview")
    return "Practise describing the problem, your decisions, trade-offs, and what you would improve.";
  if (step.appId === "apply")
    return "Check every statement against your evidence and approve the draft only when it is accurate.";
  return "Choose a concrete artifact, describe your contribution, and link to evidence a reviewer can inspect.";
}

function actionForStep(step: Step): StepAction {
  if (step.appId.startsWith("core-") || step.appId.startsWith("helpful-")) {
    return { label: "Verify with a proof project", to: "/projects" };
  }
  switch (step.appId) {
    case "profile":
      return { label: "Set up your profile", to: "/onboarding" };
    case "connect":
      return { label: "Connect your accounts", to: "/connections" };
    case "resume":
      return { label: "Generate your resume", to: "/resume" };
    case "interview":
      return { label: "Open AI chatbot", to: "/interview" };
    case "apply":
      return { label: "Browse matched jobs", to: "/jobs" };
    default:
      return { label: "Start a proof project", to: "/projects" };
  }
}

function RoadmapPage() {
  const loadRoadmap = useServerFn(loadOrCreateRoadmap);
  const saveStep = useServerFn(updateRoadmapStep);
  const [skills, setSkills] = React.useState<Skill[]>([]);
  const [student, setStudent] = React.useState<Student | null>(null);
  const [steps, setSteps] = React.useState<Step[]>([]);
  const [progressPercentage, setProgressPercentage] = React.useState(0);
  const [verificationRecords, setVerificationRecords] = React.useState<VerificationRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = React.useState(false);
  const [recordsError, setRecordsError] = React.useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = React.useState<PhaseFilter>("all");
  const [actionableOnly, setActionableOnly] = React.useState(false);
  const [expandedEvidenceId, setExpandedEvidenceId] = React.useState<string | null>(null);
  const [activePhase, setActivePhase] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    async function loadProfile(): Promise<Student | null> {
      try {
        const { student: profileStudent } = await getAuthenticatedProfile();
        if (!cancelled) setStudent(profileStudent);
        return profileStudent;
      } catch {
        if (!cancelled) setStudent(null);
        return null;
      }
    }

    void loadConnectionsForAuthenticatedUser().catch((error: unknown) => {
      console.error("[ROADMAP_CONNECTIONS_LOAD_DIAG]", error);
    });

    void Promise.all([loadProfile(), getAuthenticatedSkillProgress()])
      .then(async ([, authenticatedSkills]) => {
        setSkills(authenticatedSkills);
        const roadmap = await loadRoadmap({ data: {} });
        if (!cancelled) {
          const normalizedSteps = roadmap.steps.map((step) => ({
            ...step,
            detail: step.description ?? "",
          }));
          const normalizedProgress = normalizedSteps.length
            ? Math.round(
                normalizedSteps.reduce((total, step) => total + (step.completed ? 100 : 0), 0) /
                  normalizedSteps.length,
              )
            : 0;
          setProgressPercentage(normalizedProgress);
          setSteps(normalizedSteps);
        }
      })
      .catch((error: unknown) => {
        console.error("[ROADMAP_LOAD_DIAG]", error);
      });

    return () => {
      cancelled = true;
    };
  }, [loadRoadmap]);

  React.useEffect(() => {
    let active = true;
    setRecordsLoading(true);
    void getAuthenticatedVerificationRecords()
      .then((records) => {
        if (active) {
          setVerificationRecords(records);
          setRecordsError(null);
        }
      })
      .catch((error: unknown) => {
        console.error("[ROADMAP_RECORDS_LOAD_DIAG]", error);
        if (active) {
          setVerificationRecords([]);
          setRecordsError(
            error instanceof Error ? error.message : "Could not load verification records.",
          );
        }
      })
      .finally(() => {
        if (active) setRecordsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const isDone = (step: Step) => step.completed;
  const completed = steps.filter(isDone).length;
  const pct = steps.length ? Math.round((completed / steps.length) * 100) : progressPercentage;

  const toggle = async (id: string) => {
    const step = steps.find((item) => item.id === id);
    if (!step || step.status.toLowerCase() === "locked") return;
    const isConnectStep = step.title === "Connect your accounts";
    const connectIsCompleteAccordingToEvidence =
      getConnectionCompletionState(getConnections()).isComplete;
    if (isConnectStep && !connectIsCompleteAccordingToEvidence) {
      return;
    }
    try {
      const updated = await saveStep({ data: { stepId: id, completed: !step.completed } });
      setSteps((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                status: updated.status,
                progress_percentage: updated.progress_percentage,
                completed: updated.status === "completed",
              }
            : item,
        ),
      );
      setProgressPercentage((current) =>
        Math.round(
          steps.reduce(
            (total, item) =>
              total + (item.id === id ? updated.progress_percentage : item.progress_percentage),
            0,
          ) / steps.length,
        ),
      );
    } catch (error) {
      console.error("[ROADMAP_STEP_UPDATE_DIAG]", error);
    }
  };

  const roadmapStatus = getRoadmapStatus(
    steps.map((step) => ({ ...step, completed: isDone(step) })),
  );
  const nextStep = steps.find((step) => !isDone(step) && step.status.toLowerCase() !== "locked");
  const nextIndex = nextStep ? steps.findIndex((step) => step.id === nextStep.id) : -1;
  const isRoadmapEmpty = roadmapStatus.isEmpty;
  const isRoadmapComplete = roadmapStatus.isComplete;

  const skillForStep = (step: Step) => {
    const skillName = roadmapSkillName(step);
    return skillName
      ? skills.find((skill) => skill.name.toLowerCase() === skillName.toLowerCase())
      : undefined;
  };

  const categoryForStep = (step: Step, skill?: Skill) => {
    if (skill?.category) return skill.category;
    if (step.appId === "profile" || step.appId === "connect") return "Career foundation";
    if (step.appId === "resume") return "Personal brand";
    if (step.appId === "interview") return "Career guidance";
    if (step.appId === "apply") return "Job search";
    return "Career milestone";
  };

  const phaseGroups = React.useMemo(
    () =>
      ROADMAP_PHASES.map((phase, phaseIndex) => ({
        ...phase,
        phaseIndex,
        milestones: steps.flatMap((step, stepIndex) =>
          phaseIndexForStep(stepIndex, steps.length) === phaseIndex ? [{ step, stepIndex }] : [],
        ),
      })),
    [steps],
  );
  const visiblePhaseGroups = phaseGroups
    .map((group) => ({
      ...group,
      visibleMilestones: group.milestones.filter(
        ({ stepIndex }) =>
          (!actionableOnly || stepIndex === nextIndex) &&
          (phaseFilter === "all" || phaseFilter === group.phaseIndex),
      ),
    }))
    .filter((group) => group.visibleMilestones.length > 0);
  const completionRatio = steps.length ? Math.round((completed / steps.length) * 100) : 0;
  const remainingEffortHours = steps
    .filter((step) => !isDone(step) && step.status.toLowerCase() !== "locked")
    .reduce((total, step) => total + estimatedEffortHours(step), 0);
  const verifiedSkills = skills.filter((skill) => skill.status === "verified");
  const activeSkillName = nextStep ? roadmapSkillName(nextStep) : undefined;

  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const chapters = document.querySelectorAll<HTMLElement>("[data-roadmap-phase]");
    if (!chapters.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (left, right) =>
              Math.abs(left.boundingClientRect.top - window.innerHeight * 0.28) -
              Math.abs(right.boundingClientRect.top - window.innerHeight * 0.28),
          )[0];
        const phase = visible?.target.getAttribute("data-roadmap-phase");
        if (phase !== null && phase !== undefined) setActivePhase(Number(phase));
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: [0, 0.1, 0.35] },
    );

    chapters.forEach((chapter) => observer.observe(chapter));
    return () => observer.disconnect();
  }, [phaseFilter, actionableOnly, steps.length]);

  const scrollBehavior = (): ScrollBehavior =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const jumpTo = (elementId: string) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById(elementId)?.scrollIntoView({
          behavior: scrollBehavior(),
          block: "start",
        });
      });
    });
  };
  const jumpToChapter = (phaseIndex: number) => {
    setPhaseFilter("all");
    setActionableOnly(false);
    setActivePhase(phaseIndex);
    jumpTo(`roadmap-phase-${phaseIndex}`);
  };
  const jumpToMilestone = (stepId: string) => {
    setPhaseFilter("all");
    setActionableOnly(false);
    jumpTo(`roadmap-step-${stepId}`);
  };

  return (
    <AppShell>
      <div className="space-y-8 pb-8">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 z-0 h-36 w-full max-w-4xl opacity-30"
            viewBox="0 0 960 180"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="roadmap-hero-ribbon" x1="0" x2="1">
                <stop stopColor="#2563EB" />
                <stop offset=".52" stopColor="#0EA5E9" />
                <stop offset="1" stopColor="#22D3EE" />
              </linearGradient>
            </defs>
            <path
              className="kinetic-ribbon"
              d="M-20 142C130 30 180 158 330 88S520 18 640 90 810 160 980 34"
              pathLength="1"
              fill="none"
              stroke="url(#roadmap-hero-ribbon)"
              strokeWidth="2"
            />
          </svg>
          <div className="relative z-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="max-w-3xl space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                <Target aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                Target track • {student?.targetRole || "Set a target role"}
              </p>
              <div>
                <h1 className="editorial-display">Your Proof Roadmap</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                  A sequenced journey from your current skills to clear, employer-ready evidence.
                </p>
              </div>
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary sm:text-sm">
                {completed} / {steps.length} milestones verified
              </p>
            </div>
            <div className="glass-panel flex items-center gap-4 rounded-2xl border p-4 sm:gap-5 sm:p-5">
              <AnimatedCircularProgress value={pct} size={84} strokeWidth={8} />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Journey readiness
                </p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                  <NumberTicker value={pct} />%
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {steps.length - completed} milestones to go
                </p>
              </div>
            </div>
          </div>
        </header>

        <section aria-label="Readiness and effort summary" className="grid gap-3 md:grid-cols-3">
          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Verified milestones
            </p>
            <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">
              {completed}
              <span className="ml-1 text-base font-semibold text-muted-foreground">
                / {steps.length}
              </span>
            </p>
            <div
              role="progressbar"
              aria-label="Verified milestone progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={completionRatio}
              className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#22D3EE] transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${completionRatio}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{completionRatio}% of the journey</p>
          </article>

          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Active focus
            </p>
            <p className="mt-2 line-clamp-2 min-h-12 font-display text-lg font-bold">
              {nextStep?.title ??
                (isRoadmapEmpty ? "Your roadmap is getting ready" : "Every milestone complete")}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3 rounded-full"
              disabled={!nextStep}
              onClick={() => nextStep && jumpToMilestone(nextStep.id)}
            >
              Jump to active step <ArrowDown className="ml-1 h-3.5 w-3.5" />
            </Button>
          </article>

          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Remaining estimated effort
            </p>
            <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">
              {remainingEffortHours.toFixed(1)}
              <span className="ml-1 text-base font-semibold text-muted-foreground">hrs</span>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Estimated across upcoming milestones
            </p>
          </article>
        </section>

        <section
          aria-label="Filter roadmap milestones"
          className="glass-panel flex flex-wrap items-center gap-2 rounded-2xl border p-3 sm:p-4"
        >
          <span className="mr-1 w-full font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground sm:w-auto">
            Focus journey
          </span>
          <Button
            type="button"
            size="sm"
            variant={phaseFilter === "all" ? "default" : "outline"}
            className="rounded-full"
            aria-pressed={phaseFilter === "all"}
            onClick={() => setPhaseFilter("all")}
          >
            All Phases ({steps.length})
          </Button>
          {phaseGroups.map((phase) => (
            <Button
              key={phase.id}
              type="button"
              size="sm"
              variant={phaseFilter === phase.phaseIndex ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={phaseFilter === phase.phaseIndex}
              onClick={() => setPhaseFilter(phase.phaseIndex)}
            >
              Phase {String(phase.phaseIndex + 1).padStart(2, "0")} • {phase.label} (
              {phase.milestones.length})
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant={actionableOnly ? "default" : "outline"}
            className="rounded-full"
            aria-pressed={actionableOnly}
            onClick={() => setActionableOnly((current) => !current)}
          >
            Actionable Next {nextStep ? "(1)" : "(0)"}
          </Button>
        </section>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <header className="page-intro mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">
                The path forward
              </p>
              <h2 id="journey-heading" className="mt-1 font-display text-2xl font-bold">
                Three chapters. One proof-first journey.
              </h2>
            </div>
            <p className="mr-4 text-sm text-muted-foreground sm:mr-5">
              {nextStep ? (
                <>
                  Next: <span className="font-semibold text-foreground">{nextStep.title}</span>
                </>
              ) : isRoadmapEmpty ? (
                "Roadmap not available yet"
              ) : (
                "Every milestone is complete"
              )}
            </p>
          </header>

          <div className="grid grid-cols-1 gap-6 items-start lg:grid-cols-[minmax(0,1fr)_320px]">
            <section aria-labelledby="journey-heading" className="min-w-0">
              <div className="relative">
                {isRoadmapEmpty ? (
                  <div className="glass-card rounded-2xl border border-dashed p-6 text-sm text-muted-foreground sm:p-8">
                    Your roadmap is still being prepared. Set a target role during onboarding to
                    create milestones for your journey.
                  </div>
                ) : visiblePhaseGroups.length > 0 ? (
                  <div className="relative z-10 space-y-7">
                    {visiblePhaseGroups.map((phase, phasePosition) => {
                      const phaseCompleted = phase.milestones.filter(({ step }) =>
                        isDone(step),
                      ).length;

                      return (
                        <React.Fragment key={phase.id}>
                          {phasePosition > 0 && (
                            <div aria-hidden="true" className="editorial-crosshair">
                              <span>+</span>
                              <span>+</span>
                              <span>+</span>
                              <span>+</span>
                            </div>
                          )}
                          <section
                            id={`roadmap-phase-${phase.phaseIndex}`}
                            data-roadmap-phase={phase.phaseIndex}
                            aria-labelledby={`roadmap-phase-title-${phase.phaseIndex}`}
                            className="scroll-mt-24"
                          >
                            <header className="glass-panel mb-4 rounded-2xl border p-4 sm:p-5">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                                    {phase.eyebrow}
                                  </p>
                                  <h3
                                    id={`roadmap-phase-title-${phase.phaseIndex}`}
                                    className="mt-1 font-display text-xl font-bold sm:text-2xl"
                                  >
                                    Chapter {String(phase.phaseIndex + 1).padStart(2, "0")} —{" "}
                                    {phase.title}
                                  </h3>
                                </div>
                                <span className="rounded-full bg-success/10 px-3 py-1 text-xs font-bold text-success">
                                  {phaseCompleted}/{phase.milestones.length} complete
                                </span>
                              </div>
                              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                                {phase.description}
                              </p>
                            </header>

                            <ol className="mt-4 space-y-4">
                              {phase.visibleMilestones.map(
                                ({ step, stepIndex }, milestonePosition) => {
                                  const complete = isDone(step);
                                  const isLocked = step.status.toLowerCase() === "locked";
                                  const isCurrent = stepIndex === nextIndex && !isLocked;
                                  const isUpcoming = !complete && !isCurrent && !isLocked;
                                  const isExpanded = expandedEvidenceId === step.id;
                                  const skill = skillForStep(step);
                                  const skillName = roadmapSkillName(step);
                                  const linkedRecords = skillName
                                    ? verificationRecords.filter(
                                        (record) =>
                                          record.skillName.toLowerCase() ===
                                          skillName.toLowerCase(),
                                      )
                                    : [];
                                  const action = actionForStep(step);
                                  const evidencePanelId = `roadmap-evidence-${step.id}`;
                                  const statusLabel = complete
                                    ? "Verified"
                                    : isCurrent
                                      ? "Current Focus"
                                      : isLocked
                                        ? "Locked"
                                        : "Upcoming";

                                  return (
                                    <li
                                      id={`roadmap-step-${step.id}`}
                                      key={step.id}
                                      aria-current={isCurrent ? "step" : undefined}
                                      className="scroll-mt-24 grid grid-cols-[44px_minmax(0,1fr)] gap-4"
                                    >
                                      <div className="relative flex w-11 justify-center">
                                        {milestonePosition < phase.visibleMilestones.length - 1 && (
                                          <span
                                            aria-hidden="true"
                                            className="absolute left-1/2 top-4 bottom-[-2rem] z-0 w-[2px] -translate-x-1/2 bg-sky-500/50"
                                          />
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => void toggle(step.id)}
                                          disabled={isLocked}
                                          aria-pressed={complete}
                                          aria-label={
                                            complete
                                              ? `Mark ${step.title} as not done`
                                              : `Mark ${step.title} as done`
                                          }
                                          title={
                                            isLocked
                                              ? step.description ||
                                                "Complete the prerequisite milestone to unlock this step."
                                              : undefined
                                          }
                                          className={cn(
                                            "relative z-10 mx-auto flex h-8 w-8 items-center justify-center rounded-full border-4 border-background transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed",
                                            complete && "bg-success text-success-foreground",
                                            isCurrent &&
                                              "bg-cyan-700 text-white shadow-[0_0_0_6px_rgba(34,211,238,0.18)] dark:bg-cyan-300 dark:text-slate-950",
                                            isUpcoming &&
                                              "glass-card text-muted-foreground hover:text-foreground",
                                            isLocked && "bg-muted text-muted-foreground",
                                          )}
                                        >
                                          {complete ? (
                                            <CheckCircle2 className="h-5 w-5" />
                                          ) : isLocked ? (
                                            <LockKeyhole className="h-4 w-4" />
                                          ) : (
                                            <span className="text-sm font-bold tabular-nums">
                                              {stepIndex + 1}
                                            </span>
                                          )}
                                        </button>
                                      </div>

                                      <article
                                        className={cn(
                                          "glass-card min-w-0 overflow-hidden rounded-2xl border transition-[border-color,box-shadow,background-color] duration-300",
                                          complete && "opacity-90",
                                          isCurrent &&
                                            "glass-card-current border-cyan-600/50 shadow-[0_12px_36px_rgba(8,145,178,0.12)] dark:border-cyan-300/50 dark:shadow-[0_12px_36px_rgba(34,211,238,0.1)]",
                                        )}
                                      >
                                        <div className="p-4 sm:p-5">
                                          <div className="flex flex-wrap items-center gap-2.5">
                                            <span className="rounded-full bg-primary-soft px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.1em] text-primary">
                                              PHASE {String(phase.phaseIndex + 1).padStart(2, "0")}{" "}
                                              • {phase.label.toUpperCase()}
                                            </span>
                                            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                                              MILESTONE {String(stepIndex + 1).padStart(2, "0")}
                                            </span>
                                            <span
                                              title={
                                                isLocked
                                                  ? step.description ||
                                                    "Complete the prerequisite milestone to unlock this step."
                                                  : undefined
                                              }
                                              className={cn(
                                                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                                                complete &&
                                                  "bg-success/10 text-success dark:bg-success/15",
                                                isCurrent &&
                                                  "bg-cyan-100 text-cyan-950 dark:bg-cyan-300/15 dark:text-cyan-200",
                                                isUpcoming &&
                                                  "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                                                isLocked && "bg-muted text-muted-foreground",
                                              )}
                                            >
                                              {complete ? (
                                                <CheckCircle2 className="h-3.5 w-3.5" />
                                              ) : isLocked ? (
                                                <LockKeyhole className="h-3.5 w-3.5" />
                                              ) : isCurrent ? (
                                                <span
                                                  aria-hidden="true"
                                                  className="h-2 w-2 animate-pulse rounded-full bg-cyan-700 ring-2 ring-cyan-700/20 motion-reduce:animate-none dark:bg-cyan-200 dark:ring-cyan-200/20"
                                                />
                                              ) : (
                                                <Circle className="h-3 w-3" />
                                              )}
                                              {statusLabel}
                                            </span>
                                            <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                              <Clock3 className="h-3.5 w-3.5" />
                                              Sequence {stepIndex + 1} of {steps.length}
                                            </span>
                                          </div>

                                          <div className="mt-3">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                              <div className="min-w-0">
                                                <h4 className="font-display text-lg font-bold tracking-tight sm:text-xl">
                                                  {step.title}
                                                </h4>
                                                <p
                                                  className={cn(
                                                    "mt-1 max-w-2xl text-sm leading-6 text-muted-foreground",
                                                    isUpcoming && !isExpanded && "line-clamp-2",
                                                  )}
                                                >
                                                  {step.detail}
                                                </p>
                                              </div>
                                            </div>
                                          </div>

                                          <div className="mt-3 flex flex-wrap items-center gap-2">
                                            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium capitalize text-muted-foreground">
                                              {categoryForStep(step, skill)}
                                            </span>
                                            <span className="rounded-full border border-border/70 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                                              Est. {suggestedEffort(step)}
                                            </span>
                                            {skill?.evidenceCount ? (
                                              <span className="text-xs text-muted-foreground">
                                                {skill.evidenceCount} evidence item
                                                {skill.evidenceCount === 1 ? "" : "s"}
                                              </span>
                                            ) : null}
                                          </div>

                                          <div className="mt-4 rounded-xl border border-dashed border-border/80 bg-background/45 px-3 py-2.5">
                                            <p className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-primary">
                                              What counts as proof
                                            </p>
                                            <p className="mt-1 text-sm leading-5">
                                              {proofPreviewForStep(step)}
                                            </p>
                                          </div>

                                          <div className="mt-4 flex flex-wrap items-center gap-2">
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              className="rounded-full"
                                              aria-expanded={isExpanded}
                                              aria-controls={evidencePanelId}
                                              onClick={() =>
                                                setExpandedEvidenceId((current) =>
                                                  current === step.id ? null : step.id,
                                                )
                                              }
                                            >
                                              Review evidence
                                              <ChevronDown
                                                className={cn(
                                                  "ml-1 h-3.5 w-3.5 transition-transform",
                                                  isExpanded && "rotate-180",
                                                )}
                                              />
                                            </Button>
                                            {skillName ? (
                                              <Link
                                                to="/verify"
                                                search={{ skill: skillName }}
                                                className="editorial-pill text-xs font-semibold"
                                              >
                                                Verify proof{" "}
                                                <ArrowRight className="ml-1 h-3.5 w-3.5" />
                                              </Link>
                                            ) : null}
                                          </div>

                                          {isExpanded && (
                                            <div
                                              id={evidencePanelId}
                                              role="region"
                                              aria-label={`Evidence for ${step.title}`}
                                              className="glass-panel mt-4 space-y-4 rounded-2xl border p-4"
                                            >
                                              <div>
                                                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
                                                  Linked evidence records
                                                </p>
                                                {recordsLoading ? (
                                                  <p className="mt-2 text-sm text-muted-foreground">
                                                    Loading evidence records…
                                                  </p>
                                                ) : recordsError ? (
                                                  <p
                                                    role="alert"
                                                    className="mt-2 text-sm text-destructive"
                                                  >
                                                    {recordsError}
                                                  </p>
                                                ) : linkedRecords.length > 0 ? (
                                                  <ul className="mt-3 space-y-3">
                                                    {linkedRecords.map((record) => (
                                                      <li
                                                        key={record.id}
                                                        className="rounded-xl border border-border/70 bg-background/60 p-3"
                                                      >
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                          <span className="font-semibold">
                                                            {record.skillName} ·{" "}
                                                            {record.outcome === "not_verified"
                                                              ? "Not verified"
                                                              : record.outcome === "partial"
                                                                ? "Partial"
                                                                : "Verified"}
                                                          </span>
                                                          <span className="text-xs text-muted-foreground">
                                                            {new Date(
                                                              record.timestamp,
                                                            ).toLocaleDateString()}
                                                          </span>
                                                        </div>
                                                        <p className="mt-1 text-sm text-muted-foreground">
                                                          {record.evidenceSummary}
                                                        </p>
                                                        <div className="mt-2 flex flex-wrap gap-3">
                                                          <Link
                                                            to="/v/$token"
                                                            params={{ token: record.token }}
                                                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                                          >
                                                            Open verification record
                                                            <ArrowRight className="h-3 w-3" />
                                                          </Link>
                                                          {record.evidenceUrl ? (
                                                            <a
                                                              href={record.evidenceUrl}
                                                              target="_blank"
                                                              rel="noreferrer"
                                                              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                                            >
                                                              Source evidence
                                                              <ExternalLink className="h-3 w-3" />
                                                            </a>
                                                          ) : null}
                                                        </div>
                                                      </li>
                                                    ))}
                                                  </ul>
                                                ) : (
                                                  <p className="mt-2 text-sm text-muted-foreground">
                                                    No verification record is linked to this
                                                    milestone yet.
                                                  </p>
                                                )}
                                              </div>
                                              <div className="rounded-xl bg-primary-soft/70 p-3">
                                                <p className="text-xs font-semibold">Proof tip</p>
                                                <p className="mt-1 text-sm leading-5 text-muted-foreground">
                                                  {proofTipForStep(step)}
                                                </p>
                                              </div>
                                              <Button asChild size="sm" className="rounded-full">
                                                <Link to="/verify" search={{ skill: skillName }}>
                                                  + Attach proof
                                                  <ArrowRight className="ml-1 h-3.5 w-3.5" />
                                                </Link>
                                              </Button>
                                            </div>
                                          )}

                                          {isCurrent && (
                                            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
                                              <Button asChild className="rounded-full">
                                                <Link to={action.to}>
                                                  {action.label}
                                                  <ArrowRight className="ml-1 h-4 w-4" />
                                                </Link>
                                              </Button>
                                              <Link
                                                to="/interview"
                                                className="text-sm font-semibold text-primary hover:underline"
                                              >
                                                Practice in AI coach
                                              </Link>
                                            </div>
                                          )}
                                        </div>
                                      </article>
                                    </li>
                                  );
                                },
                              )}
                            </ol>
                          </section>
                        </React.Fragment>
                      );
                    })}
                  </div>
                ) : (
                  <div className="glass-card rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
                    {actionableOnly
                      ? "There is no actionable next milestone right now. Your journey may be complete."
                      : "No milestones are available in this phase yet."}
                  </div>
                )}
              </div>
            </section>

            <aside className="space-y-4 lg:sticky lg:top-24">
              <section className="glass-card rounded-2xl border p-5" aria-label="Journey readiness">
                <div className="flex items-center gap-4">
                  <AnimatedCircularProgress value={pct} size={72} strokeWidth={7} />
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Live readiness
                    </p>
                    <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
                      {completed}/{steps.length}
                    </p>
                    <p className="text-xs text-muted-foreground">milestones verified</p>
                  </div>
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#22D3EE] transition-[width] duration-500 motion-reduce:transition-none"
                    style={{ width: `${completionRatio}%` }}
                  />
                </div>
              </section>

              <section className="glass-card rounded-2xl border p-5">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" />
                  <h2 className="font-display text-base font-bold">Journey minimap</h2>
                </div>
                <nav aria-label="Roadmap chapters and milestones" className="mt-4 space-y-2">
                  {phaseGroups.map((phase) => (
                    <div key={phase.id}>
                      <button
                        type="button"
                        aria-current={activePhase === phase.phaseIndex ? "location" : undefined}
                        onClick={() => jumpToChapter(phase.phaseIndex)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors hover:bg-accent/70",
                          activePhase === phase.phaseIndex
                            ? "bg-primary-soft text-primary"
                            : "text-muted-foreground",
                        )}
                      >
                        <span>
                          {String(phase.phaseIndex + 1).padStart(2, "0")} {phase.label}
                        </span>
                        <span className="tabular-nums">
                          {phase.milestones.filter(({ step }) => isDone(step)).length}/
                          {phase.milestones.length}
                        </span>
                      </button>
                      {activePhase === phase.phaseIndex && phase.milestones.length > 0 && (
                        <ol className="ml-3 mt-1 space-y-1 pl-3">
                          {phase.milestones.map(({ step, stepIndex }) => (
                            <li key={step.id}>
                              <button
                                type="button"
                                aria-current={step.id === nextStep?.id ? "step" : undefined}
                                onClick={() => jumpToMilestone(step.id)}
                                className={cn(
                                  "block w-full truncate rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-accent/70",
                                  step.id === nextStep?.id
                                    ? "font-semibold text-primary"
                                    : "text-muted-foreground",
                                )}
                              >
                                {String(stepIndex + 1).padStart(2, "0")} · {step.title}
                              </button>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ))}
                </nav>
              </section>

              <section className="rounded-2xl border border-primary/25 bg-primary-soft/70 p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Sparkles className="h-4 w-4" /> Next best action
                </div>
                <h2 className="mt-3 font-display text-lg font-bold">
                  {nextStep?.title ??
                    (isRoadmapComplete ? "Keep your proof current" : "Choose your track")}
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {nextStep
                    ? `Start with “${nextStep.title}”. A focused proof gives you a concrete signal to build on.`
                    : isRoadmapEmpty
                      ? "Set a target role to prepare a roadmap around the skills that matter next."
                      : "Review your verified work and bring it to the roles you want."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button asChild size="sm" className="rounded-full">
                    <Link to="/verify" search={{ skill: activeSkillName }}>
                      Verify a skill <ArrowRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="rounded-full">
                    <Link to="/skills">Review skill gaps</Link>
                  </Button>
                </div>
              </section>

              <section className="glass-card rounded-2xl border p-5">
                <h2 className="text-sm font-semibold">Journey legend</h2>
                <div className="mt-3 grid gap-2.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-success" /> Verified milestone
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-cyan-700 ring-2 ring-cyan-700/20 dark:bg-cyan-200" />
                    Current focus
                  </span>
                  <span className="flex items-center gap-2">
                    <Circle className="h-4 w-4" /> Upcoming milestone
                  </span>
                  <span className="flex items-center gap-2">
                    <LockKeyhole className="h-4 w-4" /> Locked by a dependency
                  </span>
                </div>
              </section>
            </aside>
          </div>
        </div>

        <section className="portal-obsidian portal-frame scroll-reveal full-bleed relative my-8 px-5 py-14 sm:px-8 sm:py-20">
          <div className="relative z-10 mx-auto max-w-5xl text-center">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
              Career launch portal · {completed}/{steps.length} milestones verified
            </p>
            <h2 className="editorial-display mx-auto mt-5 max-w-5xl text-balance text-slate-50">
              Ready for live roles?
            </h2>
            <p className="portal-secondary mx-auto mt-5 max-w-3xl text-base leading-7">
              {verifiedSkills.length > 0
                ? `You have ${verifiedSkills.length} verified skill${verifiedSkills.length === 1 ? "" : "s"} ready to bring into your next opportunity. Keep the evidence close and show how you built it.`
                : "Build your first verified skill, then bring the evidence into your resume, interviews, and applications."}
            </p>
            {verifiedSkills.length > 0 && (
              <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Verified skills">
                {verifiedSkills.slice(0, 6).map((skill) => (
                  <li
                    key={skill.id}
                    className="rounded-full border border-slate-500/60 bg-slate-950/50 px-3 py-1.5 text-xs font-semibold text-slate-100"
                  >
                    {skill.name}
                  </li>
                ))}
                {verifiedSkills.length > 6 && (
                  <li className="rounded-full border border-slate-500/60 bg-slate-950/50 px-3 py-1.5 text-xs font-semibold text-slate-100">
                    +{verifiedSkills.length - 6} more
                  </li>
                )}
              </ul>
            )}
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button
                asChild
                className="rounded-full bg-cyan-300 font-bold text-slate-950 hover:bg-cyan-200"
              >
                <Link to="/jobs">
                  Browse live roles <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="rounded-full border-slate-500/60 bg-slate-950/30 text-white hover:bg-slate-800"
              >
                <Link to="/interview">Practice interviews</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="rounded-full border-slate-500/60 bg-slate-950/30 text-white hover:bg-slate-800"
              >
                <Link to="/verify" search={{ skill: activeSkillName }}>
                  Start a proof project <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
