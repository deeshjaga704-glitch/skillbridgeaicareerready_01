import { describe, expect, it } from "vitest";
import { createCampusCsv, getCampusTrackStreakLeaderboard } from "@/lib/campus-data";

describe("campus snapshot export", () => {
  it("exports the student's current readiness snapshot as escaped CSV", () => {
    const csv = createCampusCsv({
      targetRole: 'ML Engineer "Applied"',
      track: "ML Engineer",
      readinessLow: 68,
      readinessHigh: 75,
      verifiedSkillCount: 3,
      streakDays: 8,
    });
    expect(csv).toContain('"Metric","Value"');
    expect(csv).toContain('"Target role","ML Engineer ""Applied"""');
    expect(csv).toContain('"Engineering track","ML Engineer"');
    expect(csv).toContain('"Readiness range","68–75%"');
    expect(csv).toContain('"Verified skills","3"');
    expect(csv).toContain('"Daily proof streak","8 days"');
  });

  it("only lists the student's anonymous streak after opting in", () => {
    const student = { track: "Data Analyst" as const, streakDays: 8 };
    expect(getCampusTrackStreakLeaderboard(false, student)).toEqual([]);

    const optedInLeader = getCampusTrackStreakLeaderboard(true, student).find(
      (leader) => leader.source === "you",
    );
    expect(optedInLeader).toEqual({
      track: "Data Analyst",
      handle: "You (anonymous)",
      streakDays: 8,
      source: "you",
    });
  });
});
