import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedProfile: vi.fn(),
  getAuthenticatedVerificationRecords: vi.fn(),
  getRecords: vi.fn(),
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
    search?: { skill?: string };
    [key: string]: unknown;
  }) => (
    <a href={to} data-skill={search?.skill} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/proof-passport-share-modal", () => ({
  ProofPassportShareModal: () => null,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
  getAuthenticatedVerificationRecords: mocks.getAuthenticatedVerificationRecords,
}));

vi.mock("@/lib/skillbridge-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/skillbridge-store")>()),
  getRecords: mocks.getRecords,
}));

import { Route } from "@/routes/evidence";
import type { VerificationRecord } from "@/lib/skillbridge-store";

describe("evidence local fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders locally saved legacy evidence when remote records cannot be loaded", async () => {
    const record: VerificationRecord = {
      id: "legacy-python",
      token: "legacy-token",
      skillId: "student-1:Python",
      skillName: "Python",
      studentName: "Ada Student",
      method: "github-repo",
      evidenceSummary: "Legacy repository proof",
      outcome: "verified",
      signals: [],
      timestamp: "2025-01-10T12:00:00.000Z",
      reason: "",
    };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getAuthenticatedProfile.mockRejectedValue(new Error("profile unavailable"));
    mocks.getAuthenticatedVerificationRecords.mockRejectedValue(
      new Error("PGRST204: optional columns missing"),
    );
    mocks.getRecords.mockReturnValue([record]);

    try {
      const EvidenceComponent = Route.options.component;
      if (!EvidenceComponent) throw new Error("Evidence route component was not registered.");
      render(<EvidenceComponent />);

      expect(await screen.findByRole("heading", { name: "Python" })).toBeInTheDocument();
      expect(screen.getByText("Legacy repository proof")).toBeInTheDocument();
      expect(screen.getByText("Clean Session • 0 Tab Switches")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Refresh Ready" })).toHaveAttribute(
        "href",
        "/verify",
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Showing locally saved evidence while remote account data is unavailable.",
      );
      expect(consoleError).toHaveBeenCalledTimes(2);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("shows a fresh verification age for recently verified evidence", async () => {
    const record: VerificationRecord = {
      id: "fresh-python",
      token: "fresh-token",
      skillId: "student-1:Python",
      skillName: "Python",
      studentName: "Ada Student",
      method: "github-repo",
      evidenceSummary: "Recently verified repository proof",
      outcome: "verified",
      signals: [],
      timestamp: new Date().toISOString(),
      reason: "",
    };
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "student-1" },
      student: { name: "Ada Student" },
    });
    mocks.getAuthenticatedVerificationRecords.mockResolvedValue([record]);
    mocks.getRecords.mockReturnValue([]);

    const EvidenceComponent = Route.options.component;
    if (!EvidenceComponent) throw new Error("Evidence route component was not registered.");
    render(<EvidenceComponent />);

    expect(await screen.findByText("Fresh • Verified 0d ago")).toBeInTheDocument();
  });
});
