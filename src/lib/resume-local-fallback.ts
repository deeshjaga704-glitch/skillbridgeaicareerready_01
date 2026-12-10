import { inflateSync, strFromU8, unzipSync } from "fflate";

export type ExtractedSkill = {
  name: string;
  category: "technical" | "concept" | "tool" | "project";
  evidenceHint: string;
};

export type RoleSuggestion = { role: string; match: number; why: string };

export type ResumeExtraction = {
  skills: ExtractedSkill[];
  roles: RoleSuggestion[];
  projects?: { title: string; technologies: string[] }[];
  summary?: string;
  experience?: string[];
  education?: string[];
  analysisSource?: "ai" | "local";
  notice?: string;
};

export type LocalResumeExtraction = ResumeExtraction & {
  projects: { title: string; technologies: string[] }[];
  summary: string;
  experience: string[];
  education: string[];
  analysisSource: "local";
};

const SKILL_PATTERNS: Array<{
  name: string;
  category: ExtractedSkill["category"];
  pattern: RegExp;
}> = [
  { name: "TypeScript", category: "technical", pattern: /\btypescript\b/i },
  { name: "JavaScript", category: "technical", pattern: /\bjavascript\b|\bjs\b/i },
  { name: "Python", category: "technical", pattern: /\bpython\b/i },
  { name: "Java", category: "technical", pattern: /\bjava\b/i },
  { name: "C++", category: "technical", pattern: /\bc\+\+(?=$|[^a-z0-9])/i },
  { name: "C#", category: "technical", pattern: /\bc#(?=$|[^a-z0-9])/i },
  { name: "Go", category: "technical", pattern: /\bgolang\b|\bgo language\b/i },
  { name: "React", category: "technical", pattern: /\breact(?:\.js)?\b/i },
  { name: "Next.js", category: "technical", pattern: /\bnext\.js\b|\bnextjs\b/i },
  { name: "Node.js", category: "technical", pattern: /\bnode\.js\b|\bnodejs\b/i },
  { name: "HTML/CSS", category: "technical", pattern: /\bhtml\b|\bcss\b/i },
  { name: "SQL", category: "technical", pattern: /\bsql\b/i },
  { name: "PostgreSQL", category: "technical", pattern: /\bpostgres(?:ql)?\b/i },
  { name: "MySQL", category: "technical", pattern: /\bmysql\b/i },
  { name: "MongoDB", category: "technical", pattern: /\bmongodb\b/i },
  { name: "REST APIs", category: "project", pattern: /\brest(?:ful)?\s+api(?:s)?\b/i },
  { name: "GraphQL", category: "technical", pattern: /\bgraphql\b/i },
  { name: "Git & GitHub", category: "tool", pattern: /\bgit(?:hub)?\b/i },
  { name: "Docker", category: "tool", pattern: /\bdocker\b/i },
  { name: "Kubernetes", category: "tool", pattern: /\bkubernetes\b|\bk8s\b/i },
  { name: "AWS", category: "tool", pattern: /\baws\b|\bamazon web services\b/i },
  { name: "Azure", category: "tool", pattern: /\bazure\b/i },
  { name: "Google Cloud", category: "tool", pattern: /\bgoogle cloud\b|\bgcp\b/i },
  { name: "CI/CD", category: "tool", pattern: /\bci\s*\/\s*cd\b|\bcontinuous integration\b/i },
  {
    name: "Testing",
    category: "concept",
    pattern: /\b(?:unit|integration|automated) testing\b|\bjest\b|\bvitest\b/i,
  },
  { name: "Data Structures", category: "concept", pattern: /\bdata structures?\b/i },
  { name: "System Design", category: "concept", pattern: /\bsystem design\b/i },
  { name: "Machine Learning", category: "concept", pattern: /\bmachine learning\b|\bml\b/i },
  { name: "TensorFlow", category: "technical", pattern: /\btensorflow\b/i },
  { name: "PyTorch", category: "technical", pattern: /\bpytorch\b/i },
  { name: "LLMs", category: "concept", pattern: /\bllms?\b|\blarge language models?\b/i },
  { name: "RAG", category: "concept", pattern: /\brag\b|\bretrieval augmented generation\b/i },
  { name: "Figma", category: "tool", pattern: /\bfigma\b/i },
  { name: "Excel", category: "tool", pattern: /\bexcel\b/i },
  { name: "Power BI", category: "tool", pattern: /\bpower\s*bi\b/i },
  { name: "Tableau", category: "tool", pattern: /\btableau\b/i },
];

const ROLE_SIGNALS: Array<{ role: string; skills: string[] }> = [
  {
    role: "Frontend Engineer",
    skills: ["JavaScript", "TypeScript", "React", "Next.js", "HTML/CSS"],
  },
  {
    role: "Backend Engineer",
    skills: ["Python", "Java", "Go", "Node.js", "SQL", "PostgreSQL", "REST APIs", "Docker"],
  },
  {
    role: "Full Stack Developer",
    skills: ["JavaScript", "TypeScript", "React", "Node.js", "SQL", "REST APIs"],
  },
  {
    role: "Data Analyst",
    skills: ["Python", "SQL", "Excel", "Power BI", "Tableau"],
  },
  {
    role: "AI/ML Engineer",
    skills: ["Python", "Machine Learning", "TensorFlow", "PyTorch", "LLMs", "RAG"],
  },
  {
    role: "DevOps Engineer",
    skills: ["Docker", "Kubernetes", "AWS", "Azure", "Google Cloud", "CI/CD"],
  },
];

type ResumeSection = "summary" | "skills" | "experience" | "projects" | "education" | "other";

function sectionFromHeading(line: string): ResumeSection | null {
  const heading = line
    .toLowerCase()
    .replace(/[:\s-]+/g, " ")
    .trim();
  if (/^(?:professional )?summary(?: of qualifications)?$|^(?:profile|objective)$/.test(heading)) {
    return "summary";
  }
  if (/^(?:technical )?skills(?: and technologies)?$/.test(heading)) return "skills";
  if (/^(?:(?:(?:work|professional) )?experience|employment|internships?)$/.test(heading)) {
    return "experience";
  }
  if (/^(?:selected |academic )?projects?$/.test(heading)) return "projects";
  if (/^(?:education|certifications?)$/.test(heading)) return "education";
  return null;
}

function groupResumeSections(lines: string[]): Record<ResumeSection, string[]> {
  const sections: Record<ResumeSection, string[]> = {
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
    other: [],
  };
  let currentSection: ResumeSection = "other";
  for (const line of lines) {
    const heading = sectionFromHeading(line);
    if (heading) {
      currentSection = heading;
      continue;
    }
    sections[currentSection].push(line);
  }
  return sections;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function docxToText(bytes: Uint8Array): string {
  const documentXml = unzipSync(bytes)["word/document.xml"];
  if (!documentXml) throw new Error("This DOCX file looks empty or corrupted.");
  return strFromU8(documentXml)
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function latin1(bytes: Uint8Array): string {
  let result = "";
  const chunkSize = 8_192;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    result += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return result;
}

function decodePdfLiteral(value: string): string {
  return value
    .replace(/\\([nrtbf()\\])/g, (_match, escaped: string) => {
      const replacements: Record<string, string> = {
        n: "\n",
        r: "\r",
        t: "\t",
        b: "\b",
        f: "\f",
      };
      return replacements[escaped] ?? escaped;
    })
    .replace(/\\([0-7]{1,3})/g, (_match, octal: string) =>
      String.fromCharCode(Number.parseInt(octal, 8)),
    );
}

function decodePdfHex(value: string): string {
  if (value.length % 4 === 0) {
    let result = "";
    for (let index = 0; index < value.length; index += 4) {
      result += String.fromCharCode(Number.parseInt(value.slice(index, index + 4), 16));
    }
    return result;
  }
  let result = "";
  for (let index = 0; index < value.length; index += 2) {
    result += String.fromCharCode(Number.parseInt(value.slice(index, index + 2), 16));
  }
  return result;
}

function pdfToText(bytes: Uint8Array): string {
  const binary = latin1(bytes);
  const streams = [binary];
  const streamStart = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamStart.exec(binary))) {
    const start = match.index + match[0].length;
    const end = binary.indexOf("endstream", start);
    if (end < 0) break;
    let trimmedEnd = end;
    while (trimmedEnd > start && (bytes[trimmedEnd - 1] === 10 || bytes[trimmedEnd - 1] === 13)) {
      trimmedEnd -= 1;
    }
    try {
      streams.push(latin1(inflateSync(bytes.subarray(start, trimmedEnd))));
    } catch {
      // Uncompressed or non-Flate streams are already covered by the source bytes.
    }
    streamStart.lastIndex = end + "endstream".length;
  }

  const textParts: string[] = [];
  for (const stream of streams) {
    for (const literal of stream.matchAll(/\(((?:\\.|[^\\)]){1,1000})\)/g)) {
      textParts.push(decodePdfLiteral(literal[1] ?? ""));
    }
    for (const hex of stream.matchAll(/<([0-9a-f]{4,})>\s*Tj\b/gi)) {
      textParts.push(decodePdfHex(hex[1] ?? ""));
    }
  }
  return textParts.join(" ").replace(/\s+/g, " ").trim();
}

export function decodeResumeText(fileName: string, mimeType: string, data: string): string {
  const bytes = base64ToBytes(data);
  const mime = mimeType.toLowerCase();
  const name = fileName.toLowerCase();
  if (mime.includes("pdf") || name.endsWith(".pdf")) return pdfToText(bytes);
  if (mime.includes("wordprocessingml") || name.endsWith(".docx")) return docxToText(bytes);
  return strFromU8(bytes).trim();
}

export function prepareResumeProviderInput(
  fileName: string,
  mimeType: string,
  data: string,
  maxPromptLength = 10_000,
): { extractedText: string; promptText: string; inlinePdfData?: string } {
  const extractedText = decodeResumeText(fileName, mimeType, data).trim();
  const isPdf = mimeType.toLowerCase().includes("pdf") || fileName.toLowerCase().endsWith(".pdf");
  return {
    extractedText,
    promptText: extractedText.slice(0, maxPromptLength),
    ...(isPdf && extractedText.length < 100 ? { inlinePdfData: data } : {}),
  };
}

function evidenceFor(pattern: RegExp, text: string, lines: string[]): string {
  const matchingLine = lines.find((line) => pattern.test(line));
  if (matchingLine) return `Resume mention: ${matchingLine.slice(0, 180)}`;
  const index = text.search(pattern);
  const excerpt = index < 0 ? "" : text.slice(Math.max(0, index - 60), index + 120);
  return excerpt
    ? `Resume mention: ${excerpt.replace(/\s+/g, " ").trim()}`
    : "Found in resume text.";
}

export function extractResumeSkillsFromText(text: string): LocalResumeExtraction {
  if (!text) {
    throw new Error(
      "We couldn't read any text from that file. Try a text-based PDF, DOCX, or plain-text resume.",
    );
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const matchedSkills = SKILL_PATTERNS.filter(({ pattern }) => pattern.test(text));
  const sections = groupResumeSections(lines);
  const skills = matchedSkills.map(({ name, category, pattern }) => ({
    name,
    category,
    evidenceHint: evidenceFor(pattern, text, lines),
  }));
  const skillNames = new Set(skills.map((skill) => skill.name));
  const roles = ROLE_SIGNALS.map(({ role, skills: signals }) => {
    const matched = signals.filter((skill) => skillNames.has(skill));
    const sectionHits = (
      [
        ["experience", 4],
        ["projects", 4],
        ["skills", 2],
      ] as const
    )
      .map(([section, weight]) => ({
        section,
        hits: signals.filter((skill) =>
          SKILL_PATTERNS.some(
            (pattern) =>
              pattern.name === skill && pattern.pattern.test(sections[section].join("\n")),
          ),
        ).length,
        weight,
      }))
      .filter(({ hits }) => hits > 0);
    const sectionBonus = Math.min(
      20,
      sectionHits.reduce((score, section) => score + section.hits * section.weight, 0),
    );
    return {
      role,
      match: Math.min(95, 35 + matched.length * 10 + sectionBonus),
      why: `Resume keyword matches: ${matched.join(", ")}${
        sectionHits.length
          ? `; supported in ${sectionHits.map(({ section }) => section).join(" and ")} sections`
          : ""
      }.`,
      matchedCount: matched.length,
    };
  })
    .filter(({ matchedCount }) => matchedCount > 0)
    .sort((left, right) => right.match - left.match || right.matchedCount - left.matchedCount)
    .slice(0, 4)
    .map(({ role, match, why }) => ({ role, match, why }));

  const projectLines = (
    sections.projects.length
      ? sections.projects
      : lines
          .filter((line) =>
            /\b(?:built|created|designed|developed|deployed|implemented|maintained)\b/i.test(line),
          )
          .filter((line) => matchedSkills.some(({ pattern }) => pattern.test(line)))
  ).filter((line, index, allLines) => allLines.indexOf(line) === index);
  const projects = projectLines.map((line, index) => {
    const technologies = matchedSkills
      .filter(({ pattern }) => pattern.test(line))
      .map(({ name }) => name);
    return {
      title: line.replace(/^(?:[-*•]|\d+[.)])\s*/, "") || `Resume project ${index + 1}`,
      technologies,
    };
  });

  return {
    skills,
    roles,
    projects,
    summary: sections.summary.join(" ").replace(/\s+/g, " ").trim(),
    experience: sections.experience,
    education: sections.education,
    analysisSource: "local",
  };
}

export function extractResumeSkillsLocally(
  fileName: string,
  mimeType: string,
  data: string,
): LocalResumeExtraction {
  return extractResumeSkillsFromText(decodeResumeText(fileName, mimeType, data));
}

export function getResumeFallbackNotice(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code =
    error !== null && typeof error === "object" && "code" in error ? String(error.code) : "";
  const name = error instanceof Error ? error.name : "";
  const details = `${message} ${code} ${name}`;
  if (/not configured|missing.*api key|api key.*missing/i.test(message)) {
    return "AI analysis is not configured. Showing a local keyword scan; add GEMINI_API_KEY or LOVABLE_API_KEY for AI analysis.";
  }
  if (/429|rate limit|quota|too many requests/i.test(message)) {
    return "The AI provider rate limit was reached. Showing a local keyword scan; try again later for AI analysis.";
  }
  if (/timeout|timed out|abort|UPSTREAM_TIMEOUT|TimeoutError|AbortError/i.test(details)) {
    return "AI analysis timed out. Showing your local keyword scan. Use Retry AI Scan to retry without re-uploading.";
  }
  if (/CIRCUIT_OPEN|CircuitOpenError|temporarily unavailable/i.test(details)) {
    return "AI providers are temporarily unavailable. Showing your local keyword scan. Use Retry AI Scan to try again without re-uploading.";
  }
  if (/401|403|invalid.*key|unauthorized/i.test(message)) {
    return "The AI provider rejected its API key. Showing a local keyword scan; check the server's GEMINI_API_KEY or LOVABLE_API_KEY.";
  }
  if (/402|credits.*exhausted/i.test(message)) {
    return "The AI provider has no remaining credits. Showing a local keyword scan; retry after credits are restored.";
  }
  if (/json|parse|empty response/i.test(message)) {
    return "The AI provider returned an unreadable response. Showing a local keyword scan instead.";
  }
  return "AI analysis failed. Showing your local keyword scan. Use Retry AI Scan to try again without re-uploading.";
}
