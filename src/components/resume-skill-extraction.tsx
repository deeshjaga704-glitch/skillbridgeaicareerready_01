import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Upload,
  FileText,
  Loader2,
  X,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Circle,
  Info,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { requirementsForRole } from "@/lib/skillbridge-roles";
import {
  extractResumeSkills,
  type ExtractedSkill,
  type ResumeExtraction,
} from "@/lib/resume-extract.functions";
import {
  decodeResumeText,
  extractResumeSkillsFromText,
  getResumeFallbackNotice,
} from "@/lib/resume-local-fallback";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";
import { saveResumeMeta, pushActivity, type SkillCategory } from "@/lib/skillbridge-store";
import { saveAuthenticatedClaimedSkills } from "@/lib/supabase/profile";

const CATEGORY_LABEL: Record<SkillCategory, string> = {
  technical: "Technical skills",
  concept: "Concepts",
  tool: "Tools & platforms",
  project: "Project skills",
};
const ORDER: SkillCategory[] = ["technical", "concept", "tool", "project"];

const ACCEPT = ".pdf,.docx,.txt,.md";
const MAX_RESUME_TEXT_LENGTH = 6_000;
const MAX_SCANNED_PDF_BYTES = 3_000_000;

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

function normalizeResumeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_RESUME_TEXT_LENGTH);
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 8_192;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function ResumeSkillExtraction({
  onConfirmed,
  onExtractedSkillsChange,
  className,
}: {
  onConfirmed?: (count: number, fileName: string) => void;
  onExtractedSkillsChange?: (skills: ExtractedSkill[]) => void;
  className?: string;
}) {
  const extract = useServerFn(extractResumeSkills);
  const inputRef = useRef<HTMLInputElement>(null);
  const [inputMode, setInputMode] = useState<"upload" | "paste">("upload");
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ResumeExtraction | null>(null);
  const [skills, setSkills] = useState<ExtractedSkill[]>([]);
  const [newSkill, setNewSkill] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) {
      toast.error("That file is over 8MB — try a smaller export.");
      return;
    }
    setInputMode("upload");
    setFile(f);
    setResult(null);
    setConfirmed(false);
  };

  const analyse = async () => {
    const sourceFile =
      inputMode === "paste"
        ? new File([pastedText.trim()], "pasted-resume.txt", { type: "text/plain" })
        : file;
    if (!sourceFile) return;
    setFile(sourceFile);
    setLoading(true);
    let localResult: ResumeExtraction | null = null;
    try {
      const sourceMimeType = sourceFile.type || "application/octet-stream";
      let sourceData: string | undefined;
      let extractedText = pastedText;
      if (inputMode !== "paste") {
        sourceData = await readAsBase64(sourceFile);
        extractedText = decodeResumeText(sourceFile.name, sourceMimeType, sourceData);
      }
      const normalizedText = normalizeResumeText(extractedText);
      const isPdf =
        sourceMimeType.toLowerCase().includes("pdf") ||
        sourceFile.name.toLowerCase().endsWith(".pdf");
      const useInlinePdf = isPdf && !normalizedText;
      if (useInlinePdf && sourceFile.size > MAX_SCANNED_PDF_BYTES) {
        throw new Error(
          "This scanned PDF is too large to send safely. Try a smaller PDF or paste selectable resume text.",
        );
      }
      if (!normalizedText && !useInlinePdf) {
        throw new Error(
          "We couldn't extract readable text from this file. Try a text-based PDF, a valid DOCX, or paste the resume text.",
        );
      }
      if (normalizedText) {
        localResult = extractResumeSkillsFromText(normalizedText);
        setResult(localResult);
        setSkills(localResult.skills);
        onExtractedSkillsChange?.(localResult.skills);
      }
      const requestData = useInlinePdf
        ? {
            fileName: sourceFile.name,
            mimeType: sourceMimeType,
            data: sourceData ?? "",
          }
        : {
            fileName: /\.(?:pdf|docx)$/i.test(sourceFile.name) ? "resume.txt" : sourceFile.name,
            mimeType: "text/plain",
            data: encodeUtf8Base64(normalizedText),
          };
      const res = await unwrapServerFnResponse(
        await extract({
          data: requestData,
        }),
      );
      if (isRateLimitPayload(res)) {
        if (localResult) {
          setResult({ ...localResult, notice: res.error });
        } else {
          toast.error(res.error);
        }
        return;
      }
      const mergedResult = localResult
        ? {
            ...localResult,
            skills: res.analysisSource === "ai" ? res.skills : localResult.skills,
            roles: res.analysisSource === "ai" ? res.roles : localResult.roles,
            analysisSource: res.analysisSource ?? "local",
            ...(res.notice ? { notice: res.notice } : {}),
          }
        : res;
      setResult(mergedResult);
      setSkills(mergedResult.skills);
      onExtractedSkillsChange?.(mergedResult.skills);
      if (!mergedResult.skills.length)
        toast.info("We couldn't find clear skills — add them manually below.");
    } catch (err) {
      if (localResult) {
        setResult({
          ...localResult,
          analysisSource: "local",
          notice: getResumeFallbackNotice(err),
        });
        setSkills(localResult.skills);
      } else {
        toast.error("Resume analysis failed", {
          description: err instanceof Error ? err.message : "Please try again.",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const confirm = async () => {
    if (!file || saving || confirmed) return;
    setSaving(true);
    try {
      const { addedCount } = await saveAuthenticatedClaimedSkills(
        skills.map((skill) => ({ name: skill.name, category: skill.category })),
      );
      saveResumeMeta({
        fileName: file.name,
        sizeKb: Math.round(file.size / 1024),
        uploadedAt: new Date().toISOString(),
        skillCount: skills.length,
        roles: result?.roles,
      });
      pushActivity({
        reason: "Resume imported",
        detail: `${addedCount} skills added as claimed — none verified yet`,
      });
      setSavedCount(addedCount);
      setConfirmed(true);
      toast.success(`Saved ${addedCount} skills to your profile`);
      onConfirmed?.(addedCount, file.name);
    } catch (error) {
      toast.error("Could not save claimed skills", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setFile(null);
    setPastedText("");
    setInputMode("upload");
    setResult(null);
    setSkills([]);
    onExtractedSkillsChange?.([]);
    setConfirmed(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const grouped = ORDER.map((c) => ({
    category: c,
    items: skills.filter((s) => s.category === c),
  })).filter((g) => g.items.length);
  const suggestedRole = result?.roles[0]?.role;
  const roleRequirements = suggestedRole ? requirementsForRole(suggestedRole) : [];
  const extractedSkillNames = new Set(skills.map((skill) => skill.name.toLowerCase()));
  const matchedRoleSkills = roleRequirements.filter((requirement) =>
    extractedSkillNames.has(requirement.skill.toLowerCase()),
  );
  const missingRoleSkills = roleRequirements.filter(
    (requirement) => !extractedSkillNames.has(requirement.skill.toLowerCase()),
  );

  return (
    <div className={cn("space-y-5", className)}>
      <header className="space-y-1">
        <h2 className="font-display text-xl font-bold tracking-tight">
          Start with what you already have
        </h2>
        <p className="text-sm text-muted-foreground">
          Upload a file or paste text. Skills are added as claims for you to review.
        </p>
      </header>

      {!result && (
        <section className="glass-card space-y-4 rounded-2xl border p-5 sm:p-6">
          <div role="group" aria-label="Resume input method" className="flex flex-wrap gap-2">
            <Button
              type="button"
              aria-pressed={inputMode === "upload"}
              variant={inputMode === "upload" ? "default" : "outline"}
              className="rounded-full"
              disabled={loading}
              onClick={() => {
                setInputMode("upload");
                setFile(null);
                setPastedText("");
                setResult(null);
                setConfirmed(false);
              }}
            >
              <Upload className="mr-1.5 h-4 w-4" /> Upload file
            </Button>
            <Button
              type="button"
              aria-pressed={inputMode === "paste"}
              variant={inputMode === "paste" ? "default" : "outline"}
              className="rounded-full"
              disabled={loading}
              onClick={() => {
                setInputMode("paste");
                setFile(null);
                setResult(null);
                setConfirmed(false);
              }}
            >
              <FileText className="mr-1.5 h-4 w-4" /> Paste text
            </Button>
          </div>

          {inputMode === "upload" ? (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                pick(event.dataTransfer.files?.[0]);
              }}
              className={cn(
                "rounded-xl border-2 border-dashed bg-muted/30 p-5 text-center transition-colors sm:p-6",
                dragging ? "border-primary bg-primary-soft/50" : "border-border",
              )}
            >
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-primary-soft text-primary">
                {loading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Upload className="h-5 w-5" />
                )}
              </span>
              <p className="mt-3 text-sm font-medium">
                {loading
                  ? "Preparing your resume and extracting skills with AI…"
                  : file
                    ? file.name
                    : "Drop a resume here or choose a file"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                PDF, DOCX, TXT, or Markdown · up to 8 MB
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  disabled={loading}
                  onClick={() => inputRef.current?.click()}
                >
                  <FileText className="mr-1.5 h-4 w-4" /> Choose file
                </Button>
                <Button
                  type="button"
                  className="rounded-full"
                  disabled={!file || loading}
                  onClick={analyse}
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Analysing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-1.5 h-4 w-4" /> Analyse resume
                    </>
                  )}
                </Button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                className="hidden"
                onChange={(event) => pick(event.target.files?.[0])}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <label htmlFor="resume-paste" className="text-sm font-medium">
                Resume text
              </label>
              <Textarea
                id="resume-paste"
                aria-label="Paste resume text"
                value={pastedText}
                onChange={(event) => setPastedText(event.target.value)}
                placeholder="Paste the text from your resume here..."
                maxLength={40000}
                rows={9}
                className="glass-panel rounded-xl border border-border/60"
                disabled={loading}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Paste at least 30 characters. Your text is processed like an uploaded text resume.
                </p>
                <Button
                  type="button"
                  className="rounded-full"
                  disabled={pastedText.trim().length < 30 || loading}
                  onClick={analyse}
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Analysing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-1.5 h-4 w-4" /> Analyse pasted text
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Review */}
      {result && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl border border-border/60 p-4 text-sm">
            <p className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <span className="font-semibold">
                  Your resume tells us what you claim to know. Your evidence proves what you can do.
                </span>{" "}
                Everything below enters as <strong>Claimed</strong> — nothing is verified by AI
                alone.
              </span>
            </p>
          </div>

          {loading && !result.notice && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-muted-foreground"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              Extracting skills with AI…
            </p>
          )}

          {result.notice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-muted-foreground"
            >
              <p className="min-w-0 flex-1">{result.notice}</p>
              <Button
                type="button"
                variant="outline"
                className="shrink-0 rounded-full"
                disabled={loading}
                onClick={() => void analyse()}
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Retrying…
                  </>
                ) : (
                  "Retry AI Scan"
                )}
              </Button>
            </div>
          )}

          {(result.summary ||
            result.experience?.length ||
            result.education?.length ||
            result.projects?.length) && (
            <section
              aria-label="Extracted resume details"
              className="glass-panel space-y-4 rounded-2xl border p-4 sm:p-5"
            >
              {result.summary && (
                <div>
                  <h3 className="font-display text-sm font-bold">Summary</h3>
                  <p className="mt-1 whitespace-pre-line text-sm leading-6 text-muted-foreground">
                    {result.summary}
                  </p>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {!!result.experience?.length && (
                  <div>
                    <h3 className="font-display text-sm font-bold">Experience</h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                      {result.experience.map((entry, index) => (
                        <li key={`${index}-${entry}`}>{entry}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {!!result.education?.length && (
                  <div>
                    <h3 className="font-display text-sm font-bold">Education</h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                      {result.education.map((entry, index) => (
                        <li key={`${index}-${entry}`}>{entry}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              {!!result.projects?.length && (
                <div>
                  <h3 className="font-display text-sm font-bold">Projects</h3>
                  <ul className="mt-2 space-y-2">
                    {result.projects.map((project, index) => (
                      <li
                        key={`${index}-${project.title}`}
                        className="rounded-xl border border-border/70 bg-background/50 px-3 py-2"
                      >
                        <p className="text-sm font-medium">{project.title}</p>
                        {!!project.technologies.length && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {project.technologies.join(" · ")}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]">
            <section className="glass-card rounded-2xl border p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold">Detected skills</h3>
                <span className="text-xs text-muted-foreground">
                  {skills.length} skills · editable
                </span>
              </div>

              {grouped.length === 0 && (
                <p className="mt-4 text-sm text-muted-foreground">
                  No skills detected yet — add them manually below.
                </p>
              )}

              <div className="mt-4 space-y-5">
                {grouped.map((g) => (
                  <div key={g.category}>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {CATEGORY_LABEL[g.category]}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {g.items.map((s) => (
                        <span
                          key={s.name}
                          title={s.evidenceHint}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-sm"
                        >
                          {s.name}
                          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            <Circle className="h-2.5 w-2.5" /> Claimed
                          </span>
                          {!confirmed && (
                            <button
                              type="button"
                              aria-label={`Remove ${s.name}`}
                              onClick={() => {
                                const next = skills.filter((x) => x.name !== s.name);
                                setSkills(next);
                                onExtractedSkillsChange?.(next);
                              }}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {!confirmed && (
                <div className="mt-6 flex flex-wrap gap-2">
                  <Input
                    value={newSkill}
                    onChange={(event) => setNewSkill(event.target.value)}
                    placeholder="Add a skill (e.g. Kubernetes)"
                    maxLength={60}
                    className="max-w-xs"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        const name = newSkill.trim();
                        if (!name) return;
                        if (skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase()))
                          return;
                        const next: ExtractedSkill[] = [
                          ...skills,
                          { name, category: "technical", evidenceHint: "Added by you" },
                        ];
                        setSkills(next);
                        onExtractedSkillsChange?.(next);
                        setNewSkill("");
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => {
                      const name = newSkill.trim();
                      if (!name) return;
                      if (skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase())) {
                        toast.info("That skill is already in the list.");
                        return;
                      }
                      const next: ExtractedSkill[] = [
                        ...skills,
                        { name, category: "technical", evidenceHint: "Added by you" },
                      ];
                      setSkills(next);
                      onExtractedSkillsChange?.(next);
                      setNewSkill("");
                    }}
                  >
                    <Plus className="mr-1 h-4 w-4" /> Add
                  </Button>
                </div>
              )}
            </section>

            <section className="glass-card rounded-2xl border p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-bold">Role fit signals</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Compared with your strongest suggested path.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  <Info className="h-3 w-3" /> Estimates
                </span>
              </div>

              {result.roles.length > 0 ? (
                <ul className="mt-4 space-y-3">
                  {result.roles.slice(0, 3).map((role) => (
                    <li key={role.role} className="border-b border-border/60 pb-3 last:border-0">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium">{role.role}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {role.match}% match
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full gradient-brand"
                          style={{ width: `${role.match}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{role.why}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  No career path suggestions were returned for this resume.
                </p>
              )}

              {suggestedRole && roleRequirements.length > 0 && (
                <div className="mt-4 border-t border-border/60 pt-4">
                  <p className="text-sm font-semibold">Not mentioned for {suggestedRole}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    These requirements were not found in the resume; they are prompts to review, not
                    claims about your ability.
                  </p>
                  <ul className="mt-3 space-y-2">
                    {missingRoleSkills.slice(0, 4).map((requirement) => (
                      <li
                        key={requirement.skill}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span>{requirement.skill}</span>
                        <span className="text-xs text-muted-foreground">Not mentioned</span>
                      </li>
                    ))}
                    {matchedRoleSkills.length > 0 && (
                      <li className="text-xs text-success">
                        {matchedRoleSkills.length} role skill
                        {matchedRoleSkills.length === 1 ? "" : "s"} found in the resume
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <div className="mt-5 flex flex-wrap gap-2 border-t border-border/60 pt-4">
                <Link
                  to="/skills"
                  className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  Review role gaps
                </Link>
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
                <Link
                  to="/projects"
                  className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  Build proof
                </Link>
              </div>
            </section>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="ghost" className="rounded-full" onClick={reset}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Discard &amp; upload another
            </Button>
            <Button
              type="button"
              className="rounded-full"
              disabled={confirmed || saving || !skills.length}
              onClick={confirm}
            >
              {saving
                ? "Saving claimed skills…"
                : confirmed
                  ? "Saved to your skill inventory"
                  : `Save ${skills.length} to Claimed Skills`}
            </Button>
          </div>
          {confirmed && (
            <p role="status" className="text-sm text-muted-foreground">
              Saved {savedCount} skills to your profile.{" "}
              <Link to="/dashboard" className="font-medium text-primary underline">
                View dashboard
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
