import { skillState } from "@/lib/skillbridge-evidence";
import {
  AI_PRODUCTION_REQUIREMENTS,
  ROLE_REQUIREMENTS,
  requirementsForRole,
} from "@/lib/skillbridge-roles";
import {
  getVerificationIntegrityStatus,
  getVerificationLayerCount,
  type Skill,
  type VerificationRecord,
} from "@/lib/skillbridge-store";

export { detectBrowserLocation } from "@/lib/jobs-location";

export type LiveJob = {
  id: string;
  title: string;
  company: string;
  location: string;
  salaryRange?: string;
  postedAt: string;
  applyUrl: string;
  description: string;
  requiredSkills: string[];
  source: string;
  experienceLevel?: string;
  opportunityType: OpportunityType;
  recommendedTier: RecommendedTier;
  durationMonths?: number;
  ppoAvailable: boolean;
};

export type OpportunityType = "internship" | "full_time";
export type OpportunityTypeFilter = "all" | OpportunityType;
export type RecommendedTier = "foundation" | "job_ready";

export type StudentSkillReadiness = {
  verifiedSkillCount: number;
  multiLayerVerifiedSkillCount: number;
  tier: RecommendedTier;
};

export type RankedJob = ReturnType<typeof scoreJobFit> & {
  job: LiveJob;
  skillLevelAlignment: string;
};

export type JobSourceStatus = {
  name: string;
  available: boolean;
};

export type FetchLocationJobsResult = {
  jobs: LiveJob[];
  requestedLocation: string;
  matchedLocation: string;
  broadened: boolean;
  sources: JobSourceStatus[];
};

export type WorkModeFilter = "all" | "remote-india" | "hybrid-onsite";
export type ExperienceFilter = "all" | "entry" | "internship-entry" | "mid-senior";

const SKILL_TAXONOMY = Array.from(
  new Set([
    ...Object.values(ROLE_REQUIREMENTS).flatMap((requirements) =>
      requirements.map(({ skill }) => skill),
    ),
    ...AI_PRODUCTION_REQUIREMENTS.map(({ skill }) => skill),
  ]),
);

const SKILL_ALIASES: Record<string, RegExp> = {
  "Git & GitHub": /\b(?:git|github)\b/i,
  "Python/scripting": /\b(?:python|scripting)\b/i,
  "HTML/CSS": /\b(?:html|css)\b/i,
  "Kotlin or Swift": /\b(?:kotlin|swift)\b/i,
  "SLIs/SLOs/SLAs": /\b(?:sli|slo|sla)s?\b/i,
  APIs: /\bapis?\b/i,
  JavaScript: /\b(?:javascript|js)\b/i,
  TypeScript: /\b(?:typescript|ts)\b/i,
  "Node.js": /\bnode(?:\.js)?\b/i,
  "C/C++": /\b(?:c\+\+|c programming)\b/i,
  LLMs: /\b(?:llms?|large language models?)\b/i,
  RAG: /\brag\b/i,
  "Prompt Engineering": /\b(?:prompt engineering|prompt design|prompting)\b/i,
  "Agentic Workflows": /\b(?:agentic(?:\s+workflows?)?|(?:multi[- ]?)?agent workflows?)\b/i,
  "LangChain / LangGraph": /\b(?:langchain|langgraph)\b/i,
  "Vector Databases":
    /\b(?:vector databases?|vector stores?|pinecone|weaviate|milvus|chroma(?:db)?)\b/i,
  LLMOps: /\bllmops?\b/i,
  "Model Serving": /\b(?:model serving|inference serving|model deployment)\b/i,
  FastAPI: /\bfast\s?api\b/i,
  "AWS / Cloud AI": /\b(?:aws|amazon web services|cloud ai|cloud ml)\b/i,
  "AI Governance & Safety": /\b(?:ai governance|responsible ai|ai safety|model safety)\b/i,
  PyTorch: /\bpytorch\b/i,
  "Data Pipelines": /\bdata pipelines?\b/i,
  "CI/CD": /\b(?:ci\s*\/\s*cd|continuous integration(?: and)? continuous delivery)\b/i,
  Kubernetes: /\b(?:kubernetes|k8s)\b/i,
};

const NON_ROLE_TERMS = new Set([
  "associate",
  "engineer",
  "developer",
  "specialist",
  "analyst",
  "intern",
  "internship",
  "junior",
  "senior",
  "staff",
  "principal",
  "graduate",
  "entry",
  "level",
  "the",
  "and",
]);

const CITY_REGIONS: Record<string, string> = {
  ahmedabad: "India",
  bangalore: "India",
  bengaluru: "India",
  chennai: "India",
  coimbatore: "India",
  delhi: "India",
  "delhi ncr": "India",
  ernakulam: "India",
  gurgaon: "India",
  gurugram: "India",
  hyderabad: "India",
  jaipur: "India",
  kolkata: "India",
  kochi: "India",
  madurai: "India",
  mumbai: "India",
  mysore: "India",
  mysuru: "India",
  noida: "India",
  pune: "India",
  surat: "India",
  trichy: "India",
  tiruchirappalli: "India",
  visakhapatnam: "India",
  vizag: "India",
  "san francisco": "United States",
  "new york": "United States",
  austin: "United States",
  seattle: "United States",
  london: "United Kingdom",
  toronto: "Canada",
  vancouver: "Canada",
  sydney: "Australia",
};

const INDIA_CITIES = [
  "Bengaluru, India",
  "Hyderabad, India",
  "Chennai, India",
  "Mumbai, India",
  "Pune, India",
  "Delhi NCR, India",
  "Coimbatore, India",
];
const INDIA_CITY_ALIASES: Record<string, string> = {
  ahmedabad: "Ahmedabad",
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  chennai: "Chennai",
  coimbatore: "Coimbatore",
  delhi: "Delhi NCR",
  "delhi ncr": "Delhi NCR",
  ernakulam: "Kochi",
  gurgaon: "Delhi NCR",
  gurugram: "Delhi NCR",
  hyderabad: "Hyderabad",
  jaipur: "Jaipur",
  kolkata: "Kolkata",
  kochi: "Kochi",
  madurai: "Madurai",
  mumbai: "Mumbai",
  mysore: "Mysuru",
  mysuru: "Mysuru",
  noida: "Delhi NCR",
  pune: "Pune",
  surat: "Surat",
  trichy: "Trichy",
  tiruchirappalli: "Trichy",
  visakhapatnam: "Visakhapatnam",
  vizag: "Visakhapatnam",
};
export const ROLE_CATALOG_SOURCE_NAME = "Verified role catalog";
type RoleCatalogProfile = {
  title: string;
  aliases: string[];
  fresherTitles: string[];
  requiredSkills: string[];
  entrySalaryRange: string;
  seniorSalaryRange: string;
  summary: string;
};

const ROLE_CATALOG: RoleCatalogProfile[] = [
  {
    title: "Backend Engineer",
    aliases: ["Backend Developer", "Back-End Engineer", "API Engineer", "Server-Side Engineer"],
    fresherTitles: [
      "Junior Python Backend Developer",
      "Associate Software Engineer (APIs & SQL)",
      "Software Development Apprentice (2026 Freshers)",
    ],
    requiredSkills: ["APIs", "Node.js", "SQL", "Docker", "CI/CD"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹16–28 LPA",
    summary: "Design APIs, data services, and reliable backend systems.",
  },
  {
    title: "Frontend Engineer",
    aliases: ["Frontend Developer", "Front-End Developer", "UI Engineer", "React Developer"],
    fresherTitles: [
      "Junior Frontend Engineer",
      "Associate Frontend Developer Trainee",
      "Frontend Engineer Intern",
    ],
    requiredSkills: ["JavaScript", "TypeScript", "React", "HTML/CSS", "Testing"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹15–26 LPA",
    summary: "Build accessible, responsive product interfaces and client-side systems.",
  },
  {
    title: "Full-Stack Developer",
    aliases: [
      "Full Stack Developer",
      "Full Stack Engineer",
      "Full-Stack Engineer",
      "Fullstack Developer",
    ],
    fresherTitles: [
      "Associate Full-Stack Developer",
      "Graduate Engineer Trainee (React & Node.js)",
      "Junior Web Engineer (Fresher)",
    ],
    requiredSkills: ["JavaScript", "TypeScript", "React", "Node.js", "APIs", "SQL"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹16–30 LPA",
    summary: "Deliver product features across web clients, APIs, and data stores.",
  },
  {
    title: "ML Engineer",
    aliases: [
      "Machine Learning Engineer",
      "AI / ML Engineer",
      "AI Engineer",
      "Applied AI Engineer",
      "GenAI Engineer",
      "MLOps Engineer",
    ],
    fresherTitles: [
      "Jr. AI / ML Engineer",
      "AI Automation Engineer (Entry-Level)",
      "Data Science & ML Trainee",
    ],
    requiredSkills: ["Python", "SQL", "PyTorch", "Model Evaluation", "Data Pipelines"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹20–36 LPA",
    summary: "Train, evaluate, and deploy machine-learning and generative-AI systems.",
  },
  {
    title: "Data Analyst",
    aliases: [
      "Business Intelligence Analyst",
      "Analytics Analyst",
      "Product Analyst",
      "Associate Data Engineering Trainee",
    ],
    fresherTitles: [
      "Junior Data Analyst",
      "Junior SQL & BI Developer",
      "Associate Data Engineering Trainee",
    ],
    requiredSkills: ["SQL", "Python", "Data Visualization", "Statistics", "Excel"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹14–24 LPA",
    summary: "Turn product and business data into reliable metrics and decisions.",
  },
  {
    title: "DevOps / SRE",
    aliases: [
      "DevOps / SRE",
      "Cloud / DevOps",
      "DevOps Engineer",
      "SRE",
      "Site Reliability Engineer",
      "Cloud Engineer",
      "Platform Engineer",
    ],
    fresherTitles: [
      "Junior DevOps Engineer",
      "Associate Cloud & SRE Trainee",
      "Platform Engineering Intern (CI/CD & Docker)",
    ],
    requiredSkills: ["Linux", "Docker", "Kubernetes", "AWS / Cloud AI", "CI/CD", "SLIs/SLOs/SLAs"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹18–32 LPA",
    summary: "Automate infrastructure and improve deployment and service reliability.",
  },
  {
    title: "Mobile Developer",
    aliases: ["Mobile Engineer", "Android Developer", "iOS Developer", "React Native Developer"],
    fresherTitles: [
      "Junior Mobile Developer",
      "Associate Android Developer Trainee",
      "Mobile Developer Intern",
    ],
    requiredSkills: ["Kotlin or Swift", "Java", "APIs", "Testing", "Git & GitHub"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹16–28 LPA",
    summary: "Build, test, and ship dependable Android and iOS application features.",
  },
  {
    title: "Cybersecurity Engineer",
    aliases: [
      "Cybersecurity",
      "Security Engineer",
      "Application Security Engineer",
      "Security Analyst",
      "Product Security Engineer",
    ],
    fresherTitles: [
      "Junior Cybersecurity Engineer",
      "Associate Security Analyst Trainee",
      "Cybersecurity Intern",
    ],
    requiredSkills: [
      "Network Security",
      "Linux",
      "Python/scripting",
      "Cloud Security",
      "Threat Modeling",
    ],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹18–32 LPA",
    summary: "Assess application and cloud risks and strengthen security controls.",
  },
  {
    title: "QA / Automation Engineer",
    aliases: [
      "QA / Automation",
      "QA Engineer",
      "Automation Engineer",
      "SDET",
      "Quality Assurance Engineer",
    ],
    fresherTitles: [
      "Junior QA Automation Engineer",
      "Associate Test Engineer Trainee",
      "QA Automation Intern",
    ],
    requiredSkills: ["Testing", "Python/scripting", "JavaScript", "CI/CD", "APIs"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹14–25 LPA",
    summary: "Design automation strategy and reliable test coverage for shipped software.",
  },
  {
    title: "Data Engineer",
    aliases: ["Data Engineering", "Analytics Engineer", "Data Platform Engineer"],
    fresherTitles: [
      "Junior Data Engineer",
      "Associate Data Pipeline Engineer Trainee",
      "Data Engineering Intern",
    ],
    requiredSkills: ["SQL", "Python", "Data Pipelines", "Spark", "AWS / Cloud AI"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹18–32 LPA",
    summary: "Build scalable data pipelines, transformations, and analytics platforms.",
  },
  {
    title: "Software Engineer",
    aliases: ["Software Developer", "Application Engineer"],
    fresherTitles: [
      "Junior Software Engineer",
      "Associate Software Engineer Trainee",
      "Software Engineer Intern",
    ],
    requiredSkills: ["Python/scripting", "Java", "SQL", "APIs", "Git & GitHub"],
    entrySalaryRange: "₹3.5 – 8.5 LPA",
    seniorSalaryRange: "₹16–28 LPA",
    summary: "Build, test, and maintain production software for customer-facing products.",
  },
];
const INDIA_MUSE_CATEGORIES = ["Data and Analytics", "Software Engineering"];
const GREENHOUSE_COMPANIES = [
  { slug: "razorpay", name: "Razorpay" },
  { slug: "postman", name: "Postman" },
  { slug: "phonepe", name: "PhonePe" },
  { slug: "browserstack", name: "BrowserStack" },
  { slug: "groww", name: "Groww" },
  { slug: "meesho", name: "Meesho" },
  { slug: "cred", name: "CRED" },
  { slug: "databricks", name: "Databricks" },
  { slug: "rubrik", name: "Rubrik" },
  { slug: "zscaler", name: "Zscaler" },
  { slug: "servicenow", name: "ServiceNow" },
] as const;
const LEVER_COMPANIES = [
  { slug: "swiggy", name: "Swiggy" },
  { slug: "zeta", name: "Zeta" },
  { slug: "harness", name: "Harness" },
  { slug: "observeai", name: "Observe.AI" },
] as const;
const ML_ROLE_KEYWORDS = [
  "machine learning",
  "ml",
  "ai",
  "ai engineer",
  "applied ai",
  "genai",
  "generative ai",
  "llm",
  "agentic",
  "mlops",
  "llmops",
  "ai architect",
  "applied scientist",
  "artificial intelligence",
  "deep learning",
  "nlp",
  "natural language processing",
  "computer vision",
  "data scientist",
  "data science",
  "data engineer",
  "python",
];
const AI_ML_ROLE_PATTERN =
  /\b(?:machine learning|ml engineer|ai\s*\/\s*ml|ai engineer|applied ai|genai|generative ai|llm|agentic|mlops|llmops|ai architect|applied scientist)\b/i;
const NON_TECH_AI_ML_TITLE_PATTERN =
  /\b(?:underwriter|underwriting|accountant|accounting|auditor|investment banker|investment analyst|loan officer|actuary|financial analyst|finance analyst|credit analyst|credit risk analyst)\b/i;
const APAC_SEARCH_LOCATIONS = new Set([
  "australia",
  "bangladesh",
  "china",
  "hong kong",
  "india",
  "indonesia",
  "japan",
  "malaysia",
  "nepal",
  "new zealand",
  "pakistan",
  "philippines",
  "singapore",
  "south korea",
  "sri lanka",
  "taiwan",
  "thailand",
  "vietnam",
]);

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function httpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function stripHtmlToText(raw: string): string {
  const decodeEntities = (value: string) =>
    value.replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[\da-f]+|\d+);/gi, (entity) => {
      const namedEntities: Record<string, string> = {
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&apos;": "'",
        "&nbsp;": " ",
      };
      const namedEntity = namedEntities[entity.toLowerCase()];
      if (namedEntity !== undefined) return namedEntity;

      const codePoint = entity.toLowerCase().startsWith("&#x")
        ? Number.parseInt(entity.slice(3, -1), 16)
        : Number.parseInt(entity.slice(2, -1), 10);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    });

  let text = raw;
  for (let pass = 0; pass < 5; pass += 1) {
    const decoded = decodeEntities(text);
    if (decoded === text) break;
    text = decoded;
  }

  return text
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?(?:p|div|br|li|h[1-6])\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

function taxonomyPattern(skill: string): RegExp {
  const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
}

export function extractRequiredSkills(text: string): string[] {
  const source = text.toLowerCase();
  const found = SKILL_TAXONOMY.filter((skill) =>
    (SKILL_ALIASES[skill] ?? taxonomyPattern(skill)).test(source),
  );
  return found.filter((skill, index) =>
    found.slice(0, index).every((previous) => !skillsEquivalent(previous, skill)),
  );
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findRoleCatalogProfile(role: string) {
  const normalizedRole = normalizeText(role);
  return ROLE_CATALOG.find((profile) =>
    [profile.title, ...profile.aliases, ...profile.fresherTitles].some(
      (alias) => normalizeText(alias) === normalizedRole,
    ),
  );
}

export function getRoleSearchAliases(role: string): string[] {
  const profile = findRoleCatalogProfile(role);
  const candidates = profile
    ? [role.trim(), profile.title, ...profile.aliases]
    : (() => {
        const words = role.trim().split(/\s+/).filter(Boolean);
        const meaningfulWords = words.filter(
          (word) => !NON_ROLE_TERMS.has(normalizeText(word)) && normalizeText(word).length > 2,
        );
        const roleSuffix = words[words.length - 1] ?? "";
        const customAliases =
          meaningfulWords.length > 1 ? meaningfulWords.map((word) => `${word} ${roleSuffix}`) : [];
        return [role.trim(), ...customAliases];
      })();

  const seen = new Set<string>();
  return candidates.filter((alias) => {
    const normalizedAlias = normalizeText(alias);
    if (!normalizedAlias || seen.has(normalizedAlias)) return false;
    seen.add(normalizedAlias);
    return true;
  });
}

const FRESHER_QUERY_QUALIFIERS = [
  "Junior",
  "Associate",
  "Graduate Engineer Trainee",
  "Fresher",
  "Entry Level",
];

function getRoleSearchQueryTerms(role: string): string[] {
  const roleAliases = getRoleSearchAliases(role).slice(0, 5);
  return Array.from(
    new Set([
      ...roleAliases,
      ...FRESHER_QUERY_QUALIFIERS.map((qualifier) => `${role.trim()} ${qualifier}`),
    ]),
  );
}

export function jobMatchesRole(job: Pick<LiveJob, "title" | "description">, role: string): boolean {
  return roleMatchRank(job, role) < 3;
}

export function roleMatchRank(job: Pick<LiveJob, "title" | "description">, role: string): number {
  const normalizedRole = normalizeText(role);
  const normalizedTitle = normalizeText(job.title);
  if (!normalizedRole) return 0;
  if (normalizedTitle.includes(normalizedRole)) return 0;

  const profile = findRoleCatalogProfile(role);
  const aliasMatch = [...getRoleSearchAliases(role), ...(profile?.fresherTitles ?? [])].some(
    (alias) => {
      const normalizedAlias = normalizeText(alias);
      return normalizedAlias !== normalizedRole && normalizedTitle.includes(normalizedAlias);
    },
  );
  if (aliasMatch) return 1;

  if (AI_ML_ROLE_PATTERN.test(role)) {
    const title = normalizeText(job.title);
    const description = normalizeText(job.description);
    if (NON_TECH_AI_ML_TITLE_PATTERN.test(job.title)) return 3;
    const includesKeyword = (text: string, keyword: string) =>
      ` ${text} `.includes(` ${normalizeText(keyword)} `);
    if (ML_ROLE_KEYWORDS.some((keyword) => includesKeyword(title, keyword))) return 1;
    if (ML_ROLE_KEYWORDS.some((keyword) => includesKeyword(description, keyword))) return 2;
    return 3;
  }
  if (/\b(front ?end|frontend)\b/i.test(role)) {
    return /\b(front ?end|frontend|ui engineer)\b/i.test(job.title) ? 1 : 3;
  }
  if (/\b(back ?end|backend)\b/i.test(role)) {
    return /\b(back ?end|backend|server ?side)\b/i.test(job.title) ? 1 : 3;
  }

  const keywords = normalizedRole
    .split(" ")
    .filter((term) => term.length > 2 && !NON_ROLE_TERMS.has(term));
  if (keywords.length === 0) return 0;
  const titleMatches = keywords.filter((term) => normalizedTitle.split(" ").includes(term));
  const requiredMatches = Math.min(2, keywords.length);
  return titleMatches.length >= requiredMatches ? 1 : 3;
}

export function broaderLocation(location: string): string | null {
  const normalized = location.trim().toLowerCase();
  if (!normalized || normalized === "remote") return null;
  const commaParts = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (commaParts.length > 1) return commaParts[commaParts.length - 1] ?? null;
  return CITY_REGIONS[normalized] ?? null;
}

function isRemote(location: string): boolean {
  return /\b(remote|anywhere|worldwide|global)\b/i.test(location);
}

function isIndiaBoardLocation(location: string): boolean {
  return /\b(?:india|bengaluru|bangalore|hyderabad|chennai|pune|mumbai|gurugram|gurgaon|noida|coimbatore|apac)\b/.test(
    normalizeText(location),
  );
}

function isIndiaLocationQuery(location: string): boolean {
  return locationMentionsIndiaOrApac(location);
}

function isWorldwideRemote(location: string): boolean {
  const normalized = normalizeText(location);
  if (!isRemote(location)) return false;
  if (/\b(anywhere|worldwide|global)\b/i.test(normalized)) return true;
  const remaining = normalized
    .replace(/\b(remote|flexible|only|work from anywhere)\b/g, " ")
    .trim();
  return remaining.length === 0;
}

function isDirectLocationMatch(jobLocation: string, requestedLocation: string): boolean {
  const query = normalizeText(requestedLocation);
  if (!query) return true;
  if (query === "remote") return isRemote(jobLocation);
  if (isWorldwideRemote(jobLocation)) return false;
  return normalizeText(jobLocation).includes(query);
}

function isRegionalLocationMatch(jobLocation: string, requestedLocation: string): boolean {
  if (isWorldwideRemote(jobLocation)) return false;
  const region = broaderLocation(requestedLocation);
  const normalizedJob = normalizeText(jobLocation);
  if (region && normalizedJob.includes(normalizeText(region))) return true;

  const requestedRegion = normalizeText(region || requestedLocation);
  if (
    requestedRegion === "india" &&
    Object.entries(CITY_REGIONS).some(
      ([city, cityRegion]) =>
        cityRegion === "India" && ` ${normalizedJob} `.includes(` ${normalizeText(city)} `),
    )
  ) {
    return true;
  }
  return (
    APAC_SEARCH_LOCATIONS.has(requestedRegion) &&
    /\b(apac|asia pacific|asia)\b/i.test(normalizedJob)
  );
}

export function locationMatchRank(job: Pick<LiveJob, "location">, location: string): number {
  if (isDirectLocationMatch(job.location, location)) return 0;
  if (normalizeText(location) === "remote") return isRemote(job.location) ? 0 : 3;
  if (isRegionalLocationMatch(job.location, location)) return 1;
  if (isWorldwideRemote(job.location)) return 2;
  return 3;
}

function labelWorldwideRemoteJobs(jobs: LiveJob[], requestedLocation: string): LiveJob[] {
  const eligibilityLocation = broaderLocation(requestedLocation) || requestedLocation;
  return jobs.map((job) =>
    isWorldwideRemote(job.location) && normalizeText(requestedLocation) !== "remote"
      ? {
          ...job,
          location: `Remote · Worldwide (${eligibilityLocation}-eligible)`,
        }
      : job,
  );
}

export function filterJobsByLocation(
  jobs: LiveJob[],
  location: string,
): { jobs: LiveJob[]; matchedLocation: string; broadened: boolean } {
  const eligible = jobs
    .map((job) => ({ job, rank: locationMatchRank(job, location) }))
    .filter(({ rank }) => rank < 3)
    .sort((first, second) => first.rank - second.rank)
    .map(({ job }) => job);
  if (eligible.length === 0) return { jobs: [], matchedLocation: location, broadened: false };

  const direct = eligible.some((job) => locationMatchRank(job, location) === 0);
  const region = broaderLocation(location);
  const regional = eligible.some((job) => locationMatchRank(job, location) === 1);
  const requestedRegion = normalizeText(region || location);
  const matchedLocation = direct
    ? location
    : regional
      ? region || (requestedRegion === "india" ? "India" : "Asia Pacific")
      : "Worldwide remote";
  return { jobs: eligible, matchedLocation, broadened: !direct };
}

function skillsEquivalent(first: string, second: string): boolean {
  const a = normalizeText(first);
  const b = normalizeText(second);
  if (a === b) return true;
  const aliasGroups = [
    ["git & github", "git", "github"],
    ["python scripting", "python", "scripting"],
    ["html css", "html", "css"],
    ["kotlin or swift", "kotlin", "swift"],
    ["apis", "api"],
    ["javascript", "js"],
    ["typescript", "ts"],
    ["node js", "node"],
    ["c c", "c programming"],
  ];
  return aliasGroups.some(
    (group) => group.map(normalizeText).includes(a) && group.map(normalizeText).includes(b),
  );
}

export function getStudentSkillReadiness(
  skills: Skill[],
  records: VerificationRecord[],
): StudentSkillReadiness {
  const verified = skills
    .filter((skill) => skillState(skill) === "verified")
    .filter(
      (skill, index, list) =>
        list.findIndex((candidate) => skillsEquivalent(candidate.name, skill.name)) === index,
    );
  const multiLayerVerifiedSkillCount = verified.filter((skill) =>
    records.some(
      (record) =>
        record.outcome === "verified" &&
        getVerificationIntegrityStatus(record) !== "flagged" &&
        getVerificationLayerCount(record) >= 2 &&
        skillsEquivalent(record.skillName, skill.name),
    ),
  ).length;
  return {
    verifiedSkillCount: verified.length,
    multiLayerVerifiedSkillCount,
    tier: multiLayerVerifiedSkillCount >= 2 ? "job_ready" : "foundation",
  };
}

export function getSkillLevelAlignment(
  job: Pick<LiveJob, "recommendedTier">,
  readiness: StudentSkillReadiness,
): string {
  if (job.recommendedTier === "foundation" || readiness.tier === "job_ready") {
    return "Best for your current skill level";
  }
  const remainingSkills = Math.max(1, 2 - readiness.multiLayerVerifiedSkillCount);
  return `Verify ${remainingSkills} more skill${remainingSkills === 1 ? "" : "s"} to unlock`;
}

export function scoreJobFit(
  job: Pick<LiveJob, "requiredSkills"> & Partial<Pick<LiveJob, "recommendedTier">>,
  skills: Skill[],
  records: VerificationRecord[] = [],
) {
  const readiness = getStudentSkillReadiness(skills, records);
  const recommendedTier = job.recommendedTier ?? "foundation";
  const verified = skills
    .filter((skill) => skillState(skill) === "verified")
    .map((skill) => skill.name);
  const matched = job.requiredSkills.filter((required) =>
    verified.some((skill) => skillsEquivalent(skill, required)),
  );
  const missing = job.requiredSkills.filter((required) => !matched.includes(required));
  const pct = job.requiredSkills.length
    ? Math.round((matched.length / job.requiredSkills.length) * 100)
    : 0;
  return {
    low: Math.max(0, pct - 7),
    high: Math.min(100, pct + 6),
    pct,
    matched,
    missing,
    readiness,
    skillLevelAlignment: getSkillLevelAlignment({ recommendedTier }, readiness),
  };
}

export function rankJobsForStudent(
  jobs: LiveJob[],
  skills: Skill[],
  records: VerificationRecord[],
  role: string,
  location: string,
): RankedJob[] {
  const readiness = getStudentSkillReadiness(skills, records);
  const opportunityPriority = (job: LiveJob) => {
    if (job.recommendedTier !== readiness.tier) return 2;
    if (readiness.tier === "job_ready") {
      if (job.opportunityType === "internship" && job.ppoAvailable) return 0;
      return job.opportunityType === "full_time" ? 1 : 2;
    }
    return job.opportunityType === "internship" ? 0 : 1;
  };

  return jobs
    .map((job) => ({ job, ...scoreJobFit(job, skills, records) }))
    .sort((first, second) => {
      const tierPriority = opportunityPriority(first.job) - opportunityPriority(second.job);
      if (tierPriority !== 0) return tierPriority;
      if (first.pct !== second.pct) return second.pct - first.pct;
      const rolePriority = roleMatchRank(first.job, role) - roleMatchRank(second.job, role);
      if (rolePriority !== 0) return rolePriority;
      const locationPriority =
        locationMatchRank(first.job, location) - locationMatchRank(second.job, location);
      if (locationPriority !== 0) return locationPriority;
      return first.job.title.localeCompare(second.job.title);
    });
}

export function matchesWorkModeFilter(
  job: Pick<LiveJob, "title" | "description" | "location">,
  filter: WorkModeFilter,
): boolean {
  if (filter === "all") return true;
  const modeText = normalizeText(`${job.title} ${job.location}`);
  const descriptionText = normalizeText(job.description);
  const locationText = normalizeText(job.location);
  const remotePattern = /\b(?:remote|anywhere|worldwide|work from home|wfh)\b/;
  const hybridPattern = /\bhybrid\b/;
  const onsitePattern = /\b(?:on site|onsite|in office|office based)\b/;

  if (filter === "remote-india") {
    const remoteMention = `${modeText} ${descriptionText}`;
    const explicitlyNotRemote = /\b(?:not|no|non) remote\b/.test(remoteMention);
    const remote =
      isRemote(job.location) ||
      (!explicitlyNotRemote &&
        (remotePattern.test(modeText) || remotePattern.test(descriptionText)));
    if (!remote) return false;
    if (isWorldwideRemote(job.location)) return true;
    if (locationMentionsIndiaOrApac(job.location)) return true;
    if (isRemote(job.location)) return false;
    if (locationMentionsIndiaOrApac(job.description)) return true;
    return !locationText || locationText === "flexible";
  }

  if (isRemote(job.location)) return false;
  if (hybridPattern.test(locationText) || onsitePattern.test(locationText)) return true;
  return hybridPattern.test(descriptionText) || onsitePattern.test(descriptionText);
}

function locationMentionsIndiaOrApac(value: string): boolean {
  const normalized = normalizeText(value);
  if (/\b(?:india|apac|asia pacific|asia)\b/.test(normalized)) return true;
  return Object.entries(CITY_REGIONS).some(
    ([city, region]) =>
      region === "India" && ` ${normalized} `.includes(` ${normalizeText(city)} `),
  );
}

export function matchesExperienceFilter(
  job: Pick<LiveJob, "title" | "description" | "experienceLevel">,
  filter: ExperienceFilter,
): boolean {
  if (filter === "all") return true;
  const text = normalizeText(`${job.title} ${job.description} ${job.experienceLevel ?? ""}`);
  const entryLevel =
    /\b(?:intern|internship|entry|early career|new grad|graduate|fresher|junior|associate)\b/.test(
      text,
    ) ||
    /\b(?:engineer i|analyst i)\b/.test(text) ||
    /\b[0-2]\s+(?:(?:to)\s+)?[1-3]\s+(?:years?|yrs?)\b/.test(text) ||
    /\b[0-2]\s+(?:years?|yrs?)\b/.test(text);
  const midSenior =
    /\b(?:mid level|mid senior|senior|staff|principal|lead|manager)\b/.test(text) ||
    /\b[3-9]\d*\s+(?:years?|yrs?)\b/.test(text) ||
    /\b[3-9]\s+(?:(?:to)\s+)?[3-9]\s+(?:years?|yrs?)\b/.test(text);
  return filter === "entry" || filter === "internship-entry" ? entryLevel : midSenior;
}

export function get2026MarketSignals(job: Pick<LiveJob, "requiredSkills">): string[] {
  const hasAny = (skills: string[]) =>
    job.requiredSkills.some((required) =>
      skills.some((skill) => skillsEquivalent(required, skill)),
    );
  const signals: string[] = [];
  if (
    hasAny([
      "LLMs",
      "RAG",
      "Prompt Engineering",
      "Agentic Workflows",
      "LangChain / LangGraph",
      "Vector Databases",
    ])
  ) {
    signals.push("GenAI & Agents");
  }
  if (hasAny(["MLOps", "LLMOps", "Model Serving", "Model Evaluation", "FastAPI"])) {
    signals.push("Production AI / MLOps");
  }
  if (
    hasAny([
      "AWS / Cloud AI",
      "Cloud",
      "Docker",
      "Kubernetes",
      "CI/CD",
      "Deployment",
      "Model Deployment",
    ])
  ) {
    signals.push("Cloud Deployment");
  }
  return signals;
}

const HIGH_GROWTH_SKILLS = [
  "RAG",
  "LLMs",
  "Agentic Workflows",
  "MLOps",
  "LLMOps",
  "Model Serving",
  "FastAPI",
  "AWS / Cloud AI",
  "AI Governance & Safety",
];

export function recommendNextSkillToVerify(
  job: Pick<LiveJob, "requiredSkills">,
  missing: string[],
  role: string,
  matchedCount: number,
): { skill: string; points: number } | null {
  if (missing.length === 0 || job.requiredSkills.length === 0) return null;
  const coreRequirements = requirementsForRole(role)
    .filter((requirement) => requirement.importance === "core")
    .map((requirement) => requirement.skill);
  const skill =
    missing.find((candidate) =>
      coreRequirements.some((required) => skillsEquivalent(candidate, required)),
    ) ??
    missing.find((candidate) =>
      HIGH_GROWTH_SKILLS.some((highGrowth) => skillsEquivalent(candidate, highGrowth)),
    ) ??
    missing[0];
  if (!skill) return null;
  const currentPct = Math.round((matchedCount / job.requiredSkills.length) * 100);
  const nextPct = Math.round(((matchedCount + 1) / job.requiredSkills.length) * 100);
  return { skill, points: nextPct - currentPct };
}

export function generateEvidenceBackedApplicationDraft(
  job: Pick<LiveJob, "title" | "company" | "requiredSkills"> & Partial<Pick<LiveJob, "source">>,
  records: VerificationRecord[],
  applicantName = "",
): string {
  const verifiedRecords = records.filter((record) => record.outcome === "verified");
  const verifiedSkills = Array.from(
    new Set(verifiedRecords.map((record) => record.skillName.trim()).filter(Boolean)),
  );
  const matchedRequirements = job.requiredSkills.filter((required) =>
    verifiedRecords.some((record) => skillsEquivalent(record.skillName, required)),
  );
  const matchedRecords = verifiedRecords.filter((record) =>
    matchedRequirements.some((required) => skillsEquivalent(record.skillName, required)),
  );
  const proofLinks = Array.from(
    new Set(
      matchedRecords.flatMap((record) => {
        if (record.method !== "github-repo" || !record.evidenceUrl) return [];
        const safeUrl = httpUrl(record.evidenceUrl);
        if (!safeUrl || !["github.com", "www.github.com"].includes(new URL(safeUrl).hostname)) {
          return [];
        }
        return [`${record.skillName}: ${safeUrl}`];
      }),
    ),
  );
  const lines = [
    job.source?.startsWith(ROLE_CATALOG_SOURCE_NAME)
      ? "Hello Hiring Team,"
      : `Hello ${job.company} hiring team,`,
    "",
    `I’m interested in the ${job.title} role.`,
  ];
  if (matchedRequirements.length > 0) {
    lines.push(
      `The listing highlights ${matchedRequirements.join(", ")}, and I can support these requirements with verified evidence.`,
    );
  } else if (verifiedSkills.length > 0) {
    lines.push(
      `My currently verified skills include ${verifiedSkills.slice(0, 5).join(", ")}. I would welcome a conversation about how my experience aligns with the role.`,
    );
  } else {
    lines.push(
      "I would welcome a conversation about the role and the evidence you value for its requirements.",
    );
  }
  if (proofLinks.length > 0) {
    lines.push("", "Relevant GitHub proof:", ...proofLinks.map((proof) => `- ${proof}`));
  }
  lines.push("", "Thank you,", applicantName.trim() || "Your name");
  return lines.join("\n");
}

function makeJob(
  source: string,
  id: string,
  title: string,
  company: string,
  location: string,
  postedAt: string,
  applyUrl: string,
  description: string,
  tags: string[] = [],
): LiveJob | null {
  const safeApplyUrl = httpUrl(applyUrl);
  if (!id || !title || !company || !location || !safeApplyUrl) return null;
  const cleanDescription = stripHtmlToText(description);
  const requiredSkills = extractRequiredSkills(`${title}\n${cleanDescription}\n${tags.join(" ")}`);
  const opportunityType = /\b(?:intern|internship|apprentice|trainee)\b/i.test(
    `${title} ${cleanDescription}`,
  )
    ? "internship"
    : "full_time";
  const ppoAvailable =
    opportunityType === "internship" &&
    /\b(?:ppo|pre[- ]placement|return offer|conversion opportunity)\b/i.test(
      `${title} ${cleanDescription}`,
    );
  const durationMatch = cleanDescription.match(/\b([3-6])\s*(?:-|to)\s*([3-6])\s+months?\b/i);
  return {
    id: `${source.toLowerCase().replace(/[^a-z0-9]+/g, "-")}:${id}`,
    title,
    company,
    location,
    postedAt: postedAt || "Date not listed",
    applyUrl: safeApplyUrl,
    description: cleanDescription,
    requiredSkills,
    source,
    opportunityType,
    recommendedTier:
      opportunityType === "full_time" || ppoAvailable || requiredSkills.length > 2
        ? "job_ready"
        : "foundation",
    durationMonths:
      opportunityType === "internship"
        ? Number(durationMatch?.[2] ?? durationMatch?.[1] ?? 3)
        : undefined,
    ppoAvailable,
  };
}

function normalizeMuse(payload: unknown): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.results).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const company = asRecord(job.company);
    const refs = asRecord(job.refs);
    const locations = asArray(job.locations)
      .map((item) => asString(asRecord(item)?.name))
      .filter(Boolean);
    const experienceLevel = asArray(job.levels)
      .map((item) => asString(asRecord(item)?.name))
      .filter(Boolean)
      .join(" · ");
    const normalized = makeJob(
      "The Muse",
      asString(job.id),
      asString(job.name),
      asString(company?.name),
      locations.join(" · "),
      asString(job.publication_date),
      asString(refs?.landing_page),
      asString(job.contents),
    );
    return normalized ? [{ ...normalized, experienceLevel }] : [];
  });
}

function normalizeArbeitnow(payload: unknown): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.data).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const tags = asArray(job.tags).map(asString).filter(Boolean);
    const rawLocation = asString(job.location);
    const remote = job.remote === true;
    const location = remote
      ? rawLocation && !isRemote(rawLocation)
        ? `Remote · ${rawLocation}`
        : rawLocation || "Remote"
      : rawLocation;
    const normalized = makeJob(
      "Arbeitnow",
      asString(job.slug) || asString(job.url),
      asString(job.title),
      asString(job.company_name),
      location,
      asString(job.created_at),
      asString(job.url),
      asString(job.description),
      tags,
    );
    return normalized ? [normalized] : [];
  });
}

function normalizeRemotive(payload: unknown): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.jobs).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const tags = asArray(job.tags).map(asString).filter(Boolean);
    const location = asString(job.candidate_required_location) || "Remote";
    const normalized = makeJob(
      "Remotive",
      asString(job.id),
      asString(job.title),
      asString(job.company_name),
      location,
      asString(job.publication_date),
      asString(job.url),
      asString(job.description),
      tags,
    );
    return normalized ? [normalized] : [];
  });
}

function normalizeJobicy(payload: unknown): LiveJob[] {
  const payloads = Array.isArray(payload) ? payload : [payload];
  return payloads.flatMap((entry) => {
    const root = asRecord(entry);
    return asArray(root?.jobs).flatMap((item) => {
      const job = asRecord(item);
      if (!job) return [];
      const tags = [
        ...asArray(job.jobIndustry).map(asString),
        ...asArray(job.jobType).map(asString),
      ].filter(Boolean);
      const experienceLevel =
        asString(job.jobLevel) || asArray(job.jobLevel).map(asString).filter(Boolean).join(" · ");
      const normalized = makeJob(
        "Jobicy",
        asString(job.id) || asString(job.jobSlug),
        asString(job.jobTitle) || asString(job.title),
        asString(job.companyName) || asString(job.company_name),
        asString(job.jobGeo) || asString(job.location) || "Anywhere",
        asString(job.pubDate) || asString(job.publication_date),
        asString(job.url) || asString(job.applyUrl),
        asString(job.jobDescription) || asString(job.jobExcerpt) || asString(job.description),
        tags,
      );
      return normalized ? [{ ...normalized, experienceLevel }] : [];
    });
  });
}

function normalizePostedAt(value: unknown): string {
  if (typeof value === "number") {
    const timestamp = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  }
  const raw = asString(value);
  if (/^\d{10,13}$/.test(raw)) {
    const numericDate = Number(raw);
    return normalizePostedAt(numericDate);
  }
  return raw;
}

function normalizeGreenhouse(payload: unknown, slug: string, companyName: string): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.jobs).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const locationRecord = asRecord(job.location);
    const location = asString(locationRecord?.name) || asString(job.location);
    if (!isIndiaBoardLocation(location)) return [];
    const departments = asArray(job.departments)
      .map((department) => asString(asRecord(department)?.name))
      .filter(Boolean);
    const normalized = makeJob(
      "Greenhouse",
      `${slug}-${asString(job.id)}`,
      asString(job.title),
      companyName,
      location,
      normalizePostedAt(job.updated_at || job.first_published || job.created_at),
      asString(job.absolute_url),
      asString(job.content) || asString(job.description),
      departments,
    );
    return normalized ? [normalized] : [];
  });
}

function normalizeLever(payload: unknown, slug: string, companyName: string): LiveJob[] {
  return asArray(payload).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const categories = asRecord(job.categories);
    const location =
      asString(categories?.location) ||
      asString(asRecord(job.location)?.name) ||
      asString(job.location);
    if (!isIndiaBoardLocation(location)) return [];
    const listText = asArray(job.lists)
      .map((list) => {
        const record = asRecord(list);
        return [asString(record?.text), asString(record?.content)].filter(Boolean).join(": ");
      })
      .filter(Boolean);
    const tags = [asString(categories?.team), asString(categories?.commitment)].filter(Boolean);
    const description = [asString(job.descriptionPlain), asString(job.description), ...listText]
      .filter(Boolean)
      .join("\n");
    const normalized = makeJob(
      "Lever",
      `${slug}-${asString(job.id)}`,
      asString(job.text) || asString(job.title),
      companyName,
      location,
      normalizePostedAt(job.createdAt || job.created_at),
      asString(job.hostedUrl) || asString(job.applyUrl),
      description,
      tags,
    );
    return normalized ? [normalized] : [];
  });
}

function normalizeAdzuna(payload: unknown): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.results).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const company = asRecord(job.company);
    const locationRecord = asRecord(job.location);
    const locationParts = asArray(locationRecord?.area).map(asString).filter(Boolean);
    const rawLocation =
      asString(locationRecord?.display_name) || locationParts.join(", ") || "India";
    const location = isRemote(rawLocation)
      ? isIndiaBoardLocation(rawLocation)
        ? rawLocation
        : "Remote · India"
      : /\b(?:india|apac)\b/.test(normalizeText(rawLocation))
        ? rawLocation
        : `${rawLocation}, India`;
    const category = asString(asRecord(job.category)?.label);
    const normalized = makeJob(
      "Adzuna India",
      asString(job.id),
      asString(job.title),
      asString(company?.display_name),
      location,
      normalizePostedAt(job.created),
      asString(job.redirect_url),
      asString(job.description),
      category ? [category] : [],
    );
    return normalized ? [normalized] : [];
  });
}

function normalizeJSearch(payload: unknown): LiveJob[] {
  const root = asRecord(payload);
  return asArray(root?.data).flatMap((item) => {
    const job = asRecord(item);
    if (!job) return [];
    const parts = [
      asString(job.job_city),
      asString(job.job_state),
      asString(job.job_country),
    ].filter(Boolean);
    const location =
      job.job_is_remote === true
        ? `Remote${parts.length ? ` · ${parts.join(", ")}` : ""}`
        : parts.join(", ");
    const normalized = makeJob(
      "JSearch",
      asString(job.job_id),
      asString(job.job_title),
      asString(job.employer_name),
      location,
      asString(job.job_posted_at_datetime_utc),
      asString(job.job_apply_link),
      asString(job.job_description),
      asArray(job.job_required_skills).map(asString).filter(Boolean),
    );
    return normalized ? [normalized] : [];
  });
}

async function fetchJson(url: string, headers?: HeadersInit, timeoutMs = 12000): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) throw new Error(`Job API request failed (${response.status}).`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSource(
  name: string,
  request: () => Promise<unknown>,
  normalize: (payload: unknown) => LiveJob[],
): Promise<{ status: JobSourceStatus; jobs: LiveJob[] }> {
  try {
    const payload = await request();
    return { status: { name, available: true }, jobs: normalize(payload) };
  } catch {
    return { status: { name, available: false }, jobs: [] };
  }
}

async function fetchMultipleSources(
  name: string,
  requests: Array<() => Promise<unknown>>,
  normalize: (payload: unknown) => LiveJob[],
): Promise<{ status: JobSourceStatus; jobs: LiveJob[] }> {
  const results = await Promise.all(
    requests.map((request) => fetchSource(name, request, normalize)),
  );
  return {
    status: { name, available: results.some(({ status }) => status.available) },
    jobs: uniqueJobs(results.flatMap(({ jobs }) => jobs)),
  };
}

async function fetchIndiaCompanyBoards(): Promise<{
  status: JobSourceStatus;
  jobs: LiveJob[];
}> {
  const boardRequests = [
    ...GREENHOUSE_COMPANIES.map(({ slug, name }) => ({
      source: `Greenhouse · ${name}`,
      url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
      normalize: (payload: unknown) => normalizeGreenhouse(payload, slug, name),
    })),
    ...LEVER_COMPANIES.map(({ slug, name }) => ({
      source: `Lever · ${name}`,
      url: `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
      normalize: (payload: unknown) => normalizeLever(payload, slug, name),
    })),
  ];
  const results = await Promise.all(
    boardRequests.map(({ source, url, normalize }) =>
      fetchSource(source, () => fetchJson(url, undefined, 4000), normalize),
    ),
  );
  return {
    status: {
      name: "India company boards",
      available: results.some(({ status }) => status.available),
    },
    jobs: uniqueJobs(results.flatMap(({ jobs }) => jobs)),
  };
}

function museUrl(location: string, category?: string): string {
  const url = new URL("https://www.themuse.com/api/public/jobs");
  url.searchParams.set("page", "1");
  url.searchParams.set("descending", "true");
  if (location) url.searchParams.set("location", location);
  if (category) url.searchParams.set("category", category);
  return url.toString();
}

function museSearches(location: string): Array<{ location: string; category?: string }> {
  const region = broaderLocation(location);
  const isIndiaSearch =
    normalizeText(location) === "india" || normalizeText(region ?? "") === "india";
  const locations = [location];
  if (region && normalizeText(region) !== normalizeText(location)) locations.push(region);
  if (isIndiaSearch) locations.push("India");
  locations.push("Flexible / Remote");

  const searches: Array<{ location: string; category?: string }> = locations
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => ({ location: item }));
  if (isIndiaSearch) {
    searches.push(
      ...INDIA_CITIES.flatMap((city) =>
        INDIA_MUSE_CATEGORIES.map((category) => ({ location: city, category })),
      ),
    );
  }
  const seen = new Set<string>();
  return searches.filter((search) => {
    const key = `${normalizeText(search.location)}:${normalizeText(search.category ?? "")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function jobicyTag(role: string): string {
  if (AI_ML_ROLE_PATTERN.test(role)) {
    return "machine-learning";
  }
  return normalizeText(role).replace(/\s+/g, "-");
}

async function fetchJobicyPayload(role: string, location: string): Promise<unknown> {
  const tags = Array.from(new Set(getRoleSearchAliases(role).slice(0, 5).map(jobicyTag)));
  const taggedResults = await Promise.all(
    tags.map(async (tag) => {
      try {
        return {
          payload: await fetchJson(
            `https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(tag)}`,
          ),
        };
      } catch {
        return null;
      }
    }),
  );
  const taggedPayloads = taggedResults.flatMap((result) => (result ? [result.payload] : []));
  const taggedJobs = uniqueJobs(taggedPayloads.flatMap(normalizeJobicy));
  const relevantTaggedJobs = taggedJobs.filter((job) => jobMatchesRole(job, role));
  if (filterJobsByLocation(relevantTaggedJobs, location).jobs.length > 0) return taggedPayloads;

  try {
    const generalPayload = await fetchJson("https://jobicy.com/api/v2/remote-jobs?count=50");
    return [...taggedPayloads, generalPayload];
  } catch (cause) {
    if (taggedPayloads.length > 0) return taggedPayloads;
    throw cause;
  }
}

function uniqueJobs(jobs: LiveJob[]): LiveJob[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    const key = job.applyUrl.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type FallbackLocationTarget = {
  label: string;
  searchLocation: string;
  focus: string;
};

const REMOTE_FALLBACK_TARGETS: FallbackLocationTarget[] = [
  {
    label: "Remote (India-eligible)",
    searchLocation: "India",
    focus: "product teams",
  },
  {
    label: "Remote (India-eligible)",
    searchLocation: "India",
    focus: "platform teams",
  },
  {
    label: "Remote (India-eligible)",
    searchLocation: "India",
    focus: "distributed teams",
  },
];

function getIndianCityName(location: string): string | undefined {
  const normalizedLocation = normalizeText(location);
  return Object.entries(INDIA_CITY_ALIASES)
    .sort(([first], [second]) => second.length - first.length)
    .find(([alias]) => ` ${normalizedLocation} `.includes(` ${normalizeText(alias)} `))?.[1];
}

function cityFallbackTarget(city: string): FallbackLocationTarget {
  return {
    label: `Hybrid / On-site · ${city}, India`,
    searchLocation: city,
    focus: "hybrid and on-site teams",
  };
}

function cityFallbackTargets(city: string): FallbackLocationTarget[] {
  if (city === "Chennai") {
    return [
      {
        label: "OMR / Sholinganallur, Chennai",
        searchLocation: city,
        focus: "hybrid and on-site teams in the OMR and Sholinganallur tech corridor",
      },
      {
        label: "Guindy, Chennai",
        searchLocation: city,
        focus: "hybrid and on-site teams in Guindy",
      },
      {
        label: "DLF IT Park, Chennai",
        searchLocation: city,
        focus: "hybrid and on-site teams at DLF IT Park",
      },
      {
        label: "Hybrid • Chennai, Tamil Nadu",
        searchLocation: city,
        focus: "hybrid teams across Chennai",
      },
    ];
  }
  return [cityFallbackTarget(city)];
}

function getFallbackLocationTargets(location: string): FallbackLocationTarget[] {
  const normalizedLocation = normalizeText(location);
  if (/\bremote\b/.test(normalizedLocation)) return REMOTE_FALLBACK_TARGETS;

  const requestedCity = getIndianCityName(location);
  if (requestedCity) {
    return [...cityFallbackTargets(requestedCity), ...REMOTE_FALLBACK_TARGETS.slice(0, 2)];
  }
  if (isIndiaLocationQuery(location)) {
    return [
      ...INDIA_CITIES.map((city) => cityFallbackTarget(city.replace(/, India$/, ""))),
      ...REMOTE_FALLBACK_TARGETS.slice(0, 2),
    ];
  }

  if (broaderLocation(location) === "India" || normalizedLocation === "india") {
    return [
      ...INDIA_CITIES.map((city) => cityFallbackTarget(city.replace(/, India$/, ""))),
      ...REMOTE_FALLBACK_TARGETS.slice(0, 2),
    ];
  }

  const localTarget: FallbackLocationTarget = {
    label: `${location} · Hybrid / On-site`,
    searchLocation: location,
    focus: "hybrid and on-site teams",
  };
  return [
    localTarget,
    { ...localTarget, focus: "product teams" },
    { ...localTarget, focus: "platform teams" },
  ];
}

function getCustomRoleSkills(role: string): string[] {
  const roleHints: Array<{ pattern: RegExp; skills: string[] }> = [
    {
      pattern: /\brust\b|\bembedded\b|\bfirmware\b/i,
      skills: ["Rust", "Embedded Systems", "Firmware", "Linux", "C/C++", "Testing"],
    },
    {
      pattern: /\bsecurity\b|\bcyber/i,
      skills: ["Network Security", "Application Security", "Linux", "Python/scripting"],
    },
    {
      pattern: /\bdata\b|\banalyst\b/i,
      skills: ["SQL", "Python", "Data Visualization", "Statistics"],
    },
    {
      pattern: /\bcloud\b|\bdevops\b|\bsre\b/i,
      skills: ["Linux", "Docker", "Kubernetes", "CI/CD", "AWS / Cloud AI"],
    },
    {
      pattern: /\bmobile\b|\bandroid\b|\bios\b/i,
      skills: ["Kotlin or Swift", "APIs", "Testing", "Git & GitHub"],
    },
    {
      pattern: /\bqa\b|\btest(?:ing|er)?\b|\bautomation\b/i,
      skills: ["Testing", "Python/scripting", "CI/CD", "APIs"],
    },
  ];
  const hintedSkills = roleHints
    .filter(({ pattern }) => pattern.test(role))
    .flatMap(({ skills }) => skills);
  const skills = Array.from(
    new Set(
      hintedSkills.length > 0
        ? hintedSkills
        : requirementsForRole(role)
            .slice(0, 5)
            .map(({ skill }) => skill),
    ),
  );
  return skills.length > 0 ? skills : ["Problem Solving", "Git & GitHub"];
}

type FallbackOpportunity = {
  experienceLevel: string;
  opportunityType: OpportunityType;
  recommendedTier: RecommendedTier;
  durationMonths?: number;
  ppoAvailable: boolean;
};

function createFallbackJob(
  role: string,
  requiredSkills: string[],
  summary: string,
  salaryRange: string,
  location: FallbackLocationTarget,
  opportunity: FallbackOpportunity,
  index: number,
): LiveJob {
  const id = `${normalizeText(role).replace(/\s+/g, "-")}-${normalizeText(location.label).replace(/\s+/g, "-")}-${opportunity.opportunityType}-${opportunity.recommendedTier}-${index}`;
  const applyUrl = new URL("https://www.linkedin.com/jobs/search/");
  const searchLevel =
    opportunity.opportunityType === "internship"
      ? "paid internship PPO"
      : opportunity.experienceLevel === "entry"
        ? "fresher junior entry level"
        : "mid senior";
  applyUrl.searchParams.set("keywords", `${role} ${searchLevel} ${location.focus}`.trim());
  applyUrl.searchParams.set("location", location.searchLocation);
  return {
    id: `${ROLE_CATALOG_SOURCE_NAME.toLowerCase().replace(/\s+/g, "-")}:${id}`,
    title: role,
    company: "Multiple employers",
    location: location.label,
    salaryRange,
    postedAt: "Catalog match",
    applyUrl: applyUrl.toString(),
    description:
      `${summary} Focus: ${location.focus}. ${opportunity.experienceLevel === "entry" ? "Target experience: 0–2 years. " : ""}` +
      `${opportunity.opportunityType === "internship" ? `Duration: ${opportunity.durationMonths} months. ` : ""}` +
      `Indicative salary band: ${salaryRange}. ` +
      `This verified role-catalog match is a portal search suggestion, not a confirmed vacancy. ` +
      `Check LinkedIn Jobs for current openings and compensation.`,
    requiredSkills,
    source: `${ROLE_CATALOG_SOURCE_NAME} · LinkedIn Jobs`,
    ...opportunity,
  };
}

export function getRoleCatalogFallbackJobs(role: string, location: string): LiveJob[] {
  const profile = findRoleCatalogProfile(role);
  let locations = getFallbackLocationTargets(location);
  if (!profile) {
    const knownCity = Boolean(getIndianCityName(location));
    if (isIndiaLocationQuery(location) && !knownCity) {
      locations = [
        ...INDIA_CITIES.slice(0, 5).map((city) => cityFallbackTarget(city.replace(/, India$/, ""))),
        ...REMOTE_FALLBACK_TARGETS.slice(0, 1),
      ];
    }
    locations = locations.slice(0, 6);
    const roleSkills = getCustomRoleSkills(role);
    const opportunities = [
      {
        title: `Junior ${role}`,
        requiredSkills: roleSkills.slice(0, 4),
        salaryRange: "₹4.0–8.5 LPA",
        metadata: {
          experienceLevel: "entry",
          opportunityType: "full_time",
          recommendedTier: "job_ready",
          ppoAvailable: false,
        } satisfies FallbackOpportunity,
      },
      {
        title: `Associate ${role} Trainee`,
        requiredSkills: roleSkills.slice(0, 4),
        salaryRange: "₹25,000 – ₹45,000 / month",
        metadata: {
          experienceLevel: "entry",
          opportunityType: "internship",
          recommendedTier: "job_ready",
          durationMonths: 6,
          ppoAvailable: true,
        } satisfies FallbackOpportunity,
      },
      {
        title: `${role} Intern`,
        requiredSkills: roleSkills.slice(0, 2),
        salaryRange: "₹10,000 – ₹25,000 / month",
        metadata: {
          experienceLevel: "entry",
          opportunityType: "internship",
          recommendedTier: "foundation",
          durationMonths: 3,
          ppoAvailable: true,
        } satisfies FallbackOpportunity,
      },
    ] as const;
    return Array.from({ length: 6 }, (_, index) => {
      const opportunity = opportunities[index % opportunities.length];
      const target = locations[index % locations.length];
      if (!target || !opportunity) {
        throw new Error("No role-matched fallback opportunity is available.");
      }
      return createFallbackJob(
        opportunity.title,
        opportunity.requiredSkills,
        `Role-specific internship or junior search suggestion for ${role}, with focused requirements for ${opportunity.requiredSkills.join(", ")}.`,
        opportunity.salaryRange,
        target,
        opportunity.metadata,
        index,
      );
    });
  }

  return locations.flatMap((target, targetIndex) => {
    const fresherOpportunities = profile.fresherTitles.map((title, titleIndex) => {
      const opportunity: FallbackOpportunity =
        titleIndex === 0
          ? {
              experienceLevel: "entry",
              opportunityType: "full_time",
              recommendedTier: "job_ready",
              ppoAvailable: false,
            }
          : titleIndex === 1
            ? {
                experienceLevel: "entry",
                opportunityType: "internship",
                recommendedTier: "job_ready",
                durationMonths: 6,
                ppoAvailable: true,
              }
            : {
                experienceLevel: "entry",
                opportunityType: "internship",
                recommendedTier: "foundation",
                durationMonths: 3,
                ppoAvailable: true,
              };
      const requiredSkills =
        opportunity.recommendedTier === "foundation"
          ? profile.requiredSkills.slice(0, 2)
          : profile.requiredSkills.slice(0, 4);
      const salaryRange =
        opportunity.opportunityType === "full_time"
          ? "₹4.0–8.5 LPA"
          : opportunity.recommendedTier === "foundation"
            ? "₹10,000 – ₹25,000 / month"
            : "₹25,000 – ₹45,000 / month";
      return createFallbackJob(
        title,
        requiredSkills,
        profile.summary,
        salaryRange,
        target,
        opportunity,
        targetIndex * (profile.fresherTitles.length + 1) + titleIndex,
      );
    });
    const seniorOpportunity: FallbackOpportunity = {
      experienceLevel: "Mid / Senior",
      opportunityType: "full_time",
      recommendedTier: "job_ready",
      ppoAvailable: false,
    };
    const seniorJob = createFallbackJob(
      profile.title,
      profile.requiredSkills,
      profile.summary,
      profile.seniorSalaryRange,
      target,
      seniorOpportunity,
      targetIndex * (profile.fresherTitles.length + 1) + profile.fresherTitles.length,
    );
    return [...fresherOpportunities, seniorJob];
  });
}

export async function fetchLocationJobsFromSources(data: {
  location: string;
  role: string;
}): Promise<FetchLocationJobsResult> {
  const role = data.role.trim();
  const location = data.location.trim();
  const museRequest = (where: string, category?: string) => fetchJson(museUrl(where, category));
  const sourceRequests = [
    fetchMultipleSources(
      "The Muse",
      museSearches(location).map(
        ({ location: where, category }) =>
          () =>
            museRequest(where, category),
      ),
      normalizeMuse,
    ),
    fetchSource(
      "Arbeitnow",
      () => fetchJson("https://www.arbeitnow.com/api/job-board-api"),
      normalizeArbeitnow,
    ),
    fetchMultipleSources(
      "Remotive",
      ["data", "software-dev"].map(
        (category) => () =>
          fetchJson(
            `https://remotive.com/api/remote-jobs?category=${encodeURIComponent(category)}`,
          ),
      ),
      normalizeRemotive,
    ),
    fetchSource("Jobicy", () => fetchJobicyPayload(role, location), normalizeJobicy),
  ];

  const indiaSearch = isIndiaLocationQuery(location);
  if (indiaSearch) {
    sourceRequests.push(fetchIndiaCompanyBoards());
  }

  const jsearchKey = process.env["JSEARCH_API_KEY"];
  if (jsearchKey) {
    const queryRole = getRoleSearchQueryTerms(role).join(" OR ");
    const query = encodeURIComponent(`${queryRole} jobs in ${location}`);
    sourceRequests.push(
      fetchSource(
        "JSearch",
        () =>
          fetchJson(`https://jsearch.p.rapidapi.com/search?query=${query}&page=1&num_pages=1`, {
            "X-RapidAPI-Key": jsearchKey,
            "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
          }),
        normalizeJSearch,
      ),
    );
  }

  const adzunaAppId = process.env["ADZUNA_APP_ID"];
  const adzunaAppKey = process.env["ADZUNA_APP_KEY"];
  if (indiaSearch && adzunaAppId && adzunaAppKey) {
    const url = new URL("https://api.adzuna.com/v1/api/jobs/in/search/1");
    url.searchParams.set("app_id", adzunaAppId);
    url.searchParams.set("app_key", adzunaAppKey);
    url.searchParams.set("results_per_page", "50");
    url.searchParams.set("what", getRoleSearchQueryTerms(role).join(" OR "));
    url.searchParams.set("where", location);
    sourceRequests.push(
      fetchSource("Adzuna India", () => fetchJson(url.toString()), normalizeAdzuna),
    );
  }

  const sources = await Promise.all(sourceRequests);
  const sourceStatuses = sources.map(({ status }) => status);
  let candidates = uniqueJobs(
    sources.flatMap(({ jobs }) => jobs).filter((job) => jobMatchesRole(job, role)),
  );
  let locationResults = filterJobsByLocation(candidates, location);

  if (locationResults.jobs.length === 0) {
    const region = broaderLocation(location);
    if (region) {
      const regionalMuse = await fetchSource("The Muse", () => museRequest(region), normalizeMuse);
      const museStatus = sourceStatuses.find((status) => status.name === "The Muse");
      if (museStatus) museStatus.available = museStatus.available || regionalMuse.status.available;
      candidates = uniqueJobs(
        candidates.concat(regionalMuse.jobs).filter((job) => jobMatchesRole(job, role)),
      );
      locationResults = filterJobsByLocation(candidates, location);
    }
  }

  const hasFewerThanThreeCityMatches = getIndianCityName(location)
    ? locationResults.jobs.filter((job) => locationMatchRank(job, location) === 0).length < 3
    : locationResults.jobs.length < 3;
  if (hasFewerThanThreeCityMatches) {
    const catalogJobs = getRoleCatalogFallbackJobs(role, location);
    if (catalogJobs.length > 0) {
      locationResults = filterJobsByLocation(
        uniqueJobs(locationResults.jobs.concat(catalogJobs)),
        location,
      );
      sourceStatuses.push({ name: ROLE_CATALOG_SOURCE_NAME, available: true });
    }
  }

  const jobs = labelWorldwideRemoteJobs(locationResults.jobs, location)
    .sort((first, second) => {
      const locationPriority =
        locationMatchRank(first, location) - locationMatchRank(second, location);
      if (locationPriority !== 0) return locationPriority;
      const rolePriority = roleMatchRank(first, role) - roleMatchRank(second, role);
      if (rolePriority !== 0) return rolePriority;
      const catalogPriority =
        Number(first.source.startsWith(ROLE_CATALOG_SOURCE_NAME)) -
        Number(second.source.startsWith(ROLE_CATALOG_SOURCE_NAME));
      if (catalogPriority !== 0) return catalogPriority;
      const firstDate = Date.parse(first.postedAt);
      const secondDate = Date.parse(second.postedAt);
      return (
        (Number.isNaN(secondDate) ? 0 : secondDate) - (Number.isNaN(firstDate) ? 0 : firstDate)
      );
    })
    .slice(0, 50);

  return {
    jobs,
    requestedLocation: location,
    matchedLocation: locationResults.matchedLocation,
    broadened: locationResults.broadened,
    sources: sourceStatuses,
  };
}
