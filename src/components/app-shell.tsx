import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, Camera, ChevronDown, Eye, EyeOff, LogOut, Menu, Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { BrandLogo } from "@/components/brand-logo";
import { ErrorReporter } from "@/components/error-reporter";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { toast } from "sonner";
import {
  confirmAccountEmailChange,
  getAuthenticatedSession,
  requestAccountEmailChange,
  signOut,
  updateAccountPassword,
} from "@/lib/supabase/auth";
import { getAuthenticatedProfile, saveAuthenticatedStudentProfile } from "@/lib/supabase/profile";
import {
  listMyEmployerRequests,
  markEmployerRequestsSeen,
  type EmployerRequest,
} from "@/lib/supabase/student-directory";
import {
  computeReadiness,
  getConnections,
  getDailyProofSprintState,
  getActiveUserId,
  getLocalPublicPassportSlug,
  getRecords,
  getSkills,
  getStudent,
  isValidStudentAvatarDataUrl,
  MAX_STUDENT_AVATAR_DATA_URL_LENGTH,
  saveStudent,
  setDailyProofSprintLeaderboardOptIn,
  type DailyProofSprintState,
  type Student,
} from "@/lib/skillbridge-store";
import { scoreFactors } from "@/lib/skillbridge-evidence";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/connections", label: "Connections" },
  { to: "/resume-scan", label: "Resume scan" },
  { to: "/skills", label: "Skill gap" },
  { to: "/verify", label: "Verify" },
  { to: "/evidence", label: "Evidence" },
  { to: "/roadmap", label: "Roadmap" },
  { to: "/resume", label: "Resume" },
  { to: "/interview", label: "AI chatbot" },
  { to: "/mock-interview", label: "Mock HR" },
  { to: "/jobs", label: "Jobs" },
] as const;
const PRIMARY_NAV = NAV.slice(0, 8);
const MORE_NAV = NAV.slice(8);

function getStudentInitials(name?: string): string {
  const initials = name
    ?.trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  return initials || "SB";
}

function getReadinessRange(student: Student | null) {
  const skills = getSkills();
  const connectedAccountCount = getConnections().filter(
    (connection) => connection.connected,
  ).length;
  return computeReadiness(
    skills,
    scoreFactors(skills, student?.targetRole, connectedAccountCount, getRecords()),
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("The selected photo could not be read."));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("The selected photo could not be read."));
    reader.readAsDataURL(file);
  });
}

async function resizeAvatarImage(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  if (file.size === 0 || file.size > 12 * 1024 * 1024) {
    throw new Error("Choose an image smaller than 12 MB.");
  }

  const source = await readFileAsDataUrl(file);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const loadedImage = new Image();
    loadedImage.onload = () => resolve(loadedImage);
    loadedImage.onerror = () => reject(new Error("The selected photo could not be decoded."));
    loadedImage.src = source;
  });
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("The selected photo has no usable image dimensions.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Photo resizing is not supported in this browser.");
  const cropSize = Math.min(image.naturalWidth, image.naturalHeight);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    image,
    (image.naturalWidth - cropSize) / 2,
    (image.naturalHeight - cropSize) / 2,
    cropSize,
    cropSize,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  for (const quality of [0.86, 0.76, 0.66, 0.56, 0.46, 0.36]) {
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (
      dataUrl.startsWith("data:image/jpeg;base64,") &&
      dataUrl.length <= MAX_STUDENT_AVATAR_DATA_URL_LENGTH &&
      isValidStudentAvatarDataUrl(dataUrl)
    ) {
      return dataUrl;
    }
  }
  throw new Error("This photo could not be compressed below the 80 KB profile limit.");
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const [student, setStudent] = useState<Student | null>(null);
  const [accountUser, setAccountUser] =
    useState<Awaited<ReturnType<typeof getAuthenticatedSession>>>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordVisibility, setPasswordVisibility] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailChangeRequested, setEmailChangeRequested] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const studentRef = useRef<Student | null>(null);
  const profileEditedRef = useRef(false);
  const profileSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingProfileRef = useRef<Student | null>(null);
  const profileSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [sprintState, setSprintState] = useState<DailyProofSprintState>(getDailyProofSprintState);
  const [publicPassportSlug, setPublicPassportSlug] = useState<string | null>(null);
  const [employerRequests, setEmployerRequests] = useState<EmployerRequest[] | null>(null);
  const [employerRequestsError, setEmployerRequestsError] = useState<string | null>(null);
  const [readinessRange, setReadinessRange] = useState({ low: 0, high: 7, verifiedProjects: 0 });

  const queueProfileSave = useCallback((profile: Student) => {
    profileSaveQueueRef.current = profileSaveQueueRef.current
      .catch(() => undefined)
      .then(() => saveAuthenticatedStudentProfile(profile));
    void profileSaveQueueRef.current.catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "We couldn't save your profile.");
    });
  }, []);
  const scheduleProfileSave = useCallback(
    (profile: Student) => {
      pendingProfileRef.current = profile;
      if (profileSaveTimerRef.current) clearTimeout(profileSaveTimerRef.current);
      profileSaveTimerRef.current = setTimeout(() => {
        profileSaveTimerRef.current = null;
        const pendingProfile = pendingProfileRef.current;
        pendingProfileRef.current = null;
        if (pendingProfile) queueProfileSave(pendingProfile);
      }, 350);
    },
    [queueProfileSave],
  );

  useEffect(() => {
    const refreshProfile = () => {
      const nextStudent = getStudent();
      studentRef.current = nextStudent;
      setStudent(nextStudent);
      setSprintState(getDailyProofSprintState());
      setPublicPassportSlug(getLocalPublicPassportSlug());
      setReadinessRange(getReadinessRange(nextStudent));
    };
    refreshProfile();
    let cancelled = false;
    void getAuthenticatedSession()
      .then((user) => {
        if (!cancelled) setAccountUser(user);
        // Pass the user so the profile lookup does not check auth a second time.
        return user ? getAuthenticatedProfile(user) : null;
      })
      .then((result) => {
        if (cancelled || !result?.student || profileEditedRef.current) return;
        studentRef.current = result.student;
        saveStudent(result.student);
        setStudent(result.student);
        setReadinessRange(getReadinessRange(result.student));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "We couldn't load your profile.");
        }
      });
    window.addEventListener("storage", refreshProfile);
    window.addEventListener("skillbridge:student-updated", refreshProfile);
    return () => {
      cancelled = true;
      if (profileSaveTimerRef.current) {
        clearTimeout(profileSaveTimerRef.current);
        profileSaveTimerRef.current = null;
        const pendingProfile = pendingProfileRef.current;
        pendingProfileRef.current = null;
        if (pendingProfile) queueProfileSave(pendingProfile);
      }
      window.removeEventListener("storage", refreshProfile);
      window.removeEventListener("skillbridge:student-updated", refreshProfile);
    };
  }, [queueProfileSave]);

  useEffect(() => {
    if (!accountUser) {
      setEmployerRequests(null);
      return;
    }
    // Load these only when the profile dialog opens, not on every page.
    if (!profileOpen) return;
    let active = true;
    setEmployerRequestsError(null);
    listMyEmployerRequests()
      .then((requests) => {
        if (active) setEmployerRequests(requests);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setEmployerRequests([]);
        setEmployerRequestsError(
          error instanceof Error ? error.message : "We couldn't load your employer requests.",
        );
      });
    return () => {
      active = false;
    };
  }, [accountUser, profileOpen]);

  useEffect(() => {
    if (!profileOpen || !employerRequests) return;
    if (!employerRequests.some((request) => !request.seenAt)) return;
    let active = true;
    markEmployerRequestsSeen()
      .then(() => {
        if (!active) return;
        const seenAt = new Date().toISOString();
        setEmployerRequests(
          (current) =>
            current?.map((request) => (request.seenAt ? request : { ...request, seenAt })) ??
            current,
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [profileOpen, employerRequests]);

  const unseenEmployerRequestCount =
    employerRequests?.filter((request) => !request.seenAt).length ?? 0;

  const profileForm = student ?? {
    name: "",
    yearOfStudy: "",
    targetRole: "",
    createdAt: new Date().toISOString(),
  };
  const emailIdentity = accountUser?.identities?.some((identity) => identity.provider === "email");
  const isGoogleOnlyAccount = accountUser?.app_metadata?.provider === "google" && !emailIdentity;
  const hasPassword = accountUser?.user_metadata?.has_password === true;
  const currentEmail = accountUser?.email ?? profileForm.email ?? "";
  const hasActiveSession = Boolean(accountUser || getActiveUserId());

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await signOut();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't reach the sign-out service.",
      );
    } finally {
      setAccountUser(null);
      setProfileOpen(false);
      setLoggingOut(false);
      toast.success("Signed out");
      void navigate({ to: "/auth", search: { intent: "login" } });
    }
  };

  const handlePasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordFeedback(null);
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      const updatedUser = await updateAccountPassword(currentPassword, newPassword);
      setAccountUser(updatedUser);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordFeedback("Password updated successfully.");
      toast.success("Password updated");
    } catch (error) {
      const message = error instanceof Error ? error.message : "We couldn't update your password.";
      setPasswordError(message);
      toast.error(message);
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleRequestEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEmailError(null);
    setEmailFeedback(null);
    if (newEmail.trim().toLowerCase() === currentEmail.toLowerCase()) {
      setEmailError("Enter an email address different from your current email.");
      return;
    }
    setEmailSaving(true);
    try {
      await requestAccountEmailChange(newEmail);
      setNewEmail(newEmail.trim());
      setEmailCode("");
      setEmailChangeRequested(true);
      setEmailFeedback("Enter the 6-digit code sent to your new email address.");
      toast.success("Verification code sent");
    } catch (error) {
      const message = error instanceof Error ? error.message : "We couldn't send the code.";
      setEmailError(message);
      toast.error(message);
    } finally {
      setEmailSaving(false);
    }
  };

  const handleConfirmEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEmailError(null);
    setEmailFeedback(null);
    setEmailSaving(true);
    try {
      const updatedUser = await confirmAccountEmailChange(newEmail, emailCode);
      setAccountUser(updatedUser);
      if (studentRef.current) {
        const updatedStudent = { ...studentRef.current, email: updatedUser.email ?? newEmail };
        studentRef.current = updatedStudent;
        saveStudent(updatedStudent);
        setStudent(updatedStudent);
      }
      setEmailChangeRequested(false);
      setEmailCode("");
      setNewEmail("");
      setEmailFeedback("Email address updated successfully.");
      toast.success("Email address updated");
    } catch (error) {
      const message = error instanceof Error ? error.message : "We couldn't verify the code.";
      setEmailError(message);
      toast.error(message);
    } finally {
      setEmailSaving(false);
    }
  };

  const passwordInput = (
    label: "Current password" | "New password" | "Confirm new password",
    value: string,
    onChange: (value: string) => void,
    visible: boolean,
    toggle: () => void,
    autoComplete: "current-password" | "new-password",
  ) => (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      <span className="relative block">
        <input
          type={visible ? "text" : "password"}
          aria-label={label}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={hasPassword && label === "Current password"}
          minLength={label === "Current password" ? undefined : 8}
          className="h-10 w-full rounded-xl border border-input bg-background px-3 pr-11 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="button"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={toggle}
          className="absolute inset-y-0 right-2 grid w-8 place-items-center text-muted-foreground hover:text-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </span>
    </label>
  );
  const updateStudent = (updates: Partial<Student>) => {
    const nextStudent = {
      ...(studentRef.current ?? {
        name: "",
        yearOfStudy: "",
        targetRole: "",
        createdAt: new Date().toISOString(),
      }),
      ...updates,
    };
    profileEditedRef.current = true;
    studentRef.current = nextStudent;
    saveStudent(nextStudent);
    setStudent(nextStudent);
    setReadinessRange(getReadinessRange(nextStudent));
    scheduleProfileSave(nextStudent);
  };
  const updateStreakVisibility = (visible: boolean) => {
    try {
      setSprintState(setDailyProofSprintLeaderboardOptIn(visible));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't update streak visibility.");
    }
  };
  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      const avatarUrl = await resizeAvatarImage(file);
      updateStudent({ avatarUrl });
      toast.success("Profile photo updated");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "We couldn't update your profile photo.",
      );
    }
  };

  return (
    <div className="relative isolate min-h-screen">
      <div aria-hidden="true" className="ambient-mesh" />
      <header className="glass-header sticky top-0 z-40 border-b border-border/70 bg-card shadow-[0_1px_0_var(--border)] dark:bg-slate-950">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8 xl:h-16 xl:py-0">
          <Link
            to="/"
            className="flex min-h-11 shrink-0 items-center"
            aria-label="SkillBridge AI home"
          >
            <BrandLogo className="h-9 w-auto shrink-0 md:h-10" />
          </Link>
          <nav
            aria-label="Primary navigation"
            className="hidden min-w-0 flex-1 flex-nowrap items-center justify-center gap-0 overflow-x-auto rounded-full border border-border/80 bg-card/80 p-1 backdrop-blur-xl lg:flex dark:bg-slate-900/75"
          >
            {PRIMARY_NAV.map((item) => {
              const active = pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1 py-2 text-[10px] font-semibold transition-colors hover:-translate-y-px hover:bg-accent/70 xl:px-1.5 xl:text-[11px]",
                    active
                      ? "bg-slate-900 text-white shadow-sm dark:bg-slate-700 dark:text-white"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="mr-1 text-teal drop-shadow-[0_0_6px_rgba(34,211,238,0.8)] dark:text-cyan-300"
                    >
                      •
                    </span>
                  )}
                  {item.label}
                </Link>
              );
            })}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="More navigation"
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1 py-2 text-[10px] font-semibold transition-colors hover:bg-accent/70 xl:px-1.5 xl:text-[11px]",
                    MORE_NAV.some((item) => pathname.startsWith(item.to))
                      ? "bg-slate-900 text-white shadow-sm dark:bg-slate-700"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  More <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-40">
                {MORE_NAV.map((item) => {
                  const active = pathname.startsWith(item.to);
                  return (
                    <DropdownMenuItem key={item.to} asChild>
                      <Link
                        to={item.to}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "w-full whitespace-nowrap",
                          active && "font-semibold text-primary",
                        )}
                      >
                        {item.label}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
            <Sheet>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-label="Open primary navigation"
                  className="glass-pill grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border/80 text-foreground transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
                >
                  <Menu aria-hidden="true" className="h-4 w-4" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[min(20rem,85vw)] overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>SkillBridge AI</SheetTitle>
                  <SheetDescription>Navigate your career readiness workspace.</SheetDescription>
                </SheetHeader>
                <nav aria-label="Mobile primary navigation" className="mt-6 grid gap-1">
                  {NAV.map((item) => {
                    const active = pathname.startsWith(item.to);
                    return (
                      <SheetClose key={item.to} asChild>
                        <Link
                          to={item.to}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex min-h-11 items-center rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-accent/70",
                            active
                              ? "bg-primary-soft text-primary"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {item.label}
                        </Link>
                      </SheetClose>
                    );
                  })}
                </nav>
                <div className="mt-6 flex items-center justify-between rounded-xl border border-border/70 px-3 py-2">
                  <span className="text-sm font-semibold">Theme</span>
                  <ThemeToggle />
                </div>
              </SheetContent>
            </Sheet>
            <Link
              to="/verify"
              search={{ skill: undefined }}
              aria-label="Verify a skill with proof"
              className="glass-pill inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-foreground transition-colors hover:border-primary/40 hover:bg-card dark:hover:bg-slate-800 sm:min-h-0"
            >
              <span className="sm:hidden">Verify</span>
              <span className="hidden sm:inline">Verify proof</span>
              <ArrowUpRight aria-hidden="true" className="hidden h-3.5 w-3.5 sm:ml-1 sm:block" />
            </Link>
            <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
              <div className="flex shrink-0 items-center gap-2">
                <div className="hidden text-right xl:block">
                  <p className="max-w-36 truncate text-xs font-semibold text-foreground">
                    {student?.name || "Your profile"}
                  </p>
                  <span className="glass-pill inline-flex rounded-full px-2 py-0.5 font-mono text-[9px] font-bold text-foreground">
                    {readinessRange.low}–{readinessRange.high}% readiness
                  </span>
                </div>
                <DialogTrigger asChild>
                  <span className="relative inline-flex shrink-0">
                    <button
                      type="button"
                      aria-label="Open student profile"
                      title={
                        unseenEmployerRequestCount > 0
                          ? `${unseenEmployerRequestCount} new employer request${unseenEmployerRequestCount === 1 ? "" : "s"}`
                          : undefined
                      }
                      className="glass-pill grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border border-border/80 bg-background text-xs font-bold text-foreground shadow-sm transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {student?.avatarUrl ? (
                        <img
                          src={student.avatarUrl}
                          alt="Profile photo"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span aria-hidden="true">{getStudentInitials(student?.name)}</span>
                      )}
                    </button>
                    {unseenEmployerRequestCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background"
                      >
                        {unseenEmployerRequestCount > 9 ? "9+" : unseenEmployerRequestCount}
                      </span>
                    )}
                  </span>
                </DialogTrigger>
              </div>
              <DialogContent className="glass-card z-[60] max-h-[88vh] max-w-2xl overflow-y-auto rounded-3xl border p-5 text-foreground shadow-2xl sm:p-7">
                <DialogHeader>
                  <DialogTitle className="font-display text-xl font-bold">
                    Student profile
                  </DialogTitle>
                  <DialogDescription>
                    Update the details used across your SkillBridge experience.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-6">
                  <section aria-label="Profile photo" className="flex items-center gap-4">
                    <div className="glass-pill grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border border-border/80 bg-background text-lg font-bold text-foreground">
                      {student?.avatarUrl ? (
                        <img
                          src={student.avatarUrl}
                          alt="Student profile photo"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span aria-hidden="true">{getStudentInitials(student?.name)}</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Profile photo</p>
                      <p className="text-xs text-muted-foreground">
                        PNG, JPEG, or WebP. Resized to 256 × 256 and compressed below 80 KB.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          id="student-avatar-file"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          aria-label="Upload profile photo"
                          className="sr-only"
                          tabIndex={-1}
                          onChange={(event) => void handleAvatarChange(event)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => document.getElementById("student-avatar-file")?.click()}
                          className="glass-pill inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-foreground transition hover:border-primary/50"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Upload photo
                        </Button>
                        {student?.avatarUrl && (
                          <button
                            type="button"
                            onClick={() => updateStudent({ avatarUrl: undefined })}
                            className="glass-pill inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-foreground transition hover:border-destructive/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove photo
                          </button>
                        )}
                      </div>
                    </div>
                  </section>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>Full name</span>
                      <input
                        type="text"
                        aria-label="Full name"
                        value={profileForm.name}
                        onChange={(event) => updateStudent({ name: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>Target role</span>
                      <input
                        type="text"
                        aria-label="Target role"
                        list="student-target-roles"
                        value={profileForm.targetRole}
                        onChange={(event) => updateStudent({ targetRole: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <datalist id="student-target-roles">
                        <option value="Frontend Engineer" />
                        <option value="Full-Stack Engineer" />
                        <option value="Backend Engineer" />
                        <option value="AI / ML Engineer" />
                        <option value="Data Analyst" />
                      </datalist>
                    </label>
                    <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                      <span>Bio</span>
                      <textarea
                        aria-label="Bio"
                        value={profileForm.bio ?? ""}
                        onChange={(event) => updateStudent({ bio: event.target.value })}
                        rows={3}
                        className="w-full rounded-xl border border-input bg-background px-3 py-2 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>Preferred city / location</span>
                      <select
                        aria-label="Preferred city / location"
                        value={profileForm.preferredLocation ?? ""}
                        onChange={(event) =>
                          updateStudent({ preferredLocation: event.target.value })
                        }
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">Select a location</option>
                        {[
                          "Chennai",
                          "Bengaluru",
                          "Hyderabad",
                          "Pune",
                          "Mumbai",
                          "Delhi NCR",
                          "Remote",
                        ].map((location) => (
                          <option key={location} value={location}>
                            {location}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>Experience level</span>
                      <select
                        aria-label="Experience level"
                        value={profileForm.experienceLevel ?? ""}
                        onChange={(event) => updateStudent({ experienceLevel: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">Select experience level</option>
                        {["Fresher (0–1 yr)", "1–2 years", "2+ years"].map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>Graduation year</span>
                      <select
                        aria-label="Graduation year"
                        value={profileForm.graduationYear ?? ""}
                        onChange={(event) => updateStudent({ graduationYear: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">Select graduation year</option>
                        {Array.from({ length: 10 }, (_, index) =>
                          String(new Date().getFullYear() - 3 + index),
                        ).map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-sm font-medium">
                      <span>GitHub URL</span>
                      <input
                        type="url"
                        aria-label="GitHub URL"
                        value={profileForm.githubUrl ?? ""}
                        onChange={(event) => updateStudent({ githubUrl: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                      <span>Portfolio URL</span>
                      <input
                        type="url"
                        aria-label="Portfolio URL"
                        value={profileForm.portfolioUrl ?? ""}
                        onChange={(event) => updateStudent({ portfolioUrl: event.target.value })}
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                  </div>

                  <section className="space-y-3 rounded-2xl border border-border/60 bg-background/50 p-4">
                    <p className="text-sm font-semibold">Visibility preferences</p>
                    <label className="flex items-start gap-3 text-sm font-medium">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label="Show my profile to employers"
                        checked={student?.visibleToEmployers !== false}
                        onChange={(event) =>
                          updateStudent({ visibleToEmployers: event.target.checked })
                        }
                        className="mt-0.5 h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                      <span>
                        <span className="block">Show my profile to employers</span>
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          When this is off, you do not appear on the employers page. Your own
                          dashboard and proof stay the same.
                        </span>
                      </span>
                    </label>
                    <label className="flex items-start gap-3 text-sm font-medium">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label="Show public proof link in profile actions"
                        checked={student?.publicProofVisible ?? Boolean(publicPassportSlug)}
                        disabled={!publicPassportSlug}
                        onChange={(event) =>
                          updateStudent({ publicProofVisible: event.target.checked })
                        }
                        className="mt-0.5 h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                      <span>
                        <span className="block">Show public proof link in profile actions</span>
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          This controls the link shown here; the portfolio itself remains accessible
                          to anyone with its URL.
                        </span>
                      </span>
                    </label>
                    <label className="flex items-center gap-3 text-sm font-medium">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label="Show my streak on Campus Track Leaderboard"
                        checked={sprintState.optInTrackLeaderboard}
                        onChange={(event) => updateStreakVisibility(event.target.checked)}
                        className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                      Show my streak on Campus Track Leaderboard
                    </label>
                  </section>

                  <section
                    aria-label="Employer requests"
                    className="space-y-3 rounded-2xl border border-border/60 bg-background/50 p-4"
                  >
                    <p className="text-sm font-semibold">Employer requests</p>
                    {employerRequestsError && (
                      <p className="text-sm text-muted-foreground">{employerRequestsError}</p>
                    )}
                    {!employerRequestsError && employerRequests === null && (
                      <p className="text-sm text-muted-foreground">Loading requests…</p>
                    )}
                    {employerRequests && employerRequests.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        No employer has asked for an intro yet.
                      </p>
                    )}
                    {employerRequests && employerRequests.length > 0 && (
                      <ul className="space-y-2">
                        {employerRequests.map((request) => (
                          <li
                            key={request.id}
                            className="rounded-xl border border-border/60 bg-card p-3 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">
                                {request.employerName || "An employer"}
                              </span>
                              {request.employerEmail && (
                                <a
                                  href={`mailto:${request.employerEmail}`}
                                  className="text-xs text-primary underline"
                                >
                                  {request.employerEmail}
                                </a>
                              )}
                              {!request.seenAt && (
                                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                                  New
                                </span>
                              )}
                              <span className="ml-auto text-xs text-muted-foreground">
                                {request.createdAt
                                  ? new Date(request.createdAt).toLocaleDateString("en-GB", {
                                      day: "numeric",
                                      month: "short",
                                      year: "numeric",
                                    })
                                  : ""}
                              </span>
                            </div>
                            <p className="mt-1 whitespace-pre-line text-muted-foreground">
                              {request.message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section aria-label="Account Security" className="space-y-3">
                    <h3 className="text-sm font-semibold">Account Security</h3>
                    <details className="rounded-2xl border border-border/60 bg-background/50 p-4">
                      <summary className="cursor-pointer text-sm font-semibold">
                        {hasPassword ? "Change Password" : "Set Password (No Password Set Yet)"}
                      </summary>
                      <form
                        className="mt-4 space-y-3"
                        onSubmit={(event) => void handlePasswordChange(event)}
                      >
                        {!hasPassword ? (
                          <p className="rounded-xl bg-muted/70 px-3 py-2 text-sm text-muted-foreground">
                            {isGoogleOnlyAccount
                              ? "Managed via Google Sign-In. You can set a password without a current password."
                              : "No password is set yet. Set one to sign in with your email and password."}
                          </p>
                        ) : (
                          passwordInput(
                            "Current password",
                            currentPassword,
                            setCurrentPassword,
                            passwordVisibility.current,
                            () =>
                              setPasswordVisibility((visibility) => ({
                                ...visibility,
                                current: !visibility.current,
                              })),
                            "current-password",
                          )
                        )}
                        {passwordInput(
                          "New password",
                          newPassword,
                          setNewPassword,
                          passwordVisibility.new,
                          () =>
                            setPasswordVisibility((visibility) => ({
                              ...visibility,
                              new: !visibility.new,
                            })),
                          "new-password",
                        )}
                        {passwordInput(
                          "Confirm new password",
                          confirmNewPassword,
                          setConfirmNewPassword,
                          passwordVisibility.confirm,
                          () =>
                            setPasswordVisibility((visibility) => ({
                              ...visibility,
                              confirm: !visibility.confirm,
                            })),
                          "new-password",
                        )}
                        {passwordError && (
                          <p role="alert" className="text-sm text-destructive">
                            {passwordError}
                          </p>
                        )}
                        {passwordFeedback && (
                          <p role="status" className="text-sm text-success">
                            {passwordFeedback}
                          </p>
                        )}
                        <Button type="submit" className="rounded-full" disabled={passwordSaving}>
                          {passwordSaving ? "Updating..." : "Update Password"}
                        </Button>
                      </form>
                    </details>

                    <details className="rounded-2xl border border-border/60 bg-background/50 p-4">
                      <summary className="cursor-pointer text-sm font-semibold">
                        Change Email
                      </summary>
                      <p className="mt-3 text-sm text-muted-foreground">
                        Current email:{" "}
                        <span className="font-medium text-foreground">
                          {currentEmail || "Unavailable"}
                        </span>
                      </p>
                      {!emailChangeRequested ? (
                        <form
                          className="mt-3 space-y-3"
                          onSubmit={(event) => void handleRequestEmailChange(event)}
                        >
                          <label className="block space-y-1.5 text-sm font-medium">
                            <span>New email address</span>
                            <input
                              type="email"
                              aria-label="New email address"
                              autoComplete="email"
                              value={newEmail}
                              onChange={(event) => setNewEmail(event.target.value)}
                              required
                              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          <Button type="submit" className="rounded-full" disabled={emailSaving}>
                            {emailSaving ? "Sending..." : "Send Verification Code"}
                          </Button>
                        </form>
                      ) : (
                        <form
                          className="mt-3 space-y-3"
                          onSubmit={(event) => void handleConfirmEmailChange(event)}
                        >
                          <label className="block space-y-1.5 text-sm font-medium">
                            <span>6-digit verification code</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              aria-label="Email change verification code"
                              value={emailCode}
                              onChange={(event) =>
                                setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                              }
                              onPaste={(event) => {
                                event.preventDefault();
                                setEmailCode(
                                  event.clipboardData
                                    .getData("text")
                                    .replace(/\D/g, "")
                                    .slice(0, 6),
                                );
                              }}
                              maxLength={6}
                              pattern="[0-9]{6}"
                              required
                              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          <Button
                            type="submit"
                            className="rounded-full"
                            disabled={emailSaving || emailCode.length !== 6}
                          >
                            {emailSaving ? "Confirming..." : "Confirm New Email"}
                          </Button>
                        </form>
                      )}
                      {emailError && (
                        <p role="alert" className="mt-3 text-sm text-destructive">
                          {emailError}
                        </p>
                      )}
                      {emailFeedback && (
                        <p role="status" className="mt-3 text-sm text-success">
                          {emailFeedback}
                        </p>
                      )}
                    </details>
                  </section>

                  <section aria-label="Profile actions" className="flex flex-wrap gap-2">
                    <Link
                      to="/resume"
                      onClick={() => setProfileOpen(false)}
                      className="glass-pill rounded-full px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/50"
                    >
                      View &amp; export resume
                    </Link>
                    {publicPassportSlug && student?.publicProofVisible !== false && (
                      <Link
                        to="/p/$slug"
                        params={{ slug: publicPassportSlug }}
                        onClick={() => setProfileOpen(false)}
                        className="glass-pill rounded-full px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/50"
                      >
                        Public proof portfolio
                      </Link>
                    )}
                    <Link
                      to="/onboarding"
                      onClick={() => setProfileOpen(false)}
                      className="glass-pill rounded-full px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/50"
                    >
                      Edit full onboarding setup
                    </Link>
                  </section>
                  {hasActiveSession && (
                    <div className="border-t border-border/60 pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-full text-destructive hover:text-destructive"
                        onClick={() => void handleLogout()}
                        disabled={loggingOut}
                      >
                        <LogOut aria-hidden="true" className="h-4 w-4" />
                        {loggingOut ? "Logging out…" : "Log out"}
                      </Button>
                    </div>
                  )}
                </div>
              </DialogContent>
            </Dialog>
            <ThemeToggle className="hidden sm:inline-flex" />
          </div>
        </div>
      </header>
      <ErrorReporter />
      <main className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{children}</main>
      <footer className="app-footer relative z-10 border-t px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs">
          <span>SkillBridge AI · Evidence-backed career readiness</span>
          <Link
            to="/campus"
            className="footer-link inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline sm:min-h-9"
          >
            Track readiness overview
          </Link>
        </div>
      </footer>
    </div>
  );
}
