import {
  getVerificationIntegrityStatus,
  getVerificationTabSwitchCount,
  getVerificationTotalAwaySeconds,
  type VerificationRecord,
} from "@/lib/skillbridge-store";

export function VerificationIntegrityBadge({ record }: { record: VerificationRecord }) {
  const status = getVerificationIntegrityStatus(record);
  const tabSwitchCount = getVerificationTabSwitchCount(record);
  const awaySeconds = getVerificationTotalAwaySeconds(record);
  const label =
    status === "verified_clean"
      ? "Clean Session • 0 Tab Switches"
      : status === "focus_warning"
        ? `${tabSwitchCount} Focus Warning${tabSwitchCount === 1 ? "" : "s"}`
        : `Flagged • ${tabSwitchCount} Tab Switches`;
  const tone =
    status === "verified_clean"
      ? "border-success/30 bg-success/10 text-success"
      : status === "focus_warning"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
        : "border-destructive/30 bg-destructive/10 text-destructive";
  const originality = record.analysis?.originality;
  const originalityLabel = originality
    ? originality.originalityVerdict === "authentic"
      ? "Verified Human Authorship"
      : originality.originalityVerdict === "mixed_signals"
        ? "Review Signals"
        : "AI-Pattern Flagged"
    : null;
  const originalityTone =
    originality?.originalityVerdict === "authentic"
      ? "border-success/30 bg-success/10 text-success"
      : originality?.originalityVerdict === "mixed_signals"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
        : "border-destructive/30 bg-destructive/10 text-destructive";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-label={`${label}; total away ${awaySeconds} seconds`}
          className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold ${tone}`}
          title={`Total time away from the assessment: ${awaySeconds} seconds`}
        >
          {label}
        </span>
        {originalityLabel && originality && (
          <span
            aria-label={`${originalityLabel}; heuristic AI-likelihood score ${originality.aiLikelihoodScore} out of 100`}
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold ${originalityTone}`}
            title="Deterministic authorship heuristics are review signals, not proof of AI use."
          >
            {originalityLabel}
          </span>
        )}
      </div>
      {originality?.signals.length ? (
        <p className="text-xs text-muted-foreground">
          Originality signals: {originality.signals.join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
