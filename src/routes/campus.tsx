import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Download, Flame } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { createCampusCsv, getCampusTrackStreakLeaderboard } from "@/lib/campus-data";
import {
  computeReadiness,
  getActiveUserId,
  getConnections,
  getDailyProofSprintState,
  getDailyProofSprintDate,
  getDailyProofSprintWeekDates,
  getRecords,
  getSkills,
  getStudent,
  setActiveUserId,
  setDailyProofSprintLeaderboardOptIn,
  type DailyProofSprintState,
  type Student,
} from "@/lib/skillbridge-store";
import { roleReadiness, scoreFactors } from "@/lib/skillbridge-evidence";
import { getAuthenticatedProfile } from "@/lib/supabase/profile";

export const Route = createFileRoute("/campus")({
  head: () => ({
    meta: [
      { title: "Your Track Readiness — SkillBridge AI" },
      {
        name: "description",
        content: "Your verified readiness, target engineering track, and opt-in proof streak.",
      },
    ],
  }),
  component: CampusPage,
});

type CampusTrack = "ML Engineer" | "Full-Stack Developer" | "Data Analyst" | "Cloud / DevOps";

function trackForTargetRole(targetRole?: string): CampusTrack {
  const role = targetRole?.toLowerCase() ?? "";
  if (role.includes("machine learning") || role.includes("ml engineer") || role.includes("ai ")) {
    return "ML Engineer";
  }
  if (role.includes("data") || role.includes("analyst")) return "Data Analyst";
  if (role.includes("cloud") || role.includes("devops") || role.includes("reliability")) {
    return "Cloud / DevOps";
  }
  return "Full-Stack Developer";
}

function CampusPage() {
  const [student, setStudent] = useState<Student | null>(getStudent);
  const [skills, setSkills] = useState(getSkills);
  const [records, setRecords] = useState(getRecords);
  const [connections, setConnections] = useState(getConnections);
  const [sprintState, setSprintState] = useState<DailyProofSprintState>(getDailyProofSprintState);
  const [profileLoaded, setProfileLoaded] = useState(() => Boolean(getActiveUserId()));
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAuthenticatedProfile()
      .then(({ user, student: profileStudent }) => {
        if (!active) return;
        setActiveUserId(user.id);
        setStudent(profileStudent ?? getStudent());
        setSkills(getSkills());
        setRecords(getRecords());
        setConnections(getConnections());
        setSprintState(getDailyProofSprintState());
        setProfileError(null);
        setProfileLoaded(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Could not load the campus leaderboard profile.", error);
        setProfileError("Your opt-in streak could not be refreshed right now.");
        setProfileLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const targetRole = student?.targetRole?.trim() || "Target role not set";
  const studentTrack = useMemo(
    () => trackForTargetRole(student?.targetRole),
    [student?.targetRole],
  );
  const connectedAccountCount = useMemo(
    () => connections.filter((connection) => connection.connected).length,
    [connections],
  );
  const readiness = useMemo(
    () =>
      computeReadiness(
        skills,
        scoreFactors(skills, student?.targetRole, connectedAccountCount, records),
      ),
    [connectedAccountCount, records, skills, student?.targetRole],
  );
  const verifiedSkillCount = useMemo(
    () => skills.filter((skill) => skill.status === "verified").length,
    [skills],
  );
  const snapshot = useMemo(
    () => ({
      targetRole,
      track: studentTrack,
      readinessLow: readiness.low,
      readinessHigh: readiness.high,
      verifiedSkillCount,
      streakDays: sprintState.dailyStreakCount,
    }),
    [
      readiness.high,
      readiness.low,
      sprintState.dailyStreakCount,
      studentTrack,
      targetRole,
      verifiedSkillCount,
    ],
  );
  const streakLeaders = useMemo(
    () =>
      getCampusTrackStreakLeaderboard(sprintState.optInTrackLeaderboard, {
        track: studentTrack,
        streakDays: sprintState.dailyStreakCount,
      }),
    [sprintState.dailyStreakCount, sprintState.optInTrackLeaderboard, studentTrack],
  );
  const weeklyTrackProofCount = useMemo(() => {
    const today = getDailyProofSprintDate();
    const weekStart = getDailyProofSprintWeekDates(today)[0];
    const trackSkills = new Set(
      roleReadiness(skills, student?.targetRole).reqs.map((requirement) =>
        requirement.skill.toLowerCase(),
      ),
    );
    return records.filter((record) => {
      const recordDate = record.timestamp.slice(0, 10);
      return (
        record.outcome === "verified" &&
        recordDate >= weekStart &&
        recordDate <= today &&
        trackSkills.has(record.skillName.toLowerCase())
      );
    }).length;
  }, [records, skills, student?.targetRole]);
  const trackStreakRank = useMemo(
    () => streakLeaders.findIndex((leader) => leader.track === studentTrack) + 1,
    [streakLeaders, studentTrack],
  );

  const updateLeaderboardOptIn = (optedIn: boolean) => {
    try {
      setSprintState(setDailyProofSprintLeaderboardOptIn(optedIn));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't update leaderboard visibility.",
      );
    }
  };

  const downloadCsv = () => {
    const blob = new Blob([createCampusCsv(snapshot)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "skillbridge-readiness.csv";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const metrics = [
    [
      "Readiness score",
      `${readiness.low}–${readiness.high}%`,
      "Based on your current verified proof and connected accounts",
    ],
    ["Verified skills", String(verifiedSkillCount), "Verified skill proofs recorded"],
    ["Target engineering track", studentTrack, "Your active engineering track"],
    [
      "Daily proof streak",
      `${sprintState.dailyStreakCount} days`,
      "Your consecutive daily proof completions",
    ],
  ];

  return (
    <AppShell>
      <div className="space-y-7">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Personal SkillBridge snapshot
              </p>
              <div>
                <h1 className="editorial-display">Your Track Readiness</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                  Your current readiness, verified skill evidence, target track, and optional proof
                  streak.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                Live SkillBridge snapshot
              </span>
              <Button type="button" className="rounded-full" onClick={downloadCsv}>
                <Download className="mr-1.5 h-4 w-4" /> Export my snapshot
              </Button>
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section
          aria-label="Your SkillBridge readiness"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {metrics.map(([label, value, note]) => (
            <article key={label} className="glass-card rounded-2xl border p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {label}
              </p>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{note}</p>
            </article>
          ))}
        </section>

        <section
          aria-labelledby="track-streak-title"
          className="glass-card rounded-2xl border p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">
                Student-controlled visibility
              </p>
              <h2 id="track-streak-title" className="mt-1 font-display text-xl font-bold">
                Opt-In Track Streak Leaderboard
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Opt in to display your anonymous daily streak on your track board.
              </p>
            </div>
            <label className="flex max-w-sm items-start gap-3 rounded-xl border border-border/60 bg-background/50 px-3 py-2.5 text-sm font-medium">
              <input
                type="checkbox"
                role="switch"
                aria-label="Show my streak on Campus Track Leaderboard"
                checked={sprintState.optInTrackLeaderboard}
                disabled={!profileLoaded || Boolean(profileError)}
                onChange={(event) => updateLeaderboardOptIn(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span>Show my streak on Campus Track Leaderboard</span>
            </label>
          </div>
          {profileError && (
            <p role="status" className="mt-3 text-xs text-amber-900 dark:text-amber-200">
              {profileError}
            </p>
          )}
          <div className="mt-4 overflow-x-auto">
            <table
              aria-label="Track streak leaders"
              className="w-full min-w-[560px] text-left text-sm"
            >
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-4">
                    Track
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Anonymous student
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Proof streak
                  </th>
                </tr>
              </thead>
              <tbody>
                {streakLeaders.map((leader) => (
                  <tr
                    key={`${leader.track}-${leader.source}`}
                    className="border-t border-border/60 bg-primary/5 font-semibold"
                  >
                    <th scope="row" className="py-3 pr-4">
                      {leader.track}
                    </th>
                    <td className="py-3 pr-4">{leader.handle}</td>
                    <td className="py-3 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Flame className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                        {leader.streakDays} days
                      </span>
                    </td>
                  </tr>
                ))}
                {streakLeaders.length === 0 && (
                  <tr className="border-t border-border/60">
                    <td colSpan={3} className="py-4 text-sm text-muted-foreground">
                      Opt in to show your anonymous streak on your track board.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sprintState.optInTrackLeaderboard && (
            <section
              aria-label="Weekly Track Sprint"
              className="glass-panel mt-4 rounded-2xl border border-primary/20 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
                    Weekly Track Sprint
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold">{studentTrack}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Verified proof count for your target track this week.
                  </p>
                </div>
                <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold">
                  Streak rank {trackStreakRank > 0 ? `#${trackStreakRank}` : "—"}
                </span>
              </div>
              <p className="mt-4 font-display text-3xl font-bold tabular-nums">
                {weeklyTrackProofCount}
                <span className="ml-2 text-sm font-medium text-muted-foreground">
                  {" "}
                  verified proofs this week
                </span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Rank reflects the opt-in track entries available in this workspace.
              </p>
            </section>
          )}
        </section>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section
          aria-labelledby="track-readiness-title"
          className="glass-card overflow-hidden rounded-2xl border"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/60 p-5 sm:p-6">
            <div>
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">
                Your track snapshot
              </p>
              <h2 id="track-readiness-title" className="mt-1 font-display text-xl font-bold">
                {studentTrack} progress
              </h2>
            </div>
            <p className="text-xs text-muted-foreground">{targetRole}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 py-3">
                    Target role
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Engineering track
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Readiness range
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Verified skills
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Proof streak
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border/60">
                  <th scope="row" className="px-5 py-4 font-semibold">
                    {targetRole}
                  </th>
                  <td className="px-5 py-4">{studentTrack}</td>
                  <td className="px-5 py-4 tabular-nums">
                    {readiness.low}–{readiness.high}%
                  </td>
                  <td className="px-5 py-4 tabular-nums">{verifiedSkillCount}</td>
                  <td className="px-5 py-4 tabular-nums">{sprintState.dailyStreakCount} days</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
