import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Skill, VerificationRecord } from "@/lib/skillbridge-store";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({
      handler: (handler: unknown) => handler,
    }),
  }),
}));

import {
  detectBrowserLocation,
  extractRequiredSkills,
  filterJobsByLocation,
  getStudentSkillReadiness,
  getRoleSearchAliases,
  getRoleCatalogFallbackJobs,
  generateEvidenceBackedApplicationDraft,
  get2026MarketSignals,
  jobMatchesRole,
  locationMatchRank,
  matchesExperienceFilter,
  matchesWorkModeFilter,
  recommendNextSkillToVerify,
  rankJobsForStudent,
  roleMatchRank,
  scoreJobFit,
  stripHtmlToText,
  type FetchLocationJobsResult,
  type LiveJob,
} from "@/lib/jobs.functions";
import { fetchLocationJobs } from "@/lib/jobs.server.functions";
import { requirementsForRole } from "@/lib/skillbridge-roles";

const runFetch = fetchLocationJobs as unknown as (input: {
  data: { location: string; role: string };
}) => Promise<FetchLocationJobsResult>;

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

function museJob(location: string) {
  return {
    id: 4851,
    name: "Machine Learning Engineer",
    company: { name: "Actual Robotics Ltd" },
    locations: [{ name: location }],
    publication_date: "2026-12-01T10:00:00Z",
    refs: { landing_page: "https://jobs.example.com/roles/ml-engineer" },
    contents: "<p>Build with Python, SQL, and PyTorch.</p>",
  };
}

function museRoleJob(id: number, title: string, location: string) {
  return {
    ...museJob(location),
    id,
    name: title,
    refs: { landing_page: `https://jobs.example.com/roles/${id}` },
  };
}

function verificationRecord(
  skillName: string,
  outcome: VerificationRecord["outcome"],
  method: VerificationRecord["method"],
  evidenceUrl?: string,
): VerificationRecord {
  return {
    id: `record-${skillName}`,
    token: `token-${skillName}`,
    skillId: `student:${skillName}`,
    skillName,
    evidenceUrl,
    studentName: "Alex Student",
    method,
    evidenceSummary: `${skillName} evidence`,
    outcome,
    signals: [],
    timestamp: "2026-12-01T10:00:00Z",
    reason: `${skillName} was assessed`,
  };
}

function multiLayerVerificationRecord(skillName: string): VerificationRecord {
  return {
    ...verificationRecord(skillName, "verified", "github-repo"),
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
  };
}

describe("fetchLocationJobs", () => {
  beforeEach(() => {
    vi.stubEnv("JSEARCH_API_KEY", "");
    vi.stubEnv("ADZUNA_APP_ID", "");
    vi.stubEnv("ADZUNA_APP_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("normalizes live listings and filters out roles that do not match the target role", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.hostname === "www.themuse.com") {
        return jsonResponse({ results: [museJob("India")] });
      }
      if (url.hostname === "www.arbeitnow.com") {
        return jsonResponse({
          data: [
            {
              slug: "designer-role",
              title: "Product Designer",
              company_name: "Another Real Company",
              location: "India",
              remote: false,
              created_at: "2026-12-01T10:00:00Z",
              url: "https://arbeitnow.example.com/designer",
              description: "Design product screens.",
            },
          ],
        });
      }
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    expect(result.jobs.length).toBeGreaterThanOrEqual(3);
    const liveJob = result.jobs.find((job) => job.company === "Actual Robotics Ltd");
    expect(liveJob).toMatchObject({
      title: "Machine Learning Engineer",
      company: "Actual Robotics Ltd",
      location: "India",
      applyUrl: "https://jobs.example.com/roles/ml-engineer",
      source: "The Muse",
    });
    expect(liveJob?.description).toBe("Build with Python, SQL, and PyTorch.");
    expect(liveJob?.requiredSkills).toEqual(expect.arrayContaining(["Python", "SQL"]));
    expect(liveJob?.company).not.toMatch(/Papertrail|Northwind Labs|Foxglove|Orbital/i);
    expect(liveJob?.id).not.toMatch(/^j[1-5]$/);
  });

  it("strips HTML and decodes single- and double-encoded entities from descriptions", async () => {
    expect(
      stripHtmlToText(
        '<div class="content-intro"><p data-pm-slice="1 1 []">Zscaler is hiring.</p></div>',
      ),
    ).toBe("Zscaler is hiring.");
    expect(
      stripHtmlToText(
        "&amp;lt;p&amp;gt;Build Python &amp;amp; PyTorch&#8217;s next-generation models.&amp;lt;/p&amp;gt;",
      ),
    ).toBe("Build Python & PyTorch’s next-generation models.");

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.hostname === "remotive.com") {
        return jsonResponse({
          jobs: [
            {
              id: 501,
              title: "AI Engineer",
              company_name: "Zscaler",
              candidate_required_location: "India",
              publication_date: "2026-12-01",
              url: "https://jobs.example.com/zscaler-ai-engineer",
              description:
                '<div class="content-intro"><p data-pm-slice="1 1 []">Zscaler is hiring. ' +
                "&amp;lt;p&amp;gt;Build Python &amp;amp; PyTorch models.&amp;lt;/p&amp;gt;</p></div>",
            },
          ],
        });
      }
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    const zscalerJob = result.jobs.find((job) => job.company === "Zscaler");
    expect(zscalerJob?.description).toBe("Zscaler is hiring. Build Python & PyTorch models.");
    expect(zscalerJob?.description).not.toMatch(/<[^>]*>/);
    expect(zscalerJob?.requiredSkills).toEqual(expect.arrayContaining(["Python", "PyTorch"]));
  });

  it("finds India-based and worldwide remote ML-related jobs from broad feeds", async () => {
    const requestUrls: URL[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestUrls.push(url);
      if (url.hostname === "www.themuse.com") {
        const location = url.searchParams.get("location");
        const category = url.searchParams.get("category");
        const results =
          location === "India"
            ? [museRoleJob(10, "Machine Learning Engineer", "India")]
            : location === "Chennai, India" && category === "Data and Analytics"
              ? [
                  {
                    ...museRoleJob(13, "Data Associate", "Chennai, India"),
                    levels: [{ name: "Entry Level" }],
                  },
                ]
              : location === "Bengaluru, India"
                ? [museRoleJob(11, "AI Engineer", "Bengaluru, India")]
                : location === "Hyderabad, India"
                  ? [museRoleJob(12, "Data Scientist", "Hyderabad, India")]
                  : [];
        return jsonResponse({ results });
      }
      if (url.hostname === "www.arbeitnow.com") {
        return jsonResponse({
          data: [
            {
              slug: "deep-learning-apac",
              title: "Deep Learning Engineer",
              company_name: "Pacific AI",
              location: "APAC",
              remote: true,
              created_at: "2026-12-01T10:00:00Z",
              url: "https://arbeitnow.example.com/deep-learning",
              description: "Build deep learning systems.",
            },
          ],
        });
      }
      if (url.hostname === "remotive.com") {
        const category = url.searchParams.get("category");
        return jsonResponse({
          jobs:
            category === "data"
              ? [
                  {
                    id: 21,
                    title: "NLP Engineer",
                    company_name: "Worldwide Language Labs",
                    candidate_required_location: "Anywhere",
                    publication_date: "2026-12-02T10:00:00Z",
                    url: "https://remotive.example.com/nlp",
                    description: "Develop natural language processing models.",
                    tags: ["AI"],
                  },
                  {
                    id: 22,
                    title: "Python Engineer",
                    company_name: "US Restricted Co",
                    candidate_required_location: "Remote · United States",
                    publication_date: "2026-12-02T10:00:00Z",
                    url: "https://remotive.example.com/us-only",
                    description: "Use Python in production.",
                    tags: [],
                  },
                ]
              : [],
        });
      }
      if (url.hostname === "jobicy.com") {
        return jsonResponse({
          jobs: [
            {
              id: 31,
              jobTitle: "Computer Vision Engineer",
              companyName: "Vision Systems",
              jobGeo: "India",
              pubDate: "2026-12-01T10:00:00Z",
              url: "https://jobicy.example.com/computer-vision",
              jobDescription: "Build computer vision applications with Python.",
              jobIndustry: ["Artificial Intelligence"],
            },
          ],
        });
      }
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    const titles = result.jobs.map((job) => job.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Machine Learning Engineer",
        "AI Engineer",
        "Data Scientist",
        "Deep Learning Engineer",
        "NLP Engineer",
        "Computer Vision Engineer",
        "Data Associate",
      ]),
    );
    expect(result.jobs.find((job) => job.title === "Data Associate")?.experienceLevel).toBe(
      "Entry Level",
    );
    expect(titles).not.toContain("Python Engineer");
    expect(result.jobs.find((job) => job.title === "NLP Engineer")?.location).toBe(
      "Remote · Worldwide (India-eligible)",
    );
    expect(result.jobs[0]?.title).toBe("Machine Learning Engineer");
    expect(
      requestUrls.some(
        (url) =>
          url.hostname === "remotive.com" &&
          url.pathname === "/api/remote-jobs" &&
          url.searchParams.get("category") === "data",
      ),
    ).toBe(true);
    expect(
      requestUrls.some(
        (url) =>
          url.hostname === "remotive.com" && url.searchParams.get("category") === "software-dev",
      ),
    ).toBe(true);
    expect(
      requestUrls.some(
        (url) =>
          url.hostname === "jobicy.com" &&
          url.searchParams.get("tag") === "machine-learning" &&
          url.searchParams.get("count") === "50",
      ),
    ).toBe(true);
    expect(
      requestUrls
        .filter((url) => url.hostname === "www.themuse.com")
        .every((url) => {
          return url.searchParams.get("page") === "1";
        }),
    ).toBe(true);
    for (const category of ["Data and Analytics", "Software Engineering"]) {
      expect(
        requestUrls.some(
          (url) =>
            url.hostname === "www.themuse.com" &&
            url.searchParams.get("category") === category &&
            url.searchParams.get("location") === "Chennai, India",
        ),
      ).toBe(true);
    }
  });

  it("adds India-only Greenhouse and Lever postings ahead of generic worldwide remote jobs", async () => {
    const requestUrls: URL[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestUrls.push(url);
      if (url.hostname === "boards-api.greenhouse.io") {
        const slug = url.pathname.split("/")[3];
        return jsonResponse({
          jobs:
            slug === "razorpay"
              ? [
                  {
                    id: 501,
                    title: "Machine Learning Engineer",
                    location: { name: "Bengaluru, India" },
                    updated_at: "2026-12-03T08:00:00Z",
                    absolute_url: "https://boards.greenhouse.io/razorpay/jobs/501",
                    content: "<p>Build RAG systems with Python, PyTorch, FastAPI, and MLOps.</p>",
                  },
                  {
                    id: 502,
                    title: "AI Engineer",
                    location: { name: "Remote - United States" },
                    updated_at: "2026-12-03T08:00:00Z",
                    absolute_url: "https://boards.greenhouse.io/razorpay/jobs/502",
                    content: "Build AI systems.",
                  },
                ]
              : slug === "phonepe"
                ? [
                    {
                      id: 503,
                      title: "AI Engineer",
                      location: { name: "Remote - India" },
                      updated_at: "2026-12-02T08:00:00Z",
                      absolute_url: "https://boards.greenhouse.io/phonepe/jobs/503",
                      content: "Develop production AI services.",
                    },
                  ]
                : slug === "postman"
                  ? [
                      {
                        id: 504,
                        title: "ML Platform Engineer",
                        location: { name: "APAC" },
                        updated_at: "2026-12-02T08:00:00Z",
                        absolute_url: "https://boards.greenhouse.io/postman/jobs/504",
                        content: "Build machine learning platform services.",
                      },
                    ]
                  : [],
        });
      }
      if (url.hostname === "api.lever.co") {
        const slug = url.pathname.split("/").pop();
        return jsonResponse(
          slug === "swiggy"
            ? [
                {
                  id: "swiggy-role-1",
                  text: "Data Scientist",
                  categories: { location: "Chennai, India", team: "Data" },
                  createdAt: Date.UTC(2026, 11, 1),
                  hostedUrl: "https://jobs.lever.co/swiggy/swiggy-role-1",
                  descriptionPlain: "Evaluate machine learning models with Python and SQL.",
                },
              ]
            : [],
        );
      }
      if (url.hostname === "remotive.com") {
        return jsonResponse({
          jobs:
            url.searchParams.get("category") === "data"
              ? [
                  {
                    id: 900,
                    title: "AI Engineer",
                    company_name: "Worldwide AI Company",
                    candidate_required_location: "Worldwide",
                    publication_date: "2026-12-04T08:00:00Z",
                    url: "https://remotive.example.com/worldwide-ai",
                    description: "Build AI products with Python.",
                    tags: [],
                  },
                ]
              : [],
        });
      }
      if (url.hostname === "www.themuse.com") return jsonResponse({ results: [] });
      if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });
    const localJobs = result.jobs.filter(
      (job) => job.source === "Greenhouse" || job.source === "Lever",
    );
    const worldwideIndex = result.jobs.findIndex((job) => job.company === "Worldwide AI Company");

    expect(localJobs).toHaveLength(4);
    expect(localJobs.map(({ company }) => company)).toEqual(
      expect.arrayContaining(["Razorpay", "PhonePe", "Postman", "Swiggy"]),
    );
    expect(localJobs.map(({ location }) => location)).toEqual(
      expect.arrayContaining(["Bengaluru, India", "Remote - India", "APAC", "Chennai, India"]),
    );
    expect(localJobs.find((job) => job.company === "Razorpay")?.requiredSkills).toEqual(
      expect.arrayContaining(["RAG", "Python", "FastAPI", "MLOps"]),
    );
    expect(localJobs.find((job) => job.company === "Swiggy")?.postedAt).toBe(
      new Date(Date.UTC(2026, 11, 1)).toISOString(),
    );
    expect(result.jobs.some((job) => job.applyUrl.endsWith("/502"))).toBe(false);
    expect(worldwideIndex).toBeGreaterThanOrEqual(localJobs.length);
    expect(locationMatchRank(localJobs[0]!, "India")).toBeLessThan(
      locationMatchRank(result.jobs[worldwideIndex]!, "India"),
    );
    expect(requestUrls.filter((url) => url.hostname === "boards-api.greenhouse.io")).toHaveLength(
      11,
    );
    expect(requestUrls.filter((url) => url.hostname === "api.lever.co")).toHaveLength(4);
  });

  it("falls back to Jobicy's general feed when tagged results do not fit the role and location", async () => {
    const requestedUrls: URL[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      if (url.hostname === "jobicy.com") {
        return jsonResponse(
          url.searchParams.has("tag")
            ? {
                jobs: [
                  {
                    id: 1,
                    jobTitle: "Marketing Manager",
                    companyName: "Other Company",
                    jobGeo: "United States",
                    url: "https://jobicy.example.com/marketing",
                  },
                ],
              }
            : {
                jobs: [
                  {
                    id: 2,
                    jobTitle: "AI Engineer",
                    companyName: "AI Company",
                    jobGeo: "Worldwide",
                    url: "https://jobicy.example.com/ai-engineer",
                    jobDescription: "Artificial intelligence and Python.",
                  },
                ],
              },
        );
      }
      if (url.hostname === "www.themuse.com") return jsonResponse({ results: [] });
      if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    expect(result.jobs.map((job) => job.title)).toContain("AI Engineer");
    expect(
      requestedUrls.some(
        (url) =>
          url.hostname === "jobicy.com" &&
          url.searchParams.get("count") === "50" &&
          !url.searchParams.has("tag"),
      ),
    ).toBe(true);
  });

  it("broadens a narrow city search to its country and returns matching regional listings", async () => {
    const requestedLocations: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.hostname === "www.themuse.com") {
        const requestedLocation = url.searchParams.get("location") ?? "";
        requestedLocations.push(requestedLocation);
        return jsonResponse({
          results: requestedLocation === "India" ? [museJob("Hyderabad, India")] : [],
        });
      }
      if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "Bengaluru", role: "Machine Learning Engineer" },
    });

    expect(requestedLocations).toContain("Bengaluru");
    expect(requestedLocations).toContain("India");
    expect(requestedLocations).toContain("Bengaluru, India");
    expect(requestedLocations).toContain("Flexible / Remote");
    expect(result).toMatchObject({
      requestedLocation: "Bengaluru",
      matchedLocation: "Bengaluru",
      broadened: false,
    });
    expect(result.jobs.some((job) => job.company === "Actual Robotics Ltd")).toBe(true);
  });

  it("uses the role catalog with source status when live APIs are unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    expect(result.jobs.length).toBeGreaterThan(0);
    expect(result.jobs.every((job) => jobMatchesRole(job, "Machine Learning Engineer"))).toBe(true);
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.sources.some((source) => !source.available)).toBe(true);
    expect(
      result.sources.some((source) => source.name === "Verified role catalog" && source.available),
    ).toBe(true);
  });

  it("localizes role-matched catalog listings to Chennai when India-wide jobs lack exact city matches", async () => {
    const roleListings = [
      ["DevOps Engineer", 41],
      ["Site Reliability Engineer", 42],
      ["Platform Engineer", 43],
      ["Machine Learning Engineer", 44],
      ["AI / ML Engineer", 45],
      ["Applied AI Engineer", 46],
      ["Full-Stack Developer", 47],
      ["Full Stack Engineer", 48],
      ["Associate Full-Stack Developer", 49],
    ] as const;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.hostname === "www.themuse.com") {
          return jsonResponse({
            results: roleListings.map(([title, id]) => museRoleJob(id, title, "India")),
          });
        }
        if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
        return jsonResponse({ jobs: [] });
      }),
    );

    for (const role of ["DevOps / SRE", "ML Engineer", "Full-Stack Developer"]) {
      const result = await runFetch({ data: { location: "cHeNnAi", role } });
      const directCatalogJobs = result.jobs.filter(
        (job) =>
          job.source.startsWith("Verified role catalog") && locationMatchRank(job, "cHeNnAi") === 0,
      );

      expect(result).toMatchObject({
        requestedLocation: "cHeNnAi",
        matchedLocation: "cHeNnAi",
        broadened: false,
      });
      expect(directCatalogJobs.some((job) => job.opportunityType === "internship")).toBe(true);
      expect(
        directCatalogJobs.some(
          (job) => job.opportunityType === "full_time" && job.experienceLevel === "entry",
        ),
      ).toBe(true);
      expect(
        directCatalogJobs.some((job) => job.location === "OMR / Sholinganallur, Chennai"),
      ).toBe(true);
      expect(directCatalogJobs.some((job) => job.location === "Guindy, Chennai")).toBe(true);
      expect(directCatalogJobs.some((job) => job.location === "DLF IT Park, Chennai")).toBe(true);
      expect(directCatalogJobs.some((job) => job.location === "Hybrid • Chennai, Tamil Nadu")).toBe(
        true,
      );
    }
  });

  it("localizes sparse Indian city searches without broadening them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.hostname === "www.themuse.com") {
          return jsonResponse({
            results: [
              museRoleJob(51, "Machine Learning Engineer", "India"),
              museRoleJob(52, "AI / ML Engineer", "India"),
              museRoleJob(53, "Applied AI Engineer", "India"),
            ],
          });
        }
        if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
        return jsonResponse({ jobs: [] });
      }),
    );

    for (const location of ["Madurai", "Trichy", "Kochi", "Kolkata", "Ahmedabad", "Jaipur"]) {
      const result = await runFetch({ data: { location, role: "ML Engineer" } });
      const directCatalogJobs = result.jobs.filter(
        (job) =>
          job.source.startsWith("Verified role catalog") && locationMatchRank(job, location) === 0,
      );

      expect(result.broadened).toBe(false);
      expect(result.matchedLocation).toBe(location);
      expect(directCatalogJobs.some((job) => job.opportunityType === "internship")).toBe(true);
      expect(
        directCatalogJobs.some(
          (job) => job.opportunityType === "full_time" && job.experienceLevel === "entry",
        ),
      ).toBe(true);
    }
  });

  it("returns scored, location- and experience-filterable fallback listings for curated and custom roles", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ jobs: [] })),
    );
    const roles = [
      "DevOps / SRE",
      "ML Engineer",
      "Full-Stack Developer",
      "Data Analyst",
      "Backend Engineer",
      "Frontend Developer",
      "Cybersecurity",
      "Embedded Rust Engineer",
    ];
    const fresherTitlesByRole: Record<string, string[]> = {
      "DevOps / SRE": [
        "Junior DevOps Engineer",
        "Associate Cloud & SRE Trainee",
        "Platform Engineering Intern (CI/CD & Docker)",
      ],
      "ML Engineer": [
        "Jr. AI / ML Engineer",
        "AI Automation Engineer (Entry-Level)",
        "Data Science & ML Trainee",
      ],
      "Full-Stack Developer": [
        "Associate Full-Stack Developer",
        "Graduate Engineer Trainee (React & Node.js)",
        "Junior Web Engineer (Fresher)",
      ],
      "Data Analyst": [
        "Junior Data Analyst",
        "Junior SQL & BI Developer",
        "Associate Data Engineering Trainee",
      ],
      "Backend Engineer": [
        "Junior Python Backend Developer",
        "Associate Software Engineer (APIs & SQL)",
        "Software Development Apprentice (2026 Freshers)",
      ],
      "Frontend Developer": [
        "Junior Frontend Engineer",
        "Associate Frontend Developer Trainee",
        "Frontend Engineer Intern",
      ],
      Cybersecurity: [
        "Junior Cybersecurity Engineer",
        "Associate Security Analyst Trainee",
        "Cybersecurity Intern",
      ],
      "Embedded Rust Engineer": [
        "Junior Embedded Rust Engineer",
        "Associate Embedded Rust Engineer Trainee",
        "Embedded Rust Engineer Intern",
      ],
    };
    const verifiedSkills: Skill[] = [
      { id: "python", name: "Python", status: "verified", source: "project" },
    ];

    expect(getRoleSearchAliases("DevOps / SRE")).toEqual(
      expect.arrayContaining(["DevOps Engineer", "Site Reliability Engineer"]),
    );
    expect(
      jobMatchesRole({ title: "Site Reliability Engineer", description: "" }, "DevOps / SRE"),
    ).toBe(true);

    for (const role of roles) {
      const result = await runFetch({ data: { location: "India", role } });
      expect(result.jobs.length).toBeGreaterThan(0);
      expect(result.jobs.every((job) => jobMatchesRole(job, role))).toBe(true);
      expect(
        result.jobs.every(
          (job) =>
            job.requiredSkills.length > 0 &&
            job.salaryRange &&
            new URL(job.applyUrl).protocol.startsWith("http"),
        ),
      ).toBe(true);
      expect(
        result.jobs.every((job) => {
          const fit = scoreJobFit(job, verifiedSkills);
          return fit.pct >= 0 && fit.pct <= 100;
        }),
      ).toBe(true);
      const catalogJobs = result.jobs.filter((job) =>
        job.source.startsWith("Verified role catalog"),
      );
      expect(catalogJobs.some((job) => job.opportunityType === "internship")).toBe(true);
      expect(catalogJobs.some((job) => job.opportunityType === "full_time")).toBe(true);
      expect(
        catalogJobs.some(
          (job) =>
            job.opportunityType === "internship" &&
            job.recommendedTier === "foundation" &&
            job.requiredSkills.length >= 1 &&
            job.requiredSkills.length <= 2 &&
            job.salaryRange === "₹10,000 – ₹25,000 / month" &&
            typeof job.durationMonths === "number" &&
            job.durationMonths >= 3 &&
            job.durationMonths <= 6 &&
            job.ppoAvailable,
        ),
      ).toBe(true);
      expect(
        catalogJobs.some(
          (job) =>
            job.opportunityType === "internship" &&
            job.recommendedTier === "job_ready" &&
            job.requiredSkills.length >= 2 &&
            job.requiredSkills.length <= 4 &&
            job.salaryRange === "₹25,000 – ₹45,000 / month" &&
            typeof job.durationMonths === "number" &&
            job.durationMonths >= 3 &&
            job.durationMonths <= 6 &&
            job.ppoAvailable,
        ),
      ).toBe(true);
      expect(
        catalogJobs.some(
          (job) =>
            job.opportunityType === "full_time" &&
            job.recommendedTier === "job_ready" &&
            job.experienceLevel === "entry" &&
            job.requiredSkills.length >= 2 &&
            job.requiredSkills.length <= 4 &&
            job.salaryRange === "₹4.0–8.5 LPA",
        ),
      ).toBe(true);
      expect(result.jobs.some((job) => matchesWorkModeFilter(job, "remote-india"))).toBe(true);
      expect(result.jobs.some((job) => matchesWorkModeFilter(job, "hybrid-onsite"))).toBe(true);
      expect(result.jobs.some((job) => matchesExperienceFilter(job, "internship-entry"))).toBe(
        true,
      );
      const entryJobs = result.jobs.filter((job) =>
        matchesExperienceFilter(job, "internship-entry"),
      );
      expect(entryJobs.map((job) => job.title)).toEqual(
        expect.arrayContaining(fresherTitlesByRole[role] ?? []),
      );
      expect(entryJobs.every((job) => job.experienceLevel === "entry")).toBe(true);
      for (const job of entryJobs) {
        expect(job.opportunityType).toBeDefined();
        expect(job.salaryRange).toBeDefined();
      }
      if (role !== "Embedded Rust Engineer") {
        expect(result.jobs.some((job) => matchesExperienceFilter(job, "mid-senior"))).toBe(true);
      }
    }

    const customJobs = getRoleCatalogFallbackJobs("Embedded Rust Engineer", "India");
    expect(customJobs).toHaveLength(6);
    expect(customJobs.every((job) => matchesExperienceFilter(job, "internship-entry"))).toBe(true);
    expect(new Set(customJobs.map((job) => job.opportunityType))).toEqual(
      new Set(["internship", "full_time"]),
    );
    expect(customJobs.map((job) => job.title)).toEqual(
      expect.arrayContaining(fresherTitlesByRole["Embedded Rust Engineer"] ?? []),
    );
    expect(customJobs[0]?.requiredSkills).toEqual(expect.arrayContaining(["Rust"]));
  });

  it("ranks foundation internships first for early proof and PPO/junior roles first for multi-layer readiness", () => {
    const jobs = getRoleCatalogFallbackJobs("ML Engineer", "Remote");
    const earlyRanked = rankJobsForStudent(jobs, [], [], "ML Engineer", "Remote");
    expect(earlyRanked[0]).toMatchObject({
      job: { opportunityType: "internship", recommendedTier: "foundation" },
      skillLevelAlignment: "Best for your current skill level",
    });

    const developingSkills: Skill[] = [
      { id: "python", name: "Python", status: "verified", source: "project" },
    ];
    const developingRanked = rankJobsForStudent(
      jobs,
      developingSkills,
      [multiLayerVerificationRecord("Python")],
      "ML Engineer",
      "Remote",
    );
    expect(
      developingRanked.find(({ job }) => job.recommendedTier === "job_ready")?.skillLevelAlignment,
    ).toBe("Verify 1 more skill to unlock");

    const verifiedSkills: Skill[] = [
      { id: "python", name: "Python", status: "verified", source: "project" },
      { id: "sql", name: "SQL", status: "verified", source: "project" },
    ];
    const records = ["Python", "SQL"].map(multiLayerVerificationRecord);
    expect(getStudentSkillReadiness(verifiedSkills, records)).toMatchObject({
      verifiedSkillCount: 2,
      multiLayerVerifiedSkillCount: 2,
      tier: "job_ready",
    });
    const readyRanked = rankJobsForStudent(jobs, verifiedSkills, records, "ML Engineer", "Remote");
    expect(readyRanked.slice(0, 6).every(({ job }) => job.recommendedTier === "job_ready")).toBe(
      true,
    );
    expect(readyRanked.slice(0, 6).map(({ job }) => job.opportunityType)).toEqual(
      expect.arrayContaining(["internship", "full_time"]),
    );
    expect(
      readyRanked.findIndex(({ job }) => job.recommendedTier === "foundation"),
    ).toBeGreaterThan(
      readyRanked.findIndex(
        ({ job }) => job.opportunityType === "full_time" && job.experienceLevel === "entry",
      ),
    );
    expect(readyRanked[0]?.job.ppoAvailable).toBe(true);
    expect(readyRanked[0]?.skillLevelAlignment).toBe("Best for your current skill level");
  });

  it("uses JSearch when a server-side API key is configured", async () => {
    vi.stubEnv("JSEARCH_API_KEY", "server-test-key");
    const requestUrls: URL[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestUrls.push(url);
      if (url.hostname === "jsearch.p.rapidapi.com") {
        return jsonResponse({
          data: [
            {
              job_id: "real-jsearch-id",
              job_title: "Machine Learning Engineer",
              employer_name: "JSearch Company",
              job_city: "Pune",
              job_country: "India",
              job_is_remote: false,
              job_posted_at_datetime_utc: "2026-12-02T10:00:00Z",
              job_apply_link: "https://apply.example.com/jsearch",
              job_description: "Work with Python and cloud systems.",
              job_required_skills: ["Python", "Cloud"],
            },
          ],
        });
      }
      if (url.hostname === "www.themuse.com") return jsonResponse({ results: [] });
      if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "India", role: "Machine Learning Engineer" },
    });

    expect(result.jobs[0]).toMatchObject({
      id: "jsearch:real-jsearch-id",
      company: "JSearch Company",
      applyUrl: "https://apply.example.com/jsearch",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("jsearch.p.rapidapi.com"),
      expect.objectContaining({
        headers: expect.objectContaining({ "X-RapidAPI-Key": "server-test-key" }),
      }),
    );
    const jsearchQuery = requestUrls
      .find((url) => url.hostname === "jsearch.p.rapidapi.com")
      ?.searchParams.get("query");
    expect(jsearchQuery).toContain("Junior");
    expect(jsearchQuery).toContain("Associate");
    expect(jsearchQuery).toContain("Graduate Engineer Trainee");
    expect(jsearchQuery).toContain("Fresher");
    expect(jsearchQuery).toContain("Entry Level");
  });

  it("uses Adzuna India only when both server credentials are configured", async () => {
    vi.stubEnv("ADZUNA_APP_ID", "adzuna-test-id");
    vi.stubEnv("ADZUNA_APP_KEY", "adzuna-test-key");
    const requestUrls: URL[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requestUrls.push(url);
      if (url.hostname === "api.adzuna.com") {
        return jsonResponse({
          results: [
            {
              id: "adzuna-1",
              title: "Machine Learning Engineer",
              company: { display_name: "India AI Systems" },
              location: { display_name: "Bengaluru" },
              created: "2026-12-03T08:00:00Z",
              redirect_url: "https://adzuna.example.com/apply/1",
              description: "Build and evaluate PyTorch models with RAG.",
              category: { label: "IT Jobs" },
            },
          ],
        });
      }
      if (url.hostname === "www.themuse.com") return jsonResponse({ results: [] });
      if (url.hostname === "www.arbeitnow.com") return jsonResponse({ data: [] });
      if (url.hostname === "api.lever.co") return jsonResponse([]);
      return jsonResponse({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runFetch({
      data: { location: "Bengaluru", role: "Machine Learning Engineer" },
    });

    expect(result.jobs[0]).toMatchObject({
      id: "adzuna-india:adzuna-1",
      company: "India AI Systems",
      location: "Bengaluru, India",
      applyUrl: "https://adzuna.example.com/apply/1",
      source: "Adzuna India",
    });
    const adzunaRequest = requestUrls.find((url) => url.hostname === "api.adzuna.com");
    expect(adzunaRequest?.pathname).toBe("/v1/api/jobs/in/search/1");
    expect(adzunaRequest?.searchParams.get("what")).toContain("Machine Learning Engineer");
    expect(adzunaRequest?.searchParams.get("what")).toContain("Junior");
    expect(adzunaRequest?.searchParams.get("what")).toContain("Entry Level");
    expect(adzunaRequest?.searchParams.get("where")).toBe("Bengaluru");
    expect(adzunaRequest?.searchParams.get("app_id")).toBe("adzuna-test-id");
    expect(adzunaRequest?.searchParams.get("app_key")).toBe("adzuna-test-key");
  });
});

describe("job matching helpers", () => {
  it("matches exact and related machine-learning role titles before description-only matches", () => {
    const role = "Machine Learning Engineer";
    expect(roleMatchRank({ title: "Machine Learning Engineer", description: "" }, role)).toBe(0);
    expect(jobMatchesRole({ title: "AI Engineer", description: "" }, role)).toBe(true);
    expect(roleMatchRank({ title: "Data Scientist", description: "" }, role)).toBe(1);
    expect(
      roleMatchRank({ title: "Software Engineer", description: "Uses Python for NLP." }, role),
    ).toBe(2);
    expect(
      jobMatchesRole({ title: "Product Designer", description: "Designs interfaces." }, role),
    ).toBe(false);
  });

  it("keeps unrelated finance and underwriting titles below machine-learning roles", () => {
    const role = "Machine Learning Engineer";
    expect(roleMatchRank({ title: "Machine Learning Engineer", description: "" }, role)).toBe(0);
    expect(
      roleMatchRank(
        {
          title: "Underwriter",
          description: "Uses Python and machine learning models to assess loan risk.",
        },
        role,
      ),
    ).toBe(3);
    expect(
      jobMatchesRole(
        {
          title: "Financial Analyst",
          description: "Python, AI, and machine learning experience preferred.",
        },
        role,
      ),
    ).toBe(false);
  });

  it("matches 2026 AI role titles and maps them to the expanded skills roadmap", () => {
    const titles = [
      "AI Engineer",
      "Applied AI Engineer",
      "GenAI Engineer",
      "Generative AI Engineer",
      "LLM Engineer",
      "Agentic AI Engineer",
      "MLOps Engineer",
      "LLMOps Engineer",
      "AI Architect",
      "Applied Scientist",
    ];
    for (const title of titles) {
      expect(jobMatchesRole({ title, description: "" }, "Machine Learning Engineer")).toBe(true);
    }
    expect(requirementsForRole("LLMOps Engineer").map(({ skill }) => skill)).toEqual(
      expect.arrayContaining(["LLMs", "RAG", "LLMOps", "FastAPI", "AI Governance & Safety"]),
    );
    expect(requirementsForRole("Machine Learning Engineer")).toHaveLength(8);
  });

  it("extracts current GenAI, production, governance, and data skills", () => {
    const extracted = extractRequiredSkills(
      "LLMs, RAG, prompt engineering, agentic workflows, LangGraph, vector databases, " +
        "MLOps, model serving, FastAPI, Docker, Kubernetes, AWS cloud AI, CI/CD, " +
        "AI governance and safety, data pipelines, SQL, Python, PyTorch, and model evaluation.",
    );
    expect(extracted).toEqual(
      expect.arrayContaining([
        "LLMs",
        "RAG",
        "Prompt Engineering",
        "Agentic Workflows",
        "LangChain / LangGraph",
        "Vector Databases",
        "MLOps",
        "Model Serving",
        "FastAPI",
        "Docker",
        "Kubernetes",
        "AWS / Cloud AI",
        "CI/CD",
        "AI Governance & Safety",
        "Data Pipelines",
        "SQL",
        "Python",
        "PyTorch",
        "Model Evaluation",
      ]),
    );
  });

  it("classifies India-eligible remote, hybrid/on-site, and experience filters", () => {
    const remoteJob = {
      title: "AI Engineer",
      description: "Remote-first team with flexible hours.",
      location: "Remote · Worldwide",
    };
    const indiaRemoteJob = {
      ...remoteJob,
      location: "Remote · India",
    };
    const usRemoteJob = {
      ...remoteJob,
      location: "Remote · United States",
    };
    const noRemoteJob = {
      title: "Software Engineer",
      description: "On-site role; no remote option.",
      location: "India",
    };
    const hybridJob = {
      title: "Machine Learning Engineer",
      description: "Hybrid schedule, 3+ years of experience.",
      location: "Bengaluru, India",
    };
    const internship = {
      title: "AI Engineering Intern",
      description: "Internship for new graduates.",
      location: "Pune, India",
    };

    expect(matchesWorkModeFilter(remoteJob, "remote-india")).toBe(true);
    expect(matchesWorkModeFilter(indiaRemoteJob, "remote-india")).toBe(true);
    expect(matchesWorkModeFilter(usRemoteJob, "remote-india")).toBe(false);
    expect(matchesWorkModeFilter(noRemoteJob, "remote-india")).toBe(false);
    expect(matchesWorkModeFilter(hybridJob, "hybrid-onsite")).toBe(true);
    expect(matchesWorkModeFilter(remoteJob, "hybrid-onsite")).toBe(false);
    expect(matchesExperienceFilter(internship, "entry")).toBe(true);
    expect(matchesExperienceFilter(internship, "mid-senior")).toBe(false);
    expect(matchesExperienceFilter(hybridJob, "mid-senior")).toBe(true);
    expect(
      matchesExperienceFilter(
        { title: "Software Engineer", description: "0-2 years of experience." },
        "entry",
      ),
    ).toBe(true);
    for (const candidate of [
      { title: "Associate Engineer", description: "" },
      { title: "Graduate Software Engineer", description: "" },
      { title: "Fresher Analyst", description: "" },
      { title: "Engineer I", description: "" },
      { title: "Analyst I", description: "" },
      { title: "Software Engineer", description: "0-1 year experience." },
      { title: "Software Engineer", description: "", experienceLevel: "Entry Level" },
      { title: "Software Engineer", description: "", experienceLevel: "Internship" },
    ]) {
      expect(matchesExperienceFilter(candidate, "internship-entry")).toBe(true);
    }
    expect(
      matchesExperienceFilter(
        { title: "Software Engineer", description: "5-7 years of experience." },
        "mid-senior",
      ),
    ).toBe(true);
  });

  it("surfaces market signals and chooses a core missing skill with its fit contribution", () => {
    const job = {
      requiredSkills: ["RAG", "LLMs", "MLOps", "FastAPI", "Kubernetes", "SQL"],
    };
    expect(get2026MarketSignals(job)).toEqual([
      "GenAI & Agents",
      "Production AI / MLOps",
      "Cloud Deployment",
    ]);
    expect(
      recommendNextSkillToVerify(job, job.requiredSkills, "Machine Learning Engineer", 0),
    ).toEqual({
      skill: "RAG",
      points: 17,
    });
  });

  it("generates an application note using verified matching evidence and safe GitHub proof links only", () => {
    const job = {
      title: "Machine Learning Engineer",
      company: "Example AI",
      requiredSkills: ["Python", "RAG", "SQL", "MLOps"],
    };
    const records = [
      verificationRecord(
        "Python",
        "verified",
        "github-repo",
        "https://github.com/alex/python-proof",
      ),
      verificationRecord("RAG", "verified", "oral-walkthrough"),
      verificationRecord("SQL", "partial", "github-repo", "https://github.com/alex/sql-proof"),
      verificationRecord(
        "MLOps",
        "not_verified",
        "github-repo",
        "https://github.com.evil.example/alex/mlops",
      ),
    ];

    const draft = generateEvidenceBackedApplicationDraft(job, records, "Alex Student");
    expect(draft).toContain("The listing highlights Python, RAG");
    expect(draft).toContain("https://github.com/alex/python-proof");
    expect(draft).not.toContain("sql-proof");
    expect(draft).not.toContain("github.com.evil.example");
    expect(draft).toContain("Alex Student");

    const emptyEvidenceDraft = generateEvidenceBackedApplicationDraft(job, [], "Alex Student");
    expect(emptyEvidenceDraft).not.toContain("verified evidence");
    expect(emptyEvidenceDraft).toContain("I would welcome a conversation");
  });

  it("matches extracted requirements to the SkillBridge role skill taxonomy", () => {
    expect(extractRequiredSkills("Required: Python, SQL, Docker and GitHub experience.")).toEqual(
      expect.arrayContaining(["Python", "SQL", "Docker", "Git & GitHub"]),
    );
  });

  it("broadens a city to its region only when no exact or remote listings match", () => {
    const regionalJob = {
      id: "real:1",
      title: "Engineer",
      company: "Real Company",
      location: "Hyderabad, India",
      postedAt: "2026-12-01",
      applyUrl: "https://jobs.example.com/1",
      description: "",
      requiredSkills: [],
      source: "The Muse",
      opportunityType: "full_time",
      recommendedTier: "job_ready",
      ppoAvailable: false,
    } satisfies LiveJob;

    expect(filterJobsByLocation([regionalJob], "Bengaluru")).toMatchObject({
      jobs: [regionalJob],
      matchedLocation: "India",
      broadened: true,
    });
  });

  it("includes worldwide remote jobs for a country but excludes remote jobs restricted to another country", () => {
    const makeJob = (id: string, location: string): LiveJob => ({
      id,
      title: "Machine Learning Engineer",
      company: "Real Company",
      location,
      postedAt: "2026-12-01",
      applyUrl: `https://jobs.example.com/${id}`,
      description: "",
      requiredSkills: [],
      source: "Test feed",
      opportunityType: "full_time",
      recommendedTier: "job_ready",
      ppoAvailable: false,
    });
    const india = makeJob("india", "Bengaluru, India");
    const apac = makeJob("apac", "Remote · APAC");
    const worldwide = makeJob("worldwide", "Anywhere");
    const usRestricted = makeJob("us", "Remote · United States");

    expect(filterJobsByLocation([india, apac, worldwide, usRestricted], "India").jobs).toEqual([
      india,
      apac,
      worldwide,
    ]);
    expect(locationMatchRank(india, "India")).toBe(0);
    expect(locationMatchRank(worldwide, "India")).toBe(2);
    expect(locationMatchRank(usRestricted, "India")).toBe(3);
  });

  it("scores only verified, current authenticated skills as matches", () => {
    const skills: Skill[] = [
      { id: "python", name: "Python", status: "verified", source: "project" },
      { id: "sql", name: "SQL", status: "needs-evidence", source: "manual", proficiency: 100 },
      { id: "docker", name: "Docker", status: "claimed", source: "resume" },
    ];

    expect(
      scoreJobFit({ requiredSkills: ["Python", "SQL", "Docker", "React"] }, skills),
    ).toMatchObject({
      pct: 25,
      low: 18,
      high: 31,
      matched: ["Python"],
      missing: ["SQL", "Docker", "React"],
    });
  });

  it("detects India from browser locale or timezone", () => {
    expect(detectBrowserLocation("Asia/Kolkata", "en-US")).toBe("India");
    expect(detectBrowserLocation("America/New_York", "en-IN")).toBe("India");
    expect(detectBrowserLocation("Europe/London", "en-GB")).toBe("United Kingdom");
  });
});
