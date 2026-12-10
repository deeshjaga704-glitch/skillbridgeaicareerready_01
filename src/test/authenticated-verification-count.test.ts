import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedSession, supabaseFrom } = vi.hoisted(() => ({
  getAuthenticatedSession: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAuthenticatedSession,
}));

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: { from: supabaseFrom },
}));

import { getAuthenticatedVerificationRecordCount } from "@/lib/supabase/profile";

describe("getAuthenticatedVerificationRecordCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthenticatedSession.mockResolvedValue({ id: "user-1" });
  });

  it("counts raw verification_records rows rather than deduplicating by skill", async () => {
    const profileMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: "student-1" },
      error: null,
    });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });
    const recordEq = vi.fn().mockResolvedValue({ count: 3, error: null });
    const recordSelect = vi.fn().mockReturnValue({ eq: recordEq });

    supabaseFrom.mockImplementation((table: string) => {
      if (table === "student_profiles") return { select: profileSelect };
      if (table === "verification_records") return { select: recordSelect };
      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(getAuthenticatedVerificationRecordCount()).resolves.toBe(3);
    expect(recordSelect).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(recordEq).toHaveBeenCalledWith("student_id", "student-1");
  });
});
