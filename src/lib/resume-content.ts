import {
  getVerificationDepthTier,
  getVerificationLayerCount,
  getVerificationLayers,
  type Skill,
  type Student,
  type VerificationRecord,
} from "@/lib/skillbridge-store";

export type ResumeVoice = "direct-technical" | "fresher-internship";

export const RESUME_SIGNATURE = "Verified by SkillBridgeAI";

export type ResumeProject = {
  title: string;
  skillName: string;
  verificationDepth: string;
  passedLayers: string[];
  summaryAction: string;
  evidenceBullets: string[];
};

export type ResumeContent = {
  name: string;
  roleLine: string;
  summary: string;
  verifiedSkills: string[];
  selfReportedSkills: string[];
  projects: ResumeProject[];
  readinessHighlights: string[];
};

const CLICHE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(?:leveraged|utilized)\b/gi, "used"],
  [
    /\b(?:spearheaded|synergy|cutting-edge|passionate|results[- ]driven|dynamic team player|delve\w*|fostered)\b/gi,
    "",
  ],
];

export function cleanResumeText(value: string): string {
  let cleaned = value
    .replace(/\[(?=[^\]]*(?:insert|placeholder|metric|todo))[^\]]*\]/gi, "")
    .replace(/\{\{[^}]*\}\}/g, "");
  for (const [pattern, replacement] of CLICHE_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  return cleaned
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/([,;])\s*([,;])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[\s,;:.–—-]+|[\s,;:.–—-]+$/g, "")
    .trim();
}

function artifactTitle(record: VerificationRecord): string {
  const analysis = record.analysis;
  const candidate =
    analysis?.repoContextSignals?.projectName ??
    (typeof analysis?.repo?.fullName === "string" ? analysis.repo.fullName : null) ??
    analysis?.submission?.uploadedFile?.name ??
    record.evidenceUrl ??
    record.skillName;
  return cleanResumeText(candidate);
}

function extractTradeOff(record: VerificationRecord): string | null {
  const responses = record.analysis?.submission?.oralDefenseResponses ?? [];
  for (const response of responses) {
    const sentence = response
      .split(/(?<=[.!?])\s+/)
      .find((part) =>
        /\b(?:trade[- ]?off|instead|because|latency|complexity|cost|chose|choice)\b/i.test(part),
      );
    if (sentence) return cleanResumeText(sentence);
  }
  return null;
}

function unique(values: string[]): string[] {
  return [...new Set(values.map(cleanResumeText).filter(Boolean))];
}

function passedLayerNames(record: VerificationRecord): string[] {
  const layerLabels = [
    ["layer1_artifact", "Layer 1 artifact"],
    ["layer2_assessment", "Layer 2 assessment"],
    ["layer3_scenario", "Layer 3 scenario"],
  ] as const;
  const layers = getVerificationLayers(record);
  return layerLabels.flatMap(([key, label]) => {
    const layer = layers[key];
    return layer?.completed && layer.passed ? [label] : [];
  });
}

export function buildResumeContent(input: {
  student: Student | null;
  skills: Skill[];
  records: VerificationRecord[];
  voice: ResumeVoice;
  includeClaimed?: boolean;
}): ResumeContent {
  const verifiedRecords = input.records.filter((record) => record.outcome === "verified");
  const verifiedSkills = unique([
    ...input.skills.filter((skill) => skill.status === "verified").map((skill) => skill.name),
    ...verifiedRecords.map((record) => record.skillName),
  ]);
  const selfReportedSkills = input.includeClaimed
    ? unique(input.skills.filter((skill) => skill.status === "claimed").map((skill) => skill.name))
    : [];
  const projects = verifiedRecords.map((record) => {
    const title = artifactTitle(record);
    const technologyNames = unique(record.analysis?.repoContextSignals?.technologies ?? []);
    const files = unique(record.analysis?.repoContextSignals?.files ?? []);
    const depth = getVerificationDepthTier(record);
    const passedLayers = passedLayerNames(record);
    const evidence = cleanResumeText(record.evidenceSummary);
    const summaryAction =
      evidence.match(
        /^(Built|Implemented|Debugged|Structured|Refactored|Tested|Automated|Validated)\b/i,
      )?.[1] ?? "Validated";
    const bullets = [
      cleanResumeText(
        `Validated ${record.skillName} in ${title}${
          technologyNames.length ? ` using ${technologyNames.slice(0, 4).join(", ")}` : ""
        } (${getVerificationLayerCount(record)}/3 layers passed: ${passedLayers.join(", ")}).${
          evidence ? ` Evidence: ${evidence}` : ""
        }`,
      ),
      ...(files.length ? [`Reviewed repository files: ${files.slice(0, 4).join(", ")}.`] : []),
      ...(extractTradeOff(record) ? [`Explained the trade-off: ${extractTradeOff(record)}`] : []),
    ];
    return {
      title,
      skillName: cleanResumeText(record.skillName),
      verificationDepth: cleanResumeText(depth),
      passedLayers,
      summaryAction,
      evidenceBullets: bullets.filter(Boolean),
    };
  });

  const targetRole = cleanResumeText(input.student?.targetRole ?? "");
  const rolePhrase = targetRole ? `${targetRole} roles` : "";
  const skillPhrase = verifiedSkills.join(", ");
  const firstProject = projects[0];
  const summarySentences = [
    rolePhrase
      ? input.voice === "fresher-internship"
        ? `Applying for ${rolePhrase}${
            skillPhrase ? `, with verified skills in ${skillPhrase}` : ""
          }.`
        : `Targeting ${rolePhrase}${skillPhrase ? `, with verified skills in ${skillPhrase}` : ""}.`
      : skillPhrase
        ? `Verified skills include ${skillPhrase}.`
        : "No verified skills are recorded yet.",
    firstProject
      ? input.voice === "fresher-internship"
        ? `${firstProject.summaryAction} ${firstProject.title}; its evidence passed ${firstProject.passedLayers.join(" and ")} checks.`
        : `${firstProject.summaryAction} ${firstProject.title}; its evidence passed ${firstProject.passedLayers.join(" and ")} checks.`
      : "",
  ].filter(Boolean);

  const readinessHighlights = [
    `${verifiedSkills.length} verified skill${verifiedSkills.length === 1 ? "" : "s"}.`,
    `${verifiedRecords.length} verified evidence record${verifiedRecords.length === 1 ? "" : "s"}.`,
    ...projects.slice(0, 3).map((project) => `${project.title}: ${project.verificationDepth}.`),
  ].map(cleanResumeText);

  return {
    name: cleanResumeText(input.student?.name ?? "") || "Student",
    roleLine: [targetRole, cleanResumeText(input.student?.yearOfStudy ?? "")]
      .filter(Boolean)
      .join(" · "),
    summary: cleanResumeText(summarySentences.join(" ")),
    verifiedSkills,
    selfReportedSkills,
    projects,
    readinessHighlights,
  };
}

export function createResumeMarkdown(content: ResumeContent): string {
  const sections = [
    `# ${content.name}`,
    content.roleLine,
    "## Professional Summary",
    content.summary,
  ];
  if (content.projects.length) {
    sections.push(
      "## Verified Project Work",
      ...content.projects.flatMap((project) => [
        `### ${project.title}`,
        ...project.evidenceBullets.map((bullet) => `- ${bullet}`),
      ]),
    );
  }
  if (content.verifiedSkills.length) {
    sections.push("## Skills & Verification", content.verifiedSkills.join(" · "));
  }
  if (content.selfReportedSkills.length) {
    sections.push("## Self-Reported Skills", content.selfReportedSkills.join(" · "));
  }
  if (content.readinessHighlights.length) {
    sections.push(
      "## Verification Snapshot",
      ...content.readinessHighlights.map((item) => `- ${item}`),
    );
  }
  return `${cleanResumeText(sections.filter(Boolean).join("\n\n"))}\n\n---\n\n${RESUME_SIGNATURE}`;
}

export function createResumePlainText(content: ResumeContent): string {
  const sections = [content.name, content.roleLine, "Professional Summary", content.summary];
  if (content.projects.length) {
    sections.push(
      "Verified Project Work",
      ...content.projects.flatMap((project) => [
        project.title,
        ...project.evidenceBullets.map((bullet) => `• ${bullet}`),
      ]),
    );
  }
  if (content.verifiedSkills.length) {
    sections.push("Skills & Verification", content.verifiedSkills.join(", "));
  }
  if (content.selfReportedSkills.length) {
    sections.push("Self-Reported Skills", content.selfReportedSkills.join(", "));
  }
  if (content.readinessHighlights.length) {
    sections.push("Verification Snapshot", ...content.readinessHighlights);
  }
  return `${cleanResumeText(sections.filter(Boolean).join("\n\n"))}\n\n---\n\n${RESUME_SIGNATURE}`;
}
