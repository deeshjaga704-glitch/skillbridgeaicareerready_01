import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { buildSteps, type RoadmapStepDefinition } from "@/lib/roadmap-generator";
import type { Skill } from "@/lib/skillbridge-store";

type ServerSupabaseClient = Awaited<
  ReturnType<(typeof import("@/lib/supabase/server"))["createServerSupabaseClient"]>
>;

type RoadmapRow = {
  id: string;
  student_id: string;
  career_goal_id: string | null;
  title: string;
  description: string | null;
  status: string;
  progress_percentage: number;
  created_at: string;
  updated_at: string;
};

export type PersistedRoadmapStep = {
  id: string;
  appId: string;
  roadmap_id: string;
  title: string;
  description: string | null;
  skill_category: string | null;
  step_order: number;
  status: string;
  progress_percentage: number;
  completed: boolean;
};

export type PersistedRoadmap = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  progressPercentage: number;
  steps: PersistedRoadmapStep[];
};

const InitializeInput = z.object({}).strict();

const UpdateStepInput = z
  .object({
    stepId: z.string().uuid(),
    completed: z.boolean(),
  })
  .strict();

const roadmapInitializationLocks = new Map<string, Promise<void>>();

export function progressFromSteps(steps: Array<{ progress_percentage: number }>): number {
  if (!steps.length) return 0;
  return Math.round(
    steps.reduce((total, step) => total + step.progress_percentage, 0) / steps.length,
  );
}

export async function withRoadmapInitializationLock<T>(
  studentId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = roadmapInitializationLocks.get(studentId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  roadmapInitializationLocks.set(studentId, queued);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (roadmapInitializationLocks.get(studentId) === queued)
      roadmapInitializationLocks.delete(studentId);
  }
}

function roadmapDiagnosticError(stage: string, error: unknown): Error {
  if (!error || typeof error !== "object") return new Error(`[roadmap:${stage}] ${String(error)}`);
  const value = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const metadata = [
    typeof value.code === "string" ? `code=${value.code}` : null,
    typeof value.message === "string" ? `message=${value.message}` : null,
    typeof value.details === "string" ? `details=${value.details}` : null,
    typeof value.hint === "string" ? `hint=${value.hint}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return new Error(`[roadmap:${stage}] ${metadata || "Unknown server error"}`);
}

function toSkillRows(
  rows: Array<Record<string, unknown>>,
  studentId: string,
  verifiedSkillNames: Set<string>,
): Skill[] {
  return rows.map((row) => ({
    id: `${studentId}:${row.skill_name}`,
    name: row.skill_name as string,
    status: verifiedSkillNames.has(String(row.skill_name).toLowerCase())
      ? "verified"
      : "needs-evidence",
    source: verifiedSkillNames.has(String(row.skill_name).toLowerCase()) ? "project" : "manual",
    category: (row.category as string | null) ?? undefined,
    proficiency: (row.proficiency as number | null) ?? undefined,
    targetProficiency: (row.target_proficiency as number | null) ?? undefined,
    evidenceCount: (row.evidence_count as number | null) ?? undefined,
    lastPracticedAt: (row.last_practiced_at as string | null) ?? undefined,
  }));
}

function mapSteps(
  rows: Array<Record<string, unknown>>,
  definitions: RoadmapStepDefinition[],
): PersistedRoadmapStep[] {
  return rows
    .slice()
    .sort((a, b) => Number(a.step_order ?? 0) - Number(b.step_order ?? 0))
    .map((row, index) => ({
      id: row.id as string,
      appId: definitions[index]?.id ?? `step-${index}`,
      roadmap_id: row.roadmap_id as string,
      title: row.title as string,
      description: (row.description as string | null) ?? null,
      skill_category: (row.skill_category as string | null) ?? null,
      step_order: Number(row.step_order ?? index + 1),
      status: row.status as string,
      progress_percentage: Number(row.progress_percentage ?? 0),
      completed: row.status === "completed" || Number(row.progress_percentage ?? 0) >= 100,
    }));
}

function roadmapMatchesDefinitions(
  rows: Array<Record<string, unknown>>,
  definitions: RoadmapStepDefinition[],
): boolean {
  const sortedRows = rows
    .slice()
    .sort((a, b) => Number(a.step_order ?? 0) - Number(b.step_order ?? 0));
  return (
    sortedRows.length === definitions.length &&
    sortedRows.every(
      (row, index) =>
        row.title === definitions[index].title && row.description === definitions[index].detail,
    )
  );
}

export function buildRoadmapStepRows(
  definitions: ReadonlyArray<RoadmapStepDefinition>,
  completedTitles: ReadonlySet<string> = new Set(),
): Array<{
  title: string;
  description: string;
  skill_category: string;
  step_order: number;
  status: string;
  progress_percentage: number;
}> {
  return definitions.map((definition, index) => {
    const completed = definition.auto || completedTitles.has(definition.title);
    const skillCategory =
      definition.id.startsWith("core-") || definition.id.startsWith("helpful-")
        ? definition.id.split("-").slice(1).join("-")
        : "Career foundation";

    return {
      title: definition.title,
      description: definition.detail,
      skill_category: skillCategory,
      step_order: index + 1,
      status: completed ? "completed" : "pending",
      progress_percentage: completed ? 100 : 0,
    };
  });
}

export function shouldRepairRoadmap({
  roadmap,
  goalId,
  existingSteps,
  definitions,
}: {
  roadmap: RoadmapRow | null;
  goalId: string | null;
  existingSteps: Array<Record<string, unknown>>;
  definitions: RoadmapStepDefinition[];
}): boolean {
  if (!roadmap) return false;
  if (roadmap.career_goal_id !== (goalId ?? null)) return true;
  if (existingSteps.length === 0) return true;
  return !roadmapMatchesDefinitions(existingSteps, definitions);
}

export function getRoadmapStatus<T extends { completed?: boolean; id?: string }>(steps: T[]) {
  const nextStep = steps.find((step) => step.completed !== true);
  const hasMilestones = steps.length > 0;
  const isEmpty = !hasMilestones;
  const isComplete = hasMilestones && steps.every((step) => step.completed === true);

  return {
    hasMilestones,
    isEmpty,
    isComplete,
    nextStep: nextStep ?? undefined,
  };
}

export function reconcileRoadmapStepStatuses(
  rows: Array<Record<string, unknown>>,
  definitions: RoadmapStepDefinition[],
): Array<{ id: string; status: string; progress_percentage: number }> {
  const sortedRows = rows
    .slice()
    .sort((a, b) => Number(a.step_order ?? 0) - Number(b.step_order ?? 0));
  let currentAssigned = false;

  return sortedRows.map((row, index) => {
    const definition = definitions[index];
    const isConnectionStep =
      definition?.id === "connect" ||
      String(row.title ?? "").trim().toLowerCase() === "connect your accounts" ||
      Number(row.step_order) === 2;
    const wasCompleted =
      row.status === "completed" || Number(row.progress_percentage ?? 0) >= 100;
    const completed = isConnectionStep
      ? Boolean(definition?.auto)
      : Boolean(definition?.auto) || wasCompleted;
    const status = completed ? "completed" : currentAssigned ? "pending" : "in_progress";
    if (!completed && !currentAssigned) currentAssigned = true;

    return {
      id: String(row.id),
      status,
      progress_percentage: completed ? 100 : 0,
    };
  });
}

async function getContext(supabase: ServerSupabaseClient, userId: string) {
  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, current_job_role")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error("Your student profile could not be found.");

  const [
    { data: goal, error: goalError },
    { data: progress, error: progressError },
    { data: verificationRecords, error: verificationError },
    { data: connections, error: connectionsError },
  ] = await Promise.all([
    supabase
      .from("career_goals")
      .select("id, target_role")
      .eq("student_id", profile.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
    supabase
      .from("skill_progress")
      .select(
        "skill_name, category, proficiency, target_proficiency, evidence_count, last_practiced_at",
      )
      .eq("student_id", profile.id),
    supabase
      .from("verification_records")
      .select("skill_name, outcome")
      .eq("student_id", profile.id)
      .eq("outcome", "verified"),
    supabase
      .from("user_connections")
      .select("provider, connected")
      .eq("user_id", userId),
  ]);
  if (goalError) throw goalError;
  if (progressError) throw progressError;
  if (verificationError) throw verificationError;
  if (connectionsError) throw connectionsError;

  const verifiedSkillNames = new Set(
    ((verificationRecords ?? []) as Array<Record<string, unknown>>).map((row) =>
      String(row.skill_name).toLowerCase(),
    ),
  );

  return {
    profile,
    goal,
    skills: toSkillRows(
      (progress ?? []) as Array<Record<string, unknown>>,
      profile.id,
      verifiedSkillNames,
    ),
    connections: (connections ?? []).map((connection) => ({
      id: String(connection.provider),
      connected: Boolean(connection.connected),
    })),
    studentId: profile.id,
  };
}

async function serializeRoadmap(
  roadmap: RoadmapRow,
  stepRows: Array<Record<string, unknown>>,
  definitions: RoadmapStepDefinition[],
): Promise<PersistedRoadmap> {
  return {
    id: roadmap.id,
    title: roadmap.title,
    description: roadmap.description,
    status: roadmap.status,
    progressPercentage: roadmap.progress_percentage,
    steps: mapSteps(stepRows, definitions),
  };
}

async function findOwnedActiveRoadmap(
  supabase: ServerSupabaseClient,
  studentId: string,
): Promise<RoadmapRow | null> {
  const { data, error } = await supabase
    .from("roadmaps")
    .select(
      "id, student_id, career_goal_id, title, description, status, progress_percentage, created_at, updated_at",
    )
    .eq("student_id", studentId)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as RoadmapRow | null;
}

export async function initializeRoadmapForUser(
  supabase: ServerSupabaseClient,
  userId: string,
): Promise<PersistedRoadmap> {
  const { profile, goal, skills, connections, studentId } = await getContext(supabase, userId);
  return withRoadmapInitializationLock(studentId, async () => {
    const definitions = buildSteps(
      skills,
      goal?.target_role ?? profile.current_job_role ?? undefined,
      connections,
    );

    let roadmap = await findOwnedActiveRoadmap(supabase, studentId);
    const existingRoadmapGoalId = roadmap?.career_goal_id ?? null;
    let existingSteps: Array<Record<string, unknown>> = [];
    if (roadmap) {
      const { data: loadedSteps, error: loadedStepsError } = await supabase
        .from("roadmap_steps")
        .select("id, title, description, skill_category, step_order, status, progress_percentage")
        .eq("roadmap_id", roadmap.id)
        .order("step_order", { ascending: true });
      if (loadedStepsError) throw loadedStepsError;
      existingSteps = (loadedSteps ?? []) as Array<Record<string, unknown>>;
    }

    const roadmapNeedsRepair = shouldRepairRoadmap({
      roadmap,
      goalId: goal?.id ?? null,
      existingSteps,
      definitions,
    });

    if (
      roadmap &&
      roadmapNeedsRepair &&
      (roadmap.career_goal_id !== (goal?.id ?? null) || existingSteps.length > 0)
    ) {
      const { error: retireError } = await supabase
        .from("roadmaps")
        .update({ status: "inactive" })
        .eq("id", roadmap.id)
        .eq("student_id", studentId)
        .eq("status", "active");
      if (retireError) throw retireError;
      roadmap = null;
    }

    if (!roadmap) {
      const completedTitles = new Set<string>(
        existingRoadmapGoalId === (goal?.id ?? null)
          ? existingSteps
              .filter(
                (step) =>
                  step.status === "completed" || Number(step.progress_percentage ?? 0) >= 100,
              )
              .map((step) => String(step.title))
          : [],
      );
      const stepRows = buildRoadmapStepRows(definitions, completedTitles);
      const { data: createdRoadmap, error: createError } = await supabase
        .from("roadmaps")
        .insert({
          student_id: studentId,
          career_goal_id: goal?.id ?? null,
          title: "Your Career Roadmap",
          description: goal?.target_role
            ? `A roadmap toward ${goal.target_role}.`
            : "Your personalized career roadmap.",
          status: "active",
          progress_percentage: progressFromSteps(stepRows),
        })
        .select(
          "id, student_id, career_goal_id, title, description, status, progress_percentage, created_at, updated_at",
        )
        .single();
      if (createError) throw createError;
      const candidateRoadmap = createdRoadmap as RoadmapRow;
      const authoritativeRoadmap = await findOwnedActiveRoadmap(supabase, studentId);
      if (!authoritativeRoadmap)
        throw new Error("The roadmap could not be loaded after creation.");
      roadmap = authoritativeRoadmap;

      if (authoritativeRoadmap.id === candidateRoadmap.id) {
        const { error: stepsError } = await supabase
          .from("roadmap_steps")
          .insert(stepRows.map((step) => ({ ...step, roadmap_id: candidateRoadmap.id })));
        if (stepsError) throw stepsError;
      }
    } else if (existingSteps.length === 0) {
      const activeRoadmap = roadmap;
      if (!activeRoadmap) {
        throw new Error("Roadmap is missing while repairing an empty step list.");
      }
      const stepRows = buildRoadmapStepRows(definitions, new Set<string>());
      const { error: stepsError } = await supabase
        .from("roadmap_steps")
        .insert(stepRows.map((step) => ({ ...step, roadmap_id: activeRoadmap.id })));
      if (stepsError) throw stepsError;
    }

    if (!roadmap) {
      throw new Error("Roadmap could not be loaded after initialization.");
    }

    const { data: steps, error: stepsError } = await supabase
      .from("roadmap_steps")
      .select(
        "id, roadmap_id, title, description, skill_category, step_order, status, progress_percentage",
      )
      .eq("roadmap_id", roadmap.id)
      .order("step_order", { ascending: true });
    if (stepsError) throw stepsError;

    const stepRows = (steps ?? []) as Array<Record<string, unknown>>;
    const statuses = reconcileRoadmapStepStatuses(stepRows, definitions);
    for (const status of statuses) {
      const existing = stepRows.find((step) => String(step.id) === status.id);
      if (
        existing?.status !== status.status ||
        Number(existing?.progress_percentage ?? 0) !== status.progress_percentage
      ) {
        const { error } = await supabase
          .from("roadmap_steps")
          .update({
            status: status.status,
            progress_percentage: status.progress_percentage,
          })
          .eq("id", status.id);
        if (error) throw error;
      }
    }

    const reconciledProgress = progressFromSteps(statuses);
    const { error: roadmapProgressError } = await supabase
      .from("roadmaps")
      .update({ progress_percentage: reconciledProgress })
      .eq("id", roadmap.id)
      .eq("student_id", studentId);
    if (roadmapProgressError) throw roadmapProgressError;

    const reconciledRows = stepRows.map((step) => {
      const status = statuses.find((item) => item.id === String(step.id));
      return status ? { ...step, ...status } : step;
    });
    return serializeRoadmap(roadmap, reconciledRows, definitions);
  });
}

export const loadOrCreateRoadmap = createServerFn({ method: "POST" })
  .validator((input: unknown) => InitializeInput.parse(input))
  .handler(async ({ context }) => initializeRoadmapForUser(context.supabase, context.userId));

export const updateRoadmapStep = createServerFn({ method: "POST" })
  .validator((input: unknown) => UpdateStepInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    try {
      let roadmapContext: Awaited<ReturnType<typeof getContext>>;
      try {
        roadmapContext = await getContext(supabase, userId);
      } catch (error) {
        throw roadmapDiagnosticError("authenticate-context", error);
      }
      const { studentId } = roadmapContext;

      const { data: step, error: stepError } = await supabase
        .from("roadmap_steps")
        .select("id, roadmap_id")
        .eq("id", data.stepId)
        .maybeSingle();
      if (stepError) throw roadmapDiagnosticError("load-step", stepError);
      if (!step) throw new Error("[roadmap:load-step] Roadmap step not found.");

      const { data: ownedRoadmap, error: ownerError } = await supabase
        .from("roadmaps")
        .select("id")
        .eq("id", step.roadmap_id)
        .eq("student_id", studentId)
        .maybeSingle();
      if (ownerError) throw roadmapDiagnosticError("verify-ownership", ownerError);
      if (!ownedRoadmap)
        throw new Error("[roadmap:verify-ownership] Roadmap step does not belong to you.");

      const status = data.completed ? "completed" : "pending";
      const progress = data.completed ? 100 : 0;
      const { data: updatedStep, error: updateError } = await supabase
        .from("roadmap_steps")
        .update({ status, progress_percentage: progress })
        .eq("id", data.stepId)
        .select(
          "id, roadmap_id, title, description, skill_category, step_order, status, progress_percentage",
        )
        .single();
      if (updateError) throw roadmapDiagnosticError("update-step", updateError);

      const { data: allSteps, error: allStepsError } = await supabase
        .from("roadmap_steps")
        .select("progress_percentage")
        .eq("roadmap_id", step.roadmap_id);
      if (allStepsError) throw roadmapDiagnosticError("load-roadmap-progress", allStepsError);
      const { error: roadmapUpdateError } = await supabase
        .from("roadmaps")
        .update({
          progress_percentage: progressFromSteps(
            (allSteps ?? []) as Array<{ progress_percentage: number }>,
          ),
        })
        .eq("id", step.roadmap_id)
        .eq("student_id", studentId);
      if (roadmapUpdateError)
        throw roadmapDiagnosticError("update-roadmap-progress", roadmapUpdateError);
      return updatedStep;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("[roadmap:")) throw error;
      throw roadmapDiagnosticError("unexpected", error);
    }
  });
