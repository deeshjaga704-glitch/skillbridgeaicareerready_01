import { beforeEach, describe, expect, it } from "vitest";
import {
  createDailyProofSprintCalendarReminder,
  completeDailyMicroChallenge,
  completeDailyProofSprint,
  completeWeeklyQuestTask,
  getDailyProofSprintDate,
  getDailyProofSprintWeekDates,
  getDailyProofSprintState,
  getWeeklyQuestProgress,
  recordWeeklyHrDefenseReply,
  setDailyProofSprintLeaderboardOptIn,
  setActiveUserId,
} from "@/lib/skillbridge-store";

describe("daily proof sprint persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  it("defaults existing profiles to zero streak and no completion date", () => {
    expect(getDailyProofSprintState()).toEqual({
      dailyStreakCount: 0,
      activeSprintDays: 0,
      lastSprintCompletedDate: null,
      weeklyCompletedDates: [],
      freezeProtectedDates: [],
      weeklyXp: 0,
      streakFreezes: 0,
      microChallengeCompletedDates: [],
      optInTrackLeaderboard: false,
    });
  });

  it("adds safe defaults when reading legacy sprint records", () => {
    localStorage.setItem(
      "skillbridge:daily-proof-sprint:v1",
      JSON.stringify({
        dailyStreakCount: 3,
        lastSprintCompletedDate: "2026-12-02",
      }),
    );
    expect(getDailyProofSprintState("2026-12-05")).toEqual({
      dailyStreakCount: 3,
      activeSprintDays: 3,
      lastSprintCompletedDate: "2026-12-02",
      weeklyCompletedDates: ["2026-12-02"],
      freezeProtectedDates: [],
      weeklyXp: 25,
      streakFreezes: 0,
      microChallengeCompletedDates: [],
      optInTrackLeaderboard: false,
    });
  });

  it("increments once per day, continues consecutive streaks, and resets after a missed day", () => {
    expect(completeDailyProofSprint("2026-12-01")).toEqual({
      dailyStreakCount: 1,
      activeSprintDays: 1,
      lastSprintCompletedDate: "2026-12-01",
      weeklyCompletedDates: ["2026-12-01"],
      freezeProtectedDates: [],
      weeklyXp: 25,
      streakFreezes: 0,
      microChallengeCompletedDates: [],
      optInTrackLeaderboard: false,
    });
    expect(completeDailyProofSprint("2026-12-01").dailyStreakCount).toBe(1);
    expect(completeDailyProofSprint("2026-12-02").dailyStreakCount).toBe(2);
    expect(completeDailyProofSprint("2026-12-04").dailyStreakCount).toBe(1);
    expect(getDailyProofSprintState("2026-12-04")).toMatchObject({
      dailyStreakCount: 1,
      lastSprintCompletedDate: "2026-12-04",
      weeklyCompletedDates: ["2026-12-01", "2026-12-02", "2026-12-04"],
      weeklyXp: 75,
    });
  });

  it("earns and consumes a freeze to preserve the streak after exactly one missed day", () => {
    for (let day = 7; day <= 11; day += 1) {
      completeDailyProofSprint(`2026-12-${String(day).padStart(2, "0")}`);
    }
    expect(getDailyProofSprintState("2026-12-11").streakFreezes).toBe(1);

    const resumedState = completeDailyProofSprint("2026-12-13");
    expect(resumedState).toMatchObject({
      dailyStreakCount: 6,
      activeSprintDays: 5,
      lastSprintCompletedDate: "2026-12-13",
      weeklyCompletedDates: [
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10",
        "2026-12-11",
        "2026-12-13",
      ],
      weeklyXp: 150,
      freezeProtectedDates: ["2026-12-12"],
      streakFreezes: 0,
    });
    expect(getDailyProofSprintWeekDates("2026-12-13")).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
  });

  it("persists leaderboard opt-in alongside the daily sprint state", () => {
    completeDailyProofSprint("2026-12-01");
    expect(setDailyProofSprintLeaderboardOptIn(true, "2026-12-01")).toMatchObject({
      dailyStreakCount: 1,
      weeklyXp: 25,
      optInTrackLeaderboard: true,
    });
    expect(getDailyProofSprintState("2026-12-01").optInTrackLeaderboard).toBe(true);
  });

  it("limits the freeze bank to two and protects a missed day only after a two-day streak", () => {
    for (let day = 1; day <= 15; day += 1) {
      completeDailyProofSprint(`2026-12-${String(day).padStart(2, "0")}`);
    }
    expect(getDailyProofSprintState("2026-12-15").streakFreezes).toBe(2);
    const protectedState = completeDailyProofSprint("2026-12-17");
    expect(protectedState.streakFreezes).toBe(1);
    expect(protectedState.freezeProtectedDates).toContain("2026-12-16");

    localStorage.clear();
    setActiveUserId(null);
    completeDailyProofSprint("2026-12-01");
    const afterShortStreak = completeDailyProofSprint("2026-12-03");
    expect(afterShortStreak.dailyStreakCount).toBe(1);
    expect(afterShortStreak.streakFreezes).toBe(0);
    expect(afterShortStreak.freezeProtectedDates).toEqual([]);
  });

  it("earns freezes after five active sprint days, excluding a protected day", () => {
    localStorage.setItem(
      "skillbridge:daily-proof-sprint:v1",
      JSON.stringify({
        dailyStreakCount: 4,
        activeSprintDays: 4,
        lastSprintCompletedDate: "2026-12-04",
        weeklyCompletedDates: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
        streakFreezes: 1,
      }),
    );
    const protectedDay = completeDailyProofSprint("2026-12-06");
    expect(protectedDay).toMatchObject({
      dailyStreakCount: 5,
      activeSprintDays: 4,
      streakFreezes: 0,
    });
    const fifthActiveDay = completeDailyProofSprint("2026-12-07");
    expect(fifthActiveDay).toMatchObject({ activeSprintDays: 5, streakFreezes: 1 });
  });

  it("awards the daily micro-challenge only once and includes its XP", () => {
    const first = completeDailyMicroChallenge("2026-12-01");
    expect(first.weeklyXp).toBe(20);
    expect(completeDailyMicroChallenge("2026-12-01")).toBe(first);
    expect(completeDailyProofSprint("2026-12-01").weeklyXp).toBe(45);
  });

  it("tracks the three weekly quest tasks and awards the momentum bonus once complete", () => {
    completeWeeklyQuestTask("verifiedSkill", "2026-12-02");
    completeWeeklyQuestTask("evidenceArtifact", "2026-12-02");
    expect(getWeeklyQuestProgress("2026-12-02")).toMatchObject({
      verifiedSkill: true,
      evidenceArtifact: true,
      hrDefenseReplies: 0,
      bonusAwarded: false,
    });

    recordWeeklyHrDefenseReply("2026-12-02");
    recordWeeklyHrDefenseReply("2026-12-02");
    const complete = recordWeeklyHrDefenseReply("2026-12-02");
    expect(complete.hrDefenseReplies).toBe(3);
    expect(complete.bonusAwarded).toBe(true);
    expect(recordWeeklyHrDefenseReply("2026-12-02").hrDefenseReplies).toBe(3);
    expect(getWeeklyQuestProgress("2026-12-07")).toMatchObject({
      verifiedSkill: false,
      evidenceArtifact: false,
      hrDefenseReplies: 0,
      bonusAwarded: false,
    });
  });

  it("generates a recurring three-minute calendar reminder for the dashboard", () => {
    const date = new Date(2026, 11, 5, 12, 0);
    const calendar = createDailyProofSprintCalendarReminder(
      "https://skillbridge.example/dashboard",
      date,
    );
    expect(calendar).toContain("BEGIN:VCALENDAR");
    expect(calendar).toContain("DTSTART:20261205T180000");
    expect(calendar).toContain("DURATION:PT3M");
    expect(calendar).toContain("RRULE:FREQ=DAILY");
    expect(calendar).toContain("URL:https://skillbridge.example/dashboard");
    expect(calendar).toContain("END:VCALENDAR");
  });

  it("keeps streak data isolated per authenticated user", () => {
    setActiveUserId("student-a");
    completeDailyProofSprint("2026-12-01");
    setActiveUserId("student-b");
    expect(getDailyProofSprintState("2026-12-01").dailyStreakCount).toBe(0);
    setActiveUserId("student-a");
    expect(getDailyProofSprintState("2026-12-01").dailyStreakCount).toBe(1);
  });

  it("formats the current local calendar date as a stable daily key", () => {
    expect(getDailyProofSprintDate(new Date(2026, 11, 5, 23, 59))).toBe("2026-12-05");
  });
});
