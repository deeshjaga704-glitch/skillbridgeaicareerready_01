import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGitHubProof, mapGitHubLanguagesToSkills } from "@/lib/github-proof.functions";
import {
  addGitHubProofEvidence,
  getRecords,
  getSkills,
  setActiveUserId,
  type GitHubProofRepository,
} from "@/lib/skillbridge-store";

const mocks = vi.hoisted(() => ({
  serverFn: vi.fn(),
  persistProofs: vi.fn(),
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({
      handler: () => vi.fn(),
    }),
  }),
  useServerFn: () => mocks.serverFn,
}));

vi.mock("@/lib/supabase/profile", () => ({
  persistGitHubProofRecords: mocks.persistProofs,
}));

vi.mock("sonner", () => ({
  toast: {
    info: mocks.toastInfo,
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

import { GitHubProofImporter } from "@/components/github-proof-importer";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  mocks.serverFn.mockReset();
  mocks.persistProofs.mockReset();
  mocks.toastInfo.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  setActiveUserId(null);
});

function repository(overrides: Partial<GitHubProofRepository> = {}): GitHubProofRepository {
  return {
    id: 1001,
    name: "skillbridge-sample",
    fullName: "deeshjaga704-glitch/skillbridge-sample",
    htmlUrl: "https://github.com/deeshjaga704-glitch/skillbridge-sample",
    description: "A sample project",
    stars: 2,
    updatedAt: "2026-12-01T10:00:00.000Z",
    defaultBranch: "main",
    languages: [{ name: "TypeScript", bytes: 4200 }],
    detectedLanguages: ["TypeScript"],
    techStack: ["React"],
    skills: ["React", "TypeScript", "Git & GitHub"],
    recentCommitCount: 2,
    latestCommitMessage: "Add profile component",
    latestCommitDate: "2026-12-01T09:00:00.000Z",
    activeDays: 2,
    confidenceScore: 90,
    proofStatus: "verified",
    ...overrides,
  };
}

function apiResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function apiRepository(overrides: Record<string, unknown> = {}) {
  return {
    id: 1001,
    name: "skillbridge-sample",
    full_name: "deeshjaga704-glitch/skillbridge-sample",
    html_url: "https://github.com/deeshjaga704-glitch/skillbridge-sample",
    description: "A sample project",
    stargazers_count: 2,
    updated_at: "2026-12-01T10:00:00.000Z",
    default_branch: "main",
    fork: false,
    topics: ["react", "docker"],
    ...overrides,
  };
}

describe("GitHub repository proof import", () => {
  it("scans a username, skips forks, and maps language and commit evidence", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        apiResponse([
          apiRepository(),
          apiRepository({
            id: 1002,
            name: "forked",
            full_name: "deeshjaga704-glitch/forked",
            fork: true,
          }),
        ]),
      )
      .mockResolvedValueOnce(apiResponse({ TypeScript: 4200, JavaScript: 800 }))
      .mockResolvedValueOnce(
        apiResponse([
          {
            commit: {
              message: "Add profile component",
              author: { date: "2026-12-01T09:00:00.000Z" },
            },
          },
          { commit: { message: "Set up project", author: { date: "2026-11-30T09:00:00.000Z" } } },
        ]),
      );

    const result = await fetchGitHubProof(
      "deeshjaga704-glitch",
      new AbortController().signal,
      fetchMock,
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "/users/deeshjaga704-glitch/repos?sort=updated&per_page=8",
    );
    expect(result.repositories).toHaveLength(1);
    expect(result.repositories[0]).toMatchObject({
      fullName: "deeshjaga704-glitch/skillbridge-sample",
      detectedLanguages: ["TypeScript", "JavaScript"],
      recentCommitCount: 2,
      activeDays: 2,
      proofStatus: "verified",
    });
    expect(result.repositories[0]?.skills).toEqual(
      expect.arrayContaining(["TypeScript", "JavaScript", "React", "Docker", "Git & GitHub"]),
    );
  });

  it("scans a single repository URL and sends an optional GitHub token", async () => {
    vi.stubEnv("GITHUB_TOKEN", "test-token");
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(apiResponse(apiRepository()))
      .mockResolvedValueOnce(apiResponse({ TypeScript: 4200 }))
      .mockResolvedValueOnce(
        apiResponse([
          { commit: { message: "Initial commit", author: { date: "2026-12-01T09:00:00.000Z" } } },
        ]),
      );

    const result = await fetchGitHubProof(
      "https://github.com/deeshjaga704-glitch/skillbridge-sample",
      new AbortController().signal,
      fetchMock,
    );

    expect(result.query).toBe("deeshjaga704-glitch/skillbridge-sample");
    expect(result.repositories[0]?.proofStatus).toBe("in-review");
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer test-token",
    });
  });

  it("maps canonical skills from GitHub language and topic names", () => {
    expect(
      mapGitHubLanguagesToSkills({ C: 100, "C++": 200, Python: 300, TypeScript: 400 }, [
        "react",
        "docker",
      ]),
    ).toEqual(
      expect.arrayContaining([
        "C",
        "C++",
        "Python",
        "TypeScript",
        "React",
        "Docker",
        "Git & GitHub",
      ]),
    );
  });

  it("rejects invalid usernames and reports GitHub not-found responses", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(
      fetchGitHubProof("invalid/username", new AbortController().signal, fetchMock),
    ).rejects.toThrow(/valid GitHub username/i);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(apiResponse({ message: "Not Found" }, 404));
    await expect(
      fetchGitHubProof("missing-user", new AbortController().signal, fetchMock),
    ).rejects.toThrow(/not found/i);
  });

  it("deduplicates evidence and skills when the same repository is imported twice", () => {
    setActiveUserId(`github-proof-test-${Date.now()}`);
    const importedRepository = repository({
      fullName: `proof-test-${Date.now()}/dedupe-${Math.random().toString(36).slice(2)}`,
      htmlUrl: "https://github.com/example/dedupe",
    });

    const first = addGitHubProofEvidence(importedRepository, "Test Student");
    const firstRecordCount = getRecords().length;
    const firstSkillCount = getSkills().length;
    const second = addGitHubProofEvidence(importedRepository, "Test Student");

    expect(first.addedRecordCount).toBe(importedRepository.skills.length);
    expect(second.addedRecordCount).toBe(0);
    expect(getRecords()).toHaveLength(firstRecordCount);
    expect(getSkills()).toHaveLength(firstSkillCount);
    expect(first.records.every((record) => record.method === "github-repo")).toBe(true);
    expect(second.skills.every((skill) => skill.status === "verified")).toBe(true);
  });

  it("shows scanned repositories and imports a selected proof from the UI", async () => {
    mocks.serverFn.mockResolvedValue({ repositories: [repository()] });
    mocks.persistProofs.mockResolvedValue(true);
    render(createElement(GitHubProofImporter));

    fireEvent.change(screen.getByLabelText("GitHub username or repository URL"), {
      target: { value: "deeshjaga704-glitch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Scan Repositories" }));

    expect(await screen.findByText("deeshjaga704-glitch/skillbridge-sample")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /select deeshjaga704-glitch/i }));
    fireEvent.click(screen.getByRole("button", { name: "Import Selected as Verified Proof" }));

    await waitFor(() => {
      expect(mocks.persistProofs).toHaveBeenCalledTimes(1);
      expect(mocks.toastSuccess).toHaveBeenCalledWith(expect.stringContaining("Saved"));
    });
  });
});
