import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { GitHubProofRepository } from "./skillbridge-store";
import { enforceServerFunctionRateLimit } from "./rate-limit";
import { withResilience } from "./with-resilience";

const Input = z.object({
  query: z.string().trim().min(1, "Enter a GitHub username or repository URL.").max(2048),
});

type GitHubQuery =
  { kind: "user"; username: string } | { kind: "repository"; owner: string; repo: string };

type GitHubRepositoryResponse = {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  updated_at: string;
  default_branch: string;
  fork: boolean;
  topics?: string[];
};

type GitHubCommitResponse = {
  commit?: {
    message?: string;
    author?: { date?: string | null } | null;
    committer?: { date?: string | null } | null;
  };
};

const LANGUAGE_SKILLS: Record<string, string> = {
  c: "C",
  "c++": "C++",
  "c#": "C#",
  css: "CSS",
  go: "Go",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  kotlin: "Kotlin",
  php: "PHP",
  python: "Python",
  ruby: "Ruby",
  rust: "Rust",
  scala: "Scala",
  shell: "Shell",
  sql: "SQL",
  swift: "Swift",
  typescript: "TypeScript",
};

const TOPIC_SKILLS: Record<string, string> = {
  docker: "Docker",
  html: "HTML",
  css: "CSS",
  javascript: "JavaScript",
  js: "JavaScript",
  python: "Python",
  react: "React",
  "react-native": "React Native",
  sql: "SQL",
  postgres: "SQL",
  postgresql: "SQL",
  typescript: "TypeScript",
};

class GitHubProofApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubProofApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isGitHubRepository(value: unknown): value is GitHubRepositoryResponse {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    typeof value.full_name === "string" &&
    typeof value.html_url === "string" &&
    typeof value.updated_at === "string" &&
    typeof value.default_branch === "string" &&
    typeof value.fork === "boolean"
  );
}

function validGitHubUsername(value: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(value);
}

export function parseGitHubProofQuery(raw: string): GitHubQuery {
  const value = raw.trim();
  if (!value) throw new Error("Enter a GitHub username or repository URL.");

  if (/^(?:https?:\/\/)?github\.com\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      throw new Error("Enter a valid GitHub repository URL.");
    }

    const parts = url.pathname.split("/").filter(Boolean);
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "github.com" ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      parts.length !== 2
    ) {
      throw new Error("Use a repository URL in the form https://github.com/owner/repository.");
    }

    let owner: string;
    let repo: string;
    try {
      owner = decodeURIComponent(parts[0] ?? "");
      repo = decodeURIComponent(parts[1] ?? "").replace(/\.git$/i, "");
    } catch {
      throw new Error("Enter a valid GitHub repository URL.");
    }
    if (
      !validGitHubUsername(owner) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repo) ||
      repo === "." ||
      repo === ".."
    ) {
      throw new Error("Use a repository URL in the form https://github.com/owner/repository.");
    }
    return { kind: "repository", owner, repo };
  }

  if (!validGitHubUsername(value)) {
    throw new Error("Enter a valid GitHub username or an HTTPS GitHub repository URL.");
  }
  return { kind: "user", username: value };
}

export function mapGitHubLanguagesToSkills(
  languages: Record<string, number>,
  topics: string[] = [],
): string[] {
  const skills = new Map<string, string>();
  for (const language of Object.keys(languages)) {
    const canonical = LANGUAGE_SKILLS[language.trim().toLowerCase()];
    if (canonical) skills.set(canonical.toLowerCase(), canonical);
  }
  for (const topic of topics) {
    const canonical = TOPIC_SKILLS[topic.trim().toLowerCase()];
    if (canonical) skills.set(canonical.toLowerCase(), canonical);
  }
  skills.set("git & github", "Git & GitHub");
  return [...skills.values()].sort((a, b) => a.localeCompare(b));
}

function githubHeaders(): HeadersInit {
  const token = process.env["GITHUB_TOKEN"]?.trim();
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function requestGitHubJson(
  url: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
  allowEmptyCommitHistory = false,
): Promise<unknown> {
  const response = await fetcher(url, { headers: githubHeaders(), signal });
  if (allowEmptyCommitHistory && response.status === 409) return [];
  if (!response.ok) {
    const message =
      response.status === 404
        ? "GitHub username or repository not found. Check the name or URL."
        : response.status === 403 || response.status === 429
          ? "GitHub API rate limit reached. Try again shortly or configure GITHUB_TOKEN."
          : `GitHub API request failed (${response.status}).`;
    throw new GitHubProofApiError(message, response.status);
  }
  return response.json() as Promise<unknown>;
}

function languageEntries(value: unknown): Array<{ name: string; bytes: number }> {
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0)
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes);
}

function getCommitDate(commit: GitHubCommitResponse): string | null {
  const date = commit.commit?.author?.date ?? commit.commit?.committer?.date ?? null;
  return date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : null;
}

function normalizeRepository(
  repository: GitHubRepositoryResponse,
  languageData: unknown,
  commitData: unknown,
): GitHubProofRepository {
  const languages = languageEntries(languageData);
  const commits = Array.isArray(commitData) ? (commitData as GitHubCommitResponse[]) : [];
  const commitDates = commits.map(getCommitDate).filter((date): date is string => date !== null);
  const activeDays = new Set(commitDates.map((date) => date.slice(0, 10))).size;
  const recentCommitCount = commits.length;
  const totalLanguageBytes = languages.reduce((sum, language) => sum + language.bytes, 0);
  const proofStatus =
    recentCommitCount >= 2 && totalLanguageBytes > 0
      ? ("verified" as const)
      : ("in-review" as const);
  const confidenceScore = Math.min(
    100,
    (recentCommitCount >= 2 ? 55 : recentCommitCount > 0 ? 35 : 0) +
      (totalLanguageBytes > 0 ? 30 : 0) +
      Math.min(15, activeDays * 5),
  );
  const topics = Array.isArray(repository.topics)
    ? repository.topics.filter((topic): topic is string => typeof topic === "string")
    : [];
  const detectedLanguages = languages.map((language) => language.name);
  const skills = mapGitHubLanguagesToSkills(
    Object.fromEntries(languages.map(({ name, bytes }) => [name, bytes])),
    topics,
  );
  const latestCommit = commits[0];
  const latestCommitMessage =
    typeof latestCommit?.commit?.message === "string"
      ? latestCommit.commit.message.trim().slice(0, 300)
      : null;

  return {
    id: repository.id,
    name: repository.name,
    fullName: repository.full_name,
    htmlUrl: repository.html_url,
    description: repository.description ?? "",
    stars: Math.max(0, repository.stargazers_count || 0),
    updatedAt: repository.updated_at,
    defaultBranch: repository.default_branch || "main",
    languages,
    detectedLanguages,
    techStack: skills.filter((skill) => skill !== "Git & GitHub"),
    skills,
    recentCommitCount,
    latestCommitMessage,
    latestCommitDate: getCommitDate(latestCommit ?? {}),
    activeDays,
    confidenceScore,
    proofStatus,
  };
}

export async function fetchGitHubProof(
  query: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<{ query: string; repositories: GitHubProofRepository[] }> {
  const parsed = parseGitHubProofQuery(query);
  let repositoryList: GitHubRepositoryResponse[];
  if (parsed.kind === "repository") {
    const payload = await requestGitHubJson(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      signal,
      fetcher,
    );
    if (!isGitHubRepository(payload)) {
      throw new Error("GitHub returned repository metadata in an unexpected format.");
    }
    repositoryList = [payload];
  } else {
    const payload = await requestGitHubJson(
      `https://api.github.com/users/${encodeURIComponent(parsed.username)}/repos?sort=updated&per_page=8`,
      signal,
      fetcher,
    );
    if (!Array.isArray(payload) || !payload.every(isGitHubRepository)) {
      throw new Error("GitHub returned an invalid repository list.");
    }
    repositoryList = payload
      .filter((repository) => !repository.fork)
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      .slice(0, 8);
  }

  const repositories = await Promise.all(
    repositoryList.map(async (repository) => {
      const base = `https://api.github.com/repos/${encodeURIComponent(repository.full_name.split("/")[0] ?? "")}/${encodeURIComponent(repository.name)}`;
      const [languages, commits] = await Promise.all([
        requestGitHubJson(`${base}/languages`, signal, fetcher),
        requestGitHubJson(`${base}/commits?per_page=10`, signal, fetcher, true),
      ]);
      return normalizeRepository(repository, languages, commits);
    }),
  );

  return {
    query: parsed.kind === "user" ? parsed.username : `${parsed.owner}/${parsed.repo}`,
    repositories,
  };
}

export const importGitHubProof = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data }) => {
    const { createServerSupabaseClient, getServerAuthenticatedUser } =
      await import("@/lib/supabase/server");
    const supabase = createServerSupabaseClient();
    const user = await getServerAuthenticatedUser(supabase);
    const limited = enforceServerFunctionRateLimit(user?.id, "general");
    if (limited) return limited;

    return withResilience({ key: "upstream:github-proof-import", timeoutMs: 12_000 }, (signal) =>
      fetchGitHubProof(data.query, signal),
    );
  });
