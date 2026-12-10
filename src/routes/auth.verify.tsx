import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Mail, Sparkles } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getAuthenticatedSession,
  resendEmailOtp,
  verifyEmailCode,
  hasCompleteOnboardingProfile,
} from "@/lib/supabase/auth";
import {
  ensureOAuthStudentProfile,
  getAuthenticatedOnboardingProfile,
} from "@/lib/supabase/profile";

export const Route = createFileRoute("/auth/verify")({
  head: () => ({
    meta: [
      { title: "Verify your email — SkillBridge AI" },
      { name: "description", content: "Verify your SkillBridge AI email address." },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    email: typeof search.email === "string" ? search.email : "",
    type: "signup" as const,
    intent:
      search.intent === "login" || search.intent === "onboarding" ? search.intent : "onboarding",
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const navigate = useNavigate();
  const { email } = useSearch({ from: "/auth/verify" });
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown((remaining) => Math.max(0, remaining - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const verify = async () => {
    if (!email) {
      setError("Your verification email is missing. Please enter your email again.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit verification code from your email.");
      return;
    }

    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const { data, error: verifyError } = await verifyEmailCode(email, code);
      if (verifyError) throw verifyError;
      const user = data.user ?? (await getAuthenticatedSession());
      if (!user)
        throw new Error("Verification succeeded, but no authenticated session is available.");
      let destination: "/dashboard" | "/onboarding" = "/onboarding";
      try {
        await ensureOAuthStudentProfile(user);
        const profile = await getAuthenticatedOnboardingProfile();
        if (hasCompleteOnboardingProfile(profile)) destination = "/dashboard";
      } catch (profileError) {
        console.error("Could not initialize the verified student's profile.", profileError);
      }
      navigate({ to: destination });
    } catch (verificationError) {
      const details =
        verificationError instanceof Error ? verificationError.message : String(verificationError);
      setError(
        /invalid|expired|otp|token/i.test(details)
          ? "That code is invalid or expired. Check it and try again, or request a new code."
          : "We couldn't verify that code. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!email) {
      setError("Your verification email is missing. Please enter your email again.");
      return;
    }

    setError(null);
    setMessage(null);
    setResending(true);
    try {
      const { error: resendError } = await resendEmailOtp(email);
      if (resendError) throw resendError;
      setResendCooldown(60);
      setMessage("A new verification code was sent.");
    } catch (resendError) {
      setError(
        resendError instanceof Error
          ? resendError.message
          : "We couldn't resend the verification email.",
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-5 sm:px-6 sm:py-6">
        <Link to="/" className="flex shrink-0 items-center" aria-label="SkillBridge AI home">
          <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
        </Link>
      </header>

      <main className="mx-auto max-w-md px-6 pb-16 pt-12">
        <div className="text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary-soft text-primary">
            <Mail className="h-5 w-5" />
          </span>
          <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight">
            Verify your email
          </h1>
          <p className="mt-2 text-muted-foreground">
            We sent a 6-digit verification code to{" "}
            <strong className="text-foreground">{email || "your email"}</strong>.
          </p>
        </div>

        <div className="mt-8 rounded-3xl border border-border/60 bg-card/80 p-6 shadow-lg shadow-primary/5 backdrop-blur sm:p-8">
          {!email && (
            <p
              className="mb-5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              Enter your email on the previous page to start verification.
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="verification-code">Verification code</Label>
            <Input
              id="verification-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              pattern="[0-9]{6}"
              aria-label="6-digit verification code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              onPaste={(event) => {
                event.preventDefault();
                setCode(event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6));
              }}
              disabled={!email || loading}
            />
          </div>
          {error && (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="mt-4 text-sm text-success" role="status">
              {message}
            </p>
          )}
          <Button
            className="mt-6 h-11 w-full rounded-full"
            onClick={() => void verify()}
            disabled={!email || loading || resending}
          >
            {loading ? "Verifying..." : "Verify Code"}
          </Button>
          <Button
            variant="ghost"
            className="mt-2 w-full rounded-full"
            onClick={() => void resend()}
            disabled={!email || loading || resending || resendCooldown > 0}
          >
            {resending
              ? "Sending..."
              : resendCooldown > 0
                ? `Resend Code in ${resendCooldown}s`
                : "Resend Code"}
          </Button>
        </div>

        <Link
          to="/auth"
          search={{ intent: "login" }}
          className="mt-6 flex items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to password sign in
        </Link>
      </main>
    </div>
  );
}
