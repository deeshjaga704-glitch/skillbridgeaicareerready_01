import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  askMentor: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/mentor.functions", () => ({
  askMentor: mocks.askMentor,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
}));

import { Route } from "@/routes/mock-interview";

describe("AI HR mock interview", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mocks.askMentor.mockResolvedValue({
      message:
        "For a fresher role in India, research comparable roles and share a considered range. Be clear about whether you mean internship stipend or full-time CTC.",
    });
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "interview-student" },
      student: {
        name: "Ada Student",
        targetRole: "Full-Stack Developer",
        yearOfStudy: "Senior",
        createdAt: "2026-01-01",
      },
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      { id: "react", name: "React", status: "verified", source: "project" },
      { id: "typescript", name: "TypeScript", status: "verified", source: "project" },
    ]);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([
      {
        id: "verified-project",
        skillName: "React",
        outcome: "verified",
        evidenceSummary: "Built an accessible React project dashboard.",
        analysis: {
          repoContextSignals: {
            projectName: "Project Dashboard",
            technologies: ["React"],
            files: [],
          },
        },
      },
    ]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function renderPage() {
    const MockInterviewPage = Route.options.component;
    if (!MockInterviewPage) throw new Error("Mock interview route component was not registered.");
    return render(<MockInterviewPage />);
  }

  it("opens with a role-aware, verified-project greeting instead of a numbered script", async () => {
    renderPage();

    expect(
      await screen.findByText(/Hi Ada Student, glad we could connect/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Project Dashboard/)).toBeInTheDocument();
    expect(screen.getByText(/Full-Stack Developer roles/)).toBeInTheDocument();
    expect(screen.queryByText(/Question 1 of 5/i)).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Target role" })).toHaveValue(
      "Full-Stack Developer",
    );
    expect(screen.getByRole("combobox", { name: "Recruiter vibe" })).toHaveValue(
      "Campus HR • Warm & Conversational",
    );
  });

  it("nudges vague replies for a concrete example and probes project ownership and trade-offs", async () => {
    mocks.askMentor.mockImplementation(async ({ data }: { data: { userMessage: string } }) => ({
      message: data.userMessage.includes('Latest student message: "I am passionate."')
        ? "Fair enough—could you walk me through one specific moment where that actually happened?"
        : "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?",
    }));
    renderPage();
    const input = await screen.findByRole("textbox", { name: "Message the recruiter" });
    await waitFor(() => expect(input).toBeEnabled());
    const sendButton = screen.getByRole("button", { name: /^Send/ });

    fireEvent.change(input, { target: { value: "I am passionate." } });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    expect(
      await screen.findByText(
        "Fair enough—could you walk me through one specific moment where that actually happened?",
      ),
    ).toBeInTheDocument();

    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
      target: {
        value:
          "I built a React project dashboard and owned the API integration. The hardest part was handling empty states, so I wrote focused tests and checked behavior against realistic data.",
      },
    });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    expect(
      await screen.findByText(
        "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?",
      ),
    ).toBeInTheDocument();
  });

  it("answers an HR doubt with practical advice and invites the student to continue", async () => {
    renderPage();
    const ctcChip = await screen.findByRole("button", {
      name: "How much CTC should a fresher quote?",
    });
    await waitFor(() => expect(ctcChip).toBeEnabled());
    fireEvent.click(ctcChip);

    expect(screen.getByText(/For compensation, research recent roles/i)).toBeInTheDocument();
    expect(screen.getByText(/pick up our conversation right where we paused/i)).toBeInTheDocument();
    expect(mocks.askMentor).not.toHaveBeenCalled();
  });

  it("uses a helpful local doubt reply when the mentor request returns truncated JSON", async () => {
    mocks.askMentor.mockRejectedValue(
      new SyntaxError("Unterminated string in JSON at position 314"),
    );
    renderPage();
    const input = await screen.findByRole("textbox", { name: "Message the recruiter" });
    await waitFor(() => expect(input).toBeEnabled());
    const sendButton = screen.getByRole("button", { name: /^Send/ });
    fireEvent.change(input, {
      target: { value: "I'm concerned about having no internship experience?" },
    });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);

    expect(
      await screen.findByText(/Not having a prior internship is common for freshers/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/connect a relevant project, coursework, or volunteering experience/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/pick up our conversation right where we paused/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Unterminated string in JSON/i)).not.toBeInTheDocument();
  });

  it("renders a student reply optimistically while the recruiter is replying", async () => {
    let resolveReply: ((value: { message: string }) => void) | undefined;
    mocks.askMentor.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReply = resolve;
        }),
    );
    renderPage();
    const input = await screen.findByRole("textbox", { name: "Message the recruiter" });
    await waitFor(() => expect(input).toBeEnabled());
    const answer = "I built and tested a small React dashboard for a campus project.";
    const sendButton = screen.getByRole("button", { name: /^Send/ });
    fireEvent.change(input, { target: { value: answer } });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);

    expect(screen.getByText(answer)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Recruiter is replying...");
    resolveReply?.({ message: "Thanks for sharing. What trade-off did you consider?" });
    expect(
      await screen.findByText("Thanks for sharing. What trade-off did you consider?"),
    ).toBeInTheDocument();
  });

  it("restores the full HR thread, selected recruiter settings, and notes after remount", async () => {
    const firstRender = renderPage();
    mocks.askMentor.mockResolvedValue({
      message:
        "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?",
    });
    const message =
      "I built a small React dashboard for my college club and collected feedback from three student groups before improving the navigation and empty-state messages.";
    await screen.findByText(/Hi Ada Student, glad we could connect/i);
    const input = screen.getByRole("textbox", { name: "Message the recruiter" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(screen.getByRole("combobox", { name: "Target role" }), {
      target: { value: "ML Engineer" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Recruiter vibe" }), {
      target: { value: "Tech Recruiter • Candid & Probing" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Message the recruiter" }), {
      target: { value: message },
    });
    const sendButton = screen.getByRole("button", { name: /^Send/ });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    expect(
      await screen.findByText(
        "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(input).toBeEnabled());
    await waitFor(() => {
      expect(localStorage.getItem("skillbridge:mock-interview-conversation:v1")).toContain(
        '"targetRole":"ML Engineer"',
      );
    });
    fireEvent.click(screen.getByText("View HR Impression & Tips"));
    expect(screen.getByText(/1 of 1 replies have enough detail/)).toBeInTheDocument();

    firstRender.unmount();
    renderPage();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(
      screen.getByText(
        "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Target role" })).toHaveValue("ML Engineer");
    expect(screen.getByRole("combobox", { name: "Recruiter vibe" })).toHaveValue(
      "Tech Recruiter • Candid & Probing",
    );
    fireEvent.click(screen.getByText("View HR Impression & Tips"));
    expect(screen.getByText(/1 of 1 replies have enough detail/)).toBeInTheDocument();
  });

  it("clears the saved HR thread when starting a new conversation", async () => {
    renderPage();
    const message = "A reply that should not survive a fresh conversation.";
    const input = await screen.findByRole("textbox", { name: "Message the recruiter" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
      target: { value: message },
    });
    const sendButton = screen.getByRole("button", { name: /^Send/ });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    expect(
      await screen.findByText(/For a fresher role in India, research comparable roles/i),
    ).toBeInTheDocument();

    const newConversationButton = screen.getByRole("button", { name: /New conversation/ });
    await waitFor(() => expect(newConversationButton).toBeEnabled());
    fireEvent.click(newConversationButton);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(screen.getByText(/Hi Ada Student, glad we could connect/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(localStorage.getItem("skillbridge:mock-interview-conversation:v1")).toBeNull(),
    );
  });

  it("starts a fresh role-aware greeting when saved mock-interview JSON is malformed", async () => {
    localStorage.setItem("skillbridge:mock-interview-conversation:v1", "{invalid");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderPage();

    expect(
      await screen.findByText(/Hi Ada Student, glad we could connect/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Full-Stack Developer roles/)).toBeInTheDocument();
    await waitFor(() => {
      const saved = localStorage.getItem("skillbridge:mock-interview-conversation:v1");
      expect(saved).not.toBeNull();
      expect(() => JSON.parse(saved ?? "")).not.toThrow();
    });
  });
});
