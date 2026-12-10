import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  authGetUser: vi.fn(),
  profileMaybeSingle: vi.fn(),
}));

vi.mock("@/lib/supabase/supabase", () => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: mocks.profileMaybeSingle,
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  return {
    supabase: {
      rpc: mocks.rpc,
      auth: { getUser: mocks.authGetUser },
      from: vi.fn(() => query),
    },
  };
});

import {
  confirmPublicMentorSignoff,
  getOrCreatePublicPassportSlug,
  getPublicMentorSignoff,
  getPublicProofPassportBySlug,
} from "@/lib/supabase/profile";
import { setActiveUserId } from "@/lib/skillbridge-store";

describe("public proof RPC mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActiveUserId(null);
    mocks.authGetUser.mockResolvedValue({ data: { user: null }, error: null });
    mocks.profileMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it("maps only the selected public passport fields into proof cards", async () => {
    mocks.rpc.mockResolvedValue({
      error: null,
      data: {
        name: "Arjun",
        targetRole: "Full-Stack Developer",
        email: "private@example.edu",
        records: [
          {
            id: "proof-1",
            token: "proof-token",
            skillName: "TypeScript",
            method: "github-repo",
            outcome: "verified",
            evidenceSummary: "Public repository reviewed: arjun/catalog",
            timestamp: "2026-12-01T10:00:00.000Z",
            mentorConfirmed: false,
            evidenceUrl: "https://private.example/file",
            analysis: {
              overall: 88,
              integrityStatus: "focus_warning",
              tabSwitchCount: 1,
              layers: {
                layer1_artifact: { completed: true, passed: true },
                layer2_assessment: { completed: true, passed: true },
              },
              submission: { liveCodingCode: "private code" },
            },
          },
        ],
      },
    });

    const passport = await getPublicProofPassportBySlug("random-public-slug");

    expect(mocks.rpc).toHaveBeenCalledWith("get_public_proof_passport", {
      passport_slug_input: "random-public-slug",
    });
    expect(passport).toMatchObject({
      name: "Arjun",
      targetRole: "Full-Stack Developer",
      records: [
        {
          skillName: "TypeScript",
          outcome: "verified",
          analysis: {
            integrityStatus: "focus_warning",
            tabSwitchCount: 1,
            layers: { layer2_assessment: { completed: true, passed: true } },
          },
        },
      ],
    });
    expect(passport?.records[0]).not.toHaveProperty("evidenceUrl");
    expect(passport?.records[0].token).toBe("");
    expect(passport?.records[0].analysis).not.toHaveProperty("repoContextSignals");
    expect(passport?.records[0].analysis).not.toHaveProperty("submission");
  });

  it("loads and confirms a bearer-link mentor request with stored attribution", async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        error: null,
        data: {
          studentName: "Arjun",
          skillName: "Python",
          projectSummary: "Reviewed data analysis project",
          mentorName: "Dr. Example",
          mentorEmail: "mentor@school.example",
          confirmed: false,
          confirmedAt: null,
          attribution: null,
        },
      })
      .mockResolvedValueOnce({
        error: null,
        data: {
          confirmed: true,
          confirmedAt: "2026-12-01T12:00:00.000Z",
          attribution: "Bearer-link confirmation",
        },
      });

    const request = await getPublicMentorSignoff("opaque-signoff-token");
    const confirmation = await confirmPublicMentorSignoff("opaque-signoff-token");

    expect(request).toMatchObject({
      studentName: "Arjun",
      skillName: "Python",
      confirmed: false,
    });
    expect(confirmation).toEqual({
      confirmed: true,
      confirmedAt: "2026-12-01T12:00:00.000Z",
      attribution: "Bearer-link confirmation",
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "confirm_public_mentor_signoff", {
      signoff_token_input: "opaque-signoff-token",
    });
  });

  it("creates and resolves a local passport when remote slug and passport RPCs fail", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.authGetUser.mockResolvedValue({
      data: { user: { id: "passport-student-1" } },
      error: null,
    });
    mocks.profileMaybeSingle.mockResolvedValue({
      data: { id: "profile-1", public_passport_slug: null },
      error: null,
    });
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "42883", message: "passport RPC is not installed" },
    });

    try {
      const student = {
        name: "Ada Lovelace",
        email: "ada@example.edu",
        yearOfStudy: "Senior",
        targetRole: "Data Analyst",
        createdAt: "2026-12-01T10:00:00.000Z",
      };
      const slug = await getOrCreatePublicPassportSlug({
        student,
        records: [
          {
            id: "local-proof-1",
            token: "private-token",
            skillId: "python",
            skillName: "Python",
            studentName: "Ada Lovelace",
            method: "github-repo",
            evidenceUrl: "https://private.example/repository",
            evidenceSummary: "Reviewed data analysis repository",
            outcome: "verified",
            signals: [],
            timestamp: "2026-12-01T10:00:00.000Z",
            reason: "Private review notes",
            analysis: {
              source: "github",
              overall: 88,
              dimensions: [],
              facts: {},
              warnings: [],
              submission: { liveCodingCode: "private code" },
            },
          },
        ],
      });

      expect(slug).toMatch(/^ada-lovelace-[a-z0-9]{7}$/);
      expect(
        localStorage.getItem(
          "skillbridge:user:passport-student-1:skillbridge:public-passport-slug:v1",
        ),
      ).toBe(slug);

      const passport = await getPublicProofPassportBySlug(slug);
      expect(passport).toMatchObject({
        name: "Ada Lovelace",
        targetRole: "Data Analyst",
        records: [{ skillName: "Python", outcome: "verified" }],
      });
      expect(passport?.records[0]).not.toHaveProperty("evidenceUrl");
      expect(passport?.records[0].analysis).not.toHaveProperty("submission");
      expect(warning).toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });
});
