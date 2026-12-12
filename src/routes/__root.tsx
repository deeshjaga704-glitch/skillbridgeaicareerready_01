import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { exchangeOAuthCallbackCode, getAuthenticatedSession } from "@/lib/supabase/auth";
import { ensureOAuthStudentProfile } from "@/lib/supabase/profile";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

const PUBLIC_PATHS = [
  "/",
  "/auth",
  "/auth/",
  "/auth/callback",
  "/report/",
  "/v/",
  "/p/",
  "/signoff/",
  "/campus",
  "/sitemap.xml",
];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((path) =>
    path.endsWith("/") ? pathname.startsWith(path) : pathname === path,
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-all hover:brightness-95"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-all hover:brightness-95"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location }) => {
    if (isPublicPath(location.pathname)) return;

    const user = await getAuthenticatedSession();
    if (!user) {
      throw redirect({ to: "/auth", search: { intent: "onboarding" } });
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "google-site-verification", content: "o65jvdWt4KKmNre1alz1nEtIJ1zr9rkZd1yZH8A1VS8" },
      { title: "SkillBridge AI — Verified career readiness for students" },
      {
        name: "description",
        content:
          "SkillBridge AI turns college years into a verified readiness score employers can trust. Verify skills, close gaps, and land your first job.",
      },
      { property: "og:title", content: "SkillBridge AI — Verified career readiness for students" },
      {
        property: "og:description",
        content:
          "SkillBridge AI turns college years into a verified readiness score employers can trust. Verify skills, close gaps, and land your first job.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "SkillBridge AI — Verified career readiness for students" },
      {
        name: "twitter:description",
        content:
          "SkillBridge AI turns college years into a verified readiness score employers can trust. Verify skills, close gaps, and land your first job.",
      },
      {
        property: "og:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/aad1d8eb-1068-42ad-a58a-7de92fe01cc4",
      },
      {
        name: "twitter:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/aad1d8eb-1068-42ad-a58a-7de92fe01cc4",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/favicon.svg" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap",
      },
    ],
    // Set the saved theme before first paint so a dark-mode user sees no white flash.
    scripts: [{ children: THEME_INIT_SCRIPT }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <OAuthCallbackHandler />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}

function OAuthCallbackHandler() {
  const navigate = useNavigate();
  const handledCallback = useRef<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const isCallbackPath = url.pathname === "/auth/callback";
    if (url.pathname !== "/" && !isCallbackPath) return;

    const code = url.searchParams.get("code");
    const providerError = url.searchParams.get("error");
    const errorDescription = url.searchParams.get("error_description");
    if (!code && !providerError && !errorDescription && !isCallbackPath) return;

    const callbackKey = code ?? `${providerError}:${errorDescription}`;
    if (handledCallback.current === callbackKey) return;
    handledCallback.current = callbackKey;
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.hash}`);

    void (async () => {
      try {
        if (providerError || errorDescription || !code) {
          throw new Error("OAuth provider returned an incomplete sign-in response.");
        }
        const user = await exchangeOAuthCallbackCode(code);
        const isNewProfile = await ensureOAuthStudentProfile(user);
        await navigate({
          to: isNewProfile ? "/onboarding" : "/dashboard",
          replace: true,
        });
      } catch (error) {
        console.error("Could not complete the OAuth callback.", error);
        await navigate({
          to: "/auth",
          search: { intent: "login", oauthError: "callback_failed" },
          replace: true,
        });
      }
    })();
  }, [navigate]);

  return null;
}
