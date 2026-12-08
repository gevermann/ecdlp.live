import { useEffect, useState, type CSSProperties } from "react";
import { getActiveTheme, subscribeThemeChange, type ActiveSolarTheme } from "@/lib/solarTheme";

interface WatchfulCanaryProps {
  breached?: boolean;
  lineColor?: string;
}

const DAY_WHISPERS = [
  "Production line · still singing.",
  "Watching the wire.",
  "Production curves intact.",
] as const;

const NIGHT_WHISPERS = [
  "Production line · night watch.",
  "Awake till sunrise.",
  "Production curves intact.",
] as const;

/**
 * Concept 5 — Tapered Gallery Wire:
 * A 1.25px hairline dissolving smoothly to zero opacity at both outer edges so
 * visual gravity centers naturally under the perched Audubon crimson finch.
 *
 * Geometry guarantees zero text/data occlusion across every viewport:
 * - Wide desktop (>= 820px): tight 12px gallery wire; finch is anchored to the
 *   empty right bay of Column 1 (20px clear of the Col 2 meter bar, protected by
 *   matching right-padding on the single row above) so its crown stays inside
 *   P-192 / BN-128's wash and its tail clears the production row below.
 * - Tablet & mobile (< 820px): opens to 70px of clear paper above the tapered
 *   wire so the finch perches cleanly without touching stacked mobile rows.
 */
export function WatchfulCanary({
  breached = false,
  lineColor,
}: WatchfulCanaryProps) {
  const [hovered, setHovered] = useState(false);
  const [whisperIdx, setWhisperIdx] = useState(0);
  const [tapRevealed, setTapRevealed] = useState(false);
  const [theme, setTheme] = useState<ActiveSolarTheme>(() => getActiveTheme());

  useEffect(() => subscribeThemeChange(setTheme), []);

  const ruleStroke =
    lineColor ?? (breached ? "var(--accent-crimson)" : "var(--accent-prod-line)");

  const whispers = theme === "night" ? NIGHT_WHISPERS : DAY_WHISPERS;
  const activeWhisper = breached
    ? "The canary has fallen."
    : whispers[whisperIdx % whispers.length];
  const showWhisper = hovered || tapRevealed;

  function handleBirdTap() {
    setWhisperIdx((i) => (i + 1) % whispers.length);
    setTapRevealed(true);
    window.setTimeout(() => setTapRevealed(false), 3200);
  }

  const wireStyle: CSSProperties = {
    background: `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${ruleStroke} 22%, transparent) 12%, ${ruleStroke} 42%, ${ruleStroke} 54%, color-mix(in srgb, ${ruleStroke} 22%, transparent) 88%, transparent 100%)`,
  };

  return (
    <div
      data-canary-state={breached ? "breached" : "intact"}
      className="relative w-full h-[70px] min-[820px]:h-[12px] select-none pointer-events-none"
      role="img"
      aria-label={
        breached
          ? "A fallen crimson finch on the Production Use Line — a production elliptic curve or famous public key has been broken"
          : "A watchful painterly crimson finch perched directly on the tapered Production Use Line"
      }
    >
      {/* Tapered 1.25px gallery wire — dissolves cleanly to 0 opacity at both outer edges */}
      <span
        aria-hidden="true"
        style={wireStyle}
        className="pointer-events-none absolute inset-x-0 bottom-[9px] min-[820px]:bottom-auto min-[820px]:top-1/2 min-[820px]:-translate-y-1/2 h-[1.25px]"
      />

      {/* Perched Audubon crimson finch — 87.2% talon grip aligned flush on the wire centerline */}
      <button
        type="button"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={handleBirdTap}
        aria-label={
          breached
            ? "Canary down: a production elliptic curve or famous public key has a validated break"
            : "Production use line: still watching, guarding load-bearing curves below"
        }
        className="pointer-events-auto absolute bottom-0 left-1/2 -translate-x-1/2 min-[820px]:left-auto min-[820px]:translate-x-0 min-[820px]:right-[426px] min-[820px]:-bottom-[3px] w-[72px] h-[71px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxblood rounded-[2px]"
      >
        {!breached ? (
          <span
            className={`block w-[72px] h-[71px] finch-perched ${hovered || tapRevealed ? "finch-perched-alert" : ""}`}
          >
            <img
              src="/canary-finch.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-day-img w-[72px] h-[71px] object-contain pointer-events-none"
            />
            <img
              src="/canary-finch-night.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-night-img w-[72px] h-[71px] object-contain pointer-events-none"
            />
          </span>
        ) : (
          <span
            className="block w-[72px] h-[71px]"
            style={{
              transform: "translateY(8px) rotate(168deg)",
              filter: "saturate(1.25) contrast(1.05)",
              opacity: 0.92,
            }}
          >
            <img
              src="/canary-finch.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-day-img w-[72px] h-[71px] object-contain pointer-events-none"
            />
            <img
              src="/canary-finch-night.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-night-img w-[72px] h-[71px] object-contain pointer-events-none"
            />
          </span>
        )}

        {/* Quiet archival whisper — invisible at rest, revealed only on hover/focus/tap */}
        <span
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[calc(100%+2px)] px-2 py-0.5 rounded-[2px] border border-ink/12 bg-paper/95 shadow-xs font-editorial italic text-[12.5px] leading-snug whitespace-nowrap transition-opacity duration-200 ${
            breached ? "text-crimson border-crimson/25" : "text-ink-muted"
          } ${showWhisper ? "opacity-100" : "opacity-0"}`}
        >
          {activeWhisper}
        </span>
      </button>
    </div>
  );
}
