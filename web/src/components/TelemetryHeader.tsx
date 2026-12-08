import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { cn } from "@/lib/format";

interface TelemetryHeaderProps {
  width?: "default" | "wide" | "xl";
}

const WIDTH_CLASS: Record<NonNullable<TelemetryHeaderProps["width"]>, string> = {
  default: "max-w-[920px]",
  wide: "max-w-[1060px]",
  xl: "max-w-[1280px]",
};

interface IncandescentBulb {
  x: number;
  y: number;
  /** Independent baseline filament brightness (0.86..1.00) */
  b: number;
  /** 0 = standard warm tungsten glass, 1 = slightly warmer lower-voltage bulb */
  w: 0 | 1;
  /** Optional subtle asynchronous natural flicker / breathing class */
  cls?: string;
}

// Treatment 01: Archivo (SemiBold 600) "ECDLP" + clean, flat matte dark sign face
// (#171412, no decimal point, no visible frame or brass) with "LIVE" constructed exclusively
// from 36 individual incandescent glass bulbs with visible glowing tungsten filaments,
// asymmetric reflections, warm amber spill, and subtle natural variation.
// prefers-reduced-motion holds the static fully lit frame.
const SIGN_X = 668;
const SIGN_Y = 26;
const SIGN_W = 460;
const SIGN_H = 176;
const BULB_ORIGIN_X = SIGN_X + 36;
const BULB_R = 11.3;

const LIVE_BULBS: readonly IncandescentBulb[] = [
  // L (x = 0, 26, 52)
  { x: 0, y: 58, b: 0.99, w: 0 },
  { x: 0, y: 86, b: 0.91, w: 1, cls: "tungsten-breathe-2" },
  { x: 0, y: 114, b: 1.0, w: 0 },
  { x: 0, y: 142, b: 0.95, w: 0 },
  { x: 0, y: 170, b: 0.98, w: 0 },
  { x: 26, y: 170, b: 0.88, w: 1 },
  { x: 52, y: 170, b: 0.95, w: 0, cls: "tungsten-blink-c" },

  // I (serifed 3-wide: x = 104, 130, 156)
  { x: 104, y: 58, b: 0.93, w: 1 },
  { x: 130, y: 58, b: 1.0, w: 0, cls: "tungsten-breathe-1" },
  { x: 156, y: 58, b: 0.96, w: 0 },
  { x: 130, y: 86, b: 0.97, w: 0 },
  { x: 130, y: 114, b: 0.9, w: 1 },
  { x: 130, y: 142, b: 0.99, w: 0 },
  { x: 104, y: 170, b: 0.95, w: 0 },
  { x: 130, y: 170, b: 0.98, w: 0, cls: "tungsten-breathe-2" },
  { x: 156, y: 170, b: 0.89, w: 1 },

  // V (symmetrical taper: top x = 208..284, apex x = 246)
  { x: 208, y: 58, b: 0.97, w: 0 },
  { x: 208, y: 86, b: 0.92, w: 1 },
  { x: 221, y: 114, b: 0.99, w: 0, cls: "tungsten-breathe-1" },
  { x: 233, y: 142, b: 0.94, w: 0 },
  { x: 246, y: 170, b: 1.0, w: 0 },
  { x: 259, y: 142, b: 0.9, w: 1 },
  { x: 271, y: 114, b: 0.97, w: 0 },
  { x: 284, y: 86, b: 0.86, w: 1, cls: "tungsten-blink-a" },
  { x: 284, y: 58, b: 0.96, w: 0 },

  // E (x = 336, 362, 388)
  { x: 336, y: 58, b: 0.98, w: 0 },
  { x: 362, y: 58, b: 0.92, w: 1, cls: "tungsten-breathe-1" },
  { x: 388, y: 58, b: 0.99, w: 0, cls: "tungsten-blink-b" },
  { x: 336, y: 86, b: 0.95, w: 0 },
  { x: 336, y: 114, b: 1.0, w: 0 },
  { x: 362, y: 114, b: 0.94, w: 0 },
  { x: 384, y: 114, b: 0.88, w: 1 },
  { x: 336, y: 142, b: 0.96, w: 0 },
  { x: 336, y: 170, b: 0.99, w: 0, cls: "tungsten-breathe-2" },
  { x: 362, y: 170, b: 0.91, w: 1 },
  { x: 388, y: 170, b: 0.97, w: 0 },
];

export function TelemetryHeader({ width = "default" }: TelemetryHeaderProps) {
  const { pathname } = useLocation();
  const [scrolled, setScrolled] = useState<boolean>(
    () => typeof window !== "undefined" && window.scrollY > 8
  );

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const normalized = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const isLeaderboardSection =
    normalized === "/" ||
    normalized === "/pairings" ||
    normalized === "/pairing-friendly" ||
    normalized === "/bls12-381" ||
    normalized.startsWith("/curve/") ||
    normalized.startsWith("/proof/") ||
    normalized.startsWith("/solver/") ||
    normalized.startsWith("/u/");

  const isHowItWorksSection =
    normalized === "/how-it-works" ||
    normalized === "/protocol" ||
    normalized === "/spec" ||
    normalized === "/how" ||
    normalized === "/about";

  const navClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "inline-flex items-center py-1 sm:py-1.5 transition-colors whitespace-nowrap",
      isActive
        ? "text-ink font-semibold underline underline-offset-[5px] decoration-[1.5px] decoration-oxblood"
        : "text-ink-secondary hover:text-ink"
    );

  return (
    <header
      className={cn(
        "sticky top-0 z-30 w-full bg-paper/95 backdrop-blur-sm border-b transition-colors duration-200",
        scrolled ? "border-ink/14" : "border-transparent"
      )}
    >
      <div
        className={cn(
          "mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 md:py-0 md:h-15 px-5 sm:px-8",
          WIDTH_CLASS[width]
        )}
      >
        <Link
          to="/"
          aria-label="ecdlp.live home"
          className="inline-flex items-center py-1 group focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-oxblood rounded-[2px]"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 16 1134 196"
            className="h-[24px] sm:h-[27px] w-auto block group-hover:brightness-[1.03] transition-[filter]"
            role="img"
            aria-label="ECDLP LIVE"
          >
            <defs>
              {/* Warm amber light spill cast onto the flat dark sign face */}
              <radialGradient id="ecdlp-spill" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#F59E32" stopOpacity="0.86" />
                <stop offset="44%" stopColor="#C86618" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#171412" stopOpacity="0" />
              </radialGradient>
              {/* Translucent amber glass bulb envelope */}
              <radialGradient id="ecdlp-glass" cx="46%" cy="38%" r="58%">
                <stop offset="0%" stopColor="#FFFDF4" />
                <stop offset="28%" stopColor="#FFE18F" />
                <stop offset="62%" stopColor="#E48822" />
                <stop offset="88%" stopColor="#8A3E0E" />
                <stop offset="100%" stopColor="#451C06" />
              </radialGradient>
              {/* Slightly warmer / lower-voltage bulb variant */}
              <radialGradient id="ecdlp-glass-warm" cx="46%" cy="38%" r="58%">
                <stop offset="0%" stopColor="#FFF4D4" />
                <stop offset="28%" stopColor="#F7C96B" />
                <stop offset="62%" stopColor="#D27418" />
                <stop offset="88%" stopColor="#76320A" />
                <stop offset="100%" stopColor="#3A1705" />
              </radialGradient>
              {/* Hot warm-white tungsten filament center */}
              <radialGradient id="ecdlp-core" cx="50%" cy="46%" r="50%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
                <stop offset="46%" stopColor="#FFF0B8" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#EC962A" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Contemporary editorial grotesk wordmark unified with Archivo UI sans */}
            <text
              x="6"
              y="179"
              fontFamily='"Archivo", "Helvetica Neue", ui-sans-serif, system-ui, sans-serif'
              fontSize="184"
              fontWeight="600"
              letterSpacing="1"
              fill="var(--ink-primary)"
            >
              E<tspan dx="1">C</tspan>
              <tspan dx="2">D</tspan>
              <tspan dx="1">L</tspan>
              <tspan dx="-3">P</tspan>
            </text>

            {/* Clean, flat matte dark sign face — deepens cleanly at night with whisper-thin warm edge */}
            <rect
              x={SIGN_X}
              y={SIGN_Y}
              width={SIGN_W}
              height={SIGN_H}
              rx="4"
              fill="var(--live-sign-bg)"
              stroke="var(--live-sign-stroke)"
              strokeWidth="2.5"
            />

            {/* LIVE constructed exclusively from individual incandescent glass bulbs */}
            <g>
              {LIVE_BULBS.map((bulb, i) => {
                const cx = BULB_ORIGIN_X + bulb.x;
                const cy = bulb.y;
                const r = BULB_R;
                const spillR = r * 2.15;
                const filGlowR = r * 0.68;
                const fx1 = cx - r * 0.36;
                const fx2 = cx + r * 0.36;
                const fyBase = cy + r * 0.14;
                const fyTop = cy - r * 0.32;
                const fMidY = cy - r * 0.46;
                const specX = cx - r * 0.34;
                const specY = cy - r * 0.35;
                const rimPath = `M ${(cx + r * 0.14).toFixed(2)} ${(cy + r * 0.78).toFixed(2)} A ${(r * 0.8).toFixed(2)} ${(r * 0.8).toFixed(2)} 0 0 0 ${(cx + r * 0.76).toFixed(2)} ${(cy + r * 0.1).toFixed(2)}`;
                const glassFill =
                  bulb.w === 1 ? "url(#ecdlp-glass-warm)" : "url(#ecdlp-glass)";

                return (
                  <g key={i} opacity={bulb.b}>
                    {/* Unlit glass base stays grounded during subtle filament dips */}
                    <circle cx={cx} cy={cy + 0.8} r={r + 0.85} fill="#080605" opacity={0.82} />
                    <circle cx={cx} cy={cy} r={r} fill="#451C06" />

                    {/* Animated tungsten illumination layer */}
                    <g className={cn("marquee-bulb", bulb.cls)}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={spillR}
                        fill="url(#ecdlp-spill)"
                        opacity={0.64 * bulb.b}
                      />
                      <circle cx={cx} cy={cy} r={r} fill={glassFill} />
                      {/* Fine tungsten filament support leads */}
                      <path
                        d={`M ${(cx - r * 0.23).toFixed(2)} ${(cy + r * 0.64).toFixed(2)} L ${fx1.toFixed(2)} ${fyBase.toFixed(2)} M ${(cx + r * 0.23).toFixed(2)} ${(cy + r * 0.64).toFixed(2)} L ${fx2.toFixed(2)} ${fyBase.toFixed(2)}`}
                        stroke="#722F0A"
                        strokeWidth="0.95"
                        strokeOpacity="0.52"
                        fill="none"
                      />
                      {/* Hot tungsten core aura */}
                      <circle cx={cx} cy={cy - r * 0.1} r={filGlowR} fill="url(#ecdlp-core)" />
                      {/* Visible glowing coiled tungsten filament arch */}
                      <path
                        d={`M ${fx1.toFixed(2)} ${fyBase.toFixed(2)} C ${fx1.toFixed(2)} ${fyTop.toFixed(2)}, ${fx2.toFixed(2)} ${fyTop.toFixed(2)}, ${fx2.toFixed(2)} ${fyBase.toFixed(2)}`}
                        stroke="#FFEBA8"
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        fill="none"
                        opacity="0.88"
                      />
                      <path
                        d={`M ${fx1.toFixed(2)} ${(cy + r * 0.06).toFixed(2)} Q ${cx.toFixed(2)} ${fMidY.toFixed(2)} ${fx2.toFixed(2)} ${(cy + r * 0.06).toFixed(2)}`}
                        stroke="#FFFFFF"
                        strokeWidth="1.35"
                        strokeLinecap="round"
                        fill="none"
                      />
                      {/* Asymmetric upper-left curved glass reflection */}
                      <ellipse
                        cx={specX}
                        cy={specY}
                        rx={r * 0.25}
                        ry={r * 0.14}
                        transform={`rotate(-34 ${specX.toFixed(2)} ${specY.toFixed(2)})`}
                        fill="#FFFFFF"
                        opacity="0.68"
                      />
                      {/* Subtle lower-right glass wall internal bounce */}
                      <path
                        d={rimPath}
                        stroke="#FACA7A"
                        strokeWidth="0.95"
                        strokeLinecap="round"
                        fill="none"
                        opacity="0.38"
                      />
                    </g>
                  </g>
                );
              })}
            </g>
          </svg>
        </Link>

        <nav
          aria-label="Primary"
          className="flex flex-nowrap items-center justify-between w-full sm:w-auto sm:justify-start gap-x-2.5 sm:gap-x-4 md:gap-x-5 text-[12px] sm:text-[13.5px] max-w-full"
        >
          <Link
            to="/"
            aria-current={isLeaderboardSection ? "page" : undefined}
            className={navClass({ isActive: isLeaderboardSection })}
          >
            Leaderboard
          </Link>
          <Link
            to="/how-it-works"
            aria-current={isHowItWorksSection ? "page" : undefined}
            className={navClass({ isActive: isHowItWorksSection })}
          >
            How it works
          </Link>
          <NavLink to="/algorithms" className={navClass}>
            Algorithms
          </NavLink>
          <NavLink to="/history" className={navClass}>
            History
          </NavLink>
          <NavLink to="/hall-of-fame" className={navClass}>
            Hall of Fame
          </NavLink>
        </nav>
      </div>
    </header>
  );
}
