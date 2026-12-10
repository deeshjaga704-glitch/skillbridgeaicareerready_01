import { requirementsForRole } from "@/lib/skillbridge-roles";
import type { ResumeContent } from "@/lib/resume-content";

export type ResumeScanFinding = {
  id: "metrics" | "project-outcome" | "role-skill";
  title: string;
  detail: string;
  canApplyFix: boolean;
};

const METRIC_PATTERN =
  /\b\d+(?:\.\d+)?\s?(?:%|x\b|ms\b|seconds?\b|minutes?\b|hours?\b|users?\b|requests?\b)/i;

export function scanResume(
  content: ResumeContent,
  targetRole: string,
  verifiedSkills: string[],
): ResumeScanFinding[] {
  const projectBullets = content.projects.flatMap((project) => project.evidenceBullets);
  const findings: ResumeScanFinding[] = [];

  if (!projectBullets.some((bullet) => METRIC_PATTERN.test(bullet))) {
    findings.push({
      id: "metrics",
      title: "No measurable project result is recorded",
      detail:
        "Add a measured result when you can support it. The quick fix below adds verified artifact context without inventing a number.",
      canApplyFix: content.projects.length > 0,
    });
  }

  if (
    content.projects.length === 0 ||
    projectBullets.every(
      (bullet) =>
        bullet.length < 90 ||
        !/\b(?:built|implemented|debugged|tested|validated|automated)\b/i.test(bullet),
    )
  ) {
    findings.push({
      id: "project-outcome",
      title: "Project outcomes need more evidence detail",
      detail:
        "Tie a project outcome to its artifact title and verification depth so a recruiter can trace the claim.",
      canApplyFix: content.projects.length > 0,
    });
  }

  const verified = new Set(verifiedSkills.map((skill) => skill.toLowerCase()));
  const missingRoleSkill = requirementsForRole(targetRole).find(
    (requirement) =>
      requirement.importance === "core" && !verified.has(requirement.skill.toLowerCase()),
  );
  if (missingRoleSkill) {
    findings.push({
      id: "role-skill",
      title: `Target-role skill not verified: ${missingRoleSkill.skill}`,
      detail: `Practice this skill before listing it as proof for ${targetRole}.`,
      canApplyFix: false,
    });
  }

  return findings.slice(0, 2);
}

export function applyHumanizedResumeFix(content: ResumeContent): ResumeContent {
  const [firstProject, ...remainingProjects] = content.projects;
  if (!firstProject) return content;

  const proofBullet = `Validated ${firstProject.skillName} in ${firstProject.title}; ${firstProject.passedLayers.length}/3 verification layers passed (${firstProject.verificationDepth}).`;
  if (firstProject.evidenceBullets.includes(proofBullet)) return content;

  return {
    ...content,
    projects: [
      {
        ...firstProject,
        evidenceBullets: [...firstProject.evidenceBullets, proofBullet],
      },
      ...remainingProjects,
    ],
  };
}
