/**
 * CLOUD DYNASTY — Original Celestial Sovereignty Emblem
 * Architectural hairline horizon, infinity ring, and sovereign star-diamond apex.
 */

export default function DynastyEmblem({
  size = 28,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Cloud Dynasty emblem"
      className={className}
    >
      <defs>
        <linearGradient id="cd-emblem-gold" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4F3EF" />
          <stop offset="48%" stopColor="#C8A96B" />
          <stop offset="100%" stopColor="#315D91" />
        </linearGradient>
        <linearGradient id="cd-emblem-silver" x1="8" y1="32" x2="56" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#AAB7C8" stopOpacity="0.25" />
          <stop offset="50%" stopColor="#D9E0E8" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#AAB7C8" stopOpacity="0.25" />
        </linearGradient>
      </defs>

      {/* Outer sovereign octagonal ring */}
      <g className="cd-emblem-ring">
        <circle cx="32" cy="32" r="27" stroke="url(#cd-emblem-gold)" strokeWidth="1.2" />
        <path
          d="M32 3 L35 9 M61 32 L55 35 M32 61 L29 55 M3 32 L9 29"
          stroke="#C8A96B"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </g>

      {/* Inner celestial horizon arc */}
      <path
        d="M12 39 C19 29, 45 29, 52 39"
        stroke="url(#cd-emblem-silver)"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M18 45 C24 39, 40 39, 46 45"
        stroke="#AAB7C8"
        strokeWidth="0.9"
        strokeOpacity="0.55"
        strokeLinecap="round"
      />

      {/* Sovereign diamond crown / apex star */}
      <path
        d="M32 13 L39.5 27 L32 36 L24.5 27 Z"
        stroke="#F4F3EF"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="25.5" r="2" fill="#C8A96B" />
    </svg>
  );
}
