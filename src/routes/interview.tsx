import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Send, Bot, User, RefreshCw, Loader2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { askMentor } from "@/lib/mentor.functions";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";
import {
  clearInterviewConversation,
  getSkills,
  getStudent,
  loadInterviewConversation,
  recordWeeklyHrDefenseReply,
  saveInterviewConversation,
  type Skill,
} from "@/lib/skillbridge-store";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";
import { requirementsForRole } from "@/lib/skillbridge-roles";

export const Route = createFileRoute("/interview")({
  head: () => ({
    meta: [
      { title: "AI chatbot — SkillBridge AI" },
      {
        name: "description",
        content:
          "Ask your evidence-aware career mentor about your target role, skill gaps, or what to practise next.",
      },
      { property: "og:title", content: "AI chatbot — SkillBridge AI" },
      {
        property: "og:description",
        content:
          "Ask your evidence-aware career mentor about your target role, skill gaps, or what to practise next.",
      },
    ],
  }),
  component: InterviewPage,
});

type Msg = {
  id: string;
  from: "coach" | "you";
  text: string;
  feedback?: string[];
  degraded?: boolean;
};

const WELCOME_MESSAGE =
  "Hi! I’m your evidence-aware career mentor. Ask about your target role, skill gaps, or what to practise next.";

function createWelcomeMessages(): Msg[] {
  return [{ id: "intro", from: "coach", text: WELCOME_MESSAGE }];
}

function isConversationMessage(value: unknown): value is Msg {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message.id === "string" &&
    (message.from === "coach" || message.from === "you") &&
    typeof message.text === "string" &&
    (message.feedback === undefined ||
      (Array.isArray(message.feedback) &&
        message.feedback.every((item) => typeof item === "string")))
  );
}

function parseSavedConversation(value: unknown): Msg[] | null {
  return Array.isArray(value) && value.length > 0 && value.every(isConversationMessage)
    ? value
    : null;
}

const ROLE_OPTIONS = [
  "ML Engineer",
  "Full-Stack Developer",
  "Data Analyst",
  "Cloud / DevOps",
  "Backend Engineer",
  "Software Engineer",
];

function getTopGapSkill(targetRole: string, skills: Skill[]) {
  const verifiedSkillNames = new Set(
    skills.filter((skill) => skill.status === "verified").map((skill) => skill.name.toLowerCase()),
  );
  const requirements = requirementsForRole(targetRole);
  const isUnverified = (requirement: (typeof requirements)[number]) =>
    !verifiedSkillNames.has(requirement.skill.toLowerCase());
  const roleGap =
    requirements.find(
      (requirement) => requirement.importance === "core" && isUnverified(requirement),
    ) ?? requirements.find(isUnverified);
  return (
    roleGap?.skill ??
    skills.find((skill) => skill.status !== "verified")?.name ??
    requirementsForRole(targetRole)[0]?.skill ??
    "your next skill"
  );
}

function getRoleInterviewPrompt(targetRole: string) {
  const role = targetRole.trim().toLowerCase().replace(/\s+/g, " ");
  if (/\bml\b|machine learning/.test(role)) {
    return "Prep me for ML system design & RAG interviews";
  }
  if (role.includes("full stack") || role.includes("full-stack") || role.includes("fullstack")) {
    return "Prep me for Full-Stack API & React interviews";
  }
  if (role.includes("data analyst")) return "Prep me for SQL & metrics case interviews";
  if (role.includes("cloud") || role.includes("devops") || role.includes("sre")) {
    return "Prep me for Cloud & CI/CD reliability interviews";
  }
  if (role.includes("backend")) return "Prep me for Backend API & system design interviews";
  return `Prep me for ${targetRole} interviews`;
}

function getQuickStartPrompts(
  targetRole: string,
  topGapSkill: string,
  artifactTitle: string | null,
) {
  const role = targetRole.trim() || "Software Engineer";
  return [
    artifactTitle
      ? `Practice defense on my verified ${artifactTitle} project`
      : `Practice a ${role} project defense`,
    `Explain my top ${role} gap (${topGapSkill})`,
    `Suggest a 2-week ${role} proof project`,
    getRoleInterviewPrompt(role),
  ];
}

function getLocalMentorReply(message: string, targetRole: string, skills: Skill[]) {
  const normalized = message.toLowerCase();
  const gap = getTopGapSkill(targetRole, skills);
  if (/\b(?:gap|weakness|what should i practise|what to practise)\b/.test(normalized)) {
    return `For a ${targetRole} path, a useful next step is to strengthen ${gap} with one small, verifiable project. Build a focused feature, add tests or clear evidence of the result, and be ready to explain your decisions.`;
  }
  if (/\b(?:project|portfolio|proof project)\b/.test(normalized)) {
    return `For a ${targetRole} interview, choose a project that demonstrates one core skill and has a clear outcome. Explain what you personally built, one trade-off you made, and how you tested or validated it.`;
  }
  return `For ${targetRole}, anchor your next step in a concrete example rather than a general claim. Explain the situation, what you personally did, and the result or learning; your recorded skill focus includes ${gap}.`;
}

function getStoredTargetRole() {
  const role = getStudent()?.targetRole?.trim();
  return role && role.toLowerCase() !== "student" ? role : "";
}

function getArtifactTitle(
  record: Awaited<ReturnType<typeof getAuthenticatedVerificationRecords>>[number],
) {
  const repo = record.analysis?.repo;
  const uploadedFile = record.analysis?.submission?.uploadedFile;
  return (
    record.analysis?.repoContextSignals?.projectName ??
    (repo && typeof repo.fullName === "string" ? repo.fullName : null) ??
    uploadedFile?.name ??
    record.skillName
  );
}

function InterviewPage() {
  const ask = useServerFn(askMentor);
  const [messages, setMessages] = useState<Msg[]>(createWelcomeMessages);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetRole, setTargetRole] = useState(() => getStoredTargetRole() || "Software Engineer");
  const [profileTargetRole, setProfileTargetRole] = useState(getStoredTargetRole);
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>(getSkills);
  const [latestArtifactTitle, setLatestArtifactTitle] = useState<string | null>(null);
  const [verifiedProjectContext, setVerifiedProjectContext] = useState<string | null>(null);
  const [projectPromptError, setProjectPromptError] = useState<string | null>(null);
  const [loadingProjectContext, setLoadingProjectContext] = useState(true);
  const [conversationHydrated, setConversationHydrated] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const skipConversationPersist = useRef(false);

  useEffect(() => {
    let active = true;
    void getAuthenticatedProfile()
      .then(({ user, student }) => {
        setAuthenticatedUserId(user.id);
        const role = student?.targetRole?.trim();
        if (active && role && role.toLowerCase() !== "student") {
          setProfileTargetRole(role);
          setTargetRole(role);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          console.error("Could not load the authenticated interview target role.", cause);
        }
      });
    void getAuthenticatedSkillProgress()
      .then((authenticatedSkills) => {
        if (active) setSkills(authenticatedSkills);
      })
      .catch((cause: unknown) => {
        if (active) {
          console.error("Could not load authenticated interview skill gaps.", cause);
          setSkills(getSkills());
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const savedConversation = loadInterviewConversation();
    const savedMessages = parseSavedConversation(savedConversation);
    if (savedMessages) {
      setMessages(savedMessages);
    } else if (savedConversation !== null) {
      clearInterviewConversation();
    }
    setConversationHydrated(true);
  }, []);

  useEffect(() => {
    if (!conversationHydrated) return;
    if (skipConversationPersist.current) {
      skipConversationPersist.current = false;
      return;
    }
    saveInterviewConversation(messages);
  }, [conversationHydrated, messages]);

  useEffect(() => {
    let active = true;
    void getAuthenticatedVerificationRecords({ latestOnly: false })
      .then((records) => {
        if (!active) return;
        const latest = records.find((record) => record.outcome === "verified");
        if (!latest) return;
        const artifactTitle = getArtifactTitle(latest);
        setLatestArtifactTitle(artifactTitle);
        const context = latest.analysis?.repoContextSignals;
        const repo = latest.analysis?.repo;
        const technologies = context?.technologies?.length
          ? `Detected technologies: ${context.technologies.join(", ")}.`
          : "";
        const architecture = context?.architectureComponents?.length
          ? `Detected architecture components: ${context.architectureComponents.join(", ")}.`
          : "";
        const files = context?.files?.length
          ? `Relevant modules: ${context.files.slice(0, 8).join(", ")}.`
          : "";
        const repoName =
          context?.projectName ??
          (repo && typeof repo.fullName === "string" ? repo.fullName : null) ??
          artifactTitle;
        setVerifiedProjectContext(
          [
            `Verified skill: ${latest.skillName}.`,
            `Artifact: ${repoName}.`,
            technologies,
            architecture,
            files,
            "Ask me one question at a time about implementation decisions, trade-offs, edge cases, and how I would validate the work.",
          ]
            .filter(Boolean)
            .join("\n"),
        );
      })
      .catch((cause) => {
        if (active) {
          setProjectPromptError(
            cause instanceof Error
              ? cause.message
              : "Could not load the latest verified project context.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingProjectContext(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const requestMentorReply = async (text: string) => {
    setError(null);
    setLoading(true);
    try {
      const response = await unwrapServerFnResponse(await ask({ data: { userMessage: text } }));
      if (isRateLimitPayload(response)) {
        setError(response.error);
        return;
      }
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          from: "coach",
          text: response.message,
          degraded: response.degraded === true,
          feedback: [
            ...response.suggestedActions.map((action) => `Next action: ${action}`),
            ...response.referencedEvidence.map((evidence) => `Evidence: ${evidence}`),
          ],
        },
      ]);
    } catch {
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          from: "coach",
          text: getLocalMentorReply(text, targetRole, skills),
          degraded: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || loading) return;
    setDraft("");
    try {
      recordWeeklyHrDefenseReply(undefined, authenticatedUserId ?? undefined);
    } catch (error) {
      console.error("Could not save weekly HR defense progress.", error);
      toast.error("Your reply was sent, but weekly quest progress could not be saved.");
    }
    setMessages((current) => [...current, { id: crypto.randomUUID(), from: "you", text }]);
    await requestMentorReply(text);
  };

  const retry = async (messageId: string) => {
    if (loading) return;
    const lastUserMessage = [...messages].reverse().find((message) => message.from === "you");
    if (!lastUserMessage) return;
    setMessages((current) => current.filter((message) => message.id !== messageId));
    await requestMentorReply(lastUserMessage.text);
  };

  const restart = () => {
    setError(null);
    clearInterviewConversation();
    skipConversationPersist.current = true;
    setMessages(createWelcomeMessages());
  };

  const topGapSkill = getTopGapSkill(targetRole, skills);
  const quickStartPrompts = getQuickStartPrompts(targetRole, topGapSkill, latestArtifactTitle);
  const roleOptions = Array.from(
    new Set([targetRole, profileTargetRole, ...ROLE_OPTIONS].filter(Boolean)),
  );

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="glass-card relative isolate overflow-hidden rounded-3xl border p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent />
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                Career guidance / evidence-aware
              </p>
              <div>
                <h1 className="editorial-display">AI chatbot</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                  Ask about your target role, skill gaps, or what to practise next.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <span className="glass-pill rounded-full px-3 py-2 text-xs font-semibold">
                {messages.length} {messages.length === 1 ? "message" : "messages"}
              </span>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                disabled={!conversationHydrated || loading}
                onClick={restart}
              >
                <RefreshCw className="mr-1 h-4 w-4" /> Start over
              </Button>
              <Button asChild variant="ghost" className="rounded-full">
                <Link to="/jobs">Job matches</Link>
              </Button>
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        <section className="portal-obsidian portal-frame rounded-3xl p-4 sm:p-5">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-300">
              Quick starts / {targetRole}
            </p>
            <label className="glass-pill flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold">
              <span>Target role:</span>
              <select
                aria-label="Target role"
                value={targetRole}
                onChange={(event) => setTargetRole(event.target.value)}
                className="max-w-52 cursor-pointer bg-transparent text-slate-50 outline-none"
              >
                {roleOptions.map((role) => (
                  <option key={role} value={role} className="bg-slate-950 text-slate-50">
                    {role}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            className="relative z-10 mt-3 flex flex-wrap gap-2"
            aria-label="Quick prompt starters"
          >
            {quickStartPrompts.map((prompt, index) => (
              <Button
                key={prompt}
                type="button"
                variant="outline"
                className="editorial-pill max-w-full whitespace-normal text-left leading-5 rounded-full"
                onClick={() =>
                  setDraft(
                    index === 0 && verifiedProjectContext
                      ? `${prompt}\n${verifiedProjectContext}`
                      : prompt,
                  )
                }
              >
                {prompt}
              </Button>
            ))}
          </div>
          {loadingProjectContext && (
            <p role="status" className="relative z-10 mt-3 text-xs text-slate-300">
              Loading latest verified evidence…
            </p>
          )}
        </section>
        {projectPromptError && (
          <p role="status" className="on-page text-xs text-warning-foreground">
            Verified project context unavailable: {projectPromptError}
          </p>
        )}
        {!loadingProjectContext && !latestArtifactTitle && !projectPromptError && (
          <p className="on-page text-xs text-muted-foreground">
            No verified artifact yet; the defense prompt will use your selected target role.
          </p>
        )}

        <section
          aria-label="Career mentor conversation"
          className="glass-card overflow-hidden rounded-2xl border shadow-sm"
        >
          <div className="glass-panel flex items-center gap-3 border-b border-border/60 px-5 py-4">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
              <Bot className="h-5 w-5" />
            </span>
            <div>
              <p className="font-semibold">Evidence-aware career mentor</p>
              <p className="text-xs text-muted-foreground">
                Answers can reference your verified evidence when available.
              </p>
            </div>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-label="Conversation messages"
            className="min-h-72 max-h-[60vh] space-y-5 overflow-y-auto p-5 sm:p-6"
          >
            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.from === "you" ? "flex justify-end gap-3" : "flex items-start gap-3"
                }
              >
                {message.from === "coach" && (
                  <span className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                    <Bot className="h-4 w-4" />
                  </span>
                )}
                <div
                  className={
                    message.from === "you"
                      ? "max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-primary-foreground"
                      : "glass-panel max-w-[85%] rounded-2xl rounded-bl-md border border-border/60 px-4 py-3"
                  }
                >
                  <p
                    className={
                      message.from === "you"
                        ? "mb-1 text-[11px] font-semibold text-primary-foreground"
                        : "mb-1 text-[11px] font-semibold text-muted-foreground"
                    }
                  >
                    {message.from === "you" ? "You" : "Career mentor"}
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-6">{message.text}</p>
                  {message.degraded && (
                    <div className="mt-2 rounded-lg bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning-foreground">
                      <p>AI is busy right now. This is a short saved answer.</p>
                      {message.id === messages[messages.length - 1]?.id && (
                        <button
                          type="button"
                          onClick={() => void retry(message.id)}
                          disabled={loading}
                          className="mt-1 rounded-md border border-warning/40 px-2 py-0.5 font-semibold hover:bg-warning/10 disabled:opacity-60"
                        >
                          Try again
                        </button>
                      )}
                    </div>
                  )}
                  {message.feedback && (
                    <ul className="mt-3 space-y-1 border-t border-border/60 pt-2 text-sm text-muted-foreground">
                      {message.feedback.map((feedback) => (
                        <li key={feedback}>• {feedback}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {message.from === "you" && (
                  <span className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                    <User className="h-4 w-4" />
                  </span>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex items-start gap-3" role="status">
                <span className="mt-1 grid h-8 w-8 place-items-center rounded-full bg-primary-soft text-primary">
                  <Bot className="h-4 w-4" />
                </span>
                <div className="glass-panel flex items-center gap-2 rounded-2xl rounded-bl-md border border-border/60 px-4 py-3 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Mentor is replying...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="glass-panel border-t border-border/60 p-4 sm:p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            {error && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex items-end gap-3">
              <Textarea
                aria-label="Message your career mentor"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Ask about your target role, skill gaps, or projects..."
                rows={2}
                className="glass-panel min-h-12 resize-y rounded-xl"
              />
              <Button
                type="submit"
                disabled={!conversationHydrated || loading || !draft.trim()}
                className="h-12 shrink-0 rounded-full px-4"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="sr-only sm:not-sr-only sm:ml-2">Send</span>
              </Button>
            </div>
          </form>
        </section>

        <section className="portal-obsidian portal-frame full-bleed relative mt-8 px-5 py-10 sm:px-8 sm:py-12">
          <div className="relative z-10 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Next / turn advice into action
              </p>
              <h2 className="mt-3 font-display text-2xl font-bold text-slate-50 sm:text-3xl">
                Make the next move count.
              </h2>
              <p className="portal-secondary mt-2">
                Use a focused project or explore roles that fit your verified skills.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline" className="editorial-pill rounded-full">
                <Link to="/skills">
                  Review gaps <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
              <Button asChild className="rounded-full">
                <Link to="/jobs">Explore jobs</Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
