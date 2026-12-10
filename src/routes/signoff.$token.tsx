import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck, Loader2, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import {
  confirmPublicMentorSignoff,
  getPublicMentorSignoff,
  type PublicMentorSignoff,
} from "@/lib/supabase/profile";

export const Route = createFileRoute("/signoff/$token")({
  head: () => ({
    meta: [
      { title: "Mentor sign-off — SkillBridge AI" },
      {
        name: "description",
        content: "Review a student's submitted work and confirm a mentor sign-off.",
      },
    ],
  }),
  component: MentorSignoffPage,
});

function MentorSignoffPage() {
  const { token } = Route.useParams();
  const [request, setRequest] = useState<PublicMentorSignoff | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getPublicMentorSignoff(token)
      .then((result) => {
        if (active) setRequest(result);
      })
      .catch((cause) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "The sign-off request could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const confirm = async () => {
    setConfirming(true);
    setError(null);
    try {
      const confirmation = await confirmPublicMentorSignoff(token);
      setRequest((current) =>
        current
          ? {
              ...current,
              confirmed: confirmation.confirmed,
              confirmedAt: confirmation.confirmedAt,
              attribution: confirmation.attribution,
            }
          : current,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The sign-off could not be confirmed.");
    } finally {
      setConfirming(false);
    }
  };

  return (
    <main className="min-h-screen bg-background">
      <header className="portal-obsidian relative isolate border-b border-slate-800 px-5 py-5 sm:px-8">
        <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <BrandLogo className="shrink-0" />
          <Link to="/">
            <Button variant="outline" className="rounded-full">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> SkillBridge home
            </Button>
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
        <section className="glass-card rounded-3xl border p-6 shadow-sm sm:p-9">
          <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
            Mentor review / sign-off request
          </p>
          <h1 className="editorial-display mt-3">Review submitted proof</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
            Review the project summary before confirming whether you recognize this work.
          </p>
          {request && (
            <div className="mt-4">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {request.confirmed ? "Sign-off confirmed" : "Awaiting sign-off"}
              </span>
            </div>
          )}

          {loading && (
            <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading sign-off request…
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          {!loading && !error && !request && (
            <p
              role="status"
              className="mt-6 rounded-xl border border-border p-4 text-sm text-muted-foreground"
            >
              This sign-off link is invalid or no longer available.
            </p>
          )}
          {request && (
            <>
              <dl className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="glass-card rounded-2xl border p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Student
                  </dt>
                  <dd className="mt-1 font-semibold">{request.studentName}</dd>
                </div>
                <div className="glass-card rounded-2xl border p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Skill
                  </dt>
                  <dd className="mt-1 font-semibold">{request.skillName}</dd>
                </div>
              </dl>
              <div className="glass-card mt-4 rounded-2xl border p-4">
                <h2 className="font-semibold">Student-submitted project summary</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {request.projectSummary}
                </p>
              </div>
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-950 dark:text-amber-100">
                This is a bearer-link confirmation. The invite is addressed to{" "}
                <strong>{request.mentorName || "the requested mentor"}</strong>
                {request.mentorEmail ? ` (${request.mentorEmail})` : ""}, but SkillBridge does not
                independently verify the link holder's identity or institutional email.
              </div>

              {request.confirmed ? (
                <div className="mt-5 rounded-2xl border border-emerald-600/25 bg-emerald-500/10 p-4 text-emerald-900 dark:text-emerald-200">
                  <p className="flex items-center gap-2 font-semibold">
                    <BadgeCheck className="h-5 w-5" /> Sign-off confirmed
                  </p>
                  {request.confirmedAt && (
                    <p className="mt-1 text-sm">
                      Confirmed {new Date(request.confirmedAt).toLocaleString()}
                    </p>
                  )}
                  {request.attribution && <p className="mt-2 text-xs">{request.attribution}</p>}
                </div>
              ) : (
                <Button
                  type="button"
                  className="mt-5 rounded-full"
                  disabled={confirming}
                  onClick={() => void confirm()}
                >
                  {confirming ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="mr-2 h-4 w-4" />
                  )}
                  Confirm &amp; Sign Off
                </Button>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
