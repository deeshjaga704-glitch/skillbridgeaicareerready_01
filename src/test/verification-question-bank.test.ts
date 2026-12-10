import { afterEach, describe, expect, it } from "vitest";
import {
  getRecentAssessmentQuestionIds,
  rememberAssessmentQuestionIds,
  setActiveUserId,
} from "@/lib/skillbridge-store";
import {
  resolveVerificationQuestionSkill,
  sampleStratifiedVerificationQuestions,
  VERIFICATION_QUESTION_BANK,
} from "@/lib/verification-question-bank";
import {
  addRepoGroundedAssessmentQuestion,
  createSkillAssessment,
} from "@/lib/verification-layers";

describe("verification question bank", () => {
  afterEach(() => {
    localStorage.clear();
    setActiveUserId(null);
  });

  it("provides at least 32 unique, production-explained Python questions with code examples", () => {
    const pythonQuestions = VERIFICATION_QUESTION_BANK.filter(
      (question) => question.skill === "Python",
    );

    expect(pythonQuestions.length).toBeGreaterThanOrEqual(32);
    expect(new Set(pythonQuestions.map((question) => question.id)).size).toBe(
      pythonQuestions.length,
    );
    expect(pythonQuestions.filter((question) => question.codeSnippet).length).toBeGreaterThan(8);
    expect(
      pythonQuestions.every(
        (question) =>
          question.options.length === 4 &&
          question.correctIndex >= 0 &&
          question.correctIndex < 4 &&
          question.explanation.length >= 100 &&
          question.domain &&
          question.difficulty &&
          question.type,
      ),
    ).toBe(true);
    expect(new Set(pythonQuestions.map((question) => question.domain)).size).toBe(5);
  });

  it("provides at least 30 distinct questions for every curated skill", () => {
    const skills = [...new Set(VERIFICATION_QUESTION_BANK.map((question) => question.skill))];

    for (const skill of skills) {
      const bank = VERIFICATION_QUESTION_BANK.filter((question) => question.skill === skill);
      expect(bank.length, skill).toBeGreaterThanOrEqual(30);
      expect(new Set(bank.map((question) => question.id)).size, skill).toBe(bank.length);
      expect(
        bank.every(
          (question) =>
            question.options.length === 4 &&
            question.explanation.trim().length > 0 &&
            new Set(question.options).size === 4,
        ),
        skill,
      ).toBe(true);
    }
  });

  it("balances answer lengths across every skill without making correct choices longest", () => {
    let strictlyLongestCorrectCount = 0;

    for (const question of VERIFICATION_QUESTION_BANK) {
      const lengths = question.options.map((option) => option.length);
      const correctLength = lengths[question.correctIndex];
      const distractorLengths = lengths.filter((_, index) => index !== question.correctIndex);
      const averageDistractorLength =
        distractorLengths.reduce((total, length) => total + length, 0) / distractorLengths.length;

      if (correctLength > Math.max(...distractorLengths)) strictlyLongestCorrectCount += 1;
      expect(correctLength).toBeLessThanOrEqual(averageDistractorLength * 1.35);
      expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThanOrEqual(1.2);
    }

    expect(strictlyLongestCorrectCount / VERIFICATION_QUESTION_BANK.length).toBeLessThanOrEqual(
      0.3,
    );
  });

  it.each([
    ["Machine Learning Engineer", "Machine Learning"],
    ["PostgreSQL", "SQL"],
    ["React / TypeScript", "TypeScript / React"],
    ["API Developer", "System Design / APIs"],
    ["Algorithms", "Data Structures"],
    ["Docker", "Docker"],
    ["Node.js", "JavaScript"],
    ["Kubernetes", "DevOps / Cloud"],
  ])("provides a 30-question pool for %s", (skillName, expectedSkill) => {
    expect(resolveVerificationQuestionSkill(skillName)).toBe(expectedSkill);
    expect(
      VERIFICATION_QUESTION_BANK.filter((question) => question.skill === expectedSkill).length,
    ).toBeGreaterThanOrEqual(30);
  });

  it.each(["Python 3", "Python Backend", "FastAPI / Python"])(
    "routes the %s alias to the full Python pool",
    (skillName) => {
      expect(resolveVerificationQuestionSkill(skillName)).toBe("Python");
      expect(sampleStratifiedVerificationQuestions(skillName, { random: () => 0.41 })).toHaveLength(
        5,
      );
    },
  );

  it("samples distinct domain-stratified questions and avoids recent IDs when possible", () => {
    const firstAttempt = sampleStratifiedVerificationQuestions("Python", {
      random: () => 0.37,
    });
    const recentIds = firstAttempt.map((question) => question.id);
    const nextAttempt = sampleStratifiedVerificationQuestions("FastAPI / Python", {
      recentQuestionIds: recentIds,
      random: () => 0.63,
    });

    expect(nextAttempt).toHaveLength(5);
    expect(new Set(nextAttempt.map((question) => question.id)).size).toBe(5);
    expect(new Set(nextAttempt.map((question) => question.domain)).size).toBe(5);
    expect(nextAttempt.some((question) => recentIds.includes(question.id))).toBe(false);
    expect(nextAttempt.every((question) => question.options.length === 4)).toBe(true);
  });

  it("does not repeat fresh questions before the skill bank is exhausted", () => {
    const bank = VERIFICATION_QUESTION_BANK.filter((question) => question.skill === "Python");
    const seenIds = new Set<string>();

    while (seenIds.size < bank.length) {
      const round = sampleStratifiedVerificationQuestions("Python", {
        questionCount: 5,
        recentQuestionIds: [...seenIds],
        random: () => 0.41,
      });

      expect(round.length).toBe(Math.min(5, bank.length - seenIds.size));
      expect(round.every((question) => !seenIds.has(question.id))).toBe(true);
      round.forEach((question) => seenIds.add(question.id));
    }

    expect(seenIds.size).toBe(bank.length);
    expect(
      sampleStratifiedVerificationQuestions("Python", {
        recentQuestionIds: [...seenIds],
        random: () => 0.41,
      }),
    ).toHaveLength(5);
  });

  it("generates a 30-question skill-specific pool for an unlisted skill", () => {
    const customQuestions = sampleStratifiedVerificationQuestions("Rust", {
      questionCount: 40,
      random: () => 0.53,
    });

    expect(customQuestions).toHaveLength(30);
    expect(new Set(customQuestions.map((question) => question.id)).size).toBe(30);
    expect(customQuestions.every((question) => question.skill === "Rust")).toBe(true);
    expect(customQuestions.every((question) => question.prompt.includes("Rust"))).toBe(true);
    expect(customQuestions.every((question) => question.options.length === 4)).toBe(true);
    expect(customQuestions.every((question) => question.explanation.trim().length > 0)).toBe(true);
  });

  it("does not reinsert a previously seen repo-grounded question", () => {
    const questions = createSkillAssessment("Python", { random: () => 0.29 });
    const context = {
      projectName: "Weather Dashboard",
      technologies: ["Python", "FastAPI"],
      architectureComponents: [],
      files: ["src/main.py"],
    };
    const withRepoQuestion = addRepoGroundedAssessmentQuestion(questions, "Python", context);
    const displayedQuestion = withRepoQuestion[withRepoQuestion.length - 1];
    const nextQuestions = addRepoGroundedAssessmentQuestion(questions, "Python", context, [
      displayedQuestion.id,
    ]);

    expect(displayedQuestion.artifactGrounded).toBe(true);
    expect(nextQuestions.map((question) => question.id)).toEqual(
      questions.map((question) => question.id),
    );
  });

  it("persists recent assessment question IDs within the active user's local history", () => {
    setActiveUserId("question-student");
    rememberAssessmentQuestionIds("Python", ["python-a", "python-b"]);

    expect(getRecentAssessmentQuestionIds("Python")).toEqual(["python-a", "python-b"]);
    setActiveUserId("another-student");
    expect(getRecentAssessmentQuestionIds("Python")).toEqual([]);
  });

  it("retains enough question history to prevent repeats across the largest banks", () => {
    setActiveUserId("question-student");
    const ids = Array.from({ length: 105 }, (_, index) => `question-${index}`);
    rememberAssessmentQuestionIds("Python", ids);

    expect(getRecentAssessmentQuestionIds("Python")).toEqual(ids.slice(-100));
  });
});
