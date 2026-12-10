import { beforeEach, describe, expect, it, vi } from "vitest";

const exchangeCodeForSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/supabase", () => ({
  supabase: {
    auth: { exchangeCodeForSession },
  },
}));

import { getActiveUserId } from "@/lib/skillbridge-store";
import { exchangeOAuthCallbackCode } from "@/lib/supabase/auth";

describe("OAuth callback exchange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("exchanges a PKCE code and records the authenticated user", async () => {
    const user = { id: "oauth-user" };
    exchangeCodeForSession.mockResolvedValue({
      data: { user, session: null },
      error: null,
    });

    await expect(exchangeOAuthCallbackCode("valid-code")).resolves.toEqual(user);

    expect(exchangeCodeForSession).toHaveBeenCalledWith("valid-code");
    expect(getActiveUserId()).toBe("oauth-user");
  });

  it("surfaces missing and expired PKCE verifier errors for the login route to handle", async () => {
    const verifierError = new Error("PKCE code verifier not found in storage");
    exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: verifierError,
    });

    await expect(exchangeOAuthCallbackCode("expired-code")).rejects.toBe(verifierError);
    await expect(exchangeOAuthCallbackCode("")).rejects.toThrow(
      "OAuth callback is missing its authorization code.",
    );
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });
});
