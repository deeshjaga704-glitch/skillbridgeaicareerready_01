export type CampusTrack =
  "ML Engineer" | "Full-Stack Developer" | "Data Analyst" | "Cloud / DevOps";

export type CampusSnapshot = {
  targetRole: string;
  track: CampusTrack;
  readinessLow: number;
  readinessHigh: number;
  verifiedSkillCount: number;
  streakDays: number;
};

export type CampusStreakLeader = {
  track: CampusTrack;
  handle: "You (anonymous)";
  streakDays: number;
  source: "you";
};

export function getCampusTrackStreakLeaderboard(
  optedIn: boolean,
  student?: { track: CampusTrack; streakDays: number },
): CampusStreakLeader[] {
  if (!optedIn || !student) return [];
  return [
    {
      track: student.track,
      handle: "You (anonymous)",
      streakDays: Math.max(0, Math.floor(student.streakDays)),
      source: "you",
    },
  ];
}

export function createCampusCsv(snapshot: CampusSnapshot) {
  const rows = [
    ["Metric", "Value"],
    ["Target role", snapshot.targetRole],
    ["Engineering track", snapshot.track],
    ["Readiness range", `${snapshot.readinessLow}–${snapshot.readinessHigh}%`],
    ["Verified skills", String(snapshot.verifiedSkillCount)],
    ["Daily proof streak", `${snapshot.streakDays} days`],
  ];
  return rows
    .map((row) => row.map((field) => `"${field.replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
}
