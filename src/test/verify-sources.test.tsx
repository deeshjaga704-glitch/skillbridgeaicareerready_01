import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VerificationAnalysis } from "@/lib/verification-analysis.functions";

const mocks = vi.hoisted(() => ({
  analyzeEvidence: vi.fn(),
  analyzeSubmissionOriginality: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  persistVerificationRecord: vi.fn(),
  persistVerifiedSkillProgress: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useSearch: () => ({ skill: undefined }),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({
      handler: () => vi.fn(),
    }),
  }),
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/skill-status-badge", () => ({
  SkillStatusBadge: ({ state }: { state: string }) => <span>{state}</span>,
}));

vi.mock("@/lib/verification-analysis.functions", () => ({
  analyzeEvidence: mocks.analyzeEvidence,
  analyzeSubmissionOriginality: mocks.analyzeSubmissionOriginality,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  persistVerificationRecord: mocks.persistVerificationRecord,
  persistVerifiedSkillProgress: mocks.persistVerifiedSkillProgress,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn() },
}));

import { VerifyFlow } from "@/routes/verify";
import {
  getVerificationMethodLabel,
  setActiveUserId,
  type VerificationMethod,
} from "@/lib/skillbridge-store";
import { createSkillAssessment } from "@/lib/verification-layers";
import { VERIFICATION_QUESTION_BANK } from "@/lib/verification-question-bank";

const skill = {
  id: "student-1:Python",
  name: "Python",
  status: "needs-evidence" as const,
  source: "manual" as const,
};

const sourceCases: {
  method: VerificationMethod;
  button: string;
  link?: string;
  notes?: string;
  instructorName?: string;
  instructorEmail?: string;
  outcome: "verified" | "not_verified";
}[] = [
  {
    method: "github-repo",
    button: "GitHub repository",
    link: "https://github.com/example/python-project",
    notes: "I implemented the project and its tests.",
    outcome: "verified",
  },
  {
    method: "in-platform-project",
    button: "Upload a project",
    link: "https://portfolio.example/projects/python-project",
    notes: "A project submission with my implementation and tests.",
    outcome: "verified",
  },
  {
    method: "instructor-signoff",
    button: "Instructor sign-off",
    notes: "The instructor reviewed my Python project and confirmed my contribution.",
    instructorName: "Dr. Alex Example",
    instructorEmail: "alex@example.edu",
    outcome: "not_verified",
  },
];

function analysisResult(outcome: "verified" | "not_verified"): VerificationAnalysis {
  return {
    analysedAt: "2026-12-03T00:00:00.000Z",
    source: outcome === "verified" ? "github" : "text",
    checks: [
      {
        id: "evidence_source",
        label: "Evidence submission",
        outcome: outcome === "verified" ? "pass" : "warn",
        strength: outcome === "verified" ? 0.9 : 0.4,
        detail: "Evidence assessed.",
        facts: ["Test evidence"],
      },
    ],
    dimensions: [],
    overall: outcome === "verified" ? 90 : 40,
    outcome,
    reason: "Assessment completed.",
    warnings: [],
  };
}

let restoreFullscreenApi: () => void = () => {};

function installFullscreenApi() {
  const previousFullscreen = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
  const previousExit = Object.getOwnPropertyDescriptor(document, "exitFullscreen");
  const previousRequest = Object.getOwnPropertyDescriptor(
    document.documentElement,
    "requestFullscreen",
  );
  let fullscreenElement: Element | null = null;
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenElement,
  });
  const request = vi.fn(() => {
    fullscreenElement = document.documentElement;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  Object.defineProperty(document.documentElement, "requestFullscreen", {
    configurable: true,
    value: request,
  });
  const exit = vi.fn(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  Object.defineProperty(document, "exitFullscreen", {
    configurable: true,
    value: exit,
  });
  restoreFullscreenApi = () => {
    if (previousFullscreen) {
      Object.defineProperty(document, "fullscreenElement", previousFullscreen);
    } else {
      Reflect.deleteProperty(document, "fullscreenElement");
    }
    if (previousExit) {
      Object.defineProperty(document, "exitFullscreen", previousExit);
    } else {
      Reflect.deleteProperty(document, "exitFullscreen");
    }
    if (previousRequest) {
      Object.defineProperty(document.documentElement, "requestFullscreen", previousRequest);
    } else {
      Reflect.deleteProperty(document.documentElement, "requestFullscreen");
    }
  };
  return {
    request,
    exit,
    setFullscreenElement(value: Element | null) {
      fullscreenElement = value;
    },
  };
}

function answerAssessment(
  container: HTMLElement,
  questions: ReturnType<typeof createSkillAssessment>,
) {
  questions.forEach((_, index) => {
    const fieldset = container.querySelector<HTMLFieldSetElement>("fieldset[data-question-id]");
    if (!fieldset) throw new Error(`Question ${index + 1} was not rendered.`);
    const questionId = fieldset.dataset.questionId;
    const bankQuestion = VERIFICATION_QUESTION_BANK.find((question) => question.id === questionId);
    const correctText =
      bankQuestion?.options[bankQuestion.correctIndex] ??
      "At the module boundary, with a regression test covering valid and invalid input";
    const correctLabel = Array.from(fieldset.querySelectorAll("label")).find((label) =>
      label.textContent?.includes(correctText),
    );
    const correctOption = correctLabel?.querySelector<HTMLInputElement>("input");
    if (!correctOption)
      throw new Error(`Correct answer for question ${index + 1} was not rendered.`);
    fireEvent.click(correctOption);
    fireEvent.click(
      screen.getByRole("button", {
        name: index === questions.length - 1 ? /Submit answers/ : /Next question/,
      }),
    );
  });
}

describe("verification evidence sources", () => {
  afterEach(() => {
    restoreFullscreenApi();
    restoreFullscreenApi = () => {};
  });

  afterEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActiveUserId(null);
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
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "user-1" },
      student: { name: "Student", targetRole: "Engineer" },
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([skill]);
    mocks.persistVerificationRecord.mockResolvedValue(undefined);
    mocks.persistVerifiedSkillProgress.mockResolvedValue(undefined);
  });

  it.each(sourceCases)(
    "$button accepts its submission, saves a record, and renders the result",
    async ({ method, button, link, notes, instructorName, instructorEmail, outcome }) => {
      mocks.analyzeEvidence.mockResolvedValue(analysisResult(outcome));
      render(<VerifyFlow />);

      fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${button}`) }));
      expect(screen.getByRole("heading", { name: "Attach your evidence" })).toBeInTheDocument();

      if (link) {
        const linkInput = screen.getByLabelText(/URL|link/i);
        fireEvent.change(linkInput, { target: { value: link } });
      }
      if (instructorName) {
        fireEvent.change(screen.getByLabelText("Instructor name"), {
          target: { value: instructorName },
        });
      }
      if (instructorEmail) {
        fireEvent.change(screen.getByLabelText("Instructor institutional email"), {
          target: { value: instructorEmail },
        });
      }
      if (notes) {
        fireEvent.change(
          screen.getByLabelText(
            /Project context|Describe your project|Task, solution|Walkthrough notes|Instructor sign-off details/,
          ),
          { target: { value: notes } },
        );
      }

      fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
      await screen.findByRole("heading", { name: "What we found" });
      expect(mocks.analyzeEvidence).toHaveBeenCalledWith({
        data: expect.objectContaining({
          method,
          ...(link ? { evidenceUrl: link } : {}),
        }),
      });

      fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
      await screen.findByRole("heading", {
        name: outcome === "verified" ? "Python verified" : "Python not verified yet",
      });

      expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
        expect.objectContaining({ method, outcome }),
      );
      expect(screen.getByText(getVerificationMethodLabel(method))).toBeInTheDocument();
      if (method === "instructor-signoff") {
        expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
          expect.objectContaining({
            mentorSignoffToken: expect.any(String),
            mentorName: "Dr. Alex Example",
            mentorEmail: "alex@example.edu",
            evidenceSummary: expect.stringContaining(
              "Instructor: Dr. Alex Example <alex@example.edu>",
            ),
          }),
        );
        expect(screen.getByDisplayValue(/\/signoff\//)).toBeInTheDocument();
      }
      expect(mocks.persistVerifiedSkillProgress).toHaveBeenCalledTimes(
        outcome === "verified" ? 1 : 0,
      );
    },
    15_000,
  );

  it("supports stepper back-navigation and resetting after a result", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("not_verified"));
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
    fireEvent.change(screen.getByLabelText(/Public GitHub repository URL/), {
      target: { value: "https://github.com/example/python-project" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
    await screen.findByRole("heading", { name: "What we found" });
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python not verified yet" });

    fireEvent.click(screen.getByRole("button", { name: "Step 4: Analysis" }));
    expect(screen.getByRole("heading", { name: "What we found" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Step 5: Assessment" }));
    expect(screen.getByRole("heading", { name: "What we found" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Step 3: Attach" }));
    expect(screen.getByRole("heading", { name: "Attach your evidence" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("heading", { name: /How do you want to prove Python/ }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
    fireEvent.change(screen.getByLabelText(/Public GitHub repository URL/), {
      target: { value: "https://github.com/example/python-project" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
    await screen.findByRole("heading", { name: "What we found" });
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python not verified yet" });

    fireEvent.click(screen.getByRole("button", { name: /Start another verification/ }));
    expect(
      screen.getByRole("heading", { name: "Which skill are you proving?" }),
    ).toBeInTheDocument();
  });

  it("accepts an optional oral recording URL with the completed timed defense", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("not_verified"));
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Oral walkthrough/ }));
    const responses = [
      "My approach is to validate the input first, then implement the flow and test the solution.",
      "The trade-off is adding validation steps; an alternative is skipping them, but the benefit is safer behavior.",
      "For an empty input or failure, I would add a boundary test and return a clear error.",
    ];
    for (let index = 0; index < responses.length; index += 1) {
      fireEvent.change(screen.getByLabelText("Your response"), {
        target: { value: responses[index] },
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: index === responses.length - 1 ? /Finish oral defense/ : /Next oral question/,
        }),
      );
    }
    fireEvent.change(screen.getByLabelText(/Optional recording URL/), {
      target: { value: "https://media.example.edu/walkthrough" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Review defense responses/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue to review/ }));

    await screen.findByRole("heading", { name: "What we found" });
    expect(mocks.analyzeEvidence).toHaveBeenCalledWith({
      data: expect.objectContaining({
        method: "oral-walkthrough",
        evidenceUrl: "https://media.example.edu/walkthrough",
      }),
    });
  });

  it("completes live-coding without a URL, blocks large pastes, and saves focus telemetry", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("not_verified"));
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Live-coding check/ }));
    expect(screen.getByText("10:00")).toBeInTheDocument();
    const editor = screen.getByLabelText("Your Python solution");
    fireEvent.paste(editor, {
      clipboardData: { getData: () => "external code ".repeat(5) },
    });
    expect(
      screen.getByText("External pasting is disabled during live-coding checks."),
    ).toBeInTheDocument();

    fireEvent.change(editor, {
      target: {
        value: [
          "def normalize_labels(values):",
          "    output = []",
          "    for value in values:",
          "        if not isinstance(value, str):",
          "            continue",
          "        normalized = value.strip().lower()",
          "        if not normalized:",
          "            continue",
          "        output.append(normalized)",
          "    return output",
        ].join("\n"),
      },
    });
    act(() => window.dispatchEvent(new Event("blur")));
    expect(
      screen.getByRole("heading", { name: "Focus Lost / Session Paused" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume Test (Final Warning)" })).toBeInTheDocument();
    act(() => window.dispatchEvent(new Event("focus")));
    fireEvent.click(screen.getByRole("button", { name: "Resume Test (Final Warning)" }));
    fireEvent.click(screen.getByRole("button", { name: /Run Test Cases/ }));
    expect(await screen.findByText(/100%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue to review/ }));

    await screen.findByRole("heading", { name: "What we found" });
    expect(mocks.analyzeEvidence).toHaveBeenCalledWith({
      data: expect.objectContaining({
        method: "live-coding",
        evidenceUrl: undefined,
        notes: expect.stringContaining("Candidate solution"),
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python verified" });
    expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        analysis: expect.objectContaining({
          integrityStatus: "focus_warning",
          tabSwitchCount: 1,
          awayDurationMs: expect.any(Number),
          submission: expect.objectContaining({
            liveCodingCode: expect.stringContaining("normalize_labels"),
          }),
        }),
      }),
    );
  });

  it("completes oral defense without a recording link or transcript notes", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("not_verified"));
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Oral walkthrough/ }));
    const responses = [
      "My approach is to validate the input first, then implement the flow and test the solution.",
      "The trade-off is adding validation steps; an alternative is skipping them, but the benefit is safer behavior.",
      "For an empty input or failure, I would add a boundary test and return a clear error.",
    ];
    for (let index = 0; index < responses.length; index += 1) {
      fireEvent.change(screen.getByLabelText("Your response"), {
        target: { value: responses[index] },
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: index === responses.length - 1 ? /Finish oral defense/ : /Next oral question/,
        }),
      );
    }
    expect(screen.getByLabelText(/Optional recording URL/)).toHaveValue("");
    expect(screen.getByLabelText(/Additional walkthrough notes/)).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: /Review defense responses/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue to review/ }));

    await screen.findByRole("heading", { name: "What we found" });
    expect(mocks.analyzeEvidence).toHaveBeenCalledWith({
      data: expect.objectContaining({
        method: "oral-walkthrough",
        evidenceUrl: undefined,
        notes: expect.stringContaining("Question 1"),
      }),
    });
  });

  it("accepts a readable local project file and persists file metadata and its excerpt", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("not_verified"));
    render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Upload a project/ }));
    fireEvent.change(screen.getByLabelText(/Describe your project/), {
      target: { value: "A small Python project with input validation and tests." },
    });
    const file = new File(["print('project proof')"], "main.py", { type: "text/x-python" });
    fireEvent.change(screen.getByLabelText(/Local project file/), {
      target: { files: [file] },
    });
    await screen.findByText(/main\.py attached/);
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
    await screen.findByRole("heading", { name: "What we found" });
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python not verified yet" });
    expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        analysis: expect.objectContaining({
          submission: expect.objectContaining({
            uploadedFile: expect.objectContaining({
              name: "main.py",
              textExcerpt: "print('project proof')",
            }),
          }),
        }),
      }),
    );
  });

  it("requires a named instructor, institutional email, and sign-off note", async () => {
    render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Instructor sign-off/ }));
    expect(screen.queryByLabelText(/Recording link|evidence link|URL/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Instructor name"), {
      target: { value: "Dr. Alex Example" },
    });
    fireEvent.change(screen.getByLabelText("Instructor institutional email"), {
      target: { value: "not-an-email" },
    });
    fireEvent.change(screen.getByLabelText(/Instructor sign-off details/), {
      target: { value: "Reviewed the student's Python project." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("valid institutional email address");
    expect(mocks.analyzeEvidence).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Instructor institutional email"), {
      target: { value: "alex@example.edu" },
    });
    fireEvent.change(screen.getByLabelText(/Instructor sign-off details/), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Add instructor sign-off details");
  });

  it("verifies without an artifact when the timed check and scenario both pass", async () => {
    const questions = createSkillAssessment("Python");
    const { container } = render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /Skip Artifact/ }));
    expect(
      screen.getByRole("heading", { name: "Continue with multi-layer verification" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Start timed skill check/ }));
    answerAssessment(container, questions);
    expect(await screen.findByText("100%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enter Fullscreen & Start" }));

    fireEvent.change(screen.getByLabelText("Your structured response"), {
      target: {
        value:
          "First, I would implement a small service with validation and focused tests. I choose this approach because it reduces complexity, although the trade-off is an extra request. For an empty input or timeout, I would return a useful error, add a boundary test, and verify retry behavior.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate scenario/ }));
    expect(await screen.findByText(/Scenario rubric passed/)).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText("Your follow-up"), {
      target: {
        value:
          "The service uses validation because it reduces complexity; I would test its boundary cases.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate follow-up/ }));
    expect((await screen.findAllByText(/Follow-up connects/)).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python verified" });
    expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "verified",
        analysis: expect.objectContaining({
          layers: expect.objectContaining({
            layer1_artifact: expect.objectContaining({ skipped: true, passed: false }),
            layer2_assessment: expect.objectContaining({ passed: true }),
            layer3_scenario: expect.objectContaining({ passed: true }),
          }),
        }),
      }),
    );
    expect(screen.getAllByText("Multi-Layer Verified (2/3)").length).toBeGreaterThan(0);
  });

  it("starts Layer 2 with Python when the profile has no selected skills", async () => {
    mocks.getAuthenticatedSkillProgress.mockResolvedValue([]);
    const { container } = render(<VerifyFlow />);

    const layerTwoButton = await screen.findByRole("button", {
      name: /LAYER 02 • TIMED SKILL CHECK/,
    });
    await waitFor(() => expect(layerTwoButton).toBeEnabled());
    fireEvent.click(layerTwoButton);

    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();
    expect(container.querySelector('[aria-label="Layer 2 skill selector"]')).toHaveTextContent(
      "Testing skill: Python",
    );
    expect(
      screen.queryByText("Choose a skill before starting the timed assessment."),
    ).not.toBeInTheDocument();
    expect(container.querySelector("[data-question-id]")).toBeInTheDocument();
  });

  it("does not start Layer 2 when fullscreen is refused and allows an explicit retry", async () => {
    const api = installFullscreenApi();
    api.request.mockImplementationOnce(function () {
      return Promise.reject(new Error("fullscreen denied"));
    });
    const { container } = render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /LAYER 02 • TIMED SKILL CHECK/,
      }),
    );

    expect(
      await screen.findByText(/Fullscreen mode is required to begin this assessment/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Question 1 of 5/)).not.toBeInTheDocument();
    expect(container.querySelector("[data-question-id]")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Enter Fullscreen & Start" }));
    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();
    expect(api.request).toHaveBeenCalledTimes(2);
  });

  it("locks on fullscreen exit, requires re-entry, and terminates on a second exit", async () => {
    const api = installFullscreenApi();
    const { container } = render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /LAYER 02 • TIMED SKILL CHECK/,
      }),
    );
    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();

    act(() => {
      api.setFullscreenElement(null);
      fireEvent(document, new Event("fullscreenchange"));
    });
    expect(
      await screen.findByRole("heading", { name: "Fullscreen Exited — Session Locked" }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Re-Enter Fullscreen & Resume (Final Warning)",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Fullscreen Exited — Session Locked" }),
      ).toBeNull(),
    );

    act(() => {
      api.setFullscreenElement(null);
      fireEvent(document, new Event("fullscreenchange"));
    });
    expect(
      await screen.findByRole("heading", { name: "Test Terminated — Fullscreen Mode Exited" }),
    ).toBeInTheDocument();
    expect(container.querySelector('[data-integrity-status="flagged"]')).toBeInTheDocument();
  });

  it("locks on a first focus loss and terminates the attempt on a second", async () => {
    const { container } = render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /LAYER 02 • TIMED SKILL CHECK/,
      }),
    );
    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();

    const initialQuestionId = container
      .querySelector("[data-question-id]")
      ?.getAttribute("data-question-id");
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    fireEvent(document, new Event("visibilitychange"));

    const pausedDialog = await screen.findByRole("dialog");
    expect(pausedDialog).toHaveAttribute("data-integrity-status", "focus_warning");
    expect(
      screen.getByRole("heading", { name: "Focus Lost / Session Paused" }),
    ).toBeInTheDocument();
    expect(pausedDialog).toHaveTextContent(/one more focus loss.*terminate/i);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.click(screen.getByRole("button", { name: "Resume Test (Final Warning)" }));
    fireEvent(window, new Event("blur"));

    const terminatedDialog = await screen.findByRole("dialog");
    expect(terminatedDialog).toHaveAttribute("data-integrity-status", "flagged");
    expect(
      screen.getByRole("heading", {
        name: "Test Terminated — Multiple Tab Switches Detected",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/current attempt is marked failed/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restart with fresh questions" }));
    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();
    expect(container.querySelector("[data-question-id]")).not.toHaveAttribute(
      "data-question-id",
      initialQuestionId,
    );

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  it("jumps between standalone layers and saves their combined verification depth", async () => {
    const questions = createSkillAssessment("Python");
    const { container } = render(<VerifyFlow />);

    const scenarioCard = screen.getByRole("button", {
      name: /LAYER 03 • SCENARIO DEFENSE/,
    });
    await screen.findByRole("button", { name: /Python/ });
    fireEvent.click(scenarioCard);
    fireEvent.change(await screen.findByLabelText("Your structured response"), {
      target: {
        value:
          "First, I would implement a small service with validation and focused tests. I choose this approach because it reduces complexity, although the trade-off is an extra request. For an empty input or timeout, I would return a useful error, add a boundary test, and verify retry behavior.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate scenario/ }));
    await screen.findByText(/Scenario rubric passed/);
    fireEvent.change(await screen.findByLabelText("Your follow-up"), {
      target: {
        value:
          "The service uses validation because it reduces complexity; I would test its boundary cases.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate follow-up/ }));
    await screen.findAllByText(/Follow-up connects/);
    expect(scenarioCard).toHaveAttribute("aria-pressed", "true");
    expect(scenarioCard).toHaveTextContent("Passed");
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python partly evidenced" });
    expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        analysis: expect.objectContaining({
          layers: expect.objectContaining({
            layer3_scenario: expect.objectContaining({ passed: true }),
          }),
        }),
      }),
    );

    const assessmentCard = screen.getByRole("button", {
      name: /LAYER 02 • TIMED SKILL CHECK/,
    });
    fireEvent.click(assessmentCard);
    expect(await screen.findByText(/Question 1 of 5 · 01:00/)).toBeInTheDocument();
    answerAssessment(container, questions);
    expect(assessmentCard).toHaveTextContent("Passed");
    expect(screen.getAllByText("Multi-Layer Verified (2/3)").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python verified" });
    expect(mocks.persistVerificationRecord).toHaveBeenCalledTimes(2);
    expect(mocks.persistVerificationRecord).toHaveBeenLastCalledWith(
      expect.objectContaining({
        analysis: expect.objectContaining({
          layers: expect.objectContaining({
            layer2_assessment: expect.objectContaining({ passed: true }),
            layer3_scenario: expect.objectContaining({ passed: true }),
          }),
        }),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /LAYER 01 • PRACTICAL PROOF/ }));
    expect(
      screen.getByRole("heading", { name: /How do you want to prove Python/ }),
    ).toBeInTheDocument();
  });

  it("blocks large scenario pastes and persists focus-integrity flags", async () => {
    render(<VerifyFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /LAYER 03 • SCENARIO DEFENSE/ }));

    const scenarioInput = await screen.findByLabelText("Your structured response");
    fireEvent.paste(scenarioInput, {
      clipboardData: { getData: () => "external answer ".repeat(5) },
    });
    expect(
      screen.getByText("Write your defense in your own words — external pasting is disabled."),
    ).toBeInTheDocument();

    act(() => window.dispatchEvent(new Event("blur")));
    expect(
      screen.getByRole("heading", { name: "Focus Lost / Session Paused" }),
    ).toBeInTheDocument();
    act(() => window.dispatchEvent(new Event("focus")));
    fireEvent.click(screen.getByRole("button", { name: "Resume Test (Final Warning)" }));

    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByText("1 Focus Warning");
    expect(mocks.persistVerificationRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        analysis: expect.objectContaining({
          integrityStatus: "focus_warning",
          tabSwitchCount: 1,
        }),
      }),
    );
  });

  it("shows a clear validation error instead of starting GitHub analysis without a repository", async () => {
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a public GitHub repository URL",
    );
    expect(mocks.analyzeEvidence).not.toHaveBeenCalled();
  });

  it("rejects a non-GitHub URL for repository verification without starting analysis", async () => {
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
    fireEvent.change(screen.getByLabelText(/Public GitHub repository URL/), {
      target: { value: "https://portfolio.example/projects/python" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a public GitHub repository URL",
    );
    expect(mocks.analyzeEvidence).not.toHaveBeenCalled();
  });

  it("shows a persistence error and safely retries a verified result without inserting a duplicate record", async () => {
    mocks.analyzeEvidence.mockResolvedValue(analysisResult("verified"));
    mocks.persistVerifiedSkillProgress
      .mockRejectedValueOnce(new Error("skill progress unavailable"))
      .mockResolvedValueOnce(undefined);
    render(<VerifyFlow />);

    fireEvent.click(await screen.findByRole("button", { name: /Python/ }));
    fireEvent.click(screen.getByRole("button", { name: /^GitHub repository/ }));
    fireEvent.change(screen.getByLabelText(/Public GitHub repository URL/), {
      target: { value: "https://github.com/example/python-project" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run the assessment/ }));
    await screen.findByRole("heading", { name: "What we found" });
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("skill progress unavailable");
    fireEvent.click(screen.getByRole("button", { name: /Save this to my evidence record/ }));
    await screen.findByRole("heading", { name: "Python verified" });

    expect(mocks.persistVerificationRecord).toHaveBeenCalledTimes(1);
    expect(mocks.persistVerifiedSkillProgress).toHaveBeenCalledTimes(2);
  });
});
