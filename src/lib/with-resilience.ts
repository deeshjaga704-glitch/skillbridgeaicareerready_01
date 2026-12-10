import type { RateLimitPayload } from "./rate-limit";

type CircuitState = {
  consecutiveFailures: number;
  openUntil: number;
};

export type ResilienceOptions<T> = {
  key: string;
  timeoutMs: number;
  retries?: number;
  failureThreshold?: number;
  openMs?: number;
  fallback?: (error: unknown) => T | Promise<T>;
  fallbackOnAnyError?: boolean;
  now?: () => number;
};

export class UpstreamTimeoutError extends Error {
  readonly code = "UPSTREAM_TIMEOUT";

  constructor(timeoutMs: number) {
    super(`The upstream service did not respond within ${timeoutMs} ms.`);
    this.name = "UpstreamTimeoutError";
  }
}

export class CircuitOpenError extends Error {
  readonly code = "CIRCUIT_OPEN";

  constructor(key: string) {
    super(`The upstream service "${key}" is temporarily unavailable.`);
    this.name = "CircuitOpenError";
  }
}

const circuits = new Map<string, CircuitState>();
const UPSTREAM_FAILURE_PATTERN =
  /network|fetch failed|timeout|temporarily unavailable|overloaded|rate limit|HTTP (?:429|5\d\d)|ECONN|EAI_AGAIN/i;

export function isUpstreamFailure(error: unknown): boolean {
  if (error instanceof UpstreamTimeoutError) return true;
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;

  if ("name" in error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return true;
  }
  if ("status" in error && typeof error.status === "number") {
    return error.status === 429 || error.status >= 500;
  }
  return "message" in error && typeof error.message === "string"
    ? UPSTREAM_FAILURE_PATTERN.test(error.message)
    : false;
}

function recordFailure(state: CircuitState, options: ResilienceOptions<unknown>) {
  state.consecutiveFailures += 1;
  if (state.consecutiveFailures >= (options.failureThreshold ?? 5)) {
    state.openUntil = (options.now ?? Date.now)() + (options.openMs ?? 30_000);
  }
}

async function resolveFallback<T>(options: ResilienceOptions<T>, error: unknown): Promise<T> {
  if (options.fallback) return options.fallback(error);
  throw error;
}

export async function withResilience<T>(
  options: ResilienceOptions<T>,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const now = options.now ?? Date.now;
  const state = circuits.get(options.key) ?? { consecutiveFailures: 0, openUntil: 0 };
  circuits.set(options.key, state);

  if (state.openUntil > now()) {
    return resolveFallback(options, new CircuitOpenError(options.key));
  }
  if (state.openUntil > 0) {
    state.consecutiveFailures = 0;
    state.openUntil = 0;
  }

  const retries = Math.max(0, Math.floor(options.retries ?? 0));
  for (let attempt = 0; ; attempt += 1) {
    const signal = AbortSignal.timeout(options.timeoutMs);
    let rejectTimeout: (() => void) | undefined;
    const timeoutPromise = new Promise<T>((_resolve, reject) => {
      rejectTimeout = () => reject(new UpstreamTimeoutError(options.timeoutMs));
      if (signal.aborted) rejectTimeout();
      else signal.addEventListener("abort", rejectTimeout, { once: true });
    });

    try {
      const result = await Promise.race([
        Promise.resolve().then(() => operation(signal)),
        timeoutPromise,
      ]);
      state.consecutiveFailures = 0;
      state.openUntil = 0;
      return result;
    } catch (error) {
      const upstreamFailure = isUpstreamFailure(error);
      if (upstreamFailure && attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      if (upstreamFailure) recordFailure(state, options);
      if (upstreamFailure || options.fallbackOnAnyError) return resolveFallback(options, error);
      throw error;
    } finally {
      if (rejectTimeout) signal.removeEventListener("abort", rejectTimeout);
    }
  }
}

export type ServerFnRateLimit = RateLimitPayload;

export function isRateLimitPayload(value: unknown): value is RateLimitPayload {
  return (
    value !== null &&
    typeof value === "object" &&
    "code" in value &&
    value.code === "RATE_LIMITED" &&
    "error" in value &&
    typeof value.error === "string"
  );
}

export async function unwrapServerFnResponse<T>(
  result: T | Response,
): Promise<T | RateLimitPayload> {
  if (typeof Response === "undefined" || !(result instanceof Response)) return result as T;

  let body: unknown;
  try {
    body = await result.json();
  } catch {
    if (!result.ok) throw new Error(`The request failed with status ${result.status}.`);
    throw new Error("The server returned an unreadable response.");
  }

  if (result.status === 429 && isRateLimitPayload(body)) return body;
  if (!result.ok) {
    const message =
      body !== null && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : `The request failed with status ${result.status}.`;
    throw new Error(message);
  }
  return body as T;
}
