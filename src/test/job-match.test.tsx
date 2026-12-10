import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeJobSkillMatch } from "@/lib/job-match";
import type { Skill } from "@/lib/skillbridge-store";

const mocks = vi.hoisted(() => ({
  fetchLocationJobs: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    children,
    to,
    search,
  }: {
    children: React.ReactNode;
    to?: string;
    search?: Record<string, unknown>;
  }) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(search ?? {})) {
      if (typeof value === "string") query.set(key, value);
    }
    return <a href={`${to ?? "/"}${query.size ? `?${query.toString()}` : ""}`}>{children}</a>;
  },
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
}));

vi.mock("@/lib/jobs-location", () => ({
  detectBrowserLocation: () => "India",
}));

vi.mock("@/lib/jobs.server.functions", () => ({
  fetchLocationJobs: mocks.fetchLocationJobs,
}));

import { Route } from "@/routes/jobs";

const studentSkills: Skill[] = [
  { id: "skill-python", name: "Python", status: "verified", source: "project" },
  { id: "skill-typescript", name: "TypeScript", status: "claimed", source: "resume" },
  { id: "skill-react", name: "React", status: "in-review", source: "project" },
];

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-python-internship",
    title: "Python Internship",
    company: "Example Co",
    location: "India",
    postedAt: "2026-12-01",
    applyUrl: "https://example.com/apply",
    description: "Entry-level internship",
    requiredSkills: ["Python", "Docker", "SQL"],
    source: "Verified role catalog",
    experienceLevel: "entry",
    opportunityType: "internship",
    recommendedTier: "foundation",
    durationMonths: 3,
    ppoAvailable: false,
    ...overrides,
  };
}

function mockJobSearch() {
  mocks.fetchLocationJobs.mockImplementation(
    async ({ data }: { data: { location: string; role: string } }) => ({
      jobs: [
        job(),
        job({
          id: "job-python-fulltime",
          title: "Python Full-time",
          requiredSkills: ["Python"],
          opportunityType: "full_time",
        }),
      ],
      requestedLocation: data.location,
      matchedLocation: data.location,
      broadened: false,
      sources: [{ name: "Verified role catalog", available: true }],
    }),
  );
}

function renderJobsPage() {
  const JobsPage = Route.options.component;
  if (!JobsPage) throw new Error("Jobs route component was not registered.");
  return render(<JobsPage />);
}

describe("weighted job skill matching", () => {
  it("weights verified, in-review, claimed, and missing requirements correctly", () => {
    const result = computeJobSkillMatch(
      ["Python", "TS", "React", "Docker"],
      [
        { name: "Python", status: "verified" },
        { name: "TypeScript", status: "claimed" },
        { name: "React", status: "in-review" },
      ],
    );

    expect(result).toEqual({
      matchPercent: 46,
      matchTier: "moderate",
      verifiedSkills: ["Python"],
      claimedOrPendingSkills: ["TS", "React"],
      missingSkills: ["Docker"],
      nextPrioritySkill: "Docker",
    });
  });

  it("normalizes common aliases without conflating C, C++, Java, or JavaScript", () => {
    const result = computeJobSkillMatch(
      ["JS", "TS", "Node", "C++", "C", "Java", "React"],
      [
        { name: "JavaScript", status: "verified" },
        { name: "TypeScript", status: "verified" },
        { name: "Node.js", status: "verified" },
        { name: "C++", status: "verified" },
        { name: "C", status: "claimed" },
        { name: "Java", status: "in-review" },
        { name: "React", status: "verified" },
      ],
    );

    expect(result.matchPercent).toBe(84);
    expect(result.verifiedSkills).toEqual(["JS", "TS", "Node", "C++", "React"]);
    expect(result.claimedOrPendingSkills).toEqual(["C", "Java"]);
  });

  it("renders readiness badges and sends the priority missing skill to verification", async () => {
    renderJobsPage();

    expect(await screen.findByLabelText("33% Match · Gap")).toBeInTheDocument();
    const verifyLink = screen.getByRole("link", { name: "Verify Missing Skill" });
    const target = new URL(verifyLink.getAttribute("href") ?? "", "https://skillbridge.test");
    expect(target.pathname).toBe("/verify");
    expect(target.searchParams.get("skill")).toBe("Docker");
    expect(target.searchParams.get("fromJob")).toBe("Python Internship");
  });

  it("sorts by weighted match and filters to jobs at or above 70 percent", async () => {
    renderJobsPage();

    await screen.findByLabelText("33% Match · Gap");
    const cardTitles = () =>
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(cardTitles().slice(0, 2)).toEqual(["Python Internship", "Python Full-time"]);

    fireEvent.click(screen.getByRole("button", { name: "Sort by: Best Match %" }));
    await waitFor(() => {
      expect(cardTitles().slice(0, 2)).toEqual(["Python Full-time", "Python Internship"]);
    });
    fireEvent.click(screen.getByRole("button", { name: "Ready to Apply (≥70%)" }));
    expect(await screen.findByRole("heading", { name: "Python Full-time" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Python Internship" })).not.toBeInTheDocument();
  });
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.getAuthenticatedProfile.mockResolvedValue({
    user: { id: "job-match-student" },
    student: { name: "Ada Student", targetRole: "Software Engineer" },
  });
  mocks.getAuthenticatedSkillProgress.mockResolvedValue(studentSkills);
  mocks.getAuthenticatedVerificationRecords.mockResolvedValue([]);
  mockJobSearch();
});

afterEach(() => {
  vi.restoreAllMocks();
});
