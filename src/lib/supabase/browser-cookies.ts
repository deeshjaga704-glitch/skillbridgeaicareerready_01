import {
  parseCookieHeader,
  serializeCookieHeader,
  type CookieOptions,
  type SetAllCookies,
} from "@supabase/ssr";
import { cacheLegacyStudentAvatarFromAuthUser } from "../skillbridge-store";
import type { LegacyAvatarAuthUser } from "./auth";

const SUPABASE_COOKIE = /^(sb-.+)$/;
const COOKIE_CHUNK = /^(sb-.+)\.(\d+)$/;
const APP_COOKIE_NAMES = new Set(["sidebar_state"]);
export const MAX_COOKIE_HEADER_LENGTH = 12_288;
export const COOKIE_HEADER_WARNING_LENGTH = 10 * 1024;
export const MAX_SUPABASE_AUTH_COOKIE_HEADER_LENGTH = MAX_COOKIE_HEADER_LENGTH - 1;

export type SupabaseCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

function supabaseCookieFamily(name: string): string | null {
  if (!SUPABASE_COOKIE.test(name)) return null;
  return COOKIE_CHUNK.exec(name)?.[1] ?? name;
}

export function cookieHeaderLength(cookies: Array<{ name: string; value: string }>): number {
  return cookies.reduce(
    (length, cookie, index) =>
      length + cookie.name.length + 1 + cookie.value.length + (index === 0 ? 0 : 2),
    0,
  );
}

export function warnCookieHeaderSize(
  cookies: Array<{ name: string; value: string }>,
  source: string,
): number {
  for (const cookie of cookies) {
    const length = cookie.name.length + 1 + cookie.value.length;
    if (length > COOKIE_HEADER_WARNING_LENGTH) {
      console.warn(
        `[SkillBridge cookies] ${source}: cookie "${cookie.name}" is ${length} bytes; keep each cookie at or below ${COOKIE_HEADER_WARNING_LENGTH} bytes.`,
      );
    }
  }

  const totalLength = cookieHeaderLength(cookies);
  if (totalLength > COOKIE_HEADER_WARNING_LENGTH) {
    console.warn(
      `[SkillBridge cookies] ${source}: combined Cookie header is ${totalLength} bytes; the strict limit is under ${MAX_COOKIE_HEADER_LENGTH} bytes.`,
    );
  }
  return totalLength;
}

export function hasOversizedCookieHeader(
  documentRef: Document,
  maxLength = MAX_COOKIE_HEADER_LENGTH,
): boolean {
  const cookies = parseCookieHeader(documentRef.cookie);
  return warnCookieHeaderSize(cookies, "browser cookie check") >= maxLength;
}

export function getApplicationCookieNamesToExpire(
  cookies: Array<{ name: string; value: string }>,
  maxLength = MAX_COOKIE_HEADER_LENGTH,
): Set<string> {
  const names = getSupabaseCookieNamesToExpire(cookies, maxLength);
  if (cookieHeaderLength(cookies) >= maxLength) {
    for (const { name } of cookies) {
      if (SUPABASE_COOKIE.test(name)) names.add(name);
    }
  }
  return names;
}

export function getSupabaseCookieNamesToExpire(
  cookies: Array<{ name: string; value: string }>,
  maxLength = MAX_COOKIE_HEADER_LENGTH,
): Set<string> {
  const supabaseCookies = cookies.filter(({ name }) => SUPABASE_COOKIE.test(name));
  if (cookieHeaderLength(cookies) >= maxLength) {
    return new Set(supabaseCookies.map(({ name }) => name));
  }

  const oversizedFamilies = new Set<string>();
  const seenNames = new Set<string>();
  const representations = new Map<string, Set<"base" | "chunk">>();
  const chunkIndexes = new Map<string, Set<number>>();
  for (const { name } of supabaseCookies) {
    const family = supabaseCookieFamily(name);
    if (!family) continue;

    const chunk = COOKIE_CHUNK.exec(name);
    const representation = chunk ? "chunk" : "base";
    const familyRepresentations = representations.get(family) ?? new Set();
    familyRepresentations.add(representation);
    representations.set(family, familyRepresentations);

    if (seenNames.has(name)) oversizedFamilies.add(family);
    seenNames.add(name);
    if (chunk) {
      const indexes = chunkIndexes.get(family) ?? new Set<number>();
      indexes.add(Number(chunk[2]));
      chunkIndexes.set(family, indexes);
    }
  }
  for (const [family, familyRepresentations] of representations) {
    if (familyRepresentations.size > 1) oversizedFamilies.add(family);
  }
  for (const [family, indexes] of chunkIndexes) {
    const sortedIndexes = [...indexes].sort((a, b) => a - b);
    if (sortedIndexes.some((index, position) => index !== position)) {
      oversizedFamilies.add(family);
    }
  }

  return new Set(
    supabaseCookies
      .filter(({ name }) => {
        const family = supabaseCookieFamily(name);
        return family !== null && oversizedFamilies.has(family);
      })
      .map(({ name }) => name),
  );
}

export function hasOversizedSupabaseAuthCookies(
  documentRef: Document,
  maxLength = MAX_COOKIE_HEADER_LENGTH,
): boolean {
  return getSupabaseCookieNamesToExpire(parseCookieHeader(documentRef.cookie), maxLength).size > 0;
}

export function normalizeCookieOptions(options: CookieOptions = {}, secure = false): CookieOptions {
  const normalized = { ...options };
  delete normalized.domain;
  return {
    ...normalized,
    path: "/",
    sameSite: "lax",
    secure: options.secure ?? secure,
  };
}

function deletionOptions(options: CookieOptions = {}, secure = false): CookieOptions {
  return {
    ...normalizeCookieOptions(options, secure),
    maxAge: 0,
    expires: new Date(0),
  };
}

function expireCookie(documentRef: Document, name: string, options: CookieOptions = {}) {
  documentRef.cookie = serializeCookieHeader(
    name,
    "",
    deletionOptions(options, documentRef.location.protocol === "https:"),
  );
}

export function clearSupabaseAuthCookies(documentRef: Document): number {
  const cookies = parseCookieHeader(documentRef.cookie);
  const names = new Set(
    cookies.filter(({ name }) => SUPABASE_COOKIE.test(name)).map(({ name }) => name),
  );

  for (const name of names) expireCookie(documentRef, name);
  return names.size;
}

export function clearAllSupabaseAuthCookies(documentRef?: Document): number {
  const targetDocument = documentRef ?? (typeof document === "undefined" ? undefined : document);
  if (!targetDocument) return 0;

  const names = new Set(
    parseCookieHeader(targetDocument.cookie)
      .filter(({ name }) => /^sb-/.test(name))
      .map(({ name }) => name),
  );
  const options = {
    ...deletionOptions({}, targetDocument.location.protocol === "https:"),
    domain: targetDocument.location.hostname,
  };

  for (const name of names) {
    expireCookie(targetDocument, name);
    if (targetDocument.location.hostname) {
      targetDocument.cookie = serializeCookieHeader(name, "", options);
    }
  }
  return names.size;
}

export function clearSkillBridgeCookies(documentRef: Document): number {
  const names = new Set(
    parseCookieHeader(documentRef.cookie)
      .filter(({ name }) => SUPABASE_COOKIE.test(name) || APP_COOKIE_NAMES.has(name))
      .map(({ name }) => name),
  );
  for (const name of names) expireCookie(documentRef, name);
  return names.size;
}

function isDeletion({ value, options }: SupabaseCookie): boolean {
  return value.length === 0 || options?.maxAge === 0;
}

function projectCookieHeader(
  existingCookies: Array<{ name: string; value: string }>,
  cookiesToWrite: SupabaseCookie[],
  cookiesToExpire: Set<string>,
): Array<{ name: string; value: string }> {
  const writtenNames = new Set(cookiesToWrite.map(({ name }) => name));
  return [
    ...existingCookies.filter(({ name }) => !cookiesToExpire.has(name) && !writtenNames.has(name)),
    ...cookiesToWrite.map(({ name, value }) => ({ name, value })),
  ];
}

export function planSupabaseCookieWrites(
  cookiesToSet: SupabaseCookie[],
  existingCookies: Array<{ name: string; value: string }>,
): { cookiesToWrite: SupabaseCookie[]; cookiesToExpire: string[]; rejected: boolean } {
  const activeSupabaseWrites = cookiesToSet.filter(
    ({ name, value, options }) =>
      SUPABASE_COOKIE.test(name) && value.length > 0 && options?.maxAge !== 0,
  );
  const invalidFamilies = new Set<string>();
  const representations = new Map<string, Set<"base" | "chunk">>();
  const seenWriteNames = new Set<string>();
  const chunkIndexes = new Map<string, Set<number>>();
  for (const { name } of activeSupabaseWrites) {
    const family = supabaseCookieFamily(name);
    if (!family) continue;

    const chunk = COOKIE_CHUNK.exec(name);
    const familyRepresentations = representations.get(family) ?? new Set();
    familyRepresentations.add(chunk ? "chunk" : "base");
    representations.set(family, familyRepresentations);

    if (seenWriteNames.has(name)) invalidFamilies.add(family);
    seenWriteNames.add(name);
    if (chunk) {
      const indexes = chunkIndexes.get(family) ?? new Set<number>();
      indexes.add(Number(chunk[2]));
      chunkIndexes.set(family, indexes);
    }
  }
  for (const [family, familyRepresentations] of representations) {
    if (familyRepresentations.size > 1) invalidFamilies.add(family);
  }
  for (const [family, indexes] of chunkIndexes) {
    const sortedIndexes = [...indexes].sort((a, b) => a - b);
    if (sortedIndexes.some((index, position) => index !== position)) {
      invalidFamilies.add(family);
    }
  }

  const desiredNamesByFamily = new Map<string, Set<string>>();

  for (const { name } of activeSupabaseWrites) {
    const family = supabaseCookieFamily(name);
    if (!family || invalidFamilies.has(family)) continue;
    const desiredNames = desiredNamesByFamily.get(family) ?? new Set<string>();
    desiredNames.add(name);
    desiredNamesByFamily.set(family, desiredNames);
  }

  const cookiesToExpire = new Set<string>(cookiesToSet.filter(isDeletion).map(({ name }) => name));
  const existingCleanup = getApplicationCookieNamesToExpire(existingCookies);
  for (const name of existingCleanup) cookiesToExpire.add(name);

  for (const family of invalidFamilies) {
    for (const { name } of [...existingCookies, ...cookiesToSet]) {
      if (supabaseCookieFamily(name) === family) cookiesToExpire.add(name);
    }
  }

  for (const { name } of existingCookies) {
    const family = supabaseCookieFamily(name);
    const desiredNames = family ? desiredNamesByFamily.get(family) : undefined;
    if (desiredNames && !desiredNames.has(name)) cookiesToExpire.add(name);
  }

  let cookiesToWrite = cookiesToSet.filter((cookie) => {
    if (isDeletion(cookie)) return false;
    const family = supabaseCookieFamily(cookie.name);
    return !family || !invalidFamilies.has(family);
  });
  let rejected = invalidFamilies.size > 0;
  let projectedCookies = projectCookieHeader(existingCookies, cookiesToWrite, cookiesToExpire);
  warnCookieHeaderSize(projectedCookies, "planned cookie write");

  if (cookieHeaderLength(projectedCookies) >= MAX_COOKIE_HEADER_LENGTH) {
    console.warn(
      `[SkillBridge cookies] Planned cookie write exceeds the ${MAX_COOKIE_HEADER_LENGTH}-byte Cookie header budget; clearing old Supabase cookies before retrying.`,
    );
    const writtenNames = new Set(cookiesToWrite.map(({ name }) => name));
    for (const { name } of existingCookies) {
      if (SUPABASE_COOKIE.test(name) && !writtenNames.has(name)) cookiesToExpire.add(name);
    }
    projectedCookies = projectCookieHeader(existingCookies, cookiesToWrite, cookiesToExpire);

    if (cookieHeaderLength(projectedCookies) >= MAX_COOKIE_HEADER_LENGTH) {
      for (const { name } of cookiesToSet) {
        if (SUPABASE_COOKIE.test(name)) cookiesToExpire.add(name);
      }
      cookiesToWrite = [];
      rejected = true;
      projectedCookies = projectCookieHeader(existingCookies, cookiesToWrite, cookiesToExpire);
      warnCookieHeaderSize(projectedCookies, "cookie cleanup");
    }
  }

  return { cookiesToWrite, cookiesToExpire: [...cookiesToExpire], rejected };
}

export function writeCookieWithinBudget(
  documentRef: Document,
  name: string,
  value: string,
  options: CookieOptions = {},
): boolean {
  const plan = planSupabaseCookieWrites(
    [{ name, value, options }],
    parseCookieHeader(documentRef.cookie),
  );
  for (const expiredName of plan.cookiesToExpire) expireCookie(documentRef, expiredName);
  for (const cookie of plan.cookiesToWrite) {
    documentRef.cookie = serializeCookieHeader(
      cookie.name,
      cookie.value,
      normalizeCookieOptions(cookie.options, documentRef.location.protocol === "https:"),
    );
  }
  return !plan.rejected;
}

function sessionTokenFamily(name: string): string | null {
  const family = COOKIE_CHUNK.exec(name)?.[1] ?? name;
  return /^sb-.+-auth-token$/.test(family) ? family : null;
}

function isLegacyAvatarAuthUser(value: unknown): value is LegacyAvatarAuthUser {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const user = value as Record<string, unknown>;
  return (
    typeof user.id === "string" &&
    typeof user.created_at === "string" &&
    (user.email === undefined || user.email === null || typeof user.email === "string") &&
    (user.user_metadata === undefined ||
      user.user_metadata === null ||
      (typeof user.user_metadata === "object" && !Array.isArray(user.user_metadata)))
  );
}

function getLegacyAvatarFromUserStorage(
  documentRef: Document,
  storageKey: string,
): LegacyAvatarAuthUser | null {
  const storage = documentRef.defaultView?.localStorage;
  if (!storage) return null;

  let serialized: string | null;
  try {
    serialized = storage.getItem(`${storageKey}-user`);
  } catch (error) {
    console.warn("[SkillBridge auth] Could not inspect the cached Supabase user.", error);
    return null;
  }
  if (!serialized) return null;

  let storedValue: unknown;
  try {
    storedValue = JSON.parse(serialized);
  } catch (error) {
    console.warn("[SkillBridge auth] Could not parse the cached Supabase user.", error);
    return null;
  }

  if (!storedValue || typeof storedValue !== "object" || !("user" in storedValue)) return null;
  const user = (storedValue as { user?: unknown }).user;
  if (!isLegacyAvatarAuthUser(user)) return null;
  if (!cacheLegacyStudentAvatarFromAuthUser(user)) return null;

  try {
    storage.setItem(
      `${storageKey}-user`,
      JSON.stringify({
        user: {
          ...user,
          user_metadata: { ...user.user_metadata, avatar_url: null },
        },
      }),
    );
  } catch (error) {
    console.warn("[SkillBridge auth] Could not compact the cached Supabase user.", error);
  }
  return user;
}

function scheduleLegacyAvatarCleanup(documentRef: Document, user: LegacyAvatarAuthUser): void {
  documentRef.defaultView?.setTimeout(() => {
    void import("./auth")
      .then(({ sanitizeLegacyAvatarMetadata }) => sanitizeLegacyAvatarMetadata(user))
      .catch((error: unknown) => {
        console.error(
          "[SkillBridge auth] Could not remove the legacy avatar from metadata.",
          error,
        );
      });
  }, 0);
}

export function createBrowserSupabaseCookieAdapter(documentRef: Document) {
  let detectedUnsafeCookies = false;
  const deferredSessionCookies = new Map<string, string>();
  const setAll: SetAllCookies = (cookiesToSet) => {
    const cookieFamilies = new Set(
      cookiesToSet
        .map(({ name }) => sessionTokenFamily(name))
        .filter((name): name is string => name !== null),
    );
    const sessionFamilies = new Set(
      cookiesToSet
        .filter((cookie) => cookie.value.length > 0 && cookie.options?.maxAge !== 0)
        .map(({ name }) => sessionTokenFamily(name))
        .filter((name): name is string => name !== null),
    );
    const deferredFamilies = new Set<string>();

    for (const family of sessionFamilies) {
      const user = getLegacyAvatarFromUserStorage(documentRef, family);
      if (!user) continue;
      deferredFamilies.add(family);
      scheduleLegacyAvatarCleanup(documentRef, user);
    }

    if (deferredFamilies.size > 0) {
      const existingCookies = parseCookieHeader(documentRef.cookie);
      for (const { name } of existingCookies) {
        if (deferredFamilies.has(sessionTokenFamily(name) ?? "")) expireCookie(documentRef, name);
      }
      for (const name of deferredSessionCookies.keys()) {
        if (deferredFamilies.has(sessionTokenFamily(name) ?? "")) {
          deferredSessionCookies.delete(name);
        }
      }
      for (const { name, value, options } of cookiesToSet) {
        const family = sessionTokenFamily(name);
        if (!family || !deferredFamilies.has(family)) continue;
        if (isDeletion({ name, value, options })) deferredSessionCookies.delete(name);
        else deferredSessionCookies.set(name, value);
      }
    }

    const cookiesForDocument = cookiesToSet.filter(
      ({ name }) => !deferredFamilies.has(sessionTokenFamily(name) ?? ""),
    );
    const plan = planSupabaseCookieWrites(
      cookiesForDocument,
      parseCookieHeader(documentRef.cookie),
    );

    for (const name of plan.cookiesToExpire) expireCookie(documentRef, name);
    for (const { name, value, options } of plan.cookiesToWrite) {
      documentRef.cookie = serializeCookieHeader(
        name,
        value,
        normalizeCookieOptions(options, documentRef.location.protocol === "https:"),
      );
    }

    for (const family of cookieFamilies) {
      if (!deferredFamilies.has(family)) {
        for (const name of deferredSessionCookies.keys()) {
          if (sessionTokenFamily(name) === family) deferredSessionCookies.delete(name);
        }
      }
    }

    if (plan.rejected) {
      detectedUnsafeCookies = true;
      throw new Error(
        "The session cookies exceed the safe request-header size. Please sign in again after clearing this site's cookies.",
      );
    }
  };

  return {
    encode: "tokens-only" as const,
    getAll: () => {
      const cookies = parseCookieHeader(documentRef.cookie);
      const totalLength = warnCookieHeaderSize(cookies, "browser cookie read");
      if (totalLength >= MAX_COOKIE_HEADER_LENGTH) {
        detectedUnsafeCookies = true;
        clearAllSupabaseAuthCookies(documentRef);
      }
      const expiredNames = getApplicationCookieNamesToExpire(cookies);
      if (expiredNames.size > 0) {
        detectedUnsafeCookies = true;
      }
      for (const name of expiredNames) {
        if (totalLength < MAX_COOKIE_HEADER_LENGTH || !/^sb-/.test(name)) {
          expireCookie(documentRef, name);
        }
      }

      const currentCookies = parseCookieHeader(documentRef.cookie).filter(({ name }) => {
        if (totalLength >= MAX_COOKIE_HEADER_LENGTH && /^sb-/.test(name)) return false;
        return !expiredNames.has(name);
      });
      const values = new Map(currentCookies.map(({ name, value }) => [name, value]));
      for (const [name, value] of deferredSessionCookies) values.set(name, value);
      return [...values].map(([name, value]) => ({ name, value }));
    },
    detectedUnsafeCookies: () => detectedUnsafeCookies,
    setAll,
  };
}
