import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedProfile: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
}));

import { Route } from "@/routes/campus";
import {
  completeDailyProofSprint,
  getDailyProofSprintDate,
  saveSkills,
  saveStudent,
  setActiveUserId,
} from "@/lib/skillbridge-store";

describe("campus personal readiness page", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId(null);
    vi.clearAllMocks();

    setActiveUserId("campus-student");
    saveStudent({
      name: "Ada Student",
      yearOfStudy: "Senior",
      targetRole: "ML Engineer",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    saveSkills([
      { id: "python", name: "Python", status: "verified", source: "manual" },
      { id: "ml", name: "Machine Learning", status: "verified", source: "manual" },
      { id: "sql", name: "SQL", status: "needs-evidence", source: "manual" },
    ]);

    const today = getDailyProofSprintDate();
    const sprintDate = (offset: number) => {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    completeDailyProofSprint(sprintDate(-2));
    completeDailyProofSprint(sprintDate(-1));
    completeDailyProofSprint(sprintDate(0));
    mocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "campus-student" },
      student: {
        name: "Ada Student",
        yearOfStudy: "Senior",
        targetRole: "ML Engineer",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });
  });

  it("uses cached student metrics and adds the real track streak only after opt-in", async () => {
    const CampusPage = Route.options.component;
    if (!CampusPage) throw new Error("Campus route component was not registered.");
    render(<CampusPage />);

    const streakSwitch = screen.getByRole("switch", {
      name: "Show my streak on Campus Track Leaderboard",
    });
    await waitFor(() => expect(streakSwitch).toBeEnabled());

    expect(screen.queryByText(/Illustrative demo data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/sample|demo/i)).not.toBeInTheDocument();
    expect(screen.getByText("Your Track Readiness")).toBeInTheDocument();

    const readinessSection = screen.getByRole("region", { name: "Your SkillBridge readiness" });
    const verifiedMetric = within(readinessSection).getByText("Verified skills").closest("article");
    if (!verifiedMetric) throw new Error("The verified skill metric was not rendered.");
    expect(within(verifiedMetric).getByText("2")).toBeInTheDocument();

    const readinessMetric = within(readinessSection)
      .getByText("Readiness score")
      .closest("article");
    if (!readinessMetric) throw new Error("The readiness metric was not rendered.");
    expect(within(readinessMetric).getByText(/\d+–\d+%/)).toBeVisible();

    expect(within(readinessSection).getByText("3 days")).toBeInTheDocument();
    expect(screen.queryByText("You (anonymous)")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Weekly Track Sprint" })).not.toBeInTheDocument();

    fireEvent.click(streakSwitch);

    const anonymousEntry = await screen.findByText("You (anonymous)");
    expect(anonymousEntry).toBeInTheDocument();
    const row = anonymousEntry.closest("tr");
    if (!row) throw new Error("The anonymous streak row was not rendered.");
    expect(row).toHaveTextContent("ML Engineer");
    expect(row).toHaveTextContent("3 days");
    const weeklySprint = screen.getByRole("region", { name: "Weekly Track Sprint" });
    expect(within(weeklySprint).getByText("ML Engineer")).toBeInTheDocument();
    expect(weeklySprint.textContent).toContain("0 verified proofs this week");
    expect(within(weeklySprint).getByText("Streak rank #1")).toBeInTheDocument();
    expect(screen.queryByText(/Illustrative demo data/i)).not.toBeInTheDocument();
  });
});
