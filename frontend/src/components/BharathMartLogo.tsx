import React, { useId } from "react";

interface LogoProps {
  variant?: "full" | "compact" | "icon" | "stacked";
  theme?: "light" | "dark";
  className?: string;
  height?: number;
}

/**
 * BharathMart Official Brand Logo
 *
 * Design Elements:
 * 1. Bold, high-authority industrial typography representing India's manufacturing backbone.
 * 2. The "Bharat Dynamic Commerce Arc" in Royal Saffron-Gold (#FF9900 -> #F59E0B):
 *    A sweeping smile/arc that links Indian Factories ('B') directly to Customer Doorsteps ('t'),
 *    terminating in a forward-moving commerce arrow.
 * 3. Central Make-in-India emerald trust beacon above the brand.
 */
export default function BharathMartLogo({
  variant = "compact",
  theme = "light",
  className = "",
  height = 36,
}: LogoProps) {
  const uid = useId().replace(/:/g, "");
  const isDark = theme === "dark";
  const primaryTextColor = isDark ? "#FFFFFF" : "#0F172A"; // Industrial Slate / Navy
  const accentColor = "#FF9900"; // Royal Saffron Gold
  const accentColorEnd = "#F59E0B"; // Warm Amber
  const martStart = isDark ? "#FF9900" : "#EA580C";
  const martEnd = isDark ? "#FBBF24" : "#C2410C";
  const highlightDotColor = "#10B981"; // Emerald Trust Green

  const arcGradIconId = `bmArcGradIcon-${uid}`;
  const bgGradId = `bmBgGrad-${uid}`;
  const arcGradFullId = `bmArcGradFull-${uid}`;
  const martGradId = `bmMartGrad-${uid}`;
  const glowId = `bmGlow-${uid}`;

  if (variant === "icon") {
    return (
      <svg
        width={height}
        height={height}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`inline-block shrink-0 ${className}`}
        aria-label="BharathMart Emblem"
      >
        <defs>
          <linearGradient id={arcGradIconId} x1="6" y1="36" x2="42" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={accentColor} />
            <stop offset="100%" stopColor={accentColorEnd} />
          </linearGradient>
          <linearGradient id={bgGradId} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
        </defs>

        {/* Squircle App Tile Background */}
        <rect width="48" height="48" rx="12" fill={`url(#${bgGradId})`} />
        <rect x="0.5" y="0.5" width="47" height="47" rx="11.5" stroke="rgba(255,255,255,0.18)" />

        {/* Monogram 'B' */}
        <path
          d="M13 14H24C27.3137 14 30 16.2386 30 19C30 20.8565 28.7844 22.464 26.9645 23.3142C29.3512 24.1643 31 26.1283 31 28.5C31 31.5376 28.0899 34 24.5 34H13V14Z"
          fill="#FFFFFF"
        />
        <path
          d="M18 18.5V22.5H23.5C24.8807 22.5 26 21.6046 26 20.5C26 19.3954 24.8807 18.5 23.5 18.5H18ZM18 26.5V30H24C25.3807 30 26.5 29.1046 26.5 28C26.5 26.8954 25.3807 26 24 26H18V26.5Z"
          fill="#0F172A"
        />

        {/* Commerce Arc with Arrowhead */}
        <path
          d="M10 39C16 43 32 43 38 35.5"
          stroke={`url(#${arcGradIconId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M34 35.5L39.5 35L38 40.5"
          fill={`url(#${arcGradIconId})`}
          stroke={`url(#${arcGradIconId})`}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Trust Dot */}
        <circle cx="34" cy="15" r="2.5" fill={highlightDotColor} />
      </svg>
    );
  }

  // Width scales proportionally to height based on 210:48 aspect ratio
  const width = Math.round((height * 210) / 48);

  return (
    <div className={`inline-flex flex-col select-none ${className}`}>
      <svg
        width={width}
        height={height}
        viewBox="0 0 210 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block shrink-0"
        aria-label="BharathMart Logo"
      >
        <defs>
          <linearGradient id={arcGradFullId} x1="14" y1="42" x2="198" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={accentColor} />
            <stop offset="100%" stopColor={accentColorEnd} />
          </linearGradient>
          <linearGradient id={martGradId} x1="130" y1="12" x2="195" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={martStart} />
            <stop offset="100%" stopColor={martEnd} />
          </linearGradient>
          <filter id={glowId} x="0" y="30" width="210" height="20" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="1.5" result="glow" />
            <feComposite in="SourceGraphic" in2="glow" operator="over" />
          </filter>
        </defs>

        {/* Wordmark: BHARATH */}
        <text
          x="8"
          y="31"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif"
          fontWeight="900"
          fontSize="26"
          letterSpacing="-0.8"
          fill={primaryTextColor}
        >
          Bharath
        </text>

        {/* Wordmark: MART */}
        <text
          x="126"
          y="31"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif"
          fontWeight="900"
          fontSize="26"
          letterSpacing="-0.8"
          fill={`url(#${martGradId})`}
        >
          Mart
        </text>

        {/* Trust Dot (Green verified beacon above the 'h') */}
        <circle cx="118.5" cy="11.5" r="2.2" fill={highlightDotColor} />

        {/* The Dynamic Factory-to-Doorstep Arc (Curves under BharathMart with forward arrow) */}
        <g filter={`url(#${glowId})`}>
          <path
            d="M16 38.5 C 55 46.5, 145 46.5, 192 34.5"
            stroke={`url(#${arcGradFullId})`}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          {/* Forward Arrowhead at the end of the arc under 't' */}
          <path
            d="M185 33.5 L 195 33.5 L 191.5 41 Z"
            fill={`url(#${arcGradFullId})`}
          />
        </g>
      </svg>

      {variant === "full" && (
        <span
          className={`text-[9px] font-semibold tracking-wider uppercase -mt-0.5 ${
            isDark ? "text-slate-300/80" : "text-gray-500"
          }`}
          style={{ letterSpacing: "0.14em" }}
        >
          India Manufactures • Bharat Connects
        </span>
      )}
    </div>
  );
}

