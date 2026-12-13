import { useEffect } from "react";

import { reportClientError } from "@/lib/error-report";

/** Listens for uncaught browser errors and sends them to the error webhook. */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      reportClientError(event.error ?? event.message, { source: "window.error" });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportClientError(event.reason, { source: "unhandledrejection" });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
