import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { BadgeCheck, CircleDashed } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  authenticatedDestination,
  getAuthenticatedSession,
  hasCompleteOnboardingProfile,
  isAccountAlreadyRegisteredError,
  isEmailNotConfirmedError,
  resendEmailOtp,
  signInWithPassword,
  signUp,
} from "@/lib/supabase/auth";
import {
  ensureOAuthStudentProfile,
  getAuthenticatedOnboardingProfile,
} from "@/lib/supabase/profile";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    intent:
      search.intent === "login" || search.intent === "onboarding" ? search.intent : "onboarding",
    ...(search.oauthError === "callback_failed" ? { oauthError: "callback_failed" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Sign in — SkillBridge AI" },
      {
        name: "description",
        content: "Sign in or create your SkillBridge AI account.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { intent, oauthError } = useSearch({ from: "/auth" });

  const [mode, setMode] = useState<"signin" | "signup">(intent === "login" ? "signin" : "signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (oauthError) {
      setError("Google sign-in could not be completed. Please try again.");
      return;
    }
    if (location.pathname.startsWith("/auth/")) return;

    void getAuthenticatedSession()
      .then((user) => {
        if (user) navigate({ to: authenticatedDestination(intent) });
      })
      .catch(() => {
        setError("We couldn't check your sign-in session. Please try again.");
      });
  }, [intent, location.pathname, navigate, oauthError]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    if (!password) {
      toast.error("Please enter your email and password.");
      return;
    }

    if (password.length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);

    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await signUp(trimmedEmail, password);

        if (signUpError) {
          if (isAccountAlreadyRegisteredError(signUpError)) {
            setMode("signin");
            setError("Account already exists. Please sign in with your password.");
            return;
          }
          throw signUpError;
        }
        if (!data.user) throw new Error("Account could not be created.");
        if (data.user.identities?.length === 0) {
          setMode("signin");
          setError("Account already exists. Please sign in with your password.");
          return;
        }
        navigate({
          to: "/auth/verify",
          search: { email: trimmedEmail, type: "signup", intent: "onboarding" },
        });
      } else {
        const { data, error: signInError } = await signInWithPassword(trimmedEmail, password);
        if (signInError) {
          if (isEmailNotConfirmedError(signInError)) {
            const { error: resendError } = await resendEmailOtp(trimmedEmail);
            if (resendError) throw resendError;
            navigate({
              to: "/auth/verify",
              search: { email: trimmedEmail, type: "signup", intent: "onboarding" },
            });
            return;
          }
          throw signInError;
        }
        if (!data.user) throw new Error("Sign-in succeeded without an authenticated user.");
        await ensureOAuthStudentProfile(data.user);
        const profile = await getAuthenticatedOnboardingProfile();
        navigate({ to: hasCompleteOnboardingProfile(profile) ? "/dashboard" : "/onboarding" });
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  if (location.pathname.startsWith("/auth/")) return <Outlet />;

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link to="/" aria-label="SkillBridge AI home" className="flex items-center">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              to="/"
              className="rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Back
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl gap-14 px-5 pb-20 pt-10 sm:px-8 lg:min-h-[calc(100vh-4rem)] lg:grid-cols-[1fr_0.85fr] lg:items-center lg:gap-20 lg:py-16">
        <div className="w-full max-w-sm">
          <h1 className="text-[2.25rem] leading-[1.1] sm:text-[2.6rem]">
            {mode === "signup" ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-3 text-[15px] leading-7 text-muted-foreground">
            {mode === "signup"
              ? "Start with your resume, then verify your first skill with a project."
              : "Sign in to continue from where you left off."}
          </p>

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-8 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="At least 6 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
              />
            </div>

            {error && (
              <p
                className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                role="alert"
              >
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-6 text-sm text-muted-foreground">
            {mode === "signup" ? "Already have an account?" : "New to SkillBridge?"}{" "}
            <button
              type="button"
              className="font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setError(null);
                setMode((current) => (current === "signup" ? "signin" : "signup"));
              }}
            >
              {mode === "signup" ? "Sign in" : "Create one"}
            </button>
          </p>

          <p className="mt-8 border-t border-border pt-5 text-xs leading-5 text-muted-foreground">
            We keep your evidence private. Employers only see the skills you choose to share.
          </p>
        </div>

        <aside className="hidden lg:block">
          <div className="rounded-xl border border-border bg-card">
            <div className="border-b border-border px-5 py-4">
              <h2 className="font-display text-xl">What you get</h2>
            </div>

            <ul className="divide-y divide-border">
              {[
                [
                  "A readiness score you can prove",
                  "Shown as a range, with the evidence behind it.",
                ],
                [
                  "Verified skills, not claims",
                  "Each skill carries a level, a date, and a report.",
                ],
                ["A resume built from evidence", "Regenerated whenever something new is verified."],
              ].map(([title, body]) => (
                <li key={title} className="flex gap-3 px-5 py-4">
                  <BadgeCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div>
                    <p className="text-sm font-medium">{title}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="border-t border-border px-5 py-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Readiness</span>
                <span className="font-display text-2xl tabular-nums">68–79%</span>
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  <BadgeCheck aria-hidden="true" className="h-4 w-4 text-primary" />
                  <span>Python</span>
                  <span className="ml-auto text-xs text-muted-foreground">Verified</span>
                </li>
                <li className="flex items-center gap-2">
                  <CircleDashed aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                  <span>Docker</span>
                  <span className="ml-auto text-xs text-muted-foreground">Claimed</span>
                </li>
              </ul>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
