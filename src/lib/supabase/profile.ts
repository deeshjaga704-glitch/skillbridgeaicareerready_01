import { supabase } from "./supabase";
import { getAuthenticatedSession } from "./auth";
import type { Json } from "@/integrations/supabase/types";
import type {
  Skill,
  Student,
  VerificationRecord,
  VerificationLayers,
  VerificationLayerResult,
} from "../skillbridge-store";
import {
  cacheLocalPublicPassportContext,
  getActiveUserId,
  getLocalPublicPassportSlug,
  getOrCreateLocalPublicPassportSlug,
  getRecords,
  getSkills,
  getSmoothedScore,
  getStudent,
  isValidStudentAvatarDataUrl,
  addClaimedSkills,
  removeResumeSkills,
  saveSkills,
  saveLocalPublicPassportSlug,
  saveStudent,
  setActiveUserId,
} from "../skillbridge-store";

export type PublicProofPassport = {
  name: string;
  targetRole: string | null;
  records: VerificationRecord[];
  readinessScore?: number;
};

export type PublicMentorSignoff = {
  studentName: string;
  skillName: string;
  projectSummary: string;
  mentorName: string | null;
  mentorEmail: string | null;
  confirmed: boolean;
  confirmedAt: string | null;
  attribution: string | null;
};

function jsonObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

function jsonString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

const MAX_AUTH_METADATA_LENGTH = 4_096;
const MAX_AUTH_METADATA_VALUE_LENGTH = 512;

function isBase64DataUrl(value: string): boolean {
  return /^data:[^,]*;base64,/i.test(value);
}

function compactAuthMetadata(
  existing: Record<string, unknown>,
  updates: Record<string, unknown> = {},
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const updatedKeys = new Set(Object.keys(updates));
  const entries = [
    ...Object.entries(updates),
    ...Object.entries(existing).filter(([key]) => !updatedKeys.has(key)),
  ];
  let length = 2;

  for (const [key, value] of entries) {
    if (!key || key.length > 100 || key === "avatar_url" || key === "avatarUrl") continue;
    let safeValue: string | number | boolean | null;
    if (typeof value === "string") {
      if (isBase64DataUrl(value)) continue;
      if (value.length > MAX_AUTH_METADATA_VALUE_LENGTH) continue;
      safeValue = value;
    } else if (
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      safeValue = value;
    } else {
      continue;
    }

    const entryLength = JSON.stringify(key).length + JSON.stringify(safeValue).length + 2;
    if (length + entryLength > MAX_AUTH_METADATA_LENGTH) continue;
    result[key] = safeValue;
    length += entryLength;
  }

  result.avatar_url = null;
  result.avatarUrl = null;
  return result;
}

function jsonNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseVerificationLayers(value: unknown): VerificationLayers {
  const object = jsonObject(value);
  if (!object) return {};
  const layers: VerificationLayers = {};
  for (const key of ["layer1_artifact", "layer2_assessment", "layer3_scenario"] as const) {
    const layer = jsonObject(object[key]);
    if (!layer) continue;
    const result: VerificationLayerResult = {
      completed: layer.completed === true,
      passed: layer.passed === true,
      score: jsonNumber(layer.score) ?? undefined,
      completedAt: jsonString(layer.completedAt) ?? undefined,
      summary: jsonString(layer.summary) ?? undefined,
      skipped: layer.skipped === true,
      avgSecondsPerQuestion: jsonNumber(layer.avgSecondsPerQuestion) ?? undefined,
      followUpPassed: layer.followUpPassed === true ? true : undefined,
      followUpSummary: jsonString(layer.followUpSummary) ?? undefined,
    };
    layers[key] = result;
  }
  return layers;
}

function parseVerificationSignals(value: unknown): VerificationRecord["signals"] {
  if (!Array.isArray(value)) return [];
  const signalTypes = new Set([
    "commit_pattern",
    "originality_check",
    "style_consistency",
    "graded_project",
    "live_check",
    "instructor_signoff",
    "tests",
    "documentation",
    "quality",
    "relevance",
    "evidence_source",
  ]);
  const outcomes = new Set(["pass", "warn", "fail", "pending"]);

  return value.flatMap((item) => {
    const signal = jsonObject(item);
    if (!signal || typeof signal.type !== "string" || !signalTypes.has(signal.type)) return [];
    const strength = jsonNumber(signal.strength);
    return [
      {
        type: signal.type as VerificationRecord["signals"][number]["type"],
        label: jsonString(signal.label) ?? "Verification signal",
        outcome:
          typeof signal.outcome === "string" && outcomes.has(signal.outcome)
            ? (signal.outcome as VerificationRecord["signals"][number]["outcome"])
            : "pending",
        strength: strength === null ? 0 : Math.min(1, Math.max(0, strength)),
        detail: jsonString(signal.detail) ?? "",
      },
    ];
  });
}

function normalizeVerificationAnalysis(value: unknown): VerificationRecord["analysis"] | undefined {
  const object = jsonObject(value);
  if (!object) return undefined;

  const dimensions = Array.isArray(object.dimensions)
    ? object.dimensions.flatMap((item) => {
        const dimension = jsonObject(item);
        if (!dimension || typeof dimension.dimension !== "string") return [];
        return [
          {
            dimension: dimension.dimension,
            score: jsonNumber(dimension.score) ?? 0,
            note: jsonString(dimension.note) ?? "",
          },
        ];
      })
    : [];
  const factsObject = jsonObject(object.facts);
  const facts = Object.fromEntries(
    Object.entries(factsObject ?? {}).map(([key, entries]) => [
      key,
      Array.isArray(entries)
        ? entries.filter((entry): entry is string => typeof entry === "string")
        : [],
    ]),
  );
  const integrityStatus =
    object.integrityStatus === "focus_warning" || object.integrityStatus === "flagged"
      ? object.integrityStatus
      : "verified_clean";
  const layers = parseVerificationLayers(object.layers);
  const repo = jsonObject(object.repo) ?? undefined;
  const repoContext = jsonObject(object.repoContextSignals);
  const submission = jsonObject(object.submission);
  const uploadedFile = jsonObject(submission?.uploadedFile);
  const oralResponses = Array.isArray(submission?.oralDefenseResponses)
    ? submission.oralDefenseResponses.filter(
        (response): response is string => typeof response === "string",
      )
    : undefined;

  return {
    source: object.source === "github" ? "github" : "text",
    overall: jsonNumber(object.overall) ?? 0,
    ...(repo ? { repo } : {}),
    dimensions,
    facts,
    warnings: Array.isArray(object.warnings)
      ? object.warnings.filter((warning): warning is string => typeof warning === "string")
      : [],
    ...(Object.keys(layers).length > 0 ? { layers } : {}),
    ...(repoContext
      ? {
          repoContextSignals: {
            ...(jsonString(repoContext.projectName)
              ? { projectName: jsonString(repoContext.projectName)! }
              : {}),
            technologies: Array.isArray(repoContext.technologies)
              ? repoContext.technologies.filter(
                  (entry): entry is string => typeof entry === "string",
                )
              : [],
            architectureComponents: Array.isArray(repoContext.architectureComponents)
              ? repoContext.architectureComponents.filter(
                  (entry): entry is string => typeof entry === "string",
                )
              : [],
            files: Array.isArray(repoContext.files)
              ? repoContext.files.filter((entry): entry is string => typeof entry === "string")
              : [],
          },
        }
      : {}),
    integrityStatus,
    tabSwitchCount: Math.max(0, Math.floor(jsonNumber(object.tabSwitchCount) ?? 0)),
    ...(jsonNumber(object.totalAwaySeconds) !== null
      ? { totalAwaySeconds: Math.max(0, Math.floor(jsonNumber(object.totalAwaySeconds)!)) }
      : {}),
    ...(jsonNumber(object.awayDurationMs) !== null
      ? { awayDurationMs: Math.max(0, Math.floor(jsonNumber(object.awayDurationMs)!)) }
      : {}),
    ...(submission
      ? {
          submission: {
            ...(jsonString(submission.liveCodingCode)
              ? { liveCodingCode: jsonString(submission.liveCodingCode)! }
              : {}),
            ...(oralResponses ? { oralDefenseResponses: oralResponses } : {}),
            ...(uploadedFile &&
            jsonString(uploadedFile.name) &&
            jsonString(uploadedFile.type) &&
            jsonNumber(uploadedFile.size) !== null
              ? {
                  uploadedFile: {
                    name: jsonString(uploadedFile.name)!,
                    type: jsonString(uploadedFile.type)!,
                    size: jsonNumber(uploadedFile.size)!,
                    ...(jsonString(uploadedFile.textExcerpt)
                      ? { textExcerpt: jsonString(uploadedFile.textExcerpt)! }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

function withVerificationMetadata(record: VerificationRecord) {
  const analysis = record.analysis ? { ...record.analysis } : null;
  const metadata = {
    ...(record.mentorSignoffToken ? { signoffToken: record.mentorSignoffToken } : {}),
    ...(record.mentorName ? { mentorName: record.mentorName } : {}),
    ...(record.mentorEmail ? { mentorEmail: record.mentorEmail } : {}),
    ...(record.mentorConfirmed !== undefined ? { mentorConfirmed: record.mentorConfirmed } : {}),
    ...(record.mentorConfirmedAt ? { mentorConfirmedAt: record.mentorConfirmedAt } : {}),
    ...(record.mentorAttribution ? { mentorAttribution: record.mentorAttribution } : {}),
  };

  if (!analysis && Object.keys(metadata).length === 0) return null;
  return { ...(analysis ?? {}), ...metadata };
}

function isMissingOptionalColumnError(error: unknown): boolean {
  const object = jsonObject(error);
  const code = jsonString(object?.code);
  const message = [object?.message, object?.details, object?.hint]
    .map(jsonString)
    .filter(Boolean)
    .join(" ");
  return (
    code === "42703" ||
    code === "PGRST204" ||
    /column .* (does not exist|not found)|could not find .* column|schema cache/i.test(message)
  );
}

function parsePublicRecord(value: unknown, studentName: string): VerificationRecord | null {
  const object = jsonObject(value);
  if (!object) return null;
  const method = jsonString(object.method);
  const outcome = jsonString(object.outcome);
  if (
    !method ||
    ![
      "in-platform-project",
      "github-repo",
      "live-coding",
      "oral-walkthrough",
      "instructor-signoff",
      "certificate",
    ].includes(method) ||
    !outcome ||
    !["verified", "partial", "not_verified"].includes(outcome)
  ) {
    return null;
  }
  const analysisObject = jsonObject(object.analysis);
  const integrityStatus = jsonString(analysisObject?.integrityStatus);
  const layers = parseVerificationLayers(analysisObject?.layers);
  const analysis: NonNullable<VerificationRecord["analysis"]> = {
    source: jsonString(analysisObject?.source) === "github" ? "github" : "text",
    overall: jsonNumber(analysisObject?.overall) ?? 0,
    repo: {},
    dimensions: [],
    facts: {},
    warnings: [],
    ...(Object.keys(layers).length > 0 ? { layers } : {}),
    integrityStatus:
      integrityStatus === "focus_warning" || integrityStatus === "flagged"
        ? integrityStatus
        : "verified_clean",
    tabSwitchCount: jsonNumber(analysisObject?.tabSwitchCount) ?? 0,
  };
  return {
    id: jsonString(object.id) ?? "",
    token: "",
    skillId: "",
    skillName: jsonString(object.skillName) ?? "Verified skill",
    studentName,
    method: method as VerificationRecord["method"],
    evidenceSummary: jsonString(object.evidenceSummary) ?? "",
    outcome: outcome as VerificationRecord["outcome"],
    signals: [],
    timestamp: jsonString(object.timestamp) ?? "",
    reason: "",
    mentorConfirmed: object.mentorConfirmed === true,
    analysis,
  };
}

export type OnboardingProfile = {
  name: string;
  educationLevel: string;
  currentJobRole: string;
  bio: string;
  targetRole: string;
};

export type AuthenticatedOnboardingProfile = OnboardingProfile;

type LocalPassportContext = {
  student?: Student | null;
  records?: VerificationRecord[];
};

function localPassportSlug(student?: Student | null): string {
  const savedStudent = student ?? getStudent();
  return getOrCreateLocalPublicPassportSlug(
    savedStudent?.name || "SkillBridge student",
    savedStudent?.email || savedStudent?.createdAt || "",
  );
}

export async function getOrCreatePublicPassportSlug(
  context?: LocalPassportContext,
): Promise<string> {
  let user = null;
  try {
    user = await getAuthenticatedSession();
  } catch (cause) {
    console.warn("Could not restore the session for public passport creation.", cause);
  }

  try {
    cacheLocalPublicPassportContext(context?.student, context?.records);
  } catch (cause) {
    console.warn("Could not cache local proof passport details.", cause);
  }

  if (!user) return localPassportSlug(context?.student);

  try {
    const { data: profile, error: profileError } = await supabase
      .from("student_profiles")
      .select("id, public_passport_slug")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new Error("The student profile is not available for passport sharing.");
    if (profile.public_passport_slug) {
      saveLocalPublicPassportSlug(profile.public_passport_slug);
      return profile.public_passport_slug;
    }

    const slugCandidate = getOrCreateLocalPublicPassportSlug(
      context?.student?.name || getStudent()?.name || "SkillBridge student",
      context?.student?.email || context?.student?.createdAt || "",
    );
    const { data: selectedSlug, error: updateError } = await supabase.rpc(
      "ensure_public_passport_slug",
      { slug_candidate: slugCandidate },
    );
    if (updateError) throw updateError;
    if (typeof selectedSlug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(selectedSlug)) {
      throw new Error("The passport slug RPC returned an invalid slug.");
    }
    saveLocalPublicPassportSlug(selectedSlug);
    return selectedSlug;
  } catch (cause) {
    console.warn("Remote public passport creation failed; using a local share link.", cause);
    return localPassportSlug(context?.student);
  }
}

function localPublicRecord(record: VerificationRecord, studentName: string): VerificationRecord {
  const analysis = record.analysis;
  return {
    id: record.id,
    token: "",
    skillId: "",
    skillName: record.skillName,
    studentName,
    method: record.method,
    evidenceSummary: record.evidenceSummary,
    outcome: "verified",
    signals: [],
    timestamp: record.timestamp,
    reason: "",
    mentorConfirmed: record.mentorConfirmed === true,
    ...(analysis
      ? {
          analysis: {
            source: analysis.source,
            overall: analysis.overall,
            dimensions: [],
            facts: {},
            warnings: [],
            ...(analysis.layers ? { layers: analysis.layers } : {}),
            ...(analysis.integrityStatus ? { integrityStatus: analysis.integrityStatus } : {}),
            ...(analysis.tabSwitchCount !== undefined
              ? { tabSwitchCount: analysis.tabSwitchCount }
              : {}),
          },
        }
      : {}),
  };
}

async function getLocalPublicProofPassportBySlug(
  slug: string,
): Promise<PublicProofPassport | null> {
  if (!getActiveUserId()) {
    try {
      await getAuthenticatedSession();
    } catch (cause) {
      console.warn("Could not restore the session for local passport lookup.", cause);
    }
  }
  if (getLocalPublicPassportSlug() !== slug) return null;

  const records = getRecords().filter((record) => record.outcome === "verified");
  const student = getStudent();
  const name = student?.name || records[0]?.studentName || "SkillBridge student";
  const savedScore = getSmoothedScore();
  return {
    name,
    targetRole: student?.targetRole ?? null,
    records: records.map((record) => localPublicRecord(record, name)),
    ...(savedScore ? { readinessScore: Math.round((savedScore.low + savedScore.high) / 2) } : {}),
  };
}

export async function getPublicProofPassportBySlug(
  slug: string,
): Promise<PublicProofPassport | null> {
  let emptyRemotePassport: PublicProofPassport | null = null;
  try {
    const { data, error } = await supabase.rpc("get_public_proof_passport", {
      passport_slug_input: slug,
    });
    if (error) throw error;
    const result = jsonObject(data);
    const name = jsonString(result?.name);
    if (result && name) {
      const records = Array.isArray(result.records)
        ? result.records
            .map((value) => parsePublicRecord(value, name))
            .filter((record): record is VerificationRecord => record !== null)
        : [];
      const remotePassport = {
        name,
        targetRole: jsonString(result.targetRole),
        records,
      };
      if (records.length > 0) return remotePassport;
      emptyRemotePassport = remotePassport;
    }
  } catch (cause) {
    console.warn("Remote public passport lookup failed; checking the local passport.", cause);
  }

  return (await getLocalPublicProofPassportBySlug(slug)) ?? emptyRemotePassport;
}

export async function getPublicMentorSignoff(token: string): Promise<PublicMentorSignoff | null> {
  const { data, error } = await supabase.rpc("get_public_mentor_signoff", {
    signoff_token_input: token,
  });
  if (error) throw error;
  const result = jsonObject(data);
  if (!result) return null;
  const studentName = jsonString(result.studentName);
  const skillName = jsonString(result.skillName);
  if (!studentName || !skillName) return null;
  return {
    studentName,
    skillName,
    projectSummary: jsonString(result.projectSummary) ?? "",
    mentorName: jsonString(result.mentorName),
    mentorEmail: jsonString(result.mentorEmail),
    confirmed: result.confirmed === true,
    confirmedAt: jsonString(result.confirmedAt),
    attribution: jsonString(result.attribution),
  };
}

export async function confirmPublicMentorSignoff(
  token: string,
): Promise<Pick<PublicMentorSignoff, "confirmed" | "confirmedAt" | "attribution">> {
  const { data, error } = await supabase.rpc("confirm_public_mentor_signoff", {
    signoff_token_input: token,
  });
  if (error) throw error;
  const result = jsonObject(data);
  if (!result || result.confirmed !== true) {
    throw new Error("The mentor sign-off could not be confirmed.");
  }
  return {
    confirmed: true,
    confirmedAt: jsonString(result.confirmedAt),
    attribution: jsonString(result.attribution),
  };
}

export async function saveOnboardingProfile(onboarding: OnboardingProfile) {
  const user = await getAuthenticatedSession();

  if (!user) {
    throw new Error("Please sign in before completing onboarding.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .upsert(
      {
        user_id: user.id,
        name: onboarding.name,
        education_level: onboarding.educationLevel,
        current_job_role: onboarding.currentJobRole,
        bio: onboarding.bio,
      },
      { onConflict: "user_id" },
    )
    .select("id")
    .single();

  if (profileError) {
    throw profileError;
  }

  const goal = {
    student_id: profile.id,
    target_role: onboarding.targetRole,
    status: "active",
  };

  const { data: existingGoals, error: goalLookupError } = await supabase
    .from("career_goals")
    .select("id")
    .eq("student_id", profile.id)
    .limit(1);

  if (goalLookupError) {
    throw goalLookupError;
  }

  if (existingGoals.length > 0) {
    const { error: goalUpdateError } = await supabase
      .from("career_goals")
      .update(goal)
      .eq("id", existingGoals[0].id);

    if (goalUpdateError) {
      throw goalUpdateError;
    }
  } else {
    const { error: goalInsertError } = await supabase.from("career_goals").insert(goal);

    if (goalInsertError) {
      throw goalInsertError;
    }
  }
}

export async function getAuthenticatedProfile(
  existingUser?: Awaited<ReturnType<typeof getAuthenticatedSession>>,
): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getAuthenticatedSession>>>;
  student: Student | null;
}> {
  const user = existingUser ?? (await getAuthenticatedSession());

  if (!user) {
    throw new Error("Please sign in to load your profile.");
  }

  const profileLookup = await supabase
    .from("student_profiles")
    .select("id, name, education_level, current_job_role, bio, avatar_url, visible_to_employers")
    .eq("user_id", user.id)
    .maybeSingle();

  let profile: {
    id: string;
    name: string;
    education_level: string | null;
    current_job_role: string | null;
    bio: string | null;
    avatar_url?: string | null;
    visible_to_employers?: boolean | null;
  } | null = profileLookup.data;

  if (profileLookup.error) {
    if (!isMissingOptionalColumnError(profileLookup.error)) throw profileLookup.error;
    const fallbackLookup = await supabase
      .from("student_profiles")
      .select("id, name, education_level, current_job_role, bio")
      .eq("user_id", user.id)
      .maybeSingle();
    if (fallbackLookup.error) throw fallbackLookup.error;
    profile = fallbackLookup.data;
  }

  const metadata = user.user_metadata ?? {};
  let targetRole: string | null = jsonString(metadata.target_role);
  if (profile) {
    const { data: goal, error: goalError } = await supabase
      .from("career_goals")
      .select("target_role")
      .eq("student_id", profile.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

    if (goalError) {
      throw goalError;
    }

    targetRole = goal?.target_role ?? targetRole;
  }

  const name =
    profile?.name ??
    jsonString(metadata.name) ??
    jsonString(metadata.full_name) ??
    user.email ??
    "";
  const metadataAvatarUrl = jsonString(metadata.avatar_url) ?? jsonString(metadata.avatarUrl);
  const savedAvatarUrl = jsonString(profile?.avatar_url);
  const avatarUrl = isValidStudentAvatarDataUrl(savedAvatarUrl)
    ? savedAvatarUrl
    : metadataAvatarUrl && isValidStudentAvatarDataUrl(metadataAvatarUrl)
      ? metadataAvatarUrl
      : getStudent()?.avatarUrl;
  const student = name
    ? {
        name,
        email: user.email,
        yearOfStudy: profile?.education_level ?? jsonString(metadata.education_level) ?? "",
        targetRole: targetRole ?? profile?.current_job_role ?? jsonString(metadata.role) ?? "",
        bio: profile?.bio ?? jsonString(metadata.bio) ?? "",
        avatarUrl,
        visibleToEmployers: profile?.visible_to_employers !== false,
        preferredLocation: jsonString(metadata.preferred_location) ?? undefined,
        experienceLevel: jsonString(metadata.experience_level) ?? undefined,
        graduationYear: jsonString(metadata.graduation_year) ?? undefined,
        githubUrl: jsonString(metadata.github_url) ?? undefined,
        portfolioUrl: jsonString(metadata.portfolio_url) ?? undefined,
        publicProofVisible:
          typeof metadata.public_proof_visible === "boolean"
            ? metadata.public_proof_visible
            : undefined,
        createdAt: user.created_at,
      }
    : null;

  return {
    user,
    student,
  };
}

export async function ensureOAuthStudentProfile(
  user: NonNullable<Awaited<ReturnType<typeof getAuthenticatedSession>>>,
): Promise<boolean> {
  setActiveUserId(user.id);
  const { data: existingProfile, error: profileLookupError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileLookupError) throw profileLookupError;
  if (existingProfile) return false;

  const metadata = user.user_metadata ?? {};
  const displayName =
    jsonString(metadata.name) ??
    jsonString(metadata.full_name) ??
    jsonString(metadata.given_name) ??
    user.email?.split("@")[0] ??
    "Student";
  const { error } = await supabase.from("student_profiles").insert({
    user_id: user.id,
    name: displayName,
  });

  if (error?.code === "23505") return false;
  if (error) throw error;
  return true;
}

function serializeClaimedSkills(skills: Skill[]): Json {
  const seen = new Set<string>();
  return skills
    .filter((skill) => {
      if (skill.status !== "claimed") return false;
      const key = skill.name.trim().toLocaleLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((skill) => ({
      name: skill.name.trim(),
      category: skill.category ?? null,
      source: skill.source,
    }));
}

function parseClaimedSkills(value: unknown, profileId: string): Skill[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item, index) => {
    const row = jsonObject(item);
    const name = jsonString(row?.name)?.trim();
    const key = name?.toLocaleLowerCase();
    if (!name || !key || seen.has(key)) return [];
    seen.add(key);
    const source = row?.source;
    return [
      {
        id: `${profileId}:claimed:${key}:${index}`,
        name,
        status: "claimed" as const,
        source:
          source === "manual" || source === "project" || source === "resume" ? source : "resume",
        category: jsonString(row?.category) ?? undefined,
      },
    ];
  });
}

function mergeAuthenticatedSkills(remoteSkills: Skill[], localSkills: Skill[]): Skill[] {
  const statusPriority: Record<Skill["status"], number> = {
    claimed: 0,
    "needs-evidence": 1,
    "in-review": 2,
    verified: 3,
  };
  const localByName = new Map(localSkills.map((skill) => [skill.name.trim().toLowerCase(), skill]));
  const merged = new Map<string, Skill>();
  const addPreferred = (skill: Skill) => {
    const key = skill.name.trim().toLowerCase();
    if (!key) return;
    const current = merged.get(key);
    if (!current || statusPriority[skill.status] > statusPriority[current.status]) {
      merged.set(key, skill);
    }
  };

  for (const remoteSkill of remoteSkills) {
    const localSkill = localByName.get(remoteSkill.name.trim().toLowerCase());
    addPreferred(
      localSkill && statusPriority[localSkill.status] > statusPriority[remoteSkill.status]
        ? localSkill
        : remoteSkill,
    );
  }
  for (const localSkill of localSkills) addPreferred(localSkill);
  return [...merged.values()];
}

async function persistClaimedSkillsForUser(userId: string, skills: Skill[]): Promise<void> {
  let { data: profile, error } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;

  if (!profile) {
    const user = await getAuthenticatedSession();
    if (!user || user.id !== userId) {
      throw new Error("Please sign in again before saving claimed skills.");
    }
    await ensureOAuthStudentProfile(user);
    const lookup = await supabase
      .from("student_profiles")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    profile = lookup.data;
    error = lookup.error;
    if (error) throw error;
  }
  if (!profile) throw new Error("Your student profile could not be found.");

  const { error: updateError } = await supabase
    .from("student_profiles")
    .update({ claimed_skills: serializeClaimedSkills(skills) })
    .eq("id", profile.id);
  if (updateError) throw updateError;
}

export async function saveAuthenticatedStudentProfile(
  student: Student,
  claimedSkills?: Skill[],
): Promise<void> {
  const user = await getAuthenticatedSession();
  if (user) setActiveUserId(user.id);
  saveStudent(student);
  if (claimedSkills) saveSkills(claimedSkills);
  if (!user) return;

  const { data: existingProfile, error: profileLookupError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileLookupError) throw profileLookupError;

  let profileId = existingProfile?.id;
  const profileValues = {
    name: student.name,
    education_level: student.yearOfStudy || null,
    bio: student.bio ?? null,
    ...(claimedSkills ? { claimed_skills: serializeClaimedSkills(claimedSkills) } : {}),
  };
  const optionalValues = {
    avatar_url: student.avatarUrl ?? null,
    visible_to_employers: student.visibleToEmployers !== false,
  };
  if (profileId) {
    const { error } = await supabase
      .from("student_profiles")
      .update({ ...profileValues, ...optionalValues })
      .eq("id", profileId);
    if (error) {
      if (!isMissingOptionalColumnError(error)) throw error;
      const { error: retryError } = await supabase
        .from("student_profiles")
        .update(profileValues)
        .eq("id", profileId);
      if (retryError) throw retryError;
    }
  } else {
    const insertValues = {
      user_id: user.id,
      ...profileValues,
      ...optionalValues,
      current_job_role: student.targetRole || null,
    };
    const { data, error } = await supabase
      .from("student_profiles")
      .insert(insertValues)
      .select("id")
      .single();
    if (error) {
      if (!isMissingOptionalColumnError(error)) throw error;
      const { data: retryData, error: retryError } = await supabase
        .from("student_profiles")
        .insert({
          user_id: user.id,
          ...profileValues,
          current_job_role: student.targetRole || null,
        })
        .select("id")
        .single();
      if (retryError) throw retryError;
      profileId = retryData.id;
    } else {
      profileId = data.id;
    }
  }

  if (student.targetRole || profileId) {
    const { data: goals, error: goalLookupError } = await supabase
      .from("career_goals")
      .select("id")
      .eq("student_id", profileId)
      .eq("status", "active")
      .limit(1);
    if (goalLookupError) throw goalLookupError;

    if (goals.length > 0) {
      const { error } = await supabase
        .from("career_goals")
        .update({ target_role: student.targetRole })
        .eq("id", goals[0].id);
      if (error) throw error;
    } else if (student.targetRole) {
      const { error } = await supabase.from("career_goals").insert({
        student_id: profileId,
        target_role: student.targetRole,
        status: "active",
      });
      if (error) throw error;
    }
  }

  const { error: metadataError } = await supabase.auth.updateUser({
    data: compactAuthMetadata(user.user_metadata ?? {}, {
      name: student.name,
      full_name: student.name,
      role: student.targetRole,
      target_role: student.targetRole,
      bio: student.bio ?? "",
      education_level: student.yearOfStudy,
      preferred_location: student.preferredLocation ?? "",
      experience_level: student.experienceLevel ?? "",
      graduation_year: student.graduationYear ?? "",
      github_url: student.githubUrl ?? "",
      portfolio_url: student.portfolioUrl ?? "",
      public_proof_visible: student.publicProofVisible ?? false,
    }),
  });
  if (metadataError) throw metadataError;
}

export async function saveAuthenticatedClaimedSkills(
  items: { name: string; category?: Skill["category"] }[],
): Promise<{ skills: Skill[]; addedCount: number }> {
  const user = await getAuthenticatedSession();
  if (!user) {
    const existingSkills = getSkills();
    const existingIds = new Set(existingSkills.map((skill) => skill.id));
    const skills = addClaimedSkills(items, "resume");
    return {
      skills,
      addedCount: skills.filter((skill) => skill.status === "claimed" && !existingIds.has(skill.id))
        .length,
    };
  }
  setActiveUserId(user.id);
  await ensureOAuthStudentProfile(user);

  const remoteSkills = await getAuthenticatedSkillProgress();
  const existingSkills = mergeAuthenticatedSkills(remoteSkills, getSkills());
  saveSkills(existingSkills);
  const existingIds = new Set(existingSkills.map((skill) => skill.id));
  const skills = addClaimedSkills(items, "resume");
  const addedCount = skills.filter(
    (skill) => skill.status === "claimed" && !existingIds.has(skill.id),
  ).length;

  await persistClaimedSkillsForUser(user.id, skills);
  return { skills, addedCount };
}

export async function removeAuthenticatedResumeClaims(): Promise<Skill[]> {
  const user = await getAuthenticatedSession();
  if (!user) return removeResumeSkills();

  setActiveUserId(user.id);
  await ensureOAuthStudentProfile(user);
  const remoteSkills = await getAuthenticatedSkillProgress();
  saveSkills(mergeAuthenticatedSkills(remoteSkills, getSkills()));
  const skills = removeResumeSkills();
  await persistClaimedSkillsForUser(user.id, skills);
  return skills;
}

type SkillProgressRow = {
  skill_name: string;
  category: string | null;
  proficiency: number | null;
  target_proficiency: number | null;
  evidence_count: number | null;
  last_practiced_at: string | null;
};

type VerificationStatusRow = {
  skill_name: string;
  outcome: string;
  timestamp: string;
  analysis?: unknown;
};

export function mapAuthenticatedSkillProgress(
  progressRows: SkillProgressRow[],
  profileId: string,
  verificationRows: VerificationStatusRow[] = [],
): Skill[] {
  const verifiedBySkill = new Map<string, string>();
  const inReviewBySkill = new Map<string, string>();
  for (const row of verificationRows) {
    const skillName = row.skill_name.toLowerCase();
    if (row.outcome === "verified") {
      const previousTimestamp = verifiedBySkill.get(skillName);
      if (!previousTimestamp || Date.parse(row.timestamp) > Date.parse(previousTimestamp)) {
        verifiedBySkill.set(skillName, row.timestamp);
      }
      continue;
    }

    const analysis = jsonObject(row.analysis);
    const repository = jsonObject(analysis?.repo);
    if (analysis?.source === "github" && repository?.proofStatus === "in-review") {
      const previousTimestamp = inReviewBySkill.get(skillName);
      if (!previousTimestamp || Date.parse(row.timestamp) > Date.parse(previousTimestamp)) {
        inReviewBySkill.set(skillName, row.timestamp);
      }
    }
  }

  return progressRows.map((row) => {
    const skillName = row.skill_name.toLowerCase();
    const lastVerifiedAt = verifiedBySkill.get(skillName);
    return {
      id: `${profileId}:${row.skill_name}`,
      name: row.skill_name,
      status: lastVerifiedAt
        ? ("verified" as const)
        : inReviewBySkill.has(skillName)
          ? ("in-review" as const)
          : ("needs-evidence" as const),
      source:
        lastVerifiedAt || inReviewBySkill.has(skillName)
          ? ("project" as const)
          : ("manual" as const),
      category: row.category ?? undefined,
      proficiency: row.proficiency ?? undefined,
      targetProficiency: row.target_proficiency ?? undefined,
      evidenceCount: row.evidence_count ?? undefined,
      lastPracticedAt: row.last_practiced_at ?? undefined,
      lastVerifiedAt,
    };
  });
}

export async function getAuthenticatedSkillProgress(): Promise<Skill[]> {
  const user = await getAuthenticatedSession();

  if (!user) {
    throw new Error("Please sign in to load your skills.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, claimed_skills")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    setActiveUserId(user.id);
    return getSkills();
  }

  const [
    { data: progressRows, error: progressError },
    { data: verificationRows, error: verificationError },
  ] = await Promise.all([
    supabase
      .from("skill_progress")
      .select(
        "skill_name, category, proficiency, target_proficiency, evidence_count, last_practiced_at",
      )
      .eq("student_id", profile.id),
    supabase
      .from("verification_records")
      .select("skill_name, outcome, timestamp, analysis")
      .eq("student_id", profile.id)
      .order("timestamp", { ascending: false }),
  ]);

  if (progressError) {
    throw progressError;
  }
  if (verificationError) {
    throw verificationError;
  }

  const progressSkills = mapAuthenticatedSkillProgress(
    (progressRows ?? []) as SkillProgressRow[],
    profile.id,
    (verificationRows ?? []) as VerificationStatusRow[],
  );
  const progressNames = new Set(progressSkills.map((skill) => skill.name.trim().toLowerCase()));
  const claimedSkills = parseClaimedSkills(profile.claimed_skills, profile.id).filter(
    (skill) => !progressNames.has(skill.name.trim().toLowerCase()),
  );

  setActiveUserId(user.id);
  return mergeAuthenticatedSkills([...progressSkills, ...claimedSkills], getSkills());
}

export async function persistVerifiedSkillProgress(
  skillName: string,
  practicedAt: string,
): Promise<void> {
  const user = await getAuthenticatedSession();

  if (!user) {
    throw new Error("Please sign in to save your verified skill.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    throw new Error("Your student profile could not be found.");
  }

  const { data: progress, error: progressLookupError } = await supabase
    .from("skill_progress")
    .select("evidence_count, last_practiced_at")
    .eq("student_id", profile.id)
    .eq("skill_name", skillName)
    .maybeSingle();

  if (progressLookupError) {
    throw progressLookupError;
  }

  if (!progress) {
    throw new Error(`The skill "${skillName}" is not present in your Supabase skill progress.`);
  }
  if (progress.last_practiced_at === practicedAt) {
    return;
  }

  const { error: updateError } = await supabase
    .from("skill_progress")
    .update({
      evidence_count: (progress.evidence_count ?? 0) + 1,
      last_practiced_at: practicedAt,
      updated_at: new Date().toISOString(),
    })
    .eq("student_id", profile.id)
    .eq("skill_name", skillName);

  if (updateError) {
    throw updateError;
  }
}

export function toVerificationRecordRow(record: VerificationRecord, studentId: string) {
  return {
    id: record.id,
    student_id: studentId,
    skill_name: record.skillName,
    token: record.token,
    method: record.method,
    outcome: record.outcome,
    evidence_summary: record.evidenceSummary,
    evidence_url: record.evidenceUrl ?? null,
    reason: record.reason,
    timestamp: record.timestamp,
    signals: record.signals,
    analysis: withVerificationMetadata(record),
    mentor_signoff_token: record.mentorSignoffToken ?? null,
    mentor_name: record.mentorName ?? null,
    mentor_email: record.mentorEmail ?? null,
    mentor_confirmed: record.mentorConfirmed ?? false,
    mentor_confirmed_at: record.mentorConfirmedAt ?? null,
    mentor_attribution: record.mentorAttribution ?? null,
  };
}

function toCoreVerificationRecordRow(record: VerificationRecord, studentId: string) {
  const row = toVerificationRecordRow(record, studentId);
  return {
    id: row.id,
    student_id: row.student_id,
    skill_name: row.skill_name,
    token: row.token,
    method: row.method,
    outcome: row.outcome,
    evidence_summary: row.evidence_summary,
    evidence_url: row.evidence_url,
    reason: row.reason,
    timestamp: row.timestamp,
    signals: row.signals,
    analysis: row.analysis,
  };
}

export async function persistVerificationRecord(record: VerificationRecord): Promise<void> {
  const user = await getAuthenticatedSession();

  if (!user) {
    throw new Error("Please sign in to save your verification record.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    throw new Error("Your student profile could not be found.");
  }

  const { error: insertError } = await supabase
    .from("verification_records")
    .insert(toVerificationRecordRow(record, profile.id));

  if (insertError) {
    if (!isMissingOptionalColumnError(insertError)) throw insertError;
    console.warn(
      "Optional verification columns are unavailable; retrying with core fields and metadata in analysis.",
      insertError,
    );
    const { error: coreInsertError } = await supabase
      .from("verification_records")
      .insert(toCoreVerificationRecordRow(record, profile.id));
    if (coreInsertError) throw coreInsertError;
  }
}

export async function persistGitHubProofRecords(
  records: VerificationRecord[],
  skills: Skill[],
): Promise<boolean> {
  const user = await getAuthenticatedSession();
  if (!user) return false;
  setActiveUserId(user.id);
  if (records.length === 0 || skills.length === 0) return true;
  const uniqueRecords = [...new Map(records.map((record) => [record.token, record])).values()];
  const uniqueSkills = [
    ...new Map(skills.map((skill) => [skill.name.trim().toLowerCase(), skill])).values(),
  ];

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, claimed_skills")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error("Your student profile could not be found.");

  const tokens = uniqueRecords.map((record) => record.token);
  const { data: existingRecords, error: existingRecordsError } = await supabase
    .from("verification_records")
    .select("token")
    .eq("student_id", profile.id)
    .in("token", tokens);
  if (existingRecordsError) throw existingRecordsError;

  const existingTokens = new Set((existingRecords ?? []).map((record) => record.token));
  const newRecords = uniqueRecords.filter((record) => !existingTokens.has(record.token));
  if (newRecords.length > 0) {
    const { error: insertError } = await supabase
      .from("verification_records")
      .insert(newRecords.map((record) => toVerificationRecordRow(record, profile.id)));
    if (insertError) {
      if (!isMissingOptionalColumnError(insertError)) throw insertError;
      const { error: coreInsertError } = await supabase
        .from("verification_records")
        .insert(newRecords.map((record) => toCoreVerificationRecordRow(record, profile.id)));
      if (coreInsertError) throw coreInsertError;
    }
  }

  const skillNames = uniqueSkills.map((skill) => skill.name.trim()).filter(Boolean);
  const { data: existingSkills, error: existingSkillsError } = await supabase
    .from("skill_progress")
    .select(
      "skill_name, category, proficiency, target_proficiency, evidence_count, last_practiced_at",
    )
    .eq("student_id", profile.id)
    .in("skill_name", skillNames);
  if (existingSkillsError) throw existingSkillsError;

  const existingByName = new Map(
    (existingSkills ?? []).map((skill) => [skill.skill_name.trim().toLowerCase(), skill]),
  );
  const additionsByName = new Map<string, number>();
  for (const record of newRecords) {
    const key = record.skillName.trim().toLowerCase();
    additionsByName.set(key, (additionsByName.get(key) ?? 0) + 1);
  }
  const progressRows = uniqueSkills.map((skill) => {
    const key = skill.name.trim().toLowerCase();
    const existing = existingByName.get(key);
    const skillName = existing?.skill_name ?? skill.name;
    const latestPractice = [existing?.last_practiced_at, skill.lastPracticedAt]
      .filter((date): date is string => Boolean(date))
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    return {
      student_id: profile.id,
      skill_name: skillName,
      category: existing?.category ?? skill.category ?? "technical",
      proficiency: Math.max(existing?.proficiency ?? 0, skill.proficiency ?? 65),
      target_proficiency: existing?.target_proficiency ?? skill.targetProficiency ?? 100,
      evidence_count: (existing?.evidence_count ?? 0) + (additionsByName.get(key) ?? 0),
      last_practiced_at: latestPractice ?? null,
    };
  });
  const { error: progressError } = await supabase
    .from("skill_progress")
    .upsert(progressRows, { onConflict: "student_id,skill_name" });
  if (progressError) throw progressError;

  const importedNames = new Set(skillNames.map((name) => name.toLowerCase()));
  const currentClaims = parseClaimedSkills(profile.claimed_skills, profile.id);
  const remainingClaims = currentClaims.filter(
    (skill) => !importedNames.has(skill.name.trim().toLowerCase()),
  );
  if (remainingClaims.length !== currentClaims.length) {
    const { error: claimUpdateError } = await supabase
      .from("student_profiles")
      .update({ claimed_skills: serializeClaimedSkills(remainingClaims) })
      .eq("id", profile.id);
    if (claimUpdateError) throw claimUpdateError;
  }
  return true;
}

type VerificationRecordRow = {
  id?: string | null;
  student_id?: string | null;
  skill_name?: string | null;
  token?: string | null;
  method?: string | null;
  outcome?: string | null;
  evidence_summary?: string | null;
  evidence_url?: string | null;
  reason?: string | null;
  timestamp?: string | null;
  created_at?: string | null;
  signals?: unknown;
  analysis?: unknown;
  mentor_signoff_token?: string | null;
  mentor_name?: string | null;
  mentor_email?: string | null;
  mentor_confirmed?: boolean | null;
  mentor_confirmed_at?: string | null;
  mentor_attribution?: string | null;
};

const verificationMethods: VerificationRecord["method"][] = [
  "in-platform-project",
  "github-repo",
  "live-coding",
  "oral-walkthrough",
  "instructor-signoff",
  "certificate",
];
const verificationOutcomes: VerificationRecord["outcome"][] = [
  "verified",
  "partial",
  "not_verified",
];

export function fromVerificationRecordRow(
  input: VerificationRecordRow | null | undefined,
  studentName: string,
): VerificationRecord {
  const row = input ?? {};
  const studentId = row.student_id ?? "";
  const skillName = row.skill_name?.trim() || "Unspecified skill";
  const timestamp = row.timestamp || new Date(0).toISOString();
  const id = row.id || `legacy-${studentId}-${skillName}-${timestamp}`;
  const analysis = normalizeVerificationAnalysis(row.analysis);
  const metadata = jsonObject(row.analysis);
  const method = verificationMethods.includes(row.method as VerificationRecord["method"])
    ? (row.method as VerificationRecord["method"])
    : "in-platform-project";
  const outcome = verificationOutcomes.includes(row.outcome as VerificationRecord["outcome"])
    ? (row.outcome as VerificationRecord["outcome"])
    : "not_verified";

  return {
    id,
    token: row.token ?? id,
    skillId: `${studentId}:${skillName}`,
    skillName,
    ...(row.evidence_url ? { evidenceUrl: row.evidence_url } : {}),
    studentName: studentName || "Student",
    method,
    evidenceSummary: row.evidence_summary ?? "",
    outcome,
    signals: parseVerificationSignals(row.signals),
    timestamp,
    reason: row.reason ?? "",
    ...(analysis ? { analysis } : {}),
    ...((row.mentor_signoff_token ?? jsonString(metadata?.signoffToken)) != null
      ? { mentorSignoffToken: row.mentor_signoff_token ?? jsonString(metadata?.signoffToken)! }
      : {}),
    ...((row.mentor_name ?? jsonString(metadata?.mentorName)) != null
      ? { mentorName: row.mentor_name ?? jsonString(metadata?.mentorName)! }
      : {}),
    ...((row.mentor_email ?? jsonString(metadata?.mentorEmail)) != null
      ? { mentorEmail: row.mentor_email ?? jsonString(metadata?.mentorEmail)! }
      : {}),
    mentorConfirmed: row.mentor_confirmed ?? metadata?.mentorConfirmed === true,
    ...((row.mentor_confirmed_at ?? jsonString(metadata?.mentorConfirmedAt)) != null
      ? {
          mentorConfirmedAt: row.mentor_confirmed_at ?? jsonString(metadata?.mentorConfirmedAt)!,
        }
      : {}),
    ...((row.mentor_attribution ?? jsonString(metadata?.mentorAttribution)) != null
      ? {
          mentorAttribution: row.mentor_attribution ?? jsonString(metadata?.mentorAttribution)!,
        }
      : {}),
  };
}

export function latestVerificationRecordsBySkill<
  T extends {
    id?: string | null;
    skill_name?: string | null;
    timestamp?: string | null;
    created_at?: string | null;
  },
>(rows: T[]): T[] {
  const newestBySkill = new Map<string, T>();

  for (const row of rows) {
    const skillKey = (row.skill_name ?? "").toLowerCase();
    const current = newestBySkill.get(skillKey);

    if (!current) {
      newestBySkill.set(skillKey, row);
      continue;
    }

    const currentTs = Date.parse(current.timestamp || "0");
    const nextTs = Date.parse(row.timestamp || "0");

    if (nextTs > currentTs) {
      newestBySkill.set(skillKey, row);
      continue;
    }

    if (nextTs === currentTs) {
      const currentCreatedAt = current.created_at ? Date.parse(current.created_at) : 0;
      const nextCreatedAt = row.created_at ? Date.parse(row.created_at) : 0;

      if (nextCreatedAt > currentCreatedAt) {
        newestBySkill.set(skillKey, row);
        continue;
      }

      if (
        nextCreatedAt === currentCreatedAt &&
        (row.id ?? "").localeCompare(current.id ?? "") > 0
      ) {
        newestBySkill.set(skillKey, row);
      }
    }
  }

  return Array.from(newestBySkill.values());
}

export function mapAuthenticatedVerificationRecords(
  rows: VerificationRecordRow[],
  studentName: string,
): VerificationRecord[] {
  return rows.map((row) => fromVerificationRecordRow(row, studentName));
}

export async function getAuthenticatedVerificationRecords(
  options: { latestOnly?: boolean } = {},
): Promise<VerificationRecord[]> {
  const user = await getAuthenticatedSession();

  if (!user) {
    return [];
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    return [];
  }

  const { data: rows, error: recordError } = await supabase
    .from("verification_records")
    .select(
      "id, student_id, skill_name, token, method, outcome, evidence_summary, evidence_url, reason, timestamp, created_at, signals, analysis",
    )
    .eq("student_id", profile.id)
    .order("timestamp", { ascending: false })
    .order("created_at", { ascending: false });

  if (recordError) {
    throw recordError;
  }

  const recordRows = (rows ?? []) as VerificationRecordRow[];
  return mapAuthenticatedVerificationRecords(
    options.latestOnly === false ? recordRows : latestVerificationRecordsBySkill(recordRows),
    profile.name,
  );
}

export async function getAuthenticatedVerificationRecordCount(): Promise<number> {
  const user = await getAuthenticatedSession();

  if (!user) {
    return 0;
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    return 0;
  }

  const { count, error: recordError } = await supabase
    .from("verification_records")
    .select("id", { count: "exact", head: true })
    .eq("student_id", profile.id);

  if (recordError) {
    throw recordError;
  }

  return count ?? 0;
}

export async function getPublicVerificationRecordByToken(
  token: string,
): Promise<VerificationRecord | null> {
  const signal = AbortSignal.timeout(5000);
  const { data: row, error: recordError } = await supabase
    .from("verification_records")
    .select(
      "id, student_id, skill_name, token, method, outcome, evidence_summary, evidence_url, reason, timestamp, signals, analysis",
    )
    .eq("token", token)
    .abortSignal(signal)
    .maybeSingle();

  if (recordError) {
    throw recordError;
  }

  if (!row) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("name")
    .eq("id", row.student_id)
    .abortSignal(signal)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  return fromVerificationRecordRow(row, profile?.name ?? "Student");
}

export async function getAuthenticatedVerificationRecordByToken(
  token: string,
): Promise<VerificationRecord | null> {
  const user = await getAuthenticatedSession();

  if (!user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (!profile) {
    return null;
  }

  const { data: row, error: recordError } = await supabase
    .from("verification_records")
    .select(
      "id, student_id, skill_name, token, method, outcome, evidence_summary, evidence_url, reason, timestamp, signals, analysis",
    )
    .eq("student_id", profile.id)
    .eq("token", token)
    .maybeSingle();

  if (recordError) {
    throw recordError;
  }

  return row ? fromVerificationRecordRow(row, profile.name) : null;
}

export async function getAuthenticatedOnboardingProfile(): Promise<AuthenticatedOnboardingProfile | null> {
  const user = await getAuthenticatedSession();
  if (!user) throw new Error("Please sign in before completing onboarding.");

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, name, education_level, current_job_role, bio")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) return null;

  const { data: goal, error: goalError } = await supabase
    .from("career_goals")
    .select("target_role")
    .eq("student_id", profile.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (goalError) throw goalError;

  return {
    name: profile.name ?? "",
    educationLevel: profile.education_level ?? "",
    currentJobRole: profile.current_job_role ?? "",
    bio: profile.bio ?? "",
    targetRole: goal?.target_role ?? "",
  };
}
