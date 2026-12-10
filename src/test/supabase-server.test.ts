import { beforeEach, describe, expect, it, vi } from "vitest";

const getCookies = vi.fn((): Record<string, string> => ({
  "sb-project-auth-token": "cookie-value",
}));
const setCookie = vi.fn();
const setResponseHeader = vi.fn();
const getUser = vi.fn();
const createServerClient = vi.fn(
  (..._args: Parameters<typeof import("@supabase/ssr").createServerClient>) =>
    ({ auth: { getUser } }) as ReturnType<typeof import("@supabase/ssr").createServerClient>,
);

vi.mock("@tanstack/react-start/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start/server")>();
  return {
    ...actual,
    getCookies,
    setCookie,
    setResponseHeader,
  };
});

vi.mock("@supabase/ssr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@supabase/ssr")>();
  return { ...actual, createServerClient };
});

describe("server Supabase authentication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCookies.mockReturnValue({ "sb-project-auth-token": "cookie-value" });
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon-key");
  });

  it("creates a request-scoped client from incoming cookies", async () => {
    const { createServerSupabaseClient } = await import("@/lib/supabase/server");

    createServerSupabaseClient();

    expect(createServerClient).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "anon-key",
      expect.objectContaining({ cookies: expect.any(Object) }),
    );

    const options = createServerClient.mock.calls[0]?.[2];
    expect(options?.cookies.encode).toBe("tokens-only");
    expect(options?.cookies.getAll()).toEqual([
      { name: "sb-project-auth-token", value: "cookie-value" },
    ]);
  });

  it("writes root-scoped lax cookies and expires stale high-index chunks", async () => {
    getCookies.mockReturnValue({
      "sb-project-auth-token": "old",
      "sb-project-auth-token.3": "orphan",
    });
    const { createServerSupabaseClient } = await import("@/lib/supabase/server");

    createServerSupabaseClient();
    const options = createServerClient.mock.calls[createServerClient.mock.calls.length - 1]?.[2];
    expect(options?.cookies.getAll()).toEqual([]);
    expect(setCookie).toHaveBeenCalledWith(
      "sb-project-auth-token.3",
      "",
      expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 0 }),
    );
    expect(setCookie).toHaveBeenCalledWith(
      "sb-project-auth-token",
      "",
      expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 0 }),
    );
  });

  it("expires app-owned cookies when the combined incoming Cookie header exceeds 4 KB", async () => {
    getCookies.mockReturnValue({
      "sb-project-auth-token": "x".repeat(4_100),
      sidebar_state: "true",
    });
    const { createServerSupabaseClient } = await import("@/lib/supabase/server");

    createServerSupabaseClient();
    const options = createServerClient.mock.calls[createServerClient.mock.calls.length - 1]?.[2];

    expect(options?.cookies.getAll()).toEqual([]);
    expect(setCookie).toHaveBeenCalledWith(
      "sb-project-auth-token",
      "",
      expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 0 }),
    );
    expect(setCookie).toHaveBeenCalledWith(
      "sidebar_state",
      "",
      expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 0 }),
    );
  });

  it("normalizes Supabase cookie writes and drops custom or oversized response headers", async () => {
    getCookies.mockReturnValue({});
    const { createServerSupabaseClient } = await import("@/lib/supabase/server");

    createServerSupabaseClient();
    const options = createServerClient.mock.calls[createServerClient.mock.calls.length - 1]?.[2];
    const setAll = options?.cookies.setAll;
    if (!setAll) throw new Error("Supabase cookie writer was not configured.");
    setAll(
      [
        {
          name: "sb-project-auth-token",
          value: "new-session",
          options: {
            path: "/nested",
            sameSite: "strict",
            domain: ".example.test",
            maxAge: 60,
          },
        },
      ],
      {
        "cache-control": "no-store",
        "x-large-auth": "x".repeat(2048),
      },
    );

    expect(setCookie).toHaveBeenCalledWith(
      "sb-project-auth-token",
      "new-session",
      expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 60 }),
    );
    const sessionCookieOptions = setCookie.mock.calls.find(
      ([name, value]) => name === "sb-project-auth-token" && value === "new-session",
    )?.[2];
    expect(sessionCookieOptions).not.toHaveProperty("domain");
    expect(setResponseHeader).toHaveBeenCalledWith("cache-control", "no-store");
    expect(setResponseHeader).not.toHaveBeenCalledWith("x-large-auth", expect.anything());
  });

  it("returns the verified user from Supabase or null without a session", async () => {
    const { getServerAuthenticatedUser } = await import("@/lib/supabase/server");
    const user = { id: "user-1" };

    getUser.mockResolvedValueOnce({ data: { user }, error: null });
    await expect(getServerAuthenticatedUser()).resolves.toEqual(user);

    getUser.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("Auth session missing!"),
    });
    await expect(getServerAuthenticatedUser()).resolves.toBeNull();
  });
});
