import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Link2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import type { Student, VerificationRecord } from "@/lib/skillbridge-store";
import {
  cacheLocalPublicPassportContext,
  getOrCreateLocalPublicPassportSlug,
  getVerificationDepthTier,
} from "@/lib/skillbridge-store";
import { getOrCreatePublicPassportSlug } from "@/lib/supabase/profile";

type ProofPassportShareModalProps = {
  student: Student | null;
  record: VerificationRecord | null;
  records?: VerificationRecord[];
  triggerLabel?: string;
  onSlugReady?: (slug: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
};

function escapeXml(value: string) {
  return value.replace(/[<>&'"]/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "'": "&apos;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });
}

function milestoneCardSvg(
  studentName: string,
  role: string,
  record: VerificationRecord | null,
  passportUrl: string,
  originalityScore: number | null,
) {
  const skill = record?.skillName ?? "Verified skill portfolio";
  const depth = record ? getVerificationDepthTier(record) : "Proof passport";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="title description">
  <title id="title">${escapeXml(studentName)}'s SkillBridge milestone</title>
  <desc id="description">${escapeXml(skill)} — ${escapeXml(depth)}</desc>
  <defs><linearGradient id="glow" x1="0" x2="1"><stop stop-color="#22D3EE"/><stop offset="1" stop-color="#2563EB"/></linearGradient></defs>
  <rect width="1200" height="630" rx="40" fill="#070D1F"/>
  <circle cx="1020" cy="80" r="260" fill="#0E7490" opacity=".18"/>
  <path d="M70 110h82" stroke="url(#glow)" stroke-width="8" stroke-linecap="round"/>
  <text x="70" y="185" fill="#67E8F9" font-family="Arial,sans-serif" font-size="24" font-weight="700" letter-spacing="5">SKILLBRIDGE • VERIFIED PROOF</text>
  <text x="70" y="290" fill="#F8FAFC" font-family="Arial,sans-serif" font-size="58" font-weight="700">${escapeXml(studentName)}</text>
  <text x="70" y="345" fill="#CBD5E1" font-family="Arial,sans-serif" font-size="28">${escapeXml(role || "Career-ready professional")}</text>
  <rect x="70" y="395" width="1060" height="112" rx="24" fill="#0F172A" stroke="#164E63"/>
  <text x="102" y="445" fill="#E2E8F0" font-family="Arial,sans-serif" font-size="27" font-weight="700">${escapeXml(skill)}</text>
  <text x="102" y="482" fill="#67E8F9" font-family="Arial,sans-serif" font-size="20">${escapeXml(depth)}</text>
  <text x="102" y="520" fill="#CBD5E1" font-family="Arial,sans-serif" font-size="18">${escapeXml(originalityScore === null ? "Originality score: not assessed" : `Originality score: ${originalityScore}%`)}</text>
  <text x="70" y="565" fill="#94A3B8" font-family="Arial,sans-serif" font-size="18">${escapeXml(passportUrl)}</text>
  <text x="70" y="605" fill="#67E8F9" font-family="Arial,sans-serif" font-size="16" font-weight="700">Verified by SkillBridgeAI</text>
</svg>`;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyToClipboard(text: string, successMessage: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(successMessage);
  } catch {
    toast.error("Clipboard access is unavailable. Select and copy the text instead.");
  }
}

export function ProofPassportShareModal({
  student,
  record,
  records,
  triggerLabel = "Share Badge",
  onSlugReady,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: ProofPassportShareModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const [slug, setSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const passportUrl = useMemo(
    () => (slug && typeof window !== "undefined" ? `${window.location.origin}/p/${slug}` : ""),
    [slug],
  );
  const studentName = student?.name || "SkillBridge student";
  const targetRole = student?.targetRole || "career-ready professional";
  const originalityScore = record?.analysis?.originality
    ? Math.max(0, Math.min(100, Math.round(100 - record.analysis.originality.aiLikelihoodScore)))
    : null;
  const milestoneText = record
    ? `I earned ${getVerificationDepthTier(record)} for ${record.skillName} with SkillBridge AI.${originalityScore === null ? "" : ` Originality score: ${originalityScore}%.`} My proof is documented in a shareable passport: ${passportUrl}\n\nVerified by SkillBridgeAI`
    : `Explore my SkillBridge AI proof passport for evidence-backed career skills: ${passportUrl}\n\nVerified by SkillBridgeAI`;
  const badgeMarkdown = record
    ? `[![SkillBridge ${record.skillName} proof](https://img.shields.io/badge/SkillBridge-${encodeURIComponent(record.skillName)}-Verified-0EA5E9?style=for-the-badge)](${passportUrl})`
    : `[SkillBridge AI Proof Passport](${passportUrl})`;

  const handleOpenChange = (nextOpen: boolean) => {
    setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  useEffect(() => {
    if (!open || slug || loading) return;
    const passportRecords = records ?? (record ? [record] : []);
    try {
      cacheLocalPublicPassportContext(student, passportRecords);
    } catch (cause) {
      console.warn("Could not cache local proof passport details.", cause);
    }

    let localSlug: string;
    try {
      localSlug = getOrCreateLocalPublicPassportSlug(
        studentName,
        student?.email || student?.createdAt || "",
      );
    } catch (cause) {
      console.warn("Could not create a local proof passport link.", cause);
      setError("The passport link could not be created.");
      return;
    }

    const currentRequestId = ++requestId.current;
    setSlug(localSlug);
    onSlugReady?.(localSlug);
    setLoading(true);
    setError(null);
    void getOrCreatePublicPassportSlug({ student, records: passportRecords })
      .then((nextSlug) => {
        if (requestId.current === currentRequestId) {
          setSlug(nextSlug);
          onSlugReady?.(nextSlug);
        }
      })
      .catch((cause) => {
        if (requestId.current === currentRequestId) {
          setError(
            cause instanceof Error ? cause.message : "The passport link could not be created.",
          );
        }
      })
      .finally(() => {
        if (requestId.current === currentRequestId) setLoading(false);
      });
  }, [loading, onSlugReady, open, record, records, slug, student, studentName]);

  useEffect(
    () => () => {
      requestId.current += 1;
    },
    [],
  );

  const exportSvg = () => {
    if (!passportUrl) return;
    const svg = milestoneCardSvg(studentName, targetRole, record, passportUrl, originalityScore);
    downloadBlob(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
      "skillbridge-milestone.svg",
    );
  };

  const exportPng = async () => {
    if (!passportUrl) return;
    const svg = milestoneCardSvg(studentName, targetRole, record, passportUrl, originalityScore);
    const objectUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("The milestone card image could not be rendered."));
        image.src = objectUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 630;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PNG export is not supported in this browser.");
      context.drawImage(image, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) =>
          result
            ? resolve(result)
            : reject(new Error("The milestone card PNG could not be created.")),
        );
      });
      downloadBlob(blob, "skillbridge-milestone.png");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "PNG export failed.");
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className="rounded-full">
            <Share2 className="mr-1.5 h-4 w-4" />
            {triggerLabel}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="glass-card max-h-[92vh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-3xl border p-5 shadow-2xl sm:p-7">
        <DialogHeader className="flex flex-row items-start justify-between gap-4 space-y-0 text-left">
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">
              Public proof passport
            </p>
            <DialogTitle className="mt-1 font-display text-2xl font-bold">
              Share evidence with context
            </DialogTitle>
            <DialogDescription className="mt-2 text-sm text-muted-foreground">
              Anyone with the link can see your name, target role, and verified proof summaries.
            </DialogDescription>
          </div>
        </DialogHeader>

        {loading && (
          <p role="status" className="mt-5 text-sm text-muted-foreground">
            Preparing your secure share link…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-5 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        {passportUrl && (
          <div className="mt-5 space-y-5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                aria-label="Public passport URL"
                readOnly
                value={passportUrl}
                className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
              <Button
                type="button"
                className="shrink-0 rounded-full"
                onClick={() => void copyToClipboard(passportUrl, "Passport link copied.")}
              >
                <Link2 className="mr-1.5 h-4 w-4" />
                Copy Public Passport Link
              </Button>
            </div>

            <div className="portal-obsidian relative overflow-hidden rounded-2xl border border-slate-700 p-5 sm:p-7">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">
                LinkedIn milestone card preview
              </p>
              <h3 className="mt-4 font-display text-3xl font-bold text-slate-50">{studentName}</h3>
              <p className="mt-1 text-slate-300">{targetRole}</p>
              <div className="mt-5 rounded-xl border border-cyan-900/70 bg-slate-900/80 p-4">
                <p className="font-semibold text-slate-50">
                  {record?.skillName ?? "Verified skill portfolio"}
                </p>
                <p className="mt-1 text-sm text-cyan-300">
                  {record ? getVerificationDepthTier(record) : "Public proof passport"}
                </p>
                <p className="mt-2 text-xs text-slate-200">
                  Originality score:{" "}
                  {originalityScore === null ? "Not assessed" : `${originalityScore}%`}
                </p>
                <p className="mt-2 font-mono text-[10px] font-semibold tracking-wide text-cyan-300">
                  Verified by SkillBridgeAI
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={exportSvg}
                >
                  <Download className="mr-1.5 h-4 w-4" /> Download SVG
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => void exportPng()}
                >
                  <Download className="mr-1.5 h-4 w-4" /> Download PNG
                </Button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="linkedin-proof-summary" className="text-sm font-semibold">
                  LinkedIn summary
                </label>
                <textarea
                  id="linkedin-proof-summary"
                  readOnly
                  value={milestoneText}
                  rows={4}
                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => void copyToClipboard(milestoneText, "LinkedIn summary copied.")}
                >
                  Copy LinkedIn Post Caption
                </Button>
              </div>
              <div className="space-y-2">
                <label htmlFor="github-proof-badge" className="text-sm font-semibold">
                  GitHub README badge
                </label>
                <textarea
                  id="github-proof-badge"
                  readOnly
                  value={badgeMarkdown}
                  rows={4}
                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => void copyToClipboard(badgeMarkdown, "README badge copied.")}
                >
                  Copy Markdown badge
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
