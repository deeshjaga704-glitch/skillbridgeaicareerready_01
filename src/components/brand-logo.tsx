import { useId } from "react";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
};

export function BrandLogo({ className }: BrandLogoProps) {
  const logoId = `skillbridge-logo-${useId().replace(/:/g, "")}`;
  const gradientId = `${logoId}-gradient`;
  const accentGradientId = `${logoId}-accent-gradient`;
  const glowId = `${logoId}-glow`;

  return (
    <span
      aria-label="SkillBridge AI"
      className={cn("inline-flex shrink-0 items-center gap-2 whitespace-nowrap", className)}
      role="img"
    >
      <svg
        aria-hidden="true"
        id={logoId}
        className="h-8 w-8 shrink-0 overflow-visible"
        fill="none"
        height="64"
        viewBox="0 0 64 64"
        width="64"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <style>{`
            #${logoId} .logo-stop-gold { stop-color: #D97706; }
            #${logoId} .logo-stop-cyan { stop-color: #0891B2; }
            #${logoId} .logo-stop-blue { stop-color: #2563EB; }
            #${logoId} .logo-stop-accent { stop-color: #D97706; }
            #${logoId} .logo-stop-accent-end { stop-color: #F59E0B; }
            #${logoId} .logo-cyan-accent { fill: #0891B2; }
            .dark #${logoId} .logo-stop-gold { stop-color: #FDE047; }
            .dark #${logoId} .logo-stop-cyan { stop-color: #38BDF8; }
            .dark #${logoId} .logo-stop-blue { stop-color: #22F3FF; }
            .dark #${logoId} .logo-stop-accent { stop-color: #FACC15; }
            .dark #${logoId} .logo-stop-accent-end { stop-color: #FDE047; }
            .dark #${logoId} .logo-cyan-accent { fill: #22F3FF; }
            .dark #${logoId} .logo-sparkles { filter: url(#${glowId}); }
          `}</style>
          <linearGradient
            id={gradientId}
            x1="6"
            y1="14"
            x2="46"
            y2="54"
            gradientUnits="userSpaceOnUse"
          >
            <stop className="logo-stop-gold" />
            <stop className="logo-stop-cyan" offset=".52" />
            <stop className="logo-stop-blue" offset="1" />
          </linearGradient>
          <linearGradient
            id={accentGradientId}
            x1="40"
            y1="8"
            x2="56"
            y2="24"
            gradientUnits="userSpaceOnUse"
          >
            <stop className="logo-stop-accent" />
            <stop className="logo-stop-accent-end" offset="1" />
          </linearGradient>
          <filter
            id={glowId}
            x="-30%"
            y="-30%"
            width="160%"
            height="160%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur stdDeviation="1.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g className="logo-sparkles">
          <path
            d="M26 14 Q31.5 28.5 46 34 Q31.5 39.5 26 54 Q20.5 39.5 6 34 Q20.5 28.5 26 14Z"
            fill={`url(#${gradientId})`}
          />
          <path
            d="M48 8 Q50.2 13.8 56 16 Q50.2 18.2 48 24 Q45.8 18.2 40 16 Q45.8 13.8 48 8Z"
            fill={`url(#${accentGradientId})`}
          />
          <path
            className="logo-cyan-accent"
            d="M49 37.5 Q50.8 42.2 55.5 44 Q50.8 45.8 49 50.5 Q47.2 45.8 42.5 44 Q47.2 42.2 49 37.5Z"
          />
        </g>
      </svg>

      <span className="flex items-center font-display text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
        SkillBridge
        <span className="ml-1.5 rounded-full border border-slate-800 bg-[#0F172A] px-2 py-1 text-[10px] font-extrabold uppercase leading-none tracking-wider text-[#38BDF8] dark:border-[#22F3FF]/70 dark:bg-[#0B1736] dark:text-[#22F3FF] dark:shadow-[0_0_12px_rgba(34,243,255,0.45)]">
          AI
        </span>
      </span>
    </span>
  );
}
