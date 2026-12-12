import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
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
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-5 sm:px-6 sm:py-6">
        <Link to="/" className="flex shrink-0 items-center" aria-label="SkillBridge AI home">
          <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
        </Link>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">
            Back
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-md px-6 pb-16 pt-12">
        <div className="text-center">
          <h1 className="font-display text-4xl font-extrabold tracking-tight">
            {mode === "signup" ? "Create your account" : "Welcome back"}
          </h1>

          <p className="mt-2 text-muted-foreground">
            {mode === "signup"
              ? "Your personalized career journey starts here."
              : "Continue your SkillBridge AI journey."}
          </p>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="mt-8 rounded-3xl border border-border/60 bg-card/80 p-6 shadow-lg shadow-primary/5 backdrop-blur sm:p-8"
        >
          <div className="space-y-5">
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
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="h-11 w-full rounded-full" disabled={loading}>
              {loading ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}
            </Button>
          </div>
        </form>

        <div className="mt-6 text-center text-sm text-muted-foreground">
          {mode === "signup" ? "Already have an account?" : "Don't have an account?"}{" "}
          <button
            type="button"
            className="font-medium text-primary hover:underline"
            onClick={() => {
              setError(null);
              setMode((current) => (current === "signup" ? "signin" : "signup"));
            }}
          >
            {mode === "signup" ? "Sign in" : "Create one"}
          </button>
        </div>
      </main>
    </div>
  );
}
