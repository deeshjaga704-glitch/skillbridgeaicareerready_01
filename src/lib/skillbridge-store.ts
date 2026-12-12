// Shared mock data + localStorage-backed store for SkillBridge AI prototype.
import type { Json } from "@/integrations/supabase/types";

export type SkillStatus = "verified" | "claimed" | "in-review" | "needs-evidence";

export type SkillCategory = "technical" | "concept" | "tool" | "project";

export type GitHubProofStatus = "verified" | "in-review";

export type GitHubProofRepository = {
  id: number;
  name: string;
  fullName: string;
  htmlUrl: string;
  description: string;
  stars: number;
  updatedAt: string;
  defaultBranch: string;
  languages: Array<{ name: string; bytes: number }>;
  detectedLanguages: string[];
  techStack: string[];
  skills: string[];
  recentCommitCount: number;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  activeDays: number;
  confidenceScore: number;
  proofStatus: GitHubProofStatus;
};

export type Skill = {
  id: string;
  name: string;
  status: SkillStatus;
  source: "resume" | "manual" | "project";
  category?: SkillCategory | string;
  proficiency?: number;
  targetProficiency?: number;
  evidenceCount?: number;
  lastPracticedAt?: string;
  extractedAt?: string; // ISO — when it entered the inventory
  lastVerifiedAt?: string; // ISO
  confidenceLow?: number;
  confidenceHigh?: number;
  verificationMethod?: VerificationMethod;
  verificationRecordId?: string;
};

export type Student = {
  name: string;
  email?: string;
  yearOfStudy: string;
  targetRole: string;
  bio?: string;
  preferredLocation?: string;
  experienceLevel?: string;
  graduationYear?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  avatarUrl?: string;
  visibleToEmployers?: boolean;
  publicProofVisible?: boolean;
  resumeFileName?: string;
  createdAt: string;
};

export const MAX_STUDENT_AVATAR_DATA_URL_LENGTH = 80 * 1024;

export function isValidStudentAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_STUDENT_AVATAR_DATA_URL_LENGTH &&
    /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

export type ReadinessScore = {
  low: number;
  high: number;
  verifiedProjects: number;
};

export type ReadinessFactor = {
  value: number;
  max: number;
};

const STORAGE_KEY = "skillbridge:student:v1";
const SKILLS_KEY = "skillbridge:skills:v1";
const CONN_KEY = "skillbridge:connections:v2";
const ACTIVITY_KEY = "skillbridge:activity:v1";
const RECORDS_KEY = "skillbridge:records:v1";
const APPEALS_KEY = "skillbridge:appeals:v1";
const HISTORY_KEY = "skillbridge:history:v1";
const SCORE_KEY = "skillbridge:score:v1";
const DAILY_PROOF_SPRINT_KEY = "skillbridge:daily-proof-sprint:v1";
const WEEKLY_QUEST_KEY = "skillbridge:weekly-quest:v1";
const PUBLIC_PASSPORT_SLUG_KEY = "skillbridge:public-passport-slug:v1";
const ASSESSMENT_QUESTION_HISTORY_KEY = "skillbridge:assessment-question-history:v1";
const INTERVIEW_CONVERSATION_KEY = "skillbridge:interview-conversation:v1";
const MOCK_INTERVIEW_CONVERSATION_KEY = "skillbridge:mock-interview-conversation:v1";
let activeUserId: string | null = null;
const memoryPassportSlugs = new Map<string, string>();
const storeSnapshotCache = new Map<string, { raw: string | null; value: unknown }>();

export function setActiveUserId(userId: string | null) {
  const nextUserId = userId && userId.trim() ? userId : null;
  if (activeUserId !== nextUserId) storeSnapshotCache.clear();
  activeUserId = nextUserId;
}

export function getActiveUserId(): string | null {
  return activeUserId;
}

function storageKey(key: string, userId: string | null = activeUserId) {
  return userId ? `skillbridge:user:${userId}:${key}` : key;
}

function cacheKey(resolvedKey: string, variant = ""): string {
  return variant ? `${resolvedKey}\u0000${variant}` : resolvedKey;
}

function invalidateStoreSnapshot(resolvedKey: string): void {
  for (const key of storeSnapshotCache.keys()) {
    if (key === resolvedKey || key.startsWith(`${resolvedKey}\u0000`)) {
      storeSnapshotCache.delete(key);
    }
  }
}

function readCachedJson<T>(
  key: string,
  fallback: T,
  parse: (raw: string) => T = (raw) => JSON.parse(raw) as T,
  variant = "",
  userId: string | null = activeUserId,
): T {
  if (typeof window === "undefined") return fallback;
  const resolvedKey = storageKey(key, userId);
  const snapshotKey = cacheKey(resolvedKey, variant);
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(resolvedKey);
  } catch {
    return fallback;
  }

  const cached = storeSnapshotCache.get(snapshotKey);
  if (cached?.raw === raw) return cached.value as T;

  if (raw === null) {
    storeSnapshotCache.set(snapshotKey, { raw, value: fallback });
    return fallback;
  }

  try {
    const value = parse(raw);
    storeSnapshotCache.set(snapshotKey, { raw, value });
    return value;
  } catch {
    storeSnapshotCache.set(snapshotKey, { raw, value: fallback });
    return fallback;
  }
}

function writeCachedJson<T>(
  key: string,
  value: T,
  variant = "",
  userId: string | null = activeUserId,
): void {
  const resolvedKey = storageKey(key, userId);
  const raw = JSON.stringify(value);
  localStorage.setItem(resolvedKey, raw);
  invalidateStoreSnapshot(resolvedKey);
  storeSnapshotCache.set(cacheKey(resolvedKey, variant), { raw, value });
}

function removeCachedStorageValue(key: string): void {
  const resolvedKey = storageKey(key);
  localStorage.removeItem(resolvedKey);
  invalidateStoreSnapshot(resolvedKey);
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null) {
      storeSnapshotCache.clear();
    } else {
      invalidateStoreSnapshot(event.key);
    }
  });
}

function loadConversationStorage(key: string): unknown | null {
  if (typeof window === "undefined") return null;
  const resolvedKey = storageKey(key);
  try {
    const raw = window.localStorage.getItem(resolvedKey);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch (cause) {
      console.warn("A saved interview conversation was malformed and has been cleared.", cause);
      window.localStorage.removeItem(resolvedKey);
      return null;
    }
  } catch (cause) {
    console.warn("The saved interview conversation could not be loaded.", cause);
    return null;
  }
}

function saveConversationStorage(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(key), JSON.stringify(value));
  } catch (cause) {
    console.warn("The interview conversation could not be persisted.", cause);
  }
}

function clearConversationStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey(key));
  } catch (cause) {
    console.warn("The saved interview conversation could not be cleared.", cause);
  }
}

export function loadInterviewConversation(): unknown | null {
  return loadConversationStorage(INTERVIEW_CONVERSATION_KEY);
}

export function saveInterviewConversation(value: unknown): void {
  saveConversationStorage(INTERVIEW_CONVERSATION_KEY, value);
}

export function clearInterviewConversation(): void {
  clearConversationStorage(INTERVIEW_CONVERSATION_KEY);
}

export function loadMockInterviewConversation(): unknown | null {
  return loadConversationStorage(MOCK_INTERVIEW_CONVERSATION_KEY);
}

export function saveMockInterviewConversation(value: unknown): void {
  saveConversationStorage(MOCK_INTERVIEW_CONVERSATION_KEY, value);
}

export function clearMockInterviewConversation(): void {
  clearConversationStorage(MOCK_INTERVIEW_CONVERSATION_KEY);
}

export type DailyProofSprintState = {
  dailyStreakCount: number;
  activeSprintDays: number;
  lastSprintCompletedDate: string | null;
  weeklyCompletedDates: string[];
  freezeProtectedDates: string[];
  weeklyXp: number;
  streakFreezes: number;
  microChallengeCompletedDates: string[];
  optInTrackLeaderboard: boolean;
};

const EMPTY_DAILY_PROOF_SPRINT_STATE: DailyProofSprintState = {
  dailyStreakCount: 0,
  activeSprintDays: 0,
  lastSprintCompletedDate: null,
  weeklyCompletedDates: [],
  freezeProtectedDates: [],
  weeklyXp: 0,
  streakFreezes: 0,
  microChallengeCompletedDates: [],
  optInTrackLeaderboard: false,
};

export type WeeklyQuestProgress = {
  weekStart: string;
  verifiedSkill: boolean;
  evidenceArtifact: boolean;
  hrDefenseReplies: number;
  bonusAwarded: boolean;
};

export type WeeklyQuestTask = "verifiedSkill" | "evidenceArtifact";

function createWeeklyQuestProgress(weekStart: string): WeeklyQuestProgress {
  return {
    weekStart,
    verifiedSkill: false,
    evidenceArtifact: false,
    hrDefenseReplies: 0,
    bonusAwarded: false,
  };
}

function withWeeklyQuestBonus(progress: WeeklyQuestProgress): WeeklyQuestProgress {
  return {
    ...progress,
    bonusAwarded:
      progress.verifiedSkill && progress.evidenceArtifact && progress.hrDefenseReplies >= 3,
  };
}

export function getDailyProofSprintDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidDailyProofSprintDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}

export function getDailyProofSprintWeekDates(date = getDailyProofSprintDate()): string[] {
  const currentDate = isValidDailyProofSprintDate(date) ? date : getDailyProofSprintDate();
  const monday = new Date(`${currentDate}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const weekDate = new Date(monday);
    weekDate.setUTCDate(monday.getUTCDate() + index);
    return weekDate.toISOString().slice(0, 10);
  });
}

export function getDailyProofSprintState(
  referenceDate = getDailyProofSprintDate(),
): DailyProofSprintState {
  const fallback = { ...EMPTY_DAILY_PROOF_SPRINT_STATE };
  return readCachedJson(
    DAILY_PROOF_SPRINT_KEY,
    fallback,
    (raw) => {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return fallback;

      const value = parsed as Partial<DailyProofSprintState>;
      const currentDate = isValidDailyProofSprintDate(referenceDate)
        ? referenceDate
        : getDailyProofSprintDate();
      const currentWeek = new Set(getDailyProofSprintWeekDates(currentDate));
      const dailyStreakCount =
        typeof value.dailyStreakCount === "number" &&
        Number.isFinite(value.dailyStreakCount) &&
        value.dailyStreakCount > 0
          ? Math.floor(value.dailyStreakCount)
          : 0;
      const activeSprintDays =
        typeof value.activeSprintDays === "number" &&
        Number.isFinite(value.activeSprintDays) &&
        value.activeSprintDays > 0
          ? Math.floor(value.activeSprintDays)
          : dailyStreakCount;
      const lastSprintCompletedDate = isValidDailyProofSprintDate(value.lastSprintCompletedDate)
        ? value.lastSprintCompletedDate
        : null;
      const weeklyCompletedDates = Array.isArray(value.weeklyCompletedDates)
        ? [...new Set(value.weeklyCompletedDates.filter(isValidDailyProofSprintDate))]
            .filter((date) => currentWeek.has(date) && date <= currentDate)
            .sort()
        : [];
      const freezeProtectedDates = Array.isArray(value.freezeProtectedDates)
        ? [...new Set(value.freezeProtectedDates.filter(isValidDailyProofSprintDate))]
            .filter((date) => date <= currentDate)
            .sort()
        : [];
      const microChallengeCompletedDates = Array.isArray(value.microChallengeCompletedDates)
        ? [...new Set(value.microChallengeCompletedDates.filter(isValidDailyProofSprintDate))]
            .filter((date) => currentWeek.has(date) && date <= currentDate)
            .sort()
        : [];
      if (
        lastSprintCompletedDate &&
        currentWeek.has(lastSprintCompletedDate) &&
        lastSprintCompletedDate <= currentDate &&
        !weeklyCompletedDates.includes(lastSprintCompletedDate)
      ) {
        weeklyCompletedDates.push(lastSprintCompletedDate);
        weeklyCompletedDates.sort();
      }
      const streakFreezes =
        typeof value.streakFreezes === "number" &&
        Number.isFinite(value.streakFreezes) &&
        value.streakFreezes > 0
          ? Math.min(2, Math.floor(value.streakFreezes))
          : 0;
      return {
        dailyStreakCount,
        activeSprintDays,
        lastSprintCompletedDate,
        weeklyCompletedDates,
        freezeProtectedDates,
        weeklyXp: weeklyCompletedDates.length * 25 + microChallengeCompletedDates.length * 20,
        streakFreezes,
        microChallengeCompletedDates,
        optInTrackLeaderboard: value.optInTrackLeaderboard === true,
      };
    },
    isValidDailyProofSprintDate(referenceDate) ? referenceDate : getDailyProofSprintDate(),
  );
}

export function completeDailyProofSprint(
  completedDate = getDailyProofSprintDate(),
): DailyProofSprintState {
  if (!isValidDailyProofSprintDate(completedDate)) {
    throw new Error("A valid local calendar date is required to complete the daily proof sprint.");
  }

  const current = getDailyProofSprintState(completedDate);
  if (current.lastSprintCompletedDate === completedDate) return current;

  const parsedDate = new Date(`${completedDate}T00:00:00Z`);
  const lastCompletedDate = current.lastSprintCompletedDate
    ? new Date(`${current.lastSprintCompletedDate}T00:00:00Z`)
    : null;
  const daysSinceLastCompletion = lastCompletedDate
    ? Math.round((parsedDate.getTime() - lastCompletedDate.getTime()) / 86_400_000)
    : null;
  const protectedDate = lastCompletedDate
    ? new Date(lastCompletedDate.getTime() + 86_400_000).toISOString().slice(0, 10)
    : null;
  const usedFreeze =
    current.dailyStreakCount >= 2 &&
    daysSinceLastCompletion === 2 &&
    current.streakFreezes > 0 &&
    protectedDate !== null;
  const dailyStreakCount =
    daysSinceLastCompletion === 1 || usedFreeze ? current.dailyStreakCount + 1 : 1;
  const activeSprintDays = usedFreeze
    ? current.activeSprintDays
    : daysSinceLastCompletion === 1
      ? current.activeSprintDays + 1
      : 1;
  const earnedFreeze =
    !usedFreeze && Math.floor(activeSprintDays / 5) > Math.floor(current.activeSprintDays / 5);
  const streakFreezes = Math.min(
    2,
    current.streakFreezes - (usedFreeze ? 1 : 0) + (earnedFreeze ? 1 : 0),
  );
  const currentWeek = new Set(getDailyProofSprintWeekDates(completedDate));
  const weeklyCompletedDates = [
    ...new Set([
      ...current.weeklyCompletedDates.filter(
        (date) => currentWeek.has(date) && date <= completedDate,
      ),
      completedDate,
    ]),
  ].sort();
  const nextState: DailyProofSprintState = {
    dailyStreakCount,
    activeSprintDays,
    lastSprintCompletedDate: completedDate,
    weeklyCompletedDates,
    freezeProtectedDates:
      usedFreeze && protectedDate
        ? [...new Set([...current.freezeProtectedDates, protectedDate])].sort()
        : current.freezeProtectedDates,
    weeklyXp:
      weeklyCompletedDates.length * 25 +
      current.microChallengeCompletedDates.filter((date) =>
        getDailyProofSprintWeekDates(completedDate).includes(date),
      ).length *
        20,
    streakFreezes,
    microChallengeCompletedDates: current.microChallengeCompletedDates,
    optInTrackLeaderboard: current.optInTrackLeaderboard,
  };
  writeCachedJson(DAILY_PROOF_SPRINT_KEY, nextState, completedDate);
  return nextState;
}

export function completeDailyMicroChallenge(
  completedDate = getDailyProofSprintDate(),
): DailyProofSprintState {
  if (!isValidDailyProofSprintDate(completedDate)) {
    throw new Error("A valid local calendar date is required to complete the micro-challenge.");
  }
  const current = getDailyProofSprintState(completedDate);
  if (current.microChallengeCompletedDates.includes(completedDate)) return current;
  const currentWeek = new Set(getDailyProofSprintWeekDates(completedDate));
  const microChallengeCompletedDates = [
    ...new Set([
      ...current.microChallengeCompletedDates.filter(
        (date) => currentWeek.has(date) && date <= completedDate,
      ),
      completedDate,
    ]),
  ].sort();
  const nextState: DailyProofSprintState = {
    ...current,
    microChallengeCompletedDates,
    weeklyXp: current.weeklyCompletedDates.length * 25 + microChallengeCompletedDates.length * 20,
  };
  writeCachedJson(DAILY_PROOF_SPRINT_KEY, nextState, completedDate);
  return nextState;
}

export function getWeeklyQuestProgress(
  referenceDate = getDailyProofSprintDate(),
  userId: string | null = activeUserId,
): WeeklyQuestProgress {
  const weekStart = getDailyProofSprintWeekDates(referenceDate)[0];
  return readCachedJson<WeeklyQuestProgress>(
    WEEKLY_QUEST_KEY,
    createWeeklyQuestProgress(weekStart),
    (raw) => {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return createWeeklyQuestProgress(weekStart);
      const value = parsed as Partial<WeeklyQuestProgress>;
      if (value.weekStart !== weekStart) return createWeeklyQuestProgress(weekStart);
      return withWeeklyQuestBonus({
        weekStart,
        verifiedSkill: value.verifiedSkill === true,
        evidenceArtifact: value.evidenceArtifact === true,
        hrDefenseReplies:
          typeof value.hrDefenseReplies === "number" && Number.isFinite(value.hrDefenseReplies)
            ? Math.max(0, Math.min(3, Math.floor(value.hrDefenseReplies)))
            : 0,
        bonusAwarded: value.bonusAwarded === true,
      });
    },
    weekStart,
    userId,
  );
}

export function completeWeeklyQuestTask(
  task: WeeklyQuestTask,
  referenceDate = getDailyProofSprintDate(),
  userId: string | null = activeUserId,
): WeeklyQuestProgress {
  const current = getWeeklyQuestProgress(referenceDate, userId);
  const next = withWeeklyQuestBonus({ ...current, [task]: true });
  writeCachedJson(WEEKLY_QUEST_KEY, next, next.weekStart, userId);
  return next;
}

export function recordWeeklyHrDefenseReply(
  referenceDate = getDailyProofSprintDate(),
  userId: string | null = activeUserId,
): WeeklyQuestProgress {
  const current = getWeeklyQuestProgress(referenceDate, userId);
  const next = withWeeklyQuestBonus({
    ...current,
    hrDefenseReplies: Math.min(3, current.hrDefenseReplies + 1),
  });
  writeCachedJson(WEEKLY_QUEST_KEY, next, next.weekStart, userId);
  return next;
}

export function setDailyProofSprintLeaderboardOptIn(
  optInTrackLeaderboard: boolean,
  referenceDate = getDailyProofSprintDate(),
): DailyProofSprintState {
  const current = getDailyProofSprintState(referenceDate);
  const nextState = { ...current, optInTrackLeaderboard };
  if (typeof window !== "undefined") {
    writeCachedJson(DAILY_PROOF_SPRINT_KEY, nextState, referenceDate);
  }
  return nextState;
}

export function createDailyProofSprintCalendarReminder(
  dashboardUrl: string,
  date = new Date(),
): string {
  if (!dashboardUrl.trim()) {
    throw new Error("A dashboard URL is required for the calendar reminder.");
  }
  if (Number.isNaN(date.getTime())) {
    throw new Error("A valid date is required for the calendar reminder.");
  }
  const localDate = getDailyProofSprintDate(date).replace(/-/g, "");
  const timestamp = date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SkillBridge AI//Daily Proof Sprint//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:skillbridge-daily-proof-sprint@skillbridge.ai",
    `DTSTAMP:${timestamp}`,
    `DTSTART:${localDate}T180000`,
    "DURATION:PT3M",
    "RRULE:FREQ=DAILY",
    "SUMMARY:SkillBridge Daily Proof Sprint",
    "DESCRIPTION:Complete your daily 3-minute proof sprint.",
    `URL:${dashboardUrl.trim()}`,
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Complete today's SkillBridge proof sprint.",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return lines.join("\r\n");
}

export type ConnectionId = "github" | "leetcode" | "hackerrank" | "linkedin";
export type ConnectionQuality = "official-api" | "best-effort" | "manual";
export type SyncState = "ok" | "stale" | "unavailable";

export type Connection = {
  id: ConnectionId;
  label: string;
  connected: boolean;
  handle?: string;
  lastSyncedAt?: string;
  note?: string;
  quality: ConnectionQuality;
  syncState?: SyncState;
  metadata?: Json;
};

export const DEFAULT_CONNECTIONS: Connection[] = [
  {
    id: "github",
    label: "GitHub",
    connected: false,
    quality: "official-api",
    note: "Live public API — repos, commits, READMEs.",
  },
  {
    id: "leetcode",
    label: "LeetCode",
    connected: false,
    quality: "best-effort",
    note: "Profile linking only — live imports are not implemented yet.",
  },
  {
    id: "hackerrank",
    label: "HackerRank",
    connected: false,
    quality: "best-effort",
    note: "Profile linking only — live imports are not implemented yet.",
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    connected: false,
    quality: "manual",
    note: "Manual paste — LinkedIn doesn't allow imports.",
  },
];

export function getConnections(): Connection[] {
  return readCachedJson(CONN_KEY, activeUserId ? [] : DEFAULT_CONNECTIONS);
}

async function resolveConnectionUserId(
  supabase: {
    auth?: { getUser: () => Promise<{ data: { user: { id: string } | null }; error: unknown }> };
  },
  requestedUserId: string | null,
): Promise<string | null> {
  if (supabase.auth?.getUser) {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      throw new Error("Could not verify your authenticated session. Please sign in again.");
    }
    if (!data.user) {
      setActiveUserId(null);
      throw new Error("Please sign in to save or load connected accounts.");
    }
    if (requestedUserId && requestedUserId !== data.user.id) {
      throw new Error("The requested connection account does not match the authenticated user.");
    }
    setActiveUserId(data.user.id);
    return data.user.id;
  }

  if (requestedUserId) return requestedUserId;
  return activeUserId;
}

export async function loadConnectionsForAuthenticatedUser(
  userId: string | null = activeUserId,
): Promise<Connection[]> {
  const { supabase } = await import("@/lib/supabase/supabase");
  const effectiveUserId = await resolveConnectionUserId(supabase, userId);
  if (!effectiveUserId) {
    return getConnections();
  }

  const { data, error } = await supabase
    .from("user_connections")
    .select(
      "provider, connected, handle, profile_url, last_synced_at, sync_state, quality, note, metadata",
    )
    .eq("user_id", effectiveUserId)
    .order("provider", { ascending: true });

  if (error) {
    throw new Error(error.message || "Could not load connected accounts from Supabase.");
  }

  const byProvider = new Map(
    (data ?? []).map((row) => {
      const provider = String(row.provider) as ConnectionId;
      const quality = (row.quality ?? "manual") as ConnectionQuality;
      const handle =
        typeof row.handle === "string"
          ? row.handle
          : typeof row.profile_url === "string"
            ? row.profile_url
            : undefined;
      return [
        provider,
        {
          id: provider,
          label: DEFAULT_CONNECTIONS.find((item) => item.id === provider)?.label ?? provider,
          connected: Boolean(row.connected),
          handle,
          lastSyncedAt: typeof row.last_synced_at === "string" ? row.last_synced_at : undefined,
          quality,
          syncState: (row.sync_state as SyncState | undefined) ?? undefined,
          note: typeof row.note === "string" ? row.note : undefined,
          metadata: row.metadata,
        } satisfies Connection,
      ];
    }),
  );

  const connections = DEFAULT_CONNECTIONS.map(
    (connection) => byProvider.get(connection.id) ?? connection,
  );
  saveConnections([...byProvider.values()], false);
  return connections;
}

export async function persistConnectionsForAuthenticatedUser(
  userId: string | null,
  c: Connection[],
): Promise<void> {
  const { supabase } = await import("@/lib/supabase/supabase");
  const effectiveUserId = await resolveConnectionUserId(supabase, userId);
  if (!effectiveUserId) {
    throw new Error("Please sign in to save connected accounts.");
  }

  const rows = c.map((connection) => ({
    user_id: effectiveUserId,
    provider: connection.id,
    connected: connection.connected,
    handle: connection.connected ? (connection.handle ?? null) : null,
    profile_url:
      connection.connected && connection.id === "linkedin" ? (connection.handle ?? null) : null,
    last_synced_at: connection.lastSyncedAt ?? null,
    sync_state: connection.syncState ?? null,
    quality: connection.quality,
    note: connection.note ?? null,
    metadata: connection.metadata ?? { label: connection.label },
  }));

  const { error } = await supabase
    .from("user_connections")
    .upsert(rows, { onConflict: "user_id,provider" });

  if (error) {
    throw new Error(error.message || "Could not save connected accounts to Supabase.");
  }
}

export function saveConnections(c: Connection[], persistToSupabase = true): void {
  if (activeUserId) {
    writeCachedJson(CONN_KEY, c);
    localStorage.removeItem(CONN_KEY);
    invalidateStoreSnapshot(CONN_KEY);
    if (persistToSupabase) {
      void persistConnectionsForAuthenticatedUser(activeUserId, c).catch(() => undefined);
    }
    return;
  }

  writeCachedJson(CONN_KEY, c);
}

export type ActivityItem = {
  id: string;
  at: string;
  reason: string;
  detail?: string;
};

export function getActivity(): ActivityItem[] {
  return readCachedJson(ACTIVITY_KEY, activeUserId ? [] : DEFAULT_ACTIVITY);
}
export function pushActivity(item: Omit<ActivityItem, "id" | "at">) {
  const list = getActivity();
  const next = [{ id: crypto.randomUUID(), at: new Date().toISOString(), ...item }, ...list].slice(
    0,
    20,
  );
  writeCachedJson(ACTIVITY_KEY, next);
  return next;
}

const DEFAULT_ACTIVITY: ActivityItem[] = [
  {
    id: "a1",
    at: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    reason: "GitHub sync",
    detail: "3 repos analyzed — added 2 new signals",
  },
  {
    id: "a2",
    at: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    reason: "Certificate verified",
    detail: "Coursera — Python for Everybody",
  },
  {
    id: "a3",
    at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 4).toISOString(),
    reason: "Course completed",
    detail: "Databases 101",
  },
];

export function getStudent(): Student | null {
  return readCachedJson<Student | null>(STORAGE_KEY, null, (raw) => {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof (parsed as Student).name !== "string") {
      return null;
    }
    const student = parsed as Student;
    if (student.avatarUrl !== undefined && !isValidStudentAvatarDataUrl(student.avatarUrl)) {
      const safeStudent = { ...student };
      delete safeStudent.avatarUrl;
      return safeStudent;
    }
    return student;
  });
}

export function saveStudent(student: Student) {
  let safeStudent = student;
  if (student.avatarUrl !== undefined && !isValidStudentAvatarDataUrl(student.avatarUrl)) {
    safeStudent = { ...student };
    delete safeStudent.avatarUrl;
  }
  writeCachedJson(STORAGE_KEY, safeStudent);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("skillbridge:student-updated"));
  }
}

export function cacheLegacyStudentAvatarFromAuthUser(user: {
  id: string;
  email?: string | null;
  created_at: string;
  user_metadata?: Record<string, unknown> | null;
}): string | null {
  const avatarUrl = user.user_metadata?.avatar_url;
  if (
    typeof avatarUrl !== "string" ||
    (avatarUrl.length <= 512 && !/^data:image\//i.test(avatarUrl))
  ) {
    return null;
  }

  setActiveUserId(user.id);
  if (isValidStudentAvatarDataUrl(avatarUrl)) {
    const metadata = user.user_metadata ?? {};
    const student = getStudent() ?? {
      name:
        (typeof metadata.name === "string" && metadata.name) ||
        (typeof metadata.full_name === "string" && metadata.full_name) ||
        user.email ||
        "",
      email: user.email ?? undefined,
      yearOfStudy: typeof metadata.education_level === "string" ? metadata.education_level : "",
      targetRole:
        (typeof metadata.target_role === "string" && metadata.target_role) ||
        (typeof metadata.role === "string" && metadata.role) ||
        "",
      bio: typeof metadata.bio === "string" ? metadata.bio : "",
      createdAt: user.created_at,
    };
    saveStudent({ ...student, avatarUrl });
  }
  return avatarUrl;
}

export function getLocalPublicPassportSlug(): string | null {
  const key = storageKey(PUBLIC_PASSPORT_SLUG_KEY);
  if (typeof window === "undefined") return memoryPassportSlugs.get(key) ?? null;
  try {
    const stored = localStorage.getItem(key);
    if (stored && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(stored)) {
      memoryPassportSlugs.set(key, stored);
      return stored;
    }
  } catch {
    return memoryPassportSlugs.get(key) ?? null;
  }
  return memoryPassportSlugs.get(key) ?? null;
}

export function saveLocalPublicPassportSlug(slug: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error("The public passport slug must be URL-safe.");
  }
  const key = storageKey(PUBLIC_PASSPORT_SLUG_KEY);
  memoryPassportSlugs.set(key, slug);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(key, slug);
    } catch (cause) {
      console.warn("The public passport slug could not be persisted to local storage.", cause);
    }
  }
}

function stableShortId(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, "0").slice(0, 7);
}

export function getOrCreateLocalPublicPassportSlug(name: string, identity = ""): string {
  const existing = getLocalPublicPassportSlug();
  if (existing) return existing;

  const nameSlug =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "student";
  const slug = `${nameSlug}-${stableShortId(activeUserId ?? (identity || nameSlug))}`;
  saveLocalPublicPassportSlug(slug);
  return slug;
}

export function cacheLocalPublicPassportContext(
  student?: Student | null,
  records?: VerificationRecord[],
): void {
  if (student) saveStudent(student);
  if (!records?.length) return;

  const recordsById = new Map<string, VerificationRecord>();
  for (const record of [...getRecords(), ...records]) {
    recordsById.set(record.id, record);
  }
  saveRecords(Array.from(recordsById.values()));
}

export function clearStudent() {
  removeCachedStorageValue(STORAGE_KEY);
  removeCachedStorageValue(SKILLS_KEY);
  removeCachedStorageValue(DAILY_PROOF_SPRINT_KEY);
  removeCachedStorageValue(WEEKLY_QUEST_KEY);
}

const now = new Date();
const monthsAgo = (m: number) =>
  new Date(now.getFullYear(), now.getMonth() - m, now.getDate()).toISOString();

// Verification methods & signal types
export type VerificationMethod =
  | "in-platform-project"
  | "github-repo"
  | "live-coding"
  | "oral-walkthrough"
  | "instructor-signoff"
  | "certificate";

const VERIFICATION_METHOD_LABELS: Record<VerificationMethod, string> = {
  "in-platform-project": "Upload a project",
  "github-repo": "GitHub repository",
  "live-coding": "Live-coding check",
  "oral-walkthrough": "Oral walkthrough",
  "instructor-signoff": "Instructor sign-off",
  certificate: "Certificate",
};

export function getVerificationMethodLabel(method: VerificationMethod): string {
  return VERIFICATION_METHOD_LABELS[method];
}

export type SignalType =
  | "commit_pattern"
  | "originality_check"
  | "style_consistency"
  | "graded_project"
  | "live_check"
  | "instructor_signoff"
  | "tests"
  | "documentation"
  | "quality"
  | "relevance"
  | "evidence_source";

export type SignalOutcome = "pass" | "warn" | "fail" | "pending";

export type VerificationSignal = {
  type: SignalType;
  label: string;
  outcome: SignalOutcome;
  strength: number; // 0..1
  detail: string;
};

export type VerificationOutcome = "verified" | "partial" | "not_verified";

export type VerificationLayerKey = "layer1_artifact" | "layer2_assessment" | "layer3_scenario";

export type VerificationLayerRubricResult = {
  criterion: "completeness" | "trade_off_reasoning" | "edge_cases";
  passed: boolean;
  detail: string;
};

export type VerificationIntegrityStatus = "verified_clean" | "focus_warning" | "flagged";

export type RepoContextSignals = {
  projectName?: string;
  technologies: string[];
  architectureComponents: string[];
  files: string[];
};

export type VerificationLayerResult = {
  completed: boolean;
  passed: boolean;
  score?: number;
  completedAt?: string;
  avgSecondsPerQuestion?: number;
  summary?: string;
  skipped?: boolean;
  rubric?: VerificationLayerRubricResult[];
  followUpPassed?: boolean;
  followUpSummary?: string;
};

export type VerificationLayers = Partial<Record<VerificationLayerKey, VerificationLayerResult>>;

export type VerificationRecord = {
  id: string;
  token: string; // public share token
  skillId: string;
  skillName: string;
  evidenceUrl?: string;
  studentName: string;
  method: VerificationMethod;
  evidenceSummary: string;
  outcome: VerificationOutcome;
  signals: VerificationSignal[];
  timestamp: string;
  reason: string; // plain-language explanation
  mentorSignoffToken?: string;
  mentorName?: string;
  mentorEmail?: string;
  mentorConfirmed?: boolean;
  mentorConfirmedAt?: string;
  mentorAttribution?: string;
  /** Raw analysis output when the evidence was actually inspected. */
  analysis?: {
    source: "github" | "text";
    overall: number;
    repo?: Record<string, unknown>;
    dimensions: { dimension: string; score: number; note: string }[];
    facts: Record<string, string[]>;
    warnings: string[];
    layers?: VerificationLayers;
    repoContextSignals?: RepoContextSignals;
    integrityStatus?: VerificationIntegrityStatus;
    tabSwitchCount?: number;
    totalAwaySeconds?: number;
    awayDurationMs?: number;
    originality?: {
      aiLikelihoodScore: number;
      originalityVerdict: "authentic" | "mixed_signals" | "likely_ai_generated";
      signals: string[];
      telemetry: {
        pasteAttempts: number;
        tabSwitchCount: number;
        fullscreenExits: number;
        charsPerSecond: number;
        backspaceCount: number;
        revisionsCount: number;
        activeTypingMs: number;
      };
    };
    submission?: {
      liveCodingCode?: string;
      oralDefenseResponses?: string[];
      uploadedFile?: {
        name: string;
        type: string;
        size: number;
        textExcerpt?: string;
      };
    };
  };
};

export function getVerificationLayers(record: VerificationRecord): VerificationLayers {
  if (record.analysis?.layers) return record.analysis.layers;
  if (record.outcome === "verified") {
    return {
      layer1_artifact: {
        completed: true,
        passed: true,
        summary: "Verified using the original evidence assessment.",
      },
    };
  }
  return {};
}

export function getVerificationLayerCount(record: VerificationRecord): number {
  return Object.values(getVerificationLayers(record)).filter(
    (layer) => layer?.completed && layer.passed,
  ).length;
}

export function getVerificationIntegrityStatus(
  record: VerificationRecord,
): VerificationIntegrityStatus {
  const tabSwitchCount = getVerificationTabSwitchCount(record);
  if (tabSwitchCount > 2) return "flagged";
  const status = record.analysis?.integrityStatus;
  if (status === "verified_clean" || status === "focus_warning" || status === "flagged") {
    return status;
  }
  return tabSwitchCount > 0 ? "focus_warning" : "verified_clean";
}

export function getVerificationTabSwitchCount(record: VerificationRecord): number {
  const count = record.analysis?.tabSwitchCount ?? 0;
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
}

export function getVerificationTotalAwaySeconds(record: VerificationRecord): number {
  const seconds = record.analysis?.totalAwaySeconds ?? 0;
  return Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
}

export function getVerificationDepthTier(record: VerificationRecord): string {
  const layers = getVerificationLayers(record);
  const passedLayers = Object.entries(layers).filter(
    ([, layer]) => layer?.completed && layer.passed,
  );
  const layerCount = passedLayers.length;
  if (layerCount >= 3) {
    return getVerificationIntegrityStatus(record) === "flagged"
      ? "Mastery retry required (clean session)"
      : "Mastery Verified (3/3)";
  }
  if (layerCount === 2) return "Multi-Layer Verified (2/3)";
  if (layerCount === 1) {
    const [key] = passedLayers[0] ?? [];
    if (key === "layer1_artifact") return "Verified (Layer 1)";
    if (key === "layer2_assessment") return "Layer 2 Complete (1/3)";
    if (key === "layer3_scenario") return "Layer 3 Complete (1/3)";
  }
  return "Not yet verified";
}

export const DEFAULT_SKILLS: Skill[] = [
  {
    id: "s1",
    name: "Python",
    status: "verified",
    source: "project",
    lastVerifiedAt: monthsAgo(1),
    confidenceLow: 72,
    confidenceHigh: 84,
    verificationMethod: "in-platform-project",
    verificationRecordId: "r1",
  },
  {
    id: "s2",
    name: "Git & GitHub",
    status: "verified",
    source: "project",
    lastVerifiedAt: monthsAgo(2),
    confidenceLow: 80,
    confidenceHigh: 92,
    verificationMethod: "github-repo",
    verificationRecordId: "r2",
  },
  {
    id: "s3",
    name: "SQL",
    status: "verified",
    source: "project",
    lastVerifiedAt: monthsAgo(7),
    confidenceLow: 55,
    confidenceHigh: 68,
    verificationMethod: "in-platform-project",
    verificationRecordId: "r3",
  },
  {
    id: "s4",
    name: "Docker",
    status: "verified",
    source: "project",
    lastVerifiedAt: monthsAgo(3),
    confidenceLow: 60,
    confidenceHigh: 74,
    verificationMethod: "github-repo",
    verificationRecordId: "r4",
  },
  { id: "s5", name: "React", status: "claimed", source: "resume" },
  { id: "s6", name: "System Design", status: "claimed", source: "resume" },
  { id: "s7", name: "AWS", status: "claimed", source: "manual" },
  { id: "s8", name: "TypeScript", status: "claimed", source: "resume" },
];

export function getSkills(): Skill[] {
  return readCachedJson(SKILLS_KEY, activeUserId ? [] : DEFAULT_SKILLS);
}

export function saveSkills(skills: Skill[]) {
  writeCachedJson(SKILLS_KEY, skills);
}

// Verification records
const DEFAULT_RECORDS: VerificationRecord[] = [
  {
    id: "r1",
    token: "py-alex-001",
    skillId: "s1",
    skillName: "Python",
    studentName: "Alex Rivera",
    method: "in-platform-project",
    outcome: "verified",
    evidenceSummary: "Data-cleaning CLI, graded in-platform (94%)",
    timestamp: monthsAgo(1),
    reason: "Passed graded in-platform project with strong originality and consistent style.",
    signals: [
      {
        type: "graded_project",
        label: "Graded in-platform project",
        outcome: "pass",
        strength: 0.95,
        detail: "Scored 94% on rubric",
      },
      {
        type: "originality_check",
        label: "Code originality",
        outcome: "pass",
        strength: 0.9,
        detail: "No matches against common tutorial repos",
      },
      {
        type: "style_consistency",
        label: "Style consistency",
        outcome: "pass",
        strength: 0.8,
        detail: "Matches your other verified Python work",
      },
    ],
  },
  {
    id: "r2",
    token: "git-alex-002",
    skillId: "s2",
    skillName: "Git & GitHub",
    studentName: "Alex Rivera",
    method: "github-repo",
    outcome: "verified",
    evidenceSummary: "Gradual commits over 3 months across 4 repos",
    timestamp: monthsAgo(2),
    reason: "Consistent commit history across multiple public repositories.",
    signals: [
      {
        type: "commit_pattern",
        label: "Commit pattern",
        outcome: "pass",
        strength: 0.85,
        detail: "Gradual commits over time, not a single dump",
      },
      {
        type: "originality_check",
        label: "Code originality",
        outcome: "pass",
        strength: 0.8,
        detail: "Original work — no fork-only history",
      },
    ],
  },
  {
    id: "r3",
    token: "sql-alex-003",
    skillId: "s3",
    skillName: "SQL",
    studentName: "Alex Rivera",
    method: "in-platform-project",
    outcome: "partial",
    evidenceSummary: "Query challenge partially completed 7 months ago",
    timestamp: monthsAgo(7),
    reason: "Older evidence — signal is decaying. Refresh with a new proof project.",
    signals: [
      {
        type: "graded_project",
        label: "Graded in-platform project",
        outcome: "warn",
        strength: 0.5,
        detail: "Older than 6 months — decay applied",
      },
      {
        type: "style_consistency",
        label: "Style consistency",
        outcome: "pass",
        strength: 0.7,
        detail: "Consistent naming and indentation",
      },
    ],
  },
  {
    id: "r4",
    token: "dk-alex-004",
    skillId: "s4",
    skillName: "Docker",
    studentName: "Alex Rivera",
    method: "github-repo",
    outcome: "verified",
    evidenceSummary: "Multi-stage Dockerfile in public repo",
    timestamp: monthsAgo(3),
    reason: "Working Dockerfile and CI configuration found in personal project.",
    signals: [
      {
        type: "commit_pattern",
        label: "Commit pattern",
        outcome: "pass",
        strength: 0.7,
        detail: "Iterative commits refining the Dockerfile",
      },
      {
        type: "originality_check",
        label: "Code originality",
        outcome: "warn",
        strength: 0.6,
        detail: "Resembles a common base template",
      },
    ],
  },
];

export function getRecords(): VerificationRecord[] {
  return readCachedJson(RECORDS_KEY, activeUserId ? [] : DEFAULT_RECORDS);
}
export function saveRecords(r: VerificationRecord[]) {
  writeCachedJson(RECORDS_KEY, r);
}
export function getRecordByToken(token: string): VerificationRecord | null {
  return getRecords().find((r) => r.token === token) ?? null;
}
export function upsertRecord(rec: VerificationRecord) {
  const list = [...getRecords()];
  const idx = list.findIndex((r) => r.id === rec.id);
  if (idx >= 0) list[idx] = rec;
  else list.unshift(rec);
  saveRecords(list);
}

export function addGitHubProofEvidence(
  repository: GitHubProofRepository,
  studentName = "SkillBridge student",
): {
  records: VerificationRecord[];
  skills: Skill[];
  addedRecordCount: number;
  addedSkillCount: number;
} {
  const existingRecords = getRecords();
  const existingTokens = new Set(existingRecords.map((record) => record.token));
  const skillsByName = new Map(
    getSkills().map((skill) => [skill.name.trim().toLowerCase(), skill]),
  );
  const repositorySlug = repository.fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const importedRecords: VerificationRecord[] = [];
  const importedSkills: Skill[] = [];
  let addedRecordCount = 0;
  let addedSkillCount = 0;
  const distinctSkills = new Map(
    repository.skills.map((name) => [name.trim().toLowerCase(), name.trim()]),
  );
  const importedAt = new Date().toISOString();

  for (const [skillKey, skillName] of distinctSkills) {
    if (!skillName) continue;
    const skillSlug = skillKey.replace(/[^a-z0-9]+/g, "-");
    const token = `github-proof-${repositorySlug}-${skillSlug}`;
    const previousRecord = existingRecords.find((record) => record.token === token);
    const id = previousRecord?.id ?? crypto.randomUUID();
    const proofStatus =
      repository.proofStatus === "verified" || previousRecord?.outcome === "verified"
        ? "verified"
        : "in-review";
    const outcome: VerificationOutcome = proofStatus === "verified" ? "verified" : "partial";
    const evidenceTimestamp = previousRecord?.timestamp ?? importedAt;
    const record: VerificationRecord = {
      id,
      token,
      skillId: skillsByName.get(skillKey)?.id ?? `github:${skillSlug}`,
      skillName,
      evidenceUrl: repository.htmlUrl,
      studentName,
      method: "github-repo",
      evidenceSummary: `${repository.fullName} · ${repository.recentCommitCount} recent commits · ${repository.detectedLanguages.join(", ") || "no languages detected"}`,
      outcome,
      signals: [
        {
          type: "commit_pattern",
          label: "Recent commit activity",
          outcome: repository.recentCommitCount > 0 ? "pass" : "warn",
          strength: Math.min(1, repository.recentCommitCount / 10),
          detail: `${repository.recentCommitCount} recent commits across ${repository.activeDays} active days. Latest: ${repository.latestCommitMessage ?? "No commit message available."}`,
        },
        {
          type: "evidence_source",
          label: "Public GitHub repository",
          outcome: repository.detectedLanguages.length > 0 ? "pass" : "warn",
          strength: repository.detectedLanguages.length > 0 ? 0.8 : 0.3,
          detail: `Detected ${repository.detectedLanguages.join(", ") || "no recognized languages"} and ${repository.techStack.join(", ") || "no additional stack topics"}.`,
        },
      ],
      timestamp: evidenceTimestamp,
      reason:
        proofStatus === "verified"
          ? "Automated repository evidence found recent commits and measurable language data. Review the repository and commit history before relying on this proof."
          : "Repository evidence has limited commit history and remains in review until stronger activity is available.",
      analysis: {
        source: "github",
        overall: repository.confidenceScore,
        repo: {
          id: repository.id,
          name: repository.name,
          fullName: repository.fullName,
          htmlUrl: repository.htmlUrl,
          description: repository.description,
          stars: repository.stars,
          updatedAt: repository.updatedAt,
          defaultBranch: repository.defaultBranch,
          languages: repository.languages,
          detectedLanguages: repository.detectedLanguages,
          techStack: repository.techStack,
          skills: repository.skills,
          recentCommitCount: repository.recentCommitCount,
          latestCommitMessage: repository.latestCommitMessage,
          latestCommitDate: repository.latestCommitDate,
          activeDays: repository.activeDays,
          confidenceScore: repository.confidenceScore,
          proofStatus,
        },
        dimensions: [],
        facts: {
          "Repository languages": repository.detectedLanguages,
          "Detected skills": repository.skills,
        },
        warnings:
          proofStatus === "in-review"
            ? ["Minimal recent commit history; repository proof is still in review."]
            : ["Automated repository signals are not a substitute for a human review."],
      },
    };
    upsertRecord(record);
    importedRecords.push(record);
    if (!existingTokens.has(token)) addedRecordCount += 1;

    const previousSkill = skillsByName.get(skillKey);
    const status: SkillStatus =
      previousSkill?.status === "verified" || proofStatus === "verified" ? "verified" : "in-review";
    const skill: Skill = {
      ...previousSkill,
      id: previousSkill?.id ?? `github:${skillSlug}`,
      name: previousSkill?.name ?? skillName,
      status,
      source: "project",
      category: previousSkill?.category ?? "technical",
      proficiency: Math.max(previousSkill?.proficiency ?? 0, proofStatus === "verified" ? 65 : 35),
      targetProficiency: previousSkill?.targetProficiency ?? 100,
      evidenceCount: (previousSkill?.evidenceCount ?? 0) + (existingTokens.has(token) ? 0 : 1),
      extractedAt: previousSkill?.extractedAt ?? evidenceTimestamp,
      lastPracticedAt: repository.latestCommitDate ?? previousSkill?.lastPracticedAt,
      lastVerifiedAt: status === "verified" ? evidenceTimestamp : previousSkill?.lastVerifiedAt,
      confidenceLow: repository.confidenceScore,
      confidenceHigh: repository.confidenceScore,
      verificationMethod: "github-repo",
      verificationRecordId: record.id,
    };
    if (!previousSkill || (previousSkill.status !== "verified" && status === "verified")) {
      if (!existingTokens.has(token)) addedSkillCount += 1;
    }
    skillsByName.set(skillKey, skill);
    importedSkills.push(skill);
  }

  saveSkills([...skillsByName.values()]);
  return { records: importedRecords, skills: importedSkills, addedRecordCount, addedSkillCount };
}

function assessmentHistorySkillKey(skillName: string): string {
  return skillName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
}

export function getRecentAssessmentQuestionIds(skillName: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(ASSESSMENT_QUESTION_HISTORY_KEY));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const history = parsed as Record<string, unknown>;
    const ids = history[assessmentHistorySkillKey(skillName)];
    return Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === "string").slice(-100)
      : [];
  } catch {
    return [];
  }
}

export function rememberAssessmentQuestionIds(skillName: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  const key = assessmentHistorySkillKey(skillName);
  try {
    const raw = localStorage.getItem(storageKey(ASSESSMENT_QUESTION_HISTORY_KEY));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const history =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    const previous = Array.isArray(history[key])
      ? history[key].filter((id): id is string => typeof id === "string")
      : [];
    const recent = [...previous, ...ids].slice(-100);
    localStorage.setItem(
      storageKey(ASSESSMENT_QUESTION_HISTORY_KEY),
      JSON.stringify({ ...history, [key]: recent }),
    );
  } catch (cause) {
    console.warn("Could not save recent assessment question history.", cause);
  }
}

// Appeals
export type AppealStatus = "pending" | "upheld" | "overturned";
export type Appeal = {
  id: string;
  skillId: string;
  skillName: string;
  originalOutcome: VerificationOutcome | "not_verified";
  reason: string;
  evidenceUrl?: string;
  status: AppealStatus;
  submittedAt: string;
  reviewedAt?: string;
};

export function getAppeals(): Appeal[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(APPEALS_KEY));
    return raw ? (JSON.parse(raw) as Appeal[]) : [];
  } catch {
    return [];
  }
}
export function saveAppeals(a: Appeal[]) {
  localStorage.setItem(storageKey(APPEALS_KEY), JSON.stringify(a));
}
export function submitAppeal(a: Omit<Appeal, "id" | "status" | "submittedAt">) {
  const list = getAppeals();
  const next: Appeal = {
    ...a,
    id: crypto.randomUUID(),
    status: "pending",
    submittedAt: new Date().toISOString(),
  };
  const updated = [next, ...list];
  saveAppeals(updated);
  return next;
}

// Score history with smoothing
export type ScoreSnapshot = {
  at: string;
  low: number;
  high: number;
  triggerReason: string;
  delta: number; // vs previous midpoint
};

export function getScoreHistory(): ScoreSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(HISTORY_KEY));
    return raw ? (JSON.parse(raw) as ScoreSnapshot[]) : [];
  } catch {
    return [];
  }
}
export function saveScoreHistory(h: ScoreSnapshot[]) {
  localStorage.setItem(storageKey(HISTORY_KEY), JSON.stringify(h));
}

export function getSmoothedScore(): { low: number; high: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(SCORE_KEY));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export function saveSmoothedScore(s: { low: number; high: number }) {
  localStorage.setItem(storageKey(SCORE_KEY), JSON.stringify(s));
}

/**
 * Compute the raw readiness range from skills. Score smoothing is applied
 * separately in the UI so a new signal shifts the number gradually.
 */
export function computeReadiness(skills: Skill[], factors?: ReadinessFactor[]): ReadinessScore {
  const score = Math.round(factors?.reduce((total, factor) => total + factor.value, 0) ?? 0);
  return {
    low: Math.max(0, score - 3),
    high: Math.min(100, score + 4),
    verifiedProjects: skills.filter((skill) => skill.status === "verified").length,
  };
}

export function isDecaying(skill: Skill): boolean {
  if (!skill.lastVerifiedAt) return false;
  const months =
    (Date.now() - new Date(skill.lastVerifiedAt).getTime()) / (1000 * 60 * 60 * 24 * 30);
  return months >= 6;
}

export function monthsSince(iso?: string, referenceTime = Date.now()): number {
  if (!iso) return 0;
  return (referenceTime - new Date(iso).getTime()) / (1000 * 60 * 60 * 24 * 30);
}

/* ------------------------- Resume upload + extraction ------------------------- */

const RESUME_KEY = "skillbridge:resume:v1";

export type ResumeMeta = {
  fileName: string;
  sizeKb: number;
  uploadedAt: string;
  skillCount: number;
  roles?: { role: string; match: number; why: string }[];
};

export function getResumeMeta(): ResumeMeta | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(RESUME_KEY));
    return raw ? (JSON.parse(raw) as ResumeMeta) : null;
  } catch {
    return null;
  }
}
export function saveResumeMeta(m: ResumeMeta) {
  localStorage.setItem(storageKey(RESUME_KEY), JSON.stringify(m));
}
export function clearResumeMeta() {
  localStorage.removeItem(storageKey(RESUME_KEY));
}

/** Remove every skill that came from a resume import (used when deleting a resume). */
export function removeResumeSkills() {
  const kept = getSkills().filter((s) => !(s.source === "resume" && s.status === "claimed"));
  saveSkills(kept);
  return kept;
}

/**
 * Add resume-extracted skills to the inventory. They ALWAYS enter as "claimed" —
 * AI extraction can never produce a verified skill. Existing skills are untouched.
 */
export function addClaimedSkills(
  items: { name: string; category?: Skill["category"] }[],
  source: Skill["source"] = "resume",
): Skill[] {
  const existing = getSkills();
  const have = new Set(existing.map((s) => s.name.trim().toLowerCase()));
  const added: Skill[] = [];
  for (const item of items) {
    const name = item.name.trim();
    const key = name.toLowerCase();
    if (!name || have.has(key)) continue;
    have.add(key);
    added.push({
      id: crypto.randomUUID(),
      name,
      status: "claimed",
      source,
      category: item.category,
      extractedAt: new Date().toISOString(),
    });
  }
  const next = [...existing, ...added];
  saveSkills(next);
  return next;
}
