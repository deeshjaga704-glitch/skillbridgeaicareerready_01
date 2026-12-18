import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Github,
  Upload,
  Terminal,
  Mic,
  GraduationCap,
  ShieldCheck,
  FlaskConical,
  ScanSearch,
  Clock3,
  Code2,
  Globe2,
  Sparkles,
  SkipForward,
  Copy,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { VerificationIntegrityBadge } from "@/components/verification-integrity-badge";
import { GitHubProofImporter } from "@/components/github-proof-importer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  type Skill,
  type SignalType,
  type VerificationMethod,
  type VerificationLayerResult,
  type VerificationLayerKey,
  type VerificationLayers,
  type VerificationIntegrityStatus,
  type RepoContextSignals,
  getVerificationDepthTier,
  getVerificationIntegrityStatus,
  getVerificationLayers,
  getVerificationMethodLabel,
  getRecentAssessmentQuestionIds,
  getDailyProofSprintDate,
  rememberAssessmentQuestionIds,
  type VerificationRecord,
  completeWeeklyQuestTask,
} from "@/lib/skillbridge-store";
import { SkillStatusBadge } from "@/components/skill-status-badge";
import { skillState } from "@/lib/skillbridge-evidence";
import { areJobSkillsEquivalent } from "@/lib/job-match";
import {
  analyzeEvidence,
  analyzeSubmissionOriginality,
  type VerificationAnalysis,
  type CheckOutcome,
  type SubmissionOriginalityResult,
  type SubmissionOriginalityTelemetry,
} from "@/lib/verification-analysis.functions";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  persistVerificationRecord,
  persistVerifiedSkillProgress,
} from "@/lib/supabase/profile";
import {
  createSkillAssessment,
  addRepoGroundedAssessmentQuestion,
  createRepoGroundedScenarioQuestion,
  createScenarioFollowUpQuestion,
  evaluateScenarioResponse,
  evaluateScenarioFollowUp,
  scenarioPrompt,
  scoreSkillAssessment,
  selectAssessmentQuestionsForMode,
  type SkillAssessmentQuestion,
} from "@/lib/verification-layers";
import { resolveVerificationQuestionSkill } from "@/lib/verification-question-bank";

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: "Verify a skill — SkillBridge AI" },
      {
        name: "description",
        content:
          "Choose an evidence source, submit the relevant project or verification details, and review a transparent skill assessment.",
      },
      { property: "og:title", content: "Verify a skill — SkillBridge AI" },
      {
        property: "og:description",
        content: "Evidence-specific assessments with clear limitations and results.",
      },
    ],
  }),
  validateSearch: (
    s: Record<string, unknown>,
  ): { skill?: string; mode?: "refresh"; fromJob?: string } => ({
    ...(typeof s.skill === "string" ? { skill: s.skill } : {}),
    ...(s.mode === "refresh" ? { mode: "refresh" } : {}),
    ...(typeof s.fromJob === "string" ? { fromJob: s.fromJob } : {}),
  }),
  component: VerifyFlow,
});

const SOURCES: {
  id: VerificationMethod;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: "github-repo",
    label: "GitHub repository",
    desc: "We read commits, tests, CI results, structure and README.",
    icon: Github,
  },
  {
    id: "in-platform-project",
    label: "Upload a project",
    desc: "Attach a local project file or add a demo link and project description.",
    icon: Upload,
  },
  {
    id: "live-coding",
    label: "Live-coding check",
    desc: "Solve a timed coding task in the in-app workspace.",
    icon: Terminal,
  },
  {
    id: "oral-walkthrough",
    label: "Oral walkthrough",
    desc: "Complete a timed, structured walkthrough defense.",
    icon: Mic,
  },
  {
    id: "instructor-signoff",
    label: "Instructor sign-off",
    desc: "Submit your instructor's contact and sign-off details.",
    icon: GraduationCap,
  },
];

const RUNNING_STEPS = [
  "Checking the submitted evidence",
  "Reviewing the supporting details",
  "Preparing the assessment",
];

const STEPS = ["Skill", "Evidence source", "Attach", "Analysis", "Assessment", "Result"] as const;
const STEP_MICRO_LABELS = [
  "SKILL",
  "EVIDENCE",
  "ATTACH",
  "ANALYSIS",
  "ASSESSMENT",
  "RESULT",
] as const;
const QUESTION_DURATION_SECONDS = 60;
const LIVE_CODING_DURATION_SECONDS = 10 * 60;
const ORAL_RESPONSE_SECONDS = 45;
const ORIGINALITY_PROBE_SECONDS = 45;
const ORIGINALITY_PROBE_THRESHOLD = 70;
const CORE_ASSESSMENT_SKILLS = [
  "Python",
  "Machine Learning",
  "SQL",
  "TypeScript / React",
  "System Design / APIs",
  "Data Structures",
  "JavaScript",
  "Docker",
  "DevOps / Cloud",
];
const ASSESSMENT_TYPE_LABELS = {
  "code-trace": "Production Trace",
  "bug-diagnosis": "Bug Diagnosis",
  "architecture-tradeoff": "Architecture Trade-off",
} as const;
const PROJECT_FILE_EXTENSIONS = [".zip", ".pdf", ".py", ".ipynb", ".ts", ".js", ".md"];
const TEXT_PROJECT_EXTENSIONS = [".py", ".ipynb", ".ts", ".js", ".md"];
const PROJECT_TEXT_EXCERPT_LENGTH = 6000;
type FullscreenAttemptKind = "layer2" | "layer3" | "live-coding";

const ORAL_DEFENSE_QUESTIONS = [
  "Describe the user need and walk through your solution in clear steps.",
  "Defend one technical trade-off and explain which alternative you considered.",
  "Describe an edge case or failure and how you would test or handle it.",
] as const;

type LiveCodingCheck = {
  label: string;
  passed: boolean;
};

type SubmissionEditTelemetry = SubmissionOriginalityTelemetry & {
  charsTyped: number;
  lastEditAt: number | null;
};

function createSubmissionEditTelemetry(): SubmissionEditTelemetry {
  return {
    pasteAttempts: 0,
    tabSwitchCount: 0,
    fullscreenExits: 0,
    charsPerSecond: 0,
    backspaceCount: 0,
    revisionsCount: 0,
    activeTypingMs: 0,
    charsTyped: 0,
    lastEditAt: null,
  };
}

function trackSubmissionEdit(
  telemetry: SubmissionEditTelemetry,
  previousValue: string,
  nextValue: string,
) {
  const now = Date.now();
  if (telemetry.lastEditAt !== null) {
    const elapsed = now - telemetry.lastEditAt;
    if (elapsed <= 5000) telemetry.activeTypingMs += elapsed;
  }
  telemetry.lastEditAt = now;
  telemetry.revisionsCount += 1;
  telemetry.charsTyped += Math.max(0, nextValue.length - previousValue.length);
}

function submissionTelemetrySnapshot(
  telemetry: SubmissionEditTelemetry,
  tabSwitchCount: number,
  fullscreenExits: number,
): SubmissionOriginalityTelemetry {
  return {
    pasteAttempts: telemetry.pasteAttempts,
    tabSwitchCount,
    fullscreenExits,
    charsPerSecond:
      telemetry.activeTypingMs > 0 ? telemetry.charsTyped / (telemetry.activeTypingMs / 1000) : 0,
    backspaceCount: telemetry.backspaceCount,
    revisionsCount: telemetry.revisionsCount,
    activeTypingMs: telemetry.activeTypingMs,
  };
}

function requiresOriginalityProbe(result: SubmissionOriginalityResult): boolean {
  return (
    result.originalityVerdict === "likely_ai_generated" ||
    result.aiLikelihoodScore >= ORIGINALITY_PROBE_THRESHOLD
  );
}

function mergeOriginalityTelemetry(
  results: SubmissionOriginalityResult[],
): SubmissionOriginalityTelemetry {
  const activeTypingMs = results.reduce(
    (total, result) => total + result.telemetry.activeTypingMs,
    0,
  );
  const weightedCharactersPerSecond = results.reduce(
    (total, result) => total + result.telemetry.charsPerSecond * result.telemetry.activeTypingMs,
    0,
  );
  return {
    pasteAttempts: results.reduce((total, result) => total + result.telemetry.pasteAttempts, 0),
    tabSwitchCount: Math.max(0, ...results.map((result) => result.telemetry.tabSwitchCount)),
    fullscreenExits: Math.max(0, ...results.map((result) => result.telemetry.fullscreenExits)),
    charsPerSecond: activeTypingMs ? weightedCharactersPerSecond / activeTypingMs : 0,
    backspaceCount: results.reduce((total, result) => total + result.telemetry.backspaceCount, 0),
    revisionsCount: results.reduce((total, result) => total + result.telemetry.revisionsCount, 0),
    activeTypingMs,
  };
}

function combineOriginalityResults(
  initial: SubmissionOriginalityResult | null,
  followUp: SubmissionOriginalityResult | null,
  followUpFailed: boolean,
): SubmissionOriginalityResult | null {
  if (!initial) return followUp;
  if (!followUp) return initial;
  const aiLikelihoodScore = followUpFailed
    ? Math.max(initial.aiLikelihoodScore, followUp.aiLikelihoodScore)
    : Math.round((initial.aiLikelihoodScore + followUp.aiLikelihoodScore) / 2);
  return {
    aiLikelihoodScore,
    originalityVerdict:
      aiLikelihoodScore >= ORIGINALITY_PROBE_THRESHOLD
        ? "likely_ai_generated"
        : aiLikelihoodScore >= 35
          ? "mixed_signals"
          : "authentic",
    signals: Array.from(new Set([...initial.signals, ...followUp.signals])),
    telemetry: mergeOriginalityTelemetry([initial, followUp]),
  };
}

function summarizeOriginalityResults(
  results: SubmissionOriginalityResult[],
): SubmissionOriginalityResult | undefined {
  if (results.length === 0) return undefined;
  const strongest = results.reduce((current, result) =>
    result.aiLikelihoodScore > current.aiLikelihoodScore ? result : current,
  );
  return {
    ...strongest,
    signals: Array.from(new Set(results.flatMap((result) => result.signals))),
    telemetry: mergeOriginalityTelemetry(results),
  };
}

function createLiveCodingChallenge(skillName: string) {
  const skill = skillName.toLowerCase();
  if (skill.includes("sql") || skill.includes("database")) {
    return {
      language: "SQL",
      prompt: `For a ${skillName} reporting task, write a query that normalizes tag names, drops NULL and blank values, and preserves only meaningful labels.`,
      starterCode: `SELECT\n  -- TODO: normalize and alias the tag value\nFROM skill_tags\nWHERE\n  -- TODO: guard NULL and whitespace-only values`,
      checks: [
        { label: "Trims and normalizes case", patterns: [/lower\s*\(\s*trim\s*\(/i] },
        { label: "Handles NULL values", patterns: [/tag_name\s+is\s+not\s+null/i] },
        {
          label: "Filters blank values after trimming",
          patterns: [/trim\s*\(\s*tag_name\s*\)\s*(?:<>|!=)\s*['"]{2}/i],
        },
        { label: "Reads from the task table", patterns: [/from\s+skill_tags/i] },
      ],
    };
  }
  if (skill.includes("javascript") || skill.includes("typescript") || skill.includes("react")) {
    return {
      language:
        skill.includes("typescript") || skill.includes("react") ? "TypeScript" : "JavaScript",
      prompt: `For a ${skillName} data pipeline, implement normalizeLabels(values): keep strings only, trim and lowercase them, discard blanks, and preserve order.`,
      starterCode: `function normalizeLabels(values: unknown[]): string[] {\n  const output: string[] = [];\n  for (const value of values) {\n    // TODO: ignore non-strings\n    // TODO: normalize and skip empty values\n  }\n  return output;\n}`,
      checks: [
        {
          label: "Trims and normalizes case",
          patterns: [/\.trim\s*\(\s*\)/i, /\.toLowerCase\s*\(\s*\)/i],
        },
        {
          label: "Ignores non-string inputs",
          patterns: [/typeof\s+value\s*!?==?\s*["']string["']/i],
        },
        {
          label: "Discards blank results",
          patterns: [/if\s*\(\s*!\s*\w+\s*\)/i, /\.push\s*\(/i],
        },
        {
          label: "Preserves input order and returns results",
          patterns: [/for\s*\(\s*(?:const|let|var)\s+value\s+of\s+values/i, /return\s+output\b/i],
        },
      ],
    };
  }
  return {
    language: "Python",
    prompt: `For a ${skillName} data pipeline, implement normalize_labels(values): keep strings only, trim and lowercase them, discard blanks, and preserve order.`,
    starterCode: `def normalize_labels(values):\n    output = []\n    for value in values:\n        # TODO: ignore non-string values\n        # TODO: trim, lowercase, and skip blank values\n        pass\n    return output`,
    checks: [
      {
        label: "Trims and normalizes case",
        patterns: [/\.strip\s*\(\s*\)/i, /\.(?:lower|casefold)\s*\(\s*\)/i],
      },
      {
        label: "Ignores non-string inputs",
        patterns: [/isinstance\s*\(\s*value\s*,\s*str\s*\)/i],
      },
      {
        label: "Discards blank results",
        patterns: [/if\s+not\s+\w+/i, /\.append\s*\(/i],
      },
      {
        label: "Preserves input order and returns results",
        patterns: [/for\s+value\s+in\s+values/i, /return\s+output\b/i],
      },
    ],
  };
}

function evaluateLiveCodingCode(
  challenge: ReturnType<typeof createLiveCodingChallenge>,
  code: string,
): LiveCodingCheck[] {
  return challenge.checks.map((check) => ({
    label: check.label,
    passed: check.patterns.every((pattern) => pattern.test(code)),
  }));
}

function evaluateOralDefense(responses: string[]): VerificationLayerResult {
  const checks = [
    responses[0]?.trim().length >= 40 &&
      /\b(approach|solution|design|first|step|implement|validate)\b/i.test(responses[0] ?? ""),
    responses[1]?.trim().length >= 40 &&
      /\b(trade[- ]?off|alternative|instead|cost|benefit|complexity|because)\b/i.test(
        responses[1] ?? "",
      ),
    responses[2]?.trim().length >= 40 &&
      /\b(edge|empty|null|invalid|failure|timeout|test|boundary|retry)\b/i.test(responses[2] ?? ""),
  ];
  const score = Math.round((checks.filter(Boolean).length / checks.length) * 100);
  return {
    completed: true,
    passed: score >= 70,
    score,
    completedAt: new Date().toISOString(),
    summary: `${checks.filter(Boolean).length} of 3 structured defense criteria met.`,
  };
}

function readProjectTextExcerpt(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the selected file."));
    reader.readAsText(file.slice(0, 20000));
  });
}

const ARTIFACT_CHOICES = [
  {
    id: "github",
    label: "GitHub Repository",
    description: "Inspect commits, tests, structure, and project documentation.",
    icon: Github,
  },
  {
    id: "demo",
    label: "Live Demo / Notebook URL",
    description: "Attach a deployed project, hosted demo, or Colab notebook.",
    icon: Globe2,
  },
  {
    id: "coding",
    label: "Coding Platform (LeetCode / HackerRank)",
    description: "Attach your profile, practice result, or coding assessment.",
    icon: Code2,
  },
  {
    id: "skip",
    label: "Skip Artifact → Verify via Assessment & Scenario",
    description: "Continue with the timed skill check and applied scenario.",
    icon: SkipForward,
  },
] as const;

function formatCountdown(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function getScrollBehavior(): ScrollBehavior {
  return typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

function scrollToLayer(targetId: string) {
  const target = document.getElementById(targetId);
  if (typeof target?.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: getScrollBehavior(), block: "start" });
  }
}

function createLayerOnlyAnalysis(): VerificationAnalysis {
  return {
    analysedAt: new Date().toISOString(),
    source: "text",
    checks: [],
    dimensions: [],
    overall: 0,
    outcome: "not_verified",
    reason:
      "No practical artifact was submitted; verification depends on completed assessment and scenario layers.",
    warnings: [],
  };
}

function isHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const ATTACHMENT_CONFIG: Partial<
  Record<
    VerificationMethod,
    {
      linkLabel?: string;
      linkPlaceholder?: string;
      notesLabel: string;
      notesPlaceholder: string;
      notesRequired: boolean;
    }
  >
> = {
  "github-repo": {
    linkLabel: "Public GitHub repository URL",
    linkPlaceholder: "https://github.com/you/your-project",
    notesLabel: "Project context (optional)",
    notesPlaceholder: "What did you build, and which parts did you write yourself?",
    notesRequired: false,
  },
  "in-platform-project": {
    linkLabel: "Project, demo, notebook, or portfolio URL (optional)",
    linkPlaceholder: "https://portfolio.example.com/projects/your-project",
    notesLabel: "Describe your project",
    notesPlaceholder: "What did you build, what was your contribution, and what should we look at?",
    notesRequired: true,
  },
  "oral-walkthrough": {
    linkLabel: "Recording link (optional)",
    linkPlaceholder: "https://example.com/your-walkthrough",
    notesLabel: "Walkthrough notes or transcript",
    notesPlaceholder:
      "Summarize your explanation, design choices, and the work you personally completed.",
    notesRequired: false,
  },
  "instructor-signoff": {
    notesLabel: "Instructor sign-off details",
    notesPlaceholder: "What work is being confirmed, and when was it reviewed?",
    notesRequired: true,
  },
};

const CHECK_ICON: Record<CheckOutcome, React.ReactNode> = {
  pass: <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" />,
  warn: <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" />,
  fail: <XCircle className="mt-0.5 h-4 w-4 text-destructive" />,
};

const OUTCOME_COPY = {
  verified: { title: "verified", state: "verified" as const, tone: "text-success" },
  partial: {
    title: "partly evidenced",
    state: "needs-evidence" as const,
    tone: "text-warning-foreground",
  },
  not_verified: {
    title: "not verified yet",
    state: "needs-evidence" as const,
    tone: "text-destructive",
  },
};

export function VerifyFlow() {
  const { skill: presetSkill, mode: refreshMode, fromJob } = useSearch({ from: "/verify" });
  const [step, setStep] = useState(0);
  const [githubQuickImportOpen, setGithubQuickImportOpen] = useState(false);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [skillsLoaded, setSkillsLoaded] = useState(false);
  const [skillId, setSkillId] = useState<string>("");
  const [skillNameOverride, setSkillNameOverride] = useState("");
  const [customSkillDraft, setCustomSkillDraft] = useState("");
  const [skillSelectionError, setSkillSelectionError] = useState<string | null>(null);
  const [source, setSource] = useState<VerificationMethod | "">("");
  const [selectedArtifact, setSelectedArtifact] = useState<
    (typeof ARTIFACT_CHOICES)[number]["id"] | null
  >(null);
  const [artifactSkipped, setArtifactSkipped] = useState(false);
  const [activeLayer, setActiveLayer] = useState<VerificationLayerKey | null>(null);
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [projectFile, setProjectFile] = useState<File | null>(null);
  const [projectFileText, setProjectFileText] = useState("");
  const [isReadingProjectFile, setIsReadingProjectFile] = useState(false);
  const [instructorName, setInstructorName] = useState("");
  const [instructorEmail, setInstructorEmail] = useState("");
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<VerificationAnalysis | null>(null);
  const [record, setRecord] = useState<VerificationRecord | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [assessmentStarted, setAssessmentStarted] = useState(false);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [questionSecondsRemaining, setQuestionSecondsRemaining] =
    useState(QUESTION_DURATION_SECONDS);
  const [responseTimes, setResponseTimes] = useState<number[]>([]);
  const [assessmentAnswers, setAssessmentAnswers] = useState<Record<number, number>>({});
  const [assessmentQuestions, setAssessmentQuestions] = useState<SkillAssessmentQuestion[]>([]);
  const [assessmentResult, setAssessmentResult] = useState<VerificationLayerResult | null>(null);
  const [liveCodingCode, setLiveCodingCode] = useState("");
  const [liveCodingStarted, setLiveCodingStarted] = useState(false);
  const [fullscreenGate, setFullscreenGate] = useState<FullscreenAttemptKind | null>(null);
  const [fullscreenRequestPending, setFullscreenRequestPending] = useState(false);
  const [liveCodingSeconds, setLiveCodingSeconds] = useState(LIVE_CODING_DURATION_SECONDS);
  const [liveCodingChecks, setLiveCodingChecks] = useState<LiveCodingCheck[]>([]);
  const [liveCodingResult, setLiveCodingResult] = useState<VerificationLayerResult | null>(null);
  const [liveCodingPasteWarning, setLiveCodingPasteWarning] = useState(false);
  const [liveCodingOriginality, setLiveCodingOriginality] =
    useState<SubmissionOriginalityResult | null>(null);
  const [liveCodingFollowUpOriginality, setLiveCodingFollowUpOriginality] =
    useState<SubmissionOriginalityResult | null>(null);
  const [liveCodingProbeRequired, setLiveCodingProbeRequired] = useState(false);
  const [liveCodingProbeCompleted, setLiveCodingProbeCompleted] = useState(false);
  const [liveCodingProbePassed, setLiveCodingProbePassed] = useState<boolean | null>(null);
  const [liveCodingProbeResponse, setLiveCodingProbeResponse] = useState("");
  const [liveCodingProbeSecondsRemaining, setLiveCodingProbeSecondsRemaining] =
    useState(ORIGINALITY_PROBE_SECONDS);
  const [oralDefenseResponses, setOralDefenseResponses] = useState(["", "", ""]);
  const [oralQuestionIndex, setOralQuestionIndex] = useState(0);
  const [oralSecondsRemaining, setOralSecondsRemaining] = useState(ORAL_RESPONSE_SECONDS);
  const [oralDefenseStarted, setOralDefenseStarted] = useState(false);
  const [oralDefenseComplete, setOralDefenseComplete] = useState(false);
  const [oralDefenseResult, setOralDefenseResult] = useState<VerificationLayerResult | null>(null);
  const [oralPasteWarning, setOralPasteWarning] = useState(false);
  const [scenarioResponse, setScenarioResponse] = useState("");
  const [scenarioStarted, setScenarioStarted] = useState(false);
  const [scenarioBaseResult, setScenarioBaseResult] = useState<VerificationLayerResult | null>(
    null,
  );
  const [scenarioResult, setScenarioResult] = useState<VerificationLayerResult | null>(null);
  const [scenarioFollowUpPrompt, setScenarioFollowUpPrompt] = useState("");
  const [scenarioInitialResponse, setScenarioInitialResponse] = useState("");
  const [scenarioFollowUpResponse, setScenarioFollowUpResponse] = useState("");
  const [scenarioOriginality, setScenarioOriginality] =
    useState<SubmissionOriginalityResult | null>(null);
  const [scenarioFollowUpOriginality, setScenarioFollowUpOriginality] =
    useState<SubmissionOriginalityResult | null>(null);
  const [scenarioProbeSecondsRemaining, setScenarioProbeSecondsRemaining] =
    useState(ORIGINALITY_PROBE_SECONDS);
  const [scenarioProbeExpired, setScenarioProbeExpired] = useState(false);
  const [pasteWarning, setPasteWarning] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [fullscreenExitCount, setFullscreenExitCount] = useState(0);
  const [totalAwaySeconds, setTotalAwaySeconds] = useState(0);
  const [awayDurationMs, setAwayDurationMs] = useState(0);
  const [integrityWarning, setIntegrityWarning] = useState(false);
  const [integrityFlagged, setIntegrityFlagged] = useState(false);
  const [focusLocked, setFocusLocked] = useState(false);
  const [attemptTerminated, setAttemptTerminated] = useState(false);
  const [terminationReason, setTerminationReason] = useState<string | null>(null);
  const [focusLockCause, setFocusLockCause] = useState<"focus" | "fullscreen">("focus");
  const [fullscreenActive, setFullscreenActive] = useState(false);
  const [fullscreenMessage, setFullscreenMessage] = useState<string | null>(null);
  const run = useServerFn(analyzeEvidence);
  const started = useRef(false);
  const pendingRecord = useRef<VerificationRecord | null>(null);
  const recordPersisted = useRef(false);
  const awayStartedAt = useRef<number | null>(null);
  const awayTimeoutRef = useRef<number | null>(null);
  const tabSwitchCountRef = useRef(0);
  const liveCodingTelemetryRef = useRef(createSubmissionEditTelemetry());
  const liveCodingFollowUpTelemetryRef = useRef(createSubmissionEditTelemetry());
  const scenarioTelemetryRef = useRef(createSubmissionEditTelemetry());
  const scenarioFollowUpTelemetryRef = useRef(createSubmissionEditTelemetry());
  const liveCodingProbeStartTabSwitchCountRef = useRef(0);
  const liveCodingProbeStartFullscreenExitCountRef = useRef(0);
  const scenarioProbeStartTabSwitchCountRef = useRef(0);
  const scenarioProbeStartFullscreenExitCountRef = useRef(0);
  const attemptTerminatedRef = useRef(false);
  const fullscreenGuardActiveRef = useRef(false);
  const fullscreenBypassRef = useRef(false);
  const fullscreenViolationRef = useRef(false);
  const exitFullscreenRef = useRef<() => void>(() => undefined);
  const activeIntegrityAttemptRef = useRef<
    "layer2-assessment" | "layer3-scenario" | "live-coding" | null
  >(null);
  const terminateActiveAttemptRef = useRef<(reason: string) => void>(() => undefined);
  const questionStartedAt = useRef<number>(Date.now());
  const profileSkill = skillNameOverride ? undefined : skills.find((s) => s.id === skillId);
  const skill: Skill | undefined =
    profileSkill ??
    (skillNameOverride.trim()
      ? {
          id: `custom-${skillNameOverride
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")}`,
          name: skillNameOverride.trim(),
          status: "needs-evidence",
          source: "manual",
        }
      : undefined);
  const selectedSkillName = skill?.name;
  const skillSwitchOptions = useMemo(() => {
    const names = [...skills.map((candidate) => candidate.name), ...CORE_ASSESSMENT_SKILLS];
    return names.filter(
      (name, index) =>
        name.trim() &&
        names.findIndex((candidate) => candidate.toLowerCase() === name.toLowerCase()) === index,
    );
  }, [skills]);
  const liveCodingChallenge = useMemo(
    () => createLiveCodingChallenge(selectedSkillName ?? "Python"),
    [selectedSkillName],
  );
  const repoContextSignals: RepoContextSignals | undefined =
    analysis?.repoContextSignals ?? record?.analysis?.repoContextSignals;
  activeIntegrityAttemptRef.current =
    step === 2 &&
    source === "live-coding" &&
    (liveCodingStarted || (liveCodingProbeRequired && !liveCodingProbeCompleted))
      ? "live-coding"
      : step === 4 && activeLayer === "layer2_assessment" && assessmentStarted
        ? "layer2-assessment"
        : step === 4 &&
            activeLayer === "layer3_scenario" &&
            scenarioStarted &&
            (!scenarioResult ||
              (scenarioFollowUpPrompt.length > 0 && scenarioResult.followUpSummary === undefined))
          ? "layer3-scenario"
          : null;
  const integrityTrackingRef = useRef(false);
  integrityTrackingRef.current =
    (step === 2 &&
      ((source === "live-coding" &&
        (liveCodingStarted || (liveCodingProbeRequired && !liveCodingProbeCompleted))) ||
        (source === "oral-walkthrough" && oralDefenseStarted))) ||
    (step === 4 &&
      ((activeLayer === "layer2_assessment" && assessmentStarted) ||
        (activeLayer === "layer3_scenario" &&
          scenarioStarted &&
          (!scenarioResult ||
            (scenarioFollowUpPrompt.length > 0 && scenarioResult.followUpSummary === undefined)))));
  terminateActiveAttemptRef.current = (reason) => {
    if (attemptTerminatedRef.current) return;
    attemptTerminatedRef.current = true;
    setAttemptTerminated(true);
    setTerminationReason(reason);
    setIntegrityFlagged(true);
    setIntegrityWarning(true);
    setFocusLocked(true);

    const failedResult: VerificationLayerResult = {
      completed: true,
      passed: false,
      score: 0,
      completedAt: new Date().toISOString(),
      summary: "Attempt terminated because focus left the assessment.",
    };
    if (activeIntegrityAttemptRef.current === "layer2-assessment") {
      setAssessmentStarted(false);
      setAssessmentResult(failedResult);
    } else if (activeIntegrityAttemptRef.current === "layer3-scenario") {
      setScenarioBaseResult(failedResult);
      setScenarioResult(failedResult);
      setScenarioFollowUpPrompt("");
    } else if (activeIntegrityAttemptRef.current === "live-coding") {
      setLiveCodingStarted(false);
      setLiveCodingResult(failedResult);
    }
    if (awayTimeoutRef.current !== null) {
      window.clearTimeout(awayTimeoutRef.current);
      awayTimeoutRef.current = null;
    }
    fullscreenGuardActiveRef.current = false;
    exitFullscreenRef.current();
  };
  useEffect(() => {
    let cancelled = false;

    async function loadSkills() {
      try {
        const [profile, loadedSkills] = await Promise.all([
          getAuthenticatedProfile(),
          getAuthenticatedSkillProgress(),
        ]);
        if (cancelled) return;

        setAuthenticatedUserId(profile.user.id);
        setSkills(loadedSkills);
        setSkillsLoaded(true);
        if (presetSkill) {
          const found = loadedSkills.find((x) => areJobSkillsEquivalent(x.name, presetSkill));
          if (found) {
            setSkillId(found.id);
            setSkillNameOverride("");
            setActiveLayer("layer1_artifact");
            setStep(1);
          } else {
            setSkillId("");
            setSkillNameOverride(presetSkill.trim());
            setActiveLayer("layer1_artifact");
            setStep(1);
          }
        }
      } catch (loadError) {
        if (!cancelled) setSkillsLoaded(true);
        if (!cancelled) {
          setError(
            loadError instanceof Error ? loadError.message : "We couldn't load your skills.",
          );
        }
      }
    }

    void loadSkills();
    return () => {
      cancelled = true;
    };
  }, [presetSkill]);

  useEffect(() => {
    const clearAwayTimeout = () => {
      if (awayTimeoutRef.current !== null) {
        window.clearTimeout(awayTimeoutRef.current);
        awayTimeoutRef.current = null;
      }
    };
    const markFocusLoss = (cause: "focus" | "fullscreen" = "focus") => {
      if (
        !integrityTrackingRef.current ||
        awayStartedAt.current !== null ||
        attemptTerminatedRef.current
      ) {
        return;
      }
      const startedAt = Date.now();
      const strictAttemptActive = activeIntegrityAttemptRef.current !== null;
      awayStartedAt.current = startedAt;
      const nextCount = tabSwitchCountRef.current + 1;
      tabSwitchCountRef.current = nextCount;
      setTabSwitchCount(nextCount);
      setIntegrityWarning(true);
      setFocusLockCause(cause);
      fullscreenViolationRef.current = cause === "fullscreen";
      if (!strictAttemptActive) {
        if (nextCount > 2) setIntegrityFlagged(true);
        return;
      }

      setFocusLocked(true);
      if (nextCount >= 2) {
        terminateActiveAttemptRef.current("multiple-focus-losses");
      } else {
        awayTimeoutRef.current = window.setTimeout(() => {
          if (awayStartedAt.current === startedAt) {
            terminateActiveAttemptRef.current("away-duration");
          }
        }, 8001);
      }
    };
    const markFocusReturn = () => {
      const startedAt = awayStartedAt.current;
      if (startedAt === null) return;
      clearAwayTimeout();
      awayStartedAt.current = null;
      const elapsedMs = Math.max(0, Date.now() - startedAt);
      const elapsedSeconds = Math.ceil(elapsedMs / 1000);
      setAwayDurationMs((current) => current + elapsedMs);
      setTotalAwaySeconds((current) => current + elapsedSeconds);
      if (elapsedMs > 8000 && activeIntegrityAttemptRef.current !== null) {
        terminateActiveAttemptRef.current("away-duration");
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") markFocusLoss();
      else markFocusReturn();
    };
    const handleFullscreenChange = () => {
      const isFullscreen = Boolean(document.fullscreenElement);
      setFullscreenActive(isFullscreen);
      if (isFullscreen) {
        markFocusReturn();
      } else if (
        !fullscreenBypassRef.current &&
        fullscreenGuardActiveRef.current &&
        integrityTrackingRef.current
      ) {
        setFullscreenExitCount((count) => count + 1);
        fullscreenViolationRef.current = true;
        setFocusLockCause("fullscreen");
        markFocusLoss("fullscreen");
      }
    };
    const handleWindowBlur = () => markFocusLoss();
    const handleWindowFocus = () => markFocusReturn();

    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      clearAwayTimeout();
      awayStartedAt.current = null;
    };
  }, []);

  const attachment = source ? ATTACHMENT_CONFIG[source] : null;
  const attachmentLinkLabel =
    selectedArtifact === "demo"
      ? "Live deployed URL / Colab notebook"
      : selectedArtifact === "coding"
        ? "LeetCode or HackerRank profile / result URL"
        : attachment?.linkLabel;
  const attachmentLinkPlaceholder =
    selectedArtifact === "demo"
      ? "https://your-demo.example.com or https://colab.research.google.com/..."
      : selectedArtifact === "coding"
        ? "https://leetcode.com/u/you/ or https://www.hackerrank.com/profile/you"
        : attachment?.linkPlaceholder;
  const attachmentNotesLabel =
    selectedArtifact === "demo"
      ? "What the demo demonstrates"
      : selectedArtifact === "coding"
        ? "Challenge, solution, and result details"
        : attachment?.notesLabel;
  const attachmentNotesPlaceholder =
    selectedArtifact === "demo"
      ? "Describe the user flow, the part you built, and how someone can verify the deployed behavior."
      : selectedArtifact === "coding"
        ? "Name the challenge, summarize your approach, and include the result or profile context."
        : attachment?.notesPlaceholder;
  const projectFileSummary = projectFile
    ? `Local project file: ${projectFile.name} (${projectFile.size} bytes; ${projectFile.type || "unknown file type"})`
    : "";
  const evidenceNotes =
    source === "instructor-signoff"
      ? `Instructor: ${instructorName.trim()} <${instructorEmail.trim()}>\n${notes.trim()}`
      : source === "live-coding"
        ? liveCodingResult
          ? [
              `In-platform ${liveCodingChallenge.language} live-coding check.`,
              liveCodingChallenge.prompt,
              `Test checks: ${liveCodingChecks.map((check) => `${check.label}: ${check.passed ? "passed" : "not passed"}`).join("; ")}`,
              "Candidate solution:",
              liveCodingCode,
            ].join("\n\n")
          : ""
        : source === "oral-walkthrough"
          ? [
              ...oralDefenseResponses.flatMap((response, index) =>
                response.trim()
                  ? [`Question ${index + 1}: ${ORAL_DEFENSE_QUESTIONS[index]}`, response.trim()]
                  : [],
              ),
              notes.trim(),
              url.trim() ? `Optional recording: ${url.trim()}` : "",
            ]
              .filter(Boolean)
              .join("\n\n")
          : source === "in-platform-project"
            ? [
                notes.trim(),
                projectFileSummary,
                projectFileText ? `Readable file text excerpt:\n${projectFileText}` : "",
              ]
                .filter(Boolean)
                .join("\n\n")
            : notes.trim();
  const scenario = useMemo(() => {
    const base = selectedSkillName
      ? scenarioPrompt(selectedSkillName)
      : "Describe a solution for your target skill.";
    return repoContextSignals
      ? `${base}\n\n${createRepoGroundedScenarioQuestion(repoContextSignals)}`
      : base;
  }, [repoContextSignals, selectedSkillName]);
  const repoFollowUpReference = useMemo(
    () =>
      repoContextSignals
        ? [
            repoContextSignals.projectName,
            ...repoContextSignals.technologies.slice(0, 3),
            ...repoContextSignals.files.slice(0, 2),
          ]
            .filter(Boolean)
            .join(" ")
        : null,
    [repoContextSignals],
  );
  const artifactReference = useMemo(() => {
    if (artifactSkipped) return null;
    if (analysis?.repo?.fullName) return analysis.repo.fullName;
    if (url.trim() && isHttpUrl(url.trim())) {
      const link = new URL(url.trim());
      return `${link.hostname}${link.pathname.replace(/\/$/, "")}`;
    }
    const noteExcerpt = evidenceNotes.trim().split(/\r?\n/)[0]?.slice(0, 100);
    if (noteExcerpt) return noteExcerpt;
    return selectedArtifact
      ? (ARTIFACT_CHOICES.find((choice) => choice.id === selectedArtifact)?.label ?? null)
      : null;
  }, [analysis?.repo?.fullName, artifactSkipped, evidenceNotes, selectedArtifact, url]);
  const integrityStatus: VerificationIntegrityStatus = integrityFlagged
    ? "flagged"
    : tabSwitchCount > 0
      ? "focus_warning"
      : "verified_clean";
  const scenarioRequiresProbe = Boolean(
    scenarioOriginality && requiresOriginalityProbe(scenarioOriginality),
  );
  const mentorSignoffUrl =
    record?.mentorSignoffToken && typeof window !== "undefined"
      ? `${window.location.origin}/signoff/${record.mentorSignoffToken}`
      : "";

  const resetIntegritySession = () => {
    tabSwitchCountRef.current = 0;
    awayStartedAt.current = null;
    if (awayTimeoutRef.current !== null) {
      window.clearTimeout(awayTimeoutRef.current);
      awayTimeoutRef.current = null;
    }
    attemptTerminatedRef.current = false;
    fullscreenViolationRef.current = false;
    fullscreenGuardActiveRef.current = Boolean(document.fullscreenElement);
    setTabSwitchCount(0);
    setFullscreenExitCount(0);
    setTotalAwaySeconds(0);
    setAwayDurationMs(0);
    setIntegrityWarning(false);
    setIntegrityFlagged(false);
    setFocusLocked(false);
    setAttemptTerminated(false);
    setTerminationReason(null);
    setFocusLockCause("focus");
    setFullscreenActive(Boolean(document.fullscreenElement));
    setFullscreenMessage(null);
  };

  const requestTestFullscreen = (): boolean | Promise<boolean> => {
    if (!document.documentElement.requestFullscreen) {
      if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
        fullscreenBypassRef.current = true;
        fullscreenGuardActiveRef.current = false;
        setFullscreenActive(false);
        setFullscreenMessage(null);
        return true;
      }
      setFullscreenMessage(
        "Fullscreen mode is required to begin this assessment. Click 'Enter Fullscreen & Start' to continue.",
      );
      return false;
    }
    if (document.fullscreenElement) {
      fullscreenGuardActiveRef.current = true;
      setFullscreenActive(true);
      setFullscreenMessage(null);
      return true;
    }
    fullscreenBypassRef.current = false;
    try {
      return document.documentElement
        .requestFullscreen()
        .then(() => {
          if (!document.fullscreenElement) {
            setFullscreenMessage(
              "Fullscreen mode is required to begin this assessment. Click 'Enter Fullscreen & Start' to continue.",
            );
            return false;
          }
          fullscreenGuardActiveRef.current = true;
          setFullscreenActive(true);
          setFullscreenMessage(null);
          return true;
        })
        .catch(() => {
          setFullscreenMessage(
            "Fullscreen mode is required to begin this assessment. Click 'Enter Fullscreen & Start' to continue.",
          );
          return false;
        });
    } catch {
      setFullscreenMessage(
        "Fullscreen mode is required to begin this assessment. Click 'Enter Fullscreen & Start' to continue.",
      );
      return false;
    }
  };

  const exitTestFullscreen = async () => {
    fullscreenGuardActiveRef.current = false;
    if (!document.fullscreenElement || !document.exitFullscreen) {
      setFullscreenActive(false);
      return;
    }
    try {
      await document.exitFullscreen();
      setFullscreenActive(false);
    } catch {
      setFullscreenMessage("Fullscreen could not be closed automatically.");
    }
  };
  exitFullscreenRef.current = () => {
    void exitTestFullscreen();
  };

  const runFullscreenGatedAttempt = (attempt: FullscreenAttemptKind, onStarted: () => void) => {
    setFullscreenGate(attempt);
    setFullscreenRequestPending(true);
    const request = requestTestFullscreen();
    const complete = (allowed: boolean) => {
      setFullscreenRequestPending(false);
      if (!allowed) return;
      setFullscreenGate(null);
      resetIntegritySession();
      onStarted();
    };
    if (typeof request === "boolean") {
      complete(request);
    } else {
      void request.then(complete);
    }
  };

  const renderFullscreenGate = (attempt: FullscreenAttemptKind, startAttempt: () => void) =>
    fullscreenGate === attempt && (
      <div
        role="status"
        className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100"
      >
        <p className="text-sm font-semibold">
          Fullscreen mode is required to begin this assessment. Click &apos;Enter Fullscreen &amp;
          Start&apos; to continue.
        </p>
        {fullscreenMessage && <p className="mt-2 text-xs">{fullscreenMessage}</p>}
        <Button
          type="button"
          className="mt-3 rounded-full"
          disabled={fullscreenRequestPending}
          onClick={startAttempt}
        >
          Enter Fullscreen &amp; Start
        </Button>
      </div>
    );

  const resumeLockedAttempt = () => {
    if (focusLockCause !== "fullscreen") {
      setFocusLocked(false);
      return;
    }
    setFullscreenRequestPending(true);
    const request = requestTestFullscreen();
    const resume = (allowed: boolean) => {
      setFullscreenRequestPending(false);
      if (!allowed) return;
      questionStartedAt.current = Date.now();
      setFocusLocked(false);
    };
    if (typeof request === "boolean") {
      resume(request);
    } else {
      void request.then(resume);
    }
  };

  const renderFullscreenControl = () => (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="rounded-full"
        onClick={() => void requestTestFullscreen()}
      >
        {fullscreenActive ? "Fullscreen Test Mode Active" : "Enter Fullscreen Test Mode"}
      </Button>
      {fullscreenMessage && (
        <p role="status" className="max-w-64 text-xs text-muted-foreground">
          {fullscreenMessage}
        </p>
      )}
    </div>
  );

  const renderFocusLockOverlay = (
    visible: boolean,
    restartAttempt: () => void,
    restartLabel: string,
  ) =>
    visible &&
    (focusLocked || attemptTerminated) && (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="focus-lock-title"
        data-integrity-status={attemptTerminated ? "flagged" : integrityStatus}
        className="absolute inset-0 z-40 flex items-center justify-center rounded-2xl bg-slate-950/95 p-5 text-white backdrop-blur-xl"
      >
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-white/15 bg-slate-900/80 p-5 shadow-2xl">
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">
              {attemptTerminated ? "Integrity status: flagged" : "Integrity checkpoint"}
            </p>
            <h3 id="focus-lock-title" className="mt-2 font-display text-xl font-bold">
              {attemptTerminated
                ? fullscreenViolationRef.current
                  ? "Test Terminated — Fullscreen Mode Exited"
                  : "Test Terminated — Multiple Tab Switches Detected"
                : focusLockCause === "fullscreen"
                  ? "Fullscreen Exited — Session Locked"
                  : "Focus Lost / Session Paused"}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-200">
              {attemptTerminated
                ? fullscreenViolationRef.current
                  ? "The test ended after fullscreen mode was exited again. Your current attempt is marked failed."
                  : terminationReason === "away-duration"
                    ? "The test ended because this window was away for more than 8 seconds."
                    : "The test ended after a second focus loss. Your current attempt is marked failed."
                : focusLockCause === "fullscreen"
                  ? "The assessment is locked until fullscreen mode is restored."
                  : "Your assessment is paused. Return to this window and resume to continue."}
            </p>
          </div>
          <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
            {attemptTerminated
              ? "Start a fresh attempt to receive a new randomized question set."
              : focusLockCause === "fullscreen"
                ? "Final warning: one more fullscreen exit or tab switch will immediately terminate this attempt."
                : "Final warning: one more focus loss or more than 8 seconds away will immediately terminate this attempt."}
            <span className="mt-1 block text-xs text-slate-200">
              {tabSwitchCount} focus loss{tabSwitchCount === 1 ? "" : "es"} ·{" "}
              {(awayDurationMs / 1000).toFixed(1)}s recorded away
            </span>
          </div>
          {attemptTerminated ? (
            <Button type="button" className="rounded-full" onClick={restartAttempt}>
              {restartLabel}
            </Button>
          ) : (
            <Button
              type="button"
              className="rounded-full"
              onClick={resumeLockedAttempt}
              disabled={tabSwitchCount !== 1}
            >
              {focusLockCause === "fullscreen"
                ? "Re-Enter Fullscreen & Resume (Final Warning)"
                : "Resume Test (Final Warning)"}
            </Button>
          )}
          {fullscreenMessage && (
            <p role="status" className="text-xs text-amber-100">
              {fullscreenMessage}
            </p>
          )}
        </div>
      </div>
    );

  const selectAssessmentSkill = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setSkillSelectionError("Enter a skill name before switching.");
      return;
    }

    const profileMatch = skills.find(
      (candidate) => candidate.name.toLowerCase() === trimmed.toLowerCase(),
    );
    setSkillId(profileMatch?.id ?? "");
    setSkillNameOverride(profileMatch ? "" : trimmed);
    setSkillSelectionError(null);
    setRecord(null);
    pendingRecord.current = null;
    recordPersisted.current = false;
    setSource("live-coding");
    setArtifactSkipped(true);
    setAnalysis(createLayerOnlyAnalysis());
    setAssessmentStarted(false);
    setAssessmentQuestions([]);
    setAssessmentAnswers({});
    setAssessmentResult(null);
    setActiveQuestionIndex(0);
    setResponseTimes([]);
    setScenarioResponse("");
    setScenarioBaseResult(null);
    setScenarioResult(null);
    setScenarioFollowUpPrompt("");
    setScenarioInitialResponse("");
    setScenarioFollowUpResponse("");
    setCustomSkillDraft("");
    setError(null);
    resetIntegritySession();
  };

  const resolveLayerSkill = (): string => {
    if (selectedSkillName?.trim()) return selectedSkillName.trim();
    const defaultSkill =
      skills.find((candidate) => skillState(candidate) === "needs-evidence") ?? skills[0];
    if (defaultSkill) {
      setSkillId(defaultSkill.id);
      setSkillNameOverride("");
      return defaultSkill.name;
    }
    setSkillId("");
    setSkillNameOverride("Python");
    return "Python";
  };

  const skillSwitcher = (layerLabel: string) => (
    <div
      aria-label={`${layerLabel} skill selector`}
      className="mt-4 space-y-2 rounded-xl border border-border/60 bg-background/50 p-3"
    >
      <p className="text-xs font-semibold">
        Testing skill: <span className="text-primary">{selectedSkillName || "Python"}</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {skillSwitchOptions.map((name) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant={
              selectedSkillName?.toLowerCase() === name.toLowerCase() ? "default" : "outline"
            }
            className="h-7 rounded-full px-2.5 text-[11px]"
            aria-pressed={selectedSkillName?.toLowerCase() === name.toLowerCase()}
            disabled={
              assessmentStarted || focusLocked || attemptTerminated || isSaving || isAnalyzing
            }
            onClick={() => selectAssessmentSkill(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label={`${layerLabel} custom skill name`}
          value={customSkillDraft}
          onChange={(event) => {
            setCustomSkillDraft(event.target.value);
            setSkillSelectionError(null);
          }}
          placeholder="Or enter any skill name"
          className="h-8 min-w-48 flex-1 rounded-full text-xs"
          disabled={
            assessmentStarted || focusLocked || attemptTerminated || isSaving || isAnalyzing
          }
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 rounded-full"
          disabled={
            assessmentStarted || focusLocked || attemptTerminated || isSaving || isAnalyzing
          }
          onClick={() => selectAssessmentSkill(customSkillDraft)}
        >
          Use skill
        </Button>
      </div>
      {skillSelectionError && (
        <p role="status" className="text-xs font-medium text-destructive">
          {skillSelectionError}
        </p>
      )}
    </div>
  );

  const advanceAssessmentQuestion = useCallback(() => {
    if (!assessmentStarted || assessmentResult || focusLocked || attemptTerminated) return;
    const elapsedSeconds = Math.min(
      QUESTION_DURATION_SECONDS,
      Math.max(1, Math.ceil((Date.now() - questionStartedAt.current) / 1000)),
    );
    const completedResponseTimes = [...responseTimes, elapsedSeconds];
    setResponseTimes(completedResponseTimes);

    if (activeQuestionIndex + 1 >= assessmentQuestions.length) {
      const score = scoreSkillAssessment(assessmentQuestions, assessmentAnswers);
      setAssessmentResult({
        ...score,
        avgSecondsPerQuestion: Math.round(
          completedResponseTimes.reduce((total, seconds) => total + seconds, 0) /
            completedResponseTimes.length,
        ),
      });
      setAssessmentStarted(false);
      exitFullscreenRef.current();
      setActiveLayer("layer3_scenario");
      setFullscreenGate("layer3");
      return;
    }

    setActiveQuestionIndex((current) => current + 1);
    setQuestionSecondsRemaining(QUESTION_DURATION_SECONDS);
    questionStartedAt.current = Date.now();
  }, [
    activeQuestionIndex,
    assessmentAnswers,
    assessmentQuestions,
    assessmentResult,
    assessmentStarted,
    attemptTerminated,
    focusLocked,
    responseTimes,
  ]);

  useEffect(() => {
    if (!assessmentStarted || assessmentResult || focusLocked || attemptTerminated) return;
    const timer = window.setInterval(
      () => setQuestionSecondsRemaining((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [assessmentStarted, assessmentResult, attemptTerminated, focusLocked]);

  useEffect(() => {
    if (
      questionSecondsRemaining > 0 ||
      !assessmentStarted ||
      assessmentResult ||
      focusLocked ||
      attemptTerminated
    ) {
      return;
    }
    advanceAssessmentQuestion();
  }, [
    activeQuestionIndex,
    advanceAssessmentQuestion,
    assessmentResult,
    assessmentStarted,
    attemptTerminated,
    focusLocked,
    questionSecondsRemaining,
  ]);

  const runLiveCodingTests = useCallback(() => {
    if (focusLocked || attemptTerminated) return;
    const checks = evaluateLiveCodingCode(liveCodingChallenge, liveCodingCode);
    const passedCount = checks.filter((check) => check.passed).length;
    const score = Math.round((passedCount / checks.length) * 100);
    const originality = analyzeSubmissionOriginality({
      text: liveCodingCode,
      submissionType: "live_coding",
      telemetry: submissionTelemetrySnapshot(
        liveCodingTelemetryRef.current,
        tabSwitchCount,
        fullscreenExitCount,
      ),
    });
    const probeRequired = requiresOriginalityProbe(originality);
    setLiveCodingOriginality(originality);
    setLiveCodingFollowUpOriginality(null);
    setLiveCodingProbeRequired(probeRequired);
    setLiveCodingProbeCompleted(!probeRequired);
    setLiveCodingProbePassed(null);
    setLiveCodingProbeResponse("");
    setLiveCodingProbeSecondsRemaining(ORIGINALITY_PROBE_SECONDS);
    liveCodingFollowUpTelemetryRef.current = createSubmissionEditTelemetry();
    liveCodingProbeStartTabSwitchCountRef.current = tabSwitchCount;
    liveCodingProbeStartFullscreenExitCountRef.current = fullscreenExitCount;
    setLiveCodingChecks(checks);
    setLiveCodingResult({
      completed: true,
      passed: checks.every((check) => check.passed) && !probeRequired,
      score,
      completedAt: new Date().toISOString(),
      summary: `${passedCount} of ${checks.length} static edge-case checks passed. Candidate code is reviewed as text and is not executed.${
        probeRequired
          ? " Complete the 45-second live follow-up probe before this submission can earn full credit."
          : ""
      }`,
    });
    setLiveCodingStarted(false);
    exitFullscreenRef.current();
  }, [
    attemptTerminated,
    focusLocked,
    fullscreenExitCount,
    liveCodingChallenge,
    liveCodingCode,
    tabSwitchCount,
  ]);

  const evaluateLiveCodingProbe = () => {
    if (
      !liveCodingResult ||
      liveCodingProbeCompleted ||
      liveCodingProbeSecondsRemaining <= 0 ||
      focusLocked ||
      attemptTerminated
    ) {
      return;
    }
    const followUpOriginality = analyzeSubmissionOriginality({
      text: liveCodingProbeResponse,
      telemetry: submissionTelemetrySnapshot(
        liveCodingFollowUpTelemetryRef.current,
        tabSwitchCount,
        fullscreenExitCount,
      ),
    });
    const focusLossDuringProbe =
      tabSwitchCount > liveCodingProbeStartTabSwitchCountRef.current ||
      fullscreenExitCount > liveCodingProbeStartFullscreenExitCountRef.current;
    const originalityFailed =
      requiresOriginalityProbe(followUpOriginality) ||
      followUpOriginality.telemetry.pasteAttempts > 0;
    const followUpFailed = originalityFailed || focusLossDuringProbe;
    setLiveCodingFollowUpOriginality(followUpOriginality);
    setLiveCodingProbeCompleted(true);
    setLiveCodingProbePassed(!followUpFailed);
    if (followUpFailed) {
      setIntegrityFlagged(true);
      setIntegrityWarning(true);
    }
    setLiveCodingResult((current) =>
      current
        ? {
            ...current,
            passed: liveCodingChecks.every((check) => check.passed) && !followUpFailed,
            summary: `${current.summary} ${
              followUpFailed
                ? "The follow-up did not pass the originality or focus checks; this record is flagged."
                : "The live follow-up probe passed."
            }`,
          }
        : current,
    );
  };

  useEffect(() => {
    if (
      step !== 2 ||
      source !== "live-coding" ||
      !liveCodingStarted ||
      liveCodingResult ||
      focusLocked ||
      attemptTerminated
    ) {
      return;
    }
    const timer = window.setInterval(
      () => setLiveCodingSeconds((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [attemptTerminated, focusLocked, liveCodingResult, liveCodingStarted, source, step]);

  useEffect(() => {
    if (
      step !== 2 ||
      source !== "live-coding" ||
      !liveCodingStarted ||
      liveCodingSeconds > 0 ||
      liveCodingResult
    ) {
      return;
    }
    runLiveCodingTests();
  }, [liveCodingResult, liveCodingSeconds, liveCodingStarted, runLiveCodingTests, source, step]);

  useEffect(() => {
    if (
      step !== 2 ||
      source !== "live-coding" ||
      !liveCodingProbeRequired ||
      liveCodingProbeCompleted ||
      liveCodingProbeSecondsRemaining <= 0
    ) {
      return;
    }
    const timer = window.setInterval(
      () => setLiveCodingProbeSecondsRemaining((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [
    liveCodingProbeCompleted,
    liveCodingProbeRequired,
    liveCodingProbeSecondsRemaining,
    source,
    step,
  ]);

  useEffect(() => {
    if (
      !liveCodingProbeRequired ||
      liveCodingProbeCompleted ||
      liveCodingProbeSecondsRemaining > 0
    ) {
      return;
    }
    setLiveCodingProbeCompleted(true);
    setLiveCodingProbePassed(false);
    setIntegrityFlagged(true);
    setIntegrityWarning(true);
    setLiveCodingResult((current) =>
      current
        ? {
            ...current,
            passed: false,
            summary: `${current.summary} The 45-second live follow-up probe expired; this record is flagged.`,
          }
        : current,
    );
  }, [liveCodingProbeCompleted, liveCodingProbeRequired, liveCodingProbeSecondsRemaining]);

  const advanceOralDefense = useCallback(() => {
    if (!oralDefenseStarted) return;
    if (oralQuestionIndex + 1 >= ORAL_DEFENSE_QUESTIONS.length) {
      setOralDefenseStarted(false);
      setOralDefenseComplete(true);
      return;
    }
    setOralQuestionIndex((current) => current + 1);
    setOralSecondsRemaining(ORAL_RESPONSE_SECONDS);
  }, [oralDefenseStarted, oralQuestionIndex]);

  useEffect(() => {
    if (step !== 2 || source !== "oral-walkthrough" || !oralDefenseStarted) return;
    const timer = window.setInterval(
      () => setOralSecondsRemaining((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [oralDefenseStarted, source, step]);

  useEffect(() => {
    if (
      step !== 2 ||
      source !== "oral-walkthrough" ||
      !oralDefenseStarted ||
      oralSecondsRemaining > 0
    ) {
      return;
    }
    advanceOralDefense();
  }, [advanceOralDefense, oralDefenseStarted, oralSecondsRemaining, source, step]);

  const startTimedAssessment = () => {
    setError(null);
    setAssessmentStarted(false);
    setAssessmentQuestions([]);
    setAssessmentResult(null);
    runFullscreenGatedAttempt("layer2", () => {
      const assessmentSkill = resolveLayerSkill();
      const historySkill = resolveVerificationQuestionSkill(assessmentSkill) ?? assessmentSkill;
      const recentQuestionIds = getRecentAssessmentQuestionIds(historySkill);
      const sampledQuestions = createSkillAssessment(assessmentSkill, {
        recentQuestionIds,
      });
      const allQuestions = repoContextSignals
        ? addRepoGroundedAssessmentQuestion(
            sampledQuestions,
            assessmentSkill,
            repoContextSignals,
            recentQuestionIds,
          )
        : sampledQuestions;
      const questions = selectAssessmentQuestionsForMode(allQuestions, refreshMode === "refresh");
      setAssessmentQuestions(questions);
      rememberAssessmentQuestionIds(
        historySkill,
        questions.map((question) => question.id),
      );
      setAssessmentAnswers({});
      setActiveQuestionIndex(0);
      setQuestionSecondsRemaining(QUESTION_DURATION_SECONDS);
      setResponseTimes([]);
      questionStartedAt.current = Date.now();
      setAssessmentStarted(questions.length > 0);
    });
  };

  const startQuickRefresh = () => {
    if (!skill) {
      setError("Choose a skill before starting its refresh check.");
      return;
    }
    const analysedAt = new Date().toISOString();
    setSource("in-platform-project");
    setSelectedArtifact(null);
    setArtifactSkipped(true);
    setActiveLayer("layer2_assessment");
    setAnalysis({
      analysedAt,
      source: "text",
      checks: [],
      dimensions: [],
      overall: 0,
      outcome: "not_verified",
      reason: "Focused three-question skill refresh assessment.",
      warnings: [],
    });
    setRecord(null);
    setAssessmentResult(null);
    setScenarioResult(null);
    setAssessmentAnswers({});
    setAssessmentStarted(false);
    setActiveQuestionIndex(0);
    setStep(4);
    resetIntegritySession();
    startTimedAssessment();
  };

  const startScenarioAttempt = () => {
    setError(null);
    runFullscreenGatedAttempt("layer3", () => {
      scenarioTelemetryRef.current = createSubmissionEditTelemetry();
      scenarioFollowUpTelemetryRef.current = createSubmissionEditTelemetry();
      setScenarioOriginality(null);
      setScenarioFollowUpOriginality(null);
      setScenarioProbeExpired(false);
      setScenarioProbeSecondsRemaining(ORIGINALITY_PROBE_SECONDS);
      setScenarioStarted(true);
    });
  };

  const startLiveCodingAttempt = (starterCode: string) => {
    setLiveCodingStarted(false);
    setLiveCodingResult(null);
    setLiveCodingChecks([]);
    liveCodingTelemetryRef.current = createSubmissionEditTelemetry();
    liveCodingFollowUpTelemetryRef.current = createSubmissionEditTelemetry();
    setLiveCodingOriginality(null);
    setLiveCodingFollowUpOriginality(null);
    setLiveCodingProbeRequired(false);
    setLiveCodingProbeCompleted(false);
    setLiveCodingProbePassed(null);
    setLiveCodingProbeResponse("");
    setLiveCodingProbeSecondsRemaining(ORIGINALITY_PROBE_SECONDS);
    runFullscreenGatedAttempt("live-coding", () => {
      setLiveCodingCode(starterCode);
      setLiveCodingSeconds(LIVE_CODING_DURATION_SECONDS);
      setLiveCodingPasteWarning(false);
      setLiveCodingStarted(true);
    });
  };

  const evaluateScenario = () => {
    if (focusLocked || attemptTerminated) return;
    const baseResult = evaluateScenarioResponse(scenarioResponse);
    const originality = analyzeSubmissionOriginality({
      text: scenarioResponse,
      submissionType: "scenario",
      telemetry: submissionTelemetrySnapshot(
        scenarioTelemetryRef.current,
        tabSwitchCount,
        fullscreenExitCount,
      ),
    });
    const probeRequired = requiresOriginalityProbe(originality);
    const followUpReference =
      repoFollowUpReference ?? artifactReference ?? scenarioResponse.slice(0, 100);
    setScenarioOriginality(originality);
    setScenarioFollowUpOriginality(null);
    scenarioFollowUpTelemetryRef.current = createSubmissionEditTelemetry();
    scenarioProbeStartTabSwitchCountRef.current = tabSwitchCount;
    scenarioProbeStartFullscreenExitCountRef.current = fullscreenExitCount;
    setScenarioProbeSecondsRemaining(ORIGINALITY_PROBE_SECONDS);
    setScenarioProbeExpired(false);
    setScenarioBaseResult(baseResult);
    setScenarioInitialResponse(scenarioResponse);
    setScenarioFollowUpPrompt(
      probeRequired
        ? "45-second Live Follow-Up Probe: In your own words, clarify one concrete trade-off from your response. Name the alternative, explain the system constraint that drove your choice, and give one test that would challenge it."
        : createScenarioFollowUpQuestion(followUpReference),
    );
    setScenarioFollowUpResponse("");
    setScenarioResult({
      ...baseResult,
      passed: false,
      followUpPassed: false,
      summary: baseResult.passed
        ? "Scenario rubric passed. Complete the artifact-grounded follow-up to finish this layer."
        : baseResult.summary,
    });
  };

  const evaluateScenarioFollowUpResponse = () => {
    if (
      !scenarioBaseResult ||
      focusLocked ||
      attemptTerminated ||
      scenarioProbeExpired ||
      (scenarioRequiresProbe && scenarioProbeSecondsRemaining <= 0)
    ) {
      return;
    }
    const followUpReference =
      repoFollowUpReference ?? artifactReference ?? scenarioInitialResponse.slice(0, 100);
    const followUp = evaluateScenarioFollowUp(scenarioFollowUpResponse, followUpReference);
    const followUpOriginality = analyzeSubmissionOriginality({
      text: scenarioFollowUpResponse,
      submissionType: "scenario",
      telemetry: submissionTelemetrySnapshot(
        scenarioFollowUpTelemetryRef.current,
        tabSwitchCount,
        fullscreenExitCount,
      ),
    });
    const focusLossDuringProbe =
      tabSwitchCount > scenarioProbeStartTabSwitchCountRef.current ||
      fullscreenExitCount > scenarioProbeStartFullscreenExitCountRef.current;
    const originalityFailed =
      requiresOriginalityProbe(followUpOriginality) ||
      followUpOriginality.telemetry.pasteAttempts > 0;
    const followUpPassed = followUp.passed && !originalityFailed && !focusLossDuringProbe;
    const score = Math.round(((scenarioBaseResult.score ?? 0) + (followUp.score ?? 0)) / 2);
    const passed = scenarioBaseResult.passed && followUpPassed;
    setScenarioFollowUpOriginality(followUpOriginality);
    if (originalityFailed || focusLossDuringProbe) {
      setIntegrityFlagged(true);
      setIntegrityWarning(true);
    }
    setScenarioResult({
      ...scenarioBaseResult,
      passed,
      score,
      completedAt: followUp.completedAt,
      followUpPassed,
      followUpSummary: followUp.summary,
      summary: `${scenarioBaseResult.summary} ${followUp.summary}${
        originalityFailed || focusLossDuringProbe
          ? " Originality or focus checks did not pass; this record is flagged."
          : ""
      }`,
    });
    exitFullscreenRef.current();
  };

  useEffect(() => {
    if (
      step !== 4 ||
      activeLayer !== "layer3_scenario" ||
      !scenarioStarted ||
      !scenarioRequiresProbe ||
      !scenarioFollowUpPrompt ||
      (!scenarioBaseResult?.passed && !scenarioRequiresProbe) ||
      scenarioResult?.followUpSummary !== undefined ||
      scenarioProbeExpired
    ) {
      return;
    }
    if (scenarioProbeSecondsRemaining <= 0) {
      setScenarioProbeExpired(true);
      setIntegrityFlagged(true);
      setIntegrityWarning(true);
      setScenarioResult((current) =>
        current
          ? {
              ...current,
              passed: false,
              followUpPassed: false,
              followUpSummary:
                "The 45-second live follow-up probe expired; this record is flagged.",
              summary: `${current.summary} The follow-up probe expired.`,
            }
          : current,
      );
      return;
    }
    const timer = window.setInterval(
      () => setScenarioProbeSecondsRemaining((current) => Math.max(0, current - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [
    activeLayer,
    scenarioBaseResult?.passed,
    scenarioFollowUpPrompt,
    scenarioProbeExpired,
    scenarioProbeSecondsRemaining,
    scenarioRequiresProbe,
    scenarioResult?.followUpSummary,
    scenarioStarted,
    step,
  ]);

  const chooseArtifact = (choice: (typeof ARTIFACT_CHOICES)[number]["id"]) => {
    const preservingCompletedLayers = record !== null;
    setError(null);
    setActiveLayer(choice === "skip" ? "layer2_assessment" : "layer1_artifact");
    setSelectedArtifact(choice);
    setAnalysis(null);
    if (!preservingCompletedLayers) {
      setRecord(null);
      setAssessmentResult(null);
      setScenarioResult(null);
      setScenarioBaseResult(null);
      setScenarioFollowUpPrompt("");
      setScenarioInitialResponse("");
      setScenarioFollowUpResponse("");
      setAssessmentStarted(false);
      setAssessmentAnswers({});
      setAssessmentQuestions([]);
      setScenarioResponse("");
    }
    setUrl("");
    setNotes("");
    setProjectFile(null);
    setProjectFileText("");
    setIsReadingProjectFile(false);
    setArtifactSkipped(choice === "skip");

    if (choice === "skip") {
      setSource("live-coding");
      setAnalysis(createLayerOnlyAnalysis());
      setStep(4);
      return;
    }

    const method =
      choice === "github"
        ? "github-repo"
        : choice === "demo"
          ? "in-platform-project"
          : "live-coding";
    setSource(method);
    setStep(2);
  };

  const handleProjectFileSelection = async (file: File | undefined) => {
    setError(null);
    setProjectFileText("");
    setProjectFile(file ?? null);
    if (!file) return;

    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!PROJECT_FILE_EXTENSIONS.includes(extension)) {
      setProjectFile(null);
      setError(`Choose a supported file type: ${PROJECT_FILE_EXTENSIONS.join(", ")}.`);
      return;
    }

    if (!TEXT_PROJECT_EXTENSIONS.includes(extension)) return;
    setIsReadingProjectFile(true);
    try {
      const contents = await readProjectTextExcerpt(file);
      setProjectFileText(contents.slice(0, PROJECT_TEXT_EXCERPT_LENGTH));
    } catch (readError) {
      setProjectFile(null);
      setError(
        readError instanceof Error
          ? readError.message
          : "Could not read the selected project file.",
      );
    } finally {
      setIsReadingProjectFile(false);
    }
  };

  const continueWithAnotherLayer = () => {
    pendingRecord.current = null;
    recordPersisted.current = false;
    if (record && getVerificationIntegrityStatus(record) === "flagged") {
      setRecord(null);
      resetIntegritySession();
      setAnalysis(null);
      setArtifactSkipped(false);
      setSource("");
      setActiveLayer("layer1_artifact");
      setStep(1);
      window.setTimeout(() => scrollToLayer("layer1-practical"), 0);
      return;
    }
    const nextTarget = !assessmentResult
      ? "layer2-assessment"
      : !scenarioResult
        ? "layer3-scenario"
        : null;
    if (nextTarget) {
      setStep(4);
      setActiveLayer(nextTarget === "layer2-assessment" ? "layer2_assessment" : "layer3_scenario");
      if (nextTarget === "layer2-assessment") startTimedAssessment();
      else startScenarioAttempt();
    } else {
      setStep(1);
      setActiveLayer("layer1_artifact");
    }
    window.setTimeout(() => {
      if (nextTarget) {
        scrollToLayer(nextTarget);
      } else if (typeof window.scrollTo === "function") {
        window.scrollTo({
          top: 0,
          behavior: getScrollBehavior(),
        });
      }
    }, 0);
  };

  const activateLayer = (layerKey: VerificationLayerKey) => {
    if (isAnalyzing || isSaving) return;
    const flaggedRecord = record && getVerificationIntegrityStatus(record) === "flagged";
    if (flaggedRecord) {
      setRecord(null);
      pendingRecord.current = null;
      recordPersisted.current = false;
      resetIntegritySession();
      setAssessmentStarted(false);
      setAssessmentAnswers({});
      setAssessmentResult(null);
      setAssessmentQuestions([]);
      setActiveQuestionIndex(0);
      setQuestionSecondsRemaining(QUESTION_DURATION_SECONDS);
      setResponseTimes([]);
      setScenarioResponse("");
      setScenarioBaseResult(null);
      setScenarioResult(null);
      setScenarioFollowUpPrompt("");
      setScenarioInitialResponse("");
      setScenarioFollowUpResponse("");
      if (layerKey === "layer1_artifact") {
        setAnalysis(null);
        setArtifactSkipped(false);
      } else {
        setSource("live-coding");
        setArtifactSkipped(true);
        setAnalysis(createLayerOnlyAnalysis());
      }
    }
    const selected =
      skill ?? skills.find((candidate) => skillState(candidate) === "needs-evidence") ?? skills[0];
    if (!selected && layerKey === "layer1_artifact") {
      setError("Add a skill to your profile before starting verification.");
      return;
    }

    setError(null);
    if (!skill && selected) {
      setSkillId(selected.id);
      setSkillNameOverride("");
    } else if (!selected) {
      resolveLayerSkill();
    }
    pendingRecord.current = null;
    recordPersisted.current = false;
    setActiveLayer(layerKey);

    if (layerKey === "layer1_artifact") {
      setFullscreenGate(null);
      setStep(1);
    } else {
      if (!analysis) {
        setArtifactSkipped(true);
        setSource((current) => current || record?.method || "live-coding");
        setAnalysis(createLayerOnlyAnalysis());
      }
      setStep(4);
      if (layerKey === "layer2_assessment") {
        const savedLayerPassed =
          !flaggedRecord && record && getVerificationLayers(record).layer2_assessment?.passed;
        if (!assessmentStarted && !assessmentResult?.passed && !savedLayerPassed) {
          startTimedAssessment();
        }
      } else if (activeLayer !== "layer3_scenario" || !scenarioStarted) {
        startScenarioAttempt();
      }
    }

    const targetId =
      layerKey === "layer1_artifact"
        ? "layer1-practical"
        : layerKey === "layer2_assessment"
          ? "layer2-assessment"
          : "layer3-scenario";
    window.setTimeout(() => {
      scrollToLayer(targetId);
    }, 0);
  };

  const startAnalysis = async () => {
    if (!skill || !source || started.current) return;
    const trimmedUrl = url.trim();
    if (source === "live-coding" && !liveCodingResult) {
      setError("Run the in-platform test cases before continuing.");
      return;
    }
    if (source === "oral-walkthrough" && (!oralDefenseComplete || !oralDefenseResult)) {
      setError("Complete and review all three timed oral defense questions before continuing.");
      return;
    }
    if (
      source === "github-repo" &&
      !/^https?:\/\/(www\.)?github\.com\/[^/\s]+\/[^/\s#?]+(?:\.git)?(?:[/?#].*)?$/i.test(
        trimmedUrl,
      )
    ) {
      setError("Enter a public GitHub repository URL to run the repository checks.");
      return;
    }
    if (trimmedUrl && !isHttpUrl(trimmedUrl)) {
      setError("Enter a valid web link beginning with http:// or https://.");
      return;
    }
    if (
      source === "instructor-signoff" &&
      (!instructorName.trim() ||
        !/^[^\s@]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(instructorEmail.trim()))
    ) {
      setError("Enter the instructor's name and a valid institutional email address.");
      return;
    }
    if (source === "in-platform-project" && !notes.trim()) {
      setError("Add a short project description.");
      return;
    }
    if (source === "in-platform-project" && !trimmedUrl && !projectFile) {
      setError("Attach a project file or add a demo/notebook URL.");
      return;
    }
    if (source !== "github-repo" && attachment?.notesRequired && !notes.trim()) {
      setError(`Add ${attachment.notesLabel.toLowerCase()} before running the assessment.`);
      return;
    }
    if (source !== "github-repo" && !trimmedUrl && !evidenceNotes.trim()) {
      setError("Add a link or submission details before running the assessment.");
      return;
    }

    started.current = true;
    setError(null);
    setAnalysis(null);
    pendingRecord.current = null;
    recordPersisted.current = false;
    setTick(0);
    setIsAnalyzing(true);
    setStep(3);
    const timer = setInterval(
      () => setTick((t) => Math.min(t + 1, RUNNING_STEPS.length - 1)),
      1400,
    );
    try {
      const result = await unwrapServerFnResponse(
        await run({
          data: {
            skillName: skill.name,
            method: source,
            evidenceUrl: trimmedUrl || undefined,
            notes: evidenceNotes || undefined,
          },
        }),
      );
      if (isRateLimitPayload(result)) {
        setError(result.error);
        setStep(2);
        return;
      }
      setAnalysis(result);
      setStep(4);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The analysis could not be completed.");
      setStep(2);
    } finally {
      clearInterval(timer);
      started.current = false;
      setIsAnalyzing(false);
    }
  };

  const finish = async () => {
    if (!skill || !source || !analysis || isSaving) return;
    setError(null);
    setIsSaving(true);
    try {
      const previousLayers = record ? getVerificationLayers(record) : {};
      const interactiveArtifactResult =
        source === "live-coding"
          ? liveCodingResult
          : source === "oral-walkthrough"
            ? oralDefenseResult
            : null;
      const submittedArtifact: VerificationLayerResult = artifactSkipped
        ? {
            completed: false,
            passed: false,
            skipped: true,
            summary: "Practical artifact intentionally skipped.",
          }
        : interactiveArtifactResult
          ? interactiveArtifactResult
          : {
              completed: true,
              passed: analysis.outcome === "verified",
              score: analysis.overall,
              completedAt: analysis.analysedAt,
              summary:
                analysis.outcome === "verified"
                  ? "Practical artifact passed the evidence review."
                  : "Artifact submitted; it did not independently pass the evidence review.",
            };
      const layer1Artifact =
        previousLayers.layer1_artifact?.passed && !submittedArtifact.passed
          ? previousLayers.layer1_artifact
          : submittedArtifact;
      const layer2Assessment =
        previousLayers.layer2_assessment?.passed && !assessmentResult?.passed
          ? previousLayers.layer2_assessment
          : (assessmentResult ?? previousLayers.layer2_assessment);
      const layer3Scenario =
        previousLayers.layer3_scenario?.passed && !scenarioResult?.passed
          ? previousLayers.layer3_scenario
          : (scenarioResult ?? previousLayers.layer3_scenario);
      const layers: VerificationLayers = {
        ...previousLayers,
        layer1_artifact: layer1Artifact,
        ...(layer2Assessment ? { layer2_assessment: layer2Assessment } : {}),
        ...(layer3Scenario ? { layer3_scenario: layer3Scenario } : {}),
      };
      const passedLayerCount = Object.values(layers).filter(
        (layer) => layer.completed && layer.passed,
      ).length;
      const isVerified = Boolean(
        refreshMode
          ? assessmentResult?.passed
          : layers.layer1_artifact?.passed ||
              (layers.layer2_assessment?.passed && layers.layer3_scenario?.passed),
      );
      const outcome: VerificationRecord["outcome"] = isVerified
        ? "verified"
        : passedLayerCount > 0 || analysis.outcome === "partial"
          ? "partial"
          : analysis.outcome;
      let rec = pendingRecord.current;
      if (!rec) {
        const { student } = await getAuthenticatedProfile();
        const sourceLabel =
          selectedArtifact === "demo"
            ? "Live demo / notebook"
            : selectedArtifact === "coding"
              ? "LeetCode / HackerRank signal"
              : getVerificationMethodLabel(source);
        const evidenceSummary = analysis.repo
          ? `${analysis.repo.fullName} — ${analysis.repo.commits} commits, ${analysis.repo.files} files${projectFileSummary ? ` — ${projectFileSummary}` : ""}`
          : artifactSkipped
            ? `Practical artifact skipped — completed layers: ${
                [
                  layer2Assessment?.passed ? "timed skill check" : null,
                  layer3Scenario?.passed ? "scenario defense" : null,
                ]
                  .filter(Boolean)
                  .join(", ") || "none yet"
              }`
            : source === "live-coding"
              ? `${sourceLabel} — ${liveCodingResult?.summary ?? "No completed code checks."}`
              : source === "oral-walkthrough"
                ? `${sourceLabel} — ${oralDefenseResult?.summary ?? "No completed oral defense."}`
                : [sourceLabel, url.trim(), evidenceNotes]
                    .filter(Boolean)
                    .join(" — ")
                    .slice(0, 2000) || "No inspectable evidence supplied";
        rec = {
          id: crypto.randomUUID(),
          token: `${skill.name.toLowerCase().replace(/[^a-z]/g, "")}-${Date.now().toString(36)}`,
          skillId: skill.id,
          skillName: skill.name,
          evidenceUrl: !artifactSkipped && url.trim() ? url.trim() : undefined,
          studentName: student?.name ?? "Authenticated student",
          method: source,
          outcome,
          evidenceSummary,
          timestamp: analysis.analysedAt,
          reason: isVerified
            ? `${analysis.reason} Verification layers passed: ${passedLayerCount} of 3.`
            : analysis.reason,
          signals: [
            ...analysis.checks.map((c) => ({
              type: c.id as SignalType,
              label: c.label,
              outcome: c.outcome,
              strength: c.strength,
              detail: c.detail,
            })),
            ...(layer2Assessment
              ? [
                  {
                    type: "live_check" as const,
                    label: "Timed skill check",
                    outcome: layer2Assessment.passed ? ("pass" as const) : ("fail" as const),
                    strength: (layer2Assessment.score ?? 0) / 100,
                    detail: layer2Assessment.summary ?? "Assessment completed.",
                  },
                ]
              : []),
            ...(layer3Scenario
              ? [
                  {
                    type: "quality" as const,
                    label: "Scenario defense",
                    outcome: layer3Scenario.passed ? ("pass" as const) : ("warn" as const),
                    strength: (layer3Scenario.score ?? 0) / 100,
                    detail: layer3Scenario.summary ?? "Scenario evaluated.",
                  },
                ]
              : []),
            ...(source === "live-coding" && liveCodingResult
              ? [
                  {
                    type: "live_check" as const,
                    label: "In-platform coding test",
                    outcome: liveCodingResult.passed ? ("pass" as const) : ("fail" as const),
                    strength: (liveCodingResult.score ?? 0) / 100,
                    detail: liveCodingResult.summary ?? "Coding checks completed.",
                  },
                ]
              : []),
            ...(source === "oral-walkthrough" && oralDefenseResult
              ? [
                  {
                    type: "evidence_source" as const,
                    label: "Timed oral defense",
                    outcome: oralDefenseResult.passed ? ("pass" as const) : ("warn" as const),
                    strength: (oralDefenseResult.score ?? 0) / 100,
                    detail: oralDefenseResult.summary ?? "Oral defense completed.",
                  },
                ]
              : []),
          ],
          analysis: {
            source: analysis.source,
            overall: Math.max(
              record?.analysis?.overall ?? 0,
              analysis.overall,
              submittedArtifact.score ?? 0,
              layer2Assessment?.score ?? 0,
              layer3Scenario?.score ?? 0,
            ),
            repo: analysis.repo as unknown as Record<string, unknown> | undefined,
            dimensions: analysis.dimensions,
            facts: Object.fromEntries(analysis.checks.map((c) => [c.label, c.facts])),
            warnings: analysis.warnings,
            layers,
            repoContextSignals: analysis.repoContextSignals,
            integrityStatus,
            tabSwitchCount,
            totalAwaySeconds,
            awayDurationMs,
            originality: summarizeOriginalityResults([
              ...(liveCodingOriginality ? [liveCodingOriginality] : []),
              ...(liveCodingFollowUpOriginality ? [liveCodingFollowUpOriginality] : []),
              ...(scenarioOriginality ? [scenarioOriginality] : []),
              ...(scenarioFollowUpOriginality ? [scenarioFollowUpOriginality] : []),
            ]),
            ...(source === "live-coding" || source === "oral-walkthrough" || projectFile
              ? {
                  submission: {
                    ...(source === "live-coding" ? { liveCodingCode } : {}),
                    ...(source === "oral-walkthrough" ? { oralDefenseResponses } : {}),
                    ...(projectFile
                      ? {
                          uploadedFile: {
                            name: projectFile.name,
                            type: projectFile.type || "application/octet-stream",
                            size: projectFile.size,
                            ...(projectFileText ? { textExcerpt: projectFileText } : {}),
                          },
                        }
                      : {}),
                  },
                }
              : {}),
          },
          ...(source === "instructor-signoff"
            ? {
                mentorSignoffToken: crypto.randomUUID().replace(/-/g, ""),
                mentorName: instructorName.trim(),
                mentorEmail: instructorEmail.trim(),
                mentorConfirmed: false,
              }
            : {}),
        };
        pendingRecord.current = rec;
      }

      if (!recordPersisted.current) {
        await persistVerificationRecord(rec);
        recordPersisted.current = true;
      }
      try {
        if (outcome === "verified") {
          completeWeeklyQuestTask(
            "verifiedSkill",
            getDailyProofSprintDate(),
            authenticatedUserId ?? undefined,
          );
        }
        if (
          !artifactSkipped &&
          (url.trim() || projectFile || source === "live-coding" || source === "oral-walkthrough")
        ) {
          completeWeeklyQuestTask(
            "evidenceArtifact",
            getDailyProofSprintDate(),
            authenticatedUserId ?? undefined,
          );
        }
      } catch (questError) {
        console.error("Could not save weekly verification quest progress.", questError);
        toast.error("Verification was saved, but weekly quest progress could not be updated.");
      }
      if (outcome === "verified" && skills.some((candidate) => candidate.name === skill.name)) {
        await persistVerifiedSkillProgress(skill.name, analysis.analysedAt);
      }
      setSkills(await getAuthenticatedSkillProgress());
      setRecord(rec);
      setStep(5);
      await exitTestFullscreen();
      if (outcome === "verified") toast.success(`${skill.name} is now verified`);
      else toast.warning(`${skill.name} needs stronger evidence`);
    } catch (persistenceError) {
      setError(
        persistenceError instanceof Error
          ? persistenceError.message
          : "We couldn't save or refresh the verification result.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const resetFlow = () => {
    setStep(0);
    setSkillId("");
    setSkillNameOverride("");
    setCustomSkillDraft("");
    setSkillSelectionError(null);
    setSource("");
    setSelectedArtifact(null);
    setArtifactSkipped(false);
    setActiveLayer(null);
    setUrl("");
    setNotes("");
    setProjectFile(null);
    setProjectFileText("");
    setIsReadingProjectFile(false);
    setInstructorName("");
    setInstructorEmail("");
    setTick(0);
    setError(null);
    resetIntegritySession();
    void exitTestFullscreen();
    setAnalysis(null);
    setRecord(null);
    setAssessmentStarted(false);
    setActiveQuestionIndex(0);
    setQuestionSecondsRemaining(QUESTION_DURATION_SECONDS);
    setResponseTimes([]);
    setAssessmentAnswers({});
    setAssessmentResult(null);
    setScenarioResponse("");
    setScenarioBaseResult(null);
    setScenarioResult(null);
    setScenarioFollowUpPrompt("");
    setScenarioInitialResponse("");
    setScenarioFollowUpResponse("");
    setScenarioStarted(false);
    setFullscreenGate(null);
    setPasteWarning(false);
    pendingRecord.current = null;
    recordPersisted.current = false;
  };

  const recordLayers: VerificationLayers = record ? getVerificationLayers(record) : {};
  const passedLayerCount = Object.values(recordLayers).filter(
    (layer) => layer?.completed && layer.passed,
  ).length;
  const layerTrack: {
    key: VerificationLayerKey;
    label: string;
    description: string;
    passed: boolean;
    active: boolean;
  }[] = [
    {
      key: "layer1_artifact",
      label: "LAYER 01 • PRACTICAL PROOF",
      description: "Repository, demo, or platform signal",
      passed: Boolean(
        recordLayers.layer1_artifact?.passed ||
        (!artifactSkipped &&
          (analysis?.outcome === "verified" ||
            (source === "live-coding" && liveCodingResult?.passed) ||
            (source === "oral-walkthrough" && oralDefenseResult?.passed))),
      ),
      active: activeLayer === "layer1_artifact",
    },
    {
      key: "layer2_assessment",
      label: "LAYER 02 • TIMED SKILL CHECK",
      description: "Five timed questions",
      passed: Boolean(recordLayers.layer2_assessment?.passed || assessmentResult?.passed),
      active: activeLayer === "layer2_assessment",
    },
    {
      key: "layer3_scenario",
      label: "LAYER 03 • SCENARIO DEFENSE",
      description: "Applied rubric review",
      passed: Boolean(recordLayers.layer3_scenario?.passed || scenarioResult?.passed),
      active: activeLayer === "layer3_scenario",
    },
  ];
  const currentPassedLayerCount = layerTrack.filter((layer) => layer.passed).length;
  const singlePassedLayer = layerTrack.find((layer) => layer.passed)?.key;
  const layerProgress = Math.round((currentPassedLayerCount / 3) * 100);
  const currentDepthLabel =
    currentPassedLayerCount >= 3
      ? "Mastery Verified (3/3)"
      : currentPassedLayerCount === 2
        ? "Multi-Layer Verified (2/3)"
        : currentPassedLayerCount === 1
          ? singlePassedLayer === "layer1_artifact"
            ? "Verified (Layer 1)"
            : singlePassedLayer === "layer2_assessment"
              ? "Layer 2 Complete (1/3)"
              : "Layer 3 Complete (1/3)"
          : "Build your proof";

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-7">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent />
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Evidence review / student work
              </p>
              <div>
                <h1 className="editorial-display">Verify a skill</h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground sm:text-base">
                  Share a project or another source of evidence, then review what it demonstrates
                  and where you could grow next.
                </p>
                {presetSkill && fromJob ? (
                  <p
                    role="status"
                    className="mt-4 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm font-medium"
                  >
                    Verifying {presetSkill} to unlock {fromJob}
                  </p>
                ) : null}
              </div>
              {error && step === 0 && (
                <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {currentDepthLabel}
              </span>
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section className="glass-panel rounded-2xl border border-border/70 p-4">
          <Button
            type="button"
            variant="ghost"
            className="h-auto p-0 font-semibold"
            aria-expanded={githubQuickImportOpen}
            onClick={() => setGithubQuickImportOpen((open) => !open)}
          >
            {githubQuickImportOpen ? "Close GitHub quick import" : "Quick import from GitHub"}
          </Button>
          {githubQuickImportOpen ? (
            <div className="mt-4">
              <GitHubProofImporter compact />
            </div>
          ) : null}
        </section>

        <section
          aria-label="Three-layer verification progress"
          className="glass-card relative overflow-hidden rounded-3xl border p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              Verification depth
            </p>
            <span className="editorial-pill text-xs">{currentDepthLabel}</span>
          </div>
          <div className="relative mt-4 grid gap-2 sm:grid-cols-3">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute left-[16%] right-[16%] top-4 hidden h-2 w-[68%] sm:block"
              viewBox="0 0 100 8"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="verify-layer-track" x1="0" x2="1">
                  <stop stopColor="#2563EB" />
                  <stop offset="1" stopColor="#22D3EE" />
                </linearGradient>
              </defs>
              <path d="M0 4H100" stroke="var(--border)" strokeWidth="2" />
              <path
                d="M0 4H100"
                pathLength="100"
                stroke="url(#verify-layer-track)"
                strokeWidth="3"
                strokeDasharray="100"
                strokeDashoffset={100 - layerProgress}
                className="transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none"
              />
            </svg>
            {layerTrack.map((layer) => (
              <button
                key={layer.key}
                type="button"
                aria-pressed={activeLayer === layer.key}
                disabled={
                  !skillsLoaded || isAnalyzing || isSaving || focusLocked || attemptTerminated
                }
                onClick={() => activateLayer(layer.key)}
                className={`relative z-10 cursor-pointer rounded-2xl border bg-card/90 p-3 text-left transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60 ${
                  layer.active
                    ? "border-cyan-400/70 bg-cyan-500/10 ring-1 ring-cyan-400/25"
                    : "border-border/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
                    {layer.label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
                      layer.passed
                        ? "bg-success/15 text-success"
                        : layer.active
                          ? "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {layer.passed ? (
                      "Passed"
                    ) : layer.active ? (
                      "Active"
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        Start layer <ArrowRight className="h-3 w-3" />
                      </span>
                    )}
                  </span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{layer.description}</p>
              </button>
            ))}
          </div>
        </section>

        <section
          aria-label="Verification progress"
          className="glass-card rounded-3xl border p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Current step
            </p>
            <p className="text-sm font-medium tabular-nums">
              Step {Math.min(step + 1, STEPS.length)} of {STEPS.length}
            </p>
          </div>
          <div aria-hidden="true" className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-[width] duration-500"
              style={{
                width: `${(Math.min(step, STEPS.length - 1) / (STEPS.length - 1)) * 100}%`,
              }}
            />
          </div>
          <div className="mt-3">
            <ol className="flex flex-wrap gap-2">
              {STEPS.map((label, i) => {
                const canNavigateBack =
                  !isAnalyzing &&
                  !isSaving &&
                  !focusLocked &&
                  !attemptTerminated &&
                  i < step &&
                  (i !== 3 || analysis !== null);
                const targetStep = i === 3 && analysis ? 4 : i;
                return (
                  <li key={label}>
                    <button
                      type="button"
                      disabled={!canNavigateBack}
                      aria-current={i === step ? "step" : undefined}
                      onClick={() => canNavigateBack && setStep(targetStep)}
                      className={
                        i === step
                          ? "inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-primary px-3.5 font-mono text-xs font-semibold text-primary-foreground shadow-sm"
                          : i < step
                            ? "inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-success/15 px-3.5 font-mono text-xs font-medium text-success disabled:cursor-default"
                            : "inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-muted px-3.5 font-mono text-xs font-medium text-muted-foreground"
                      }
                      aria-label={`Step ${i + 1}: ${label}`}
                    >
                      {String(i + 1).padStart(2, "0")} {STEP_MICRO_LABELS[i]}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {error && step !== 0 && step !== 2 && (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        <div className="glass-card rounded-3xl border p-5 sm:p-6">
          {step === 0 && (
            <div className="space-y-3">
              <h2 className="font-display text-xl font-bold">Which skill are you proving?</h2>
              {!skillsLoaded && (
                <p className="text-sm text-muted-foreground">Loading your skills…</p>
              )}
              {skills.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSkillId(s.id);
                    setSkillNameOverride("");
                    setActiveLayer("layer1_artifact");
                    setStep(1);
                  }}
                  className="glass-panel flex w-full flex-wrap items-center gap-2 rounded-2xl border border-border/60 px-4 py-3 text-left hover:border-primary/40"
                >
                  <span className="font-medium">{s.name}</span>
                  <SkillStatusBadge state={skillState(s)} />
                  <span className="ml-auto text-xs text-muted-foreground">
                    0 project(s) on file
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}

          {step === 1 && (
            <div id="layer1-practical" className="scroll-mt-24 space-y-3">
              {refreshMode ? (
                <div className="glass-card space-y-3 rounded-2xl border p-5">
                  <span className="glass-pill inline-flex rounded-full px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">
                    3-Question Refresh
                  </span>
                  <h2 className="font-display text-xl font-bold">Refresh {skill?.name}</h2>
                  <p className="text-sm text-muted-foreground">
                    Pass three focused, timed questions to renew this skill&apos;s verification
                    date. Fullscreen and focus protections still apply.
                  </p>
                  <Button type="button" className="rounded-full" onClick={startQuickRefresh}>
                    Start 3-question refresh <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <h2 className="font-display text-xl font-bold">
                    How do you want to prove {skill?.name}?
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Start with a practical artifact or skip it and verify through the timed skill
                    check and applied scenario.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {ARTIFACT_CHOICES.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={() => chooseArtifact(choice.id)}
                        className="glass-panel flex min-h-24 items-start gap-3 rounded-2xl border border-border/60 p-4 text-left transition-colors hover:border-primary/50 hover:bg-primary/5"
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                          <choice.icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{choice.label}</span>
                          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                            {choice.description}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-2">
                    <span className="h-px flex-1 bg-border" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Other documented submissions
                    </span>
                    <span className="h-px flex-1 bg-border" />
                  </div>
                  {SOURCES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSource(s.id);
                        setSelectedArtifact(null);
                        setActiveLayer("layer1_artifact");
                        setArtifactSkipped(false);
                        setUrl("");
                        setNotes("");
                        setInstructorName("");
                        setInstructorEmail("");
                        setError(null);
                        setAnalysis(null);
                        setRecord(null);
                        setAssessmentResult(null);
                        setScenarioResult(null);
                        setScenarioBaseResult(null);
                        setScenarioFollowUpPrompt("");
                        setScenarioInitialResponse("");
                        setScenarioFollowUpResponse("");
                        setAssessmentStarted(false);
                        setActiveQuestionIndex(0);
                        setQuestionSecondsRemaining(QUESTION_DURATION_SECONDS);
                        setResponseTimes([]);
                        setAssessmentAnswers({});
                        setScenarioResponse("");
                        setLiveCodingCode("");
                        setLiveCodingStarted(false);
                        setLiveCodingSeconds(LIVE_CODING_DURATION_SECONDS);
                        setLiveCodingChecks([]);
                        setLiveCodingResult(null);
                        setLiveCodingPasteWarning(false);
                        setOralDefenseResponses(["", "", ""]);
                        setOralQuestionIndex(0);
                        setOralSecondsRemaining(ORAL_RESPONSE_SECONDS);
                        setOralDefenseStarted(false);
                        setOralDefenseComplete(false);
                        setOralDefenseResult(null);
                        setOralPasteWarning(false);
                        setFullscreenGate(null);
                        resetIntegritySession();
                        setStep(2);
                        if (s.id === "live-coding") {
                          startLiveCodingAttempt(
                            createLiveCodingChallenge(skill?.name ?? "Python").starterCode,
                          );
                        }
                        if (s.id === "oral-walkthrough") {
                          setOralDefenseStarted(true);
                        }
                      }}
                      className="glass-panel flex w-full items-center gap-3 rounded-2xl border border-border/60 px-4 py-3 text-left hover:border-primary/40"
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
                        <s.icon className="h-4 w-4" />
                      </span>
                      <span>
                        <span className="block font-medium">{s.label}</span>
                        <span className="block text-xs text-muted-foreground">{s.desc}</span>
                      </span>
                      <ArrowRight className="ml-auto h-4 w-4 text-muted-foreground" />
                    </button>
                  ))}
                </>
              )}
            </div>
          )}

          {step === 2 && source === "live-coding" && (
            <div className="relative space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                    In-platform live-coding check · {liveCodingChallenge.language}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold">
                    Solve the edge-case challenge
                  </h2>
                </div>
                {liveCodingStarted && (
                  <span className="editorial-pill font-mono text-sm font-bold tabular-nums">
                    <Clock3 className="mr-1.5 h-3.5 w-3.5" />
                    {formatCountdown(liveCodingSeconds)}
                  </span>
                )}
                {renderFullscreenControl()}
              </div>
              {renderFullscreenGate("live-coding", () =>
                startLiveCodingAttempt(liveCodingChallenge.starterCode),
              )}
              {(liveCodingStarted || liveCodingResult || attemptTerminated) && (
                <>
                  {integrityWarning && (
                    <p
                      role="status"
                      className={`rounded-xl border px-3 py-2 text-sm ${
                        integrityFlagged
                          ? "border-destructive/30 bg-destructive/10 text-destructive"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:text-amber-100"
                      }`}
                    >
                      {integrityFlagged
                        ? `${tabSwitchCount} focus losses recorded; this session is flagged.`
                        : tabSwitchCount === 1
                          ? "Final warning: one more focus loss will terminate this attempt."
                          : "Focus left the assessment tab — stay on this window to keep full integrity credit."}
                    </p>
                  )}
                  <div className="select-none rounded-2xl border border-border/60 bg-muted/40 p-4">
                    <p className="text-sm leading-6">{liveCodingChallenge.prompt}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Edge cases: surrounding whitespace, empty labels, non-string values, and input
                      order.
                    </p>
                  </div>
                  <label htmlFor="live-coding-editor" className="block text-sm font-medium">
                    Your {liveCodingChallenge.language} solution
                  </label>
                  <Textarea
                    id="live-coding-editor"
                    className="min-h-64 font-mono text-xs leading-5"
                    spellCheck={false}
                    maxLength={4000}
                    rows={14}
                    value={liveCodingCode}
                    disabled={!liveCodingStarted || focusLocked || attemptTerminated}
                    onChange={(event) => {
                      const nextCode = event.currentTarget.value;
                      trackSubmissionEdit(liveCodingTelemetryRef.current, liveCodingCode, nextCode);
                      setLiveCodingCode(nextCode);
                      setLiveCodingResult(null);
                      setLiveCodingChecks([]);
                      setLiveCodingOriginality(null);
                      setLiveCodingFollowUpOriginality(null);
                      setLiveCodingProbeRequired(false);
                      setLiveCodingProbeCompleted(false);
                      setLiveCodingProbePassed(null);
                      setLiveCodingPasteWarning(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Backspace" || event.key === "Delete") {
                        liveCodingTelemetryRef.current.backspaceCount += 1;
                      }
                    }}
                    onPaste={(event) => {
                      liveCodingTelemetryRef.current.pasteAttempts += 1;
                      if (event.clipboardData.getData("text").length > 40) {
                        event.preventDefault();
                        setLiveCodingPasteWarning(true);
                      }
                    }}
                  />
                  {liveCodingPasteWarning && (
                    <p
                      role="status"
                      className="text-sm font-medium text-amber-900 dark:text-amber-200"
                    >
                      External pasting is disabled during live-coding checks.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    The in-app checker reviews required implementation patterns and edge-case
                    handling. It does not execute arbitrary code.
                  </p>
                  {liveCodingResult && (
                    <div className="space-y-3">
                      <div
                        className={`rounded-xl border p-3 text-sm ${
                          liveCodingResult.passed
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-warning/30 bg-warning/10 text-warning-foreground"
                        }`}
                      >
                        <span className="font-semibold tabular-nums">
                          {liveCodingResult.score}%
                        </span>
                        {" · "}
                        {liveCodingResult.summary}
                      </div>
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {liveCodingChecks.map((check) => (
                          <li
                            key={check.label}
                            className={`rounded-xl border px-3 py-2 text-xs ${
                              check.passed
                                ? "border-success/30 bg-success/10 text-success"
                                : "border-border/60 bg-muted/40 text-muted-foreground"
                            }`}
                          >
                            {check.passed ? "Passed" : "Needs work"} · {check.label}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {liveCodingProbeRequired && liveCodingResult && (
                    <div className="glass-panel space-y-3 rounded-2xl border border-primary/20 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">45-second Live Follow-Up Probe</p>
                        {!liveCodingProbeCompleted && (
                          <span
                            role="timer"
                            aria-label={`${liveCodingProbeSecondsRemaining} seconds remaining`}
                            className="editorial-pill font-mono text-sm font-bold tabular-nums"
                          >
                            {formatCountdown(liveCodingProbeSecondsRemaining)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-6">
                        In your own words, clarify one concrete trade-off in your solution. Name the
                        alternative you considered, the constraint behind your choice, and one test
                        that could show it was the wrong choice.
                      </p>
                      <label htmlFor="live-coding-follow-up" className="block text-sm font-medium">
                        Your live follow-up
                      </label>
                      <Textarea
                        id="live-coding-follow-up"
                        rows={3}
                        maxLength={1000}
                        value={liveCodingProbeResponse}
                        disabled={
                          liveCodingProbeCompleted ||
                          liveCodingProbeSecondsRemaining <= 0 ||
                          focusLocked ||
                          attemptTerminated
                        }
                        onChange={(event) => {
                          const nextResponse = event.currentTarget.value;
                          trackSubmissionEdit(
                            liveCodingFollowUpTelemetryRef.current,
                            liveCodingProbeResponse,
                            nextResponse,
                          );
                          setLiveCodingProbeResponse(nextResponse);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Backspace" || event.key === "Delete") {
                            liveCodingFollowUpTelemetryRef.current.backspaceCount += 1;
                          }
                        }}
                        onPaste={(event) => {
                          liveCodingFollowUpTelemetryRef.current.pasteAttempts += 1;
                          event.preventDefault();
                          setLiveCodingPasteWarning(true);
                        }}
                        placeholder="Explain the trade-off and a concrete validation step."
                      />
                      {!liveCodingProbeCompleted && (
                        <Button
                          type="button"
                          variant="outline"
                          className="rounded-full"
                          disabled={
                            !liveCodingProbeResponse.trim() ||
                            liveCodingProbeSecondsRemaining <= 0 ||
                            focusLocked ||
                            attemptTerminated
                          }
                          onClick={evaluateLiveCodingProbe}
                        >
                          Evaluate live follow-up <Sparkles className="ml-1 h-4 w-4" />
                        </Button>
                      )}
                      {liveCodingProbeCompleted && liveCodingProbePassed !== null && (
                        <p
                          role="status"
                          className={`text-sm ${liveCodingProbePassed ? "text-success" : "text-destructive"}`}
                        >
                          {liveCodingProbePassed
                            ? "Live follow-up passed the originality and focus checks."
                            : "Live follow-up failed originality or focus checks; this record is flagged."}
                        </p>
                      )}
                    </div>
                  )}
                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      className="rounded-full"
                      onClick={() => {
                        setLiveCodingStarted(false);
                        setFullscreenGate(null);
                        setStep(1);
                      }}
                    >
                      <ArrowLeft className="mr-1 h-4 w-4" /> Back
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      disabled={!liveCodingStarted || focusLocked || attemptTerminated}
                      onClick={runLiveCodingTests}
                    >
                      Run Test Cases
                    </Button>
                    <Button
                      type="button"
                      className="rounded-full"
                      disabled={
                        !liveCodingResult || isAnalyzing || focusLocked || attemptTerminated
                      }
                      onClick={startAnalysis}
                    >
                      Continue to review <ArrowRight className="ml-1 h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}
              {renderFocusLockOverlay(
                true,
                () => {
                  resetIntegritySession();
                  setLiveCodingCode(liveCodingChallenge.starterCode);
                  setLiveCodingSeconds(LIVE_CODING_DURATION_SECONDS);
                  setLiveCodingChecks([]);
                  setLiveCodingResult(null);
                  setLiveCodingPasteWarning(false);
                  startLiveCodingAttempt(liveCodingChallenge.starterCode);
                },
                "Restart live-coding check",
              )}
            </div>
          )}

          {step === 2 && source === "oral-walkthrough" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                    Timed oral defense · {skill?.name}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold">
                    Three-question walkthrough
                  </h2>
                </div>
                {oralDefenseStarted && (
                  <span className="editorial-pill font-mono text-sm font-bold tabular-nums">
                    <Clock3 className="mr-1.5 h-3.5 w-3.5" />
                    {formatCountdown(oralSecondsRemaining)}
                  </span>
                )}
              </div>
              {integrityWarning && (
                <p
                  role="status"
                  className={`rounded-xl border px-3 py-2 text-sm ${
                    integrityFlagged
                      ? "border-destructive/30 bg-destructive/10 text-destructive"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:text-amber-100"
                  }`}
                >
                  {integrityFlagged
                    ? `${tabSwitchCount} focus losses recorded; this session is flagged.`
                    : "Focus left the assessment tab — stay on this window to keep full integrity credit."}
                </p>
              )}
              {oralDefenseStarted && (
                <div className="space-y-3">
                  <p className="select-none rounded-2xl border border-border/60 bg-muted/40 p-4 text-sm leading-6">
                    Question {oralQuestionIndex + 1} of {ORAL_DEFENSE_QUESTIONS.length}:{" "}
                    {ORAL_DEFENSE_QUESTIONS[oralQuestionIndex]}
                  </p>
                  <label htmlFor="oral-defense-response" className="block text-sm font-medium">
                    Your response
                  </label>
                  <Textarea
                    id="oral-defense-response"
                    maxLength={1200}
                    rows={5}
                    value={oralDefenseResponses[oralQuestionIndex] ?? ""}
                    onChange={(event) => {
                      setOralDefenseResponses((current) =>
                        current.map((response, index) =>
                          index === oralQuestionIndex ? event.target.value : response,
                        ),
                      );
                      setOralDefenseResult(null);
                      setOralPasteWarning(false);
                    }}
                    onPaste={(event) => {
                      if (event.clipboardData.getData("text").length > 40) {
                        event.preventDefault();
                        setOralPasteWarning(true);
                      }
                    }}
                    placeholder="Explain your reasoning in your own words."
                  />
                  {oralPasteWarning && (
                    <p
                      role="status"
                      className="text-sm font-medium text-amber-900 dark:text-amber-200"
                    >
                      External pasting is disabled during the oral defense.
                    </p>
                  )}
                  <Button type="button" className="rounded-full" onClick={advanceOralDefense}>
                    {oralQuestionIndex + 1 === ORAL_DEFENSE_QUESTIONS.length
                      ? "Finish oral defense"
                      : "Next oral question"}{" "}
                    <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              )}
              {oralDefenseComplete && (
                <div className="space-y-3">
                  <p className="text-sm font-medium">All timed prompts are complete.</p>
                  <label htmlFor="oral-recording-link" className="block text-sm font-medium">
                    Optional recording URL
                  </label>
                  <Input
                    id="oral-recording-link"
                    type="url"
                    maxLength={400}
                    placeholder="https://loom.com/share/..."
                    value={url}
                    onChange={(event) => {
                      setUrl(event.target.value);
                      setError(null);
                    }}
                  />
                  <label htmlFor="oral-extra-notes" className="block text-sm font-medium">
                    Additional walkthrough notes (optional)
                  </label>
                  <Textarea
                    id="oral-extra-notes"
                    rows={3}
                    maxLength={2000}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setOralDefenseResult(evaluateOralDefense(oralDefenseResponses))}
                  >
                    Review defense responses
                  </Button>
                </div>
              )}
              {oralDefenseResult && (
                <p
                  role="status"
                  className={`rounded-xl border px-3 py-2 text-sm ${
                    oralDefenseResult.passed
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-warning/30 bg-warning/10 text-warning-foreground"
                  }`}
                >
                  {oralDefenseResult.score}% · {oralDefenseResult.summary}
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="rounded-full"
                  onClick={() => {
                    setOralDefenseStarted(false);
                    setStep(1);
                  }}
                >
                  <ArrowLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                {oralDefenseResult && (
                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={isAnalyzing}
                    onClick={startAnalysis}
                  >
                    Continue to review <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          )}

          {step === 2 && source !== "live-coding" && source !== "oral-walkthrough" && (
            <div className="space-y-4">
              <h2 className="font-display text-xl font-bold">Attach your evidence</h2>
              {attachment && (
                <>
                  {attachmentLinkLabel && (
                    <>
                      <label htmlFor="evidence-link" className="block text-sm font-medium">
                        {attachmentLinkLabel}
                      </label>
                      <Input
                        id="evidence-link"
                        type="url"
                        maxLength={400}
                        placeholder={attachmentLinkPlaceholder}
                        value={url}
                        onChange={(e) => {
                          setUrl(e.target.value);
                          setError(null);
                        }}
                      />
                    </>
                  )}
                  {source === "in-platform-project" && (
                    <div className="space-y-2">
                      <label htmlFor="project-file" className="block text-sm font-medium">
                        Local project file (optional)
                      </label>
                      <Input
                        id="project-file"
                        type="file"
                        accept={PROJECT_FILE_EXTENSIONS.join(",")}
                        onChange={(event) =>
                          void handleProjectFileSelection(event.currentTarget.files?.[0])
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Supports {PROJECT_FILE_EXTENSIONS.join(", ")}. Text files include up to{" "}
                        {PROJECT_TEXT_EXCERPT_LENGTH.toLocaleString()} readable characters in the
                        record; PDF and ZIP files save file metadata only.
                      </p>
                      {projectFile && (
                        <p role="status" className="text-xs text-muted-foreground">
                          {isReadingProjectFile
                            ? `Reading ${projectFile.name}…`
                            : `${projectFile.name} attached · ${projectFile.size.toLocaleString()} bytes`}
                        </p>
                      )}
                    </div>
                  )}
                  {source === "instructor-signoff" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <label htmlFor="instructor-name" className="block text-sm font-medium">
                          Instructor name
                        </label>
                        <Input
                          id="instructor-name"
                          value={instructorName}
                          onChange={(e) => {
                            setInstructorName(e.target.value);
                            setError(null);
                          }}
                          placeholder="Dr. Alex Example"
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <label htmlFor="instructor-email" className="block text-sm font-medium">
                          Instructor institutional email
                        </label>
                        <Input
                          id="instructor-email"
                          type="email"
                          value={instructorEmail}
                          onChange={(e) => {
                            setInstructorEmail(e.target.value);
                            setError(null);
                          }}
                          placeholder="instructor@school.example.edu"
                          required
                        />
                      </div>
                    </div>
                  )}
                  <label htmlFor="evidence-notes" className="block text-sm font-medium">
                    {attachmentNotesLabel}
                  </label>
                  <Textarea
                    id="evidence-notes"
                    placeholder={attachmentNotesPlaceholder}
                    value={notes}
                    maxLength={source === "instructor-signoff" ? 3800 : 4000}
                    rows={5}
                    required={attachment.notesRequired}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setError(null);
                    }}
                  />
                </>
              )}
              {source === "in-platform-project" && (
                <p className="text-sm text-muted-foreground">
                  A local file or optional demo/notebook URL is supported. Project contents are
                  reviewed as evidence and are not executed.
                </p>
              )}
              {source && source !== "github-repo" && source !== "in-platform-project" && (
                <p className="text-sm text-muted-foreground">
                  These submissions are recorded and assessed as supporting details; they are not
                  independently executed or confirmed.
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="ghost" className="rounded-full" onClick={() => setStep(1)}>
                  <ArrowLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                <Button
                  className="rounded-full"
                  onClick={startAnalysis}
                  disabled={isAnalyzing || isReadingProjectFile}
                >
                  {isAnalyzing ? "Analysing..." : "Run the assessment"}{" "}
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <ScanSearch className="h-5 w-5 text-primary" /> Analysing your evidence
              </h2>
              <ul className="space-y-2">
                {RUNNING_STEPS.map((label, i) => (
                  <li
                    key={label}
                    className="glass-panel flex items-start gap-3 rounded-2xl border border-border/60 px-4 py-3"
                  >
                    {i < tick ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" />
                    ) : (
                      <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                    <span className="text-sm font-medium">{label}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                We are reviewing the selected evidence source and preparing its assessment.
              </p>
            </div>
          )}

          {step === 4 && analysis && (
            <div className="space-y-5">
              {integrityWarning && (
                <div
                  role="status"
                  className={`rounded-2xl border px-4 py-3 text-sm ${
                    integrityFlagged
                      ? "border-destructive/30 bg-destructive/10 text-destructive"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:text-amber-100"
                  }`}
                >
                  {integrityFlagged
                    ? `${tabSwitchCount} focus losses recorded. Retry the layer in a fresh session to earn Mastery verification.`
                    : tabSwitchCount === 1
                      ? "Final warning: one more focus loss will terminate this attempt."
                      : "Focus left the assessment tab — stay on this window to keep full integrity credit."}
                </div>
              )}
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <FlaskConical className="h-5 w-5 text-primary" />
                {artifactSkipped ? "Continue with multi-layer verification" : "What we found"}
              </h2>
              {artifactSkipped && (
                <p className="text-sm text-muted-foreground">
                  Layer 1 was skipped. Pass both the timed skill check and scenario defense to
                  verify this skill without an attached artifact.
                </p>
              )}

              {!artifactSkipped && analysis.repo && (
                <div className="glass-panel rounded-2xl border border-border/60 px-4 py-3 text-sm">
                  <a
                    href={analysis.repo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary"
                  >
                    {analysis.repo.fullName}
                  </a>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {analysis.repo.commits} commits · {analysis.repo.files} files ·{" "}
                    {analysis.repo.testFiles.length} test files · CI{" "}
                    {analysis.repo.latestCiConclusion ?? "not run"} ·{" "}
                    {analysis.repo.language ?? "mixed"}
                  </div>
                </div>
              )}

              {!artifactSkipped && (
                <ul className="space-y-2">
                  {analysis.checks.map((c) => (
                    <li
                      key={c.id}
                      className="glass-panel rounded-2xl border border-border/60 px-4 py-3"
                    >
                      <div className="flex items-start gap-3">
                        {CHECK_ICON[c.outcome]}
                        <div className="flex-1">
                          <div className="flex items-center justify-between text-sm font-medium">
                            <span>{c.label}</span>
                            <span className="tabular-nums text-xs text-muted-foreground">
                              {Math.round(c.strength * 100)}%
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">{c.detail}</p>
                          <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                            {c.facts.map((f) => (
                              <li key={f}>· {f}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {!artifactSkipped && analysis.dimensions.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {analysis.dimensions.map((x) => (
                    <div
                      key={x.dimension}
                      className="glass-panel rounded-2xl border border-border/60 p-4"
                    >
                      <div className="flex items-center justify-between text-sm font-medium">
                        <span>{x.dimension}</span>
                        <span className="tabular-nums">{x.score}%</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full gradient-brand"
                          style={{ width: `${x.score}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">{x.note}</p>
                    </div>
                  ))}
                </div>
              )}

              {!artifactSkipped && analysis.warnings.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {analysis.warnings.map((w) => (
                    <li key={w} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 text-warning" /> {w}
                    </li>
                  ))}
                </ul>
              )}

              <section
                id="layer2-assessment"
                aria-label="Timed skill check workspace"
                className={`glass-card relative scroll-mt-24 space-y-4 rounded-2xl border p-4 transition-colors sm:p-5 ${
                  activeLayer === "layer2_assessment"
                    ? "border-cyan-400/70 ring-1 ring-cyan-400/20"
                    : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                      Layer 02 • Timed skill check
                    </p>
                    <h3 className="mt-1 font-display text-lg font-bold">
                      Five conceptual and debugging questions
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Pass at 70% or higher. Each submitted answer includes an explanation.
                    </p>
                    {skillSwitcher("Layer 2")}
                  </div>
                  {assessmentStarted && (
                    <span
                      className={`editorial-pill font-mono text-sm font-bold tabular-nums ${questionSecondsRemaining <= 10 ? "border-destructive/50 text-destructive" : ""}`}
                      aria-live="polite"
                    >
                      <Clock3 className="mr-1.5 h-3.5 w-3.5" />
                      Question {activeQuestionIndex + 1} of {assessmentQuestions.length} ·{" "}
                      {formatCountdown(questionSecondsRemaining)}
                    </span>
                  )}
                  {renderFullscreenControl()}
                </div>
                {renderFullscreenGate("layer2", startTimedAssessment)}
                {!assessmentStarted && !assessmentResult && fullscreenGate !== "layer2" && (
                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={focusLocked || attemptTerminated}
                    onClick={startTimedAssessment}
                  >
                    Start timed skill check <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                )}
                {assessmentStarted && (
                  <div className="space-y-4">
                    {assessmentQuestions[activeQuestionIndex] && (
                      <fieldset
                        key={`${assessmentQuestions[activeQuestionIndex].prompt}-${activeQuestionIndex}`}
                        data-question-id={assessmentQuestions[activeQuestionIndex].id}
                        className="glass-panel space-y-3 rounded-2xl border border-border/60 p-4"
                      >
                        <legend className="select-none px-1 text-sm font-semibold">
                          <span className="editorial-pill mb-2 block w-fit text-[9px]">
                            {assessmentQuestions[activeQuestionIndex].domain.toUpperCase()} •{" "}
                            {ASSESSMENT_TYPE_LABELS[assessmentQuestions[activeQuestionIndex].type]}
                          </span>
                          <span className="block">
                            {String(activeQuestionIndex + 1).padStart(2, "0")} ·{" "}
                            {assessmentQuestions[activeQuestionIndex].artifactGrounded && (
                              <span className="mr-1 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-cyan-800 dark:text-cyan-200">
                                Repo-grounded
                              </span>
                            )}
                            {assessmentQuestions[activeQuestionIndex].prompt}
                          </span>
                        </legend>
                        {(assessmentQuestions[activeQuestionIndex].codeSnippet ??
                          assessmentQuestions[activeQuestionIndex].code) && (
                          <pre className="select-none overflow-x-auto rounded-xl bg-slate-950 px-4 py-3 text-xs leading-5 text-slate-100">
                            <code>
                              {assessmentQuestions[activeQuestionIndex].codeSnippet ??
                                assessmentQuestions[activeQuestionIndex].code}
                            </code>
                          </pre>
                        )}
                        <div className="grid gap-2">
                          {assessmentQuestions[activeQuestionIndex].options.map(
                            (option, optionIndex) => (
                              <label
                                key={option}
                                className="flex cursor-pointer items-start gap-2 rounded-xl border border-border/60 p-3 text-sm hover:border-primary/40"
                              >
                                <input
                                  type="radio"
                                  name={`assessment-question-${activeQuestionIndex}`}
                                  checked={assessmentAnswers[activeQuestionIndex] === optionIndex}
                                  disabled={focusLocked || attemptTerminated}
                                  onChange={() =>
                                    setAssessmentAnswers((current) => ({
                                      ...current,
                                      [activeQuestionIndex]: optionIndex,
                                    }))
                                  }
                                  className="mt-1 accent-primary"
                                />
                                <span>{option}</span>
                              </label>
                            ),
                          )}
                        </div>
                      </fieldset>
                    )}
                    <Button
                      type="button"
                      className="rounded-full"
                      disabled={
                        assessmentAnswers[activeQuestionIndex] === undefined ||
                        focusLocked ||
                        attemptTerminated
                      }
                      onClick={advanceAssessmentQuestion}
                    >
                      {activeQuestionIndex + 1 < assessmentQuestions.length
                        ? "Next question"
                        : "Submit answers"}{" "}
                      <ArrowRight className="ml-1 h-4 w-4" />
                    </Button>
                  </div>
                )}
                {assessmentResult && (
                  <div className="space-y-3">
                    <div
                      className={`rounded-xl border p-3 text-sm ${assessmentResult.passed ? "border-success/30 bg-success/10 text-success" : "border-warning/30 bg-warning/10 text-warning-foreground"}`}
                    >
                      <span className="font-semibold tabular-nums">{assessmentResult.score}%</span>
                      {" · "}
                      {assessmentResult.passed
                        ? "Timed check passed"
                        : "Timed check needs another attempt"}
                      <span className="block text-xs">
                        {assessmentResult.summary} Average response:{" "}
                        {assessmentResult.avgSecondsPerQuestion ?? 0}s per question.
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {assessmentQuestions.map((question, index) => {
                        const correct = assessmentAnswers[index] === question.answerIndex;
                        return (
                          <li
                            key={`${question.prompt}-feedback`}
                            className="glass-panel rounded-xl border border-border/60 p-3 text-sm"
                          >
                            <p className="font-medium">
                              {correct ? "Correct" : "Review"} · {question.prompt}
                            </p>
                            <span className="editorial-pill mt-2 text-[9px]">
                              {question.domain.toUpperCase()} •{" "}
                              {ASSESSMENT_TYPE_LABELS[question.type]} · {question.difficulty}
                            </span>
                            <p className="mt-2 text-xs font-medium">
                              Correct answer: {question.options[question.answerIndex]}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {question.explanation}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      disabled={focusLocked || attemptTerminated}
                      onClick={startTimedAssessment}
                    >
                      Retake skill check
                    </Button>
                  </div>
                )}
                {renderFocusLockOverlay(
                  activeLayer === "layer2_assessment",
                  () => {
                    setAssessmentQuestions([]);
                    setAssessmentAnswers({});
                    setAssessmentResult(null);
                    startTimedAssessment();
                  },
                  "Restart with fresh questions",
                )}
              </section>

              <section
                id="layer3-scenario"
                aria-label="Scenario defense workspace"
                className={`glass-card relative scroll-mt-24 space-y-4 rounded-2xl border p-4 transition-colors sm:p-5 ${
                  activeLayer === "layer3_scenario"
                    ? "border-cyan-400/70 ring-1 ring-cyan-400/20"
                    : ""
                }`}
              >
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                    Layer 03 • Scenario defense
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold">
                    Explain your applied approach
                  </h3>
                  {skillSwitcher("Layer 3")}
                </div>
                {!scenarioStarted ? (
                  renderFullscreenGate("layer3", startScenarioAttempt)
                ) : (
                  <>
                    {renderFullscreenControl()}
                    <div className="glass-panel rounded-2xl border border-border/60 p-4">
                      <p className="text-sm leading-6">{scenario}</p>
                    </div>
                    <label htmlFor="scenario-response" className="block text-sm font-medium">
                      Your structured response
                    </label>
                    <Textarea
                      id="scenario-response"
                      rows={6}
                      maxLength={2000}
                      value={scenarioResponse}
                      disabled={
                        focusLocked ||
                        attemptTerminated ||
                        scenarioResult?.followUpSummary !== undefined
                      }
                      onChange={(event) => {
                        const nextResponse = event.currentTarget.value;
                        trackSubmissionEdit(
                          scenarioTelemetryRef.current,
                          scenarioResponse,
                          nextResponse,
                        );
                        setScenarioResponse(nextResponse);
                        setScenarioBaseResult(null);
                        setScenarioResult(null);
                        setScenarioFollowUpPrompt("");
                        setScenarioFollowUpResponse("");
                        setScenarioOriginality(null);
                        setScenarioFollowUpOriginality(null);
                        setScenarioProbeExpired(false);
                        setScenarioProbeSecondsRemaining(ORIGINALITY_PROBE_SECONDS);
                        setPasteWarning(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Backspace" || event.key === "Delete") {
                          scenarioTelemetryRef.current.backspaceCount += 1;
                        }
                      }}
                      onPaste={(event) => {
                        scenarioTelemetryRef.current.pasteAttempts += 1;
                        if (event.clipboardData.getData("text").length > 60) {
                          event.preventDefault();
                          setPasteWarning(true);
                        }
                      }}
                      placeholder="Outline your solution, explain a trade-off, and describe an edge case plus how you would test it."
                    />
                    {pasteWarning && (
                      <p
                        role="status"
                        className="text-sm font-medium text-amber-900 dark:text-amber-200"
                      >
                        Write your defense in your own words — external pasting is disabled.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        {scenarioResponse.length}/2000 characters · completeness, trade-offs, edge
                        cases
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-full"
                        disabled={
                          !scenarioResponse.trim() ||
                          focusLocked ||
                          attemptTerminated ||
                          scenarioResult?.followUpSummary !== undefined
                        }
                        onClick={evaluateScenario}
                      >
                        Evaluate scenario <Sparkles className="ml-1 h-4 w-4" />
                      </Button>
                    </div>
                    {scenarioResult && (
                      <div className="space-y-3">
                        <div
                          className={`rounded-xl border p-3 text-sm ${scenarioResult.passed ? "border-success/30 bg-success/10 text-success" : "border-warning/30 bg-warning/10 text-warning-foreground"}`}
                        >
                          <span className="font-semibold tabular-nums">
                            {scenarioResult.score}%
                          </span>
                          {" · "}
                          {scenarioResult.passed
                            ? "Scenario rubric passed"
                            : "Strengthen the response"}
                          <span className="block text-xs">{scenarioResult.summary}</span>
                        </div>
                        <ul className="grid gap-2 sm:grid-cols-3">
                          {(scenarioBaseResult?.rubric ?? scenarioResult.rubric)?.map(
                            (criterion) => (
                              <li
                                key={criterion.criterion}
                                className="rounded-xl border border-border/60 p-3 text-xs"
                              >
                                <span className="font-semibold">
                                  {criterion.passed ? "✓ " : "• "}
                                  {criterion.criterion.replaceAll("_", " ")}
                                </span>
                                <p className="mt-1 text-muted-foreground">{criterion.detail}</p>
                              </li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                    {scenarioBaseResult?.passed && scenarioFollowUpPrompt && (
                      <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold">
                            {scenarioRequiresProbe
                              ? "45-second Live Follow-Up Probe"
                              : "Artifact-grounded follow-up"}
                          </p>
                          {scenarioRequiresProbe &&
                            scenarioResult?.followUpSummary === undefined && (
                              <span
                                role="timer"
                                aria-label={`${scenarioProbeSecondsRemaining} seconds remaining`}
                                className="editorial-pill font-mono text-sm font-bold tabular-nums"
                              >
                                {formatCountdown(scenarioProbeSecondsRemaining)}
                              </span>
                            )}
                        </div>
                        <p className="text-sm leading-6">{scenarioFollowUpPrompt}</p>
                        <label htmlFor="scenario-follow-up" className="block text-sm font-medium">
                          Your follow-up
                        </label>
                        <Textarea
                          id="scenario-follow-up"
                          rows={3}
                          maxLength={1000}
                          value={scenarioFollowUpResponse}
                          disabled={
                            focusLocked ||
                            attemptTerminated ||
                            scenarioResult?.followUpSummary !== undefined
                          }
                          onChange={(event) => {
                            const nextResponse = event.currentTarget.value;
                            trackSubmissionEdit(
                              scenarioFollowUpTelemetryRef.current,
                              scenarioFollowUpResponse,
                              nextResponse,
                            );
                            setScenarioFollowUpResponse(nextResponse);
                            setScenarioResult((current) =>
                              current
                                ? {
                                    ...current,
                                    passed: false,
                                    followUpPassed: false,
                                    summary:
                                      "Follow-up changed; evaluate it again to complete this layer.",
                                  }
                                : current,
                            );
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Backspace" || event.key === "Delete") {
                              scenarioFollowUpTelemetryRef.current.backspaceCount += 1;
                            }
                          }}
                          onPaste={(event) => {
                            scenarioFollowUpTelemetryRef.current.pasteAttempts += 1;
                            if (event.clipboardData.getData("text").length > 60) {
                              event.preventDefault();
                              setPasteWarning(true);
                            }
                          }}
                          placeholder="Name a concrete detail from your artifact or approach, explain a trade-off, and say how you would test it."
                        />
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs text-muted-foreground">
                            {scenarioFollowUpResponse.length}/1000 characters · specific detail,
                            reasoning, validation
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            className="rounded-full"
                            disabled={
                              !scenarioFollowUpResponse.trim() ||
                              focusLocked ||
                              attemptTerminated ||
                              scenarioResult?.followUpSummary !== undefined
                            }
                            onClick={evaluateScenarioFollowUpResponse}
                          >
                            Evaluate follow-up <Sparkles className="ml-1 h-4 w-4" />
                          </Button>
                        </div>
                        {scenarioResult && scenarioResult.followUpPassed !== undefined && (
                          <p
                            role="status"
                            className={`text-sm ${scenarioResult.followUpPassed ? "text-success" : "text-warning-foreground"}`}
                          >
                            {scenarioResult.followUpSummary}
                          </p>
                        )}
                        {scenarioResult?.followUpSummary !== undefined &&
                          !scenarioResult.passed && (
                            <Button
                              type="button"
                              variant="outline"
                              className="rounded-full"
                              onClick={() => {
                                resetIntegritySession();
                                setScenarioStarted(false);
                                setScenarioResponse("");
                                setScenarioBaseResult(null);
                                setScenarioResult(null);
                                setScenarioFollowUpPrompt("");
                                setScenarioInitialResponse("");
                                setScenarioFollowUpResponse("");
                                startScenarioAttempt();
                              }}
                            >
                              Restart scenario defense
                            </Button>
                          )}
                      </div>
                    )}
                  </>
                )}
                {renderFocusLockOverlay(
                  activeLayer === "layer3_scenario",
                  () => {
                    resetIntegritySession();
                    setScenarioStarted(false);
                    setScenarioResponse("");
                    setScenarioBaseResult(null);
                    setScenarioResult(null);
                    setScenarioFollowUpPrompt("");
                    setScenarioInitialResponse("");
                    setScenarioFollowUpResponse("");
                    setPasteWarning(false);
                    startScenarioAttempt();
                  },
                  "Restart scenario defense",
                )}
              </section>

              <Button
                className="rounded-full"
                onClick={finish}
                disabled={isSaving || focusLocked || attemptTerminated}
              >
                {isSaving ? "Saving evidence..." : "Save this to my evidence record"}{" "}
                {isSaving ? (
                  <Loader2 className="ml-1 h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="ml-1 h-4 w-4" />
                )}
              </Button>
            </div>
          )}

          {step === 5 && record && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className={`h-6 w-6 ${OUTCOME_COPY[record.outcome].tone}`} />
                <h2 className="font-display text-xl font-bold">
                  {record.skillName} {OUTCOME_COPY[record.outcome].title}
                </h2>
                <SkillStatusBadge state={OUTCOME_COPY[record.outcome].state} />
              </div>
              <p className="text-sm text-muted-foreground">{record.reason}</p>
              <p className="text-sm">
                Submission type:{" "}
                <span className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold">
                  {getVerificationMethodLabel(record.method)}
                </span>
              </p>
              <div className="glass-panel space-y-3 rounded-2xl border border-border/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">Verification depth</span>
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                    {getVerificationDepthTier(record)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    ["layer1_artifact", "Practical proof"],
                    ["layer2_assessment", "Timed skill check"],
                    ["layer3_scenario", "Scenario defense"],
                  ].map(([key, label]) => {
                    const layer = recordLayers[key as keyof VerificationLayers];
                    return (
                      <span
                        key={key}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                          layer?.completed && layer.passed
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {label}:{" "}
                        {layer?.completed && layer.passed
                          ? "Passed"
                          : layer?.skipped
                            ? "Skipped"
                            : "Not passed"}
                      </span>
                    );
                  })}
                </div>
              </div>
              <VerificationIntegrityBadge record={record} />
              {record.method === "instructor-signoff" && record.mentorSignoffToken && (
                <section className="glass-panel space-y-3 rounded-2xl border border-primary/20 p-4">
                  <div>
                    <h3 className="font-semibold">Mentor sign-off link</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Requested from {record.mentorName} ({record.mentorEmail}). Share this link
                      directly with the mentor. It confirms link possession, not independently
                      verified identity.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      aria-label="Mentor sign-off link"
                      readOnly
                      value={mentorSignoffUrl}
                      className="min-w-0"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="shrink-0 rounded-full"
                      onClick={() => {
                        if (!navigator.clipboard?.writeText) {
                          toast.error("Clipboard access is unavailable. Copy the link manually.");
                          return;
                        }
                        void navigator.clipboard
                          .writeText(mentorSignoffUrl)
                          .then(() => toast.success("Mentor sign-off link copied."))
                          .catch(() =>
                            toast.error("Clipboard access is unavailable. Copy the link manually."),
                          );
                      }}
                    >
                      <Copy className="mr-1.5 h-4 w-4" /> Copy sign-off link
                    </Button>
                  </div>
                  {record.mentorConfirmed && (
                    <p className="text-sm font-semibold text-success">
                      Mentor sign-off confirmed
                      {record.mentorConfirmedAt
                        ? ` · ${new Date(record.mentorConfirmedAt).toLocaleString()}`
                        : ""}
                    </p>
                  )}
                </section>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { k: "Checks run", v: String(record.signals.length) },
                  {
                    k: "Checks passed",
                    v: String(record.signals.filter((s) => s.outcome === "pass").length),
                  },
                  {
                    k: "Confidence",
                    v: `${Math.max(0, (record.analysis?.overall ?? 0) - 7)}–${Math.min(100, (record.analysis?.overall ?? 0) + 6)}%`,
                  },
                  { k: "Analysed on", v: new Date(record.timestamp).toLocaleDateString() },
                ].map((x) => (
                  <div
                    key={x.k}
                    className="glass-panel rounded-2xl border border-border/60 px-4 py-3"
                  >
                    <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      {x.k}
                    </div>
                    <div className="font-semibold">{x.v}</div>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Checks written to your evidence record
                </div>
                <ul className="mt-2 space-y-1 text-sm">
                  {record.signals.map((s) => (
                    <li key={s.type} className="flex items-start gap-2">
                      {CHECK_ICON[s.outcome as CheckOutcome] ?? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4" />
                      )}
                      <span>
                        {s.label} — {s.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-2">
                {passedLayerCount < 3 && (
                  <Button
                    variant="outline"
                    className="rounded-full"
                    onClick={continueWithAnotherLayer}
                  >
                    Complete another layer <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                )}
                <Link to="/report/$token" params={{ token: record.token }}>
                  <Button className="rounded-full">Open evidence report</Button>
                </Link>
                <Link to="/dashboard">
                  <Button variant="outline" className="rounded-full">
                    Back to dashboard
                  </Button>
                </Link>
                <Link to="/appeals">
                  <Button variant="ghost" className="rounded-full">
                    Disagree with this result?
                  </Button>
                </Link>
                <Button variant="outline" className="rounded-full" onClick={resetFlow}>
                  Start another verification
                </Button>
              </div>
            </div>
          )}
        </div>

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / keep proof in view
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Every decision has a record.
              </h2>
              <p className="portal-secondary mt-2">
                Review verified outcomes, assessment signals, and shareable evidence.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/evidence">
                View evidence ledger <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
