import { createBrowserClient } from "@supabase/ssr";
import {
  clearAllSupabaseAuthCookies,
  createBrowserSupabaseCookieAdapter,
  hasOversizedCookieHeader,
  hasOversizedSupabaseAuthCookies,
} from "./browser-cookies";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables. Check your .env file.");
}

const supabaseProjectUrl = new URL(supabaseUrl).origin;
const browserCookies =
  typeof document === "undefined" ? undefined : createBrowserSupabaseCookieAdapter(document);

if (typeof document !== "undefined") {
  const unsafeCookieHeader =
    hasOversizedCookieHeader(document) ||
    hasOversizedSupabaseAuthCookies(document) ||
    Boolean(browserCookies?.detectedUnsafeCookies());
  if (unsafeCookieHeader) {
    console.warn(
      "[SkillBridge cookies] Clearing oversized Supabase auth cookies before any auth request is made.",
    );
    clearAllSupabaseAuthCookies(document);
  }
}

export const supabase = createBrowserClient(
  supabaseProjectUrl,
  supabaseAnonKey,
  browserCookies
    ? {
        cookies: browserCookies,
        auth: { detectSessionInUrl: false },
      }
    : { auth: { detectSessionInUrl: false } },
);
