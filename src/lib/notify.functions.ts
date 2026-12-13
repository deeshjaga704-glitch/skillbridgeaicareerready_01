import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { reportServerError } from "./error-report";

/**
 * Emails the student when an employer asks for an intro.
 *
 * Needs three server keys: RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY and a
 * Supabase URL. Without them it does nothing and returns not_configured, so the
 * employer request still works.
 */
const IntroNotifyInput = z.object({
  studentId: z.string().uuid(),
  employerName: z.string().min(1).max(120),
  employerEmail: z.string().email().max(200),
});

export const notifyIntroRequest = createServerFn({ method: "POST" })
  .validator((input: unknown) => IntroNotifyInput.parse(input))
  .handler(async ({ data }) => {
    const resendKey = process.env["RESEND_API_KEY"]?.trim();
    const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
    const supabaseUrl = (
      process.env["SUPABASE_URL"] ??
      process.env["VITE_SUPABASE_URL"] ??
      ""
    ).trim();

    if (!resendKey || !serviceKey || !supabaseUrl) {
      return { sent: false, reason: "not_configured" as const };
    }

    try {
      const admin = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data: profile, error: profileError } = await admin
        .from("student_profiles")
        .select("user_id, name")
        .eq("id", data.studentId)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!profile?.user_id) return { sent: false, reason: "no_profile" as const };

      const { data: userResult, error: userError } = await admin.auth.admin.getUserById(
        profile.user_id as string,
      );
      if (userError) throw userError;

      const to = userResult?.user?.email;
      if (!to) return { sent: false, reason: "no_email" as const };

      const from = process.env["NOTIFY_FROM_EMAIL"] ?? "SkillBridge AI <onboarding@resend.dev>";
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${resendKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to,
          subject: `${data.employerName} asked for an intro`,
          text: [
            `Hello ${(profile.name as string) || "there"},`,
            "",
            `${data.employerName} (${data.employerEmail}) sent you an intro request on SkillBridge AI.`,
            "Open your dashboard to read the message and decide how to reply.",
            "",
            "You can hide your profile from employers at any time in your dashboard.",
          ].join("\n"),
        }),
      });

      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`Resend failed with ${response.status}: ${detail.slice(0, 200)}`);
      }

      return { sent: true, reason: "sent" as const };
    } catch (error) {
      await reportServerError(error, { area: "employer-intro-email" });
      return { sent: false, reason: "error" as const };
    }
  });
