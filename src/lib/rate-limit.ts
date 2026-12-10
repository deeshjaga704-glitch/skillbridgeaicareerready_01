import { getRequest } from "@tanstack/react-start/server";

export type RateLimitPayload = {
  error: "Too many requests. Please wait a moment and try again.";
  code: "RATE_LIMITED";
};

type RateLimitCategory = "general" | "ai";

const WINDOW_MS = 60_000;
const GENERAL_REQUESTS_PER_MINUTE = 60;
const AI_REQUESTS_PER_MINUTE = 15;
const MAX_RATE_LIMIT_BUCKETS = 10_000;
const buckets = new Map<string, number[]>();

export const RATE_LIMITED_PAYLOAD: RateLimitPayload = {
  error: "Too many requests. Please wait a moment and try again.",
  code: "RATE_LIMITED",
};

export function consumeSlidingWindow(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: true } | { allowed: false; retryAfterMs: number } {
  const cutoff = now - windowMs;
  const timestamps = (buckets.get(key) ?? []).filter((timestamp) => timestamp > cutoff);

  if (timestamps.length >= limit) {
    buckets.set(key, timestamps);
    return {
      allowed: false,
      retryAfterMs: Math.max(1, windowMs - (now - (timestamps[0] ?? now))),
    };
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  if (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
    for (const [bucketKey, entries] of buckets) {
      const current = entries.filter((timestamp) => timestamp > cutoff);
      if (current.length === 0) buckets.delete(bucketKey);
      else buckets.set(bucketKey, current);
      if (buckets.size <= MAX_RATE_LIMIT_BUCKETS) break;
    }
  }
  while (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }

  return { allowed: true };
}

function requestIp(headers: Headers): string | null {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwardedIp = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedIp) return forwardedIp;

  return headers.get("cf-connecting-ip")?.trim() || null;
}

function resolveRequest(): Request | undefined {
  try {
    return getRequest();
  } catch {
    return undefined;
  }
}

export function enforceServerFunctionRateLimit(
  userId: string | null | undefined,
  category: RateLimitCategory,
  request?: Request,
): Response | null {
  const activeRequest = request ?? resolveRequest();
  if (!userId && !activeRequest) return null;

  const identity = userId?.trim()
    ? `user:${userId.trim()}`
    : `ip:${requestIp(activeRequest!.headers) ?? "unknown"}`;
  const generalLimit = consumeSlidingWindow(
    `general:${identity}`,
    GENERAL_REQUESTS_PER_MINUTE,
    WINDOW_MS,
  );
  if (!generalLimit.allowed) return createRateLimitedResponse(generalLimit.retryAfterMs);

  if (category === "ai") {
    const aiLimit = consumeSlidingWindow(`ai:${identity}`, AI_REQUESTS_PER_MINUTE, WINDOW_MS);
    if (!aiLimit.allowed) return createRateLimitedResponse(aiLimit.retryAfterMs);
  }

  return null;
}

function createRateLimitedResponse(retryAfterMs: number): Response {
  return Response.json(RATE_LIMITED_PAYLOAD, {
    status: 429,
    headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))) },
  });
}
