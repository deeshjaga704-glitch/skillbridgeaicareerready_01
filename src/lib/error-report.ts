/**
 * Sends errors to a webhook so the team can see them without reading server logs.
 * Set ERROR_WEBHOOK_URL (server) or VITE_ERROR_WEBHOOK_URL (browser) to enable it.
 * Without a key nothing is sent, so local work stays quiet.
 */
type ErrorContext = Record<string, string | number | boolean | undefined>;

const BROWSER_WEBHOOK = import.meta.env["VITE_ERROR_WEBHOOK_URL"] as string | undefined;

function payloadFor(error: unknown, context: ErrorContext) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    message,
    stack: error instanceof Error ? error.stack : undefined,
    context,
    url: typeof window === "undefined" ? undefined : window.location.href,
    at: new Date().toISOString(),
  };
}

export function reportClientError(error: unknown, context: ErrorContext = {}) {
  console.error("[app] error reported", error, context);
  const endpoint = BROWSER_WEBHOOK?.trim();
  if (!endpoint) return;
  void fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payloadFor(error, context)),
    keepalive: true,
  }).catch(() => {
    // Reporting must never break the page.
  });
}

export async function reportServerError(
  error: unknown,
  context: ErrorContext = {},
  endpoint = process.env["ERROR_WEBHOOK_URL"],
) {
  console.error("[app] error reported", error, context);
  const target = endpoint?.trim();
  if (!target) return;
  try {
    await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payloadFor(error, context)),
    });
  } catch {
    // Reporting must never break the request.
  }
}
