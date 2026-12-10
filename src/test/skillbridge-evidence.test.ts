import { describe, expect, it } from "vitest";
import {
  PROJECT_EVIDENCE,
  roleReadiness,
  scoreFactors,
  skillMatchScore,
  skillState,
} from "@/lib/skillbridge-evidence";
import { requirementsForRole } from "@/lib/skillbridge-roles";
import { mapAuthenticatedSkillProgress } from "@/lib/supabase/profile";
import { computeReadiness, type Skill } from "@/lib/skillbridge-store";

const progressSkill: Skill = {
  id: "react",
  name: "React",
  status: "needs-evidence",
  source: "manual",
  proficiency: 70,
  targetProficiency: 100,
  evidenceCount: 0,
};

describe("skillState", () => {
  it("keeps an explicitly needs-evidence skill unverified", () => {
    expect(skillState(progressSkill)).toBe("needs-evidence");
  });

  it("decays old verified evidence into needs-evidence", () => {
    const oldVerification: Skill = {
      ...progressSkill,
      status: "verified",
      lastVerifiedAt: new Date(Date.now() - 7 * 30 * 24 * 60 * 60 * 1000).toISOString(),
    };

    expect(skillState(oldVerification)).toBe("needs-evidence");
  });

  it("maps a verified Supabase record to verified without trusting proficiency", () => {
    const [verified, unverified, partial] = mapAuthenticatedSkillProgress([
      { skill_name: "React", category: "technical", proficiency: 70, target_proficiency: 100, evidence_count: 1, last_practiced_at: null },
      { skill_name: "TypeScript", category: "technical", proficiency: 60, target_proficiency: 100, evidence_count: 0, last_practiced_at: null },
      { skill_name: "SQL", category: "technical", proficiency: 100, target_proficiency: 100, evidence_count: 10, last_practiced_at: null },
    ], "student-1", [
      { skill_name: "React", outcome: "verified", timestamp: "2026-09-15T00:00:00.000Z" },
      { skill_name: "SQL", outcome: "partial", timestamp: "2026-09-16T00:00:00.000Z" },
    ]);

    expect(verified).toMatchObject({ name: "React", status: "verified", source: "project", evidenceCount: 1 });
    expect(unverified).toMatchObject({ name: "TypeScript", status: "needs-evidence", source: "manual", evidenceCount: 0 });
    expect(partial).toMatchObject({ name: "SQL", status: "needs-evidence", source: "manual", evidenceCount: 10 });
  });
});

describe("skillMatchScore", () => {
  it("uses relevant proficiency as a partial role match", () => {
    expect(skillMatchScore(progressSkill, "React")).toBe(0.7);
  });

  it("does not turn unverified proficiency into verified status", () => {
    expect(skillMatchScore(progressSkill, "React")).toBeGreaterThan(0);
    expect(skillState(progressSkill)).not.toBe("verified");
  });
});

describe("scoreFactors", () => {
  it("scores zero verified and unverified skills as zero role coverage", () => {
    const factors = scoreFactors([], "Machine Learning Engineer");
    const readiness = computeReadiness(
      [],
      factors.map(({ value, max }) => ({ value, max })),
    );
    const coverage = factors.find((factor) => factor.label === "Role skill coverage");

    expect(coverage?.value).toBe(0);
    expect(coverage?.why).toContain("Missing: 8 skills (+0 pts)");
    expect(readiness).toMatchObject({ low: 0, high: 4 });
  });

  it("uses the full role requirement set and ignores legacy project fixtures", () => {
    const skills = mapAuthenticatedSkillProgress([
      { skill_name: "React", category: "technical", proficiency: 85, target_proficiency: 100, evidence_count: 2, last_practiced_at: null },
      { skill_name: "TypeScript", category: "technical", proficiency: 65, target_proficiency: 100, evidence_count: 1, last_practiced_at: null },
      { skill_name: "Node.js", category: "technical", proficiency: 45, target_proficiency: 100, evidence_count: 0, last_practiced_at: null },
    ], "student-1", [
      { skill_name: "React", outcome: "verified", timestamp: "2026-09-15T00:00:00.000Z" },
      { skill_name: "TypeScript", outcome: "verified", timestamp: "2026-09-16T00:00:00.000Z" },
    ]);

    const baseline = scoreFactors(skills, "Frontend Engineer");
    const coverage = baseline.find((factor) => factor.label === "Role skill coverage");
    const labels = baseline.map((factor) => factor.label);

    expect(coverage?.why).toContain("Verified: 2/8 required skills");
    expect(coverage?.why).toContain("Missing: 6 skills (+0 pts)");
    expect(labels).toContain("Connected accounts");

    const legacyFixtureCount = PROJECT_EVIDENCE.length;
    PROJECT_EVIDENCE.length = 0;
    const shadowed = scoreFactors(skills, "Frontend Engineer");
    PROJECT_EVIDENCE.push(...Array.from({ length: legacyFixtureCount }, (_, index) => ({
      id: `fixture-${index}`,
      title: `Legacy fixture ${index}`,
      summary: "Legacy fixture",
      skills: ["React"],
      technologies: ["React"],
      githubUrl: "https://example.com",
      tests: { count: 1, passing: 1 },
      documentation: "basic" as const,
      difficulty: "Starter" as const,
      readinessImpact: 0,
      assessment: [],
      completedAt: "2026-09-01T00:00:00.000Z",
    })));

    expect(shadowed).toEqual(baseline);
  });

  it("scores one verified Machine Learning Engineer skill against all eight requirements", () => {
    const python: Skill = {
      id: "python",
      name: "Python",
      status: "verified",
      source: "project",
      proficiency: 80,
      targetProficiency: 100,
      evidenceCount: 2,
    };
    const factors = scoreFactors([python], "Machine Learning Engineer", 1);
    const readiness = computeReadiness(
      [python],
      factors.map(({ value, max }) => ({ value, max })),
    );
    const coverage = factors.find((factor) => factor.label === "Role skill coverage");
    const connections = factors.find((factor) => factor.label === "Connected accounts");

    expect(coverage?.value).toBe(15);
    expect(coverage?.why).toContain("Verified: 1/8 required skills (+15 pts)");
    expect(coverage?.why).toContain("Missing: 7 skills (+0 pts)");
    expect(coverage?.why).toContain("Evidence counts alone add no points");
    expect(connections).toMatchObject({
      value: 1,
      max: 5,
      why: "1 connected account adds 1 point (1 each, capped at 5).",
    });
    expect(roleReadiness([python], "Machine Learning Engineer")).toMatchObject({
      pct: 15,
      low: 12,
      high: 19,
    });
    expect(readiness).toMatchObject({ low: 13, high: 20 });
  });

  it("limits unverified progress and evidence counts to a small role-skill contribution", () => {
    const seededSkill: Skill = {
      id: "python",
      name: "Python",
      status: "needs-evidence",
      source: "manual",
      proficiency: 100,
      targetProficiency: 100,
      evidenceCount: 200,
    };
    const factors = scoreFactors([seededSkill], "Machine Learning Engineer");
    const coverage = factors.find((factor) => factor.label === "Role skill coverage");
    const withoutSeededEvidenceCount = scoreFactors(
      [{ ...seededSkill, evidenceCount: 0 }],
      "Machine Learning Engineer",
    );

    expect(coverage?.value).toBe(1);
    expect(coverage?.why).toContain("Unverified progress: 1 skills (+1 pts");
    expect(withoutSeededEvidenceCount).toEqual(factors);
  });

  it("scores fully verified role skills near the top of the range", () => {
    const skills = requirementsForRole("Machine Learning Engineer").map((requirement) => ({
      id: requirement.skill,
      name: requirement.skill,
      status: "verified" as const,
      source: "project" as const,
      proficiency: 100,
      targetProficiency: 100,
    }));
    const factors = scoreFactors(skills, "Machine Learning Engineer", 4);
    const readiness = computeReadiness(
      skills,
      factors.map(({ value, max }) => ({ value, max })),
    );
    const coverage = factors.find((factor) => factor.label === "Role skill coverage");

    expect(coverage?.value).toBe(95);
    expect(roleReadiness(skills, "Machine Learning Engineer").pct).toBe(100);
    expect(readiness).toMatchObject({ low: 96, high: 100 });
    expect(scoreFactors(skills, "Machine Learning Engineer", 9)[1]?.value).toBe(5);
  });
});