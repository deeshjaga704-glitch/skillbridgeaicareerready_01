import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasOversizedCookieHeader,
  clearSupabaseAuthCookies,
  clearAllSupabaseAuthCookies,
  createBrowserSupabaseCookieAdapter,
  hasOversizedSupabaseAuthCookies,
  MAX_COOKIE_HEADER_LENGTH,
  planSupabaseCookieWrites,
} from "@/lib/supabase/browser-cookies";
import { getStudent } from "@/lib/skillbridge-store";

describe("Supabase browser auth cookies", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const cookie of document.cookie.split(";")) {
      const [name] = cookie.trim().split("=");
      if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
    }
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("expires old higher-index chunks when a smaller token is written", () => {
    for (const index of [0, 1, 2, 3]) {
      document.cookie = `sb-project-auth-token.${index}=old${index}; Path=/`;
    }

    const adapter = createBrowserSupabaseCookieAdapter(document);
    expect(adapter.encode).toBe("tokens-only");
    adapter.setAll(
      [
        {
          name: "sb-project-auth-token",
          value: "smaller-session",
          options: { path: "/", maxAge: 60 },
        },
      ],
      {},
    );

    expect(document.cookie).toContain("sb-project-auth-token=smaller-session");
    expect(document.cookie).not.toMatch(/sb-project-auth-token\.\d+=/);
  });

  it("replaces oversized legacy chunks with a new session without rejecting the write", () => {
    const existingCookies = [0, 1, 2, 3].map((index) => ({
      name: `sb-project-auth-token.${index}`,
      value: "x".repeat(3_200),
    }));
    const plan = planSupabaseCookieWrites(
      [{ name: "sb-project-auth-token", value: "fresh-session" }],
      existingCookies,
    );

    expect(plan.rejected).toBe(false);
    expect(plan.cookiesToWrite).toEqual([
      { name: "sb-project-auth-token", value: "fresh-session" },
    ]);
    expect(plan.cookiesToExpire).toEqual(
      expect.arrayContaining(existingCookies.map(({ name }) => name)),
    );
  });

  it("allows contiguous higher-index chunks within the expanded cookie budget", () => {
    const plan = planSupabaseCookieWrites(
      [0, 1, 2].map((index) => ({
        name: `sb-project-auth-token.${index}`,
        value: `chunk-${index}`,
      })),
      [],
    );

    expect(plan.rejected).toBe(false);
    expect(plan.cookiesToWrite.map(({ name }) => name)).toEqual([
      "sb-project-auth-token.0",
      "sb-project-auth-token.1",
      "sb-project-auth-token.2",
    ]);
  });

  it("clears oversized Supabase auth cookies at startup", () => {
    for (let index = 0; index < 4; index += 1) {
      document.cookie = `sb-project-auth-token.${index}=${"x".repeat(3200)}; Path=/`;
    }
    expect(hasOversizedSupabaseAuthCookies(document)).toBe(true);

    expect(clearSupabaseAuthCookies(document)).toBe(4);
    expect(hasOversizedSupabaseAuthCookies(document)).toBe(false);
  });

  it("expires every Supabase cookie chunk and auth cookie regardless of value size", () => {
    const cookieNames = [
      "sb-project-auth-token",
      "sb-project-auth-token.0",
      "sb-project-auth-token.1",
      "sb-project-auth-token.2",
      "sb-project-auth-token-code-verifier",
      "sb-other-session",
    ];
    for (const [index, name] of cookieNames.entries()) {
      document.cookie = `${name}=${"x".repeat(index === 2 ? 2400 : 80)}; Path=/`;
    }
    document.cookie = "skillbridge_preference=keep; Path=/";

    const cookieSetter = vi.spyOn(document, "cookie", "set");
    expect(clearAllSupabaseAuthCookies()).toBe(cookieNames.length);

    const deletions = cookieSetter.mock.calls.map(([value]) => value);
    for (const name of cookieNames) {
      expect(document.cookie).not.toContain(name);
      const deletion = deletions.find((value) => value.startsWith(`${name}=`));
      expect(deletion).toContain("Path=/");
      expect(deletion).toContain("Max-Age=0");
      expect(deletion).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    }
    expect(document.cookie).toContain("skillbridge_preference=keep");
    cookieSetter.mockRestore();
  });

  it("caches a legacy avatar before deferring the auth cookie write", () => {
    vi.useFakeTimers();
    const avatarUrl = `data:image/jpeg;base64,${"a".repeat(600)}`;
    localStorage.setItem(
      "sb-project-auth-token-user",
      JSON.stringify({
        user: {
          id: "cookie-avatar-user",
          email: "student@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          user_metadata: { name: "Jordan Rivera", avatar_url: avatarUrl },
        },
      }),
    );
    const adapter = createBrowserSupabaseCookieAdapter(document);

    adapter.setAll(
      [
        {
          name: "sb-project-auth-token",
          value: "temporary-session-token",
          options: { path: "/", maxAge: 60 },
        },
      ],
      {},
    );

    expect(getStudent()?.avatarUrl).toBe(avatarUrl);
    expect(document.cookie).not.toContain("sb-project-auth-token=");
    expect(adapter.getAll()).toContainEqual({
      name: "sb-project-auth-token",
      value: "temporary-session-token",
    });
    expect(
      JSON.parse(localStorage.getItem("sb-project-auth-token-user") ?? "{}").user.user_metadata,
    ).toEqual({ name: "Jordan Rivera", avatar_url: null });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("normalizes all cookie writes and stale-chunk deletions to the root path and lax mode", () => {
    document.cookie = "sb-project-auth-token.3=old; Path=/";
    const cookieSetter = vi.spyOn(document, "cookie", "set");
    const adapter = createBrowserSupabaseCookieAdapter(document);

    adapter.setAll(
      [
        {
          name: "sb-project-auth-token",
          value: "fresh-session",
          options: {
            path: "/nested",
            sameSite: "strict",
            domain: ".example.test",
            maxAge: 60,
          },
        },
      ],
      {},
    );

    expect(cookieSetter.mock.calls.map(([value]) => value)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("sb-project-auth-token.3=;"),
        expect.stringContaining("sb-project-auth-token=fresh-session;"),
      ]),
    );
    expect(cookieSetter.mock.calls.every(([value]) => /Path=\/(?:;|$)/.test(value))).toBe(true);
    expect(cookieSetter.mock.calls.every(([value]) => /SameSite=Lax/i.test(value))).toBe(true);
    expect(cookieSetter.mock.calls.every(([value]) => !/Domain=/i.test(value))).toBe(true);
    cookieSetter.mockRestore();
  });

  it("rejects a new cookie that exceeds the 12 KB request-header budget", () => {
    const plan = planSupabaseCookieWrites(
      [
        {
          name: "sb-project-auth-token",
          value: "x".repeat(MAX_COOKIE_HEADER_LENGTH),
        },
      ],
      [{ name: "sb-project-auth-token", value: "old-session" }],
    );

    expect(plan.cookiesToWrite).toEqual([]);
    expect(plan.cookiesToExpire).toContain("sb-project-auth-token");
    expect(plan.rejected).toBe(true);
  });

  it("rejects mixed unchunked and chunked cookies for the same Supabase session", () => {
    const plan = planSupabaseCookieWrites(
      [],
      [
        { name: "sb-project-auth-token", value: "old-session" },
        { name: "sb-project-auth-token.0", value: "chunk-zero" },
        { name: "sb-project-auth-token.1", value: "chunk-one" },
      ],
    );

    expect(plan.cookiesToExpire).toEqual(
      expect.arrayContaining([
        "sb-project-auth-token",
        "sb-project-auth-token.0",
        "sb-project-auth-token.1",
      ]),
    );
  });

  it("includes non-Supabase cookies in the combined write budget", () => {
    const plan = planSupabaseCookieWrites(
      [{ name: "sidebar_state", value: "x".repeat(400) }],
      [{ name: "other_app_cookie", value: "x".repeat(11_900) }],
    );

    expect(plan.cookiesToWrite).toEqual([]);
    expect(plan.rejected).toBe(true);
  });

  it("warns when the combined browser Cookie header exceeds 10 KB", () => {
    for (const name of ["large_app_cookie_a", "large_app_cookie_b", "large_app_cookie_c"]) {
      document.cookie = `${name}=${"x".repeat(3_500)}; Path=/`;
    }
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(hasOversizedCookieHeader(document)).toBe(false);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("combined Cookie header is"));
    warning.mockRestore();
  });
});
