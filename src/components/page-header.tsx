import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The shared header for app pages. Use it for any page whose title sits on the
 * page colour (cherry cola in light mode), so the text stays readable.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header
      className={cn(
        "page-intro relative isolate overflow-hidden border-b border-border/60 pb-6",
        className,
      )}
    >
      <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-3">
          {eyebrow ? (
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="editorial-display">{title}</h1>
          {description ? <p className="leading-6 text-muted-foreground">{description}</p> : null}
          {children}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
