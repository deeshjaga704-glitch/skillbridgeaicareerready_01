import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, FileText, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { ResumeSkillExtraction } from "@/components/resume-skill-extraction";
import { SkillInventory } from "@/components/skill-inventory";
import type { ExtractedSkill } from "@/lib/resume-extract.functions";
import {
  getResumeMeta,
  clearResumeMeta,
  getSkills,
  pushActivity,
  type ResumeMeta,
  type Skill,
} from "@/lib/skillbridge-store";
import { removeAuthenticatedResumeClaims } from "@/lib/supabase/profile";

export const Route = createFileRoute("/resume-scan")({
  head: () => ({
    meta: [
      { title: "AI Resume Skill Extraction — SkillBridge AI" },
      {
        name: "description",
        content:
          "Upload your resume and let AI list the skills you claim. Everything enters as Claimed until evidence proves it.",
      },
      { property: "og:title", content: "AI Resume Skill Extraction — SkillBridge AI" },
      {
        property: "og:description",
        content:
          "Your resume tells us what you claim to know. Your evidence proves what you can do.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResumeScanPage,
});

function ResumeScanPage() {
  const [meta, setMeta] = useState<ResumeMeta | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [previewSkills, setPreviewSkills] = useState<ExtractedSkill[] | null>(null);

  useEffect(() => {
    setMeta(getResumeMeta());
    setSkills(getSkills());
  }, []);

  const refresh = () => {
    setMeta(getResumeMeta());
    setSkills(getSkills());
  };
  const preview = previewSkills ?? skills;

  const remove = async () => {
    try {
      const kept = await removeAuthenticatedResumeClaims();
      clearResumeMeta();
      pushActivity({ reason: "Resume removed", detail: "Claimed resume skills were deleted" });
      setSkills(kept);
      setPreviewSkills(null);
      setMeta(null);
      toast.success("Resume and its claimed skills were removed.");
    } catch (error) {
      toast.error("Could not remove resume claims", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="page-intro relative isolate overflow-hidden border-b border-border/60 pb-6">
          <EditorialRibbonAccent />
          <div className="relative z-10 space-y-3">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Resume analysis / claims to proof
            </p>
            <h1 className="editorial-display">Find skills from your resume</h1>
            <p className="max-w-3xl leading-6 text-muted-foreground">
              Spot skills worth verifying, then use project evidence to prove them.
            </p>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        {meta && (
          <div className="glass-panel flex flex-wrap items-center gap-3 rounded-2xl border border-border/70 p-4 sm:p-5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-soft text-primary">
              <FileText className="h-4 w-4" />
            </span>
            <div className="text-sm">
              <p className="font-medium">{meta.fileName}</p>
              <p className="text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {meta.sizeKb} KB · {meta.skillCount}
                </span>{" "}
                claimed skills · uploaded {new Date(meta.uploadedAt).toLocaleDateString()}
              </p>
            </div>
            <Button variant="outline" size="sm" className="ml-auto rounded-full" onClick={remove}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Delete resume
            </Button>
          </div>
        )}

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.48fr)]">
          <ResumeSkillExtraction onConfirmed={refresh} onExtractedSkillsChange={setPreviewSkills} />
          <aside className="glass-card rounded-2xl border p-5 sm:p-6">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Live readiness preview
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-xs text-muted-foreground">Claimed skills</p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums">
                  {preview.length}
                </p>
              </div>
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-xs text-muted-foreground">Verified by resume</p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums">0</p>
              </div>
            </div>
            <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              Resume skills stay claimed until you attach evidence and complete verification.
            </p>
            <div className="mt-5 border-t border-border/60 pt-4">
              <p className="text-sm font-semibold">Extracted claims</p>
              {preview.length ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {preview.slice(0, 10).map((skill) => (
                    <li
                      key={skill.name}
                      className="rounded-full border border-border bg-background px-3 py-1 text-xs"
                    >
                      {skill.name}
                    </li>
                  ))}
                  {preview.length > 10 && (
                    <li className="px-2 py-1 text-xs text-muted-foreground">
                      +{preview.length - 10} more
                    </li>
                  )}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  Add a resume to see its extracted skills here.
                </p>
              )}
            </div>
          </aside>
        </div>

        <div>
          <SkillInventory skills={skills} />
        </div>

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / evidence before confidence
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Turn extracted skills into verified proof.
              </h2>
              <p className="portal-secondary mt-2">
                A claim is a starting point. Attach work and complete a skill assessment.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/verify" search={{ skill: undefined }}>
                Verify a skill <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
