import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Github,
  Code2,
  Linkedin,
  Trophy,
  RefreshCw,
  Link2,
  Check,
  Info,
  ShieldAlert,
  ArrowRight,
  ArrowDown,
  ChevronDown,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { normalizeGitHubUsername } from "@/lib/github-username";
import {
  loadConnectionsForAuthenticatedUser,
  persistConnectionsForAuthenticatedUser,
  saveConnections,
  pushActivity,
  type Connection,
  type ConnectionId,
} from "@/lib/skillbridge-store";
import { syncGitHubConnection, type GitHubSyncResult } from "@/lib/github-sync.functions";
import { loadOrCreateRoadmap } from "@/lib/supabase/roadmap";

export const Route = createFileRoute("/connections")({
  head: () => ({
    meta: [
      { title: "Connections — SkillBridge AI" },
      {
        name: "description",
        content: "Link GitHub, coding profiles, and LinkedIn to verify your skills.",
      },
    ],
  }),
  component: ConnectionsPage,
});

const ICONS: Record<ConnectionId, React.ComponentType<{ className?: string }>> = {
  github: Github,
  leetcode: Code2,
  hackerrank: Trophy,
  linkedin: Linkedin,
};

const PLACEHOLDERS: Record<ConnectionId, string> = {
  github: "your-github-username",
  leetcode: "your-leetcode-username",
  hackerrank: "your-hackerrank-username",
  linkedin: "https://linkedin.com/in/you",
};

const SOURCE_DETAILS: Record<
  ConnectionId,
  {
    sequence: string;
    trustTier: string;
    category: "Code & Repos" | "Profile & Practice";
    description: string;
    preview: string[];
  }
> = {
  github: {
    sequence: "01",
    trustTier: "Primary Code Proof",
    category: "Code & Repos",
    description: "Public repository activity, commit history, READMEs, and detected skill signals.",
    preview: ["Repository count", "Total stars", "Recent commit activity", "Detected skills"],
  },
  leetcode: {
    sequence: "02",
    trustTier: "Coding Practice",
    category: "Profile & Practice",
    description: "Problem-solving identity, contest activity, and skill-area practice signals.",
    preview: ["Problem-solving profile", "Topic coverage", "Contest history", "Practice cadence"],
  },
  hackerrank: {
    sequence: "03",
    trustTier: "Coding Practice",
    category: "Profile & Practice",
    description: "Certificate and challenge signals that demonstrate structured coding practice.",
    preview: ["Coding certificates", "Challenge domains", "Assessment history", "Skill badges"],
  },
  linkedin: {
    sequence: "04",
    trustTier: "Career Graph",
    category: "Profile & Practice",
    description:
      "Career identity, credential links, and the professional context behind your work.",
    preview: ["Profile identity", "Credential history", "Work experience", "Public URL"],
  },
};

type StatusFilter = "all" | "connected" | "not-connected" | "code" | "practice";

function daysSince(iso?: string) {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
}

function formatGitHubSyncSummary(result: GitHubSyncResult): string {
  const skills = result.detectedSkills.slice(0, 8).map((skill) => skill.name);
  const moreSkills = result.detectedSkills.length - skills.length;
  const skillSummary = skills.length
    ? `${skills.join(", ")}${moreSkills > 0 ? `, and ${moreSkills} more` : ""}`
    : "none detected";

  return `Synced ${result.repositoryCount} public repositories and detected ${result.detectedSkills.length} skills (${result.totalStars} stars; ${result.recentlyPushedRepositoryCount} pushed in the last 90 days): ${skillSummary}.`;
}

function readableSyncError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Could not sync your GitHub account.";
  let serialized = message;

  try {
    JSON.parse(serialized);
  } catch {
    const start = serialized.indexOf("[");
    const end = serialized.lastIndexOf("]");
    if (start >= 0 && end > start) serialized = serialized.slice(start, end + 1);
  }

  try {
    const parsed: unknown = JSON.parse(serialized);
    const issues = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "issues" in parsed
        ? parsed.issues
        : null;
    if (Array.isArray(issues)) {
      const issue = issues.find(
        (value): value is { message: string } =>
          Boolean(value) &&
          typeof value === "object" &&
          "message" in value &&
          typeof value.message === "string",
      );
      if (issue) return issue.message;
    }
  } catch {
    return message;
  }
  return message;
}

function storedGitHubSummary(connection?: Connection): string | null {
  const metadata = connection?.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const summary = metadata["summary"];
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return null;

  const skills = summary["detected_skills"];
  const repositoryCount = summary["repository_count"];
  const totalStars = summary["total_stars"];
  const recentlyPushedRepositoryCount = summary["recently_pushed_repository_count"];
  if (
    typeof repositoryCount !== "number" ||
    typeof totalStars !== "number" ||
    typeof recentlyPushedRepositoryCount !== "number" ||
    !Array.isArray(skills)
  ) {
    return null;
  }

  return formatGitHubSyncSummary({
    username: connection?.handle ?? "",
    repositoryCount,
    totalStars,
    recentlyPushedRepositoryCount,
    latestPushAt: typeof summary["latest_push_at"] === "string" ? summary["latest_push_at"] : null,
    detectedSkills: skills.filter(
      (skill): skill is { name: string; repositoryCount: number } =>
        skill !== null &&
        typeof skill === "object" &&
        !Array.isArray(skill) &&
        typeof skill["name"] === "string" &&
        typeof skill["repositoryCount"] === "number",
    ),
    syncedAt: connection?.lastSyncedAt ?? "",
  });
}

function ConnectionsPage() {
  const [items, setItems] = useState<Connection[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState<ConnectionId | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [githubSyncSummary, setGitHubSyncSummary] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedSource, setExpandedSource] = useState<ConnectionId | null>(null);
  const [activeSource, setActiveSource] = useState<ConnectionId>("github");
  const [revealedSources, setRevealedSources] = useState<ConnectionId[]>([]);
  const [spineProgress, setSpineProgress] = useState(0);
  const timelineRef = useRef<HTMLDivElement>(null);
  const runGitHubSync = useServerFn(syncGitHubConnection);
  const refreshRoadmap = useServerFn(loadOrCreateRoadmap);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const next = await loadConnectionsForAuthenticatedUser();
        if (active) {
          setItems(next);
          setGitHubSyncSummary(
            storedGitHubSummary(next.find((connection) => connection.id === "github")),
          );
          setLoadError(null);
        }
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load connected accounts.",
          );
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  const update = async (id: ConnectionId, next: Connection[]): Promise<boolean> => {
    const previous = items;
    setItems(next);
    setSaving(id);
    try {
      saveConnections(next, false);
      await persistConnectionsForAuthenticatedUser(null, next);
      setLoadError(null);
      try {
        await refreshRoadmap({ data: {} });
      } catch (error) {
        const message =
          error instanceof Error
            ? `Connection saved, but the roadmap could not be refreshed: ${error.message}`
            : "Connection saved, but the roadmap could not be refreshed.";
        setLoadError(message);
        toast.error(message);
      }
      return true;
    } catch (error) {
      setItems(previous);
      const message = error instanceof Error ? error.message : "Could not save this connection.";
      setLoadError(message);
      toast.error(message);
      return false;
    } finally {
      setSaving(null);
    }
  };

  const connect = async (id: ConnectionId) => {
    const handle =
      id === "github" ? normalizeGitHubUsername(drafts[id] ?? "") : (drafts[id] ?? "").trim();
    if (!handle) {
      toast.error("Add a username or URL first");
      return;
    }
    if (id === "github") {
      await syncGitHub(handle);
      return;
    }

    const next = items.map((c) =>
      c.id === id
        ? {
            ...c,
            connected: true,
            handle,
            lastSyncedAt: new Date().toISOString(),
            syncState: "ok" as const,
          }
        : c,
    );
    const saved = await update(id, next);
    if (saved) {
      pushActivity({ reason: `${labelFor(id)} connected`, detail: handle });
      toast.success(`${labelFor(id)} connected`, { description: "Recalculating readiness…" });
    }
  };

  const syncGitHub = async (username: string) => {
    setSyncing("github");
    setLoadError(null);
    try {
      const normalizedUsername = normalizeGitHubUsername(username);
      const result = await runGitHubSync({ data: { username: normalizedUsername } });
      const summary = formatGitHubSyncSummary(result);
      const next = items.map((connection) =>
        connection.id === "github"
          ? {
              ...connection,
              connected: true,
              handle: result.username,
              lastSyncedAt: result.syncedAt,
              syncState: "ok" as const,
              metadata: {
                label: "GitHub",
                summary: {
                  repository_count: result.repositoryCount,
                  total_stars: result.totalStars,
                  recently_pushed_repository_count: result.recentlyPushedRepositoryCount,
                  latest_push_at: result.latestPushAt,
                  detected_skills: result.detectedSkills,
                },
              },
            }
          : connection,
      );
      setItems(next);
      saveConnections(next, false);
      setGitHubSyncSummary(summary);
      pushActivity({ reason: "GitHub sync", detail: summary });
      toast.success("GitHub synced", { description: summary });
    } catch (error) {
      const message = readableSyncError(error);
      setLoadError(message);
      toast.error(message);
    } finally {
      setSyncing(null);
    }
  };

  const sync = async (id: ConnectionId) => {
    if (id === "github") {
      const connection = items.find((item) => item.id === "github");
      if (!connection?.handle) {
        setLoadError("Connect a GitHub username before syncing.");
        return;
      }
      await syncGitHub(connection.handle);
      return;
    }

    setSyncing(id);
    try {
      await new Promise((resolve) => setTimeout(resolve, 900));
      const conn = items.find((c) => c.id === id);
      const shouldFail = conn?.quality === "best-effort" && Math.random() < 0.35;
      const next = items.map((c) =>
        c.id === id
          ? shouldFail
            ? { ...c, syncState: "unavailable" as const }
            : { ...c, lastSyncedAt: new Date().toISOString(), syncState: "ok" as const }
          : c,
      );
      const saved = await update(id, next);
      if (saved && shouldFail) {
        pushActivity({
          reason: `${labelFor(id)} sync failed`,
          detail: "Best-effort source unavailable — score not updated",
        });
        toast.error(`${labelFor(id)} sync unavailable`, {
          description: "We'll keep showing your last known data, labeled as stale.",
        });
      } else if (saved) {
        pushActivity({ reason: `${labelFor(id)} sync`, detail: "Fresh signals pulled" });
        toast.success(`${labelFor(id)} synced`, { description: "Recalculating readiness…" });
      }
    } finally {
      setSyncing(null);
    }
  };

  const disconnect = async (id: ConnectionId) => {
    const next = items.map((c) =>
      c.id === id
        ? {
            ...c,
            connected: false,
            handle: undefined,
            lastSyncedAt: undefined,
            syncState: undefined,
          }
        : c,
    );
    await update(id, next);
  };

  const labelFor = (id: ConnectionId) => items.find((c) => c.id === id)?.label ?? id;
  const connectedCount = items.filter((connection) => connection.connected).length;
  const sourceCount = items.length || Object.keys(ICONS).length;
  const syncSummary = syncing
    ? `${labelFor(syncing)} syncing`
    : `${connectedCount} of ${sourceCount} sources connected`;
  const nextSource = useMemo(
    () =>
      (["github", "leetcode", "hackerrank", "linkedin"] as ConnectionId[])
        .map((id) => items.find((connection) => connection.id === id))
        .find((connection) => connection && !connection.connected),
    [items],
  );
  const coverage = sourceCount ? Math.round((connectedCount / sourceCount) * 100) : 0;
  const visibleItems = useMemo(
    () =>
      (["github", "leetcode", "hackerrank", "linkedin"] as ConnectionId[])
        .map((id) => items.find((connection) => connection.id === id))
        .filter((connection): connection is Connection => Boolean(connection))
        .filter((connection) => {
          if (statusFilter === "connected") return connection.connected;
          if (statusFilter === "not-connected") return !connection.connected;
          if (statusFilter === "code")
            return SOURCE_DETAILS[connection.id].category === "Code & Repos";
          if (statusFilter === "practice")
            return SOURCE_DETAILS[connection.id].category === "Profile & Practice";
          return true;
        }),
    [items, statusFilter],
  );
  const visibleSourceKey = visibleItems.map((connection) => connection.id).join("|");

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      setSpineProgress(1);
      return;
    }

    let frame: number | null = null;
    const updateProgress = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        const bounds = timelineRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const progress = Math.min(
          1,
          Math.max(0, (window.innerHeight * 0.45 - bounds.top) / Math.max(bounds.height, 1)),
        );
        setSpineProgress((current) => (Math.abs(current - progress) < 0.005 ? current : progress));
      });
    };
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    updateProgress();
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [visibleSourceKey]);

  useEffect(() => {
    const sourceIds = visibleItems.map((connection) => connection.id);
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || typeof IntersectionObserver === "undefined") {
      setRevealedSources((current) => [...new Set([...current, ...sourceIds])]);
    }
    if (typeof IntersectionObserver === "undefined") {
      setActiveSource(sourceIds[0] ?? "github");
      return;
    }

    const cards = document.querySelectorAll<HTMLElement>("[data-source-card]");
    if (!cards.length) {
      setRevealedSources((current) => [...new Set([...current, ...sourceIds])]);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.filter((entry) => entry.isIntersecting);
        const newlyRevealed = intersecting
          .map((entry) => entry.target.getAttribute("data-source-card") as ConnectionId | null)
          .filter((id): id is ConnectionId => id !== null);
        if (newlyRevealed.length && !prefersReducedMotion) {
          setRevealedSources((current) => [...new Set([...current, ...newlyRevealed])]);
        }
        const visible = intersecting.sort(
          (left, right) =>
            Math.abs(left.boundingClientRect.top - window.innerHeight * 0.28) -
            Math.abs(right.boundingClientRect.top - window.innerHeight * 0.28),
        )[0];
        const id = visible?.target.getAttribute("data-source-card") as ConnectionId | null;
        if (id) setActiveSource(id);
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: [0, 0.1, 0.35] },
    );
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [statusFilter, visibleItems, visibleSourceKey]);

  const scrollBehavior = (): ScrollBehavior =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const jumpToSource = (id: ConnectionId) => {
    setStatusFilter("all");
    setActiveSource(id);
    window.requestAnimationFrame(() => {
      document.getElementById(`source-${id}`)?.scrollIntoView({
        behavior: scrollBehavior(),
        block: "start",
      });
    });
  };

  return (
    <AppShell>
      <div className="space-y-8 pb-8">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent className="h-36 w-full max-w-4xl opacity-30" />
          <div className="relative z-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="max-w-3xl space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Proof sources • Verified signals
              </p>
              <div>
                <h1 className="editorial-display">Connections</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                  Connect the places where your work lives, then turn those signals into
                  employer-readable proof.
                </p>
              </div>
              <p
                aria-label="Live sync status"
                className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary sm:text-sm"
              >
                {connectedCount} / {sourceCount} sources active
              </p>
            </div>
            <div className="glass-panel flex items-center gap-4 rounded-2xl border p-4 sm:gap-5 sm:p-5">
              <div className="relative grid h-20 w-20 place-items-center rounded-full border border-primary/20 bg-primary/5">
                <div
                  className="absolute inset-1 rounded-full"
                  style={{
                    background: `conic-gradient(#22D3EE ${coverage}%, transparent 0)`,
                    mask: "radial-gradient(circle, transparent 55%, #000 57%)",
                    WebkitMask: "radial-gradient(circle, transparent 55%, #000 57%)",
                  }}
                />
                <span className="relative font-display text-2xl font-extrabold tabular-nums">
                  {coverage}%
                </span>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Source coverage
                </p>
                <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
                  {connectedCount}/{sourceCount}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">live sources connected</p>
              </div>
            </div>
          </div>
        </header>

        <section aria-label="Connection and signal summary" className="grid gap-3 md:grid-cols-3">
          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Connected sources
            </p>
            <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">
              {connectedCount}
              <span className="ml-1 text-base font-semibold text-muted-foreground">
                / {sourceCount}
              </span>
            </p>
            <div
              role="progressbar"
              aria-label="Connected source progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={coverage}
              className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#22D3EE] transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${coverage}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{coverage}% of source coverage</p>
          </article>
          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Next recommended source
            </p>
            <p className="mt-2 line-clamp-2 min-h-12 font-display text-lg font-bold">
              {nextSource?.label ?? "All proof sources connected"}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-3 rounded-full"
              disabled={!nextSource}
              onClick={() => nextSource && jumpToSource(nextSource.id)}
            >
              Jump to next source <ArrowDown className="ml-1 h-3.5 w-3.5" />
            </Button>
          </article>
          <article className="glass-card rounded-2xl border p-4 sm:p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
              Current sync status
            </p>
            <p className="mt-2 font-display text-xl font-bold">{syncSummary}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              GitHub imports live public signals; profile sources remain linked manually where APIs
              are unavailable.
            </p>
          </article>
        </section>

        <section
          aria-label="Filter proof sources"
          className="glass-panel flex flex-wrap items-center gap-2 rounded-2xl border p-3 sm:p-4"
        >
          <span className="mr-1 w-full font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground sm:w-auto">
            Source view
          </span>
          {(
            [
              ["all", `All Sources (${sourceCount})`],
              ["connected", `Connected (${connectedCount})`],
              ["not-connected", `Not Connected (${sourceCount - connectedCount})`],
              ["code", "Code & Repos"],
              ["practice", "Profile & Practice"],
            ] as [StatusFilter, string][]
          ).map(([filter, label]) => (
            <Button
              key={filter}
              type="button"
              size="sm"
              variant={statusFilter === filter ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {label}
            </Button>
          ))}
        </section>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        {loadError && (
          <div
            className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            role="alert"
          >
            {loadError}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div ref={timelineRef} className="relative min-w-0">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute bottom-6 left-3 top-6 z-0 hidden h-[calc(100%-3rem)] w-12 sm:block"
              viewBox="0 0 48 100"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="connections-spine" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#2563EB" />
                  <stop offset=".52" stopColor="#0EA5E9" />
                  <stop offset="1" stopColor="#22D3EE" />
                </linearGradient>
              </defs>
              <path
                d="M24 0 C24 30 24 70 24 100"
                fill="none"
                stroke="rgba(148,163,184,.38)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M24 0 C24 30 24 70 24 100"
                fill="none"
                stroke="url(#connections-spine)"
                strokeWidth="3"
                className="transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
                vectorEffect="non-scaling-stroke"
                pathLength="1"
                strokeDasharray="1"
                strokeDashoffset={1 - spineProgress}
              />
            </svg>
            <div className="space-y-8 sm:pl-12">
              {(["Code & Repos", "Profile & Practice"] as const).map((chapter, chapterIndex) => {
                const chapterItems = visibleItems.filter(
                  (connection) => SOURCE_DETAILS[connection.id].category === chapter,
                );
                if (!chapterItems.length) return null;
                return (
                  <section key={chapter} className="space-y-4">
                    {chapterIndex > 0 && (
                      <div aria-hidden="true" className="editorial-crosshair">
                        <span>+</span>
                        <span>+</span>
                        <span>+</span>
                        <span>+</span>
                      </div>
                    )}
                    <header className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                          Chapter {chapterIndex === 0 ? "01" : "02"} • {chapter}
                        </p>
                        <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">
                          {chapterIndex === 0
                            ? "Code & Problem-Solving Proof"
                            : "Career & Credential Signals"}
                        </h2>
                      </div>
                      <span className="editorial-pill font-mono text-[10px] font-bold uppercase">
                        {chapterItems.filter((item) => item.connected).length}/{chapterItems.length}{" "}
                        connected
                      </span>
                    </header>
                    <div className="space-y-5">
                      {chapterItems.map((c) => {
                        const details = SOURCE_DETAILS[c.id];
                        const Icon = ICONS[c.id];
                        const stale =
                          c.connected && c.syncState !== "ok" && daysSince(c.lastSyncedAt) >= 1;
                        const unavailable = c.syncState === "unavailable";
                        const isRecommended = !c.connected && nextSource?.id === c.id;
                        const expanded = expandedSource === c.id;
                        const sourceIndex = visibleItems.findIndex((source) => source.id === c.id);
                        const revealed = revealedSources.includes(c.id);
                        return (
                          <article
                            key={c.id}
                            id={`source-${c.id}`}
                            data-source-card={c.id}
                            className={`glass-card relative scroll-mt-24 rounded-2xl border p-5 transition-all duration-500 ease-out hover:-translate-y-1 hover:shadow-lg motion-reduce:transform-none motion-reduce:transition-none sm:p-6 ${revealed ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"} motion-reduce:translate-y-0 motion-reduce:opacity-100 ${isRecommended ? "border-cyan-400/70 shadow-[0_0_24px_rgba(34,211,238,.12)]" : ""}`}
                            style={{ transitionDelay: revealed ? `${sourceIndex * 70}ms` : "0ms" }}
                          >
                            <span
                              className={`absolute -left-14 top-7 hidden h-4 w-4 rounded-full border-2 bg-background sm:grid sm:place-items-center ${c.connected ? "border-emerald-400" : isRecommended ? "relative border-cyan-300 after:absolute after:inset-[-5px] after:rounded-full after:border after:border-cyan-300/70 after:shadow-[0_0_10px_rgba(34,211,238,.35)] after:animate-pulse motion-reduce:after:animate-none" : "border-slate-400"}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${c.connected ? "bg-emerald-400" : isRecommended ? "animate-pulse bg-cyan-300" : "bg-slate-400"}`}
                              />
                            </span>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                                  Source {details.sequence}
                                </span>
                                <span className="rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {details.trustTier}
                                </span>
                              </div>
                              {c.connected ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                  <Check className="h-3 w-3" /> Connected
                                </span>
                              ) : isRecommended ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                                  Recommended Next
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">
                                  Available
                                </span>
                              )}
                            </div>
                            <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex min-w-0 items-start gap-3">
                                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
                                  <Icon className="h-5 w-5" />
                                </span>
                                <div>
                                  <h3 className="font-display text-xl font-bold">{c.label}</h3>
                                  <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                                    {details.description}
                                  </p>
                                  {c.connected && c.handle && (
                                    <p className="mt-2 text-xs font-semibold text-foreground">
                                      {c.handle}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="shrink-0">
                                {!c.connected ? (
                                  <div className="space-y-2">
                                    <Label htmlFor={`h-${c.id}`} className="text-xs">
                                      {c.id === "linkedin" ? "Profile URL" : "Username"}
                                    </Label>
                                    <div className="flex gap-2">
                                      <Input
                                        id={`h-${c.id}`}
                                        placeholder={PLACEHOLDERS[c.id]}
                                        value={drafts[c.id] ?? ""}
                                        onChange={(e) =>
                                          setDrafts((d) => ({ ...d, [c.id]: e.target.value }))
                                        }
                                      />
                                      <Button
                                        onClick={() => void connect(c.id)}
                                        className="rounded-full"
                                        disabled={saving === c.id || syncing === c.id}
                                      >
                                        <Link2 className="mr-1 h-4 w-4" />
                                        {syncing === c.id ? "Connecting…" : "Connect"}
                                      </Button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="rounded-full"
                                      onClick={() => void sync(c.id)}
                                      disabled={syncing === c.id || saving === c.id}
                                    >
                                      <RefreshCw
                                        className={`mr-1 h-3.5 w-3.5 ${syncing === c.id ? "animate-spin" : ""}`}
                                      />
                                      {syncing === c.id ? "Syncing…" : "Sync now"}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="rounded-full text-muted-foreground"
                                      onClick={() => void disconnect(c.id)}
                                      disabled={saving === c.id}
                                    >
                                      Disconnect
                                    </Button>
                                  </div>
                                )}
                              </div>
                            </div>
                            {c.note && (
                              <p className="mt-4 flex items-start gap-1.5 text-xs text-muted-foreground">
                                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                {c.note}
                              </p>
                            )}
                            {c.id === "github" && githubSyncSummary && (
                              <div
                                className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs"
                                role="status"
                              >
                                {githubSyncSummary}
                              </div>
                            )}
                            {unavailable && (
                              <div className="mt-3 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
                                <ShieldAlert className="mt-0.5 h-4 w-4 text-warning" />
                                <div>
                                  <div className="font-medium text-warning-foreground">
                                    Last synced {daysSince(c.lastSyncedAt)} day
                                    {daysSince(c.lastSyncedAt) === 1 ? "" : "s"} ago — sync
                                    currently unavailable.
                                  </div>
                                  <div className="text-muted-foreground">
                                    Showing your last known data. This source is not contributing
                                    new signals to your score right now.
                                  </div>
                                </div>
                              </div>
                            )}
                            {stale && !unavailable && (
                              <div className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                                Data may be stale — best-effort sources can lag reality.
                              </div>
                            )}
                            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                              <span className="text-xs text-muted-foreground">
                                {c.connected && c.lastSyncedAt
                                  ? `Last synced ${new Date(c.lastSyncedAt).toLocaleString()}`
                                  : c.connected
                                    ? "Last synced just now"
                                    : "Not connected — preview available"}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="rounded-full"
                                aria-expanded={expanded}
                                aria-controls={`signals-${c.id}`}
                                onClick={() => setExpandedSource(expanded ? null : c.id)}
                              >
                                Review imported signals{" "}
                                <ChevronDown
                                  className={`ml-1 h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
                                />
                              </Button>
                            </div>
                            <div
                              id={`signals-${c.id}`}
                              aria-hidden={!expanded}
                              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${expanded ? "mt-4 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                            >
                              <div className="min-h-0 overflow-hidden">
                                <div className="glass-panel rounded-2xl border p-4">
                                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
                                    {c.connected
                                      ? "Imported signal preview"
                                      : "Signals available after connecting"}
                                  </p>
                                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                    {details.preview.map((signal) => (
                                      <div
                                        key={signal}
                                        className="rounded-xl border border-border/60 bg-background/50 px-3 py-2.5 text-sm"
                                      >
                                        <span className="mr-2 text-primary">•</span>
                                        {signal}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>

          <aside className="lg:sticky lg:top-24 lg:h-fit">
            <div className="glass-card space-y-4 rounded-2xl border p-4 sm:p-5">
              <section aria-label="Signal coverage">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
                  Signal coverage
                </p>
                <div className="mt-3 flex items-center gap-4">
                  <div className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-4 border-primary/20 bg-primary/5 font-display text-2xl font-extrabold tabular-nums">
                    {coverage}%
                  </div>
                  <div>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {connectedCount} / {sourceCount}
                    </p>
                    <p className="text-xs text-muted-foreground">sources connected</p>
                  </div>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#22D3EE]"
                    style={{ width: `${coverage}%` }}
                  />
                </div>
              </section>
              <div aria-hidden="true" className="editorial-crosshair">
                <span>+</span>
                <span>+</span>
                <span>+</span>
                <span>+</span>
              </div>
              <nav aria-label="Proof sources" className="space-y-2">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
                  Source minimap
                </p>
                {(["github", "leetcode", "hackerrank", "linkedin"] as ConnectionId[]).map((id) => {
                  const connection = items.find((item) => item.id === id);
                  const details = SOURCE_DETAILS[id];
                  if (!connection) return null;
                  return (
                    <Button
                      key={id}
                      type="button"
                      variant="ghost"
                      className={`w-full justify-between rounded-xl ${activeSource === id ? "bg-primary/10 text-primary" : ""}`}
                      onClick={() => jumpToSource(id)}
                    >
                      <span className="font-mono text-[10px] font-bold">
                        {details.sequence} {connection.label}
                      </span>
                      <span
                        className={
                          connection.connected
                            ? "text-emerald-600 dark:text-emerald-300"
                            : "text-muted-foreground"
                        }
                      >
                        {connection.connected ? "Connected" : "Available"}
                      </span>
                    </Button>
                  );
                })}
              </nav>
              <div aria-hidden="true" className="editorial-crosshair">
                <span>+</span>
                <span>+</span>
                <span>+</span>
                <span>+</span>
              </div>
              <section className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
                  Why proof sources matter
                </p>
                <h2 className="mt-2 font-display text-lg font-bold">Turn activity into evidence</h2>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  Use linked work and profile signals to find claims worth verifying, then attach
                  the strongest proof to a skill.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  <Button asChild size="sm" className="rounded-full">
                    <Link to="/resume-scan">
                      Scan resume <ArrowRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="rounded-full">
                    <Link to="/verify" search={{ skill: undefined }}>
                      Verify a skill <ArrowRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </section>
            </div>
          </aside>
        </div>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section className="portal-obsidian portal-frame connections-portal full-bleed relative px-5 py-12 text-center sm:px-8 sm:py-16">
          <div className="relative z-10 mx-auto max-w-5xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
              Proof launch band • {connectedCount}/{sourceCount} sources active
            </p>
            <h2 className="editorial-display mt-4 text-slate-50">
              Ready to turn synced activity into verified proof?
            </h2>
            <p className="portal-secondary mx-auto mt-4 max-w-2xl">
              Use your strongest source signals to verify a skill and close the gaps employers are
              asking about.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Button asChild className="rounded-full">
                <Link to="/verify" search={{ skill: undefined }}>
                  Verify proof <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" className="editorial-pill rounded-full">
                <Link to="/skills">
                  Review skill gaps <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
