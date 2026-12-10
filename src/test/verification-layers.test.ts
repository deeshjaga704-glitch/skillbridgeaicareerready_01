import { describe, expect, it } from "vitest";
import {
  getVerificationDepthTier,
  getVerificationIntegrityStatus,
  getVerificationLayerCount,
  getVerificationMethodLabel,
  getVerificationTabSwitchCount,
  getVerificationTotalAwaySeconds,
  type VerificationMethod,
  type VerificationRecord,
} from "@/lib/skillbridge-store";
import {
  addRepoGroundedAssessmentQuestion,
  createSkillAssessment,
  createRepoGroundedScenarioQuestion,
  createScenarioFollowUpQuestion,
  evaluateScenarioFollowUp,
  evaluateScenarioResponse,
  scoreSkillAssessment,
  selectAssessmentQuestionsForMode,
} from "@/lib/verification-layers";
import { scoreFactors } from "@/lib/skillbridge-evidence";
import { fromVerificationRecordRow, toVerificationRecordRow } from "@/lib/supabase/profile";

function makeRecord(overrides: Partial<VerificationRecord> = {}): VerificationRecord {
  return {
    id: "record-1",
    token: "record-token",
    skillId: "student-1:Python",
    skillName: "Python",
    studentName: "Student",
    method: "github-repo",
    evidenceSummary: "Public repository evidence",
    outcome: "verified",
    signals: [],
    timestamp: new Date().toISOString(),
    reason: "Evidence verified",
    ...overrides,
  };
}

describe("multi-layer verification", () => {
  it("keeps legacy verified records at one layer and labels deeper records", () => {
    expect(getVerificationLayerCount(makeRecord())).toBe(1);
    expect(getVerificationDepthTier(makeRecord())).toBe("Verified (Layer 1)");

    const scenarioOnly = makeRecord({
      outcome: "partial",
      analysis: {
        source: "text",
        overall: 80,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: { layer3_scenario: { completed: true, passed: true } },
      },
    });
    expect(getVerificationDepthTier(scenarioOnly)).toBe("Layer 3 Complete (1/3)");

    const layered = makeRecord({
      analysis: {
        source: "text",
        overall: 85,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: {
          layer1_artifact: { completed: true, passed: true },
          layer2_assessment: { completed: true, passed: true },
          layer3_scenario: { completed: true, passed: true },
        },
      },
    });
    expect(getVerificationLayerCount(layered)).toBe(3);
    expect(getVerificationDepthTier(layered)).toBe("Mastery Verified (3/3)");
  });

  it("requires four of five assessment answers to meet the 70% threshold", () => {
    const questions = createSkillAssessment("Python");
    expect(selectAssessmentQuestionsForMode(questions, true)).toHaveLength(3);
    expect(selectAssessmentQuestionsForMode(questions, false)).toBe(questions);
    const firstThreeCorrect = Object.fromEntries(
      questions.slice(0, 3).map((question, index) => [index, question.answerIndex]),
    );
    const firstFourCorrect = Object.fromEntries(
      questions.slice(0, 4).map((question, index) => [index, question.answerIndex]),
    );
    const refreshQuestions = selectAssessmentQuestionsForMode(questions, true);
    const allRefreshCorrect = Object.fromEntries(
      refreshQuestions.map((question, index) => [index, question.answerIndex]),
    );
    const twoRefreshCorrect = Object.fromEntries(
      refreshQuestions.slice(0, 2).map((question, index) => [index, question.answerIndex]),
    );
    expect(questions).toHaveLength(5);
    expect(refreshQuestions).toHaveLength(3);
    expect(scoreSkillAssessment(refreshQuestions, twoRefreshCorrect).passed).toBe(false);
    expect(scoreSkillAssessment(refreshQuestions, allRefreshCorrect).passed).toBe(true);
    expect(scoreSkillAssessment(questions, firstThreeCorrect).passed).toBe(false);
    expect(scoreSkillAssessment(questions, firstFourCorrect).score).toBe(80);
    expect(scoreSkillAssessment(questions, firstFourCorrect).passed).toBe(true);
  });

  it("injects a repo-grounded assessment item and scenario follow-up from detected context", () => {
    const context = {
      projectName: "student/catalog-api",
      technologies: ["TypeScript", "PostgreSQL"],
      architectureComponents: ["REST API"],
      files: ["src/routes/catalog.ts"],
    };
    const questions = addRepoGroundedAssessmentQuestion(
      createSkillAssessment("TypeScript"),
      "TypeScript",
      context,
    );

    expect(questions).toHaveLength(5);
    expect(questions[4].artifactGrounded).toBe(true);
    expect(questions[4].options[questions[4].answerIndex]).toBe(
      "At the module boundary, with a regression test covering valid and invalid input",
    );
    expect(questions[4].prompt).toContain("student/catalog-api");
    expect(questions[4].prompt).toContain("src/routes/catalog.ts");
    expect(createRepoGroundedScenarioQuestion(context)).toContain("PostgreSQL");
  });

  it("evaluates scenario completeness, trade-offs, and edge cases separately", () => {
    const result = evaluateScenarioResponse(
      "First, I would implement a small service with clear validation and tests. I choose this approach because it reduces complexity, although the trade-off is an extra request. For an empty input or timeout, I would return a useful error, add a boundary test, and verify retry behavior.",
    );
    expect(result.passed).toBe(true);
    expect(result.rubric).toHaveLength(3);
    expect(result.rubric?.every((criterion) => criterion.passed)).toBe(true);
  });

  it("evaluates an artifact-grounded follow-up and requires specific reasoning", () => {
    const reference = "example/python-project";
    expect(createScenarioFollowUpQuestion(reference)).toContain(reference);
    expect(
      evaluateScenarioFollowUp(
        "The python project uses a small service because that keeps complexity low; I would test its boundary cases.",
        reference,
      ).passed,
    ).toBe(true);
    expect(evaluateScenarioFollowUp("Looks good to me.", reference).passed).toBe(false);
  });

  it("defaults legacy records to clean integrity and suppresses flagged mastery", () => {
    const legacy = makeRecord();
    expect(getVerificationIntegrityStatus(legacy)).toBe("verified_clean");
    expect(getVerificationTabSwitchCount(legacy)).toBe(0);
    expect(getVerificationTotalAwaySeconds(legacy)).toBe(0);

    const flaggedMastery = makeRecord({
      analysis: {
        source: "text",
        overall: 95,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: {
          layer1_artifact: { completed: true, passed: true },
          layer2_assessment: { completed: true, passed: true },
          layer3_scenario: { completed: true, passed: true },
        },
        integrityStatus: "flagged",
        tabSwitchCount: 3,
        totalAwaySeconds: 14,
      },
    });
    expect(getVerificationDepthTier(flaggedMastery)).toBe("Mastery retry required (clean session)");
    expect(getVerificationIntegrityStatus(flaggedMastery)).toBe("flagged");
    expect(getVerificationTabSwitchCount(flaggedMastery)).toBe(3);
    expect(getVerificationTotalAwaySeconds(flaggedMastery)).toBe(14);
  });

  it("preserves layer and integrity metadata through the existing Supabase analysis JSON field", () => {
    const record = makeRecord({
      analysis: {
        source: "text",
        overall: 80,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: {
          layer2_assessment: {
            completed: true,
            passed: true,
            score: 80,
            avgSecondsPerQuestion: 24,
          },
        },
        integrityStatus: "focus_warning",
        tabSwitchCount: 1,
        totalAwaySeconds: 8,
      },
    });
    const row = toVerificationRecordRow(record, "student-row");
    const restored = fromVerificationRecordRow(
      {
        id: row.id,
        student_id: row.student_id,
        skill_name: row.skill_name,
        token: row.token,
        method: row.method,
        outcome: row.outcome,
        evidence_summary: row.evidence_summary,
        evidence_url: row.evidence_url,
        reason: row.reason,
        timestamp: row.timestamp,
        signals: row.signals,
        analysis: row.analysis,
      },
      record.studentName,
    );
    expect(restored.analysis?.layers?.layer2_assessment).toMatchObject({
      completed: true,
      passed: true,
      score: 80,
      avgSecondsPerQuestion: 24,
    });
    expect(restored.analysis).toMatchObject({
      integrityStatus: "focus_warning",
      tabSwitchCount: 1,
      totalAwaySeconds: 8,
    });
  });

  it.each([
    "github-repo",
    "in-platform-project",
    "live-coding",
    "oral-walkthrough",
    "instructor-signoff",
  ] satisfies VerificationMethod[])("round-trips the %s submission method", (method) => {
    const record = makeRecord({ method });
    const row = toVerificationRecordRow(record, "student-row");
    const restored = fromVerificationRecordRow(
      {
        id: row.id,
        student_id: row.student_id,
        skill_name: row.skill_name,
        token: row.token,
        method: row.method,
        outcome: row.outcome,
        evidence_summary: row.evidence_summary,
        evidence_url: row.evidence_url,
        reason: row.reason,
        timestamp: row.timestamp,
        signals: row.signals,
        analysis: row.analysis,
      },
      record.studentName,
    );
    expect(restored.method).toBe(method);
    expect(getVerificationMethodLabel(restored.method)).toBeTruthy();
  });

  it("gives deeper records more role-skill weight without changing legacy weighting", () => {
    const skill = {
      id: "python",
      name: "Python",
      status: "verified" as const,
      source: "project" as const,
      proficiency: 80,
      targetProficiency: 100,
      lastVerifiedAt: new Date().toISOString(),
    };
    const legacy = makeRecord();
    const multiLayer = makeRecord({
      analysis: {
        source: "text",
        overall: 85,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: {
          layer1_artifact: { completed: true, passed: true },
          layer2_assessment: { completed: true, passed: true },
        },
      },
    });
    const mastery = makeRecord({
      analysis: {
        source: "text",
        overall: 90,
        dimensions: [],
        facts: {},
        warnings: [],
        layers: {
          layer1_artifact: { completed: true, passed: true },
          layer2_assessment: { completed: true, passed: true },
          layer3_scenario: { completed: true, passed: true },
        },
      },
    });
    const legacyScore = scoreFactors([skill], "Machine Learning Engineer", 0, [legacy])[0]?.value;
    const multiLayerScore = scoreFactors([skill], "Machine Learning Engineer", 0, [multiLayer])[0]
      ?.value;
    const masteryScore = scoreFactors([skill], "Machine Learning Engineer", 0, [mastery])[0]?.value;
    expect(multiLayerScore).toBeGreaterThan(legacyScore ?? 0);
    expect(masteryScore).toBeGreaterThan(multiLayerScore ?? 0);
    expect(scoreFactors([skill], "Machine Learning Engineer", 0, [legacy])).toEqual(
      scoreFactors([skill], "Machine Learning Engineer", 0, [
        makeRecord({
          analysis: undefined,
        }),
      ]),
    );
  });
});
