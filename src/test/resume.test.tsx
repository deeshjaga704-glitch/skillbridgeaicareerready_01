import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildResumeContent,
  createResumeMarkdown,
  createResumePlainText,
} from "@/lib/resume-content";
import { applyHumanizedResumeFix, scanResume } from "@/lib/resume-scan";
import type { Skill, Student, VerificationRecord } from "@/lib/skillbridge-store";

const mocks = vi.hoisted(() => ({
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedSkillProgress: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
  getPublicProofPassportBySlug: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useParams: () => ({ slug: "ada-student-proof" }),
  }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => (
    <a href={to}>{children}</a>
  ),
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

vi.mock("@/components/editorial-ribbon-accent", () => ({
  EditorialRibbonAccent: () => null,
}));

vi.mock("@/components/brand-logo", () => ({
  BrandLogo: () => <span>SkillBridgeAI</span>,
}));

vi.mock("@/components/verification-badge", () => ({
  VerificationBadge: () => null,
}));

vi.mock("@/components/verification-depth-badge", () => ({
  VerificationDepthBadge: () => null,
}));

vi.mock("@/components/proof-passport-share-modal", () => ({
  ProofPassportShareModal: ({ onSlugReady }: { onSlugReady?: (slug: string) => void }) => (
    <button type="button" onClick={() => onSlugReady?.("ada-student-proof")}>
      Create public proof link
    </button>
  ),
}));

vi.mock("@/components/verification-integrity-badge", () => ({
  VerificationIntegrityBadge: () => null,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedSkillProgress: mocks.getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
  getPublicProofPassportBySlug: mocks.getPublicProofPassportBySlug,
}));

import { Route as ResumeRoute } from "@/routes/resume";
import { Route as PublicProofRoute } from "@/routes/p.$slug";

const student: Student = {
  name: "Ada Student",
  email: "ada@example.com",
  yearOfStudy: "Final year",
  targetRole: "Full-Stack Developer",
  createdAt: "2026-01-01",
};

const skills: Skill[] = [
  {
    id: "react",
    name: "React",
    status: "verified",
    source: "project",
  },
  {
    id: "typescript",
    name: "TypeScript",
    status: "verified",
    source: "project",
  },
  {
    id: "claimed-sql",
    name: "SQL",
    status: "claimed",
    source: "manual",
  },
];

const record: VerificationRecord = {
  id: "record-atlas",
  token: "proof-token",
  skillId: "react",
  skillName: "React",
  studentName: "Ada Student",
  method: "github-repo",
  evidenceSummary:
    "Built the dashboard API with React and TypeScript. Leveraged cutting-edge practices; [Insert metric].",
  outcome: "verified",
  signals: [],
  timestamp: "2026-12-01T10:00:00.000Z",
  reason: "Repository evidence passed review.",
  analysis: {
    source: "github",
    overall: 88,
    dimensions: [],
    facts: {},
    warnings: [],
    layers: {
      layer1_artifact: { completed: true, passed: true },
      layer2_assessment: { completed: true, passed: true },
    },
    repoContextSignals: {
      projectName: "Student Project Atlas",
      technologies: ["React", "TypeScript"],
      architectureComponents: ["API"],
      files: ["src/App.tsx", "src/api/client.ts"],
    },
    submission: {
      oralDefenseResponses: [
        "I chose a queue limit to keep memory bounded, trading some throughput for predictable latency.",
      ],
    },
  },
};

let clipboardDescriptor: PropertyDescriptor | undefined;

describe("evidence-based resume content", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "student-1" },
      student,
    });
    mocks.getAuthenticatedSkillProgress.mockResolvedValue(skills);
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([record]);
    mocks.getPublicProofPassportBySlug.mockResolvedValue({
      name: "Ada Student",
      targetRole: "Full-Stack Developer",
      records: [],
      readinessScore: 0,
    });
  });

  afterEach(() => {
    cleanup();
    if (clipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
      clipboardDescriptor = undefined;
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("uses verified skills, artifact details, verification depth, and the student's trade-off", () => {
    const content = buildResumeContent({
      student,
      skills,
      records: [record],
      voice: "direct-technical",
    });
    const markdown = createResumeMarkdown(content);
    const plainText = createResumePlainText(content);
    const output = `${content.summary}\n${content.projects.flatMap((project) => project.evidenceBullets).join("\n")}\n${markdown}\n${plainText}`;

    expect(content.summary.split(/[.!?](?:\s|$)/).filter(Boolean)).toHaveLength(2);
    expect(content.summary).toContain("Full-Stack Developer");
    expect(output).toContain("React");
    expect(output).toContain("TypeScript");
    expect(output).toContain("Student Project Atlas");
    expect(output).toContain("src/App.tsx");
    expect(output).toContain("Layer 1 artifact");
    expect(output).toContain("Layer 2 assessment");
    expect(output).toContain("queue limit");
    expect(output).not.toMatch(
      /spearheaded|leveraged|utilized|synergy|cutting-edge|passionate|results-driven|dynamic team player|delve|fostered/i,
    );
    expect(output).not.toMatch(/\[(?:insert|placeholder|metric|todo)[^\]]*\]/i);
    expect(markdown).toContain("\n\n## Verified Project Work\n\n### Student Project Atlas");
    expect(plainText).not.toContain("## ");
    expect(markdown).toContain("\n\n---\n\nVerified by SkillBridgeAI");
    expect(plainText).toContain("\n\n---\n\nVerified by SkillBridgeAI");
  });

  it("keeps claimed skills separate and supports a concise fresher voice", () => {
    const content = buildResumeContent({
      student,
      skills,
      records: [record],
      voice: "fresher-internship",
      includeClaimed: true,
    });

    expect(content.summary).toMatch(/^Applying for Full-Stack Developer roles/);
    expect(content.summary).toContain("Built Student Project Atlas");
    expect(content.selfReportedSkills).toEqual(["SQL"]);
    expect(createResumeMarkdown(content)).toContain("## Self-Reported Skills\n\nSQL");
  });

  it("flags missing measurable outcomes and applies a fact-grounded project fix", () => {
    const content = buildResumeContent({
      student,
      skills,
      records: [record],
      voice: "direct-technical",
    });
    const findings = scanResume(content, student.targetRole, ["React", "TypeScript"]);

    expect(findings.map((finding) => finding.id)).toContain("metrics");
    expect(findings).toHaveLength(2);
    const fixed = applyHumanizedResumeFix(content);
    expect(fixed.projects[0].evidenceBullets.at(-1)).toBe(
      "Validated React in Student Project Atlas; 2/3 verification layers passed (Multi-Layer Verified (2/3)).",
    );
    expect(fixed.projects[0].evidenceBullets.at(-1)).not.toMatch(/\d+%/);
  });

  it("updates the preview when the Resume Voice selector changes", async () => {
    const ResumePage = ResumeRoute.options.component;
    if (!ResumePage) throw new Error("Resume route component was not registered.");
    render(<ResumePage />);

    expect(await screen.findByText(/Targeting Full-Stack Developer roles/)).toBeInTheDocument();
    expect(screen.getByText("Verified by SkillBridgeAI")).toBeInTheDocument();
    const subtitle = screen.getByText(
      "Evidence-backed skills are included by default. Claims stay clearly labelled.",
    );
    expect(subtitle).toHaveClass("max-w-xl", "text-base", "leading-relaxed");
    const toolbar = screen.getByRole("button", { name: "60-Second Recruiter Scan" }).parentElement;
    expect(toolbar).toHaveClass("flex", "flex-wrap", "items-center", "gap-2.5");
    const voiceLabel = screen.getByText("Resume Voice");
    expect(voiceLabel.tagName).toBe("P");
    expect(voiceLabel).toHaveClass("mb-2", "block", "text-xs", "font-medium");

    const fresherVoice = screen.getByRole("button", { name: "Concise Fresher / Internship" });
    fireEvent.click(fresherVoice);

    await waitFor(() => {
      expect(fresherVoice).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText(/Applying for Full-Stack Developer roles/)).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: "Copy Markdown" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy plain text" })).toBeInTheDocument();

    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy Markdown" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining("\n\n---\n\nVerified by SkillBridgeAI"),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create public proof link" }));
    expect(screen.getByRole("link", { name: "View public proof portfolio" })).toBeInTheDocument();
  });

  it("runs the local recruiter scan and adds a grounded humanized bullet", async () => {
    const ResumePage = ResumeRoute.options.component;
    if (!ResumePage) throw new Error("Resume route component was not registered.");
    render(<ResumePage />);

    await screen.findByText(/Targeting Full-Stack Developer roles/);
    fireEvent.click(screen.getByRole("button", { name: "60-Second Recruiter Scan" }));
    expect(await screen.findByText("No measurable project result is recorded")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply Humanized Fix" }));

    expect(
      screen.getByText(
        "Validated React in Student Project Atlas; 2/3 verification layers passed (Multi-Layer Verified (2/3)).",
      ),
    ).toBeInTheDocument();
  });

  it("shows the SkillBridgeAI signature on the public proof page", async () => {
    const PublicProofPage = PublicProofRoute.options.component;
    if (!PublicProofPage) throw new Error("Public proof route component was not registered.");
    render(<PublicProofPage />);

    expect(await screen.findByText("Verified by SkillBridgeAI")).toBeInTheDocument();
    expect(mocks.getPublicProofPassportBySlug).toHaveBeenCalledWith("ada-student-proof");
  });
});
