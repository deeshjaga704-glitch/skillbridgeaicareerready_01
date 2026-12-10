import type { Skill } from "./skillbridge-store";

export type SkillProgress = Pick<Skill, "name" | "status">;
export type JobMatchTier = "strong" | "moderate" | "stretch";

export type JobSkillMatch = {
  matchPercent: number;
  matchTier: JobMatchTier;
  verifiedSkills: string[];
  claimedOrPendingSkills: string[];
  missingSkills: string[];
  nextPrioritySkill: string | null;
};

const SKILL_ALIASES: Record<string, string> = {
  "c plus plus": "c++",
  cpp: "c++",
  "c sharp": "c#",
  csharp: "c#",
  css3: "css",
  html5: "html",
  js: "javascript",
  node: "node.js",
  nodejs: "node.js",
  reactjs: "react",
  ts: "typescript",
};

function normalizeSkillName(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\/\s*/g, "/");
  return SKILL_ALIASES[normalized] ?? normalized;
}

function skillTerms(value: string): string[] {
  const normalized = normalizeSkillName(value);
  if (!normalized) return [];
  if (normalized === "ci/cd" || normalized === "git & github") return [normalized];
  if (/\s+or\s+/i.test(normalized) || normalized.includes("/")) {
    return normalized
      .split(/\s+or\s+|\//i)
      .map((term) => normalizeSkillName(term))
      .filter(Boolean);
  }
  return [normalized];
}

function skillsAreEquivalent(first: string, second: string): boolean {
  const secondTerms = new Set(skillTerms(second));
  return skillTerms(first).some((term) => secondTerms.has(term));
}

export function areJobSkillsEquivalent(first: string, second: string): boolean {
  return skillsAreEquivalent(first, second);
}

function skillWeight(status: SkillProgress["status"]): number {
  if (status === "verified") return 1;
  if (status === "in-review") return 0.5;
  if (status === "claimed" || status === "needs-evidence") return 0.35;
  return 0;
}

export function computeJobSkillMatch(
  requiredSkills: string[],
  studentSkills: SkillProgress[],
): JobSkillMatch {
  const uniqueRequirements = [
    ...new Map(
      requiredSkills
        .map((skill) => skill.trim())
        .filter(Boolean)
        .map((skill) => [skillTerms(skill).sort().join("|"), skill]),
    ).values(),
  ];
  const verifiedSkills: string[] = [];
  const claimedOrPendingSkills: string[] = [];
  const missingSkills: string[] = [];
  let totalWeight = 0;

  for (const requiredSkill of uniqueRequirements) {
    const matches = studentSkills.filter((studentSkill) =>
      skillsAreEquivalent(studentSkill.name, requiredSkill),
    );
    const weight = Math.max(0, ...matches.map((skill) => skillWeight(skill.status)));
    totalWeight += weight;
    if (weight === 1) verifiedSkills.push(requiredSkill);
    else if (weight > 0) claimedOrPendingSkills.push(requiredSkill);
    else missingSkills.push(requiredSkill);
  }

  const matchPercent = uniqueRequirements.length
    ? Math.round((totalWeight / uniqueRequirements.length) * 100)
    : 0;
  const matchTier: JobMatchTier =
    matchPercent >= 75 ? "strong" : matchPercent >= 40 ? "moderate" : "stretch";

  return {
    matchPercent,
    matchTier,
    verifiedSkills,
    claimedOrPendingSkills,
    missingSkills,
    nextPrioritySkill: missingSkills[0] ?? claimedOrPendingSkills[0] ?? null,
  };
}
