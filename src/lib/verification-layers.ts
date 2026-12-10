import type {
  RepoContextSignals,
  VerificationLayerResult,
  VerificationLayerRubricResult,
} from "@/lib/skillbridge-store";
import {
  sampleStratifiedVerificationQuestions,
  shuffleVerificationQuestionOptions,
  type VerificationBankQuestion,
  type VerificationQuestionSamplingOptions,
} from "@/lib/verification-question-bank";

export type SkillAssessmentQuestion = VerificationBankQuestion & {
  code?: string;
  answerIndex: number;
  artifactGrounded?: boolean;
};

export function selectAssessmentQuestionsForMode(
  questions: SkillAssessmentQuestion[],
  refreshMode: boolean,
): SkillAssessmentQuestion[] {
  return refreshMode ? questions.slice(0, 3) : questions;
}

export function createSkillAssessment(
  skillName: string,
  options: VerificationQuestionSamplingOptions = {},
): SkillAssessmentQuestion[] {
  return sampleStratifiedVerificationQuestions(skillName, options).map((question) => ({
    ...question,
    code: question.codeSnippet,
    answerIndex: question.correctIndex,
  }));
}

export function addRepoGroundedAssessmentQuestion(
  questions: SkillAssessmentQuestion[],
  skillName: string,
  context: RepoContextSignals,
  recentQuestionIds: readonly string[] = [],
): SkillAssessmentQuestion[] {
  const project = context.projectName || `${skillName} project`;
  const technologies = context.technologies.slice(0, 2).join(" and ") || skillName;
  const file = context.files[0] ? ` in \`${context.files[0]}\`` : "";
  const questionId = `repo-grounded-${project.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  if (recentQuestionIds.includes(questionId)) return questions;

  const groundedQuestion = shuffleVerificationQuestionOptions({
    id: questionId,
    skill: skillName,
    domain: "Artifact-Grounded Engineering",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt: `In your submitted ${project}, the detected stack includes ${technologies}${file}. Where should you validate an external input and add a focused regression test?`,
    options: [
      "At the module boundary, with a regression test covering valid and invalid input",
      "Only in the README, without changing code or tests",
      "After the input has already changed persistent data",
      "Suppress every error and report success",
    ],
    correctIndex: 0,
    explanation: `Boundary validation and a focused regression test directly protect the submitted ${project} implementation.`,
  });
  const question: SkillAssessmentQuestion = {
    ...groundedQuestion,
    code: groundedQuestion.codeSnippet,
    answerIndex: groundedQuestion.correctIndex,
    artifactGrounded: true,
  };
  return questions.length ? [...questions.slice(0, -1), question] : [question];
}

export function createRepoGroundedScenarioQuestion(context: RepoContextSignals): string {
  const project = context.projectName || "your submitted project";
  const technologies = context.technologies.slice(0, 3).join(", ");
  const files = context.files.slice(0, 2).join(" and ");
  const stackDetail = technologies ? ` using ${technologies}` : "";
  const moduleDetail = files ? `, especially ${files}` : "";
  return `Repo-grounded defense: In ${project}${stackDetail}${moduleDetail}, explain one likely failure at an input or service boundary, the trade-off in your mitigation, and the regression test you would add.`;
}

export function scoreSkillAssessment(
  questions: SkillAssessmentQuestion[],
  answers: Record<number, number>,
): VerificationLayerResult & { correctCount: number } {
  const correctCount = questions.filter(
    (question, index) => answers[index] === question.answerIndex,
  ).length;
  const score = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
  return {
    completed: true,
    correctCount,
    score,
    passed: score >= 70,
    completedAt: new Date().toISOString(),
    summary: `${correctCount} of ${questions.length} correct; pass threshold is 70%.`,
  };
}

export function evaluateScenarioResponse(response: string): VerificationLayerResult {
  const normalized = response.trim().toLowerCase();
  const hasPlan =
    normalized.length >= 180 && /\b(first|then|approach|plan|step|implement)\b/.test(normalized);
  const hasTradeoff =
    /\b(trade[- ]?off|instead|cost|benefit|latency|complexity|choose|because)\b/.test(normalized);
  const hasEdgeCases =
    /\b(edge|empty|null|invalid|failure|timeout|boundary|retry|error|test)\b/.test(normalized);
  const rubric: VerificationLayerRubricResult[] = [
    {
      criterion: "completeness",
      passed: hasPlan,
      detail: hasPlan
        ? "Includes a concrete, sufficiently detailed implementation approach."
        : "Add at least 180 characters and explain the steps in your solution.",
    },
    {
      criterion: "trade_off_reasoning",
      passed: hasTradeoff,
      detail: hasTradeoff
        ? "Explains a design choice, cost, or trade-off."
        : "Explain why you chose this approach and one trade-off.",
    },
    {
      criterion: "edge_cases",
      passed: hasEdgeCases,
      detail: hasEdgeCases
        ? "Addresses a failure mode, boundary, or test case."
        : "Describe an edge case or failure and how you would test or handle it.",
    },
  ];
  const score = rubric.reduce((total, item) => {
    if (!item.passed) return total;
    return total + (item.criterion === "completeness" ? 40 : 30);
  }, 0);

  return {
    completed: true,
    passed: score >= 70,
    score,
    completedAt: new Date().toISOString(),
    summary: `${rubric.filter((item) => item.passed).length} of 3 scenario rubric criteria met.`,
    rubric,
  };
}

export function createScenarioFollowUpQuestion(reference: string) {
  const excerpt = reference.trim().slice(0, 100) || "your proposed approach";
  return `For "${excerpt}", what trade-off did you prioritize, and how would you validate that choice with a concrete test?`;
}

export function evaluateScenarioFollowUp(
  response: string,
  reference: string,
): VerificationLayerResult {
  const normalized = response.trim().toLowerCase();
  const hasDetail = normalized.length >= 40;
  const hasReasoning =
    /\b(because|trade[- ]?off|instead|cost|benefit|latency|complexity|choose|reason|test|validate)\b/.test(
      normalized,
    );
  const referenceTokens = reference
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (token) =>
        token.length >= 4 &&
        !["https", "http", "www", "github", "notebook", "profile"].includes(token),
    );
  const mentionsReference =
    referenceTokens.length === 0 || referenceTokens.some((token) => normalized.includes(token));
  const score = (hasDetail ? 50 : 0) + (hasReasoning ? 30 : 0) + (mentionsReference ? 20 : 0);
  const passed = score >= 70;

  return {
    completed: true,
    passed,
    score,
    completedAt: new Date().toISOString(),
    summary: passed
      ? "Follow-up connects the chosen approach to a concrete trade-off and validation."
      : "Add a specific detail, explain your reasoning, and connect it to the cited artifact or approach.",
  };
}

export function scenarioPrompt(skillName: string, targetRole?: string) {
  const roleContext = targetRole ? ` for a ${targetRole} workflow` : "";
  return `Design a concise ${skillName} solution${roleContext} for a real user need. Explain your approach in ordered steps, why you chose it over an alternative, and how you would handle and test an important edge case or failure.`;
}
