import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const profileMocks = vi.hoisted(() => ({
  getAuthenticatedSession: vi.fn(),
  signOut: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
  saveAuthenticatedStudentProfile: vi.fn(),
  updateAccountPassword: vi.fn(),
  requestAccountEmailChange: vi.fn(),
  confirmAccountEmailChange: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getAuthenticatedSession: profileMocks.getAuthenticatedSession,
  signOut: profileMocks.signOut,
  updateAccountPassword: profileMocks.updateAccountPassword,
  requestAccountEmailChange: profileMocks.requestAccountEmailChange,
  confirmAccountEmailChange: profileMocks.confirmAccountEmailChange,
}));

vi.mock("@/lib/supabase/profile", () => ({
  getAuthenticatedProfile: profileMocks.getAuthenticatedProfile,
  saveAuthenticatedStudentProfile: profileMocks.saveAuthenticatedStudentProfile,
}));

const routerMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    ...props
  }: {
    children: React.ReactNode;
    to?: string;
    [key: string]: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useRouterState: () => "/dashboard",
  useNavigate: () => routerMocks.navigate,
}));

import { AppShell } from "@/components/app-shell";
import {
  getStudent,
  MAX_STUDENT_AVATAR_DATA_URL_LENGTH,
  saveStudent,
  setActiveUserId,
} from "@/lib/skillbridge-store";

const initialStudent = {
  name: "Jordan Rivera",
  yearOfStudy: "Senior",
  targetRole: "Full-Stack Engineer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("AppShell student profile", () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserId("profile-student");
    saveStudent(initialStudent);
    profileMocks.getAuthenticatedSession.mockResolvedValue(null);
    profileMocks.signOut.mockReset();
    profileMocks.signOut.mockResolvedValue({ error: null });
    routerMocks.navigate.mockReset();
    profileMocks.getAuthenticatedProfile.mockReset();
    profileMocks.saveAuthenticatedStudentProfile.mockReset();
    profileMocks.updateAccountPassword.mockReset();
    profileMocks.requestAccountEmailChange.mockReset();
    profileMocks.confirmAccountEmailChange.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("groups secondary links and aligns the primary nav with the page container", async () => {
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav).toHaveClass("min-w-0", "flex-nowrap");
    expect(nav.parentElement).toHaveClass("max-w-7xl", "px-4", "sm:px-6", "lg:px-8");
    expect(within(nav).getAllByRole("link")).toHaveLength(8);
    fireEvent.pointerDown(within(nav).getByRole("button", { name: "More navigation" }), {
      button: 0,
      pointerType: "mouse",
    });
    expect(await screen.findAllByRole("menuitem")).toHaveLength(3);
    expect(screen.getByRole("menuitem", { name: "Jobs" })).toBeInTheDocument();
  });

  it("opens a keyboard-dismissible profile panel and saves role and location edits immediately", () => {
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    expect(screen.getByRole("dialog", { name: "Student profile" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toHaveValue("Jordan Rivera");

    fireEvent.change(screen.getByLabelText("Target role"), {
      target: { value: "Frontend Engineer" },
    });
    fireEvent.change(screen.getByLabelText("Preferred city / location"), {
      target: { value: "Chennai" },
    });

    expect(getStudent()).toMatchObject({
      targetRole: "Frontend Engineer",
      preferredLocation: "Chennai",
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hydrates the profile from the authenticated account on page load", async () => {
    const remoteStudent = {
      ...initialStudent,
      name: "Jordan Saved",
      targetRole: "Platform Engineer",
      bio: "Building dependable software",
      avatarUrl: "data:image/jpeg;base64,aGVsbG8=",
    };
    profileMocks.getAuthenticatedSession.mockResolvedValue({ id: "profile-student" });
    profileMocks.getAuthenticatedProfile.mockResolvedValue({
      user: { id: "profile-student" },
      student: remoteStudent,
    });

    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );

    await waitFor(() => expect(getStudent()).toMatchObject(remoteStudent));
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    expect(await screen.findByLabelText("Full name")).toHaveValue("Jordan Saved");
  });

  it("signs out from the profile panel and redirects to auth", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({ id: "profile-student" });
    let finishSignOut: (() => void) | undefined;
    profileMocks.signOut.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSignOut = () => resolve({ error: null });
        }),
    );
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    const loggingOutButton = screen.getByRole("button", { name: "Logging out…" });
    expect(loggingOutButton).toBeDisabled();
    fireEvent.click(loggingOutButton);
    expect(profileMocks.signOut).toHaveBeenCalledOnce();
    finishSignOut?.();

    await waitFor(() => {
      expect(profileMocks.signOut).toHaveBeenCalledOnce();
      expect(routerMocks.navigate).toHaveBeenCalledWith({
        to: "/auth",
        search: { intent: "login" },
      });
    });
    expect(screen.queryByRole("dialog", { name: "Student profile" })).not.toBeInTheDocument();
  });

  it("persists profile edits to the authenticated profile service", async () => {
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Jordan Updated" },
    });
    fireEvent.change(screen.getByLabelText("Target role"), {
      target: { value: "Platform Engineer" },
    });
    fireEvent.change(screen.getByLabelText("Bio"), {
      target: { value: "Building dependable software" },
    });

    await waitFor(() =>
      expect(profileMocks.saveAuthenticatedStudentProfile).toHaveBeenLastCalledWith(
        expect.objectContaining({
          name: "Jordan Updated",
          targetRole: "Platform Engineer",
          bio: "Building dependable software",
        }),
      ),
    );
    expect(getStudent()).toMatchObject({
      name: "Jordan Updated",
      targetRole: "Platform Engineer",
      bio: "Building dependable software",
    });
  });

  it("validates password length and confirmation before requesting an update", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({
      id: "profile-student",
      email: "jordan@example.com",
      app_metadata: { provider: "email" },
      user_metadata: { has_password: true },
      identities: [{ provider: "email" }],
    });
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByText("Change Password"));

    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "short" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "New password must be at least 8 characters.",
    );
    expect(profileMocks.updateAccountPassword).not.toHaveBeenCalled();
  });

  it("updates password with success feedback and surfaces update failures", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({
      id: "profile-student",
      email: "jordan@example.com",
      app_metadata: { provider: "email" },
      user_metadata: { has_password: true },
      identities: [{ provider: "email" }],
    });
    profileMocks.updateAccountPassword.mockResolvedValue({
      id: "profile-student",
      email: "jordan@example.com",
      app_metadata: { provider: "email" },
      user_metadata: { has_password: true },
      identities: [{ provider: "email" }],
    });
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByText("Change Password"));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Password updated successfully.");
    expect(profileMocks.updateAccountPassword).toHaveBeenCalledWith(
      "current-password",
      "new-password-123",
    );
    expect(await screen.findByLabelText("Current password")).toBeInTheDocument();

    profileMocks.updateAccountPassword.mockRejectedValueOnce(
      new Error("Your current password is incorrect."),
    );
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "wrong-password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "another-password-123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "another-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your current password is incorrect.",
    );
  });

  it("lets Google-only users set a password without current-password verification", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({
      id: "google-student",
      email: "google@example.com",
      app_metadata: { provider: "google" },
      identities: [{ provider: "google" }],
    });
    profileMocks.updateAccountPassword.mockResolvedValue({
      id: "google-student",
      email: "google@example.com",
      app_metadata: { provider: "google" },
      user_metadata: { has_password: true },
      identities: [{ provider: "google" }],
    });
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByText("Set Password (No Password Set Yet)"));

    expect(await screen.findByText(/Managed via Google Sign-In/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));
    await waitFor(() =>
      expect(profileMocks.updateAccountPassword).toHaveBeenCalledWith("", "new-password-123"),
    );
  });

  it("lets an OTP email identity set a password without reauthentication", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({
      id: "otp-student",
      email: "otp@example.com",
      app_metadata: { provider: "email" },
      user_metadata: {},
      identities: [{ provider: "email" }],
    });
    profileMocks.updateAccountPassword.mockResolvedValue({
      id: "otp-student",
      email: "otp@example.com",
      app_metadata: { provider: "email" },
      user_metadata: { has_password: true },
      identities: [{ provider: "email" }],
    });
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(await screen.findByText("Set Password (No Password Set Yet)"));
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "password-set-by-user" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "password-set-by-user" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));

    await waitFor(() =>
      expect(profileMocks.updateAccountPassword).toHaveBeenCalledWith("", "password-set-by-user"),
    );
    expect(await screen.findByLabelText("Current password")).toBeInTheDocument();
  });

  it("sends and confirms an email-change verification code", async () => {
    profileMocks.getAuthenticatedSession.mockResolvedValue({
      id: "profile-student",
      email: "jordan@example.com",
      app_metadata: { provider: "email" },
      identities: [{ provider: "email" }],
    });
    profileMocks.requestAccountEmailChange.mockResolvedValue(undefined);
    profileMocks.confirmAccountEmailChange.mockResolvedValue({
      id: "profile-student",
      email: "new@example.com",
      app_metadata: { provider: "email" },
      identities: [{ provider: "email" }],
    });
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    fireEvent.click(screen.getByText("Change Email"));
    expect(await screen.findByText("jordan@example.com")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New email address"), {
      target: { value: "new@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    expect(await screen.findByText(/Enter the 6-digit code sent/)).toBeInTheDocument();
    expect(profileMocks.requestAccountEmailChange).toHaveBeenCalledWith("new@example.com");
    fireEvent.change(screen.getByLabelText("Email change verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm New Email" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Email address updated successfully.",
    );
    expect(profileMocks.confirmAccountEmailChange).toHaveBeenCalledWith(
      "new@example.com",
      "123456",
    );
  });

  it("resizes, persists, restores, and removes the profile photo", async () => {
    const avatarDataUrl = "data:image/jpeg;base64,aGVsbG8=";
    const drawingContext = {
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      drawingContext as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(avatarDataUrl);

    class ImageStub {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal("Image", ImageStub);

    const view = render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open student profile" }));
    const photoPicker = screen.getByLabelText("Upload profile photo");
    fireEvent.change(photoPicker, {
      target: { files: [new File(["image"], "profile.png", { type: "image/png" })] },
    });

    await waitFor(() => expect(getStudent()?.avatarUrl).toBe(avatarDataUrl));
    expect(drawingContext.drawImage).toHaveBeenCalled();
    expect(screen.getByRole("img", { name: "Student profile photo" })).toHaveAttribute(
      "src",
      avatarDataUrl,
    );

    view.unmount();
    render(
      <AppShell>
        <p>Dashboard content</p>
      </AppShell>,
    );
    const trigger = await screen.findByRole("button", { name: "Open student profile" });
    expect(within(trigger).getByRole("img", { name: "Profile photo" })).toHaveAttribute(
      "src",
      avatarDataUrl,
    );

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(getStudent()?.avatarUrl).toBeUndefined();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      within(screen.getByRole("button", { name: "Open student profile" })).getByText("JR"),
    ).toBeInTheDocument();
  });

  it("drops malformed or oversized avatar data instead of persisting it", () => {
    saveStudent({
      ...initialStudent,
      avatarUrl: `data:image/jpeg;base64,${"a".repeat(MAX_STUDENT_AVATAR_DATA_URL_LENGTH)}`,
    });

    expect(getStudent()?.avatarUrl).toBeUndefined();
    expect(getStudent()?.name).toBe(initialStudent.name);
  });
});
