import { supabase } from "./supabase";
import { cacheLegacyStudentAvatarFromAuthUser, setActiveUserId } from "../skillbridge-store";
import { clearAllSupabaseAuthCookies } from "./browser-cookies";

export type AuthIntent = "login" | "onboarding";

type OnboardingProfileDetails = {
  name?: string | null;
  educationLevel?: string | null;
  currentJobRole?: string | null;
  bio?: string | null;
  targetRole?: string | null;
};

export type LegacyAvatarAuthUser = {
  id: string;
  email?: string | null;
  created_at: string;
  user_metadata?: Record<string, unknown> | null;
};

const pendingAvatarSanitizations = new Map<string, Promise<void>>();
const sanitizedAvatarMetadata = new Map<string, string>();

export function authenticatedDestination(intent: string): "/dashboard" | "/onboarding" {
  return intent === "onboarding" ? "/onboarding" : "/dashboard";
}

export function isAccountAlreadyRegisteredError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return /already(?:\s+been)?\s+(?:registered|exists)|user already exists/i.test(message);
}

export function isEmailNotConfirmedError(error: unknown): boolean {
  return error instanceof Error && error.message.trim().toLowerCase() === "email not confirmed";
}

export function hasCompleteOnboardingProfile(profile: OnboardingProfileDetails | null): boolean {
  // Current role and bio are optional, so they must not send a student back to onboarding.
  return Boolean(
    profile && profile.name?.trim() && profile.educationLevel?.trim() && profile.targetRole?.trim(),
  );
}

export async function sanitizeLegacyAvatarMetadata<T extends LegacyAvatarAuthUser>(
  user: T,
): Promise<T> {
  const avatarUrl = cacheLegacyStudentAvatarFromAuthUser(user);
  if (!avatarUrl) return user;
  if (sanitizedAvatarMetadata.get(user.id) === avatarUrl) {
    return { ...user, user_metadata: { ...user.user_metadata, avatar_url: null } };
  }

  let pending = pendingAvatarSanitizations.get(user.id);
  if (!pending) {
    pending = (async () => {
      const { error } = await supabase.auth.updateUser({ data: { avatar_url: null } });
      if (error) throw error;
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) throw refreshError;
    })();
    pendingAvatarSanitizations.set(user.id, pending);
  }

  try {
    await pending;
    sanitizedAvatarMetadata.set(user.id, avatarUrl);
  } finally {
    if (pendingAvatarSanitizations.get(user.id) === pending) {
      pendingAvatarSanitizations.delete(user.id);
    }
  }
  return {
    ...user,
    user_metadata: { ...user.user_metadata, avatar_url: null },
  };
}

let pendingBrowserSession: Promise<Awaited<ReturnType<typeof loadAuthenticatedSession>>> | null =
  null;

async function loadAuthenticatedSession() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    if (error.message === "Auth session missing!") {
      setActiveUserId(null);
      return null;
    }

    setActiveUserId(null);
    throw error;
  }

  setActiveUserId(user?.id ?? null);
  return user ? await sanitizeLegacyAvatarMetadata(user) : user;
}

export function getAuthenticatedSession() {
  // Share one auth request between the calls that start together on a page.
  if (typeof window === "undefined") return loadAuthenticatedSession();
  if (!pendingBrowserSession) {
    pendingBrowserSession = loadAuthenticatedSession().finally(() => {
      pendingBrowserSession = null;
    });
  }
  return pendingBrowserSession;
}

export async function signUp(email: string, password: string) {
  clearAllSupabaseAuthCookies();
  return await supabase.auth.signUp({
    email,
    password,
    options: { data: { has_password: true } },
  });
}

export async function signInWithPassword(email: string, password: string) {
  clearAllSupabaseAuthCookies();
  const result = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (result.error) return result;

  const user = result.data.user;
  if (user) {
    setActiveUserId(user.id);
    await sanitizeLegacyAvatarMetadata(user);
  }
  if (user?.user_metadata?.has_password !== true) {
    const { error } = await supabase.auth.updateUser({ data: { has_password: true } });
    if (error) throw error;
  }
  return result;
}

export async function resendEmailOtp(email: string) {
  return await supabase.auth.resend({ type: "signup", email });
}

export async function verifyEmailCode(email: string, token: string) {
  clearAllSupabaseAuthCookies();
  const result = await supabase.auth.verifyOtp({ email, token, type: "signup" });
  if (!result.error && result.data.user) {
    setActiveUserId(result.data.user.id);
    await sanitizeLegacyAvatarMetadata(result.data.user);
  }
  return result;
}

export async function signInWithOtp(
  credentials: Parameters<typeof supabase.auth.signInWithOtp>[0],
) {
  clearAllSupabaseAuthCookies();
  return await supabase.auth.signInWithOtp(credentials);
}

export async function signInWithOAuth(
  credentials: Parameters<typeof supabase.auth.signInWithOAuth>[0],
) {
  clearAllSupabaseAuthCookies();
  return await supabase.auth.signInWithOAuth(credentials);
}

export async function updateAccountPassword(currentPassword: string, newPassword: string) {
  if (newPassword.length < 8) {
    throw new Error("New password must be at least 8 characters.");
  }

  const user = await getAuthenticatedSession();
  if (!user) throw new Error("Please sign in again before changing your password.");

  if (user.user_metadata?.has_password === true) {
    if (!user.email) throw new Error("Your account does not have an email address.");
    if (!currentPassword) throw new Error("Enter your current password.");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });
    if (signInError) {
      if (/invalid login credentials|invalid password/i.test(signInError.message)) {
        throw new Error("Your current password is incorrect.");
      }
      throw signInError;
    }
  }

  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    data: { has_password: true },
  });
  if (error) {
    if (/password.*(weak|short|characters)|weak password/i.test(error.message)) {
      throw new Error("New password must be at least 8 characters.");
    }
    throw error;
  }

  return {
    ...user,
    user_metadata: { ...user.user_metadata, has_password: true },
  };
}

export async function requestAccountEmailChange(newEmail: string) {
  const normalizedEmail = newEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("Enter a valid new email address.");
  }

  const { error } = await supabase.auth.updateUser({ email: normalizedEmail });
  if (error) throw error;
}

export async function confirmAccountEmailChange(newEmail: string, token: string) {
  if (!/^\d{6}$/.test(token)) {
    throw new Error("Enter the 6-digit email verification code.");
  }
  const normalizedEmail = newEmail.trim();
  const { data, error } = await supabase.auth.verifyOtp({
    email: normalizedEmail,
    token,
    type: "email_change",
  });
  if (error) throw error;
  if (!data.user) throw new Error("Email verification did not return an updated account.");
  return data.user;
}

export async function exchangeOAuthCallbackCode(code: string) {
  if (!code.trim()) throw new Error("OAuth callback is missing its authorization code.");

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;

  const user = data.user ?? data.session?.user;
  if (!user) throw new Error("OAuth sign-in did not return an authenticated user.");

  setActiveUserId(user.id);
  return await sanitizeLegacyAvatarMetadata(user);
}

export async function signOut() {
  try {
    const result = await supabase.auth.signOut();
    if (result.error) throw result.error;
    return result;
  } finally {
    setActiveUserId(null);
    sanitizedAvatarMetadata.clear();
    clearAllSupabaseAuthCookies();
  }
}

export async function getCurrentUser() {
  return getAuthenticatedSession();
}
