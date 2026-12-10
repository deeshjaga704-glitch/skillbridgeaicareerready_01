import { describe, expect, it } from "vitest";
import {
  extractResumeSkillsLocally,
  getResumeFallbackNotice,
  prepareResumeProviderInput,
} from "@/lib/resume-local-fallback";

describe("local resume analysis fallback", () => {
  it("extracts deterministic skills, evidence snippets, roles, and projects from text", () => {
    const resumeText = [
      "PROJECTS",
      "Developed a React and TypeScript dashboard with PostgreSQL and a REST API.",
      "Experience",
      "Built web interfaces using React.",
    ].join("\n");
    const result = extractResumeSkillsLocally("resume.txt", "text/plain", btoa(resumeText));

    expect(result.analysisSource).toBe("local");
    expect(result.skills.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["React", "TypeScript", "PostgreSQL", "REST APIs"]),
    );
    expect(result.skills.find(({ name }) => name === "React")?.evidenceHint).toContain(
      "Developed a React",
    );
    expect(result.roles[0]?.role).toBe("Full Stack Developer");
    expect(result.projects[0]).toEqual({
      title: "Developed a React and TypeScript dashboard with PostgreSQL and a REST API.",
      technologies: ["TypeScript", "React", "PostgreSQL", "REST APIs"],
    });
  });

  it("preserves summary, experience, project, and education sections in local fallback", () => {
    const result = extractResumeSkillsLocally(
      "resume.txt",
      "text/plain",
      btoa(
        [
          "SUMMARY",
          "Frontend engineer building accessible React products.",
          "EXPERIENCE",
          "Developed React applications at Example Co.",
          "PROJECTS",
          "Created a TypeScript dashboard.",
          "EDUCATION",
          "B.S. Computer Science, Example University.",
        ].join("\n"),
      ),
    );

    expect(result.summary).toBe("Frontend engineer building accessible React products.");
    expect(result.experience).toEqual(["Developed React applications at Example Co."]);
    expect(result.projects[0]?.title).toBe("Created a TypeScript dashboard.");
    expect(result.education).toEqual(["B.S. Computer Science, Example University."]);
  });

  it("extracts text from basic PDF text operators", () => {
    const pdf = "%PDF-1.4\nBT\n(Python and Machine Learning) Tj\nET\n%%EOF";
    const result = extractResumeSkillsLocally("resume.pdf", "application/pdf", btoa(pdf));

    expect(result.skills.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["Python", "Machine Learning"]),
    );
    expect(result.roles.some(({ role }) => role === "AI/ML Engineer")).toBe(true);
  });

  it("limits provider prompt text and only attaches a scanned PDF when text is sparse", () => {
    const textResume = "React ".repeat(2_000);
    const textInput = prepareResumeProviderInput(
      "resume.txt",
      "text/plain",
      btoa(textResume),
      6_000,
    );
    const scannedPdf = "%PDF-1.4\n(no selectable text)";
    const pdfInput = prepareResumeProviderInput("scan.pdf", "application/pdf", btoa(scannedPdf));
    const textPdf = `%PDF-1.4\n(${`React and TypeScript resume text. `.repeat(5)}) Tj`;
    const textPdfInput = prepareResumeProviderInput("text.pdf", "application/pdf", btoa(textPdf));

    expect(textInput.promptText).toHaveLength(6_000);
    expect(textInput.inlinePdfData).toBeUndefined();
    expect(pdfInput.inlinePdfData).toBe(btoa(scannedPdf));
    expect(textPdfInput.inlinePdfData).toBeUndefined();
  });

  it("weights role matches found in experience sections more than skill-list mentions", () => {
    const skillsOnly = extractResumeSkillsLocally(
      "skills.txt",
      "text/plain",
      btoa("SKILLS\nReact\nTypeScript"),
    );
    const withExperience = extractResumeSkillsLocally(
      "experience.txt",
      "text/plain",
      btoa("SKILLS\nReact\nTypeScript\nEXPERIENCE\nDeveloped React apps using TypeScript."),
    );
    const basicMatch =
      skillsOnly.roles.find(({ role }) => role === "Frontend Engineer")?.match ?? 0;
    const experienceMatch =
      withExperience.roles.find(({ role }) => role === "Frontend Engineer")?.match ?? 0;

    expect(experienceMatch).toBeGreaterThan(basicMatch);
    expect(withExperience.roles[0]?.why).toContain("experience");
  });

  it("returns actionable messages for missing configuration and provider timeouts", () => {
    expect(getResumeFallbackNotice(new Error("AI is not configured"))).toContain(
      "add GEMINI_API_KEY or LOVABLE_API_KEY",
    );
    const timeoutNotice = getResumeFallbackNotice(new Error("The upstream request timed out"));
    expect(timeoutNotice).toContain("AI analysis timed out");
    expect(timeoutNotice).toContain("Retry AI Scan");
  });

  it("reports files that contain no readable text", () => {
    expect(() => extractResumeSkillsLocally("empty.txt", "text/plain", btoa(""))).toThrow(
      "We couldn't read any text",
    );
  });
});
