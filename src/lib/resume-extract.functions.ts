import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { enforceServerFunctionRateLimit } from "./rate-limit";
import {
  extractResumeSkillsFromText,
  extractResumeSkillsLocally,
  getResumeFallbackNotice,
  prepareResumeProviderInput,
  type ResumeExtraction,
} from "./resume-local-fallback";
import { withResilience } from "./with-resilience";

export type { ExtractedSkill, ResumeExtraction, RoleSuggestion } from "./resume-local-fallback";

const AI_REQUEST_TIMEOUT_MS = 25_000;
const PROVIDER_ATTEMPT_TIMEOUT_MS = 25_000;
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-2.5-flash";
const LOVABLE_MODEL = "google/gemini-2.0-flash";
const MAX_RESUME_PROMPT_LENGTH = 12_000;

type ResumeProviderInput = {
  fileName: string;
  mimeType: string;
  promptText: string;
  inlinePdfData?: string;
};

class GeminiApiError extends Error {
  constructor(
    readonly status: number,
    readonly model: string,
    message: string,
  ) {
    super(`Gemini API HTTP ${status} for model ${model}: ${message}`);
    this.name = "GeminiApiError";
  }
}

const Input = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  /** base64 (no data: prefix), max ~8MB */
  data: z.string().min(10).max(12_000_000),
});

const SYSTEM = `You read a student's resume and list what they CLAIM to know.
Never judge or verify ability -- extraction is a claim, not proof.
Extract concrete, well-known skill names (deduplicated, canonical casing, e.g. "Git & GitHub", "PostgreSQL", "React").
Categories: technical (languages/frameworks), concept (CS/theory topics like Data Structures, OOP, Machine Learning),
tool (Git, Docker, AWS, VS Code, Figma), project (capabilities demonstrated inside project descriptions,
e.g. Database Design, CRUD Operations, REST API Design, Backend Development).
Also extract a concise summary, up to 6 experience entries, and up to 6 education entries.
Suggest up to 4 plausible career paths with a rough 0-100 match number and one plain-language reason.
Ignore soft skills, hobbies and personal details. Return 8-30 skills and concise structured JSON.`;

// --- OpenAI-compatible JSON Schema (used for Lovable fallback) ---
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "experience", "education", "skills", "roles", "projects"],
  properties: {
    summary: { type: "string" },
    experience: { type: "array", items: { type: "string" } },
    education: { type: "array", items: { type: "string" } },
    skills: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "category", "evidenceHint"],
        properties: {
          name: { type: "string" },
          category: { type: "string", enum: ["technical", "concept", "tool", "project"] },
          evidenceHint: { type: "string" },
        },
      },
    },
    roles: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["role", "match", "why"],
        properties: {
          role: { type: "string" },
          match: { type: "number" },
          why: { type: "string" },
        },
      },
    },
    projects: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "technologies"],
        properties: {
          title: { type: "string" },
          technologies: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

// --- Gemini native schema (UPPERCASE types required by Gemini REST API) ---
const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    experience: { type: "ARRAY", items: { type: "STRING" } },
    education: { type: "ARRAY", items: { type: "STRING" } },
    skills: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          category: { type: "STRING" },
          evidenceHint: { type: "STRING" },
        },
        required: ["name", "category", "evidenceHint"],
      },
    },
    roles: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          role: { type: "STRING" },
          match: { type: "NUMBER" },
          why: { type: "STRING" },
        },
        required: ["role", "match", "why"],
      },
    },
    projects: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          technologies: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
        required: ["title", "technologies"],
      },
    },
  },
  required: ["summary", "experience", "education", "skills", "roles", "projects"],
};

function normaliseExtraction(parsed: ResumeExtraction): ResumeExtraction {
  const seen = new Set<string>();
  return {
    summary: typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 1_000) : "",
    experience: (parsed.experience ?? []).filter(Boolean).slice(0, 6),
    education: (parsed.education ?? []).filter(Boolean).slice(0, 6),
    skills: (parsed.skills ?? [])
      .filter(
        (s) =>
          s?.name &&
          !seen.has(s.name.toLowerCase()) &&
          seen.add(s.name.toLowerCase()) !== undefined,
      )
      .slice(0, 40),
    roles: (parsed.roles ?? [])
      .map((r) => ({ ...r, match: Math.max(0, Math.min(100, Math.round(r.match))) }))
      .slice(0, 4),
    projects: (parsed.projects ?? []).slice(0, 8),
  };
}

function getGeminiModels(): string[] {
  const primary = process.env["GEMINI_MODEL"]?.trim() || DEFAULT_GEMINI_MODEL;
  return [...new Set([primary, FALLBACK_GEMINI_MODEL])];
}

function providerSignal(parentSignal: AbortSignal): AbortSignal {
  return AbortSignal.any([parentSignal, AbortSignal.timeout(PROVIDER_ATTEMPT_TIMEOUT_MS)]);
}

function isGeminiModelError(error: unknown): error is GeminiApiError {
  return (
    error instanceof GeminiApiError &&
    (error.status === 404 ||
      /model.+(?:not found|not supported|does not exist)/i.test(error.message))
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- PRIMARY: Google Gemini REST API ---
async function extractWithGemini(
  geminiApiKey: string,
  model: string,
  input: ResumeProviderInput,
  signal: AbortSignal,
): Promise<ResumeExtraction> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  console.log("[AI Extraction] Provider: Google Gemini (direct)");
  console.log(`[AI Extraction] Model: ${model}`);
  console.log(`[AI Extraction] File: ${input.fileName} (${input.mimeType})`);

  let userParts: unknown[];
  if (input.inlinePdfData) {
    userParts = [
      {
        inlineData: {
          mimeType: "application/pdf",
          data: input.inlinePdfData,
        },
      },
      {
        text: "Extract the claimed skills and career paths from this resume.",
      },
    ];
  } else {
    userParts = [
      {
        text: `Extract the claimed skills and career paths from this resume text:\n\n${input.promptText}`,
      },
    ];
  }

  const requestBody = {
    systemInstruction: {
      parts: [{ text: SYSTEM }],
    },
    contents: [
      {
        role: "user",
        parts: userParts,
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: GEMINI_SCHEMA,
      temperature: 0.1,
      thinkingConfig: { thinkingBudget: 0 },
      maxOutputTokens: 1_536,
    },
  };

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiApiKey,
      },
      signal: providerSignal(signal),
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    console.error("[AI Extraction] Gemini request failed before an HTTP response.", {
      model,
      error,
    });
    throw error;
  }

  console.log(`[AI Extraction] Gemini model ${model} HTTP status: ${res.status} ${res.statusText}`);

  if (!res.ok) {
    const errBody = await res.text();
    console.error("[AI Extraction] Gemini upstream request failed:", {
      status: res.status,
      statusText: res.statusText,
      model,
      body: errBody,
    });

    let message = res.statusText || "Unknown upstream error";
    try {
      const errJson = JSON.parse(errBody) as { error?: { message?: string } };
      if (errJson.error?.message) message = errJson.error.message;
    } catch {
      // keep generic message
    }

    throw new GeminiApiError(res.status, model, message);
  }

  let json: { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    json = (await res.json()) as typeof json;
  } catch (error) {
    console.error("[AI Extraction] Gemini response parsing failed.", {
      status: res.status,
      model,
      error,
    });
    throw error;
  }

  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    const error = new Error("Gemini returned an empty response.");
    console.error("[AI Extraction] Gemini returned no response text.", {
      status: res.status,
      model,
      error,
    });
    throw error;
  }

  console.log("[AI Extraction] Gemini extraction successful.");

  let parsed: ResumeExtraction;
  try {
    parsed = JSON.parse(text) as ResumeExtraction;
  } catch (error) {
    console.error("[AI Extraction] Gemini JSON parsing failed.", {
      status: res.status,
      model,
      error,
    });
    throw error;
  }
  return normaliseExtraction(parsed);
}

// --- FALLBACK: Lovable AI Gateway ---
async function extractWithLovable(
  lovableApiKey: string,
  input: ResumeProviderInput,
  signal: AbortSignal,
): Promise<ResumeExtraction> {
  console.log("[AI Extraction] Provider: Lovable AI Gateway (fallback)");
  console.log(`[AI Extraction] Model: ${LOVABLE_MODEL}`);
  console.log(`[AI Extraction] File: ${input.fileName} (${input.mimeType})`);

  let userContent: unknown;
  if (input.inlinePdfData) {
    userContent = [
      { type: "text", text: "Extract the claimed skills and career paths from this resume." },
      {
        type: "file",
        file: {
          filename: input.fileName,
          file_data: `data:application/pdf;base64,${input.inlinePdfData}`,
        },
      },
    ];
  } else {
    userContent = `Extract the claimed skills and career paths from this resume text:\n\n${input.promptText}`;
  }

  let res: Response;
  try {
    res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": lovableApiKey,
        "X-Lovable-AIG-SDK": "fetch",
      },
      signal: providerSignal(signal),
      body: JSON.stringify({
        model: LOVABLE_MODEL,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: userContent },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "resume_extraction", strict: true, schema: SCHEMA },
        },
      }),
    });
  } catch (error) {
    console.error("[AI Extraction] Lovable request failed before an HTTP response.", {
      model: LOVABLE_MODEL,
      error,
    });
    throw error;
  }

  console.log(
    `[AI Extraction] Lovable model ${LOVABLE_MODEL} HTTP status: ${res.status} ${res.statusText}`,
  );

  if (!res.ok) {
    const body = await res.text();
    console.error("[AI Extraction] Lovable upstream request failed:", {
      status: res.status,
      statusText: res.statusText,
      model: LOVABLE_MODEL,
      body,
    });
    throw new Error(`Lovable API HTTP ${res.status} (${LOVABLE_MODEL}): ${body}`);
  }

  let json: { choices?: { message?: { content?: string } }[] };
  try {
    json = (await res.json()) as typeof json;
  } catch (error) {
    console.error("[AI Extraction] Lovable response parsing failed.", {
      status: res.status,
      model: LOVABLE_MODEL,
      error,
    });
    throw error;
  }
  const content = json.choices?.[0]?.message?.content ?? "{}";
  let parsed: ResumeExtraction;
  try {
    parsed = JSON.parse(content) as ResumeExtraction;
  } catch (error) {
    console.error("[AI Extraction] Lovable JSON parsing failed.", {
      status: res.status,
      model: LOVABLE_MODEL,
      error,
    });
    throw error;
  }

  console.log("[AI Extraction] Lovable extraction successful.");
  return normaliseExtraction(parsed);
}

// --- Server Function ---
export const extractResumeSkills = createServerFn({ method: "POST" })
  .validator((data: unknown) => Input.parse(data))
  .handler(async ({ data, context }): Promise<ResumeExtraction | Response> => {
    const limited = enforceServerFunctionRateLimit(context?.userId, "ai");
    if (limited) return limited;

    const geminiApiKey = (
      process.env["GEMINI_API_KEY"] ?? process.env["GOOGLE_GENERATIVE_AI_API_KEY"]
    )?.trim();
    const lovableApiKey = process.env["LOVABLE_API_KEY"]?.trim();
    let extractedText: string | undefined;

    const useLocalFallback = (error: unknown): ResumeExtraction => {
      console.error(
        "[AI Extraction] Resume analysis provider failed; using local extraction.",
        error,
      );
      try {
        return {
          ...(extractedText === undefined
            ? extractResumeSkillsLocally(data.fileName, data.mimeType, data.data)
            : extractResumeSkillsFromText(extractedText)),
          notice: getResumeFallbackNotice(error),
        };
      } catch (fallbackError) {
        console.error("[AI Extraction] Local resume parsing failed.", fallbackError);
        if (
          fallbackError instanceof Error &&
          /couldn't read|empty or corrupted/i.test(fallbackError.message)
        ) {
          throw new Error(
            "We couldn't read this resume. Try a text-based PDF, a valid DOCX, or paste the resume text.",
          );
        }
        throw new Error(
          "The resume file could not be parsed locally. Try a text-based PDF, a valid DOCX, or paste the resume text.",
        );
      }
    };

    let preparedInput: ReturnType<typeof prepareResumeProviderInput>;
    try {
      preparedInput = prepareResumeProviderInput(
        data.fileName,
        data.mimeType,
        data.data,
        MAX_RESUME_PROMPT_LENGTH,
      );
      extractedText = preparedInput.extractedText;
    } catch (error) {
      console.error("[AI Extraction] Resume text extraction failed before provider request.", {
        fileName: data.fileName,
        mimeType: data.mimeType,
        error,
      });
      return useLocalFallback(error);
    }

    if (!preparedInput.extractedText && !preparedInput.inlinePdfData) {
      return useLocalFallback(new Error("We couldn't read any text from that file."));
    }

    const providerInput: ResumeProviderInput = {
      fileName: data.fileName,
      mimeType: data.mimeType,
      promptText: preparedInput.promptText,
      ...(preparedInput.inlinePdfData ? { inlinePdfData: preparedInput.inlinePdfData } : {}),
    };

    if (!geminiApiKey && !lovableApiKey) {
      return useLocalFallback(
        new Error(
          "AI is not configured. Add GEMINI_API_KEY or LOVABLE_API_KEY to the server environment.",
        ),
      );
    }

    return withResilience(
      {
        key: "ai:resume-extraction",
        timeoutMs: AI_REQUEST_TIMEOUT_MS,
        retries: 1,
        fallback: useLocalFallback,
        fallbackOnAnyError: true,
      },
      async (signal) => {
        if (geminiApiKey) {
          const models = getGeminiModels();
          let geminiError: unknown;
          for (let index = 0; index < models.length; index += 1) {
            const model = models[index];
            if (!model || (geminiError && !isGeminiModelError(geminiError))) break;
            try {
              const result = await extractWithGemini(geminiApiKey, model, providerInput, signal);
              return { ...result, analysisSource: "ai" };
            } catch (error) {
              geminiError = error;
              if (index < models.length - 1 && isGeminiModelError(error)) {
                console.warn(
                  `[AI Extraction] Gemini model ${model} was not accepted; trying ${models[index + 1]}.`,
                );
              }
            }
          }

          if (!lovableApiKey) throw geminiError;
          console.warn("[AI Extraction] Gemini failed; trying the Lovable provider.");
          try {
            const result = await extractWithLovable(lovableApiKey, providerInput, signal);
            return { ...result, analysisSource: "ai" };
          } catch (lovableError) {
            throw new Error(
              `Gemini: ${errorMessage(geminiError)}; Lovable: ${errorMessage(lovableError)}`,
            );
          }
        }

        if (!lovableApiKey) {
          return useLocalFallback(new Error("No AI provider API key is configured."));
        }
        const result = await extractWithLovable(lovableApiKey, providerInput, signal);
        return { ...result, analysisSource: "ai" };
      },
    );
  });
