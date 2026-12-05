interface BrandLogoProps {
  compact?: boolean;
  showHeading?: boolean;
}

/**
 * Bespoke Orienteering Supply Map emblem:
 * Contour frame + course-purple medical cross & control leg vector.
 */
export function BrandLogo({ compact = false, showHeading = true }: BrandLogoProps) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 select-none">
      <svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Porcelain & contour border frame */}
        <rect
          x="1.5"
          y="1.5"
          width="33"
          height="33"
          rx="8"
          fill="#F5EEFC"
          stroke="#7B2CBF"
          strokeWidth="1.75"
        />
        {/* Topographic contour arc */}
        <path
          d="M5 24C10 19 14 27 21 21C25.5 17 28.5 18 31 15"
          stroke="#8C5A2B"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="2 2.5"
          opacity="0.7"
        />
        {/* Orienteering control triangle + medical cross core */}
        <path
          d="M18 7.5L27.5 24.5H8.5L18 7.5Z"
          fill="#FFFFFF"
          stroke="#7B2CBF"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M18 14.5V20.5M15 17.5H21"
          stroke="#7B2CBF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* Active telemetry beacon */}
        <circle cx="27.5" cy="9.5" r="2.5" fill="#7B2CBF" className="logo-pulse-dot" />
      </svg>

      {showHeading && (
        <div className={compact ? 'min-w-0 leading-tight md:sr-only' : 'min-w-0 leading-tight'}>
          <h1 className="truncate font-display text-lg font-bold tracking-tight text-[#1C1917]">
            MedPulse <span className="text-[#7B2CBF]">AI</span>
          </h1>
          <div className="truncate font-mono-code text-[10px] font-medium uppercase tracking-wider text-[#8C5A2B]">
            Supply Telemetry
          </div>
        </div>
      )}
    </div>
  );
}
