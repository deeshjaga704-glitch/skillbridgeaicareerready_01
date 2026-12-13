import { supabase } from "./supabase";

export type JobApplicationStatus = "drafted" | "approved" | "sent";

export type StoredJobApplication = {
  jobId: string;
  status: JobApplicationStatus;
  draftText: string | null;
};

function isJobApplicationStatus(value: unknown): value is JobApplicationStatus {
  return value === "drafted" || value === "approved" || value === "sent";
}

/**
 * Loads the signed-in student's saved applications.
 * Returns null when the account or the table is not available, so the page can
 * keep using its local copy instead of showing an error.
 */
export async function loadJobApplications(): Promise<StoredJobApplication[] | null> {
  try {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return null;

    const { data, error } = await supabase
      .from("job_applications")
      .select("job_id, status, draft_text, updated_at")
      .order("updated_at", { ascending: false });
    if (error || !data) return null;

    return data.flatMap((row) => {
      if (!isJobApplicationStatus(row.status)) return [];
      return [
        {
          jobId: row.job_id,
          status: row.status,
          draftText: typeof row.draft_text === "string" ? row.draft_text : null,
        },
      ];
    });
  } catch {
    return null;
  }
}

/** Saves one application to the student's account. Returns false when the save failed. */
export async function saveJobApplication(input: {
  jobId: string;
  status: JobApplicationStatus;
  draftText: string | null;
}): Promise<boolean> {
  try {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return false;

    const { error } = await supabase.from("job_applications").upsert(
      {
        user_id: auth.user.id,
        job_id: input.jobId,
        status: input.status,
        draft_text: input.draftText,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,job_id" },
    );
    return !error;
  } catch {
    return false;
  }
}
