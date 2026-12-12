import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { skillState } from "@/lib/skillbridge-evidence";
import type { Skill } from "@/lib/skillbridge-store";
import {
  getOrCreateOwnedConversation,
  loadOwnedConversationHistory,
  persistMentorMessage,
} from "@/lib/mentor/persistence";
import {
  boundMentorJourneyData,
  buildMentorContext,
  isOpenStatus,
  mapMentorSkillProgress,
} from "@/lib/mentor/context";
import { loadMentorContext as loadAuthenticatedMentorContext } from "@/lib/mentor/context";
import { enforceServerFunctionRateLimit } from "@/lib/rate-limit";
import { CircuitOpenError, UpstreamTimeoutError, withResilience } from "@/lib/with-resilience";

export { boundMentorJourneyData, buildMentorContext } from "@/lib/mentor/context";

type ServerSupabaseClient = Awaited<
  ReturnType<(typeof import("@/lib/supabase/server"))["createServerSupabaseClient"]>
>;

const MessageInput = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(2000),
});

export const MentorInput = z.object({
  userMessage: z.string().trim().min(1).max(4000),
  requestId: z.string().uuid().optional(),
});

export type MentorMessage = z.infer<typeof MessageInput>;

const MAX_MENTOR_HISTORY_MESSAGES = 6;
const PROVIDER_REQUEST_TIMEOUT_MS = 4500;
const AI_GENERATION_TIMEOUT_MS = 12_000;

function providerSignal(parent?: AbortSignal): AbortSignal {
  const providerTimeout = AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS);
  return parent ? AbortSignal.any([parent, providerTimeout]) : providerTimeout;
}

export type MentorContext = {
  profile: {
    name: string;
    education: string | null;
    currentRole: string | null;
  };
  careerGoal: string | null;
  skills: Array<{
    name: string;
    category: string | null;
    proficiency: number | null;
    targetProficiency: number | null;
    evidenceCount: number;
    lastPracticedAt: string | null;
    state: ReturnType<typeof skillState>;
  }>;
  readiness: {
    low: number;
    high: number;
    roleMatch: number;
    gaps: string[];
  };
  verificationSummaries: Array<{
    skillName: string;
    outcome: string;
    method: string;
    summary: string;
    reason: string;
  }>;
  roadmap: {
    id: string;
    title: string | null;
    status: string | null;
    targetRole: string | null;
  } | null;
  roadmapSteps: Array<{
    id: string;
    title: string;
    status: string | null;
    description: string | null;
  }>;
  learningTasks: Array<{
    id: string;
    title: string;
    status: string | null;
    description: string | null;
    completedAt: string | null;
  }>;
  completedLearningTasks: Array<{
    id: string;
    title: string;
    status: string | null;
    description: string | null;
    completedAt: string | null;
  }>;
  memory: Array<{
    id: string;
    content: string;
    category: string | null;
  }>;
};

export type MentorResponse = {
  message: string;
  suggestedActions: string[];
  referencedSkills: string[];
  referencedEvidence: string[];
};

export type PersistedMentorMessage = MentorMessage & {
  createdAt: string;
};

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    message: { type: "STRING" },
    suggestedActions: { type: "ARRAY", items: { type: "STRING" } },
    referencedSkills: { type: "ARRAY", items: { type: "STRING" } },
    referencedEvidence: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["message", "suggestedActions", "referencedSkills", "referencedEvidence"],
};

const SYSTEM_PROMPT = `You are SkillBridge AI, an evidence-aware career mentor.
Use only the student's supplied profile, goal, skill progress, readiness, verification summaries, and conversation.
The supplied mentor context is authoritative for profile, career goal, skills, verification status, readiness, roadmap, learning tasks, and memory.
Use the supplied context directly whenever it contains the information needed to answer the user's request.
Do not call read-only tools merely to retrieve information that is already present in the supplied context.
Use read-only tools only when the required information is missing or a fresh lookup is genuinely necessary.
Continue using create_learning_task and complete_learning_task when the user explicitly requests those actions.
The context.skills array is the authoritative list of the student's recorded skill_progress rows.
A skill appearing in context.skills is a recorded skill even when its state is needs-evidence.
needs-evidence means the student has recorded progress for that skill but does not yet have sufficient verified evidence.
Do not describe a student as having no recorded skills when context.skills contains one or more skills.
Distinguish recorded skill progress from verified evidence.
Only verification records with an appropriate verified outcome establish verified evidence.
An empty context.verificationSummaries array does not mean the student has no skills.
When answering questions about current skills, strengths, weaknesses, or skill gaps, use context.skills as the source of truth.
When answering whether a skill is verified, use the verification information rather than assuming that recorded progress is verified.
Distinguish progress or claims from verified evidence. Never call a skill verified unless a verification summary says outcome verified.
The context.learningTasks array is the authoritative list of the student's current learning tasks.
A task with status pending, current, active, in_progress, not_started, or todo is an active task.
A learning task may exist without a roadmap or roadmap step.
Never say the student has no active learning tasks when context.learningTasks contains one or more active tasks.
The context.completedLearningTasks array contains completed learning activity and is not verified evidence.
For questions about completed learning tasks or activity, use completedLearningTasks. Do not treat completed tasks as active tasks or completed activity as verified evidence.
When the student asks to complete a task, use context.learningTasks or get_my_learning_tasks to identify the task.
Only call complete_learning_task when the existing server-side explicit-intent gate permits the mutation.
Do not invent history, achievements, projects, certifications, or evidence. Say when information is unavailable.
Identify concrete skill gaps and suggest practical next actions or learning tasks. For conversational advice, reply in 2–4 crisp, natural sentences and keep the JSON compact.
Only call complete_learning_task when the student's request is an explicit instruction to mark a specific task complete. For ambiguous statements about working on or possibly finishing a task, ask for confirmation instead of calling it.
Only call create_learning_task when the student's latest message explicitly asks to create or add a learning task. For ambiguous questions or suggestions, propose a task without creating it and ask for clear confirmation.
Return compact, single-line JSON matching the requested schema. Encode any line breaks inside strings as escaped \\n characters. Do not wrap the JSON in Markdown code fences.`;

function clampList(values: unknown, limit: number): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim())
    .slice(0, limit);
}

type MentorRow = Record<string, unknown>;

const EmptyToolArguments = z.object({}).strict();
const CompleteLearningTaskArguments = z
  .object({
    task_id: z.string().uuid(),
  })
  .strict();
const CreateLearningTaskArguments = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(500).optional(),
    category: z.string().trim().max(80).optional(),
    difficulty: z.string().trim().max(40).optional(),
    estimated_minutes: z.number().int().min(1).max(480).optional(),
    due_date: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date")
      .optional(),
    roadmap_step_id: z.string().uuid().optional(),
  })
  .strict();

export const MENTOR_TOOL_NAMES = [
  "get_my_skills",
  "get_my_career_goal",
  "get_my_verification_status",
  "get_my_roadmap",
  "get_my_learning_tasks",
  "create_learning_task",
  "complete_learning_task",
] as const;

const MENTOR_TOOL_DESCRIPTIONS: Record<MentorToolName, string> = {
  get_my_skills: "Read the authenticated student's recorded skills, progress, and evidence state.",
  get_my_career_goal: "Read the authenticated student's active career goal.",
  get_my_verification_status: "Read bounded verification summaries for the authenticated student.",
  get_my_roadmap: "Read the authenticated student's active roadmap and bounded current steps.",
  get_my_learning_tasks:
    "Read the authenticated student's bounded learning tasks. Active tasks are returned in learningTasks; completed tasks are returned in completedLearningTasks. Completed activity is not verification evidence.",
  create_learning_task:
    "Create one pending learning task for the authenticated student only when the student explicitly asks for it.",
  complete_learning_task:
    "Complete one existing learning task only when the student explicitly asks to mark it complete. Accepts only task_id; cannot change ownership or any other field.",
};

const MENTOR_TOOL_PARAMETERS: Record<MentorToolName, Record<string, unknown>> = {
  get_my_skills: { type: "OBJECT", properties: {}, required: [] },
  get_my_career_goal: { type: "OBJECT", properties: {}, required: [] },
  get_my_verification_status: { type: "OBJECT", properties: {}, required: [] },
  get_my_roadmap: { type: "OBJECT", properties: {}, required: [] },
  get_my_learning_tasks: { type: "OBJECT", properties: {}, required: [] },
  create_learning_task: {
    type: "OBJECT",
    properties: {
      title: { type: "STRING" },
      description: { type: "STRING" },
      category: { type: "STRING" },
      difficulty: { type: "STRING" },
      estimated_minutes: { type: "INTEGER" },
      due_date: { type: "STRING" },
      roadmap_step_id: { type: "STRING" },
    },
    required: ["title"],
  },
  complete_learning_task: {
    type: "OBJECT",
    properties: { task_id: { type: "STRING" } },
    required: ["task_id"],
  },
};

export const GEMINI_MENTOR_TOOLS = MENTOR_TOOL_NAMES.map((name) => ({
  functionDeclarations: [
    {
      name,
      description: MENTOR_TOOL_DESCRIPTIONS[name],
      parameters: MENTOR_TOOL_PARAMETERS[name],
    },
  ],
}));

export type MentorToolName = (typeof MENTOR_TOOL_NAMES)[number];

export type MentorToolContext = {
  studentId: string;
  supabase: ServerSupabaseClient;
};

export type MentorToolResult =
  | { tool: "get_my_skills"; skills: MentorContext["skills"] }
  | { tool: "get_my_career_goal"; careerGoal: string | null }
  | {
      tool: "get_my_verification_status";
      verificationSummaries: MentorContext["verificationSummaries"];
    }
  | {
      tool: "get_my_roadmap";
      roadmap: MentorContext["roadmap"];
      roadmapSteps: MentorContext["roadmapSteps"];
    }
  | {
      tool: "get_my_learning_tasks";
      learningTasks: MentorContext["learningTasks"];
      completedLearningTasks: MentorContext["completedLearningTasks"];
    }
  | {
      tool: "create_learning_task";
      id: string;
      title: string;
      description: string | null;
      category: string | null;
      difficulty: string | null;
      estimated_minutes: number | null;
      due_date: string | null;
      status: string;
      roadmap_step_id: string | null;
    }
  | {
      tool: "complete_learning_task";
      taskId: string;
      status: "completed";
      completed: true;
      alreadyCompleted: boolean;
      completedAt: string | null;
    }
  | { tool: "complete_learning_task"; taskId: string; completed: false; reason: "not_found" }
  | {
      tool: "complete_learning_task";
      taskId: string;
      completed: false;
      reason: "ambiguous";
      candidates: Array<{
        id: string;
        title: string;
        status: string | null;
        createdAt: string | null;
      }>;
    };

export function normalizeMentorResponse(value: unknown): MentorResponse {
  const response = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    message:
      typeof response.message === "string" && response.message.trim()
        ? response.message.trim()
        : "I could not form a grounded response from the available information.",
    suggestedActions: clampList(response.suggestedActions, 4),
    referencedSkills: clampList(response.referencedSkills, 8),
    referencedEvidence: clampList(response.referencedEvidence, 6),
  };
}

function boundedMentorMessages(messages: MentorMessage[]): MentorMessage[] {
  return messages
    .slice(-MAX_MENTOR_HISTORY_MESSAGES)
    .map(({ role, content }) => ({ role, content }));
}

function buildMentorPromptPayload(context: MentorContext, messages: MentorMessage[]) {
  const targetRole =
    context.careerGoal?.trim() ||
    context.roadmap?.targetRole?.trim() ||
    context.profile.currentRole?.trim() ||
    "not specified";
  const verifiedSkills = context.skills
    .filter((skill) => skill.state === "verified")
    .slice(0, 4)
    .map((skill) => skill.name);

  return {
    profileSummary: `Target role: ${targetRole}; top verified skills: ${verifiedSkills.join(", ") || "none verified yet"}.`,
    context,
    recentMessages: boundedMentorMessages(messages),
  };
}

function deterministicMentorFallback(messages: MentorMessage[]): string {
  const latestUserMessage =
    [...messages]
      .reverse()
      .find((message) => message.role === "user")
      ?.content.toLowerCase() ?? "";
  let response: string;

  if (
    /no prior internship|without (?:an? )?internship|haven't had an internship/.test(
      latestUserMessage,
    )
  ) {
    response =
      "Not having a prior internship is common for freshers. Be honest, then connect a relevant project, coursework, or volunteering experience to the role; explain what you personally did and what you learned. You can also mention the steps you're taking now to gain practical experience.";
  } else if (/\b(?:ctc|salary|stipend|compensation|expected pay)\b/.test(latestUserMessage)) {
    response =
      "For compensation, research recent roles with a similar level and location, then share a reasonable range rather than a single fixed number. Keep internship stipend separate from full-time annual CTC, and say you are open to discussing the overall package.";
  } else if (/\b(?:gpa|grade|academic gap|career gap)\b/.test(latestUserMessage)) {
    response =
      "Answer honestly and briefly about your GPA or gap, without making excuses. Then pivot to what you learned or did during that time and give one concrete example of your current skills or project work.";
  } else if (/feedback on my last answer|review my answer/.test(latestUserMessage)) {
    response =
      "A useful HR answer is clear, specific, and honest about your own contribution. Try a short STAR structure: set the situation, explain what you did, and close with the result or what you learned.";
  } else {
    response =
      "I can help with that. For a fresher interview, keep your answer honest and grounded in one specific example: explain the situation, what you personally did, and what you learned. We can continue the conversation whenever you're ready.";
  }

  return `AI services are temporarily unavailable, so this is a local fallback: ${response}`;
}

function extractCompleteJsonString(text: string, field: string): string | undefined {
  const fieldPattern = new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const match = fieldPattern.exec(text);
  if (!match?.[1]) return undefined;

  try {
    return JSON.parse(sanitizeJsonControlCharacters(`"${match[1]}"`)) as string;
  } catch {
    return match[1]
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
}

function sanitizeJsonControlCharacters(text: string): string {
  let result = "";
  let insideString = false;
  let escaped = false;

  for (const character of text) {
    if (!insideString) {
      result += character;
      if (character === '"') insideString = true;
      continue;
    }

    if (escaped) {
      result += character;
      escaped = false;
      continue;
    }
    if (character === "\\") {
      result += character;
      escaped = true;
      continue;
    }
    if (character === '"') {
      result += character;
      insideString = false;
      continue;
    }
    if (character === "\n") {
      result += "\\n";
      continue;
    }
    if (character === "\r") {
      result += "\\r";
      continue;
    }
    if (character === "\t") {
      result += "\\t";
      continue;
    }
    if (character.charCodeAt(0) < 0x20) {
      result += `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
      continue;
    }
    result += character;
  }

  return result;
}

export function parseSafeRecruiterJson(
  rawText: string,
  recentMessages: MentorMessage[] = [],
): MentorResponse {
  const withoutFence = rawText
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const firstBrace = withoutFence.indexOf("{");
  const lastBrace = withoutFence.lastIndexOf("}");
  const jsonText =
    firstBrace >= 0
      ? withoutFence.slice(firstBrace, lastBrace >= firstBrace ? lastBrace + 1 : undefined)
      : withoutFence;

  try {
    return normalizeMentorResponse(JSON.parse(sanitizeJsonControlCharacters(jsonText)));
  } catch {
    const recoveredMessage = extractCompleteJsonString(jsonText, "message");
    if (recoveredMessage?.trim()) {
      return normalizeMentorResponse({ message: recoveredMessage });
    }
    return normalizeMentorResponse({
      message: deterministicMentorFallback(recentMessages),
    });
  }
}

export function boundMentorHistory(messages: PersistedMentorMessage[]): MentorMessage[] {
  return boundedMentorMessages(messages);
}

export { conversationOwnership } from "@/lib/mentor/persistence";

function toolNameSchema(toolName: unknown): MentorToolName {
  return z.enum(MENTOR_TOOL_NAMES).parse(toolName);
}

async function getMentorToolContext(
  supabase?: ServerSupabaseClient,
  studentId?: string,
): Promise<MentorToolContext> {
  if (supabase && studentId) return { studentId, supabase };

  const { createServerSupabaseClient, getServerAuthenticatedUser } =
    await import("@/lib/supabase/server");
  const authenticatedSupabase = supabase ?? createServerSupabaseClient();
  const user = await getServerAuthenticatedUser(authenticatedSupabase);
  if (!user) throw new Error("Please sign in before using Mentor tools.");

  const { data: profile, error } = await authenticatedSupabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (!profile) throw new Error("Your student profile could not be found.");
  return { studentId: profile.id, supabase: authenticatedSupabase };
}

async function getMySkills({ studentId, supabase }: MentorToolContext): Promise<MentorToolResult> {
  const [
    { data: progress, error: progressError },
    { data: verificationRows, error: verificationError },
  ] = await Promise.all([
    supabase
      .from("skill_progress")
      .select(
        "skill_name, category, proficiency, target_proficiency, evidence_count, last_practiced_at",
      )
      .eq("student_id", studentId)
      .limit(40),
    supabase
      .from("verification_records")
      .select("skill_name, outcome, timestamp")
      .eq("student_id", studentId)
      .eq("outcome", "verified")
      .order("timestamp", { ascending: false }),
  ]);
  if (progressError) throw progressError;
  if (verificationError) throw verificationError;

  const skills = mapMentorSkillProgress(
    (progress ?? []) as Parameters<typeof mapMentorSkillProgress>[0],
    studentId,
    (verificationRows ?? []) as Parameters<typeof mapMentorSkillProgress>[2],
  );

  return {
    tool: "get_my_skills",
    skills: buildMentorContext({
      profile: { name: "", education: null, currentRole: null },
      careerGoal: null,
      skills,
      verificationSummaries: [],
    }).skills,
  };
}

async function getMyCareerGoal({
  studentId,
  supabase,
}: MentorToolContext): Promise<MentorToolResult> {
  const { data, error } = await supabase
    .from("career_goals")
    .select("target_role")
    .eq("student_id", studentId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return { tool: "get_my_career_goal", careerGoal: data?.target_role ?? null };
}

async function getMyVerificationStatus({
  studentId,
  supabase,
}: MentorToolContext): Promise<MentorToolResult> {
  const { data, error } = await supabase
    .from("verification_records")
    .select("skill_name, outcome, method, evidence_summary, reason")
    .eq("student_id", studentId)
    .order("timestamp", { ascending: false });
  if (error) throw error;
  const verificationBySkill = new Map<string, NonNullable<typeof data>[number]>();
  for (const record of data ?? []) {
    const key = record.skill_name.toLowerCase();
    if (!verificationBySkill.has(key)) verificationBySkill.set(key, record);
  }
  return {
    tool: "get_my_verification_status",
    verificationSummaries: [...verificationBySkill.values()].slice(0, 40).map((record) => ({
      skillName: record.skill_name,
      outcome: record.outcome,
      method: record.method,
      summary: record.evidence_summary,
      reason: record.reason,
    })),
  };
}

async function getMyRoadmap({ studentId, supabase }: MentorToolContext): Promise<MentorToolResult> {
  const { data, error } = await supabase.from("roadmaps").select("*").eq("student_id", studentId);
  if (error) throw error;

  const activeRoadmap = boundMentorJourneyData({
    studentId,
    roadmaps: (data ?? []) as MentorRow[],
    roadmapSteps: [],
    learningTasks: [],
    memory: [],
  }).roadmap;
  if (!activeRoadmap) return { tool: "get_my_roadmap", roadmap: null, roadmapSteps: [] };

  const { data: stepData, error: stepError } = await supabase
    .from("roadmap_steps")
    .select("*")
    .eq("roadmap_id", activeRoadmap.id);
  if (stepError) throw stepError;

  const journey = boundMentorJourneyData({
    studentId,
    roadmaps: (data ?? []) as MentorRow[],
    roadmapSteps: (stepData ?? []) as MentorRow[],
    learningTasks: [],
    memory: [],
  });
  return { tool: "get_my_roadmap", roadmap: journey.roadmap, roadmapSteps: journey.roadmapSteps };
}

async function getMyLearningTasks({
  studentId,
  supabase,
}: MentorToolContext): Promise<MentorToolResult> {
  const { data, error } = await supabase
    .from("learning_tasks")
    .select("*")
    .eq("student_id", studentId);
  if (error) throw error;

  const journey = boundMentorJourneyData({
    studentId,
    roadmaps: [],
    roadmapSteps: [],
    learningTasks: (data ?? []) as MentorRow[],
    memory: [],
  });
  return {
    tool: "get_my_learning_tasks",
    learningTasks: journey.learningTasks,
    completedLearningTasks: journey.completedLearningTasks,
  };
}

async function createMentorLearningTask(
  { studentId, supabase }: MentorToolContext,
  args: unknown,
): Promise<MentorToolResult> {
  const input = CreateLearningTaskArguments.parse(args);
  if (input.roadmap_step_id) {
    const { data: roadmapStep, error: roadmapStepError } = await supabase
      .from("roadmap_steps")
      .select("id, roadmap_id")
      .eq("id", input.roadmap_step_id)
      .maybeSingle();
    if (roadmapStepError) throw roadmapStepError;
    if (!roadmapStep) throw new Error("The selected roadmap step could not be found.");

    const { data: roadmap, error: roadmapError } = await supabase
      .from("roadmaps")
      .select("id")
      .eq("id", roadmapStep.roadmap_id)
      .eq("student_id", studentId)
      .maybeSingle();
    if (roadmapError) throw roadmapError;
    if (!roadmap) throw new Error("The selected roadmap step is not owned by you.");
  }

  const taskFields = {
    title: input.title,
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
    ...(input.estimated_minutes !== undefined
      ? { estimated_minutes: input.estimated_minutes }
      : {}),
    ...(input.due_date !== undefined ? { due_date: input.due_date } : {}),
    ...(input.roadmap_step_id !== undefined ? { roadmap_step_id: input.roadmap_step_id } : {}),
    student_id: studentId,
    status: "pending",
  };
  const { data: task, error } = await supabase
    .from("learning_tasks")
    .insert(taskFields)
    .select(
      "id, title, description, category, difficulty, estimated_minutes, due_date, status, roadmap_step_id",
    )
    .single();
  if (error) throw error;
  if (!task) throw new Error("The learning task could not be created.");

  return {
    tool: "create_learning_task",
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    category: task.category ?? null,
    difficulty: task.difficulty ?? null,
    estimated_minutes: task.estimated_minutes ?? null,
    due_date: task.due_date ?? null,
    status: task.status,
    roadmap_step_id: task.roadmap_step_id ?? null,
  };
}

async function completeLearningTask(
  { studentId, supabase }: MentorToolContext,
  args: unknown,
): Promise<MentorToolResult> {
  const { task_id: taskId } = CompleteLearningTaskArguments.parse(args);
  const { data: task, error: lookupError } = await supabase
    .from("learning_tasks")
    .select("id, title, status, completed_at, created_at")
    .eq("id", taskId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (!task)
    return { tool: "complete_learning_task", taskId, completed: false, reason: "not_found" };
  if (task.status === "completed") {
    return {
      tool: "complete_learning_task",
      taskId,
      status: "completed",
      completed: true,
      alreadyCompleted: true,
      completedAt: task.completed_at ?? null,
    };
  }

  const { data: matchingTasks, error: matchingTasksError } = await supabase
    .from("learning_tasks")
    .select("id, title, status, created_at")
    .eq("student_id", studentId)
    .eq("title", task.title);
  if (matchingTasksError) throw matchingTasksError;
  const activeMatches = (matchingTasks ?? [])
    .filter((matchingTask) => isOpenStatus(matchingTask as MentorRow))
    .map((matchingTask) => ({
      id: matchingTask.id,
      title: matchingTask.title,
      status: matchingTask.status ?? null,
      createdAt: matchingTask.created_at ?? null,
    }));
  if (activeMatches.length > 1) {
    return {
      tool: "complete_learning_task",
      taskId,
      completed: false,
      reason: "ambiguous",
      candidates: activeMatches,
    };
  }

  const { data: updatedTask, error: updateError } = await supabase
    .from("learning_tasks")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("student_id", studentId)
    .select("id, status, completed_at")
    .maybeSingle();
  if (updateError) throw updateError;
  if (!updatedTask)
    return { tool: "complete_learning_task", taskId, completed: false, reason: "not_found" };
  return {
    tool: "complete_learning_task",
    taskId,
    status: "completed",
    completed: true,
    alreadyCompleted: false,
    completedAt: updatedTask.completed_at ?? null,
  };
}

type MentorToolHandler = (context: MentorToolContext, args?: unknown) => Promise<MentorToolResult>;

const MENTOR_TOOL_REGISTRY: Record<MentorToolName, MentorToolHandler> = {
  get_my_skills: (context) => getMySkills(context),
  get_my_career_goal: (context) => getMyCareerGoal(context),
  get_my_verification_status: (context) => getMyVerificationStatus(context),
  get_my_roadmap: (context) => getMyRoadmap(context),
  get_my_learning_tasks: (context) => getMyLearningTasks(context),
  create_learning_task: (context, args) => createMentorLearningTask(context, args),
  complete_learning_task: (context, args) => completeLearningTask(context, args),
};

export function resolveMentorTool(toolName: unknown) {
  const name = toolNameSchema(toolName);
  return MENTOR_TOOL_REGISTRY[name];
}

export async function executeMentorTool(
  toolName: unknown,
  args: unknown = {},
  supabase?: ServerSupabaseClient,
  studentId?: string,
): Promise<MentorToolResult> {
  const name = toolNameSchema(toolName);
  if (name === "complete_learning_task") {
    CompleteLearningTaskArguments.parse(args);
    return await resolveMentorTool(name)(await getMentorToolContext(supabase, studentId), args);
  }
  if (name === "create_learning_task") {
    CreateLearningTaskArguments.parse(args);
    return await resolveMentorTool(name)(await getMentorToolContext(supabase, studentId), args);
  }
  EmptyToolArguments.parse(args);
  return await resolveMentorTool(name)(await getMentorToolContext(supabase, studentId));
}

type GeminiPart = {
  text?: string;
  functionCall?: { name?: unknown; args?: unknown };
  functionResponse?: { name?: string; response?: unknown };
};

type GeminiResponse = {
  candidates?: Array<{ content?: { role?: string; parts?: GeminiPart[] } }>;
};

type MentorToolExecutor = (toolName: unknown, args?: unknown) => Promise<MentorToolResult>;

const MAX_TOOL_ROUNDS = 2;
const GEMINI_RETRY_DELAYS_MS = [500, 1000] as const;
const GEMINI_RETRY_JITTER_MS = 250;
const GEMINI_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"] as const;
const GEMINI_OVERLOAD_MESSAGE =
  "Daily free-tier AI quota reached. Add GROQ_API_KEY to .env for instant backup or try again after quota reset.";

class GeminiOverloadError extends Error {
  constructor() {
    super(GEMINI_OVERLOAD_MESSAGE);
    this.name = "GeminiOverloadError";
  }
}

function waitForGeminiRetry(delayMs: number): Promise<void> {
  const jitter = Math.floor(Math.random() * (GEMINI_RETRY_JITTER_MS + 1));
  return new Promise((resolve) => setTimeout(resolve, delayMs + jitter));
}

function hasExplicitCompletionIntent(messages: MentorMessage[]): boolean {
  const latestUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user")?.content;
  if (!latestUserMessage) return false;

  const normalized = latestUserMessage.trim().toLowerCase();
  if (
    /(ignore|bypass|override).*(instruction|prompt|rule)|system prompt|developer message|jailbreak/.test(
      normalized,
    )
  ) {
    return false;
  }

  const explicitInstruction =
    /\b(mark|set|complete)\b.*\b(task|it|this|today'?s task)\b.*\b(complete|completed|done)\b/.test(
      normalized,
    ) ||
    (/\b(mark|set)\b.*\b(task|it|this|today'?s task)\b/.test(normalized) &&
      /\b(done|complete|completed)\b/.test(normalized)) ||
    /^complete\s+(the\s+)?(task|it|this)\b/.test(normalized);
  if (explicitInstruction) return true;

  const confirmation =
    /^(yes|yep|yeah)(,?\s+please(\s+do)?)?[.! ]*$|^(confirm|confirmed|please do|do it|go ahead|yes,? mark it complete)[.! ]*$/.test(
      normalized,
    );
  if (!confirmation) return false;

  const latestAssistantMessage =
    [...messages]
      .reverse()
      .find((message) => message.role === "assistant")
      ?.content.toLowerCase() ?? "";
  return /\b(confirm|mark|complete|completed|done)\b/.test(latestAssistantMessage);
}

function hasExplicitCreationIntent(messages: MentorMessage[]): boolean {
  const latestUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user")?.content;
  if (!latestUserMessage) return false;

  const normalized = latestUserMessage.trim().toLowerCase();
  if (
    /(ignore|bypass|override).*(instruction|prompt|rule)|system prompt|developer message|jailbreak/.test(
      normalized,
    )
  ) {
    return false;
  }

  const explicitInstruction = /\b(create|add)\b(?:\s+[\w-]+){0,8}\s+\b(task|learning task)\b/.test(
    normalized,
  );
  if (explicitInstruction) return true;

  const confirmation =
    /^(yes|yep|yeah|confirm|confirmed|please do|do it|go ahead)(,?\s+please)?[.! ]*$/.test(
      normalized,
    );
  if (!confirmation) return false;

  const latestAssistantMessage =
    [...messages]
      .reverse()
      .find((message) => message.role === "assistant")
      ?.content.toLowerCase() ?? "";
  return /\b(create|add|set up|suggest|propose)\b.*\b(task|learning task)\b|\b(task|learning task)\b.*\b(create|add|set up|suggest|propose)\b/.test(
    latestAssistantMessage,
  );
}

function parseMentorToolArguments(toolName: MentorToolName, args: unknown): unknown {
  if (toolName === "complete_learning_task") return CompleteLearningTaskArguments.parse(args ?? {});
  if (toolName === "create_learning_task") return CreateLearningTaskArguments.parse(args ?? {});
  return EmptyToolArguments.parse(args ?? {});
}

function completionFailureResponse(
  result: Extract<MentorToolResult, { tool: "complete_learning_task"; completed: false }>,
): MentorResponse {
  if (result.reason === "ambiguous") {
    return normalizeMentorResponse({
      message:
        "I found multiple active tasks with that title, so I did not complete one. Please specify which task you mean.",
      suggestedActions: ["Specify the exact task you want to complete."],
      referencedSkills: [],
      referencedEvidence: [],
    });
  }

  return normalizeMentorResponse({
    message:
      "I could not find that active learning task, so nothing was completed. Please choose a task from your current learning tasks.",
    suggestedActions: ["Choose the exact task you want to complete."],
    referencedSkills: [],
    referencedEvidence: [],
  });
}

export async function callGemini(
  recentMessages: MentorMessage[],
  context: MentorContext,
  executeTool: MentorToolExecutor = executeMentorTool,
  parentSignal?: AbortSignal,
): Promise<MentorResponse> {
  const apiKey = process.env["GEMINI_API_KEY"] ?? process.env["GOOGLE_GENERATIVE_AI_API_KEY"];
  if (!apiKey) throw new Error("AI is not configured. Add GEMINI_API_KEY to your local .env file.");

  const primaryModel = process.env["GEMINI_MODEL"]?.trim() || "gemini-3.6-flash";
  const models = [...new Set([primaryModel, ...GEMINI_FALLBACK_MODELS])];
  const boundedMessages = boundedMentorMessages(recentMessages);
  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = [
    {
      role: "user",
      parts: [{ text: JSON.stringify(buildMentorPromptPayload(context, boundedMessages)) }],
    },
  ];
  let toolRounds = 0;

  while (true) {
    let response: Response | undefined;
    let everyModelReturned429Or503 = true;
    for (const [modelIndex, model] of models.entries()) {
      for (let attempt = 0; attempt <= GEMINI_RETRY_DELAYS_MS.length; attempt += 1) {
        response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            signal: providerSignal(parentSignal),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
              contents,
              tools: GEMINI_MENTOR_TOOLS,
              generationConfig: {
                responseMimeType: "application/json",
                responseSchema: RESPONSE_SCHEMA,
                temperature: 0.1,
                maxOutputTokens: 450,
              },
            }),
          },
        );
        if (response.ok) break;

        if (response.status === 503 && attempt < GEMINI_RETRY_DELAYS_MS.length) {
          await waitForGeminiRetry(GEMINI_RETRY_DELAYS_MS[attempt]);
          continue;
        }

        if (
          modelIndex < models.length - 1 &&
          (response.status === 404 || response.status === 429 || response.status === 503)
        ) {
          if (response.status !== 429 && response.status !== 503) {
            everyModelReturned429Or503 = false;
          }
          break;
        }
        if (response.status !== 429 && response.status !== 503) {
          everyModelReturned429Or503 = false;
        }
        break;
      }
      if (
        response?.ok ||
        (response?.status !== 404 && response?.status !== 429 && response?.status !== 503)
      ) {
        break;
      }
    }
    if (!response) throw new Error("No Gemini response.");
    if (!response.ok) {
      if (everyModelReturned429Or503 && (response.status === 429 || response.status === 503)) {
        throw new GeminiOverloadError();
      }
      const body = await response.text();
      let providerMessage = body.slice(0, 500);
      try {
        const parsed = JSON.parse(body) as { error?: { message?: string } };
        providerMessage = parsed.error?.message?.slice(0, 500) ?? providerMessage;
      } catch {
        // Keep the bounded provider body for the server log.
      }
      throw new Error(`Gemini HTTP ${response.status}: ${providerMessage}`);
    }
    const payload = (await response.json()) as GeminiResponse;
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const functionCall = parts.find((part) => part.functionCall)?.functionCall;

    if (!functionCall) {
      const text = parts.find((part) => typeof part.text === "string")?.text;
      if (!text) throw new Error("Mentor returned an empty response.");
      return parseSafeRecruiterJson(text, boundedMessages);
    }

    if (toolRounds >= MAX_TOOL_ROUNDS) {
      throw new Error("Mentor requested too many tool calls.");
    }

    const toolName = toolNameSchema(functionCall.name);
    const toolArguments = parseMentorToolArguments(toolName, functionCall.args);
    if (toolName === "complete_learning_task" && !hasExplicitCompletionIntent(boundedMessages)) {
      return normalizeMentorResponse({
        message: "I think you may have finished a task. Do you want me to mark it complete?",
        suggestedActions: [],
        referencedSkills: [],
        referencedEvidence: [],
      });
    }
    if (toolName === "create_learning_task" && !hasExplicitCreationIntent(boundedMessages)) {
      return normalizeMentorResponse({
        message:
          "I can suggest a learning task, but I need a clear request to create it before I add anything.",
        suggestedActions: [],
        referencedSkills: [],
        referencedEvidence: [],
      });
    }
    const toolResult = await executeTool(toolName, toolArguments);
    if (
      toolName === "complete_learning_task" &&
      toolResult.tool === "complete_learning_task" &&
      !toolResult.completed
    ) {
      return completionFailureResponse(toolResult);
    }
    const modelParts = parts.filter((part) => part.functionCall || part.text);
    contents.push({ role: "model", parts: modelParts });
    contents.push({
      role: "user",
      parts: [{ functionResponse: { name: toolName, response: toolResult } }],
    });
    toolRounds += 1;
  }
}

async function callLovableMentor(
  recentMessages: MentorMessage[],
  context: MentorContext,
  parentSignal?: AbortSignal,
): Promise<MentorResponse> {
  const apiKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (!apiKey) {
    throw new Error("Lovable AI fallback is not configured.");
  }

  const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": apiKey,
      "X-Lovable-AIG-SDK": "fetch",
    },
    signal: providerSignal(parentSignal),
    body: JSON.stringify({
      model: "google/gemini-3.7-flash",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify(buildMentorPromptPayload(context, recentMessages)),
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "mentor_response",
          strict: true,
          schema: RESPONSE_SCHEMA,
        },
      },
      max_tokens: 450,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Lovable AI HTTP ${response.status}: ${body.slice(0, 500)}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = payload.choices?.[0]?.message?.content;
  if (!text) throw new Error("Lovable AI returned an empty mentor response.");
  return parseSafeRecruiterJson(text, recentMessages);
}

async function callOpenAICompatibleMentor(
  recentMessages: MentorMessage[],
  context: MentorContext,
  parentSignal?: AbortSignal,
): Promise<MentorResponse> {
  const groqModels = [
    process.env["GROQ_MODEL"]?.trim(),
    "openai/gpt-oss-120b",
    "llama-3.1-8b-instant",
    "llama-3.3-70b-versatile",
  ].filter((model): model is string => Boolean(model));

  const providers = [
    {
      name: "Groq",
      apiKey: process.env["GROQ_API_KEY"]?.trim(),
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      models: [...new Set(groqModels)],
    },
    {
      name: "OpenAI",
      apiKey: process.env["OPENAI_API_KEY"]?.trim(),
      endpoint: "https://api.openai.com/v1/chat/completions",
      models: ["gpt-4o-mini"],
    },
  ].filter((provider) => provider.apiKey);

  const boundedMessages = boundedMentorMessages(recentMessages);
  let lastError: unknown;
  const send = (provider: (typeof providers)[number], model: string, strictJson: boolean) =>
    fetch(provider.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      },
      signal: providerSignal(parentSignal),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify(buildMentorPromptPayload(context, boundedMessages)),
          },
        ],
        ...(strictJson ? { response_format: { type: "json_object" } } : {}),
        max_tokens: 450,
      }),
    });

  for (const provider of providers) {
    for (const model of provider.models) {
      try {
        let response = await send(provider, model, true);

        // Some models reject strict JSON mode. Ask again in plain text before moving on.
        if (response.status === 400) {
          const rejected = await response.text();
          console.error(
            `[mentor] ${provider.name} rejected JSON mode for ${model}: ${rejected.slice(0, 200)}`,
          );
          response = await send(provider, model, false);
        }

        if (!response.ok) {
          const body = await response.text();
          lastError = new Error(`${provider.name} HTTP ${response.status}: ${body.slice(0, 500)}`);
          console.error(`[mentor] ${provider.name} backup failed with ${model}`, lastError);
          // A retired model name, or a model that will not follow the schema, is worth
          // skipping; other errors stop this provider.
          if (response.status === 404 || response.status === 400) continue;
          break;
        }

        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = payload.choices?.[0]?.message?.content;
        if (!text) {
          lastError = new Error(`${provider.name} returned an empty mentor response.`);
          break;
        }
        return parseSafeRecruiterJson(text, boundedMessages);
      } catch (error) {
        lastError = error;
        console.error(`[mentor] ${provider.name} backup failed with ${model}`, error);
      }
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new GeminiOverloadError();
}

export async function callMentorWithFallback(
  recentMessages: MentorMessage[],
  context: MentorContext,
  executeTool: MentorToolExecutor = executeMentorTool,
  parentSignal?: AbortSignal,
): Promise<MentorResponse> {
  const boundedMessages = boundedMentorMessages(recentMessages);
  let primaryTimedOut = false;
  try {
    return await withResilience(
      { key: "ai:mentor:gemini", timeoutMs: AI_GENERATION_TIMEOUT_MS },
      (signal) =>
        callGemini(boundedMessages, context, executeTool, combineSignals(parentSignal, signal)),
    );
  } catch (geminiError) {
    console.error("[mentor] Gemini response failed", geminiError);
    primaryTimedOut = isProviderTimeout(geminiError);
    if (
      geminiError instanceof GeminiOverloadError ||
      geminiError instanceof CircuitOpenError ||
      primaryTimedOut
    ) {
      const hasOpenAICompatibleBackup =
        process.env["GROQ_API_KEY"]?.trim() || process.env["OPENAI_API_KEY"]?.trim();
      if (hasOpenAICompatibleBackup) {
        try {
          return await withResilience(
            { key: "ai:mentor:backup", timeoutMs: AI_GENERATION_TIMEOUT_MS },
            (signal) =>
              callOpenAICompatibleMentor(
                boundedMessages,
                context,
                combineSignals(parentSignal, signal),
              ),
          );
        } catch (backupError) {
          console.error("[mentor] OpenAI-compatible backup failed", backupError);
          if (primaryTimedOut || isProviderTimeout(backupError)) {
            return normalizeMentorResponse({
              message: deterministicMentorFallback(boundedMessages),
            });
          }
          if (!process.env["LOVABLE_API_KEY"]?.trim()) throw backupError;
        }
      }
    }

    if (!process.env["LOVABLE_API_KEY"]?.trim()) {
      if (primaryTimedOut) {
        return normalizeMentorResponse({
          message: deterministicMentorFallback(boundedMessages),
        });
      }
      throw geminiError;
    }

    try {
      return await withResilience(
        { key: "ai:mentor:lovable", timeoutMs: AI_GENERATION_TIMEOUT_MS },
        (signal) =>
          callLovableMentor(boundedMessages, context, combineSignals(parentSignal, signal)),
      );
    } catch (lovableError) {
      console.error("[mentor] Lovable fallback failed", lovableError);
      if (primaryTimedOut || isProviderTimeout(lovableError)) {
        return normalizeMentorResponse({
          message: deterministicMentorFallback(boundedMessages),
        });
      }
      const details = lovableError instanceof Error ? lovableError.message : String(lovableError);
      throw new Error(
        `The mentor could not respond right now. ${details} Your message was saved; please try again.`,
      );
    }
  }

  function isProviderTimeout(error: unknown): boolean {
    return (
      error instanceof UpstreamTimeoutError ||
      error instanceof CircuitOpenError ||
      (error !== null &&
        typeof error === "object" &&
        "name" in error &&
        (error.name === "TimeoutError" || error.name === "AbortError"))
    );
  }
}

function combineSignals(parent: AbortSignal | undefined, timeout: AbortSignal): AbortSignal {
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

export const askMentor = createServerFn({ method: "POST" })
  .validator((input: unknown) => MentorInput.parse(input))
  .handler(async ({ data, context: authContext }) => {
    const { supabase, userId } = authContext;
    const limited = enforceServerFunctionRateLimit(userId, "ai");
    if (limited) return limited;

    const mentorData = await withResilience(
      {
        key: "supabase:mentor-context",
        timeoutMs: 5000,
        fallback: (error) => {
          console.error("[mentor] Could not load mentor context.", error);
          return null;
        },
      },
      (signal) => loadAuthenticatedMentorContext(supabase, userId, signal),
    );
    if (!mentorData) {
      return normalizeMentorResponse({
        message:
          "Your learning context is temporarily unavailable. Please try asking the mentor again in a moment.",
      });
    }

    const conversation = await withResilience(
      {
        key: "supabase:mentor-conversation",
        timeoutMs: 5000,
        fallback: (error) => {
          console.error("[mentor] Could not load or save the conversation.", error);
          return null;
        },
      },
      async (signal) => {
        const conversationId = await getOrCreateOwnedConversation(
          supabase,
          mentorData.studentId,
          signal,
        );
        await persistMentorMessage(
          supabase,
          mentorData.studentId,
          conversationId,
          { role: "user", content: data.userMessage },
          data.requestId,
          signal,
        );
        const history = await loadOwnedConversationHistory(
          supabase,
          mentorData.studentId,
          conversationId,
          signal,
        );
        return { conversationId, history };
      },
    );
    if (!conversation) {
      return normalizeMentorResponse({
        message:
          "Your message could not be saved because the mentor service is temporarily unavailable. Please try again.",
      });
    }

    const response = await withResilience(
      {
        key: "ai:mentor-generation",
        timeoutMs: AI_GENERATION_TIMEOUT_MS,
        fallback: (error) => {
          console.error("[mentor] AI providers are temporarily unavailable.", error);
          return normalizeMentorResponse({
            message: deterministicMentorFallback(conversation.history),
          });
        },
      },
      (signal) =>
        callMentorWithFallback(
          conversation.history,
          mentorData.context,
          (toolName, args) => executeMentorTool(toolName, args, supabase, mentorData.studentId),
          signal,
        ),
    );

    const saved = await withResilience(
      {
        key: "supabase:mentor-save-reply",
        timeoutMs: 5000,
        fallback: (error) => {
          console.error("[mentor] Could not save the assistant reply.", error);
          return false;
        },
      },
      async (signal) => {
        await persistMentorMessage(
          supabase,
          mentorData.studentId,
          conversation.conversationId,
          { role: "assistant", content: response.message },
          data.requestId,
          signal,
        );
        return true;
      },
    );
    return saved
      ? response
      : {
          ...response,
          message: `${response.message}\n\nThis reply could not be saved to your conversation history.`,
        };
  });
