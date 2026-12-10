import { describe, expect, it } from "vitest";
import {
  getVerificationIntegrityStatus,
  getVerificationLayers,
  getVerificationTabSwitchCount,
} from "@/lib/skillbridge-store";
import {
  fromVerificationRecordRow,
  latestVerificationRecordsBySkill,
  toVerificationRecordRow,
} from "@/lib/supabase/profile";
import type { VerificationRecord } from "@/lib/skillbridge-store";

describe("toVerificationRecordRow", () => {
  it("maps the existing verification record without changing its identity or outcome", () => {
    const record: VerificationRecord = {
      id: "record-1",
      token: "react-token",
      skillId: "skill-1",
      skillName: "React",
      evidenceUrl: "https://github.com/example/react-project",
      studentName: "Arjun",
      method: "github-repo",
      evidenceSummary: "example/react-project - 12 commits, 8 files",
      outcome: "partial",
      signals: [],
      timestamp: "2026-09-10T12:00:00.000Z",
      reason: "Some evidence was found.",
      analysis: {
        source: "github",
        overall: 64,
        dimensions: [],
        facts: {},
        warnings: [],
      },
    };

    expect(toVerificationRecordRow(record, "student-1")).toEqual({
      id: "record-1",
      student_id: "student-1",
      skill_name: "React",
      token: "react-token",
      method: "github-repo",
      outcome: "partial",
      evidence_summary: "example/react-project - 12 commits, 8 files",
      evidence_url: "https://github.com/example/react-project",
      reason: "Some evidence was found.",
      timestamp: "2026-09-10T12:00:00.000Z",
      signals: [],
      analysis: record.analysis,
      mentor_signoff_token: null,
      mentor_name: null,
      mentor_email: null,
      mentor_confirmed: false,
      mentor_confirmed_at: null,
      mentor_attribution: null,
    });
  });
});

describe("fromVerificationRecordRow", () => {
  it("maps an owned Supabase row into the existing record shape", () => {
    const record = fromVerificationRecordRow(
      {
        id: "record-1",
        student_id: "student-1",
        skill_name: "React",
        token: "react-token",
        method: "github-repo",
        outcome: "verified",
        evidence_summary: "Repository evidence",
        evidence_url: null,
        reason: "Evidence passed",
        timestamp: "2026-09-10T12:00:00.000Z",
        signals: [],
        analysis: null,
      },
      "Arjun",
    );

    expect(record).toEqual({
      id: "record-1",
      token: "react-token",
      skillId: "student-1:React",
      skillName: "React",
      studentName: "Arjun",
      method: "github-repo",
      evidenceSummary: "Repository evidence",
      outcome: "verified",
      signals: [],
      timestamp: "2026-09-10T12:00:00.000Z",
      reason: "Evidence passed",
      mentorConfirmed: false,
    });
  });

  it("round-trips mentor sign-off attribution without changing legacy defaults", () => {
    const record = fromVerificationRecordRow(
      {
        id: "record-2",
        student_id: "student-1",
        skill_name: "Python",
        token: "python-token",
        method: "instructor-signoff",
        outcome: "partial",
        evidence_summary: "Instructor reviewed project",
        evidence_url: null,
        reason: "Pending confirmation",
        timestamp: "2026-09-10T12:00:00.000Z",
        signals: [],
        analysis: null,
        mentor_signoff_token: "opaque-token",
        mentor_name: "Dr. Example",
        mentor_email: "mentor@school.example",
        mentor_confirmed: true,
        mentor_confirmed_at: "2026-09-10T13:00:00.000Z",
        mentor_attribution: "Bearer-link confirmation",
      },
      "Arjun",
    );

    expect(record).toMatchObject({
      mentorSignoffToken: "opaque-token",
      mentorName: "Dr. Example",
      mentorEmail: "mentor@school.example",
      mentorConfirmed: true,
      mentorConfirmedAt: "2026-09-10T13:00:00.000Z",
      mentorAttribution: "Bearer-link confirmation",
    });
  });

  it("maps legacy rows with missing and null fields into safe defaults", () => {
    const record = fromVerificationRecordRow(
      {
        id: "legacy-record",
        student_id: null,
        skill_name: null,
        token: null,
        method: null,
        outcome: "verified",
        evidence_summary: null,
        evidence_url: null,
        reason: null,
        timestamp: null,
        signals: null,
        analysis: {
          source: "text",
          overall: null,
          dimensions: null,
          facts: null,
          warnings: null,
          integrityStatus: null,
          tabSwitchCount: null,
          mentorConfirmed: null,
        },
        mentor_confirmed: null,
      },
      "Legacy student",
    );

    expect(record).toMatchObject({
      id: "legacy-record",
      skillName: "Unspecified skill",
      method: "in-platform-project",
      outcome: "verified",
      evidenceSummary: "",
      reason: "",
      signals: [],
      mentorConfirmed: false,
      analysis: {
        integrityStatus: "verified_clean",
        tabSwitchCount: 0,
      },
    });
    expect(getVerificationIntegrityStatus(record)).toBe("verified_clean");
    expect(getVerificationTabSwitchCount(record)).toBe(0);
    expect(getVerificationLayers(record).layer1_artifact?.passed).toBe(true);
  });

  it("accepts an absent row without throwing", () => {
    expect(() => fromVerificationRecordRow(undefined, "Student")).not.toThrow();
    expect(fromVerificationRecordRow(null, "Student").signals).toEqual([]);
  });
});

describe("latestVerificationRecordsBySkill", () => {
  it("keeps only the newest record for each skill while preserving different skills", () => {
    const records = [
      {
        id: "old-react",
        student_id: "student-1",
        skill_name: "React",
        token: "react-old-token",
        method: "github-repo",
        outcome: "verified",
        evidence_summary: "old summary",
        evidence_url: null,
        reason: "older signal",
        timestamp: "2026-09-15T00:00:00.000Z",
        created_at: "2026-09-15T00:00:00.000Z",
        signals: [],
        analysis: null,
      },
      {
        id: "new-react",
        student_id: "student-1",
        skill_name: "React",
        token: "react-new-token",
        method: "github-repo",
        outcome: "verified",
        evidence_summary: "new summary",
        evidence_url: null,
        reason: "newer signal",
        timestamp: "2026-09-19T00:00:00.000Z",
        created_at: "2026-09-19T00:00:00.000Z",
        signals: [],
        analysis: null,
      },
      {
        id: "sql-1",
        student_id: "student-1",
        skill_name: "SQL",
        token: "sql-token",
        method: "in-platform-project",
        outcome: "partial",
        evidence_summary: "sql summary",
        evidence_url: null,
        reason: "sql signal",
        timestamp: "2026-09-10T00:00:00.000Z",
        created_at: "2026-09-10T00:00:00.000Z",
        signals: [],
        analysis: null,
      },
    ];

    const latest = latestVerificationRecordsBySkill(records);

    expect(latest.map((row) => row.id).sort()).toEqual(["new-react", "sql-1"].sort());
    expect(latest.some((row) => row.skill_name === "React" && row.id === "new-react")).toBe(true);
  });

  it("keeps the newest record when timestamps are equal by using created_at as a tiebreaker", () => {
    const records = [
      {
        id: "older-id",
        student_id: "student-1",
        skill_name: "React",
        token: "react-old-token",
        method: "github-repo",
        outcome: "verified",
        evidence_summary: "older summary",
        evidence_url: null,
        reason: "older signal",
        timestamp: "2026-09-15T00:00:00.000Z",
        created_at: "2026-09-15T00:00:00.000Z",
        signals: [],
        analysis: null,
      },
      {
        id: "newer-id",
        student_id: "student-1",
        skill_name: "React",
        token: "react-new-token",
        method: "github-repo",
        outcome: "verified",
        evidence_summary: "newer summary",
        evidence_url: null,
        reason: "newer signal",
        timestamp: "2026-09-15T00:00:00.000Z",
        created_at: "2026-09-15T00:00:05.000Z",
        signals: [],
        analysis: null,
      },
    ];

    const latest = latestVerificationRecordsBySkill(records);

    expect(latest).toHaveLength(1);
    expect(latest[0].id).toBe("newer-id");
  });

  it("returns an empty array when no records exist without altering the historical dataset", () => {
    expect(latestVerificationRecordsBySkill([])).toEqual([]);
  });
});
