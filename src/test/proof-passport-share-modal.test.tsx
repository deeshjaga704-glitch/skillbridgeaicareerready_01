import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Student, VerificationRecord } from "@/lib/skillbridge-store";

vi.mock("@/lib/supabase/profile", () => ({
  getOrCreatePublicPassportSlug: vi.fn().mockResolvedValue("ada-proof"),
}));

import { ProofPassportShareModal } from "@/components/proof-passport-share-modal";

const student: Student = {
  name: "Ada Student",
  yearOfStudy: "Senior",
  targetRole: "Frontend Engineer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const record: VerificationRecord = {
  id: "react-proof",
  token: "react-proof-token",
  skillId: "react",
  skillName: "React",
  studentName: "Ada Student",
  method: "github-repo",
  evidenceSummary: "Built and tested a responsive interface.",
  outcome: "verified",
  signals: [],
  timestamp: "2026-12-01T10:00:00.000Z",
  reason: "Assessment passed.",
  analysis: {
    source: "github",
    overall: 90,
    dimensions: [],
    facts: {},
    warnings: [],
    originality: {
      aiLikelihoodScore: 20,
      originalityVerdict: "authentic",
      signals: [],
      telemetry: {
        pasteAttempts: 0,
        tabSwitchCount: 0,
        fullscreenExits: 0,
        charsPerSecond: 0,
        backspaceCount: 0,
        revisionsCount: 0,
        activeTypingMs: 0,
      },
    },
  },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("proof passport share card", () => {
  it("shows verification depth, originality, signature, and a LinkedIn caption", async () => {
    render(
      <ProofPassportShareModal
        student={student}
        record={record}
        records={[record]}
        triggerLabel="Share Proof Card"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Share Proof Card" }));

    expect(await screen.findByRole("button", { name: "Download PNG" })).toBeInTheDocument();
    expect(screen.getByText("Verified by SkillBridgeAI")).toBeInTheDocument();
    expect(screen.getByText("Originality score: 80%")).toBeInTheDocument();
    const caption = screen.getByLabelText("LinkedIn summary") as HTMLTextAreaElement;
    await waitFor(() => expect(caption.value).toContain("Verified by SkillBridgeAI"));
    expect(caption.value).toContain("Originality score: 80%");
    expect(screen.getByRole("button", { name: "Copy LinkedIn Post Caption" })).toBeInTheDocument();
  });
});
