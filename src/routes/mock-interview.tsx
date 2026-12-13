import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bot, CheckCircle2, RefreshCw, Send, UserRound } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EditorialRibbonAccent } from "@/components/editorial-ribbon-accent";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  clearMockInterviewConversation,
  loadMockInterviewConversation,
  recordWeeklyHrDefenseReply,
  saveMockInterviewConversation,
  type Skill,
  type VerificationRecord,
} from "@/lib/skillbridge-store";
import { askMentor } from "@/lib/mentor.functions";
import { isRateLimitPayload, unwrapServerFnResponse } from "@/lib/with-resilience";
import {
  getAuthenticatedProfile,
  getAuthenticatedSkillProgress,
  getAuthenticatedVerificationRecords,
} from "@/lib/supabase/profile";

export const Route = createFileRoute("/mock-interview")({
  head: () => ({
    meta: [
      { title: "AI HR Mock Interview — SkillBridge AI" },
      {
        name: "description",
        content: "Practise a natural, role-aware conversation with an AI campus recruiter.",
      },
    ],
  }),
  component: MockInterviewPage,
});

type RecruiterVibe = "Campus HR • Warm & Conversational" | "Tech Recruiter • Candid & Probing";
type ConversationMessage = {
  id: string;
  speaker: "hr" | "student";
  text: string;
  /** True when the reply is a saved short answer, not a live AI answer. */
  degraded?: boolean;
};
type RecruiterNotes = {
  communicationClarity: string;
  concreteEvidence: string;
  actionableTip: string;
  messageCount: number;
};
type SavedMockInterviewConversation = {
  messages: ConversationMessage[];
  targetRole: string;
  recruiterVibe: RecruiterVibe;
  recruiterNotes: RecruiterNotes;
};

const ROLE_OPTIONS = [
  "Full-Stack Developer",
  "ML Engineer",
  "DevOps / SRE",
  "Data Analyst",
  "Backend Engineer",
  "Frontend Developer",
  "Software Engineer",
];
const RECRUITER_VIBES: RecruiterVibe[] = [
  "Campus HR • Warm & Conversational",
  "Tech Recruiter • Candid & Probing",
];

function isConversationMessage(value: unknown): value is ConversationMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message.id === "string" &&
    (message.speaker === "hr" || message.speaker === "student") &&
    typeof message.text === "string"
  );
}

function parseSavedMockInterviewConversation(
  value: unknown,
): SavedMockInterviewConversation | null {
  if (!value || typeof value !== "object") return null;
  const conversation = value as Record<string, unknown>;
  const notes = conversation.recruiterNotes;
  if (
    !Array.isArray(conversation.messages) ||
    conversation.messages.length === 0 ||
    !conversation.messages.every(isConversationMessage) ||
    typeof conversation.targetRole !== "string" ||
    !conversation.targetRole.trim() ||
    !RECRUITER_VIBES.includes(conversation.recruiterVibe as RecruiterVibe) ||
    !notes ||
    typeof notes !== "object"
  ) {
    return null;
  }

  const parsedNotes = notes as Record<string, unknown>;
  if (
    typeof parsedNotes.communicationClarity !== "string" ||
    typeof parsedNotes.concreteEvidence !== "string" ||
    typeof parsedNotes.actionableTip !== "string" ||
    typeof parsedNotes.messageCount !== "number"
  ) {
    return null;
  }
  return {
    messages: conversation.messages,
    targetRole: conversation.targetRole,
    recruiterVibe: conversation.recruiterVibe as RecruiterVibe,
    recruiterNotes: {
      communicationClarity: parsedNotes.communicationClarity,
      concreteEvidence: parsedNotes.concreteEvidence,
      actionableTip: parsedNotes.actionableTip,
      messageCount: parsedNotes.messageCount,
    },
  };
}
const DOUBT_STARTERS = [
  "How much CTC should a fresher quote?",
  "How do I explain no prior internship?",
  "Give me feedback on my last answer",
  "What should I ask HR at the end?",
];
const DOUBT_CUE =
  /^(?:how do i|what if|should i|can i ask|explain|ctc\b|salary\b|gap\b|gpa\b|give me feedback)/i;
const TEAMWORK_CUE =
  /\b(team(?:mate|work)?s?|collaborat\w*|deadline|mistake|feedback|disagree|conflict)\b/i;
const TECH_CUE =
  /\b(project|built|build|repo|feature|api|database|deploy(?:ed|ment)?|debug(?:ged)?|code|test(?:s|ing)?|react|typescript|python|java|sql|docker|kubernetes|aws|model|dashboard|pipeline)\b/i;
const BUZZWORD_CUE =
  /\b(passionate|dynamic|innovative|synergy|results[- ]driven|hard[- ]working|team player|leverage|think outside the box)\b/i;

function projectNameFrom(records: VerificationRecord[]) {
  const record = records.find((item) => item.outcome === "verified");
  return (
    record?.analysis?.repoContextSignals?.projectName ??
    (typeof record?.analysis?.repo?.fullName === "string" ? record.analysis.repo.fullName : null) ??
    record?.analysis?.submission?.uploadedFile?.name ??
    null
  );
}

function makeOpening(
  studentName: string,
  role: string,
  skills: Skill[],
  records: VerificationRecord[],
) {
  const projectName = projectNameFrom(records);
  const verifiedSkills = skills.filter((skill) => skill.status === "verified").slice(0, 3);
  const greetingName = studentName.trim() || "there";
  if (projectName) {
    return `Hi ${greetingName}, glad we could connect. I saw your verified work on ${projectName}${verifiedSkills.length ? ` and your ${verifiedSkills.map((skill) => skill.name).join(", ")} skills` : ""}. Since you're exploring ${role} roles, what got you interested in this path—and what part of that project are you proudest of?`;
  }
  if (verifiedSkills.length) {
    return `Hi ${greetingName}, glad we could connect. I noticed your verified ${verifiedSkills.map((skill) => skill.name).join(", ")} skills and your interest in ${role} roles. What got you interested in this path, and where have you had a chance to put those skills to use?`;
  }
  return `Hi ${greetingName}, glad we could connect. I see you're interested in ${role} roles. Tell me a little about what drew you to this path, or a project or experience you'd like to start with.`;
}

function isDoubt(text: string) {
  const trimmed = text.trim();
  return trimmed.endsWith("?") || DOUBT_CUE.test(trimmed);
}

function makeLocalDoubtResponse(text: string, lastAnswer?: string) {
  const normalized = text.toLowerCase();
  if (/internship/.test(normalized)) {
    return "Not having a prior internship is common for freshers. Be honest, then connect a relevant project, coursework, or volunteering experience to the role. Explain what you personally did, what you learned, and the practical steps you're taking now to gain experience.";
  }
  if (/\b(?:ctc|salary|stipend|compensation|pay)\b/.test(normalized)) {
    return "For compensation, research recent roles with a similar level and location, then share a reasonable range rather than a single fixed number. Keep internship stipend separate from full-time annual CTC, and say you are open to discussing the overall package.";
  }
  if (/\b(?:gpa|grade|gap)\b/.test(normalized)) {
    return "Be honest and brief about your GPA or gap, without making excuses. Then pivot to what you learned or did during that time and share one concrete example of your current skills or project work.";
  }
  if (/feedback|review my answer/.test(normalized)) {
    if (!lastAnswer) {
      return "I don't have an earlier answer to review yet. When you share one, I can help you make the example clearer and more specific.";
    }
    const hasConcreteDetail =
      /\b\d+(?:\.\d+)?%?\b/.test(lastAnswer) ||
      /\b(?:project|api|database|feature|test|deadline|customer|result)\b/i.test(lastAnswer);
    return hasConcreteDetail
      ? "Your last answer included a concrete example, which makes it easier to follow. To strengthen it further, make your personal decision explicit and finish with the result or what you learned."
      : "Your last answer was a clear starting point, but it would be stronger with a specific example. Try a short STAR structure: explain the situation, what you personally did, and the result or learning.";
  }
  if (/ask hr|questions? (?:to ask|for) hr/.test(normalized)) {
    return "You could ask what success looks like in the first few months, how the team supports freshers, or what the next steps in the hiring process are. Pick one or two questions that genuinely matter to you.";
  }
  return "That's a reasonable interview question. Keep your answer honest and grounded in one specific example: explain the situation, what you personally did, and what you learned.";
}

function makeFollowUp(
  reply: string,
  turnNumber: number,
  previousMessages: ConversationMessage[],
  role: string,
) {
  const words = reply.trim().split(/\s+/).filter(Boolean);
  const isShortOrGeneric = words.length < 18 || BUZZWORD_CUE.test(reply);
  const isTeamworkExample = TEAMWORK_CUE.test(reply);

  if (isShortOrGeneric && !isTeamworkExample && !TECH_CUE.test(reply)) {
    return "Fair enough—could you walk me through one specific moment where that actually happened?";
  }
  if (TECH_CUE.test(reply)) {
    return "That sounds interesting—what part of that build gave you the hardest time, and how did you debug it?";
  }
  if (isTeamworkExample) {
    return "How did your teammates react when that happened, and what would you do differently next time?";
  }

  const earlierConversation = previousMessages.map((message) => message.text).join(" ");
  if (
    turnNumber >= 3 &&
    !/\b(?:availability|joining|notice|stipend|ctc|salary)\b/i.test(earlierConversation)
  ) {
    return "As we chat about the role, what does your availability look like around college or other commitments, and have you thought about a fair fresher stipend or CTC range?";
  }
  if (turnNumber >= 2 && !/\b(?:why|interested|role|company|team)\b/i.test(earlierConversation)) {
    return `What interests you about a ${role} role, and what kind of team would help you do your best work?`;
  }
  return "Could you share a little more about what you learned from that experience, and how you might use it in your next role?";
}

function MockInterviewPage() {
  const [targetRole, setTargetRole] = useState("Software Engineer");
  const [recruiterVibe, setRecruiterVibe] = useState<RecruiterVibe>(RECRUITER_VIBES[0]);
  const [studentName, setStudentName] = useState("");
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [conversationHydrated, setConversationHydrated] = useState(false);
  const [savedRecruiterNotes, setSavedRecruiterNotes] = useState<RecruiterNotes | null>(null);
  const restoredConversation = useRef(false);
  const skipConversationPersist = useRef(false);
  const askHr = useServerFn(askMentor);

  useEffect(() => {
    const savedValue = loadMockInterviewConversation();
    const saved = parseSavedMockInterviewConversation(savedValue);
    if (saved) {
      restoredConversation.current = true;
      setMessages(saved.messages);
      setTargetRole(saved.targetRole);
      setRecruiterVibe(saved.recruiterVibe);
      setSavedRecruiterNotes(saved.recruiterNotes);
    } else if (savedValue !== null) {
      clearMockInterviewConversation();
    }
    setConversationHydrated(true);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getAuthenticatedProfile(),
      getAuthenticatedSkillProgress(),
      getAuthenticatedVerificationRecords({ latestOnly: false }),
    ])
      .then(([profile, authenticatedSkills, verificationRecords]) => {
        if (!active) return;
        setAuthenticatedUserId(profile.user.id);
        const role = profile.student?.targetRole?.trim();
        if (role && role.toLowerCase() !== "student" && !restoredConversation.current) {
          setTargetRole(role);
        }
        setStudentName(profile.student?.name?.trim() ?? "");
        setSkills(authenticatedSkills);
        setRecords(verificationRecords);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setLoadError(
          cause instanceof Error
            ? cause.message
            : "Could not load your verified interview context.",
        );
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const verifiedSkills = useMemo(
    () => skills.filter((skill) => skill.status === "verified"),
    [skills],
  );
  const verifiedRecords = useMemo(
    () => records.filter((record) => record.outcome === "verified"),
    [records],
  );

  useEffect(() => {
    if (loadingProfile || !conversationHydrated || messages.length > 0) return;
    setMessages([
      {
        id: "opening",
        speaker: "hr",
        text: makeOpening(studentName, targetRole, skills, records),
      },
    ]);
  }, [
    conversationHydrated,
    loadingProfile,
    messages.length,
    records,
    skills,
    studentName,
    targetRole,
  ]);

  const roleOptions = Array.from(new Set([targetRole, ...ROLE_OPTIONS]));
  const studentMessages = messages.filter((message) => message.speaker === "student");
  const joinedAnswers = studentMessages.map((message) => message.text).join(" ");
  const clarityCount = studentMessages.filter(
    (message) => message.text.trim().split(/\s+/).length >= 18,
  ).length;
  const projectName = projectNameFrom(records);
  const hasConcreteEvidence = Boolean(
    (projectName && joinedAnswers.toLowerCase().includes(projectName.toLowerCase())) ||
    verifiedSkills.some((skill) =>
      joinedAnswers.toLowerCase().includes(skill.name.toLowerCase()),
    ) ||
    /\b\d+(?:\.\d+)?%?\b/.test(joinedAnswers),
  );
  const latestReply = studentMessages[studentMessages.length - 1]?.text ?? "";
  const communicationClarity = !studentMessages.length
    ? "Your conversation is just getting started."
    : `${clarityCount} of ${studentMessages.length} replies have enough detail to develop a clear example.`;
  const concreteEvidenceNote = hasConcreteEvidence
    ? "You have referenced a specific skill, verified project, or measurable result."
    : "No specific verified artifact or measurable result has come up yet.";
  const actionableTip = !studentMessages.length
    ? "Share one real example, then explain what you personally did and what changed."
    : latestReply.trim().split(/\s+/).length < 18
      ? "Add one specific moment: what was happening, what you did, and what changed as a result."
      : !hasConcreteEvidence
        ? "Ground your next example in a verified project, skill, tool, or measurable outcome."
        : "Make your individual decision or contribution explicit, then close with the result or learning.";
  const liveRecruiterNotes = useMemo<RecruiterNotes>(
    () => ({
      communicationClarity,
      concreteEvidence: concreteEvidenceNote,
      actionableTip,
      messageCount: messages.length,
    }),
    [actionableTip, communicationClarity, concreteEvidenceNote, messages.length],
  );
  const recruiterNotes =
    savedRecruiterNotes?.messageCount === messages.length
      ? savedRecruiterNotes
      : liveRecruiterNotes;

  useEffect(() => {
    if (!conversationHydrated || messages.length === 0) return;
    if (skipConversationPersist.current) {
      skipConversationPersist.current = false;
      return;
    }
    saveMockInterviewConversation({
      messages,
      targetRole,
      recruiterVibe,
      recruiterNotes: liveRecruiterNotes,
    });
  }, [conversationHydrated, liveRecruiterNotes, messages, recruiterVibe, targetRole]);

  const startNewConversation = () => {
    clearMockInterviewConversation();
    skipConversationPersist.current = true;
    setSavedRecruiterNotes(null);
    setDraft("");
    setMessages([
      {
        id: `opening-${Date.now()}`,
        speaker: "hr",
        text: makeOpening(studentName, targetRole, skills, records),
      },
    ]);
  };

  const requestReply = async (text: string, history: typeof messages) => {
    const lastAnswer = [...history].reverse().find((item) => item.speaker === "student")?.text;
    setSending(true);
    try {
      const interviewerPrompt = [
        "You are the campus HR interviewer in an ongoing, adaptive mock interview. Do not use a numbered script.",
        `Target role: ${targetRole}. Recruiter vibe: ${recruiterVibe}.`,
        `Recent conversation: ${
          history
            .slice(-6)
            .map((item) => `${item.speaker}: ${item.text}`)
            .join("\n") || "The interview has just opened."
        }`,
        `Latest student message: "${text}".`,
        isDoubt(text)
          ? "Step briefly out of interviewer mode and answer this doubt directly with practical, India-grounded fresher advice. Distinguish stipend from annual CTC where relevant, then invite the student to continue."
          : "Reply in 2–4 short natural sentences: acknowledge the answer and ask one adaptive follow-up. Probe project/tool mentions for ownership and trade-offs; for brief or generic replies request one concrete example; for teamwork, deadlines, or mistakes ask about collaboration and accountability. As the conversation evolves, naturally explore role fit and availability or fresher compensation.",
        "Be supportive, concise, and do not invent facts about the student.",
      ].join("\n");
      const response = await unwrapServerFnResponse(
        await askHr({ data: { userMessage: interviewerPrompt } }),
      );
      if (isRateLimitPayload(response)) {
        setMessages((current) => [
          ...current,
          { id: `hr-limited-${Date.now()}`, speaker: "hr", text: response.error },
        ]);
        return;
      }
      setMessages((current) => [
        ...current,
        {
          id: `hr-${Date.now()}`,
          speaker: "hr",
          text: response.message.trim(),
        },
      ]);
    } catch {
      const fallback = isDoubt(text)
        ? `${makeLocalDoubtResponse(text, lastAnswer)}\n\nWhenever you're ready, let's pick up our conversation right where we paused.`
        : makeFollowUp(
            text,
            history.filter((item) => item.speaker === "student").length + 1,
            history,
            targetRole,
          );
      setMessages((current) => [
        ...current,
        { id: `hr-fallback-${Date.now()}`, speaker: "hr", text: fallback, degraded: true },
      ]);
    } finally {
      setSending(false);
    }
  };

  const retry = async (messageId: string) => {
    if (sending) return;
    const lastStudent = [...messages].reverse().find((item) => item.speaker === "student");
    if (!lastStudent) return;
    const history = messages.filter((item) => item.id !== messageId);
    setMessages(history);
    await requestReply(lastStudent.text, history);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;
    setDraft("");
    const message = { id: `student-${Date.now()}`, speaker: "student" as const, text };
    const history = messages;
    const lastAnswer = [...studentMessages].at(-1)?.text;
    try {
      recordWeeklyHrDefenseReply(undefined, authenticatedUserId ?? undefined);
    } catch (error) {
      console.error("Could not save weekly HR defense progress.", error);
      toast.error("Your reply was sent, but weekly quest progress could not be saved.");
    }

    if (DOUBT_STARTERS.includes(text)) {
      setMessages((current) => [
        ...current,
        message,
        {
          id: `hr-fast-${Date.now()}`,
          speaker: "hr",
          text: `${makeLocalDoubtResponse(text, lastAnswer)}\n\nWhenever you're ready, let's pick up our conversation right where we paused.`,
        },
      ]);
      return;
    }

    setMessages((current) => [...current, message]);
    await requestReply(text, history);
  };

  return (
    <AppShell>
      <div className="space-y-6 pb-8">
        <header className="portal-obsidian portal-frame relative isolate overflow-hidden rounded-3xl p-5 shadow-sm sm:p-8">
          <EditorialRibbonAccent className="h-36 w-full max-w-4xl opacity-30" />
          <div className="relative z-10 grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.85fr)] lg:items-center">
            <div className="max-w-2xl space-y-4">
              <p className="editorial-pill font-mono text-[10px] font-bold uppercase tracking-[0.15em]">
                LIVE HR CONVERSATION / RECRUITER SIMULATOR
              </p>
              <div>
                <h1 className="editorial-display text-balance text-slate-50">
                  AI HR Mock Interview
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">
                  A relaxed, adaptive conversation grounded in your verified work. Answer naturally,
                  ask a question whenever you need, and explore the topics that matter to you.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-500/40 pt-4">
                <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold text-slate-50">
                  {verifiedSkills.length} verified skills
                </span>
                <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold text-slate-50">
                  {verifiedRecords.length} verified artifacts
                </span>
                <span className="glass-pill rounded-full px-3 py-1.5 text-xs font-semibold text-slate-50">
                  Natural conversation · no question script
                </span>
              </div>
            </div>
            <div className="glass-card flex w-full min-w-0 flex-col gap-3 rounded-2xl border p-4">
              <label className="glass-pill flex min-w-0 flex-col items-start gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-50">
                <span>Target role</span>
                <select
                  aria-label="Target role"
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.currentTarget.value)}
                  className="w-full min-w-0 cursor-pointer bg-transparent text-left text-slate-50 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  {roleOptions.map((role) => (
                    <option key={role} value={role} className="bg-slate-950 text-slate-50">
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label className="glass-pill flex min-w-0 flex-col items-start gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-50">
                <span>Recruiter vibe</span>
                <select
                  aria-label="Recruiter vibe"
                  value={recruiterVibe}
                  onChange={(event) => setRecruiterVibe(event.currentTarget.value as RecruiterVibe)}
                  className="w-full min-w-0 cursor-pointer bg-transparent text-left text-slate-50 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  {RECRUITER_VIBES.map((vibe) => (
                    <option key={vibe} value={vibe} className="bg-slate-950 text-slate-50">
                      {vibe}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </header>

        <div aria-hidden="true" className="editorial-crosshair">
          <span>+</span>
          <span>+</span>
          <span>+</span>
          <span>+</span>
        </div>

        {loadError && (
          <p role="alert" className="rounded-xl bg-red-950/80 px-4 py-3 text-sm text-red-100">
            {loadError}
          </p>
        )}

        <section
          aria-label="AI HR conversation workspace"
          className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]"
        >
          <div className="glass-card min-w-0 overflow-hidden rounded-3xl border">
            <div className="glass-panel flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-4 sm:px-5">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <Bot className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">Your recruiter</p>
                  <p className="text-xs text-muted-foreground">
                    {recruiterVibe} · {targetRole}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                disabled={!conversationHydrated || loadingProfile || sending}
                onClick={startNewConversation}
              >
                <RefreshCw className="mr-1.5 h-4 w-4" /> New conversation
              </Button>
            </div>

            <div
              aria-label="Interview conversation"
              aria-live="polite"
              className="max-h-[36rem] min-h-64 space-y-4 overflow-y-auto p-4 sm:p-5"
            >
              {loadingProfile ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading your profile and verified project context…
                </p>
              ) : (
                messages.map((message) => (
                  <article
                    key={message.id}
                    className={`flex gap-3 ${message.speaker === "student" ? "flex-row-reverse" : ""}`}
                  >
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                        message.speaker === "student"
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-foreground"
                      }`}
                    >
                      {message.speaker === "student" ? (
                        <UserRound className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Bot className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <div
                      className={`max-w-[88%] whitespace-pre-line rounded-2xl border px-4 py-3 text-sm leading-6 ${
                        message.speaker === "student"
                          ? "border-primary/20 bg-primary/5"
                          : "glass-panel border-border/70"
                      }`}
                    >
                      {message.text}
                      {message.degraded && (
                        <span className="mt-2 block rounded-lg bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning-foreground">
                          <span className="block">
                            AI is busy right now. This is a short saved answer.
                          </span>
                          {message.id === messages[messages.length - 1]?.id && (
                            <button
                              type="button"
                              onClick={() => void retry(message.id)}
                              disabled={sending}
                              className="mt-1 rounded-md border border-warning/40 px-2 py-0.5 font-semibold hover:bg-warning/10 disabled:opacity-60"
                            >
                              Try again
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  </article>
                ))
              )}
              {sending && (
                <p role="status" className="text-sm text-muted-foreground">
                  Recruiter is replying...
                </p>
              )}
            </div>

            <form
              className="space-y-3 border-t border-border/60 p-4 sm:p-5"
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage(draft);
              }}
            >
              <div className="flex flex-wrap gap-2" aria-label="Conversation starters">
                {DOUBT_STARTERS.map((starter) => (
                  <Button
                    key={starter}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-auto whitespace-normal rounded-2xl py-2 text-left text-xs"
                    disabled={sending || loadingProfile}
                    onClick={() => void sendMessage(starter)}
                  >
                    {starter}
                  </Button>
                ))}
              </div>
              <label htmlFor="mock-interview-message" className="block text-sm font-medium">
                Message the recruiter
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Textarea
                  id="mock-interview-message"
                  rows={3}
                  maxLength={2400}
                  value={draft}
                  disabled={sending || loadingProfile}
                  onChange={(event) => setDraft(event.currentTarget.value)}
                  placeholder="Reply naturally, or ask a question about interviews, CTC, or your next step."
                />
                <Button
                  type="submit"
                  className="shrink-0 self-end rounded-full"
                  disabled={!draft.trim() || sending || loadingProfile}
                >
                  Send <Send className="ml-1.5 h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Answers and doubts are welcome in the same conversation. Share only details you are
                comfortable discussing.
              </p>
            </form>
          </div>

          <aside className="space-y-4">
            <details className="glass-card group rounded-2xl border p-4 sm:p-5">
              <summary className="cursor-pointer list-none font-semibold marker:hidden">
                <span className="flex items-center justify-between gap-3">
                  <span>View HR Impression &amp; Tips</span>
                  <span
                    aria-hidden="true"
                    className="text-primary transition-transform group-open:rotate-180"
                  >
                    ↓
                  </span>
                </span>
              </summary>
              <div className="mt-4 space-y-3 border-t border-border/60 pt-4">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
                  Recruiter&apos;s private notes · practice view
                </p>
                <div className="glass-panel rounded-xl border p-3">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Communication clarity
                  </p>
                  <p className="mt-1 text-sm leading-5">{recruiterNotes.communicationClarity}</p>
                </div>
                <div className="glass-panel rounded-xl border p-3">
                  <p className="text-xs font-semibold text-muted-foreground">Concrete evidence</p>
                  <p className="mt-1 text-sm leading-5">{recruiterNotes.concreteEvidence}</p>
                </div>
                <div className="glass-panel rounded-xl border p-3">
                  <p className="text-xs font-semibold text-muted-foreground">One actionable tip</p>
                  <p className="mt-1 text-sm leading-5">{recruiterNotes.actionableTip}</p>
                </div>
              </div>
            </details>

            <section className="glass-card space-y-3 rounded-2xl border p-4 sm:p-5">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-muted-foreground">
                Verified context
              </p>
              {verifiedSkills.length === 0 && verifiedRecords.length === 0 ? (
                <p className="text-sm leading-5 text-muted-foreground">
                  No verified evidence is available yet. You can still talk about a real project and
                  clearly explain what you personally contributed.
                </p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {verifiedSkills.slice(0, 4).map((skill) => (
                    <li key={skill.id} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <span>{skill.name}</span>
                    </li>
                  ))}
                  {verifiedRecords.slice(0, 2).map((record) => (
                    <li key={record.id} className="flex items-start gap-2 text-muted-foreground">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <span className="line-clamp-2">{record.evidenceSummary}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="border-t border-border/60 pt-3 text-xs leading-5 text-muted-foreground">
                This is practice guidance, not a hiring decision. Be honest about your experience
                and compensation expectations.
              </p>
            </section>
          </aside>
        </section>
      </div>
    </AppShell>
  );
}
