import { useId } from "react";
import { cn } from "@/lib/utils";

export function EditorialRibbonAccent({ className }: { className?: string }) {
  const gradientId = `editorial-ribbon-${useId().replace(/:/g, "")}`;

  return (
    <svg
      aria-hidden="true"
      className={cn(
        "editorial-ribbon-accent pointer-events-none absolute right-0 top-0 h-24 w-64 opacity-25",
        className,
      )}
      viewBox="0 0 320 120"
      fill="none"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="20"
          y1="100"
          x2="300"
          y2="20"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#2563EB" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <path
        className="editorial-ribbon-line"
        d="M-12 88C44 86 55 18 115 24c47 5 50 61 96 62 43 1 57-47 121-47"
        stroke={`url(#${gradientId})`}
        strokeWidth="2"
      />
      <path
        className="editorial-ribbon-line-secondary"
        d="M-12 103C46 101 65 44 112 46c44 2 53 53 98 54 46 1 66-36 122-37"
        stroke={`url(#${gradientId})`}
        strokeOpacity=".45"
      />
    </svg>
  );
}
