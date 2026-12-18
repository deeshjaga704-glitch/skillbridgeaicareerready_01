import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Building2,
  CheckCircle2,
  ShieldAlert,
  LoaderCircle,
  ExternalLink,
  Copy,
  Sparkles,
  ArrowRight,
  ChevronDown,
  Circle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  detectBrowserLocation,
  generateEvidenceBackedApplicationDraft,
  getRoleCatalogFallbackJobs,
  get2026MarketSignals,
  filterJobsByLocation,
  matchesExperienceFilter,
  matchesWorkModeFilter,
  rankJobsForStudent,
  stripHtmlToText,
  type FetchLocationJobsResult,
  type ExperienceFilter,
  type LiveJob,
  type OpportunityTypeFilter,
  type WorkModeFilter,
  ROLE_CATALOG_SOURCE_NAME,
} from "@/lib/jobs.functions";
import { fetchLocationJobs } from "@/lib/jobs.server.functions";
import type { Skill, VerificationRecord } from "@/lib/skillbridge-store";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import { computeJobSkillMatch } from "@/lib/job-match";
import { loadJobApplications, saveJobApplication } from "@/lib/supabase/job-applications";

export const Route = createFileRoute("/jobs")({
  head: () => ({
    meta: [
      { title: "Job matches — SkillBridge AI" },
      {
        name: "description",
        content:
          "Roles ranked by how well your verified skills fit — nothing is ever sent without your approval.",
      },
      { property: "og:title", content: "Job matches — SkillBridge AI" },
      {
        property: "og:description",
        content: "See why each role fits, then approve every application yourself.",
      },
    ],
  }),
  component: JobsPage,
});

const APPS_KEY = "skillbridge:applications:v1";
const DRAFTS_KEY = "skillbridge:application-drafts:v1";
const FILTERS_KEY = "skillbridge:jobs:filters:v1";
const CUSTOM_CITY_VALUE = "__custom_city__";
const JOB_LOCATION_OPTIONS = [
  { value: "India", label: "India (All India & Remote)" },
  { value: "Remote", label: "Remote" },
  { value: "Remote (India-eligible)", label: "Remote (India-eligible)" },
  { value: "Chennai", label: "Chennai" },
  { value: "Bengaluru", label: "Bengaluru" },
  { value: "Hyderabad", label: "Hyderabad" },
  { value: "Coimbatore", label: "Coimbatore" },
  { value: "Pune", label: "Pune" },
  { value: "Mumbai", label: "Mumbai" },
  { value: "Delhi NCR", label: "Delhi NCR" },
  { value: "Kolkata", label: "Kolkata" },
  { value: "Kochi", label: "Kochi" },
] as const;

type AppStatus = "drafted" | "approved" | "sent";

function parseStoredDrafts(value: string | null): Record<string, string> {
  if (!value) return {};
  const parsed: unknown = JSON.parse(value);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const drafts: Record<string, string> = {};
  for (const [id, draft] of Object.entries(parsed)) {
    if (typeof draft === "string") drafts[id] = draft;
  }
  return drafts;
}

function JobsPage() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [verificationRecords, setVerificationRecords] = useState<VerificationRecord[]>([]);
  const [apps, setApps] = useState<Record<string, AppStatus>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<LiveJob[]>([]);
  const [location, setLocation] = useState("");
  const [customCitySelected, setCustomCitySelected] = useState(false);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FetchLocationJobsResult | null>(null);
  const [applicationKey, setApplicationKey] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [filterKey, setFilterKey] = useState<string | null>(null);
  const [applicantName, setApplicantName] = useState("");
  const [draftJob, setDraftJob] = useState<LiveJob | null>(null);
  const [draftText, setDraftText] = useState("");
  const [workModeFilter, setWorkModeFilter] = useState<WorkModeFilter>("all");
  const [experienceFilter, setExperienceFilter] = useState<ExperienceFilter>("internship-entry");
  const [opportunityTypeFilter, setOpportunityTypeFilter] = useState<OpportunityTypeFilter>("all");
  const [sortByBestMatch, setSortByBestMatch] = useState(false);
  const [readyToApplyOnly, setReadyToApplyOnly] = useState(false);
  const requestJobs = useServerFn(fetchLocationJobs);
  const requestSequence = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshJobs = useCallback(
    async (searchLocation: string, searchRole: string) => {
      const requestedLocation = searchLocation.trim() || "Remote";
      const requestedRole = searchRole.trim() || "Software Engineer";
      const requestId = ++requestSequence.current;
      setLoading(true);
      setError(null);
      try {
        const response = await requestJobs({
          data: { location: requestedLocation, role: requestedRole },
        });
        if (requestId !== requestSequence.current) return;
        setResult(response);
        setJobs(response.jobs);
      } catch (loadError) {
        if (requestId === requestSequence.current) {
          const fallbackJobs = getRoleCatalogFallbackJobs(requestedRole, requestedLocation);
          const fallbackResults = filterJobsByLocation(fallbackJobs, requestedLocation);
          setJobs(fallbackResults.jobs);
          setResult({
            jobs: fallbackResults.jobs,
            requestedLocation,
            matchedLocation: fallbackResults.matchedLocation,
            broadened: fallbackResults.broadened,
            sources: [
              { name: "Live job sources", available: false },
              { name: ROLE_CATALOG_SOURCE_NAME, available: fallbackResults.jobs.length > 0 },
            ],
          });
          setError(
            fallbackResults.jobs.length > 0
              ? "Live job sources are temporarily unavailable; showing role-matched portal searches."
              : loadError instanceof Error
                ? loadError.message
                : "We couldn't load job listings. Try refreshing.",
          );
        }
      } finally {
        if (requestId === requestSequence.current) setLoading(false);
      }
    },
    [requestJobs],
  );

  const scheduleRefresh = useCallback(
    (nextLocation: string, nextRole: string) => {
      if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
      requestSequence.current += 1;
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        void refreshJobs(nextLocation, nextRole);
      }, 400);
    },
    [refreshJobs],
  );

  useEffect(
    () => () => {
      requestSequence.current += 1;
      if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      try {
        const [{ user, student }, authenticatedSkills, authenticatedRecords] = await Promise.all([
          getAuthenticatedProfile(),
          getAuthenticatedSkillProgress(),
          getAuthenticatedVerificationRecords(),
        ]);
        if (cancelled) return;

        const nextApplicationKey = `${APPS_KEY}:${user.id}`;
        const nextDraftKey = `${DRAFTS_KEY}:${user.id}`;
        const nextFilterKey = `${FILTERS_KEY}:${user.id}`;
        let savedFilters: { location?: string; role?: string } = {};
        let savedApps: Record<string, AppStatus> = {};
        let savedDrafts: Record<string, string> = {};
        try {
          const storedFilters = localStorage.getItem(nextFilterKey);
          if (storedFilters) savedFilters = JSON.parse(storedFilters) as typeof savedFilters;
          const storedApps = localStorage.getItem(nextApplicationKey);
          if (storedApps) savedApps = JSON.parse(storedApps) as Record<string, AppStatus>;
          const storedDrafts = localStorage.getItem(nextDraftKey);
          savedDrafts = parseStoredDrafts(storedDrafts);
        } catch {
          savedFilters = {};
          savedApps = {};
          savedDrafts = {};
        }

        // A copy saved in the account wins over this device's copy.
        const cloudApplications = await loadJobApplications();
        if (cloudApplications && cloudApplications.length > 0) {
          for (const row of cloudApplications) {
            savedApps[row.jobId] = row.status;
            if (row.draftText) savedDrafts[row.jobId] = row.draftText;
          }
          try {
            localStorage.setItem(nextApplicationKey, JSON.stringify(savedApps));
            localStorage.setItem(nextDraftKey, JSON.stringify(savedDrafts));
          } catch {
            // The account copy is loaded, so a full browser store is not fatal.
          }
        }

        const detectedLocation =
          detectBrowserLocation(
            Intl.DateTimeFormat().resolvedOptions().timeZone,
            navigator.language,
          ) || "Remote";
        const initialLocation = savedFilters.location?.trim() || detectedLocation;
        const isCustomCity = !JOB_LOCATION_OPTIONS.some(({ value }) => value === initialLocation);
        const initialRole =
          savedFilters.role?.trim() || student?.targetRole?.trim() || "Software Engineer";
        setSkills(authenticatedSkills);
        setVerificationRecords(authenticatedRecords);
        setApps(savedApps);
        setDrafts(savedDrafts);
        setApplicantName(student?.name?.trim() ?? "");
        setApplicationKey(nextApplicationKey);
        setDraftKey(nextDraftKey);
        setFilterKey(nextFilterKey);
        setLocation(initialLocation);
        setCustomCitySelected(isCustomCity);
        setRole(initialRole);
        await refreshJobs(initialLocation, initialRole);
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We couldn't load your profile and verified skills.",
          );
          setLoading(false);
        }
      }
    }

    void initialize();
    return () => {
      cancelled = true;
    };
  }, [refreshJobs]);

  const update = (id: string, status: AppStatus) => {
    const next = { ...apps, [id]: status };
    if (!applicationKey) {
      toast.error("Your application status isn't ready to save yet.");
      return;
    }
    try {
      localStorage.setItem(applicationKey, JSON.stringify(next));
      setApps(next);
    } catch {
      toast.error("We couldn't save the application status on this device.");
    }
    void saveJobApplication({ jobId: id, status, draftText: drafts[id] ?? null }).then((saved) => {
      if (!saved) {
        toast.error("Saved on this device only. We could not save it to your account.", {
          id: "job-application-cloud",
        });
      }
    });
  };

  const persistDraft = (id: string, text: string): boolean => {
    if (!draftKey || !applicationKey) {
      toast.error("Your application draft isn't ready to save yet.");
      return false;
    }
    const nextDrafts = { ...drafts, [id]: text };
    const nextApps = { ...apps, [id]: apps[id] ?? "drafted" };
    try {
      localStorage.setItem(draftKey, JSON.stringify(nextDrafts));
      localStorage.setItem(applicationKey, JSON.stringify(nextApps));
      setDrafts(nextDrafts);
      setApps(nextApps);
      void saveJobApplication({
        jobId: id,
        status: nextApps[id] ?? "drafted",
        draftText: text,
      }).then((saved) => {
        if (!saved) {
          toast.error("Saved on this device only. We could not save it to your account.", {
            id: "job-application-cloud",
          });
        }
      });
      return true;
    } catch {
      toast.error("We couldn't save the application draft on this device.");
      return false;
    }
  };

  const openDraft = (job: LiveJob) => {
    const existingDraft = drafts[job.id];
    const text =
      existingDraft ??
      generateEvidenceBackedApplicationDraft(job, verificationRecords, applicantName);
    if (!existingDraft) persistDraft(job.id, text);
    setDraftJob(job);
    setDraftText(text);
  };

  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      toast.success("Application note copied");
    } catch {
      toast.error("Couldn't access the clipboard. Select and copy the note manually.");
    }
  };

  const submitFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (refreshTimer.current !== null) {
      clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
    }
    const nextLocation = location.trim() || "Remote";
    const nextRole = role.trim() || "Software Engineer";
    setLocation(nextLocation);
    setRole(nextRole);
    if (filterKey) {
      try {
        localStorage.setItem(filterKey, JSON.stringify({ location: nextLocation, role: nextRole }));
      } catch {
        toast.error("We couldn't save your job filters on this device.");
      }
    }
    void refreshJobs(nextLocation, nextRole);
  };

  const ranked = rankJobsForStudent(jobs, skills, verificationRecords, role, location).map(
    (rankedJob) => ({
      ...rankedJob,
      liveMatch: computeJobSkillMatch(rankedJob.job.requiredSkills, skills),
    }),
  );
  const visibleRanked = ranked
    .filter(
      ({ job, liveMatch }) =>
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, experienceFilter) &&
        (opportunityTypeFilter === "all" || job.opportunityType === opportunityTypeFilter) &&
        (!readyToApplyOnly || (job.requiredSkills.length > 0 && liveMatch.matchPercent >= 70)),
    )
    .sort((first, second) =>
      sortByBestMatch ? second.liveMatch.matchPercent - first.liveMatch.matchPercent : 0,
    );
  const workModeCounts: Record<WorkModeFilter, number> = {
    all: jobs.filter((job) => matchesExperienceFilter(job, experienceFilter)).length,
    "remote-india": jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, "remote-india") &&
        matchesExperienceFilter(job, experienceFilter),
    ).length,
    "hybrid-onsite": jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, "hybrid-onsite") &&
        matchesExperienceFilter(job, experienceFilter),
    ).length,
  };
  const experienceCounts: Record<ExperienceFilter, number> = {
    all: jobs.filter((job) => matchesWorkModeFilter(job, workModeFilter)).length,
    entry: jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, "internship-entry"),
    ).length,
    "internship-entry": jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, "internship-entry"),
    ).length,
    "mid-senior": jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, workModeFilter) && matchesExperienceFilter(job, "mid-senior"),
    ).length,
  };
  const opportunityTypeCounts: Record<OpportunityTypeFilter, number> = {
    all: jobs.filter(
      (job) =>
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, experienceFilter),
    ).length,
    internship: jobs.filter(
      (job) =>
        job.opportunityType === "internship" &&
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, experienceFilter),
    ).length,
    full_time: jobs.filter(
      (job) =>
        job.opportunityType === "full_time" &&
        matchesWorkModeFilter(job, workModeFilter) &&
        matchesExperienceFilter(job, experienceFilter),
    ).length,
  };
  const allSourcesUnavailable =
    result !== null &&
    result.sources.length > 0 &&
    result.sources.every((source) => !source.available);
  const isRoleCatalogFeed = result?.sources.some(
    (source) => source.name === ROLE_CATALOG_SOURCE_NAME,
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent />
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Role-matched opportunities / India and remote
              </p>
              <div>
                <h1 className="editorial-display">Job matches</h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground sm:text-base">
                  We compare live listings with your verified skills. Fit is an estimate based on
                  each posting&apos;s requirements, so check the original listing for details.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {jobs.length} {jobs.length === 1 ? "listing" : "listings"} ·{" "}
                {isRoleCatalogFeed ? "Role-matched feed" : "Live feed"}
              </span>
              {loading && (
                <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                  Refreshing
                </span>
              )}
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section
          aria-label="Job search filters"
          className="glass-panel space-y-4 rounded-3xl border border-border/70 bg-card/80 p-4 backdrop-blur-xl dark:bg-slate-900/70 sm:p-5"
        >
          <form
            onSubmit={submitFilters}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <div className="space-y-2">
              <label htmlFor="jobs-location-select" className="text-sm font-medium">
                Location
              </label>
              <div className="space-y-2">
                <div className="relative">
                  <select
                    id="jobs-location-select"
                    aria-label="Location"
                    value={customCitySelected ? CUSTOM_CITY_VALUE : location}
                    onChange={(event) => {
                      const nextLocation = event.currentTarget.value;
                      if (refreshTimer.current !== null) {
                        clearTimeout(refreshTimer.current);
                        refreshTimer.current = null;
                      }
                      if (nextLocation === CUSTOM_CITY_VALUE) {
                        setCustomCitySelected(true);
                        setLocation("");
                        return;
                      }
                      setCustomCitySelected(false);
                      setLocation(nextLocation);
                      void refreshJobs(nextLocation, role);
                    }}
                    className="flex h-11 w-full appearance-none rounded-full border border-input bg-background px-4 py-2 pr-11 text-sm text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    {JOB_LOCATION_OPTIONS.map(({ value, label }) => (
                      <option key={value} value={value} className="bg-background text-foreground">
                        {label}
                      </option>
                    ))}
                    <option value={CUSTOM_CITY_VALUE} className="bg-background text-foreground">
                      Custom city...
                    </option>
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                {customCitySelected && (
                  <div className="space-y-2">
                    <label htmlFor="jobs-custom-city" className="text-sm font-medium">
                      Custom city
                    </label>
                    <Input
                      id="jobs-custom-city"
                      aria-label="Custom city"
                      value={location}
                      onChange={(event) => {
                        const nextLocation = event.currentTarget.value;
                        setLocation(nextLocation);
                        scheduleRefresh(nextLocation, role);
                      }}
                      placeholder="Enter a city, e.g. Madurai"
                      maxLength={100}
                      className="rounded-full"
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="job-role" className="text-sm font-medium">
                Target role
              </label>
              <Input
                id="job-role"
                value={role}
                onChange={(event) => {
                  const nextRole = event.target.value;
                  setRole(nextRole);
                  scheduleRefresh(location, nextRole);
                }}
                placeholder="Machine Learning Engineer"
                maxLength={120}
                className="rounded-full"
              />
            </div>
            <Button type="submit" className="rounded-full" disabled={loading}>
              {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : null}
              {loading ? "Loading jobs..." : "Refresh jobs"}
            </Button>
          </form>

          <div className="grid gap-3 border-t border-border/60 pt-4 lg:grid-cols-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:w-28">
                Work mode
              </span>
              {(
                [
                  ["all", "All", workModeCounts.all],
                  ["remote-india", "Remote (India-eligible)", workModeCounts["remote-india"]],
                  ["hybrid-onsite", "Hybrid / On-site", workModeCounts["hybrid-onsite"]],
                ] as const
              ).map(([value, label, count]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={workModeFilter === value ? "default" : "outline"}
                  className="rounded-full transition-transform hover:-translate-y-0.5"
                  aria-pressed={workModeFilter === value}
                  onClick={() => setWorkModeFilter(value)}
                >
                  {label} ({count})
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:w-28">
                Experience
              </span>
              {(
                [
                  ["all", "All", experienceCounts.all],
                  ["internship-entry", "Internship / Entry", experienceCounts["internship-entry"]],
                  ["mid-senior", "Mid / Senior", experienceCounts["mid-senior"]],
                ] as const
              ).map(([value, label, count]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={experienceFilter === value ? "default" : "outline"}
                  className="rounded-full transition-transform hover:-translate-y-0.5"
                  aria-pressed={experienceFilter === value}
                  onClick={() => setExperienceFilter(value)}
                >
                  {label} ({count})
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:w-28">
                Opportunity type
              </span>
              {(
                [
                  ["all", "All", opportunityTypeCounts.all],
                  ["internship", "Internships", opportunityTypeCounts.internship],
                  ["full_time", "Fresher Full-Time", opportunityTypeCounts.full_time],
                ] as const
              ).map(([value, label, count]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={opportunityTypeFilter === value ? "default" : "outline"}
                  className="rounded-full transition-transform hover:-translate-y-0.5"
                  aria-pressed={opportunityTypeFilter === value}
                  onClick={() => setOpportunityTypeFilter(value)}
                >
                  {label} ({count})
                </Button>
              ))}
            </div>
          </div>

          <div
            aria-label="Job match sorting and readiness filters"
            className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4"
          >
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Match
            </span>
            <Button
              type="button"
              size="sm"
              variant={sortByBestMatch ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={sortByBestMatch}
              onClick={() => setSortByBestMatch((current) => !current)}
            >
              Sort by: Best Match %
            </Button>
            <Button
              type="button"
              size="sm"
              variant={readyToApplyOnly ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={readyToApplyOnly}
              onClick={() => setReadyToApplyOnly((current) => !current)}
            >
              Ready to Apply (≥70%)
            </Button>
          </div>
        </section>

        <Dialog
          open={draftJob !== null}
          onOpenChange={(open) => {
            if (!open) setDraftJob(null);
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Evidence-backed application note</DialogTitle>
              <DialogDescription>
                This editable draft only cites verified records and matching requirements. Review
                everything before applying; nothing is sent from SkillBridge.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              aria-label="Tailored application note"
              rows={12}
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => void copyDraft()}
              >
                <Copy className="mr-2 h-4 w-4" /> Copy note
              </Button>
              <Button
                type="button"
                className="rounded-full"
                disabled={!draftJob}
                onClick={() => {
                  if (draftJob && persistDraft(draftJob.id, draftText)) {
                    toast.success("Application note saved");
                  }
                }}
              >
                Save changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="glass-panel flex items-start gap-3 rounded-2xl border border-border p-5">
          <ShieldAlert className="mt-0.5 h-4 w-4 text-primary" />
          <p className="text-sm">
            <span className="font-medium">Nothing is ever sent automatically.</span> Draft and
            approve your application here, then apply directly on the original posting.
          </p>
        </div>

        {result?.broadened && (
          <p role="status" className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            No exact matches for {result.requestedLocation}.{" "}
            {result.matchedLocation === "Worldwide remote"
              ? "Showing eligible worldwide remote listings instead."
              : `Showing ${result.matchedLocation} listings and eligible worldwide remote roles instead.`}
          </p>
        )}

        {error && (
          <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-5">
            <p className="text-sm text-destructive">{error}</p>
            <Button
              variant="outline"
              className="mt-3 rounded-full"
              onClick={() => void refreshJobs(location, role)}
              disabled={loading}
            >
              Retry
            </Button>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {loading && (jobs.length === 0 || visibleRanked.length === 0) ? (
            <div
              role="status"
              className="glass-card rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground"
            >
              <LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />
              Loading live job listings for {location || "your location"}...
            </div>
          ) : !loading && visibleRanked.length === 0 && !error ? (
            <div className="glass-card rounded-2xl border border-dashed p-8 text-center">
              <p className="text-sm text-muted-foreground">
                {jobs.length > 0
                  ? "No listings match these work-mode and experience filters."
                  : allSourcesUnavailable
                    ? "Live job sources are temporarily unavailable."
                    : "No live listings matched this role and location. Try a broader location or refresh."}
              </p>
              <Button
                className="mt-4 rounded-full"
                variant="outline"
                onClick={() => {
                  if (jobs.length > 0) {
                    setWorkModeFilter("all");
                    setExperienceFilter("all");
                    setOpportunityTypeFilter("all");
                  } else {
                    void refreshJobs(location, role);
                  }
                }}
              >
                {jobs.length > 0 ? "Reset filters" : "Refresh jobs"}
              </Button>
            </div>
          ) : (
            visibleRanked.map(({ job, liveMatch, skillLevelAlignment }) => {
              const status = apps[job.id];
              const marketSignals = get2026MarketSignals(job);
              const nextSkill = liveMatch.nextPrioritySkill;
              const matchLabel =
                liveMatch.matchTier === "strong"
                  ? "Strong Fit"
                  : liveMatch.matchTier === "moderate"
                    ? "Building"
                    : "Gap";
              const matchTone =
                liveMatch.matchTier === "strong"
                  ? "border-success/30 bg-success/15 text-success"
                  : liveMatch.matchTier === "moderate"
                    ? "border-amber-500/30 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                    : "border-border bg-muted text-muted-foreground";
              return (
                <div
                  key={job.id}
                  className="glass-card rounded-3xl border p-5 transition-shadow hover:shadow-lg sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold">{job.title}</h2>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <span className="glass-pill rounded-full px-3 py-1 text-xs font-semibold">
                          {job.opportunityType === "internship"
                            ? "INTERNSHIP • 3–6 MO"
                            : "FRESHER FULL-TIME • 0–2 YRS"}
                        </span>
                        {matchesExperienceFilter(job, "internship-entry") && (
                          <span className="glass-pill rounded-full px-3 py-1 text-xs font-semibold">
                            0–2 Yrs • Fresher Friendly
                          </span>
                        )}
                        <span className="glass-pill rounded-full px-3 py-1 text-xs font-semibold">
                          {skillLevelAlignment}
                        </span>
                        {job.opportunityType === "internship" && job.ppoAvailable && (
                          <span className="glass-pill rounded-full px-3 py-1 text-xs font-semibold">
                            {job.recommendedTier === "foundation" ? "PPO Track" : "PPO Eligible"}
                          </span>
                        )}
                      </div>
                      <p className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Building2 className="h-4 w-4" /> {job.company} · {job.location}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {job.source.startsWith(ROLE_CATALOG_SOURCE_NAME)
                          ? job.source
                          : `Posted ${
                              Number.isNaN(Date.parse(job.postedAt))
                                ? job.postedAt
                                : new Date(job.postedAt).toLocaleDateString()
                            } · ${job.source}`}
                      </p>
                      {job.salaryRange && (
                        <p className="mt-1 text-xs font-semibold text-foreground">
                          {job.opportunityType === "internship" ? "Stipend" : "Fresher CTC"}:{" "}
                          {job.salaryRange}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <Badge
                        aria-label={`${liveMatch.matchPercent}% Match · ${matchLabel}`}
                        className={`rounded-full border px-3 py-1 font-display text-sm font-bold tabular-nums ${matchTone}`}
                      >
                        {liveMatch.matchPercent}% Match · {matchLabel}
                      </Badge>
                      <p className="text-xs text-muted-foreground">Readiness Match</p>
                    </div>
                  </div>

                  {job.requiredSkills.length > 0 && (
                    <Progress value={liveMatch.matchPercent} className="mt-4 h-2" />
                  )}

                  {job.description && (
                    <p className="mt-4 line-clamp-3 text-sm text-muted-foreground">
                      {stripHtmlToText(job.description)}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {liveMatch.verifiedSkills.map((skill) => (
                      <Badge
                        key={`verified-${skill}`}
                        className="rounded-full bg-success/15 text-success"
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> {skill} · verified
                      </Badge>
                    ))}
                    {liveMatch.claimedOrPendingSkills.map((skill) => (
                      <Badge
                        key={`claimed-${skill}`}
                        className="rounded-full bg-amber-500/15 text-amber-900 dark:text-amber-200"
                      >
                        <Circle className="mr-1 h-3 w-3 fill-current" /> {skill} · unverified
                      </Badge>
                    ))}
                    {liveMatch.missingSkills.map((skill) => (
                      <Badge
                        key={`missing-${skill}`}
                        variant="outline"
                        className="rounded-full text-muted-foreground"
                      >
                        {skill} · missing
                      </Badge>
                    ))}
                    {job.requiredSkills.length === 0 && (
                      <span className="text-sm text-muted-foreground">
                        No recognized required skills were found in this listing.
                      </span>
                    )}
                  </div>

                  {marketSignals.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Badge className="rounded-full">
                        <Sparkles className="mr-1 h-3.5 w-3.5" /> 2026 Market Signal
                      </Badge>
                      {marketSignals.map((signal) => (
                        <Badge key={signal} variant="secondary" className="rounded-full">
                          {signal}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <p className="mt-3 text-sm text-muted-foreground">
                    {liveMatch.verifiedSkills.length > 0
                      ? `Verified today: ${liveMatch.verifiedSkills.join(", ")}.`
                      : liveMatch.missingSkills.length > 0
                        ? "Missing requirements lower this match. Start by verifying a priority skill."
                        : "This listing doesn't specify requirements we can match yet."}
                  </p>
                  {nextSkill && (
                    <p className="mt-2 text-sm text-primary">
                      Highest-priority unverified skill:{" "}
                      <span className="font-semibold">{nextSkill}</span>.
                    </p>
                  )}

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    {nextSkill ? (
                      <Button asChild variant="outline" className="rounded-full">
                        <Link to="/verify" search={{ skill: nextSkill, fromJob: job.title }}>
                          Verify Missing Skill
                        </Link>
                      </Button>
                    ) : null}
                    <Button asChild variant="ghost" className="rounded-full">
                      <Link
                        to="/skills"
                        search={{
                          role,
                          missing: liveMatch.missingSkills.join(","),
                        }}
                      >
                        View Skill Gap
                      </Link>
                    </Button>
                    {!status && (
                      <Button
                        variant="secondary"
                        className="rounded-full"
                        onClick={() => {
                          const text = generateEvidenceBackedApplicationDraft(
                            job,
                            verificationRecords,
                            applicantName,
                          );
                          if (persistDraft(job.id, text)) {
                            setDraftJob(job);
                            setDraftText(text);
                            toast.success("Evidence-backed application note generated", {
                              description:
                                "Review and edit it before applying on the original posting.",
                            });
                          }
                        }}
                      >
                        Draft tailored application
                      </Button>
                    )}
                    {status === "drafted" && (
                      <>
                        <span className="text-sm text-muted-foreground">
                          Evidence-backed draft saved for your review.
                        </span>
                        <Button
                          variant="outline"
                          className="rounded-full"
                          onClick={() => openDraft(job)}
                        >
                          Review draft
                        </Button>
                        <Button className="rounded-full" onClick={() => update(job.id, "approved")}>
                          <CheckCircle2 className="mr-1 h-4 w-4" /> Mark ready to apply
                        </Button>
                      </>
                    )}
                    {status === "approved" && (
                      <>
                        <span className="text-sm text-muted-foreground">
                          Ready to apply — submit through the original posting when ready.
                        </span>
                        <Button
                          className="rounded-full"
                          onClick={() => {
                            update(job.id, "sent");
                            toast.success("Application marked as applied", {
                              description: `${job.title} at ${job.company}`,
                            });
                          }}
                        >
                          <CheckCircle2 className="mr-1 h-4 w-4" /> Mark as applied
                        </Button>
                      </>
                    )}
                    {status === "sent" && (
                      <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                        <CheckCircle2 className="h-4 w-4" /> Applied
                      </span>
                    )}
                    <Button asChild variant="ghost" className="rounded-full">
                      <Link to="/resume">View resume used</Link>
                    </Button>
                    <Button asChild variant="ghost" className="rounded-full">
                      <a href={job.applyUrl} target="_blank" rel="noopener noreferrer">
                        {job.source.startsWith(ROLE_CATALOG_SOURCE_NAME)
                          ? "Search job portal"
                          : "Open original posting"}{" "}
                        <ExternalLink className="ml-1 h-4 w-4" />
                      </a>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / make your strongest case
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Bring verified proof into every application.
              </h2>
              <p className="portal-secondary mt-2">
                Build an evidence-backed resume before you apply.
              </p>
            </div>
            <Button asChild className="rounded-full">
              <Link to="/resume">
                Open verified resume <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
