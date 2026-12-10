import { afterEach, describe, expect, it, vi } from "vitest";
import type { VerificationAnalysis } from "@/lib/verification-analysis.functions";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({
      handler: (handler: unknown) => handler,
    }),
  }),
}));

import {
  analyzeEvidence,
  analyzeSubmissionOriginality,
  extractRepoContextSignals,
} from "@/lib/verification-analysis.functions";

type AnalyzeInput = {
  data: {
    skillName: string;
    method:
      | "github-repo"
      | "in-platform-project"
      | "live-coding"
      | "oral-walkthrough"
      | "instructor-signoff";
    evidenceUrl?: string;
    notes?: string;
  };
};

const runAnalysis = analyzeEvidence as unknown as (
  input: AnalyzeInput,
) => Promise<VerificationAnalysis>;

const textSources = [
  {
    method: "in-platform-project",
    label: "Project details",
    evidenceUrl: "https://example.com/project-archive.zip",
  },
  { method: "live-coding", label: "Task solution", evidenceUrl: "https://example.com/solution" },
  { method: "oral-walkthrough", label: "Walkthrough notes", evidenceUrl: undefined },
  { method: "instructor-signoff", label: "Sign-off details", evidenceUrl: undefined },
] as const;

describe("analyzeEvidence text submissions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("repository context signal extraction", () => {
    it("extracts technologies, architecture, and module paths from project evidence", () => {
      const signals = extractRepoContextSignals({
        projectName: "student/skill-tracker",
        language: "TypeScript",
        paths: ["src/api/routes.ts", "src/auth/session.ts", "tests/routes.test.ts"],
        contextText:
          "React client calls a REST API backed by Supabase. Authentication protects the data pipeline.",
      });

      expect(signals).toMatchObject({
        projectName: "student/skill-tracker",
        technologies: expect.arrayContaining(["TypeScript", "React", "Supabase"]),
        architectureComponents: expect.arrayContaining([
          "REST API",
          "Authentication",
          "Data pipeline",
        ]),
        files: expect.arrayContaining(["src/api/routes.ts", "src/auth/session.ts"]),
      });
    });

    describe("submission originality analysis", () => {
      it("recognizes concrete answers with iterative editing telemetry as authentic", () => {
        const result = analyzeSubmissionOriginality({
          text: "I would validate the request at the API boundary before writing to Postgres. In this service, the p95 latency target is 180ms, so I would keep the Redis cache for repeated reads and use a 2-second timeout on the upstream call. I would compare that with a synchronous lookup because it is simpler, but the cache reduces database load during bursts. The trade-off is invalidation complexity. I would add a regression test in src/api/routes.test.ts for an empty payload and simulate a timeout to confirm retries use exponential backoff without duplicating writes.",
          telemetry: {
            revisionsCount: 14,
            backspaceCount: 5,
            activeTypingMs: 42_000,
            pasteAttempts: 0,
            tabSwitchCount: 0,
            fullscreenExits: 0,
            charsPerSecond: 7.4,
          },
        });

        expect(result.originalityVerdict).toBe("authentic");
        expect(result.aiLikelihoodScore).toBeLessThan(35);
        expect(result.signals).toEqual(
          expect.arrayContaining([
            "Natural iterative editing cadence",
            "Concrete system constraints or artifact details referenced",
          ]),
        );
      });

      it("flags high-density boilerplate, templated structure, and zero-edit responses for review", () => {
        const result = analyzeSubmissionOriginality({
          text: [
            "It is crucial to note that a comprehensive approach is important. Furthermore, we should delve into the overall solution.",
            "1. First, consider the broad problem and explain the general approach.",
            "2. Next, consider the broad problem and explain the general approach.",
            "3. Then, consider the broad problem and explain the general approach.",
            "4. Finally, consider the broad problem and explain the general approach.",
            "In summary, these key takeaways provide a comprehensive overview. Furthermore, this approach is important because it supports a complete and robust understanding of the overall solution.",
          ].join("\n"),
          telemetry: {
            revisionsCount: 0,
            backspaceCount: 0,
            activeTypingMs: 0,
            pasteAttempts: 0,
            tabSwitchCount: 0,
            fullscreenExits: 0,
            charsPerSecond: 0,
          },
        });

        expect(result.originalityVerdict).toBe("likely_ai_generated");
        expect(result.aiLikelihoodScore).toBeGreaterThanOrEqual(70);
        expect(result.signals).toEqual(
          expect.arrayContaining([
            "High density of boilerplate LLM phrasing",
            "Uniform bullet or numbered-list structure",
            "No observed editing revisions",
          ]),
        );
      });
    });

    it("infers source-file languages and avoids substring-only technology matches", () => {
      const signals = extractRepoContextSignals({
        paths: ["normalize_labels.py"],
        contextText: "This readme describes a generical architecture and contains no named stack.",
      });

      expect(signals.technologies).toEqual(["Python"]);
    });
  });

  it.each(textSources)(
    "$method returns a source-specific result without requiring repository fields",
    async ({ method, label, evidenceUrl }) => {
      vi.stubEnv("LOVABLE_API_KEY", "");

      const result = await runAnalysis({
        data: {
          skillName: "Python",
          method,
          evidenceUrl,
          notes: "The submission explains the work, the decisions made, and my own contribution.",
        },
      });

      expect(result.source).toBe("text");
      expect(result.repo).toBeUndefined();
      expect(result.checks[0]).toMatchObject({
        label,
        outcome: "warn",
      });
      expect(result.outcome).toBe("not_verified");
      expect(result.warnings[0]).toContain("not independently verified");
    },
  );

  it("rejects a GitHub repository assessment without a valid public repository", async () => {
    await expect(
      runAnalysis({
        data: {
          skillName: "Python",
          method: "github-repo",
          notes: "Some project notes.",
        },
      }),
    ).rejects.toThrow("Enter a public GitHub repository URL");
  });

  it("extracts repo-grounded context from a URL-free project description and file excerpt", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "");
    const result = await runAnalysis({
      data: {
        skillName: "TypeScript",
        method: "in-platform-project",
        notes:
          "Project uses React and Supabase. Files: src/routes/catalog.tsx and src/db/schema.sql. REST API input validation.",
      },
    });

    expect(result.repoContextSignals).toMatchObject({
      technologies: expect.arrayContaining(["React", "Supabase", "TypeScript", "SQL"]),
      architectureComponents: expect.arrayContaining(["REST API", "Database"]),
      files: expect.arrayContaining(["src/routes/catalog.tsx", "src/db/schema.sql"]),
    });
  });

  it("does not send non-repository notes or instructor contact details to an external AI service", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "test-key");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      await runAnalysis({
        data: {
          skillName: "Python",
          method: "instructor-signoff",
          notes: "Instructor: Alex Example <alex@example.edu>\nConfirmed the student's work.",
        },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
