import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  askMentor: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => (
    <a href={to}>{children}</a>
  ),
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

import { Route } from "@/routes/interview";

function renderInterviewPage() {
  const InterviewPage = Route.options.component;
  if (!InterviewPage) throw new Error("Interview route component was not registered.");
  return render(<InterviewPage />);
}

describe("interview role-aware quick starts", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "student-1" },
      student: {
        name: "Ada Student",
        yearOfStudy: "Senior",
        targetRole: "ML Engineer",
      },
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([
      { id: "rag", name: "RAG", status: "needs-evidence", source: "manual" },
    ]);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([
      {
        id: "verified-record",
        outcome: "verified",
        skillName: "React",
        evidenceSummary: "Built an interactive mentor dashboard.",
        timestamp: "2026-12-01T10:00:00.000Z",
        analysis: {
          source: "github",
          overall: 90,
          dimensions: [],
          facts: {},
          warnings: [],
          repo: { fullName: "ada/mentor-dashboard" },
          repoContextSignals: {
            projectName: "Mentor dashboard",
            technologies: ["React"],
            architectureComponents: [],
            files: [],
          },
        },
      },
    ]);
    mocks.askMentor.mockResolvedValue({
      message: "Let’s get started.",
      suggestedActions: ["Review API design"],
      referencedEvidence: ["Mentor dashboard"],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("updates role-aware chips and sends the selected prompt without clearing chat history", async () => {
    renderInterviewPage();

    const quickStarts = screen.getByLabelText("Quick prompt starters");
    const roleSelector = screen.getByRole("combobox", { name: "Target role" });

    expect(
      await within(quickStarts).findByRole("button", { name: /Mentor dashboard project/ }),
    ).toBeInTheDocument();
    expect(
      within(quickStarts).getByRole("button", {
        name: "Prep me for ML system design & RAG interviews",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(quickStarts).getByRole("button", {
        name: "Prep me for ML system design & RAG interviews",
      }),
    );
    expect(screen.getByRole("textbox", { name: "Message your career mentor" })).toHaveValue(
      "Prep me for ML system design & RAG interviews",
    );
    const sendButton = screen.getByRole("button", { name: /Send/ });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    await waitFor(() =>
      expect(mocks.askMentor).toHaveBeenCalledWith({
        data: { userMessage: "Prep me for ML system design & RAG interviews" },
      }),
    );

    fireEvent.change(roleSelector, { target: { value: "Data Analyst" } });
    expect(
      within(quickStarts).getByRole("button", {
        name: "Prep me for SQL & metrics case interviews",
      }),
    ).toBeInTheDocument();
    expect(
      within(quickStarts).queryByRole("button", {
        name: "Prep me for ML system design & RAG interviews",
      }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("log", { name: "Conversation messages" })).getByText(
        "Prep me for ML system design & RAG interviews",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(quickStarts).getByRole("button", {
        name: "Prep me for SQL & metrics case interviews",
      }),
    );
    expect(screen.getByRole("textbox", { name: "Message your career mentor" })).toHaveValue(
      "Prep me for SQL & metrics case interviews",
    );
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    await waitFor(() =>
      expect(mocks.askMentor).toHaveBeenLastCalledWith({
        data: { userMessage: "Prep me for SQL & metrics case interviews" },
      }),
    );
  });

  it("keeps a custom profile role available and generates a custom interview prompt", async () => {
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "student-1" },
      student: {
        name: "Ada Student",
        yearOfStudy: "Senior",
        targetRole: "Robotics Engineer",
      },
    });

    renderInterviewPage();

    const roleSelector = screen.getByRole("combobox", { name: "Target role" });
    await waitFor(() => expect(roleSelector).toHaveValue("Robotics Engineer"));
    fireEvent.change(roleSelector, { target: { value: "Data Analyst" } });
    expect(
      within(screen.getByLabelText("Quick prompt starters")).getByRole("button", {
        name: "Prep me for SQL & metrics case interviews",
      }),
    ).toBeInTheDocument();

    fireEvent.change(roleSelector, { target: { value: "Robotics Engineer" } });
    expect(
      within(screen.getByLabelText("Quick prompt starters")).getByRole("button", {
        name: "Prep me for Robotics Engineer interviews",
      }),
    ).toBeInTheDocument();
  });

  it("restores student and mentor messages after remount and clears them with Start over", async () => {
    const firstRender = renderInterviewPage();
    const studentMessage = "What should I practise for a backend role?";
    fireEvent.change(screen.getByRole("textbox", { name: "Message your career mentor" }), {
      target: { value: studentMessage },
    });
    const sendButton = screen.getByRole("button", { name: /Send/ });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    expect(await screen.findByText("Let’s get started.")).toBeInTheDocument();
    expect(screen.getByText(/Next action: Review API design/)).toBeInTheDocument();
    expect(screen.getByText(/Evidence: Mentor dashboard/)).toBeInTheDocument();
    await waitFor(() =>
      expect(localStorage.getItem("skillbridge:interview-conversation:v1")).not.toBeNull(),
    );

    firstRender.unmount();
    renderInterviewPage();
    expect(await screen.findByText(studentMessage)).toBeInTheDocument();
    expect(screen.getByText("Let’s get started.")).toBeInTheDocument();
    expect(screen.getByText(/Next action: Review API design/)).toBeInTheDocument();
    expect(screen.getByText(/Evidence: Mentor dashboard/)).toBeInTheDocument();

    const startOverButton = screen.getByRole("button", { name: /Start over/ });
    await waitFor(() => expect(startOverButton).toBeEnabled());
    fireEvent.click(startOverButton);
    expect(
      screen.getByText(
        "Hi! I’m your evidence-aware career mentor. Ask about your target role, skill gaps, or what to practise next.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(studentMessage)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(localStorage.getItem("skillbridge:interview-conversation:v1")).toBeNull(),
    );
  });

  it("falls back to the welcome message when saved chatbot JSON is malformed", async () => {
    localStorage.setItem("skillbridge:interview-conversation:v1", "{invalid");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderInterviewPage();

    expect(
      await screen.findByText(
        "Hi! I’m your evidence-aware career mentor. Ask about your target role, skill gaps, or what to practise next.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      const saved = localStorage.getItem("skillbridge:interview-conversation:v1");
      expect(saved).not.toBeNull();
      expect(() => JSON.parse(saved ?? "")).not.toThrow();
    });
  });

  it("keeps the chat responsive with local guidance when the mentor request fails", async () => {
    mocks.askMentor.mockRejectedValue(new Error("Provider timed out"));
    renderInterviewPage();
    const message = "How can I prepare for an interview?";
    const input = screen.getByRole("textbox", { name: "Message your career mentor" });
    fireEvent.change(input, { target: { value: message } });
    const sendButton = screen.getByRole("button", { name: /Send/ });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(
      await screen.findByText(/For ML Engineer, anchor your next step in a concrete example/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
