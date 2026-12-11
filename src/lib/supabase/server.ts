import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { getCookies, getRequest, setCookie, setResponseHeader } from "@tanstack/react-start/server";
import type { User } from "@supabase/supabase-js";
import {
  MAX_COOKIE_HEADER_LENGTH,
  getApplicationCookieNamesToExpire,
  normalizeCookieOptions,
  planSupabaseCookieWrites,
  warnCookieHeaderSize,
} from "./browser-cookies";

const SAFE_SUPABASE_RESPONSE_HEADERS = new Set(["cache-control", "expires", "pragma"]);

function getSupabaseConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase environment variables for server authentication.");
  }

  return {
    url: new URL(supabaseUrl).origin,
    anonKey: supabaseAnonKey,
  };
}

function getIncomingCookies(): Array<{ name: string; value: string }> {
  try {
    const cookieHeader = getRequest().headers.get("cookie");
    if (cookieHeader !== null) return parseCookieHeader(cookieHeader);
  } catch {
    // getCookies remains a compatibility fallback for non-request test contexts.
  }
  return Object.entries(getCookies()).map(([name, value]) => ({ name, value }));
}

function isSecureRequest(): boolean {
  try {
    return new URL(getRequest().url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Creates a request-scoped Supabase client backed by the incoming auth cookies. */
export function createServerSupabaseClient() {
  const { url, anonKey } = getSupabaseConfig();
  let currentCookies = getIncomingCookies();
  const secure = isSecureRequest();

  const applyCookiePlan = (
    cookiesToExpire: string[],
    cookiesToWrite: Array<{
      name: string;
      value: string;
    }>,
  ) => {
    const expired = new Set(cookiesToExpire);
    const written = new Set(cookiesToWrite.map(({ name }) => name));
    currentCookies = [
      ...currentCookies.filter(({ name }) => !expired.has(name) && !written.has(name)),
      ...cookiesToWrite,
    ];
  };

  return createServerClient(url, anonKey, {
    cookies: {
      encode: "tokens-only",
      getAll() {
        const totalLength = warnCookieHeaderSize(currentCookies, "SSR cookie read");
        const expiredNames = getApplicationCookieNamesToExpire(currentCookies);
        for (const name of expiredNames) {
          setCookie(name, "", {
            ...normalizeCookieOptions({ maxAge: 0, expires: new Date(0) }, secure),
          });
        }
        currentCookies = currentCookies.filter(({ name }) => !expiredNames.has(name));
        if (totalLength >= MAX_COOKIE_HEADER_LENGTH) {
          console.warn(
            `[SkillBridge cookies] SSR request Cookie header exceeded the ${MAX_COOKIE_HEADER_LENGTH}-byte budget; Supabase auth cookies were expired.`,
          );
        }
        return currentCookies;
      },
      setAll(cookiesToSet, headers) {
        const plan = planSupabaseCookieWrites(cookiesToSet, currentCookies);

        for (const name of plan.cookiesToExpire) {
          setCookie(name, "", {
            ...normalizeCookieOptions({ maxAge: 0, expires: new Date(0) }, secure),
          });
        }
        for (const { name, value, options } of plan.cookiesToWrite) {
          setCookie(name, value, normalizeCookieOptions(options, secure));
        }
        applyCookiePlan(plan.cookiesToExpire, plan.cookiesToWrite);
        for (const [name, value] of Object.entries(headers)) {
          if (
            SAFE_SUPABASE_RESPONSE_HEADERS.has(name.toLowerCase()) &&
            value.length <= 1_024 &&
            !/data:[^,]*;base64,/i.test(value)
          ) {
            setResponseHeader(name, value);
          }
        }
        if (plan.rejected) {
          throw new Error(
            "The session cookies exceed the safe request-header size. Please sign in again after clearing this site's cookies.",
          );
        }
      },
    },
  });
}

/** Returns the authenticated Supabase user for the current request, or null. */
export async function getServerAuthenticatedUser(
  supabase = createServerSupabaseClient(),
): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    if (error.message === "Auth session missing!") {
      return null;
    }
    throw error;
  }

  return data.user;
}
