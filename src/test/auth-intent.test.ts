import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockRoute, mockProfile } = vi.hoisted(() => ({
  mockAuth: {
    getUser: vi.fn(),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    signInWithOtp: vi.fn(),
    refreshSession: vi.fn(),
    verifyOtp: vi.fn(),
    resend: vi.fn(),
    updateUser: vi.fn(),
  },
  mockRoute: {
    intent: "onboarding" as "login" | "onboarding",
    navigate: vi.fn(),
  },
  mockProfile: {
    ensureOAuthStudentProfile: vi.fn(),
    getAuthenticatedOnboardingProfile: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/supabase", () => ({ supabase: { auth: mockAuth } }));
vi.mock("@/lib/supabase/profile", () => mockProfile);
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    children,
    to,
    ...props
  }: {
    children: ReactNode;
    to?: string;
    [key: string]: unknown;
  }) => createElement("a", { href: to ?? "/", ...props }, children),
  Outlet: () => null,
  useLocation: () => ({ pathname: "/auth" }),
  useNavigate: () => mockRoute.navigate,
  useSearch: () => ({ intent: mockRoute.intent }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import {
  authenticatedDestination,
  confirmAccountEmailChange,
  hasCompleteOnboardingProfile,
  isAccountAlreadyRegisteredError,
  isEmailNotConfirmedError,
  resendEmailOtp,
  requestAccountEmailChange,
  signInWithPassword,
  signUp,
  updateAccountPassword,
  verifyEmailCode,
} from "@/lib/supabase/auth";
import { getStudent } from "@/lib/skillbridge-store";
import { Route as AuthRoute } from "@/routes/auth";

beforeEach(() => {
  vi.clearAllMocks();
  mockRoute.intent = "onboarding";
  mockAuth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mockAuth.updateUser.mockResolvedValue({ error: null });
  mockAuth.refreshSession.mockResolvedValue({ data: { session: null, user: null }, error: null });
  mockProfile.ensureOAuthStudentProfile.mockResolvedValue(false);
  mockProfile.getAuthenticatedOnboardingProfile.mockResolvedValue({
    name: "Jordan Rivera",
    educationLevel: "Senior",
    currentJobRole: "Student",
    bio: "Building dependable software",
    targetRole: "Platform Engineer",
  });
});

describe("email authentication flow", () => {
  it("sends onboarding intent to onboarding after authentication", () => {
    expect(authenticatedDestination("onboarding")).toBe("/onboarding");
  });

  it("sends login intent to the dashboard after authentication", () => {
    expect(authenticatedDestination("login")).toBe("/dashboard");
  });

  it("creates an account with email and password before OTP verification", async () => {
    const result = { data: { user: { id: "user-1" } }, error: null };
    mockAuth.signUp.mockResolvedValue(result);

    await expect(signUp("qa@example.com", "password123")).resolves.toBe(result);
    expect(mockAuth.signUp).toHaveBeenCalledWith({
      email: "qa@example.com",
      password: "password123",
      options: { data: { has_password: true } },
    });
  });

  it("uses password sign-in and never starts a passwordless OTP login", async () => {
    const result = { data: { user: { id: "user-1" } }, error: null };
    mockAuth.signInWithPassword.mockResolvedValue(result);

    await expect(signInWithPassword("qa@example.com", "password123")).resolves.toBe(result);
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: "qa@example.com",
      password: "password123",
    });
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ data: { has_password: true } });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("caches a legacy data-URI avatar and removes it from auth metadata after sign-in", async () => {
    const avatarUrl = `data:image/jpeg;base64,${"a".repeat(600)}`;
    mockAuth.signInWithPassword.mockResolvedValue({
      data: {
        user: {
          id: "avatar-user",
          email: "qa@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          user_metadata: {
            name: "Jordan Rivera",
            avatar_url: avatarUrl,
            has_password: true,
          },
        },
      },
      error: null,
    });

    await signInWithPassword("qa@example.com", "password123");

    expect(getStudent()?.avatarUrl).toBe(avatarUrl);
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ data: { avatar_url: null } });
    expect(mockAuth.refreshSession).toHaveBeenCalledOnce();
  });

  it("verifies signup OTPs only with the signup type", async () => {
    const result = { data: { user: { id: "user-1" } }, error: null };
    mockAuth.verifyOtp.mockResolvedValue(result);

    await expect(verifyEmailCode("qa@example.com", "123456")).resolves.toBe(result);
    expect(mockAuth.verifyOtp).toHaveBeenCalledOnce();
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({
      email: "qa@example.com",
      token: "123456",
      type: "signup",
    });
  });

  it("resends only signup confirmation codes", async () => {
    const result = { data: {}, error: null };
    mockAuth.resend.mockResolvedValue(result);

    await expect(resendEmailOtp("qa@example.com")).resolves.toBe(result);
    expect(mockAuth.resend).toHaveBeenCalledWith({ type: "signup", email: "qa@example.com" });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("detects existing accounts and unconfirmed-email login errors", () => {
    expect(isAccountAlreadyRegisteredError(new Error("User already registered"))).toBe(true);
    expect(isAccountAlreadyRegisteredError(new Error("Invalid password"))).toBe(false);
    expect(isEmailNotConfirmedError(new Error("Email not confirmed"))).toBe(true);
    expect(isEmailNotConfirmedError(new Error("Invalid login credentials"))).toBe(false);
  });

  it("considers all required onboarding details before sending users to the dashboard", () => {
    expect(
      hasCompleteOnboardingProfile({
        name: "Jordan Rivera",
        educationLevel: "Senior",
        currentJobRole: "Student",
        targetRole: "Platform Engineer",
        bio: "Building dependable software",
      }),
    ).toBe(true);
    expect(
      hasCompleteOnboardingProfile({
        name: "Jordan Rivera",
        educationLevel: "",
        currentJobRole: "",
        targetRole: "",
        bio: "",
      }),
    ).toBe(false);
  });

  it("rejects weak passwords without checking the current password or updating auth", async () => {
    await expect(updateAccountPassword("current-password", "short")).rejects.toThrow(
      "New password must be at least 8 characters.",
    );
    expect(mockAuth.getUser).not.toHaveBeenCalled();
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
  });

  it("requires the current password for email identities and updates password on success", async () => {
    mockAuth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-1",
          email: "qa@example.com",
          app_metadata: { provider: "email" },
          user_metadata: { has_password: true },
          identities: [{ provider: "email" }],
        },
      },
      error: null,
    });
    mockAuth.signInWithPassword.mockResolvedValue({ error: null });
    mockAuth.updateUser.mockResolvedValue({ error: null });

    await updateAccountPassword("current-password", "new-password-123");

    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: "qa@example.com",
      password: "current-password",
    });
    expect(mockAuth.updateUser).toHaveBeenCalledWith({
      password: "new-password-123",
      data: { has_password: true },
    });
  });

  it("returns a clear error when the current password is incorrect", async () => {
    mockAuth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-1",
          email: "qa@example.com",
          app_metadata: { provider: "email" },
          user_metadata: { has_password: true },
          identities: [{ provider: "email" }],
        },
      },
      error: null,
    });
    mockAuth.signInWithPassword.mockResolvedValue({
      error: new Error("Invalid login credentials"),
    });

    await expect(updateAccountPassword("wrong-password", "new-password-123")).rejects.toThrow(
      "Your current password is incorrect.",
    );
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
  });

  it("allows Google-only accounts to set passwords without reauthenticating with a password", async () => {
    mockAuth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "google-user",
          email: "google@example.com",
          app_metadata: { provider: "google" },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    mockAuth.updateUser.mockResolvedValue({ error: null });

    await updateAccountPassword("", "new-password-123");

    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockAuth.updateUser).toHaveBeenCalledWith({
      password: "new-password-123",
      data: { has_password: true },
    });
  });

  it("allows an OTP email identity to set a password once, then requires current-password reauthentication", async () => {
    const otpUser = {
      id: "otp-user",
      email: "otp@example.com",
      app_metadata: { provider: "email" },
      user_metadata: {},
      identities: [{ provider: "email" }],
    };
    mockAuth.getUser.mockImplementation(async () => ({
      data: { user: otpUser },
      error: null,
    }));
    mockAuth.updateUser.mockImplementation(
      async (updates: { password?: string; data?: Record<string, unknown> }) => {
        otpUser.user_metadata = { ...otpUser.user_metadata, ...updates.data };
        return { error: null };
      },
    );
    mockAuth.signInWithPassword.mockResolvedValue({ error: null });

    const updatedUser = await updateAccountPassword("", "first-password-123");

    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockAuth.updateUser).toHaveBeenNthCalledWith(1, {
      password: "first-password-123",
      data: { has_password: true },
    });
    expect(updatedUser.user_metadata).toMatchObject({ has_password: true });

    await expect(updateAccountPassword("", "second-password-123")).rejects.toThrow(
      "Enter your current password.",
    );
    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();

    await updateAccountPassword("first-password-123", "second-password-123");
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: "otp@example.com",
      password: "first-password-123",
    });
  });

  it("requests email change and confirms its six-digit OTP with email_change type", async () => {
    mockAuth.updateUser.mockResolvedValue({ error: null });
    mockAuth.verifyOtp.mockResolvedValue({
      data: { user: { id: "user-1", email: "new@example.com" } },
      error: null,
    });

    await requestAccountEmailChange(" new@example.com ");
    const user = await confirmAccountEmailChange("new@example.com", "123456");

    expect(mockAuth.updateUser).toHaveBeenCalledWith({ email: "new@example.com" });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({
      email: "new@example.com",
      token: "123456",
      type: "email_change",
    });
    expect(user.email).toBe("new@example.com");
  });

  it("rejects malformed email-change OTPs", async () => {
    await expect(confirmAccountEmailChange("new@example.com", "123")).rejects.toThrow(
      "Enter the 6-digit email verification code.",
    );
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("email authentication form behavior", () => {
  const renderAuthPage = () => {
    const AuthPage = AuthRoute.options.component;
    if (!AuthPage) throw new Error("Auth route component was not registered.");
    return render(createElement(AuthPage));
  };

  const enterCredentials = () => {
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "qa@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
  };

  it("switches to password sign-in when signup reports an existing account", async () => {
    mockAuth.signUp.mockResolvedValue({
      data: { user: null },
      error: new Error("User already registered"),
    });
    renderAuthPage();
    enterCredentials();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByText("Account already exists. Please sign in with your password."),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(mockRoute.navigate).not.toHaveBeenCalledWith(
      expect.objectContaining({ to: "/auth/verify" }),
    );
  });

  it("routes a new signup to signup OTP verification", async () => {
    mockAuth.signUp.mockResolvedValue({
      data: { user: { id: "new-user", identities: [{ provider: "email" }] } },
      error: null,
    });
    renderAuthPage();
    enterCredentials();
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() =>
      expect(mockRoute.navigate).toHaveBeenCalledWith({
        to: "/auth/verify",
        search: {
          email: "qa@example.com",
          type: "signup",
          intent: "onboarding",
        },
      }),
    );
  });

  it("resends signup OTP only after an unconfirmed password sign-in", async () => {
    mockRoute.intent = "login";
    mockAuth.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: new Error("Email not confirmed"),
    });
    mockAuth.resend.mockResolvedValue({ data: {}, error: null });
    renderAuthPage();
    enterCredentials();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(mockAuth.resend).toHaveBeenCalledWith({
        type: "signup",
        email: "qa@example.com",
      }),
    );
    expect(mockRoute.navigate).toHaveBeenCalledWith({
      to: "/auth/verify",
      search: {
        email: "qa@example.com",
        type: "signup",
        intent: "onboarding",
      },
    });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("synchronizes the profile and routes complete returning accounts to the dashboard", async () => {
    mockRoute.intent = "login";
    mockAuth.signInWithPassword.mockResolvedValue({
      data: { user: { id: "existing-user" } },
      error: null,
    });
    renderAuthPage();
    enterCredentials();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(mockRoute.navigate).toHaveBeenCalledWith({ to: "/dashboard" }));
    expect(mockProfile.ensureOAuthStudentProfile).toHaveBeenCalledWith({
      id: "existing-user",
    });
  });
});
