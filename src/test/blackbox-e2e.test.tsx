import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedSession: vi.fn(),
  updateAccountPassword: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
  getAuthenticatedVerificationRecordCount: vi.fn(),
  loadConnections: vi.fn(),
  saveAuthenticatedStudentProfile: vi.fn(),
  persistVerificationRecord: vi.fn(),
  persistVerifiedSkillProgress: vi.fn(),
  getOrCreatePublicPassportSlug: vi.fn(),
  loadLearningTasks: vi.fn(),
  completeLearningTask: vi.fn(),
  registerDailyDebugAttempt: vi.fn(),
  fetchLocationJobs: vi.fn(),
  extractResumeSkills: vi.fn(),
  analyzeEvidence: vi.fn(),
  analyzeSubmissionOriginality: vi.fn(),
  routeSearch: {
    skill: undefined as string | undefined,
    mode: undefined as string | undefined,
    fromJob: undefined as string | undefined,
  },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    children,
    to,
    search,
    params,
    ...props
  }: {
    children: React.ReactNode;
    to?: string;
    search?: Record<string, unknown>;
    params?: Record<string, string>;
    [key: string]: unknown;
  }) => (
    <a
      href={to?.replace("$token", params?.token ?? "")}
      data-search={search ? JSON.stringify(search) : undefined}
      {...props}
    >
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouterState: ({
    select,
  }: {
    select?: (state: { location: { pathname: string } }) => unknown;
  } = {}) => select?.({ location: { pathname: "/dashboard" } }) ?? "/dashboard",
  useSearch: () => mocks.routeSearch,
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
  createServerFn: () => {
    const builder = {
      validator: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAuthenticatedSession: mocks.getAuthenticatedSession,
  updateAccountPassword: mocks.updateAccountPassword,
  requestAccountEmailChange: vi.fn(),
  confirmAccountEmailChange: vi.fn(),
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
  getAuthenticatedVerificationRecordCount: mocks.getAuthenticatedVerificationRecordCount,
  saveAuthenticatedStudentProfile: mocks.saveAuthenticatedStudentProfile,
  persistVerificationRecord: mocks.persistVerificationRecord,
  persistVerifiedSkillProgress: mocks.persistVerifiedSkillProgress,
  getOrCreatePublicPassportSlug: mocks.getOrCreatePublicPassportSlug,
}));

vi.mock("@/lib/skillbridge-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/skillbridge-store")>()),
  loadConnectionsForAuthenticatedUser: mocks.loadConnections,
}));

vi.mock("@/lib/supabase/learning-tasks", () => ({
  getAuthenticatedLearningTasks: mocks.loadLearningTasks,
  completeAuthenticatedLearningTask: mocks.completeLearningTask,
}));

vi.mock("@/lib/daily-debug.functions", () => ({
  registerDailyDebugAttempt: mocks.registerDailyDebugAttempt,
}));

vi.mock("@/lib/jobs-location", () => ({
  detectBrowserLocation: () => "India",
}));

vi.mock("@/lib/jobs.server.functions", () => ({
  fetchLocationJobs: mocks.fetchLocationJobs,
}));

vi.mock("@/lib/resume-extract.functions", () => ({
  extractResumeSkills: mocks.extractResumeSkills,
}));

vi.mock("@/lib/verification-analysis.functions", () => ({
  analyzeEvidence: mocks.analyzeEvidence,
  analyzeSubmissionOriginality: mocks.analyzeSubmissionOriginality,
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

import { AppShell } from "@/components/app-shell";
import { ResumeSkillExtraction } from "@/components/resume-skill-extraction";
import { MAX_COOKIE_HEADER_LENGTH } from "@/lib/supabase/browser-cookies";
import { Route as CampusRoute } from "@/routes/campus";
import { Route as DashboardRoute } from "@/routes/dashboard";
import { Route as JobsRoute } from "@/routes/jobs";
import { VerifyFlow } from "@/routes/verify";
import {
  completeDailyProofSprint,
  completeWeeklyQuestTask,
  getDailyProofSprintDate,
  getDailyProofSprintWeekDates,
  recordWeeklyHrDefenseReply,
  saveStudent,
  setActiveUserId,
} from "@/lib/skillbridge-store";

const USER_ID = "blackbox-student";
const BASE_PROFILE = {
  name: "Akshaya C.K.",
  yearOfStudy: "Second year",
  targetRole: "Software Engineer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const AKSHAYA_RESUME = [
  "Akshaya C.K.",
  "Second-year Computer Science and Engineering student.",
  "SUMMARY",
  "Second-year CSE student interested in software engineering and data applications.",
  "EXPERIENCE",
  "Built a Python and SQL reporting tool during a campus internship.",
  "PROJECTS",
  "Created a React and TypeScript student resource dashboard.",
  "EDUCATION",
  "B.E. Computer Science and Engineering, second year.",
].join("\n");

const pythonSkill = {
  id: "python",
  name: "Python",
  status: "needs-evidence" as const,
  source: "manual" as const,
};

function dashboardComponent() {
  const component = DashboardRoute.options.component;
  if (!component) throw new Error("Dashboard route component was not registered.");
  return component;
}

function campusComponent() {
  const component = CampusRoute.options.component;
  if (!component) throw new Error("Campus route component was not registered.");
  return component;
}

function jobsComponent() {
  const component = JobsRoute.options.component;
  if (!component) throw new Error("Jobs route component was not registered.");
  return component;
}

function analysisResult(score: number) {
  const verified = score >= 70;
  return {
    analysedAt: "2026-12-10T12:00:00.000Z",
    source: "github" as const,
    checks: [
      {
        id: "repository",
        label: "Repository evidence",
        outcome: verified ? ("pass" as const) : ("warn" as const),
        strength: score / 100,
        detail: "Repository evidence was assessed.",
        facts: ["Source review completed"],
      },
    ],
    dimensions: [
      {
        dimension: "Evidence relevance",
        score,
        note: "The submitted evidence was compared with the selected skill.",
      },
    ],
    overall: score,
    outcome: verified ? ("verified" as const) : ("not_verified" as const),
    reason: verified
      ? "The submitted evidence met the verification threshold."
      : "More evidence is needed.",
    warnings: [],
  };
}

function jobFixture(id: string, title: string, requiredSkills: string[]): Record<string, unknown> {
  return {
    id,
    title,
    company: "SkillBridge test employer",
    location: "India",
    salaryRange: "₹10,000 – ₹25,000 / month",
    postedAt: "Today",
    applyUrl: "https://example.com/jobs",
    description: `${title} role for an early-career engineer.`,
    requiredSkills,
    source: "Verified role catalog",
    experienceLevel: "entry",
    opportunityType: "internship",
    recommendedTier: "foundation",
    durationMonths: 3,
    ppoAvailable: false,
  };
}

function clearCookies() {
  for (const cookie of document.cookie.split(";")) {
    const [name] = cookie.trim().split("=");
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  clearCookies();
  setActiveUserId(USER_ID);
  saveStudent(BASE_PROFILE);
  Object.assign(mocks.routeSearch, { skill: undefined, mode: undefined, fromJob: undefined });
  vi.clearAllMocks();

  mocks.getAuthenticatedSession.mockResolvedValue(null);
  mocks.updateAccountPassword.mockResolvedValue({
    id: USER_ID,
    email: "akshaya@example.edu",
    user_metadata: { has_password: true },
    identities: [{ provider: "email" }],
  });
  mocks.getAuthenticatedProfile.mockResolvedValue({
    user: { id: USER_ID },
    student: BASE_PROFILE,
  });
  mocks.getAuthenticatedSkillProgress.mockResolvedValue([pythonSkill]);
  mocks.getAuthenticatedVerificationRecords.mockResolvedValue([]);
  mocks.getAuthenticatedVerificationRecordCount.mockResolvedValue(0);
  mocks.loadConnections.mockResolvedValue([]);
  mocks.saveAuthenticatedStudentProfile.mockResolvedValue(undefined);
  mocks.persistVerificationRecord.mockResolvedValue(undefined);
  mocks.persistVerifiedSkillProgress.mockResolvedValue(undefined);
  mocks.getOrCreatePublicPassportSlug.mockResolvedValue("python-proof");
  mocks.loadLearningTasks.mockResolvedValue({ active: [], completed: [] });
  mocks.completeLearningTask.mockResolvedValue(null);
  mocks.registerDailyDebugAttempt.mockResolvedValue({ accepted: true });
  mocks.fetchLocationJobs.mockResolvedValue({
    jobs: [],
    requestedLocation: "India",
    matchedLocation: "India",
    broadened: false,
    sources: [],
  });
  mocks.extractResumeSkills.mockResolvedValue({
    skills: [
      { name: "Python", category: "technical", evidenceHint: "Mentioned in the resume." },
      { name: "React", category: "technical", evidenceHint: "Mentioned in the resume." },
    ],
    roles: [{ role: "Software Engineer", match: 84, why: "Strong engineering signals." }],
    analysisSource: "ai",
  });
  mocks.analyzeEvidence.mockResolvedValue(analysisResult(82));
  mocks.analyzeSubmissionOriginality.mockReturnValue({
    aiLikelihoodScore: 10,
    originalityVerdict: "authentic",
    signals: ["Concrete iterative submission"],
    telemetry: {
      pasteAttempts: 0,
      tabSwitchCount: 0,
      fullscreenExits: 0,
      charsPerSecond: 7,
      backspaceCount: 4,
      revisionsCount: 8,
      activeTypingMs: 30_000,
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearCookies();
  setActiveUserId(null);
});

describe("black-box end-to-end safeguards", () => {
  it("keeps a large uploaded avatar visible without bloating the browser cookie header", async () => {
    const cookieValue = `sb-project-auth-token=${"session".repeat(45)}`;
    document.cookie = `${cookieValue}; Path=/; SameSite=Lax`;
    const drawingContext = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      drawingContext as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      `data:image/jpeg;base64,${btoa("compressed-avatar")}`,
    );
    class ImageStub {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", ImageStub);

    render(
      <AppShell>
        <p>Profile test page</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    const originalImage = new File([new Uint8Array(110 * 1024)], "large-profile.png", {
      type: "image/png",
    });
    expect(originalImage.size).toBeGreaterThan(100 * 1024);
    fireEvent.change(screen.getByLabelText("Upload profile photo"), {
      target: { files: [originalImage] },
    });

    expect(await screen.findByRole("img", { name: "Student profile photo" })).toHaveAttribute(
      "src",
      `data:image/jpeg;base64,${btoa("compressed-avatar")}`,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    const profileTrigger = await screen.findByRole("button", { name: "Open student profile" });
    expect(within(profileTrigger).getByRole("img", { name: "Profile photo" })).toBeVisible();
    expect(document.cookie).toContain("sb-project-auth-token=");
    expect(new TextEncoder().encode(document.cookie).length).toBeLessThan(MAX_COOKIE_HEADER_LENGTH);
  });

  it("allows an OTP account with has_password false to set a password without a current-password field", async () => {
    mocks.getAuthenticatedSession.mockResolvedValue({
      id: USER_ID,
      email: "akshaya@example.edu",
      app_metadata: { provider: "email" },
      user_metadata: { has_password: false },
      identities: [{ provider: "email" }],
    });
    render(
      <AppShell>
        <p>Account security test page</p>
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByText("Set Password (No Password Set Yet)"));
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "secure-password-2026" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "secure-password-2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));

    await waitFor(() =>
      expect(mocks.updateAccountPassword).toHaveBeenCalledWith("", "secure-password-2026"),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Password updated successfully.");
  });

  it("renders a second-year CSE resume's local sections, skills, and role suggestions", async () => {
    render(<ResumeSkillExtraction />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: AKSHAYA_RESUME },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));

    expect(await screen.findByRole("heading", { name: "Summary" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Experience" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Projects" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Education" })).toBeVisible();
    expect(
      screen.getByText(
        "Second-year CSE student interested in software engineering and data applications.",
      ),
    ).toBeVisible();
    expect(screen.getByText("Software Engineer")).toBeVisible();
    expect(screen.getByText("84% match")).toBeVisible();
    expect(screen.getByText("Python")).toBeVisible();
    expect(screen.getByText("React")).toBeVisible();
  });

  it("normalizes oversized resume input and keeps whitespace-only input from being submitted", async () => {
    render(<ResumeSkillExtraction />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    const oversizedResume = `Python     developer\n\n${"built APIs  ".repeat(1_500)}`;
    expect(oversizedResume.length).toBeGreaterThan(12_000);
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: oversizedResume },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));
    await waitFor(() => expect(mocks.extractResumeSkills).toHaveBeenCalledOnce());
    const encodedText = mocks.extractResumeSkills.mock.calls[0]?.[0].data.data as string;
    const sentText = atob(encodedText);
    expect(sentText.length).toBeLessThanOrEqual(6_000);
    expect(sentText).not.toMatch(/ {2,}|\n{3,}/);
    expect(await screen.findByRole("heading", { name: "Detected skills" })).toBeVisible();

    cleanup();
    mocks.extractResumeSkills.mockClear();
    render(<ResumeSkillExtraction />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: " \n\t  ".repeat(20) },
    });
    expect(screen.getByRole("button", { name: "Analyse pasted text" })).toBeDisabled();
    expect(mocks.extractResumeSkills).not.toHaveBeenCalled();
  });

  it("shows local resume content and retries AI after a network failure without re-uploading", async () => {
    mocks.extractResumeSkills
      .mockRejectedValueOnce(new Error("AI analysis timed out"))
      .mockResolvedValueOnce({
        skills: [{ name: "Python", category: "technical", evidenceHint: "Mentioned in resume." }],
        roles: [{ role: "Software Engineer", match: 84, why: "Relevant experience." }],
        analysisSource: "ai",
      });
    render(<ResumeSkillExtraction />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: AKSHAYA_RESUME },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));

    expect(await screen.findByRole("heading", { name: "Summary" })).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("AI analysis timed out"),
    );
    expect(screen.getByRole("button", { name: "Retry AI Scan" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry AI Scan" }));
    await waitFor(() => expect(mocks.extractResumeSkills).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("84% match")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Projects" })).toBeVisible();
  });

  it("shows different question sequences for repeated user-started skill checks", async () => {
    mocks.routeSearch.skill = "Python";
    mocks.routeSearch.mode = "refresh";
    async function visibleQuestionSequence() {
      const view = render(<VerifyFlow />);
      await screen.findByRole("heading", { name: "Refresh Python" });
      fireEvent.click(screen.getByRole("button", { name: "Start 3-question refresh" }));

      const sequence: string[] = [];
      const workspace = screen.getByRole("region", { name: "Timed skill check workspace" });
      for (let index = 0; index < 3; index += 1) {
        await waitFor(() => {
          expect(workspace.querySelector("fieldset legend")?.textContent).toContain(
            `${String(index + 1).padStart(2, "0")} ·`,
          );
        });
        const fieldset = workspace.querySelector("fieldset");
        if (!fieldset) throw new Error("The current timed question was not rendered.");
        sequence.push(fieldset.querySelector("legend")?.textContent?.trim() ?? "");
        fireEvent.click(within(fieldset).getAllByRole("radio")[0]!);
        fireEvent.click(
          screen.getByRole("button", {
            name: index === 2 ? /Submit answers/ : /Next question/,
          }),
        );
      }
      view.unmount();
      return sequence;
    }

    const firstSequence = await visibleQuestionSequence();
    const secondSequence = await visibleQuestionSequence();
    expect(firstSequence).toHaveLength(3);
    expect(secondSequence).toHaveLength(3);
    expect(secondSequence).not.toEqual(firstSequence);
  }, 15_000);

  it.each([
    [82, "Python verified", true],
    [49, "Python not verified yet", false],
  ])(
    "renders the %i%% verification result and grants verified-only proof access",
    async (score, expectedHeading, verified) => {
      mocks.routeSearch.skill = "Python";
      mocks.analyzeEvidence.mockResolvedValue(analysisResult(score));
      render(<VerifyFlow />);
      await screen.findByRole("heading", { name: "How do you want to prove Python?" });
      fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
      fireEvent.change(screen.getByLabelText(/Public GitHub repository URL/), {
        target: { value: "https://github.com/example/python-proof" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
      await screen.findByRole("heading", { name: "What we found" });
      expect(screen.getAllByText(`${score}%`)[0]).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
      await screen.findByRole("heading", { name: expectedHeading });
      expect(mocks.persistVerifiedSkillProgress).toHaveBeenCalledTimes(verified ? 1 : 0);

      if (verified) {
        mocks.getAuthenticatedSkillProgress.mockResolvedValue([
          {
            ...pythonSkill,
            status: "verified",
            verificationRecordId: "python-proof-record",
            lastVerifiedAt: "2026-12-10T12:00:00.000Z",
          },
        ]);
        mocks.getAuthenticatedVerificationRecords.mockResolvedValue([
          {
            id: "python-proof-record",
            token: "python-proof-token",
            skillId: "python",
            skillName: "Python",
            studentName: BASE_PROFILE.name,
            method: "github-repo",
            evidenceSummary: "Public Python project with tested implementation.",
            outcome: "verified",
            signals: [],
            timestamp: "2026-12-10T12:00:00.000Z",
            reason: "The submitted evidence met the verification threshold.",
          },
        ]);
        cleanup();
        setActiveUserId(null);
        const Dashboard = dashboardComponent();
        render(<Dashboard />);
        await screen.findByRole("heading", { name: "Your skills, by status" });
        fireEvent.click(await screen.findByRole("button", { name: "Share Proof Card" }));
        expect(await screen.findByRole("dialog")).toBeVisible();
      } else {
        expect(screen.queryByRole("button", { name: "Share Proof Card" })).not.toBeInTheDocument();
      }
    },
    20_000,
  );

  it("awards and visibly persists +25 sprint XP and +20 debug XP", async () => {
    const Dashboard = dashboardComponent();
    setActiveUserId(null);
    const view = render(<Dashboard />);
    await screen.findByRole("group", { name: "Today's sprint question" });
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Show my streak on Campus Track Leaderboard" }),
      ).toBeEnabled(),
    );
    const sprintOptions = within(
      screen.getByRole("group", { name: "Daily proof sprint answer" }),
    ).getAllByRole("button");
    const sprintSubmit = screen.getByRole("button", { name: "Check answer" });
    for (const option of sprintOptions) {
      fireEvent.click(option);
      fireEvent.click(sprintSubmit);
      if (screen.queryByText(/Completed Today • Day/)) break;
    }
    expect(screen.getByText("25 / 365 XP")).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: /60s Debug Challenge/ }));
    const debugOptions = within(
      screen.getByRole("group", { name: "60-second debug challenge answers" }),
    ).getAllByRole("button");
    const debugSubmit = screen.getByRole("button", { name: "Check answer" });
    const debugPanel = screen.getByRole("tabpanel", { name: /60s Debug Challenge/ });
    for (const option of debugOptions) {
      fireEvent.click(option);
      fireEvent.click(debugSubmit);
      await waitFor(() =>
        expect(within(debugPanel).getByRole("status").textContent).not.toContain(
          "Solve one practical bug",
        ),
      );
      if (screen.queryByText(/Correct\. \+20 XP added/)) break;
    }
    expect(screen.getByText(/Correct\. \+20 XP added/)).toBeVisible();
    expect(screen.getByText("45 / 365 XP")).toBeVisible();

    view.unmount();
    render(<Dashboard />);
    expect(await screen.findByText("45 / 365 XP")).toBeVisible();
  }, 20_000);

  it("awards the weekly quest bonus once and caps visible streak freezes at two", async () => {
    const todayLabel = getDailyProofSprintDate();
    completeWeeklyQuestTask("verifiedSkill", todayLabel, USER_ID);
    completeWeeklyQuestTask("evidenceArtifact", todayLabel, USER_ID);
    recordWeeklyHrDefenseReply(todayLabel, USER_ID);
    recordWeeklyHrDefenseReply(todayLabel, USER_ID);
    recordWeeklyHrDefenseReply(todayLabel, USER_ID);

    const today = new Date();
    for (let offset = -14; offset <= 0; offset += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
      completeDailyProofSprint(getDailyProofSprintDate(date));
    }
    const expectedWeeklyXp =
      getDailyProofSprintWeekDates(todayLabel).filter((date) => date <= todayLabel).length * 25 +
      50;

    const Dashboard = dashboardComponent();
    setActiveUserId(null);
    const view = render(<Dashboard />);
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Show my streak on Campus Track Leaderboard" }),
      ).toBeEnabled(),
    );
    expect(await screen.findByText(`${expectedWeeklyXp} / 365 XP`)).toBeVisible();
    expect(screen.getByText("Weekly Momentum Bonus earned: +50 XP")).toBeVisible();
    expect(screen.getByText("Streak Freeze Ready · 2")).toBeVisible();

    view.unmount();
    render(<Dashboard />);
    expect(await screen.findByText(`${expectedWeeklyXp} / 365 XP`)).toBeVisible();
    expect(screen.getByText("Streak Freeze Ready · 2")).toBeVisible();
  }, 15_000);

  it("filters jobs to verified readiness at 70% and keeps visible links for missing skills", async () => {
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      { id: "python", name: "Python", status: "verified", source: "manual" },
      { id: "sql", name: "SQL", status: "verified", source: "manual" },
      { id: "docker", name: "Docker", status: "verified", source: "manual" },
    ]);
    mocks.fetchLocationJobs.mockResolvedValue({
      jobs: [
        jobFixture("ready-role", "Junior Backend Engineer", ["Python", "SQL", "Docker", "React"]),
        jobFixture("not-ready-role", "Junior Platform Engineer", [
          "Python",
          "SQL",
          "Docker",
          "React",
          "Kubernetes",
          "AWS",
        ]),
      ],
      requestedLocation: "India",
      matchedLocation: "India",
      broadened: false,
      sources: [{ name: "Verified role catalog", available: true }],
    });

    const Jobs = jobsComponent();
    render(<Jobs />);
    expect(await screen.findByRole("heading", { name: "Junior Backend Engineer" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Junior Platform Engineer" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ready to Apply (≥70%)" }));

    expect(screen.getByRole("heading", { name: "Junior Backend Engineer" })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Junior Platform Engineer" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verify Missing Skill" })).toHaveAttribute(
      "href",
      "/verify",
    );
    expect(screen.getByRole("link", { name: /View Skill Gap/ })).toHaveAttribute("href", "/skills");
  });

  it("shows the opt-in Weekly Track Sprint without prototype or demo disclaimers", async () => {
    const Campus = campusComponent();
    render(<Campus />);
    const optIn = await screen.findByRole("switch", {
      name: "Show my streak on Campus Track Leaderboard",
    });
    expect(screen.queryByRole("region", { name: "Weekly Track Sprint" })).not.toBeInTheDocument();
    fireEvent.click(optIn);

    expect(await screen.findByRole("region", { name: "Weekly Track Sprint" })).toBeVisible();
    expect(screen.queryByText(/prototype|demo|sample data/i)).not.toBeInTheDocument();
  });

  it("renders desktop navigation and an operable mobile drawer with the profile trigger", async () => {
    render(
      <AppShell>
        <p>Navigation test page</p>
      </AppShell>,
    );
    const header = screen.getByRole("banner");
    const primaryNavigation = within(header).getByRole("navigation", {
      name: "Primary navigation",
    });
    expect(primaryNavigation).toHaveClass("min-w-0", "flex-1", "flex-nowrap");
    expect(primaryNavigation.parentElement).toHaveClass(
      "max-w-7xl",
      "mx-auto",
      "px-4",
      "sm:px-6",
      "lg:px-8",
      "gap-3",
    );
    for (const label of [
      "Dashboard",
      "Connections",
      "Resume scan",
      "Skill gap",
      "Verify",
      "Evidence",
      "Roadmap",
      "Resume",
    ]) {
      expect(within(primaryNavigation).getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(within(header).getByRole("button", { name: "Open student profile" })).toBeVisible();

    for (const viewportWidth of [1280, 390]) {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: viewportWidth,
      });
      window.dispatchEvent(new Event("resize"));
      expect(within(header).getByRole("button", { name: "Open student profile" })).toBeVisible();
      expect(
        within(header).getByRole("button", { name: "Open primary navigation" }),
      ).toBeInTheDocument();
    }

    fireEvent.pointerDown(
      within(primaryNavigation).getByRole("button", { name: "More navigation" }),
      {
        button: 0,
        pointerType: "mouse",
      },
    );
    expect(await screen.findByRole("menuitem", { name: "Jobs" })).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(header).getByRole("button", { name: "Open primary navigation" }));
    expect(
      await screen.findByRole("navigation", { name: "Mobile primary navigation" }),
    ).toBeVisible();
    expect(
      within(screen.getByRole("navigation", { name: "Mobile primary navigation" })).getByRole(
        "link",
        { name: "Roadmap" },
      ),
    ).toBeVisible();
  });
});
