import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Info, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { ResumeSkillExtraction } from "@/components/resume-skill-extraction";
import { saveStudent } from "@/lib/skillbridge-store";
import { getAuthenticatedOnboardingProfile, saveOnboardingProfile } from "@/lib/supabase/profile";
import { toast } from "sonner";

export const Route = createFileRoute("/onboarding")({
  head: () => ({
    meta: [
      { title: "Get started — SkillBridge AI" },
      { name: "description", content: "Set up your SkillBridge AI profile in under a minute." },
    ],
  }),
  component: Onboarding,
});

const ROLES = [
  "Software Engineer",
  "Data Scientist",
  "Machine Learning Engineer",
  "Product Manager",
  "UX Designer",
  "DevOps / SRE",
  "Frontend Engineer",
  "Backend Engineer",
];

const YEARS = ["First year", "Second year", "Third year", "Fourth year", "Recent grad"];

const CUSTOM_ROLE = "__custom_role__";

const STEPS = [
  { title: "About you", hint: "Name, year, and a short bio." },
  { title: "Where you're going", hint: "Pick a target role and add your resume." },
] as const;

function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [year, setYear] = useState<string>("");
  const [currentRole, setCurrentRole] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [customRoleOpen, setCustomRoleOpen] = useState(false);
  const [bio, setBio] = useState("");
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    void getAuthenticatedOnboardingProfile()
      .then((profile) => {
        if (profile) {
          setName(profile.name);
          setYear(profile.educationLevel);
          setCurrentRole(profile.currentJobRole);
          setTargetRole(profile.targetRole);
          setBio(profile.bio);
          if (profile.targetRole && !ROLES.includes(profile.targetRole)) setCustomRoleOpen(true);
        }
      })
      .catch((error) => {
        setLoadError(error instanceof Error ? error.message : "We couldn't load your profile.");
      })
      .finally(() => setLoading(false));
  }, []);

  const stepOneReady = name.trim().length > 1 && Boolean(year);
  const stepTwoReady = targetRole.trim().length > 0;
  const canSubmit = stepOneReady && stepTwoReady;

  // One value, one control: a known role, or a typed one.
  const roleIsKnown = ROLES.includes(targetRole);
  const roleChoice =
    customRoleOpen || (targetRole !== "" && !roleIsKnown) ? CUSTOM_ROLE : targetRole;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 0) {
      if (!stepOneReady) return;
      setStep(1);
      return;
    }
    if (!canSubmit) return;
    setSubmitting(true);

    try {
      await saveOnboardingProfile({
        name: name.trim(),
        educationLevel: year,
        currentJobRole: currentRole.trim(),
        bio: bio.trim(),
        targetRole: targetRole.trim(),
      });

      saveStudent({
        name: name.trim(),
        yearOfStudy: year,
        targetRole: targetRole.trim(),
        resumeFileName: resumeName ?? undefined,
        createdAt: new Date().toISOString(),
      });

      toast.success("You're all set", { description: `Welcome, ${name.split(" ")[0]}.` });
      navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't save your profile. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-5 sm:px-6 sm:py-6">
        <Link to="/" className="flex shrink-0 items-center" aria-label="SkillBridge AI home">
          <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="mr-1 inline h-4 w-4" />
            Back
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-2xl px-6 pb-16 pt-4">
        <div className="text-center">
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Let's set you up</h1>
          <p className="mt-2 text-muted-foreground">
            Two short steps. You can change anything anytime.
          </p>
        </div>

        <div className="mt-7">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>
              Step {step + 1} of {STEPS.length} · {STEPS[step].title}
            </span>
            <span className="normal-case tracking-normal">{STEPS[step].hint}</span>
          </div>
          <Progress
            value={((step + 1) / STEPS.length) * 100}
            className="mt-2 h-1.5"
            aria-label="Onboarding progress"
          />
        </div>

        <form
          onSubmit={onSubmit}
          className="mt-5 rounded-3xl border border-border/60 bg-card/80 p-6 shadow-lg shadow-primary/5 backdrop-blur sm:p-8"
        >
          <div className="space-y-6">
            {loadError && (
              <p
                className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
                role="alert"
              >
                {loadError}
              </p>
            )}

            {step === 0 ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="name">Your name</Label>
                  <Input
                    id="name"
                    placeholder="Alex Rivera"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoFocus
                    maxLength={80}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label>Current year</Label>
                  <Select value={year} onValueChange={setYear}>
                    <SelectTrigger>
                      <SelectValue placeholder="Where are you in your studies?" />
                    </SelectTrigger>
                    <SelectContent>
                      {YEARS.map((y) => (
                        <SelectItem key={y} value={y}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="current-role">
                    Current role <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <Input
                    id="current-role"
                    placeholder="Student, intern, or current role"
                    value={currentRole}
                    onChange={(e) => setCurrentRole(e.target.value)}
                    maxLength={120}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bio">
                    Bio <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <textarea
                    id="bio"
                    className="min-h-28 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
                    placeholder="Tell us a little about your background"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    maxLength={1000}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Target career role</Label>
                  <Select
                    value={roleChoice}
                    onValueChange={(value) => {
                      if (value === CUSTOM_ROLE) {
                        setCustomRoleOpen(true);
                        if (ROLES.includes(targetRole)) setTargetRole("");
                        return;
                      }
                      setCustomRoleOpen(false);
                      setTargetRole(value);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pick the closest match" />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {r}
                        </SelectItem>
                      ))}
                      <SelectItem value={CUSTOM_ROLE}>Something else — I'll type it</SelectItem>
                    </SelectContent>
                  </Select>
                  {(customRoleOpen || (targetRole !== "" && !roleIsKnown)) && (
                    <Input
                      aria-label="Your target role"
                      placeholder="e.g. Robotics Engineer"
                      value={targetRole}
                      onChange={(e) => setTargetRole(e.target.value)}
                      maxLength={80}
                      autoFocus
                    />
                  )}
                  <p className="flex items-start gap-1.5 pt-1 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Not sure yet? Pick something close — you can change your target role anytime.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>
                    Resume <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <div className="rounded-2xl border border-border/60 bg-muted/30 p-4">
                    <ResumeSkillExtraction
                      onConfirmed={(count, fileName) => {
                        setResumeName(fileName);
                        toast.success(`${count} claimed skills saved to your profile.`);
                      }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            {step > 0 ? (
              <Button
                type="button"
                variant="ghost"
                className="rounded-full"
                onClick={() => setStep(0)}
                disabled={submitting}
              >
                <ArrowLeft className="mr-1 h-4 w-4" /> Back
              </Button>
            ) : (
              <span />
            )}
            {step === 0 ? (
              <Button
                type="submit"
                size="lg"
                className="h-11 rounded-full px-6"
                disabled={!stepOneReady || loading}
              >
                Continue <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="submit"
                size="lg"
                className="h-11 rounded-full px-6"
                disabled={!canSubmit || submitting || loading}
              >
                <Check className="mr-1 h-4 w-4" />
                {submitting ? "Saving…" : "Finish setup"}
              </Button>
            )}
          </div>
          {step === 0 && !stepOneReady && !loading ? (
            <p className="mt-3 text-right text-xs text-muted-foreground">
              Add your name and current year to continue.
            </p>
          ) : null}
        </form>
      </div>
    </div>
  );
}
