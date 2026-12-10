import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthenticatedSession: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAuthenticatedSession: mocks.getAuthenticatedSession,
}));

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: { from: mocks.supabaseFrom },
}));

import { persistVerifiedSkillProgress } from "@/lib/supabase/profile";

describe("persistVerifiedSkillProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthenticatedSession.mockResolvedValue({ id: "user-1" });
  });

  it("does not increment evidence_count again when retrying the same verification timestamp", async () => {
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: "student-1" },
      error: null,
    });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
    const skillMaybeSingle = vi.fn().mockResolvedValue({
      data: { evidence_count: 2, last_practiced_at: "2026-12-03T00:00:00.000Z" },
      error: null,
    });
    const skillEqName = vi.fn().mockReturnValue({ maybeSingle: skillMaybeSingle });
    const skillEqStudent = vi.fn().mockReturnValue({ eq: skillEqName });
    const skillSelect = vi.fn().mockReturnValue({ eq: skillEqStudent });
    const update = vi.fn();

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "student_profiles") return { select: profileSelect };
      if (table === "skill_progress") return { select: skillSelect, update };
      throw new Error(`Unexpected table: ${table}`);
    });

    await persistVerifiedSkillProgress("Python", "2026-12-03T00:00:00.000Z");

    expect(update).not.toHaveBeenCalled();
  });
});
