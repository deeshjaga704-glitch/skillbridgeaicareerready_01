import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResumeSkillExtraction } from "@/components/resume-skill-extraction";

const mocks = vi.hoisted(() => ({
  extract: vi.fn(),
  saveClaimedSkills: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    ...props
  }: {
    children: React.ReactNode;
    to: string;
    [key: string]: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/resume-extract.functions", () => ({
  extractResumeSkills: mocks.extract,
}));

vi.mock("@/lib/supabase/profile", () => ({
  saveAuthenticatedClaimedSkills: mocks.saveClaimedSkills,
}));

vi.mock("@/lib/skillbridge-store", () => ({
  addClaimedSkills: vi.fn(),
  saveResumeMeta: vi.fn(),
  pushActivity: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

describe("ResumeSkillExtraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.saveClaimedSkills.mockResolvedValue({ skills: [], addedCount: 1 });
    mocks.extract.mockResolvedValue({
      skills: [{ name: "TypeScript", category: "technical", evidenceHint: "Mentioned in profile" }],
      roles: [{ role: "Frontend Engineer", match: 80, why: "Strong frontend signals" }],
    });
  });

  it("submits pasted resume text through the existing extraction flow", async () => {
    const resumeText =
      "Frontend engineer with experience building accessible React applications, testing interfaces, and maintaining TypeScript services.";
    render(<ResumeSkillExtraction />);

    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: resumeText },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));

    await waitFor(() => expect(mocks.extract).toHaveBeenCalledOnce());
    expect(mocks.extract).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fileName: "pasted-resume.txt",
          mimeType: "text/plain",
          data: btoa(resumeText),
        }),
      }),
    );
    expect(await screen.findByText("Detected skills")).toBeInTheDocument();
    expect(screen.getByText("Not mentioned for Frontend Engineer")).toBeInTheDocument();
  });

  it("normalizes pasted text and caps the server payload at 12,000 characters", async () => {
    const resumeText = "React   developer\n\n\n".repeat(1_200);
    render(<ResumeSkillExtraction />);

    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: resumeText },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));

    await waitFor(() => expect(mocks.extract).toHaveBeenCalledOnce());
    const request = mocks.extract.mock.calls[0]?.[0] as {
      data: { data: string; fileName: string };
    };
    const sentText = atob(request.data.data);

    expect(request.data.fileName).toBe("pasted-resume.txt");
    expect(sentText).toHaveLength(12_000);
    expect(sentText).not.toMatch(/ {2,}|\n{3,}/);
  });

  it("shows a clear notice when the server falls back to local analysis", async () => {
    mocks.extract.mockResolvedValueOnce({
      skills: [{ name: "React", category: "technical", evidenceHint: "Mentioned in resume" }],
      roles: [{ role: "Frontend Engineer", match: 52, why: "React keyword found" }],
      projects: [],
      analysisSource: "local",
      notice: "AI analysis timed out. Showing your local keyword scan.",
    });
    render(<ResumeSkillExtraction />);

    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: "React developer with experience building web applications." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "AI analysis timed out. Showing your local keyword scan",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry AI Scan" }));
    await waitFor(() => expect(mocks.extract).toHaveBeenCalledTimes(2));
    expect(mocks.extract.mock.calls[1]?.[0]).toEqual(mocks.extract.mock.calls[0]?.[0]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry AI Scan" })).toBeNull());
  });

  it("saves extracted claims and links directly to the dashboard", async () => {
    const resumeText = "Frontend engineer with React and TypeScript application experience.";
    render(<ResumeSkillExtraction />);

    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paste resume text" }), {
      target: { value: resumeText },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyse pasted text" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save 1 to Claimed Skills" }));

    await waitFor(() =>
      expect(mocks.saveClaimedSkills).toHaveBeenCalledWith([
        { name: "TypeScript", category: "technical" },
      ]),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Saved 1 skills to your profile");
    expect(screen.getByRole("link", { name: "View dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });
});
