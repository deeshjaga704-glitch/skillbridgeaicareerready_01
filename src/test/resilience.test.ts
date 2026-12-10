import { describe, expect, it } from "vitest";
import { consumeSlidingWindow, enforceServerFunctionRateLimit } from "@/lib/rate-limit";
import {
  CircuitOpenError,
  UpstreamTimeoutError,
  unwrapServerFnResponse,
  withResilience,
} from "@/lib/with-resilience";

describe("server resilience helpers", () => {
  it("enforces a sliding-window limit and expires requests at the boundary", () => {
    const key = `sliding-window:${Date.now()}:${Math.random()}`;

    expect(consumeSlidingWindow(key, 2, 1000, 1000)).toEqual({ allowed: true });
    expect(consumeSlidingWindow(key, 2, 1000, 1500)).toEqual({ allowed: true });
    expect(consumeSlidingWindow(key, 2, 1000, 1999).allowed).toBe(false);
    expect(consumeSlidingWindow(key, 2, 1000, 2000)).toEqual({ allowed: true });
  });

  it("returns a structured HTTP 429 when an AI request exceeds its limit", async () => {
    const userId = `rate-limit:${Date.now()}:${Math.random()}`;
    let response: Response | null = null;

    for (let request = 0; request < 16; request += 1) {
      response = enforceServerFunctionRateLimit(userId, "ai");
    }

    expect(response?.status).toBe(429);
    await expect(response?.json()).resolves.toEqual({
      error: "Too many requests. Please wait a moment and try again.",
      code: "RATE_LIMITED",
    });
  });

  it("opens a circuit after five consecutive upstream failures", async () => {
    const key = `circuit:${Date.now()}:${Math.random()}`;
    let now = 1000;
    const options = { key, timeoutMs: 1000, openMs: 30_000, now: () => now };

    for (let failure = 0; failure < 5; failure += 1) {
      await expect(
        withResilience(options, async () => {
          throw new TypeError("fetch failed");
        }),
      ).rejects.toBeInstanceOf(TypeError);
    }

    await expect(withResilience(options, async () => "unreachable")).rejects.toBeInstanceOf(
      CircuitOpenError,
    );

    now += 30_001;
    await expect(withResilience(options, async () => "recovered")).resolves.toBe("recovered");
  });

  it("fails an upstream operation after the configured timeout", async () => {
    await expect(
      withResilience(
        { key: `timeout:${Date.now()}:${Math.random()}`, timeoutMs: 5 },
        () => new Promise<never>(() => undefined),
      ),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it("retries a transient upstream failure once with a fresh timeout signal", async () => {
    const signals: AbortSignal[] = [];
    const result = await withResilience(
      { key: `retry:${Date.now()}:${Math.random()}`, timeoutMs: 1000, retries: 1 },
      async (signal) => {
        signals.push(signal);
        if (signals.length === 1) throw new TypeError("fetch failed");
        return "recovered";
      },
    );

    expect(result).toBe("recovered");
    expect(signals).toHaveLength(2);
    expect(signals[0]).not.toBe(signals[1]);
  });

  it("unwraps raw rate-limit responses for server-function callers", async () => {
    const result = await unwrapServerFnResponse(
      Response.json(
        {
          error: "Too many requests. Please wait a moment and try again.",
          code: "RATE_LIMITED",
        },
        { status: 429 },
      ),
    );

    expect(result).toEqual({
      error: "Too many requests. Please wait a moment and try again.",
      code: "RATE_LIMITED",
    });
  });
});
