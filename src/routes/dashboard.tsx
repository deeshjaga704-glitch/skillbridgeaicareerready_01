import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertCircle,
  ArrowRight,
  Target,
  ShieldCheck,
  Activity,
  ChevronDown,
  Share2,
  Scale,
  Briefcase,
  Zap,
  CalendarPlus,
  FlaskConical,
  Timer,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { VerificationDepthBadge } from "@/components/verification-depth-badge";
import { ProofPassportShareModal } from "@/components/proof-passport-share-modal";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  computeReadiness,
  getSmoothedScore,
  saveSmoothedScore,
  type ActivityItem,
  type Connection,
  type Skill,
  type SkillStatus,
  type Student,
  type VerificationRecord,
  getVerificationLayerCount,
  loadConnectionsForAuthenticatedUser,
  completeDailyProofSprint,
  completeDailyMicroChallenge,
  createDailyProofSprintCalendarReminder,
  getDailyProofSprintDate,
  getActivity,
  getConnections,
  getDailyProofSprintWeekDates,
  getDailyProofSprintState,
  getRecords,
  getSkills,
  getStudent,
  getWeeklyQuestProgress,
  setDailyProofSprintLeaderboardOptIn,
  setActiveUserId,
  type DailyProofSprintState,
  type WeeklyQuestProgress,
} from "@/lib/skillbridge-store";
import { SkillStatusBadge } from "@/components/skill-status-badge";
import { SkillInventory } from "@/components/skill-inventory";
import { LearningTaskList } from "@/components/learning-task-list";
import { detectBrowserLocation } from "@/lib/jobs-location";
import { fetchLocationJobs } from "@/lib/jobs.server.functions";
import {
  rankedActions,
  roleReadiness,
  scoreFactors,
  skillLevel,
  skillState,
  freshnessLabel,
} from "@/lib/skillbridge-evidence";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecordCount,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import {
  completeAuthenticatedLearningTask,
  getAuthenticatedLearningTasks,
  type AuthenticatedLearningTasks,
} from "@/lib/supabase/learning-tasks";
import { registerDailyDebugAttempt } from "@/lib/daily-debug.functions";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Your dashboard — SkillBridge AI" },
      {
        name: "description",
        content:
          "Your verified readiness score, skill gaps, and the one next action that moves it most.",
      },
      { property: "og:title", content: "Your dashboard — SkillBridge AI" },
      {
        property: "og:description",
        content: "Readiness, gaps, and your next best action — all traceable to evidence.",
      },
    ],
  }),
  component: Dashboard,
});

function useSmoothedRange(target: { low: number; high: number }) {
  const [display, setDisplay] = useState(target);
  const { low: targetLow, high: targetHigh } = target;
  useEffect(() => {
    const targetScore = { low: targetLow, high: targetHigh };
    const prev = getSmoothedScore() ?? targetScore;
    setDisplay(prev);
    let cur = { ...prev };
    const tick = () => {
      const dl = targetScore.low - cur.low;
      const dh = targetScore.high - cur.high;
      if (Math.abs(dl) < 0.5 && Math.abs(dh) < 0.5) {
        cur = { ...targetScore };
        setDisplay(cur);
        saveSmoothedScore(cur);
        return;
      }
      cur = {
        low: cur.low + Math.sign(dl) * Math.min(Math.abs(dl) * 0.35, 3),
        high: cur.high + Math.sign(dh) * Math.min(Math.abs(dh) * 0.35, 3),
      };
      setDisplay({ low: cur.low, high: cur.high });
      raf = requestAnimationFrame(() => setTimeout(tick, 80));
    };
    let raf = requestAnimationFrame(() => setTimeout(tick, 120));
    return () => cancelAnimationFrame(raf);
  }, [targetLow, targetHigh]);
  return { low: Math.round(display.low), high: Math.round(display.high) };
}

const DAILY_SPRINT_CHECKS = [
  {
    title: "Boundary check",
    question: (skill: string) =>
      `For ${skill}, which is the strongest first step when a function receives empty or malformed input?`,
    options: [
      "Ignore the input and continue with the normal path.",
      "Validate at the boundary and add tests for empty and malformed cases.",
      "Catch every error and return a success-shaped default.",
    ],
    answer: 1,
  },
  {
    title: "Trade-off check",
    question: (skill: string) =>
      `Before changing a ${skill} implementation to make it faster, what should you do?`,
    options: [
      "Measure the current behavior, then weigh the improvement against complexity and freshness.",
      "Add a cache immediately so every request is faster.",
      "Rewrite the module in a lower-level language.",
    ],
    answer: 0,
  },
  {
    title: "Debugging check",
    question: (skill: string) =>
      `When a ${skill} change breaks one edge case, what is the most useful next move?`,
    options: [
      "Remove the failing case from the test suite.",
      "Patch the visible output without checking the input.",
      "Create a minimal reproduction, identify the assumption, and add a regression test.",
    ],
    answer: 2,
  },
  {
    title: "Data quality check",
    question: (skill: string) =>
      `For a ${skill} data workflow, what should you verify before trusting an aggregate?`,
    options: [
      "That the query or transform is as short as possible.",
      "Nulls, duplicates, join cardinality, and the expected grouping.",
      "Only that the output contains at least one row.",
    ],
    answer: 1,
  },
  {
    title: "Failure handling",
    question: (skill: string) =>
      `A ${skill} operation can fail temporarily. Which response is most reliable?`,
    options: [
      "Retry forever with no delay.",
      "Hide the error and report success.",
      "Bound retries, communicate failure clearly, and make retries safe where possible.",
    ],
    answer: 2,
  },
  {
    title: "Readable design",
    question: (skill: string) =>
      `Which change best improves confidence in a small ${skill} feature?`,
    options: [
      "Keep a clear contract and add focused tests for normal and edge behavior.",
      "Compress the implementation into fewer lines.",
      "Add extra configuration options before there is a use case.",
    ],
    answer: 0,
  },
  {
    title: "Security-minded input",
    question: (skill: string) =>
      `When ${skill} code handles user-controlled input, which choice is safest?`,
    options: [
      "Trust the client because it owns the interface.",
      "Validate and constrain input at the trusted boundary, then test invalid cases.",
      "Log the full input so failures are easier to inspect.",
    ],
    answer: 1,
  },
] as const;

const DEBUG_CHALLENGES = [
  {
    title: "Spot the bug",
    prompt: (role: string) =>
      `${role}: this retry loop can run forever. Which change makes the failure path safer?`,
    snippet: "while (!saved) { saved = await saveDraft(); }",
    options: [
      "Keep retrying until the service responds.",
      "Set a retry limit, add backoff, and report a final failure.",
      "Catch the error and return a successful result.",
    ],
    answer: 1,
  },
  {
    title: "State update",
    prompt: (role: string) =>
      `${role}: two quick clicks can overwrite each other. Which state update is reliable?`,
    snippet: "setCount(count + 1);",
    options: [
      "Use the previous-state updater: setCount(value => value + 1).",
      "Add a longer timeout before setting the value.",
      "Copy the value into another state variable first.",
    ],
    answer: 0,
  },
  {
    title: "Trade-off check",
    prompt: (role: string) =>
      `${role}: a slow database endpoint is reported. What is the best first step?`,
    snippet: "SELECT * FROM orders WHERE customer_id = ?",
    options: [
      "Add an index before checking the query plan.",
      "Rewrite the database layer in another language.",
      "Measure the query plan and workload before choosing a change.",
    ],
    answer: 2,
  },
] as const;

function getDailySprintCheck(date: string, skillName: string) {
  const dayNumber = Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
  const index =
    ((dayNumber % DAILY_SPRINT_CHECKS.length) + DAILY_SPRINT_CHECKS.length) %
    DAILY_SPRINT_CHECKS.length;
  const check = DAILY_SPRINT_CHECKS[index];
  return { ...check, question: check.question(skillName) };
}

function getDailyDebugChallenge(date: string, role: string) {
  const dayNumber = Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
  const index =
    ((dayNumber % DEBUG_CHALLENGES.length) + DEBUG_CHALLENGES.length) % DEBUG_CHALLENGES.length;
  const challenge = DEBUG_CHALLENGES[index];
  return { ...challenge, prompt: challenge.prompt(role) };
}

type DashboardSkillGroups = Record<SkillStatus, Skill[]>;

const DashboardSkillsMatrix = memo(function DashboardSkillsMatrix({
  grouped,
  records,
  freshnessBySkill,
  dueForRefresh,
  onShare,
}: {
  grouped: DashboardSkillGroups;
  records: VerificationRecord[];
  freshnessBySkill: ReadonlyMap<string, string>;
  dueForRefresh: ReadonlySet<string>;
  onShare: (skill: Skill) => void;
}) {
  return (
    <section className="dashboard-deferred-section glass-card mt-6 rounded-2xl border p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Your skills, by status</h2>
        <Link
          to="/skills"
          className="inline-flex min-h-9 items-center text-sm text-primary underline"
        >
          Full skill gap analysis
        </Link>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {(["verified", "in-review", "needs-evidence", "claimed"] as const)
          .filter((state) => grouped[state].length > 0)
          .map((state) => (
            <div key={state} className="glass-panel rounded-2xl border border-border/60 p-4">
              <SkillStatusBadge state={state} showHint />
              <ul className="mt-3 space-y-2">
                {grouped[state].map((skill) => (
                  <li key={skill.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{skill.name}</span>
                    {state === "verified" && (
                      <>
                        <VerificationDepthBadge
                          record={records.find(
                            (record) =>
                              record.id === skill.verificationRecordId ||
                              record.skillName.toLowerCase() === skill.name.toLowerCase(),
                          )}
                        />
                        <span className="text-xs text-muted-foreground">
                          {skillLevel(skill)} · {skill.confidenceLow}–{skill.confidenceHigh}% ·{" "}
                          {freshnessBySkill.get(skill.id)}
                        </span>
                        <div className="flex w-full flex-wrap items-center gap-x-3">
                          {dueForRefresh.has(skill.id) && (
                            <Link
                              to="/verify"
                              search={{ skill: skill.name, mode: "refresh" }}
                              className="inline-flex min-h-9 items-center text-xs font-semibold text-amber-800 underline dark:text-amber-200"
                            >
                              Due for Refresh · Quick 3-Q Refresh →
                            </Link>
                          )}
                          <button
                            type="button"
                            disabled={
                              !records.some(
                                (record) =>
                                  record.id === skill.verificationRecordId ||
                                  record.skillName.toLowerCase() === skill.name.toLowerCase(),
                              )
                            }
                            onClick={() => onShare(skill)}
                            className="ml-auto inline-flex min-h-9 items-center gap-1 text-xs text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Share2 className="h-3 w-3" /> Share Proof Card
                          </button>
                        </div>
                      </>
                    )}
                    {state !== "verified" && (
                      <Link
                        to="/verify"
                        search={{ skill: skill.name }}
                        className="ml-auto inline-flex min-h-9 items-center px-1 text-xs text-primary hover:underline"
                      >
                        Verify
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </div>
    </section>
  );
});

const DashboardWeeklyQuest = memo(function DashboardWeeklyQuest({
  progress,
}: {
  progress: WeeklyQuestProgress;
}) {
  const tasks = useMemo(
    () => [
      { label: "Verify 1 skill", done: progress.verifiedSkill },
      { label: "Log 1 evidence artifact", done: progress.evidenceArtifact },
      { label: "Complete 1 HR defense", done: progress.hrDefenseReplies >= 3 },
    ],
    [progress.evidenceArtifact, progress.hrDefenseReplies, progress.verifiedSkill],
  );
  const completedCount = tasks.filter((task) => task.done).length;

  return (
    <section className="dashboard-deferred-section glass-card mt-6 rounded-2xl border p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
            Weekly 3-Task Quest
          </p>
          <h2 className="mt-1 font-display text-lg font-bold">Ship &amp; Verify</h2>
        </div>
        <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold">
          {completedCount}/3 tasks
        </span>
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-3">
        {tasks.map(({ label, done }) => (
          <li
            key={label}
            className={`rounded-xl border px-3 py-3 text-sm ${
              done
                ? "border-emerald-700/30 bg-emerald-50 text-emerald-950 dark:border-emerald-300/30 dark:bg-emerald-950/50 dark:text-emerald-100"
                : "border-border/60 bg-background/50 text-foreground"
            }`}
          >
            <span className="mr-2 font-mono text-xs font-bold">{done ? "DONE" : "NEXT"}</span>
            {label}
            {label === "Complete 1 HR defense" && !done && (
              <span className="mt-1 block text-xs text-muted-foreground">
                {progress.hrDefenseReplies}/3 replies sent
              </span>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs font-semibold text-foreground">
        {progress.bonusAwarded
          ? "Weekly Momentum Bonus earned: +50 XP"
          : "Complete all three tasks this week to earn the +50 XP Weekly Momentum Bonus."}
      </p>
    </section>
  );
});

const DashboardRecentActivity = memo(function DashboardRecentActivity({
  activity,
}: {
  activity: ActivityItem[];
}) {
  return (
    <section className="dashboard-deferred-section mt-6">
      <div className="glass-card rounded-2xl border p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-teal-soft text-teal">
              <Activity className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold">Recent activity</h2>
              <p className="text-sm text-muted-foreground">Updates behind your readiness score</p>
            </div>
          </div>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground tabular-nums">
            {activity.length} updates
          </span>
        </div>
        <ol className="mt-3 divide-y divide-border/60">
          {activity.slice(0, 6).map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 py-3 text-sm first:pt-1">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{item.reason}</p>
                {item.detail && (
                  <p className="mt-0.5 text-sm text-muted-foreground">{item.detail}</p>
                )}
              </div>
              <time className="ml-auto text-xs tabular-nums text-muted-foreground">
                {new Date(item.at).toLocaleString()}
              </time>
            </li>
          ))}
          {activity.length === 0 && (
            <li className="py-4 text-sm text-muted-foreground">
              No recalculations yet. Connect an account to get started.
            </li>
          )}
        </ol>
      </div>
    </section>
  );
});

const DashboardDailyProofSprint = memo(function DashboardDailyProofSprint({
  state,
  today,
  sprintSkillName,
  sprintSkillNameForVerify,
  check,
  completed,
  highestImpactGap,
  role,
  disabled,
  onComplete,
  onCompleteMicroChallenge,
  onUpdateLeaderboardOptIn,
  onDownloadReminder,
}: {
  state: DailyProofSprintState;
  today: string;
  sprintSkillName: string;
  sprintSkillNameForVerify?: string;
  check: {
    title: string;
    question: string;
    options: readonly string[];
    answer: number;
    week: { date: string; label: string; completed: boolean; isToday: boolean }[];
    weeklyXp: number;
    weeklyXpProgress: number;
  };
  completed: boolean;
  highestImpactGap?: string;
  role: string;
  disabled: boolean;
  onComplete: (date: string) => void;
  onCompleteMicroChallenge: (date: string) => boolean;
  onUpdateLeaderboardOptIn: (optedIn: boolean) => void;
  onDownloadReminder: () => void;
}) {
  const registerDebugAttempt = useServerFn(registerDailyDebugAttempt);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<"sprint" | "debug">("sprint");
  const [debugAnswer, setDebugAnswer] = useState<number | null>(null);
  const [debugFeedback, setDebugFeedback] = useState<string | null>(null);
  const [debugSecondsRemaining, setDebugSecondsRemaining] = useState(60);
  const debugChallenge = useMemo(() => getDailyDebugChallenge(today, role), [role, today]);
  const debugCompleted = state.microChallengeCompletedDates.includes(today);

  useEffect(() => {
    setSelectedAnswer(null);
    setFeedback(null);
    setDebugAnswer(null);
    setDebugFeedback(null);
    setDebugSecondsRemaining(60);
  }, [sprintSkillName, today]);

  useEffect(() => {
    if (activePanel !== "debug" || debugCompleted || debugSecondsRemaining <= 0) return;
    const timer = window.setInterval(
      () => setDebugSecondsRemaining((remaining) => Math.max(0, remaining - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [activePanel, debugCompleted, debugSecondsRemaining]);

  const submitAnswer = () => {
    if (completed) return;
    if (selectedAnswer !== check.answer) {
      setFeedback("Not quite—review the options and try again.");
      return;
    }

    try {
      onComplete(today);
      setFeedback(
        "Correct. Today's proof sprint is complete; your readiness confidence includes a small boost.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't save today's proof sprint.",
      );
    }
  };

  const submitDebugAnswer = async () => {
    if (debugCompleted || debugSecondsRemaining <= 0) return;
    try {
      const result = await unwrapServerFnResponse(
        await registerDebugAttempt({ data: { date: today } }),
      );
      if (isRateLimitPayload(result)) {
        setDebugFeedback(result.error);
        return;
      }
      if (!result.accepted) throw new Error("This challenge attempt could not be checked.");
    } catch (error) {
      setDebugFeedback(
        error instanceof Error ? error.message : "This challenge attempt could not be checked.",
      );
      return;
    }

    if (debugAnswer !== debugChallenge.answer) {
      setDebugFeedback("Not quite. Review the trade-off and try again before the timer ends.");
      return;
    }
    setDebugFeedback(
      onCompleteMicroChallenge(today)
        ? "Correct. +20 XP added to this week's momentum."
        : "Your answer was correct, but we couldn't save the XP. Try again.",
    );
  };

  return (
    <section
      aria-labelledby="daily-proof-sprint-title"
      className="glass-card mb-8 overflow-hidden rounded-3xl border p-5 sm:p-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p
              id="daily-proof-sprint-title"
              className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary"
            >
              Daily proof sprint • 3 min
            </p>
            {completed ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-900 dark:border-emerald-300/30 dark:bg-emerald-950/60 dark:text-emerald-200">
                <ShieldCheck className="h-3 w-3" />
                Completed Today • Day {state.dailyStreakCount} Streak
              </span>
            ) : (
              <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">
                {state.dailyStreakCount > 0
                  ? `${state.dailyStreakCount}-day streak · keep it going`
                  : "A fresh proof prompt each day"}
              </span>
            )}
            {state.lastSprintCompletedDate === today &&
              state.freezeProtectedDates.includes(
                new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10),
              ) && (
                <span className="glass-pill rounded-full px-2.5 py-1 text-[10px] font-semibold">
                  Streak protected by 1 Freeze
                </span>
              )}
          </div>
          <h2 className="mt-3 font-display text-lg font-bold text-foreground">
            {sprintSkillName} · {check.title}
          </h2>
        </div>
        <Link to="/verify" search={{ skill: sprintSkillNameForVerify }} className="shrink-0">
          <Button variant="outline" className="min-h-11 rounded-full">
            Launch full layer check <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </Link>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-border/60 bg-background/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">7-Day Proof Strip</p>
            {state.streakFreezes > 0 && (
              <span className="rounded-full border border-emerald-700/30 bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-950 dark:border-emerald-300/30 dark:bg-emerald-950 dark:text-emerald-100">
                Streak Freeze Ready
                {state.streakFreezes > 1 ? ` · ${state.streakFreezes}` : ""}
              </span>
            )}
          </div>
          <ol aria-label="7-Day Proof Strip" className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2">
            {check.week.map(({ date, label, completed: dayCompleted, isToday }) => (
              <li
                key={date}
                aria-label={`${date}, ${dayCompleted ? "completed" : isToday ? "today" : "not completed"}`}
                className={`flex min-h-14 flex-col items-center justify-center rounded-xl border text-xs ${
                  dayCompleted
                    ? "border-emerald-700/40 bg-emerald-100 text-emerald-950 dark:border-emerald-300/40 dark:bg-emerald-950 dark:text-emerald-100"
                    : isToday
                      ? "border-cyan-700/50 bg-cyan-100 text-cyan-950 ring-1 ring-amber-500/70 dark:border-cyan-300/50 dark:bg-cyan-950 dark:text-cyan-100"
                      : "border-border/60 bg-background/60 text-muted-foreground"
                } ${isToday && dayCompleted ? "ring-1 ring-cyan-700 dark:ring-cyan-300" : ""}`}
              >
                <span className="font-mono font-bold">{label}</span>
                <span className="mt-0.5 text-[10px] tabular-nums">{Number(date.slice(-2))}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="space-y-3 rounded-2xl border border-border/60 bg-background/40 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-foreground">Weekly Momentum</p>
            <span className="font-mono text-xs font-bold tabular-nums text-foreground">
              {check.weeklyXp} / 365 XP
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Weekly proof sprint XP"
            aria-valuemin={0}
            aria-valuemax={365}
            aria-valuenow={check.weeklyXp}
            aria-valuetext={`${check.weeklyXp} of 365 XP`}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-700 to-emerald-700 transition-[width]"
              style={{ width: `${check.weeklyXpProgress}%` }}
            />
          </div>
          <Link
            to="/jobs"
            className="block rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5 hover:border-primary/50"
          >
            <span className="block text-xs font-bold text-foreground">
              1 Skill Away · Job Unlock
            </span>
            <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">
              Prove {highestImpactGap ?? sprintSkillName} to improve your {role} fit.
            </span>
          </Link>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Daily proof activities">
        <button
          type="button"
          role="tab"
          id="daily-sprint-tab"
          aria-controls="daily-sprint-panel"
          aria-selected={activePanel === "sprint"}
          onClick={() => setActivePanel("sprint")}
          className={`glass-pill min-h-11 rounded-full px-4 py-2.5 text-xs font-semibold ${activePanel === "sprint" ? "border-primary text-primary" : ""}`}
        >
          Daily Sprint
        </button>
        <button
          type="button"
          role="tab"
          id="daily-debug-tab"
          aria-controls="daily-debug-panel"
          aria-selected={activePanel === "debug"}
          onClick={() => {
            setDebugSecondsRemaining(60);
            setActivePanel("debug");
          }}
          className={`glass-pill inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold ${activePanel === "debug" ? "border-primary text-primary" : ""}`}
        >
          <FlaskConical className="h-3.5 w-3.5" />
          60s Debug Challenge
        </button>
      </div>

      {activePanel === "debug" ? (
        <div
          id="daily-debug-panel"
          role="tabpanel"
          aria-labelledby="daily-debug-tab"
          className="glass-card mt-4 rounded-2xl border p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="glass-pill rounded-full px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">
              {debugChallenge.title} · {role}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold tabular-nums">
              <Timer className="h-4 w-4" />{" "}
              {debugCompleted ? "Done today" : `${debugSecondsRemaining}s`}
            </span>
          </div>
          <p className="mt-3 text-base font-medium leading-7 text-foreground">
            {debugChallenge.prompt}
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-border/60 bg-background/70 p-3 font-mono text-xs text-foreground">
            <code>{debugChallenge.snippet}</code>
          </pre>
          <div
            role="group"
            aria-label="60-second debug challenge answers"
            className="mt-3 grid gap-2 md:grid-cols-3"
          >
            {debugChallenge.options.map((option, index) => (
              <button
                key={option}
                type="button"
                aria-pressed={debugAnswer === index}
                disabled={debugCompleted || debugSecondsRemaining === 0}
                onClick={() => {
                  setDebugAnswer(index);
                  setDebugFeedback(null);
                }}
                className={`min-h-12 rounded-xl border px-3 py-2 text-left text-xs font-medium leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-70 ${
                  debugAnswer === index
                    ? "border-primary bg-primary/10"
                    : "border-border/60 bg-background/50"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-xs text-muted-foreground">
              {debugFeedback ??
                (debugCompleted
                  ? "Today's bonus challenge is complete."
                  : debugSecondsRemaining === 0
                    ? "Time is up. Retry for another 60 seconds."
                    : "Solve one practical bug or trade-off to earn +20 XP once today.")}
            </p>
            {debugSecondsRemaining === 0 && !debugCompleted ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  setDebugSecondsRemaining(60);
                  setDebugAnswer(null);
                  setDebugFeedback(null);
                }}
              >
                Retry 60 seconds
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="rounded-full"
                disabled={debugAnswer === null || debugCompleted}
                onClick={submitDebugAnswer}
              >
                {debugCompleted ? "Completed" : "Check answer"}
                <Zap className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div
          id="daily-sprint-panel"
          role="tabpanel"
          aria-labelledby="daily-sprint-tab"
          className="mt-4"
        >
          <div
            role="group"
            aria-label="Today's sprint question"
            data-testid="daily-sprint-question"
            className="glass-card mt-5 rounded-2xl border border-primary/25 bg-background/70 p-4 shadow-sm sm:p-5"
          >
            <span className="glass-pill inline-flex rounded-full px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">
              TODAY&apos;S SPRINT QUESTION • {sprintSkillName}
            </span>
            <p className="mt-3 text-base font-medium leading-7 text-foreground sm:text-lg">
              {check.question}
            </p>
          </div>

          <div
            role="group"
            aria-label="Daily proof sprint answer"
            className="mt-4 grid gap-2 md:grid-cols-3"
          >
            {check.options.map((option, index) => (
              <button
                key={option}
                type="button"
                aria-pressed={selectedAnswer === index}
                disabled={completed}
                onClick={() => {
                  setSelectedAnswer(index);
                  setFeedback(null);
                }}
                className={`min-h-12 rounded-xl border px-3 py-2 text-left text-xs font-medium leading-5 text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default ${
                  selectedAnswer === index
                    ? "border-primary/60 bg-primary/10"
                    : "border-border/60 bg-background/50 hover:border-primary/40 hover:bg-primary/5"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              {feedback ??
                (completed
                  ? "You completed today's quick check. Your readiness confidence includes a small boost."
                  : "Choose the best answer to complete today's sprint and build your streak.")}
            </p>
            <Button
              type="button"
              size="sm"
              className="min-h-11 rounded-full sm:min-h-9"
              disabled={selectedAnswer === null || completed}
              onClick={submitAnswer}
            >
              {completed ? "Completed" : "Check answer"}
              {completed ? (
                <ShieldCheck className="ml-1.5 h-3.5 w-3.5" />
              ) : (
                <Zap className="ml-1.5 h-3.5 w-3.5" />
              )}
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <label className="flex min-h-11 items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                role="switch"
                aria-label="Show my streak on Campus Track Leaderboard"
                checked={state.optInTrackLeaderboard}
                disabled={disabled}
                onChange={(event) => onUpdateLeaderboardOptIn(event.target.checked)}
                className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              Show my streak on Campus Track Leaderboard
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/campus"
                className="inline-flex min-h-9 items-center text-xs font-semibold text-primary hover:underline"
              >
                View track leaderboard
              </Link>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={onDownloadReminder}
              >
                <CalendarPlus className="mr-1.5 h-3.5 w-3.5" />
                Add daily 3-min reminder (.ics)
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});

function Dashboard() {
  const navigate = useNavigate();
  const loadLearningTasks = useServerFn(getAuthenticatedLearningTasks);
  const completeLearningTask = useServerFn(completeAuthenticatedLearningTask);
  const loadLiveJobs = useServerFn(fetchLocationJobs);
  const [student, setStudent] = useState<Student | null>(getStudent);
  const [skills, setSkills] = useState<Skill[]>(getSkills);
  const [connections, setConnections] = useState<Connection[]>(getConnections);
  const [activity, setActivity] = useState<ActivityItem[]>(getActivity);
  const [records, setRecords] =
    useState<Awaited<ReturnType<typeof getAuthenticatedVerificationRecords>>>(getRecords);
  const [authenticatedEvidenceCount, setAuthenticatedEvidenceCount] = useState(
    () => getRecords().length,
  );
  const [learningTasks, setLearningTasks] = useState<AuthenticatedLearningTasks | null>(null);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [openRoleCount, setOpenRoleCount] = useState<number | null>(null);
  const [openRolesLoading, setOpenRolesLoading] = useState(true);
  const [openRolesError, setOpenRolesError] = useState(false);
  const [profileResolved, setProfileResolved] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openWhy, setOpenWhy] = useState(false);
  const [today, setToday] = useState(getDailyProofSprintDate);
  const [dailySprintState, setDailySprintState] =
    useState<DailyProofSprintState>(getDailyProofSprintState);
  const [weeklyQuestProgress, setWeeklyQuestProgress] = useState(getWeeklyQuestProgress);
  const [shareSkill, setShareSkill] = useState<Skill | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(getDailyProofSprintDate()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadDashboard() {
      try {
        const { user, student: profileStudent } = await getAuthenticatedProfile();
        if (cancelled) return;

        setActiveUserId(user.id);
        setStudent(profileStudent ?? getStudent());
        setSkills(getSkills());
        setRecords(getRecords());
        setConnections(getConnections());
        setActivity(getActivity());
        setDailySprintState(getDailyProofSprintState());
        setWeeklyQuestProgress(getWeeklyQuestProgress());
        setAuthenticatedEvidenceCount(getRecords().length);
        const [
          authenticatedSkills,
          authenticatedRecords,
          authenticatedConnections,
          evidenceRecordCount,
          taskResult,
        ] = await Promise.all([
          getAuthenticatedSkillProgress(),
          getAuthenticatedVerificationRecords(),
          loadConnectionsForAuthenticatedUser(),
          getAuthenticatedVerificationRecordCount(),
          loadLearningTasks({ data: {} })
            .then((data) => ({ ok: true as const, data }))
            .catch((error: unknown) => ({ ok: false as const, error })),
        ]);
        if (cancelled) return;
        setStudent(profileStudent ?? getStudent());
        setSkills(authenticatedSkills);
        setRecords(authenticatedRecords);
        setConnections(authenticatedConnections);
        setAuthenticatedEvidenceCount(evidenceRecordCount);
        if (taskResult.ok) {
          setLearningTasks(taskResult.data);
          setTasksError(null);
        } else {
          setTasksError(
            taskResult.error instanceof Error
              ? taskResult.error.message
              : "We couldn't load your learning tasks.",
          );
        }
        setLoadError(null);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "We couldn't load your account data.",
          );
        }
      } finally {
        if (!cancelled) setProfileResolved(true);
        if (!cancelled) setTasksLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [loadLearningTasks]);

  const targetRole = student?.targetRole?.trim() || "Software Engineer";
  const hasStudent = student !== null;

  useEffect(() => {
    if (!hasStudent || loadError) return;
    let active = true;
    setOpenRolesLoading(true);
    setOpenRolesError(false);
    const location =
      detectBrowserLocation(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language) ||
      "Remote";

    void loadLiveJobs({
      data: { location, role: targetRole },
    })
      .then((response) => {
        if (active) setOpenRoleCount(response.jobs.length);
      })
      .catch((error: unknown) => {
        if (active) {
          setOpenRolesError(true);
          console.error("[DASHBOARD_LIVE_JOBS_DIAG]", error);
        }
      })
      .finally(() => {
        if (active) setOpenRolesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasStudent, loadError, loadLiveJobs, targetRole]);

  const completeTask = async (taskId: string) => {
    setCompletingTaskId(taskId);
    try {
      const completedTask = await completeLearningTask({ data: { taskId } });
      if (!completedTask) throw new Error("That learning task is no longer available.");
      setLearningTasks((current) =>
        current
          ? {
              active: current.active.filter((task) => task.id !== taskId),
              completed: [completedTask, ...current.completed.filter((task) => task.id !== taskId)],
            }
          : current,
      );
      toast.success("Learning task completed");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't complete that learning task.",
      );
    } finally {
      setCompletingTaskId(null);
    }
  };

  const role = targetRole;
  const grouped = useMemo(
    () => ({
      verified: skills.filter((s) => skillState(s) === "verified"),
      "in-review": skills.filter((s) => skillState(s) === "in-review"),
      "needs-evidence": skills.filter((s) => skillState(s) === "needs-evidence"),
      claimed: skills.filter((s) => skillState(s) === "claimed"),
    }),
    [skills],
  );
  const skillCounts = useMemo(
    () => ({
      verified: grouped.verified.length,
      unverified: skills.length - grouped.verified.length,
      activeGaps: grouped["needs-evidence"].length + grouped.claimed.length,
    }),
    [grouped, skills.length],
  );
  const freshnessBySkill = useMemo(() => {
    const referenceTime = new Date(`${today}T00:00:00`).getTime();
    return new Map(
      skills.map((skill) => [skill.id, freshnessLabel(skill.lastVerifiedAt, referenceTime)]),
    );
  }, [skills, today]);
  const dueForRefresh = useMemo(() => {
    const refreshCutoff = new Date(`${today}T00:00:00`).getTime() - 30 * 86_400_000;
    return new Set(
      skills
        .filter(
          (skill) =>
            skill.status === "verified" &&
            skill.lastVerifiedAt &&
            Number.isFinite(Date.parse(skill.lastVerifiedAt)) &&
            Date.parse(skill.lastVerifiedAt) <= refreshCutoff,
        )
        .map((skill) => skill.id),
    );
  }, [skills, today]);
  const connectedAccountCount = useMemo(
    () => connections.filter((connection) => connection.connected).length,
    [connections],
  );
  const factors = useMemo(
    () => scoreFactors(skills, role, connectedAccountCount, records),
    [skills, role, connectedAccountCount, records],
  );
  const readinessFactors = useMemo(
    () => factors.map(({ value, max }) => ({ value, max })),
    [factors],
  );
  const sprintCompletedToday = useMemo(
    () => dailySprintState.lastSprintCompletedDate === today,
    [dailySprintState.lastSprintCompletedDate, today],
  );
  const readiness = useMemo(() => {
    const base = computeReadiness(skills, readinessFactors);
    return sprintCompletedToday
      ? {
          ...base,
          low: Math.min(100, base.low + 1),
          high: Math.min(100, base.high + 1),
        }
      : base;
  }, [skills, readinessFactors, sprintCompletedToday]);
  const smoothed = useSmoothedRange({ low: readiness.low, high: readiness.high });
  const roleFit = useMemo(() => roleReadiness(skills, role), [skills, role]);
  const actions = useMemo(() => rankedActions(skills, role), [skills, role]);
  const top = actions[0];
  const lastCalc = activity[0]?.at;
  const highestImpactGap = useMemo(
    () => top?.missingSkill ?? roleFit.missing[0]?.skill,
    [roleFit.missing, top],
  );
  const sprintSkill = useMemo(() => {
    const focusSkill = [...roleFit.reqs]
      .sort(
        (left, right) => Number(right.importance === "core") - Number(left.importance === "core"),
      )
      .map((requirement) =>
        skills.find(
          (candidate) =>
            skillState(candidate) !== "verified" &&
            candidate.name.toLowerCase() === requirement.skill.toLowerCase(),
        ),
      )
      .find((candidate): candidate is Skill => Boolean(candidate));
    return (
      focusSkill ??
      skills.find(
        (candidate) =>
          highestImpactGap && candidate.name.toLowerCase() === highestImpactGap.toLowerCase(),
      ) ??
      skills.find((candidate) => skillState(candidate) !== "verified") ??
      skills[0]
    );
  }, [highestImpactGap, roleFit.reqs, skills]);
  const sprintSkillName = useMemo(
    () => sprintSkill?.name ?? highestImpactGap ?? "your target skill",
    [highestImpactGap, sprintSkill],
  );
  const dailySprintCheck = useMemo(
    () => getDailySprintCheck(today, sprintSkillName),
    [sprintSkillName, today],
  );
  const proofWeek = useMemo(() => {
    const completedDates = new Set(dailySprintState.weeklyCompletedDates);
    return getDailyProofSprintWeekDates(today).map((date) => {
      const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
      return {
        date,
        label: ["S", "M", "T", "W", "T", "F", "S"][dayOfWeek],
        completed: date <= today && completedDates.has(date),
        isToday: date === today,
      };
    });
  }, [dailySprintState.weeklyCompletedDates, today]);
  const weeklyXp = useMemo(
    () => dailySprintState.weeklyXp + (weeklyQuestProgress.bonusAwarded ? 50 : 0),
    [dailySprintState.weeklyXp, weeklyQuestProgress.bonusAwarded],
  );
  const weeklyXpProgress = useMemo(() => Math.min(100, (weeklyXp / 365) * 100), [weeklyXp]);
  const sprintCheck = useMemo(
    () => ({ ...dailySprintCheck, week: proofWeek, weeklyXp, weeklyXpProgress }),
    [dailySprintCheck, proofWeek, weeklyXp, weeklyXpProgress],
  );
  const completeSprint = useCallback((date: string) => {
    const updatedState = completeDailyProofSprint(date);
    setDailySprintState(updatedState);
    toast.success(`Daily proof sprint complete — Day ${updatedState.dailyStreakCount} streak`);
  }, []);
  const completeMicroChallenge = useCallback((date: string) => {
    try {
      const updatedState = completeDailyMicroChallenge(date);
      setDailySprintState(updatedState);
      toast.success("Debug challenge complete — +20 XP");
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't save the debug challenge result.",
      );
      return false;
    }
  }, []);
  const downloadDailySprintReminder = useCallback(() => {
    if (typeof URL.createObjectURL !== "function") {
      toast.error("Calendar downloads are not supported in this browser.");
      return;
    }
    const calendar = createDailyProofSprintCalendarReminder(
      new URL("/dashboard", window.location.origin).toString(),
    );
    const calendarUrl = URL.createObjectURL(
      new Blob([calendar], { type: "text/calendar;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = calendarUrl;
    link.download = "skillbridge-daily-proof-sprint.ics";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(calendarUrl), 0);
    toast.success("Daily proof sprint reminder downloaded");
  }, []);
  const updateTrackLeaderboardOptIn = useCallback((optedIn: boolean) => {
    try {
      setDailySprintState(setDailyProofSprintLeaderboardOptIn(optedIn));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't update leaderboard visibility.",
      );
    }
  }, []);
  const { totalRoleWeight, verifiedRoleWeight } = useMemo(() => {
    const total = roleFit.reqs.reduce(
      (weight, requirement) => weight + (requirement.importance === "core" ? 2 : 1),
      0,
    );
    const verified = roleFit.reqs.reduce((weight, requirement) => {
      const isVerified = grouped.verified.some(
        (verifiedSkill) => verifiedSkill.name.toLowerCase() === requirement.skill.toLowerCase(),
      );
      return weight + (isVerified ? (requirement.importance === "core" ? 2 : 1) : 0);
    }, 0);
    return { totalRoleWeight: total, verifiedRoleWeight: verified };
  }, [grouped.verified, roleFit.reqs]);
  const verifiedWeightPct = useMemo(
    () => (totalRoleWeight > 0 ? Math.round((verifiedRoleWeight / totalRoleWeight) * 100) : 0),
    [totalRoleWeight, verifiedRoleWeight],
  );
  const readinessMidpoint = useMemo(
    () => (smoothed.low + smoothed.high) / 2,
    [smoothed.high, smoothed.low],
  );
  const readinessStage = useMemo(
    () =>
      readinessMidpoint >= 75
        ? "STAGE 03 • INTERVIEW READY"
        : readinessMidpoint >= 35
          ? "STAGE 02 • MOMENTUM"
          : "STAGE 01 • EARLY PROOF",
    [readinessMidpoint],
  );
  const readinessEndpoint = useMemo(() => {
    const angle = Math.PI + (Math.PI * smoothed.high) / 100;
    return {
      x: 80 + 66 * Math.cos(angle),
      y: 78 + 66 * Math.sin(angle),
    };
  }, [smoothed.high]);
  const readinessRangeWidth = useMemo(
    () => Math.max(1, smoothed.high - smoothed.low),
    [smoothed.high, smoothed.low],
  );
  const projectedRangeWidth = useMemo(
    () => Math.max(0, Math.min(18, 100 - smoothed.high)),
    [smoothed.high],
  );

  const openProofCard = useCallback((skill: Skill) => setShareSkill(skill), []);

  if (profileResolved && !student && !loadError) {
    return (
      <AppShell>
        <div className="glass-card mx-auto max-w-2xl rounded-2xl border p-8 text-center shadow-sm">
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Complete onboarding to get started
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Your authenticated profile has not been created yet. Finish onboarding to load your
            dashboard, skills, evidence, and readiness.
          </p>
          <Link to="/onboarding" className="mt-6 inline-block">
            <Button className="rounded-full">Set up your profile</Button>
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      {loadError && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-amber-700/30 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-300/30 dark:bg-amber-950/40 dark:text-amber-100"
        >
          We couldn&apos;t refresh your account data. The dashboard remains available with saved
          information. {loadError}
        </p>
      )}
      {authenticatedEvidenceCount === 0 && !loadError && (
        <div className="glass-card mb-5 flex flex-wrap items-center gap-4 rounded-2xl border p-4 sm:p-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            <Target className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              Your score stays a range until your first verified skill.
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Verify one skill and the range becomes a real number. One project or one skill test is
              enough to start.
            </p>
          </div>
          <Button asChild className="rounded-full">
            <Link to="/verify">Verify my first skill</Link>
          </Button>
        </div>
      )}
      <header className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)]">
        <div className="glass-card relative isolate flex min-h-64 flex-col items-start justify-center overflow-hidden rounded-3xl border p-6 shadow-sm sm:p-8">
          <div className="absolute -right-10 -top-20 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
          <p className="editorial-pill relative text-[10px] font-bold uppercase tracking-[0.14em]">
            {student?.yearOfStudy} · Targeting {role}
          </p>
          <h1 className="editorial-display relative mt-5 max-w-2xl text-balance">
            {student?.name?.trim() ? (
              <>
                Welcome back,
                <br />
                <span className="text-primary">{student.name.trim().split(" ")[0]}.</span>
              </>
            ) : (
              <>Let&apos;s build your first proof.</>
            )}
          </h1>
          <div className="relative mt-6 flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">Career readiness, backed by proof</span>
            <Button
              variant="outline"
              className="rounded-full bg-background/70"
              onClick={() => navigate({ to: "/onboarding" })}
            >
              Edit target role
            </Button>
          </div>
        </div>

        <div className="glass-card relative flex h-full flex-col justify-between overflow-hidden rounded-3xl border p-6 sm:p-8">
          <div className="relative z-10 space-y-4">
            <div className="flex items-start justify-between gap-2 sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Career readiness score
                </p>
                <p className="mt-3 font-display text-5xl font-extrabold tabular-nums tracking-tight text-slate-950 dark:text-white sm:text-6xl">
                  {smoothed.low}–{smoothed.high}
                  <span className="ml-1 text-2xl text-cyan-700 dark:text-cyan-300">%</span>
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {authenticatedEvidenceCount} evidence signals · shown as a range
                </p>
              </div>
              <div className="relative -mr-2 -mt-3 w-36 shrink-0 sm:-mr-3 sm:w-40">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 top-4 h-20 rounded-full bg-cyan-500/10 blur-2xl"
                />
                <svg
                  aria-label={`Readiness range ${smoothed.low} to ${smoothed.high} percent`}
                  className="relative h-28 w-full overflow-visible"
                  viewBox="0 0 160 112"
                  role="img"
                >
                  <defs>
                    <linearGradient id="readiness-ribbon" x1="0" y1="0" x2="1" y2="0">
                      <stop stopColor="#2563EB" />
                      <stop offset=".5" stopColor="#22D3EE" />
                      <stop offset="1" stopColor="#10B981" />
                    </linearGradient>
                    <filter id="readiness-ribbon-glow" x="-40%" y="-40%" width="180%" height="180%">
                      <feGaussianBlur stdDeviation="3" />
                    </filter>
                  </defs>
                  {Array.from({ length: 21 }, (_, index) => {
                    const angle = Math.PI + (Math.PI * index) / 20;
                    const innerRadius = index % 5 === 0 ? 68 : 70;
                    const outerRadius = index % 5 === 0 ? 77 : 74;
                    return (
                      <line
                        key={index}
                        x1={80 + innerRadius * Math.cos(angle)}
                        y1={78 + innerRadius * Math.sin(angle)}
                        x2={80 + outerRadius * Math.cos(angle)}
                        y2={78 + outerRadius * Math.sin(angle)}
                        stroke="currentColor"
                        strokeWidth={index % 5 === 0 ? 1.5 : 1}
                        className="text-slate-400/70 dark:text-slate-600/80"
                      />
                    );
                  })}
                  <path
                    d="M14 78 A66 66 0 0 1 146 78"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="7"
                    strokeLinecap="round"
                    className="text-slate-300/60 dark:text-slate-800/90"
                  />
                  <path
                    d="M14 78 A66 66 0 0 1 146 78"
                    fill="none"
                    stroke="url(#readiness-ribbon)"
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={`${smoothed.high * 2.0735} 1000`}
                    opacity=".28"
                    filter="url(#readiness-ribbon-glow)"
                    className="transition-[stroke-dasharray] duration-700 motion-reduce:transition-none"
                  />
                  <path
                    d="M14 78 A66 66 0 0 1 146 78"
                    pathLength="100"
                    fill="none"
                    stroke="url(#readiness-ribbon)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={`${smoothed.high} 100`}
                    className="transition-[stroke-dasharray] duration-700 motion-reduce:transition-none"
                  />
                  <circle
                    cx={readinessEndpoint.x}
                    cy={readinessEndpoint.y}
                    r="9"
                    fill="#22D3EE"
                    opacity=".2"
                  />
                  <circle
                    cx={readinessEndpoint.x}
                    cy={readinessEndpoint.y}
                    r="5"
                    fill="#22D3EE"
                    stroke="white"
                    strokeWidth="2"
                  />
                </svg>
                <div className="absolute inset-x-0 top-[58%] flex flex-col items-center text-center">
                  <span className="whitespace-nowrap rounded-full border border-primary/25 bg-background/85 px-2 py-1 font-mono text-[7px] font-bold tracking-[0.08em] text-foreground shadow-sm sm:text-[8px]">
                    {readinessStage}
                  </span>
                  <span className="mt-1 text-[9px] font-semibold tabular-nums text-muted-foreground">
                    Target: 75%+
                  </span>
                </div>
              </div>
            </div>

            <div
              aria-label={`Current readiness range ${smoothed.low} to ${smoothed.high} percent; projected boost 12 to 18 percent after the next verified skill`}
              className="rounded-2xl border border-border/60 bg-background/50 px-3 py-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  Range &amp; potential
                </p>
                <span className="font-mono text-[10px] font-semibold tabular-nums text-foreground">
                  {smoothed.low}% – {smoothed.high}%
                </span>
              </div>
              <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="absolute inset-y-0 rounded-full bg-gradient-to-r from-[#2563EB] via-[#22D3EE] to-[#10B981]"
                  style={{
                    left: `${smoothed.low}%`,
                    width: `${readinessRangeWidth}%`,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 rounded-full bg-emerald-500/25"
                  style={{
                    left: `${smoothed.high}%`,
                    width: `${projectedRangeWidth}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">
                Projected boost{" "}
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  +12–18%
                </span>{" "}
                after next verified skill
              </p>
            </div>

            <button
              type="button"
              onClick={() => setOpenWhy((value) => !value)}
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
              aria-expanded={openWhy}
              aria-controls="readiness-breakdown"
            >
              <Scale className="h-3.5 w-3.5" />
              Why this score?
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openWhy ? "rotate-180" : ""}`}
              />
            </button>
          </div>

          <div className="mt-6 grid grid-cols-3 items-end gap-2 border-t border-border/60 pt-4 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground sm:text-[10px]">
                Verified weight
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">
                {verifiedWeightPct}%
              </p>
              <p className="truncate text-[9px] text-muted-foreground sm:text-[10px]">
                Weighted role coverage
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground sm:text-[10px]">
                Evidence signals
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">
                {authenticatedEvidenceCount}
              </p>
              <p className="truncate text-[9px] text-muted-foreground sm:text-[10px]">
                {skillCounts.verified} verified skills
              </p>
            </div>
            <div className="flex min-w-0 flex-col items-start sm:items-end">
              <p className="mb-1 hidden text-[9px] font-bold uppercase tracking-wide text-muted-foreground sm:block sm:text-[10px]">
                Next score boost
              </p>
              <Button asChild size="sm" variant="outline" className="h-8 rounded-full px-3 text-xs">
                <Link to="/verify" search={{ skill: highestImpactGap }}>
                  Boost score <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
              <p className="mt-1 max-w-full truncate text-[9px] text-muted-foreground">
                {highestImpactGap ?? "Build proof"}
              </p>
            </div>
          </div>
        </div>
      </header>

      <DashboardDailyProofSprint
        state={dailySprintState}
        today={today}
        sprintSkillName={sprintSkillName}
        sprintSkillNameForVerify={sprintSkill?.name}
        check={sprintCheck}
        completed={sprintCompletedToday}
        highestImpactGap={highestImpactGap}
        role={role}
        disabled={Boolean(loadError)}
        onComplete={completeSprint}
        onCompleteMicroChallenge={completeMicroChallenge}
        onUpdateLeaderboardOptIn={updateTrackLeaderboardOptIn}
        onDownloadReminder={downloadDailySprintReminder}
      />
      <DashboardWeeklyQuest progress={weeklyQuestProgress} />
      {shareSkill && (
        <ProofPassportShareModal
          student={student}
          record={
            records.find(
              (record) =>
                record.id === shareSkill.verificationRecordId ||
                record.skillName.toLowerCase() === shareSkill.name.toLowerCase(),
            ) ?? null
          }
          records={records}
          open
          hideTrigger
          onOpenChange={(open) => {
            if (!open) setShareSkill(null);
          }}
        />
      )}

      <section aria-label="Career readiness overview" className="dashboard-deferred-section">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          <Link
            to="/skills"
            className="glass-card rounded-2xl border p-4 transition-shadow hover:shadow-md sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-xs">
                Verified skills
              </span>
              <ShieldCheck className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-3 font-display text-4xl font-bold tabular-nums">
              {skillCounts.verified}
              <span className="ml-1 text-base font-medium text-muted-foreground">
                / {skillCounts.verified + skillCounts.unverified}
              </span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">of profile skills verified</p>
          </Link>

          <Link
            to="/skills"
            className="glass-card rounded-2xl border p-4 transition-shadow hover:shadow-md sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-xs">
                Active gaps
              </span>
              <Target className="h-4 w-4 text-amber-600 dark:text-amber-300" />
            </div>
            <p className="mt-3 font-display text-4xl font-bold tabular-nums">
              {skillCounts.activeGaps}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">skills still needing proof</p>
          </Link>

          <Link
            to="/evidence"
            className="glass-card rounded-2xl border p-4 transition-shadow hover:shadow-md sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-xs">
                Evidence items
              </span>
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-3 font-display text-4xl font-bold tabular-nums">
              {authenticatedEvidenceCount}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">signals linked to your skills</p>
          </Link>

          <Link
            to="/jobs"
            className="glass-card rounded-2xl border p-4 transition-shadow hover:shadow-md sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-xs">
                Matched roles
              </span>
              <Briefcase className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-3 font-display text-4xl font-bold tabular-nums">
              {openRolesLoading ? "…" : openRolesError ? "—" : (openRoleCount ?? 0)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {openRolesError ? "Live listings unavailable" : "live roles for your target"}
            </p>
          </Link>
        </div>

        {openWhy && (
          <div id="readiness-breakdown" className="glass-card mt-4 rounded-2xl border p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold">Readiness score breakdown</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Your score reflects evidence and verified skills, shown as a range.
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Multi-layer proof:{" "}
                  <span className="font-semibold text-foreground">
                    {records.filter((record) => getVerificationLayerCount(record) >= 2).length}
                  </span>{" "}
                  skills with 2+ layers ·{" "}
                  <span className="font-semibold text-foreground">
                    {records.filter((record) => getVerificationLayerCount(record) >= 3).length}
                  </span>{" "}
                  with mastery proof.
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                {lastCalc
                  ? `Updated ${new Date(lastCalc).toLocaleString()}`
                  : "No score changes yet"}
              </p>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {factors.map((factor) => (
                <div key={factor.label}>
                  <div className="flex items-center justify-between gap-3 text-sm font-medium">
                    <span>{factor.label}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {factor.value}/{factor.max} pts
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full gradient-brand"
                      style={{ width: `${(factor.value / factor.max) * 100}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{factor.why}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/evidence">
                <Button size="sm" variant="outline" className="rounded-full">
                  See the evidence
                </Button>
              </Link>
              <Link to="/appeals">
                <Button size="sm" variant="ghost" className="rounded-full">
                  Appeal a result
                </Button>
              </Link>
            </div>
          </div>
        )}
      </section>

      <div aria-hidden="true" className="editorial-crosshair my-7">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      <section className="dashboard-deferred-section portal-obsidian portal-frame scroll-reveal full-bleed relative my-8 px-4 py-10 sm:py-12">
        <div className="mx-auto grid max-w-7xl gap-6 sm:px-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">
              Next proof milestone
            </p>
            <h2 className="mt-3 font-display text-2xl font-extrabold uppercase leading-tight tracking-tight text-slate-50 sm:text-3xl">
              Turn your top skill gap into verified evidence.
            </h2>
            <p className="portal-secondary mt-3 max-w-2xl text-sm leading-6 text-slate-300">
              {highestImpactGap ? (
                <>
                  Your highest-impact next skill is{" "}
                  <span className="font-semibold text-sky-300">{highestImpactGap}</span>. Add a
                  project or assessment and make your progress visible.
                </>
              ) : (
                "Choose a skill, add a project or assessment, and make your progress visible."
              )}
            </p>
          </div>
          <Link to="/verify" search={{ skill: highestImpactGap }}>
            <Button
              aria-label="Verify your next skill"
              className="h-12 rounded-full border border-cyan-300/50 bg-cyan-300 px-5 text-sm font-bold uppercase tracking-wide text-slate-950 hover:bg-cyan-200"
            >
              Verify now <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </Link>
        </div>
      </section>

      <div aria-hidden="true" className="editorial-crosshair my-7">
        <span>+</span>
        <span>+</span>
        <span>+</span>
        <span>+</span>
      </div>

      {/* 2. Skill gaps */}
      <DashboardSkillsMatrix
        grouped={grouped}
        records={records}
        freshnessBySkill={freshnessBySkill}
        dueForRefresh={dueForRefresh}
        onShare={openProofCard}
      />

      <div className="dashboard-deferred-section mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <section className="glass-card rounded-2xl border p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
              <Briefcase className="h-4 w-4" />
            </span>
            <h2 className="font-display text-lg font-bold">Readiness for {role}</h2>
            <span className="ml-auto font-display text-2xl font-extrabold tabular-nums">
              {roleFit.low}–{roleFit.high}%
            </span>
          </div>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full gradient-brand"
              style={{ width: `${roleFit.pct}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Matched against{" "}
            <span className="font-medium text-foreground tabular-nums">{roleFit.reqs.length}</span>{" "}
            requirements. Core skills count double.
          </p>
          {roleFit.missing.length > 0 && (
            <div className="mt-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Priority skills to build
              </div>
              <ul className="mt-2 space-y-2">
                {roleFit.missing.slice(0, 4).map((missingSkill) => (
                  <li
                    key={missingSkill.skill}
                    className="flex flex-wrap items-center gap-2 border-b border-border/60 py-2 last:border-0"
                  >
                    <AlertCircle className="h-3.5 w-3.5 text-warning" />
                    <span className="font-medium">{missingSkill.skill}</span>
                    <span className="text-xs text-muted-foreground">{missingSkill.why}</span>
                    <span
                      className={
                        missingSkill.importance === "core"
                          ? "ml-auto rounded-full bg-coral-soft px-2 py-0.5 text-[11px] font-medium text-coral"
                          : "ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                      }
                    >
                      {missingSkill.importance}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Link
            to="/skills"
            className="mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            View full skill gap analysis <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        <aside>
          {top ? (
            <section className="h-full overflow-hidden rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/95 to-primary p-5 text-primary-foreground sm:p-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary-foreground">
                <Zap className="h-4 w-4" /> Your next action
              </div>
              <h2 className="mt-2 font-display text-xl font-bold">{top.title}</h2>
              <p className="mt-1 text-sm text-primary-foreground">
                Build: <span className="font-semibold">{top.project}</span>
              </p>
              <dl className="mt-5 space-y-3 text-sm">
                <div className="border-t border-primary-foreground/20 pt-3">
                  <dt className="text-primary-foreground/80">Job requirement</dt>
                  <dd className="font-medium">{top.jobRequirement}</dd>
                </div>
                <div className="border-t border-primary-foreground/20 pt-3">
                  <dt className="text-primary-foreground/80">Difficulty</dt>
                  <dd className="font-medium">{top.difficulty}</dd>
                </div>
                <div className="border-t border-primary-foreground/20 pt-3">
                  <dt className="text-primary-foreground/80">Expected impact</dt>
                  <dd className="font-medium tabular-nums">+{top.impact} readiness points</dd>
                </div>
              </dl>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link to="/verify" search={{ skill: top.missingSkill }}>
                  <Button
                    variant="secondary"
                    className="rounded-full bg-background text-foreground hover:bg-background/90"
                  >
                    Start now <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/roadmap">
                  <Button
                    variant="ghost"
                    className="rounded-full text-primary-foreground hover:bg-background/15"
                  >
                    Roadmap
                  </Button>
                </Link>
              </div>
            </section>
          ) : (
            <section className="glass-card h-full rounded-2xl border p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold">Quick actions</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Keep building proof for your target role.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <Button asChild variant="outline" className="justify-between rounded-xl">
                  <Link to="/verify" search={{ skill: undefined }}>
                    Verify a skill <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" className="justify-between rounded-xl">
                  <Link to="/connections">
                    Connect an account <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild className="justify-between rounded-xl">
                  <Link to="/jobs">
                    Browse job matches <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </section>
          )}
        </aside>
      </div>

      <div className="dashboard-deferred-section mt-6">
        <LearningTaskList
          tasks={learningTasks}
          loading={tasksLoading}
          error={tasksError}
          completingTaskId={completingTaskId}
          onComplete={(taskId) => void completeTask(taskId)}
        />
      </div>

      <div className="dashboard-deferred-section mt-6">
        <SkillInventory skills={skills} />
      </div>

      <DashboardRecentActivity activity={activity} />

      <div className="dashboard-deferred-section glass-panel mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-primary/30 p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Target className="h-4 w-4" />
          </span>
          <div>
            <div className="font-semibold">Everything here traces back to evidence</div>
            <p className="text-sm text-muted-foreground">
              Score → skills → projects → reports. Follow any number to its proof.
            </p>
          </div>
        </div>
        <Link to="/skills">
          <Button className="rounded-full">
            See skill gaps <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </Link>
      </div>
    </AppShell>
  );
}
