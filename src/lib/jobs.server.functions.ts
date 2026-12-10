import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { FetchLocationJobsResult } from "@/lib/jobs.functions";

const inputSchema = z.object({
  location: z.string().trim().min(1).max(100),
  role: z.string().trim().min(1).max(120),
});

export const fetchLocationJobs = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<FetchLocationJobsResult> => {
    const { fetchLocationJobsFromSources } = await import("@/lib/jobs.functions");
    return fetchLocationJobsFromSources(data);
  });
