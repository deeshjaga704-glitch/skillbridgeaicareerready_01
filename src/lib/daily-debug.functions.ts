import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { enforceServerFunctionRateLimit } from "./rate-limit";

const Input = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const registerDailyDebugAttempt = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const limited = enforceServerFunctionRateLimit(context?.userId, "general");
    if (limited) return limited;
    return { accepted: true as const, date: data.date };
  });
