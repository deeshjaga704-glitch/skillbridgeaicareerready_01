import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasOversizedCookieHeader,
  clearSupabaseAuthCookies,
  clearAllSupabaseAuthCookies,
  createBrowserSupabaseCookieAdapter,
  hasOversizedSupabaseAuthCookies,
  planSupabaseCookieWrites,
} from "@/lib/supabase/browser-cookies";

describe("Supabase browser auth cookies", () => {
  beforeEach(() => {
    for (const cookie of document.cookie.split(";")) {
      const [name] = cookie.trim().split("=");
      if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
    }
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

  it("clears oversized Supabase auth cookies at startup", () => {
    for (let index = 0; index < 2; index += 1) {
      document.cookie = `sb-project-auth-token.${index}=${"x".repeat(3200)}; Path=/`;
    }
    expect(hasOversizedSupabaseAuthCookies(document)).toBe(true);

    expect(clearSupabaseAuthCookies(document)).toBe(2);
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

  it("rejects a cookie write that would reach the 4 KB total header limit", () => {
    const plan = planSupabaseCookieWrites(
      [
        {
          name: "sb-project-auth-token",
          value: "x".repeat(6 * 1024),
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
      [{ name: "other_app_cookie", value: "x".repeat(3_800) }],
    );

    expect(plan.cookiesToWrite).toEqual([]);
    expect(plan.rejected).toBe(true);
  });

  it("warns when the combined browser Cookie header exceeds 3.5 KB", () => {
    document.cookie = `large_app_cookie=${"x".repeat(3_600)}; Path=/`;
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(hasOversizedCookieHeader(document)).toBe(false);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("combined Cookie header is"));
    warning.mockRestore();
  });
});
