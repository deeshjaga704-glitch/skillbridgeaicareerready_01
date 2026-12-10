import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/auth/callback")({
  component: OAuthCallbackPage,
});

function OAuthCallbackPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <p className="text-sm text-muted-foreground" role="status">
        Completing your sign-in...
      </p>
    </main>
  );
}
