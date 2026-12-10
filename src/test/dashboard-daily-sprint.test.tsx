import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
  getAuthenticatedVerificationRecordCount: vi.fn(),
  loadConnections: vi.fn(),
  loadLearningTasks: vi.fn(),
  completeLearningTask: vi.fn(),
  loadLiveJobs: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    children,
    to,
    search,
    ...props
  }: {
    children: React.ReactNode;
    to?: string;
    search?: { skill?: string; mode?: string };
    [key: string]: unknown;
  }) => (
    <a href={to} data-skill={search?.skill} data-mode={search?.mode} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
  createServerFn: () => ({
    validator: () => ({ handler: (handler: unknown) => handler }),
  }),
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/verification-depth-badge", () => ({
  VerificationDepthBadge: () => null,
}));

vi.mock("@/components/proof-passport-share-modal", () => ({
  ProofPassportShareModal: ({
    open,
    record,
  }: {
    open?: boolean;
    record: { skillName: string } | null;
  }) => (open ? <div role="dialog">Proof card · {record?.skillName ?? "portfolio"}</div> : null),
}));

vi.mock("@/components/skill-status-badge", () => ({
  SkillStatusBadge: ({ state }: { state: string }) => (
    <span>{state === "claimed" ? "Claimed · Self-reported, no proof yet" : state}</span>
  ),
}));

vi.mock("@/components/skill-inventory", () => ({
  SkillInventory: () => null,
}));

vi.mock("@/components/learning-task-list", () => ({
  LearningTaskList: () => null,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
  getAuthenticatedVerificationRecordCount: mocks.getAuthenticatedVerificationRecordCount,
}));

vi.mock("@/lib/supabase/learning-tasks", () => ({
  getAuthenticatedLearningTasks: mocks.loadLearningTasks,
  completeAuthenticatedLearningTask: mocks.completeLearningTask,
}));

vi.mock("@/lib/jobs-location", () => ({
  detectBrowserLocation: () => "Remote",
}));

vi.mock("@/lib/jobs.server.functions", () => ({
  fetchLocationJobs: mocks.loadLiveJobs,
}));

vi.mock("@/lib/skillbridge-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/skillbridge-store")>()),
  loadConnectionsForAuthenticatedUser: mocks.loadConnections,
}));

import { Route } from "@/routes/dashboard";
import { setActiveUserId } from "@/lib/skillbridge-store";

describe("dashboard daily proof sprint", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId(null);
    vi.clearAllMocks();
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "sprint-student" },
      student: {
        name: "Ada Student",
        yearOfStudy: "Senior",
        targetRole: "Software Engineer",
      },
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      {
        id: "python",
        name: "Python",
        status: "needs-evidence",
        source: "manual",
      },
    ]);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([]);
    mocks.getAuthenticatedVerificationRecordCount.mockResolvedValue(0);
    mocks.loadConnections.mockResolvedValue([]);
    mocks.loadLearningTasks.mockResolvedValue({ active: [], completed: [] });
    mocks.completeLearningTask.mockResolvedValue(null);
    mocks.loadLiveJobs.mockResolvedValue({ jobs: [] });
  });

  it("offers a skill-targeted quick check, persists completion, and routes to its full verification", async () => {
    const DashboardComponent = Route.options.component;
    if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
    render(<DashboardComponent />);

    await screen.findByText(/Daily proof sprint/i);
    expect(
      within(screen.getByRole("list", { name: "7-Day Proof Strip" })).getAllByRole("listitem"),
    ).toHaveLength(7);
    expect(screen.getByText("0 / 365 XP")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Weekly proof sprint XP" })).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
    expect(screen.getByRole("link", { name: /1 Skill Away · Job Unlock/ })).toHaveAttribute(
      "href",
      "/jobs",
    );
    const leaderboardSwitch = screen.getByRole("switch", {
      name: "Show my streak on Campus Track Leaderboard",
    });
    await waitFor(() => expect(leaderboardSwitch).toBeEnabled());
    expect(leaderboardSwitch).not.toBeChecked();
    expect(screen.getByRole("link", { name: "View track leaderboard" })).toHaveAttribute(
      "href",
      "/campus",
    );
    fireEvent.click(leaderboardSwitch);

    const sprintHeading = screen.getByRole("heading", { name: /·/ });
    const targetSkill = sprintHeading.textContent?.split(" · ")[0];
    expect(targetSkill).toBeTruthy();
    const questionPrompt = screen.getByRole("group", { name: "Today's sprint question" });
    expect(questionPrompt).toBeVisible();
    const questionText = questionPrompt.querySelector("p");
    if (!questionText) throw new Error("The daily sprint question text was not rendered.");
    expect(questionText).toBeVisible();
    expect(questionText).toHaveTextContent(targetSkill!);

    const sprintLink = screen.getByRole("link", { name: /Launch full layer check/ });
    expect(sprintLink).toHaveAttribute("href", "/verify");
    expect(sprintLink).toHaveAttribute("data-skill", targetSkill);

    const answerGroup = screen.getByRole("group", { name: "Daily proof sprint answer" });
    expect(
      questionPrompt.compareDocumentPosition(answerGroup) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const options = within(answerGroup).getAllByRole("button");
    const submit = screen.getByRole("button", { name: /Check answer/ });
    for (const option of options) {
      fireEvent.click(option);
      fireEvent.click(submit);
      if (screen.queryByText(/Completed Today • Day 1 Streak/)) break;
    }

    expect(screen.getByText(/Completed Today • Day 1 Streak/)).toBeInTheDocument();
    expect(screen.getByText("25 / 365 XP")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Weekly proof sprint XP" })).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    expect(screen.getByText(/readiness confidence includes a small boost/i)).toBeInTheDocument();
    const storedState = localStorage.getItem(
      "skillbridge:user:sprint-student:skillbridge:daily-proof-sprint:v1",
    );
    expect(storedState).toContain('"dailyStreakCount":1');
    expect(storedState).toContain('"weeklyXp":25');
    expect(storedState).toContain('"optInTrackLeaderboard":true');
    const parsedState = JSON.parse(storedState ?? "{}") as {
      lastSprintCompletedDate?: string;
      weeklyCompletedDates?: string[];
    };
    expect(parsedState.weeklyCompletedDates).toContain(parsedState.lastSprintCompletedDate);
  }, 15_000);

  it("uses an unverified target-role focus skill ahead of unrelated skills", async () => {
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "frontend-student" },
      student: {
        name: "Ada Student",
        yearOfStudy: "Senior",
        targetRole: "Frontend Engineer",
      },
    });

    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      { id: "sql", name: "SQL", status: "needs-evidence", source: "manual" },
      { id: "html-css", name: "HTML/CSS", status: "needs-evidence", source: "manual" },
    ]);

    const DashboardComponent = Route.options.component;
    if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
    render(<DashboardComponent />);

    const questionPrompt = await screen.findByRole("group", {
      name: "Today's sprint question",
    });
    expect(questionPrompt).toHaveTextContent("TODAY'S SPRINT QUESTION • HTML/CSS");
    const questionText = questionPrompt.querySelector("p");
    if (!questionText) throw new Error("The daily sprint question text was not rendered.");
    expect(questionText).toHaveTextContent("HTML/CSS");
    expect(questionText).not.toHaveTextContent("SQL");
  });

  it("renders resume-extracted claims in the claimed skills bucket", async () => {
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      { id: "resume-kubernetes", name: "Kubernetes", status: "claimed", source: "resume" },
    ]);

    const DashboardComponent = Route.options.component;
    if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
    render(<DashboardComponent />);

    expect(await screen.findByText("Kubernetes")).toBeInTheDocument();
    expect(screen.getByText("Claimed · Self-reported, no proof yet")).toBeInTheDocument();
  });

  it("shows the weekly quest and awards the daily debug challenge once", async () => {
    const DashboardComponent = Route.options.component;
    if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
    render(<DashboardComponent />);

    expect(await screen.findByText("Weekly 3-Task Quest")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Show my streak on Campus Track Leaderboard" }),
      ).toBeEnabled(),
    );
    expect(
      screen.getByText(/Complete all three tasks this week to earn the \+50 XP/),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: /60s Debug Challenge/ }));
    expect(screen.getByText(/Solve one practical bug or trade-off/)).toBeVisible();

    const answers = within(
      screen.getByRole("group", { name: "60-second debug challenge answers" }),
    ).getAllByRole("button");
    const checkAnswer = screen.getByRole("button", { name: "Check answer" });
    for (const answer of answers) {
      fireEvent.click(answer);
      fireEvent.click(checkAnswer);
      await waitFor(() =>
        expect(
          screen.queryByText(/Correct\. \+20 XP added|Not quite\. Review the trade-off/),
        ).toBeInTheDocument(),
      );
      if (screen.queryByText(/Correct\. \+20 XP added/)) break;
    }

    expect(screen.getByText(/Correct\. \+20 XP added/)).toBeInTheDocument();
    expect(
      localStorage.getItem("skillbridge:user:sprint-student:skillbridge:daily-proof-sprint:v1"),
    ).toContain('"microChallengeCompletedDates"');
  });

  it("links stale verified skills to refresh and opens their share proof card", async () => {
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      {
        id: "react",
        name: "React",
        status: "verified",
        source: "project",
        verificationRecordId: "react-proof",
        lastVerifiedAt: new Date(Date.now() - 31 * 86_400_000).toISOString(),
      },
    ]);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([
      {
        id: "react-proof",
        token: "react-token",
        skillId: "react",
        skillName: "React",
        studentName: "Ada Student",
        method: "github-repo",
        evidenceSummary: "Built and tested an interface.",
        outcome: "verified",
        signals: [],
        timestamp: new Date().toISOString(),
        reason: "Assessment passed.",
      },
    ]);

    const DashboardComponent = Route.options.component;
    if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
    render(<DashboardComponent />);

    const refreshLink = await screen.findByRole("link", {
      name: /Due for Refresh · Quick 3-Q Refresh/,
    });
    expect(refreshLink).toHaveAttribute("data-mode", "refresh");
    fireEvent.click(screen.getByRole("button", { name: "Share Proof Card" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Proof card · React");
  });

  it("downloads a recurring daily reminder as an ICS file", async () => {
    const previousCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const previousRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn((_blob: Blob) => "blob:daily-sprint");
    const revokeObjectURL = vi.fn();
    let downloadName = "";
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadName = this.download;
    });

    try {
      const DashboardComponent = Route.options.component;
      if (!DashboardComponent) throw new Error("Dashboard route component was not registered.");
      render(<DashboardComponent />);
      await screen.findByText(/Daily proof sprint/i);
      fireEvent.click(screen.getByRole("button", { name: /Add daily 3-min reminder \(\.ics\)/ }));

      expect(createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({ type: "text/calendar;charset=utf-8" }),
      );
      expect(downloadName).toBe("skillbridge-daily-proof-sprint.ics");
      await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:daily-sprint"));
    } finally {
      if (previousCreate) Object.defineProperty(URL, "createObjectURL", previousCreate);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (previousRevoke) Object.defineProperty(URL, "revokeObjectURL", previousRevoke);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });
});
