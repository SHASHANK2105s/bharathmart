import React, { useId } from "react";

interface LogoProps {
  variant?: "full" | "compact" | "icon" | "stacked";
  theme?: "light" | "dark";
  className?: string;
  height?: number;
}

const CHAKRA_ANGLES = Array.from({ length: 24 }, (_, idx) => (idx * 15 * Math.PI) / 180);

function AshokaChakra({
  cx,
  cy,
  r,
  color = "#000080",
}: {
  cx: number;
  cy: number;
  r: number;
  color?: string;
}) {
  const spokeOuter = r * 0.88;
  const hubRadius = Math.max(0.7, r * 0.19);
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} stroke={color} strokeWidth={Math.max(0.65, r * 0.18)} fill="none" />
      <circle cx={cx} cy={cy} r={hubRadius} fill={color} />
      {CHAKRA_ANGLES.map((rad, i) => (
        <line
          key={i}
          x1={cx}
          y1={cy}
          x2={Number((cx + spokeOuter * Math.cos(rad)).toFixed(2))}
          y2={Number((cy + spokeOuter * Math.sin(rad)).toFixed(2))}
          stroke={color}
          strokeWidth={Math.max(0.32, r * 0.085)}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

/**
 * BharathMart Official Brand Logo
 *
 * Incorporates:
 * 1. Royal Golden State Ashoka Lion-Capital Emblem crown at the crest apex.
 * 2. Flowing Indian Tricolour Flag shield (Saffron #FF9933, White #FFFFFF, India Green #138808).
 * 3. Geometric 24-Spoke Ashoka Chakra (#000080) centered in the white Tricolour band.
 * 4. Tricolour Commerce Smile Ribbon anchoring Bharat's factory-to-doorstep promise.
 */
export default function BharathMartLogo({
  variant = "compact",
  theme = "light",
  className = "",
  height = 36,
}: LogoProps) {
  const uid = useId().replace(/:/g, "");
  const isDark = theme === "dark";
  const primaryTextColor = isDark ? "#FFFFFF" : "#0F172A";
  const martStart = isDark ? "#FF9933" : "#EA580C";
  const martEnd = isDark ? "#FBBF24" : "#C2410C";

  const bgGradId = `bmBgGrad-${uid}`;
  const goldGradId = `bmGoldGrad-${uid}`;
  const shieldClipId = `bmShieldClip-${uid}`;
  const martGradId = `bmMartGrad-${uid}`;

  if (variant === "icon") {
    return (
      <svg
        width={height}
        height={height}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`inline-block shrink-0 ${className}`}
        aria-label="BharathMart Indian Tricolour Emblem"
      >
        <defs>
          <linearGradient id={bgGradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#16233F" />
            <stop offset="100%" stopColor="#091020" />
          </linearGradient>
          <linearGradient id={goldGradId} x1="20" y1="5" x2="44" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
          <clipPath id={shieldClipId}>
            <path d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z" />
          </clipPath>
        </defs>

        {/* Deep Navy Heraldic Squircle Base */}
        <rect width="64" height="64" rx="15" fill={`url(#${bgGradId})`} />
        <rect x="0.8" y="0.8" width="62.4" height="62.4" rx="14.2" stroke={`url(#${goldGradId})`} strokeOpacity="0.48" strokeWidth="1.2" />

        {/* Ashoka Lion-Capital Emblem Crest Crown (Sculpted Gold Silhouette) */}
        <g fill={`url(#${goldGradId})`}>
          {/* Central upright Lion dome */}
          <path d="M28.6 15.8 C28.2 13.6 28.5 11.1 29.9 9.7 C30.6 9.0 31.3 8.8 32 8.8 C32.7 8.8 33.4 9.0 34.1 9.7 C35.5 11.1 35.8 13.6 35.4 15.8 Z" />
          {/* Left-facing Lion profile */}
          <path d="M22.2 15.8 C21.9 14.3 22.3 12.8 23.4 11.8 C24.3 10.9 25.6 10.2 26.8 10.6 C27.6 10.9 28.0 13.0 28.0 15.8 Z" />
          {/* Right-facing Lion profile */}
          <path d="M41.8 15.8 C42.1 14.3 41.7 12.8 40.6 11.8 C39.7 10.9 38.4 10.2 37.2 10.6 C36.4 10.9 36.0 13.0 36.0 15.8 Z" />
          {/* Abacus pedestal & lotus bell base */}
          <rect x="20.5" y="16.2" width="23" height="2.6" rx="1.1" />
          <path d="M22.5 19.1 H41.5 L39.2 21.2 H24.8 Z" />
        </g>
        <circle cx="32" cy="17.5" r="0.95" fill="#091020" />
        <path d="M28.3 12.4 L28.3 15.6 M35.7 12.4 L35.7 15.6" stroke="#091020" strokeWidth="0.6" strokeLinecap="round" />

        {/* Flowing Indian Tricolour Flag Shield */}
        <g clipPath={`url(#${shieldClipId})`}>
          {/* Saffron Top Band */}
          <path d="M12 20.5 H52 V32.2 C43 30.8 23 33.4 12 31.8 Z" fill="#FF9933" />
          {/* Pure White Center Band */}
          <path d="M12 31.4 C23 33 43 30.4 52 31.8 V42 C43 40.6 23 43.2 12 41.6 Z" fill="#FFFFFF" />
          {/* India Green Bottom Band */}
          <path d="M12 41.2 C23 42.8 43 40.2 52 41.6 V54 H12 Z" fill="#138808" />

          {/* Centered 24-Spoke Ashoka Chakra */}
          <AshokaChakra cx={32} cy={36.6} r={4.5} color="#000080" />
        </g>

        {/* Crisp metallic rim around Tricolour Shield */}
        <path
          d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z"
          stroke={`url(#${goldGradId})`}
          strokeWidth="1.2"
          fill="none"
        />

        {/* Golden Commerce Arc below Shield */}
        <path d="M16 54.8 C24.5 58.6, 39.5 58.6, 48.5 53.5" stroke="#FF9933" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M46 53 L50.5 52.8 L48.6 56.8 Z" fill="#FF9933" />
      </svg>
    );
  }

  // Horizontal full/compact/stacked wordmark with Tricolour ribbon & mini Chakra
  const width = Math.round((height * 224) / 48);

  return (
    <div className={`inline-flex flex-col select-none ${className}`}>
      <svg
        width={width}
        height={height}
        viewBox="0 0 224 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block shrink-0"
        aria-label="BharathMart Logo"
      >
        <defs>
          <linearGradient id={martGradId} x1="126" y1="10" x2="198" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={martStart} />
            <stop offset="100%" stopColor={martEnd} />
          </linearGradient>
          <linearGradient id={goldGradId} x1="115" y1="4" x2="128" y2="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>

        {/* Mini Golden Ashoka Emblem Crown over the wordmark crest */}
        <g fill={`url(#${goldGradId})`}>
          <path d="M118.2 9.1 C118.0 7.7 118.3 6.2 119.0 5.6 C119.4 5.3 120.0 5.3 120.4 5.6 C121.1 6.2 121.4 7.7 121.2 9.1 Z" />
          <path d="M114.6 9.1 C114.4 8.2 114.8 7.0 116.1 6.6 C116.9 6.4 117.6 7.3 117.7 9.1 Z" />
          <path d="M124.8 9.1 C125.0 8.2 124.6 7.0 123.3 6.6 C122.5 6.4 121.8 7.3 121.7 9.1 Z" />
          <rect x="114.0" y="9.4" width="11.4" height="1.35" rx="0.65" />
        </g>

        {/* Wordmark: Bharath */}
        <text
          x="6"
          y="29.5"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif"
          fontWeight="900"
          fontSize="26"
          letterSpacing="-0.8"
          fill={primaryTextColor}
        >
          Bharath
        </text>

        {/* Wordmark: Mart */}
        <text
          x="125"
          y="29.5"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif"
          fontWeight="900"
          fontSize="26"
          letterSpacing="-0.8"
          fill={`url(#${martGradId})`}
        >
          Mart
        </text>

        {/* Flowing Tricolour Flag Ribbon under Wordmark + Centered Ashoka Chakra */}
        <path d="M12 36.2 C 62 41.2, 146 41.2, 196 34.4" stroke="#FF9933" strokeWidth="2.3" strokeLinecap="round" />
        <path
          d="M12 39 C 62 44, 146 44, 196 37.2"
          stroke={isDark ? "#FFFFFF" : "#F8FAFC"}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path d="M12 41.8 C 62 46.8, 146 46.8, 196 40" stroke="#138808" strokeWidth="2.3" strokeLinecap="round" />

        {/* Tricolour Ribbon Forward Arrow */}
        <path d="M193 33.4 L203 34.8 L195.8 41.2 Z" fill="#FF9933" />

        {/* Crisp Centered Navy Chakra Medallion on the White Ribbon */}
        <circle cx="104" cy="40.8" r="5.3" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="0.6" />
        <AshokaChakra cx={104} cy={40.8} r={4.3} color="#000080" />
      </svg>

      {variant === "full" && (
        <span
          className={`text-[9px] font-semibold tracking-wider uppercase -mt-0.5 ${
            isDark ? "text-slate-300/85" : "text-slate-500"
          }`}
          style={{ letterSpacing: "0.14em" }}
        >
          India Manufactures • Bharat Connects
        </span>
      )}
    </div>
  );
}
