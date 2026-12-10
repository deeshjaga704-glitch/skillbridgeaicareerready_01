import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, CheckCircle2, Github, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  addGitHubProofEvidence,
  getStudent,
  type GitHubProofRepository,
} from "@/lib/skillbridge-store";
import { githubProofStatusLabel } from "@/lib/skillbridge-evidence";
import { importGitHubProof } from "@/lib/github-proof.functions";
import { persistGitHubProofRecords } from "@/lib/supabase/profile";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { VerificationRecord } from "@/lib/skillbridge-store";

type GitHubProofScanResult = {
  query: string;
  repositories: GitHubProofRepository[];
};

type GitHubProofImporterProps = {
  compact?: boolean;
  onImported?: (records: VerificationRecord[]) => void;
};

function messageFromError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Could not import GitHub repository proof. Please try again.";
}

function mergeImportedSkills(skills: ReturnType<typeof addGitHubProofEvidence>["skills"]) {
  const merged = new Map<string, (typeof skills)[number]>();
  for (const skill of skills) {
    const key = skill.name.trim().toLowerCase();
    const previous = merged.get(key);
    if (
      !previous ||
      skill.status === "verified" ||
      (skill.status === "in-review" && previous.status !== "verified")
    ) {
      merged.set(key, {
        ...previous,
        ...skill,
        evidenceCount: Math.max(previous?.evidenceCount ?? 0, skill.evidenceCount ?? 0),
        proficiency: Math.max(previous?.proficiency ?? 0, skill.proficiency ?? 0),
      });
    }
  }
  return [...merged.values()];
}

export function GitHubProofImporter({ compact = false, onImported }: GitHubProofImporterProps) {
  const scanRepositories = useServerFn(importGitHubProof);
  const [query, setQuery] = useState("");
  const [repositories, setRepositories] = useState<GitHubProofRepository[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hasScanned, setHasScanned] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function scan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setRepositories([]);
    setSelected(new Set());
    setHasScanned(false);
    setScanning(true);
    try {
      const result = await unwrapServerFnResponse(
        scanRepositories({ data: { query: query.trim() } }),
      );
      if (isRateLimitPayload(result)) throw new Error(result.error);
      const payload = result as GitHubProofScanResult;
      if (!Array.isArray(payload.repositories)) {
        throw new Error("GitHub returned an invalid repository list.");
      }
      setRepositories(payload.repositories);
      setHasScanned(true);
    } catch (scanError) {
      setError(messageFromError(scanError));
    } finally {
      setScanning(false);
    }
  }

  async function importSelected() {
    const selectedRepositories = repositories.filter((repository) =>
      selected.has(repository.fullName.toLowerCase()),
    );
    if (!selectedRepositories.length) return;

    setError(null);
    setNotice(null);
    setImporting(true);
    try {
      const batches = selectedRepositories.map((repository) =>
        addGitHubProofEvidence(repository, getStudent()?.name || "SkillBridge student"),
      );
      const records = batches.flatMap((batch) => batch.records);
      const skills = mergeImportedSkills(batches.flatMap((batch) => batch.skills));
      onImported?.(records);
      const synced = await persistGitHubProofRecords(records, skills);

      const newRecordCount = batches.reduce((sum, batch) => sum + batch.addedRecordCount, 0);
      if (!synced) {
        const localNotice = "Proof was saved on this device. Sign in to sync it to your account.";
        setNotice(localNotice);
        toast.info(localNotice);
      } else if (newRecordCount === 0) {
        const duplicateNotice = "These repository proofs are already in your evidence ledger.";
        setNotice(duplicateNotice);
        toast.info(duplicateNotice);
      } else {
        const successNotice = `Saved ${newRecordCount} GitHub proof record${newRecordCount === 1 ? "" : "s"} to your profile.`;
        setNotice(successNotice);
        toast.success(successNotice);
      }
    } catch (importError) {
      console.error("Could not persist imported GitHub proof.", importError);
      const syncNotice = `Proof was saved locally, but cloud sync failed: ${messageFromError(importError)}`;
      setNotice(syncNotice);
      toast.error(syncNotice);
    } finally {
      setImporting(false);
    }
  }

  function toggleRepository(fullName: string) {
    const key = fullName.toLowerCase();
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <section
      aria-label="Import proof from GitHub"
      className={`glass-panel rounded-2xl border border-border/70 p-4 sm:p-5 ${compact ? "space-y-3" : "space-y-5"}`}
    >
      <div className="flex items-start gap-3">
        <span className="rounded-xl border border-border/70 bg-background/70 p-2 text-primary">
          <Github aria-hidden="true" className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-display text-lg font-bold">Import from GitHub</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Scan public repositories for language and recent commit evidence. Short histories stay
            marked In review.
          </p>
        </div>
      </div>

      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void scan(event)}>
        <label
          className="sr-only"
          htmlFor={compact ? "github-proof-quick-query" : "github-proof-query"}
        >
          GitHub username or repository URL
        </label>
        <Input
          id={compact ? "github-proof-quick-query" : "github-proof-query"}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="GitHub username or https://github.com/owner/repo"
          autoComplete="url"
          className="min-w-0 flex-1 rounded-xl"
        />
        <Button type="submit" className="rounded-xl" disabled={scanning || !query.trim()}>
          {scanning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {scanning ? "Scanning..." : "Scan Repositories"}
        </Button>
      </form>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-primary/10 p-3 text-sm">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          {notice}
        </p>
      ) : null}

      {!scanning && hasScanned && repositories.length === 0 && !error ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          No public non-fork repositories were found for this query.
        </p>
      ) : null}

      {repositories.length > 0 ? (
        <div className="space-y-3">
          <ul className="space-y-3">
            {repositories.map((repository) => {
              const key = repository.fullName.toLowerCase();
              return (
                <li
                  key={key}
                  className="rounded-xl border border-border/70 bg-background/50 p-3 sm:p-4"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${repository.fullName}`}
                      checked={selected.has(key)}
                      onChange={() => toggleRepository(repository.fullName)}
                      className="mt-1 h-4 w-4 accent-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={repository.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-primary hover:underline"
                        >
                          {repository.fullName}
                        </a>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            repository.proofStatus === "verified"
                              ? "bg-success/15 text-success"
                              : "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                          }`}
                        >
                          {githubProofStatusLabel(repository.proofStatus)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Confidence {repository.confidenceScore}%
                        </span>
                      </div>
                      {repository.description ? (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {repository.description}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {repository.detectedLanguages.map((language) => (
                          <span
                            key={language}
                            className="rounded-full border border-border px-2 py-0.5 text-[11px]"
                          >
                            {language}
                          </span>
                        ))}
                        {repository.techStack.map((technology) => (
                          <span
                            key={technology}
                            className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
                          >
                            {technology}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {repository.recentCommitCount} recent commits · {repository.activeDays}{" "}
                        active days ·{" "}
                        {repository.latestCommitMessage
                          ? `Latest: ${repository.latestCommitMessage}`
                          : "No recent commit message"}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            className="w-full rounded-xl sm:w-auto"
            onClick={() => void importSelected()}
            disabled={selected.size === 0 || importing}
          >
            {importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {importing ? "Saving proof..." : "Import Selected as Verified Proof"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
