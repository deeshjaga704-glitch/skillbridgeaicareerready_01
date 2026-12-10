import { afterEach, describe, expect, it, vi } from "vitest";
import { GitHubUsernameSchema, syncGitHubProfileForUser } from "@/lib/github-sync.functions";
import { normalizeGitHubUsername } from "@/lib/github-username";
import { mapMentorSkillProgress } from "@/lib/mentor/context";

const roadmapRefresh = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/supabase/roadmap", () => ({
  initializeRoadmapForUser: roadmapRefresh,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  roadmapRefresh.mockClear();
});

function createSupabaseMock(
  existingSkills: unknown[] = [],
  existingTokens: string[] = [],
  profileId: string | null = "student-1",
  failedUpsertTable?: string,
) {
  const calls: Record<string, { upserts: unknown[]; inserts: unknown[] }> = {
    student_profiles: { upserts: [], inserts: [] },
    skill_progress: { upserts: [], inserts: [] },
    verification_records: { upserts: [], inserts: [] },
    user_connections: { upserts: [], inserts: [] },
  };

  const from = vi.fn((table: string) => {
    const data =
      table === "skill_progress"
        ? existingSkills
        : table === "verification_records"
          ? existingTokens.map((token) => ({ token }))
          : [];
    const builder: {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      in: ReturnType<typeof vi.fn>;
      maybeSingle: ReturnType<typeof vi.fn>;
      single: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      insert: ReturnType<typeof vi.fn>;
      then: ReturnType<typeof vi.fn>;
    } = {
      select: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      maybeSingle: vi.fn(async () => ({
        data: profileId ? { id: profileId } : null,
        error: null,
      })),
      single: vi.fn(async () => ({
        data: { id: profileId ?? "created-student" },
        error: null,
      })),
      upsert: vi.fn(async (rows: unknown) => {
        calls[table]?.upserts.push(rows);
        return {
          error:
            table === failedUpsertTable
              ? { message: "new row violates row-level security policy" }
              : null,
        };
      }),
      insert: vi.fn((rows: unknown) => {
        calls[table]?.inserts.push(rows);
        return builder;
      }),
      then: vi.fn((resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data, error: null }).then(resolve),
      ),
    };
    builder.select.mockReturnValue(builder);
    builder.eq.mockReturnValue(builder);
    builder.in.mockReturnValue(builder);
    return builder;
  });

  return {
    client: { from } as unknown as Parameters<typeof syncGitHubProfileForUser>[0],
    from,
    calls,
  };
}

function githubRepo(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    name: "skillbridge-demo",
    full_name: "octocat/skillbridge-demo",
    html_url: "https://github.com/octocat/skillbridge-demo",
    fork: false,
    language: "TypeScript",
    topics: ["react", "portfolio"],
    stargazers_count: 4,
    pushed_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

describe("GitHub public profile sync", () => {
  it.each([
    ["https://github.com/octocat/", "octocat"],
    ["github.com/octocat/skillbridge-demo", "octocat"],
    ["@octocat", "octocat"],
  ])("normalizes %s to a username before validation", (raw, expected) => {
    expect(normalizeGitHubUsername(raw)).toBe(expected);
    expect(GitHubUsernameSchema.parse(raw)).toBe(expected);
  });

  it.each(["-octocat", "octocat-", "octo--cat", "a".repeat(40)])(
    "rejects invalid normalized username %s with a readable message",
    (username) => {
      const result = GitHubUsernameSchema.safeParse(username);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Enter a valid GitHub username.");
      }
    },
  );

  it("writes deduplicated skills, verification evidence, and connection metadata", async () => {
    vi.stubEnv("GITHUB_TOKEN", "test-token");
    const supabase = createSupabaseMock([
      {
        skill_name: "TypeScript",
        category: "technical",
        proficiency: 88,
        target_proficiency: 95,
        evidence_count: 3,
        last_practiced_at: "2025-01-01T00:00:00.000Z",
      },
    ]);
    const recent = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const older = new Date(Date.now() - 150 * 24 * 60 * 60 * 1000).toISOString();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          githubRepo(),
          githubRepo({
            id: 102,
            name: "component-library",
            full_name: "octocat/component-library",
            html_url: "https://github.com/octocat/component-library",
            language: "TypeScript",
            topics: ["react", "nodejs"],
            stargazers_count: 2,
            pushed_at: older,
            updated_at: older,
          }),
          githubRepo({
            id: 103,
            name: "forked-repo",
            full_name: "octocat/forked-repo",
            fork: true,
            language: "Go",
            topics: ["golang"],
            pushed_at: recent,
            updated_at: recent,
          }),
        ]),
        { status: 200 },
      ),
    );

    const result = await syncGitHubProfileForUser(supabase.client, "user-1", "octocat");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/users/octocat/repos?per_page=100&sort=updated",
      {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          Authorization: "Bearer test-token",
        },
      },
    );
    expect(result).toMatchObject({
      username: "octocat",
      repositoryCount: 2,
      totalStars: 6,
      recentlyPushedRepositoryCount: 1,
      detectedSkills: expect.arrayContaining([
        { name: "TypeScript", repositoryCount: 2 },
        { name: "React", repositoryCount: 2 },
        { name: "Node.js", repositoryCount: 1 },
      ]),
    });

    const skillUpserts = supabase.calls.skill_progress.upserts[0] as Array<{
      skill_name: string;
      category: string | null;
      proficiency: number;
      target_proficiency: number | null;
      evidence_count: number;
      last_practiced_at: string | null;
    }>;
    expect(skillUpserts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skill_name: "TypeScript",
          proficiency: 88,
          target_proficiency: 95,
          evidence_count: 5,
        }),
        expect.objectContaining({ skill_name: "React", evidence_count: 2 }),
        expect.objectContaining({ skill_name: "Node.js", evidence_count: 1 }),
      ]),
    );

    const evidence = supabase.calls.verification_records.inserts[0] as Array<
      Record<string, unknown>
    >;
    expect(evidence).toHaveLength(5);
    expect(evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          student_id: "student-1",
          skill_name: "TypeScript",
          method: "github-repo",
          outcome: "verified",
          evidence_url: "https://github.com/octocat/skillbridge-demo",
        }),
      ]),
    );
    const mentorSkills = mapMentorSkillProgress(
      skillUpserts,
      "student-1",
      evidence.map((record) => ({
        skill_name: String(record["skill_name"]),
        outcome: String(record["outcome"]),
        timestamp: String(record["timestamp"]),
      })),
    );
    expect(mentorSkills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "TypeScript", status: "verified" }),
        expect.objectContaining({ name: "React", status: "verified" }),
      ]),
    );

    expect(supabase.calls.user_connections.upserts[0]).toEqual(
      expect.objectContaining({
        user_id: "user-1",
        provider: "github",
        connected: true,
        handle: "octocat",
        sync_state: "ok",
        quality: "official-api",
        metadata: expect.objectContaining({
          summary: expect.objectContaining({
            repository_count: 2,
            total_stars: 6,
          }),
        }),
      }),
    );
    expect(roadmapRefresh).toHaveBeenCalledWith(supabase.client, "user-1");
  });

  it("creates a missing authenticated student profile before syncing", async () => {
    const supabase = createSupabaseMock([], [], null);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));

    await syncGitHubProfileForUser(supabase.client, "user-2", "octocat", "Octocat User");

    expect(supabase.calls.student_profiles.inserts).toEqual([
      { user_id: "user-2", name: "Octocat User" },
    ]);
    expect(supabase.calls.user_connections.upserts[0]).toEqual(
      expect.objectContaining({ user_id: "user-2", connected: true }),
    );
  });

  it("throws Supabase write errors instead of reporting a successful sync", async () => {
    const supabase = createSupabaseMock([], [], "student-1", "skill_progress");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([githubRepo()]), { status: 200 }),
    );

    await expect(syncGitHubProfileForUser(supabase.client, "user-1", "octocat")).rejects.toThrow(
      "new row violates row-level security policy",
    );
    expect(supabase.calls.user_connections.upserts).toHaveLength(0);
  });

  it.each([
    [404, "GitHub username not found."],
    [403, "GitHub API rate limit reached — try again later or add GITHUB_TOKEN."],
    [429, "GitHub API rate limit reached — try again later or add GITHUB_TOKEN."],
  ])("returns a clear GitHub error for HTTP %s", async (status, message) => {
    const supabase = createSupabaseMock();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status }));

    await expect(
      syncGitHubProfileForUser(supabase.client, "user-1", "unknown-user"),
    ).rejects.toThrow(message);
    expect(supabase.calls.skill_progress.upserts).toHaveLength(0);
    expect(supabase.calls.verification_records.inserts).toHaveLength(0);
    expect(supabase.calls.user_connections.upserts).toHaveLength(0);
  });
});
