import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { TablesInsert } from "@/integrations/supabase/types";
import { normalizeGitHubUsername } from "@/lib/github-username";
import { initializeRoadmapForUser } from "@/lib/supabase/roadmap";

type ServerSupabaseClient = ReturnType<
  (typeof import("@/lib/supabase/server"))["createServerSupabaseClient"]
>;

export const GitHubUsernameSchema = z
  .string()
  .transform(normalizeGitHubUsername)
  .refine(
    (username) => /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(username),
    "Enter a valid GitHub username.",
  );

const Input = z.object({ username: GitHubUsernameSchema });

type GitHubRepository = {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  fork: boolean;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  pushed_at: string | null;
  updated_at: string;
};

type RepositorySkillMatch = {
  name: string;
  repositories: Map<number, { repository: GitHubRepository; sources: Set<"language" | "topic"> }>;
};

export type GitHubSyncResult = {
  username: string;
  repositoryCount: number;
  totalStars: number;
  recentlyPushedRepositoryCount: number;
  latestPushAt: string | null;
  detectedSkills: Array<{ name: string; repositoryCount: number }>;
  syncedAt: string;
};

const TOPIC_ALIASES: Record<string, string> = {
  "asp.net": "ASP.NET",
  aws: "AWS",
  "c#": "C#",
  "c++": "C++",
  "ci-cd": "CI/CD",
  css: "CSS",
  dotnet: ".NET",
  html: "HTML",
  "github-actions": "GitHub Actions",
  javascript: "JavaScript",
  js: "JavaScript",
  "machine-learning": "Machine Learning",
  ml: "Machine Learning",
  "node.js": "Node.js",
  nodejs: "Node.js",
  postgresql: "PostgreSQL",
  python: "Python",
  react: "React",
  "react-native": "React Native",
  sql: "SQL",
  typescript: "TypeScript",
};

const IGNORED_TOPICS = new Set([
  "awesome",
  "beginner",
  "hacktoberfest",
  "open-source",
  "portfolio",
  "tutorial",
]);

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = process.env["GITHUB_TOKEN"]?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function skillNameFromTopic(topic: string): string | null {
  const normalized = topic.trim().toLowerCase();
  if (!normalized || IGNORED_TOPICS.has(normalized)) return null;

  const alias = TOPIC_ALIASES[normalized];
  if (alias) return alias;

  const words = normalized.replace(/[_-]+/g, " ").split(/\s+/);
  if (words.some((word) => !/^[a-z0-9.+#]+$/.test(word))) return null;
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function collectSkillMatches(repositories: GitHubRepository[]): RepositorySkillMatch[] {
  const matches = new Map<string, RepositorySkillMatch>();

  const addMatch = (
    name: string | null,
    repository: GitHubRepository,
    source: "language" | "topic",
  ) => {
    if (!name) return;
    const key = name.toLowerCase();
    let match = matches.get(key);
    if (!match) {
      match = { name, repositories: new Map() };
      matches.set(key, match);
    }

    let repoMatch = match.repositories.get(repository.id);
    if (!repoMatch) {
      repoMatch = { repository, sources: new Set() };
      match.repositories.set(repository.id, repoMatch);
    }
    repoMatch.sources.add(source);
  };

  for (const repository of repositories) {
    if (repository.language) addMatch(repository.language, repository, "language");
    for (const topic of repository.topics ?? []) {
      addMatch(skillNameFromTopic(topic), repository, "topic");
    }
  }

  return [...matches.values()]
    .sort((a, b) => b.repositories.size - a.repositories.size || a.name.localeCompare(b.name))
    .slice(0, 40);
}

function latestDate(dates: Array<string | null | undefined>): string | null {
  const validDates = dates
    .filter((date): date is string => Boolean(date) && Number.isFinite(Date.parse(date!)))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  return validDates[0] ?? null;
}

function checkSupabaseError(
  error: { message?: string } | null,
  fallback: string,
  stage: string,
): void {
  if (error) {
    console.error(`[github-sync] ${stage} failed`, error);
    throw new Error(error.message || fallback);
  }
}

async function resolveOrCreateStudentProfile(
  supabase: ServerSupabaseClient,
  userId: string,
  name: string,
): Promise<{ id: string }> {
  const { data: existingProfile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  checkSupabaseError(
    profileError,
    "Could not load your student profile.",
    "student profile lookup",
  );
  if (existingProfile) return existingProfile;

  const { data: createdProfile, error: createError } = await supabase
    .from("student_profiles")
    .insert({ user_id: userId, name: name.trim() || "Student" })
    .select("id")
    .single();
  if (createdProfile) return createdProfile;
  if (createError?.code === "23505") {
    const { data: concurrentProfile, error: concurrentProfileError } = await supabase
      .from("student_profiles")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    checkSupabaseError(
      concurrentProfileError,
      "Could not load your student profile.",
      "concurrent student profile lookup",
    );
    if (concurrentProfile) return concurrentProfile;
  }
  checkSupabaseError(
    createError,
    "Could not create your student profile.",
    "student profile insert",
  );
  throw new Error("Could not create your student profile.");
}

export async function syncGitHubProfileForUser(
  supabase: ServerSupabaseClient,
  userId: string,
  username: string,
  profileName = username,
): Promise<GitHubSyncResult> {
  const profile = await resolveOrCreateStudentProfile(supabase, userId, profileName);
  console.info("[github-sync] resolved student profile", {
    userId,
    studentProfileId: profile.id,
  });

  const response = await fetch(
    `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`,
    { headers: githubHeaders() },
  );
  if (!response.ok) {
    const body = await response.text();
    console.error("[github-sync] GitHub API request failed", {
      username,
      status: response.status,
      body: body.slice(0, 500),
    });
    if (response.status === 404) throw new Error("GitHub username not found.");
    if (response.status === 403 || response.status === 429) {
      throw new Error("GitHub API rate limit reached — try again later or add GITHUB_TOKEN.");
    }
    throw new Error(`GitHub API request failed (${response.status}).`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("GitHub returned an invalid repository list.");
  }

  const repositories = (payload as GitHubRepository[])
    .filter((repository) => !repository.fork)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  console.info("[github-sync] repositories fetched", {
    userId,
    username,
    fetchedCount: payload.length,
    nonForkCount: repositories.length,
  });
  const skillMatches = collectSkillMatches(repositories);
  const syncedAt = new Date().toISOString();
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const recentlyPushedRepositoryCount = repositories.filter(
    (repository) => repository.pushed_at && Date.parse(repository.pushed_at) >= cutoff,
  ).length;
  const latestPushAt = latestDate(repositories.map((repository) => repository.pushed_at));
  const totalStars = repositories.reduce(
    (sum, repository) => sum + Math.max(0, repository.stargazers_count || 0),
    0,
  );

  const candidateEvidence: TablesInsert<"verification_records">[] = [];
  for (const skill of skillMatches) {
    const supportingRepositories = [...skill.repositories.values()]
      .sort((a, b) => Date.parse(b.repository.updated_at) - Date.parse(a.repository.updated_at))
      .slice(0, 5);

    for (const { repository, sources } of supportingRepositories) {
      const sourceLabels = [...sources].join(" and ");
      const skillSlug = skill.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      candidateEvidence.push({
        student_id: profile.id,
        skill_name: skill.name,
        token: `github-${profile.id}-${repository.id}-${skillSlug}`,
        method: "github-repo",
        outcome: "verified",
        evidence_summary: `${repository.full_name} identifies ${skill.name} as a ${sourceLabels}; ${repository.stargazers_count} stars; last pushed ${repository.pushed_at ?? "date unavailable"}.`,
        evidence_url: repository.html_url,
        reason: `Public GitHub repository metadata identifies ${skill.name} and includes repository popularity and push activity.`,
        timestamp: syncedAt,
        signals: [
          {
            type: "evidence_source",
            label: `GitHub ${sourceLabels}`,
            outcome: "pass",
            strength: 0.8,
            detail: `${repository.full_name} reports ${skill.name} as a ${sourceLabels}.`,
          },
        ],
      });
    }
  }

  const skillNames = skillMatches.map((skill) => skill.name);
  const existingSkills = skillNames.length
    ? await supabase
        .from("skill_progress")
        .select(
          "skill_name, category, proficiency, target_proficiency, evidence_count, last_practiced_at",
        )
        .eq("student_id", profile.id)
        .in("skill_name", skillNames)
    : { data: [], error: null };
  checkSupabaseError(
    existingSkills.error,
    "Could not load existing skill progress.",
    "skill progress lookup",
  );

  const existingTokens = candidateEvidence.length
    ? await supabase
        .from("verification_records")
        .select("token")
        .eq("student_id", profile.id)
        .in(
          "token",
          candidateEvidence.map((record) => record.token),
        )
    : { data: [], error: null };
  checkSupabaseError(
    existingTokens.error,
    "Could not load existing GitHub evidence.",
    "verification record lookup",
  );

  const knownTokens = new Set((existingTokens.data ?? []).map((record) => record.token));
  const newEvidence = candidateEvidence.filter((record) => !knownTokens.has(record.token));
  if (newEvidence.length) {
    const { error } = await supabase.from("verification_records").insert(newEvidence);
    checkSupabaseError(
      error,
      "Could not save GitHub verification evidence.",
      "verification insert",
    );
  }
  if (skillMatches.length) {
    const existingByName = new Map(
      (existingSkills.data ?? []).map((skill) => [skill.skill_name.toLowerCase(), skill]),
    );
    const newEvidenceCounts = new Map<string, number>();
    for (const record of newEvidence) {
      const key = record.skill_name.toLowerCase();
      newEvidenceCounts.set(key, (newEvidenceCounts.get(key) ?? 0) + 1);
    }
    const skillRows = skillMatches.map((skill) => {
      const existing = existingByName.get(skill.name.toLowerCase());
      const supportingRepos = [...skill.repositories.values()].map(({ repository }) => repository);
      const mostRecentPush = latestDate(supportingRepos.map((repository) => repository.pushed_at));
      const recentlyPushedCount = supportingRepos.filter(
        (repository) => repository.pushed_at && Date.parse(repository.pushed_at) >= cutoff,
      ).length;
      const inferredProficiency = Math.min(
        85,
        45 + Math.min(20, skill.repositories.size * 5) + Math.min(15, recentlyPushedCount * 3),
      );
      const existingLastPracticed = existing?.last_practiced_at ?? null;
      return {
        student_id: profile.id,
        skill_name: skill.name,
        category: existing?.category ?? "technical",
        proficiency: Math.max(existing?.proficiency ?? 0, inferredProficiency),
        target_proficiency: existing?.target_proficiency ?? 100,
        evidence_count:
          (existing?.evidence_count ?? 0) + (newEvidenceCounts.get(skill.name.toLowerCase()) ?? 0),
        last_practiced_at: latestDate([existingLastPracticed, mostRecentPush]),
      };
    });
    const { error } = await supabase
      .from("skill_progress")
      .upsert(skillRows, { onConflict: "student_id,skill_name" });
    checkSupabaseError(error, "Could not save GitHub skill progress.", "skill progress upsert");
  }
  console.info("[github-sync] verification records written", {
    userId,
    studentProfileId: profile.id,
    writtenCount: newEvidence.length,
    duplicateCount: candidateEvidence.length - newEvidence.length,
  });
  console.info("[github-sync] skill progress upserted", {
    userId,
    studentProfileId: profile.id,
    skillCount: skillMatches.length,
  });

  const detectedSkills = skillMatches.map((skill) => ({
    name: skill.name,
    repositoryCount: skill.repositories.size,
  }));
  const result: GitHubSyncResult = {
    username,
    repositoryCount: repositories.length,
    totalStars,
    recentlyPushedRepositoryCount,
    latestPushAt,
    detectedSkills,
    syncedAt,
  };
  const { error: connectionError } = await supabase.from("user_connections").upsert(
    {
      user_id: userId,
      provider: "github",
      connected: true,
      handle: username,
      profile_url: `https://github.com/${username}`,
      last_synced_at: syncedAt,
      sync_state: "ok",
      quality: "official-api",
      note: `${repositories.length} public repositories synced.`,
      metadata: {
        label: "GitHub",
        summary: {
          repository_count: repositories.length,
          total_stars: totalStars,
          recently_pushed_repository_count: recentlyPushedRepositoryCount,
          latest_push_at: latestPushAt,
          detected_skills: detectedSkills,
        },
      },
    },
    { onConflict: "user_id,provider" },
  );
  checkSupabaseError(
    connectionError,
    "Could not update your GitHub connection.",
    "user connection upsert",
  );
  console.info("[github-sync] connection updated", { userId, username });
  await initializeRoadmapForUser(supabase, userId);

  return result;
}

export const syncGitHubConnection = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data }) => {
    const { createServerSupabaseClient, getServerAuthenticatedUser } =
      await import("@/lib/supabase/server");
    let supabase: ServerSupabaseClient;
    try {
      supabase = createServerSupabaseClient();
    } catch (error) {
      console.error("[github-sync] Supabase client creation failed", error);
      throw error;
    }

    const user = await getServerAuthenticatedUser(supabase).catch((error: unknown) => {
      console.error("[github-sync] Supabase authentication failed", error);
      throw error;
    });
    if (!user) {
      console.error("[github-sync] request has no authenticated user");
      throw new Error("Please sign in to sync your GitHub account.");
    }

    console.info("[github-sync] authenticated user", { userId: user.id, username: data.username });
    const username = normalizeGitHubUsername(data.username);
    const metadataName = [user.user_metadata["full_name"], user.user_metadata["name"]].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    const profileName = metadataName?.trim() || user.email?.split("@")[0] || username;
    try {
      return await syncGitHubProfileForUser(supabase, user.id, username, profileName);
    } catch (error) {
      console.error("[github-sync] sync failed", {
        userId: user.id,
        username,
        error,
      });
      throw error;
    }
  });
