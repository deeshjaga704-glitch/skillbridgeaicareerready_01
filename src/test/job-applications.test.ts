import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadJobApplications, saveJobApplication } from "@/lib/supabase/job-applications";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  order: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
    from: mocks.from,
  },
}));

describe("job application persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table !== "job_applications") throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => ({ order: mocks.order }),
        upsert: mocks.upsert,
      };
    });
  });

  it("loads saved applications for the signed-in student", async () => {
    mocks.order.mockResolvedValue({
      data: [
        { job_id: "job-1", status: "approved", draft_text: "Hello" },
        { job_id: "job-2", status: "drafted", draft_text: null },
      ],
      error: null,
    });

    await expect(loadJobApplications()).resolves.toEqual([
      { jobId: "job-1", status: "approved", draftText: "Hello" },
      { jobId: "job-2", status: "drafted", draftText: null },
    ]);
  });

  it("ignores rows with an unknown status", async () => {
    mocks.order.mockResolvedValue({
      data: [{ job_id: "job-1", status: "deleted", draft_text: null }],
      error: null,
    });

    await expect(loadJobApplications()).resolves.toEqual([]);
  });

  it("returns null when the table is not available yet", async () => {
    mocks.order.mockResolvedValue({ data: null, error: { message: "relation does not exist" } });

    await expect(loadJobApplications()).resolves.toBeNull();
  });

  it("returns null when nobody is signed in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(loadJobApplications()).resolves.toBeNull();
  });

  it("saves one application for the signed-in student", async () => {
    mocks.upsert.mockResolvedValue({ error: null });

    await expect(
      saveJobApplication({ jobId: "job-1", status: "sent", draftText: "Hello" }),
    ).resolves.toBe(true);

    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        job_id: "job-1",
        status: "sent",
        draft_text: "Hello",
      }),
      { onConflict: "user_id,job_id" },
    );
  });

  it("reports a failed save", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "denied" } });

    await expect(
      saveJobApplication({ jobId: "job-1", status: "sent", draftText: null }),
    ).resolves.toBe(false);
  });
});
