import { useEffect, useState, type CSSProperties } from "react";
import { getActiveTheme, subscribeThemeChange, type ActiveSolarTheme } from "@/lib/solarTheme";

interface WatchfulCanaryProps {
  breached?: boolean;
  lineColor?: string;
}

const DAY_WHISPERS = [
  "Production use line · still singing.",
  "Watching the wire.",
  "Production curves intact.",
] as const;

const NIGHT_WHISPERS = [
  "Production use line · night watch.",
  "Awake till sunrise.",
  "Production curves intact.",
] as const;

/**
 * Concept 5: Tapered Gallery Wire
 * A 1.25px hairline dissolving smoothly to zero opacity at both outer edges so
 * visual gravity centers naturally under the perched Audubon crimson finch.
 *
 * Geometry guarantees a tight 12px gallery wire with zero extra whitespace and
 * zero text/data occlusion across every viewport:
 * - Desktop (lg >= 1024px): finch (72x71) anchored to the empty right bay of
 *   Column 1 (20px clear of the Col 2 meter bar, protected by right-padding on
 *   the row above) so its crown sits inside P-192 / BN-128's wash and its tail
 *   clears the production row below.
 * - Tablet (sm 640px..1023px): finch (68x67) anchored to the empty right bay of
 *   Column 1 on the compact tablet grid with matching right-padding above.
 * - Mobile (< 640px): finch (64x63) perched on the same 12px hairline inside
 *   the open lower-right pocket of P-192 / BN-128, cleanly below the ops label
 *   and to the left of the row arrow, with protective right-padding on mobile
 *   summary and record text so narrow viewports never collide with the bird.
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

  const wireStyle = {
    "--wire-stroke": ruleStroke,
  } as CSSProperties;

  return (
    <div
      data-canary-state={breached ? "breached" : "intact"}
      className="relative w-full h-[12px] select-none pointer-events-none"
      role="img"
      aria-label={
        breached
          ? "A fallen crimson finch on the Production Use Line: a production elliptic curve or famous public key has been broken"
          : "A watchful painterly crimson finch perched directly on the tapered Production Use Line"
      }
    >
      {/* Tapered 1.25px gallery wire: dissolves cleanly to 0 opacity at both outer edges */}
      <span
        aria-hidden="true"
        style={wireStyle}
        className="prod-wire pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.25px]"
      />

      {/* Perched Audubon crimson finch: 87.2% talon grip aligned flush on the wire centerline */}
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
        className="pointer-events-auto absolute right-[40px] -bottom-[2px] w-[64px] h-[63px] sm:right-[344px] sm:-bottom-[2.5px] sm:w-[68px] sm:h-[67px] lg:right-[426px] lg:-bottom-[3px] lg:w-[72px] lg:h-[71px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxblood rounded-[2px]"
      >
        {!breached ? (
          <span
            className={`block w-full h-full finch-perched ${hovered || tapRevealed ? "finch-perched-alert" : ""}`}
          >
            <img
              src="/canary-finch.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-day-img w-full h-full object-contain pointer-events-none"
            />
            <img
              src="/canary-finch-night.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-night-img w-full h-full object-contain pointer-events-none"
            />
          </span>
        ) : (
          <span
            className="block w-full h-full"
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
              className="finch-day-img w-full h-full object-contain pointer-events-none"
            />
            <img
              src="/canary-finch-night.png"
              alt=""
              width={72}
              height={71}
              draggable={false}
              decoding="async"
              className="finch-night-img w-full h-full object-contain pointer-events-none"
            />
          </span>
        )}

        {/* Quiet archival whisper — invisible at rest, revealed only on hover/focus/tap */}
        <span
          aria-live="polite"
          className={`pointer-events-none absolute right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 bottom-[calc(100%+2px)] px-2 py-0.5 rounded-[2px] border border-ink/12 bg-paper/95 shadow-xs font-editorial italic text-[12.5px] leading-snug whitespace-nowrap transition-opacity duration-200 ${
            breached ? "text-crimson border-crimson/25" : "text-ink-muted"
          } ${showWhisper ? "opacity-100" : "opacity-0"}`}
        >
          {activeWhisper}
        </span>
      </button>
    </div>
  );
}
