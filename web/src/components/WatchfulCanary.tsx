import { useEffect, useState } from "react";
import { getActiveTheme, subscribeThemeChange, type ActiveSolarTheme } from "@/lib/solarTheme";

interface WatchfulCanaryProps {
  breached?: boolean;
  lineColor?: string;
}

const DAY_WHISPERS = [
  "Still singing.",
  "Watching the wire.",
  "Production curves intact.",
] as const;

const NIGHT_WHISPERS = [
  "Night watch · still singing.",
  "Awake till sunrise.",
  "Production curves intact.",
] as const;

/**
 * Painterly 19th-century ornithological crimson finch perched physically on a
 * continuous dashed Production Use Line (wire at y=54, claws gripping directly
 * at 87.2% of image height so the wire passes through the arch of both talons).
 *
 * Quiet whimsy with zero clutter at rest: hovering or tapping the perched bird
 * elicits a gentle hop and reveals a faint serif field-note whisper beside it.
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

  return (
    <div
      className="relative w-full h-[72px] select-none"
      role="img"
      aria-label={
        breached
          ? "A fallen crimson finch on the Production Use Line — a production elliptic curve has been broken"
          : "A watchful painterly crimson finch perched directly on the dashed Production Use Line"
      }
    >
      {/* Continuous hand-inked dashed Production Use Line at y=61 */}
      <svg
        width="100%"
        height="72"
        aria-hidden="true"
        className="block w-full h-[72px] overflow-visible pointer-events-none"
      >
        <line
          x1="0"
          y1="61"
          x2="100%"
          y2="61"
          stroke={ruleStroke}
          strokeWidth="1.9"
          strokeDasharray="7.5 5.4"
          strokeLinecap="round"
        />
      </svg>

      {/* Perched Audubon crimson finch — positioned so 87.2% talon grip aligns flush on y=61 */}
      <button
        type="button"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={handleBirdTap}
        aria-label={
          breached
            ? "Canary down — a load-bearing curve below this line has a validated break"
            : "Still watching — perched on the Production Use Line guarding load-bearing curves below"
        }
        className="absolute left-1/2 top-0 -translate-x-1/2 w-[74px] h-[72px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxblood rounded-[2px]"
      >
        {!breached ? (
          <span
            className={`block w-[72px] h-[71px] finch-perched ${hovered || tapRevealed ? "finch-perched-alert" : ""}`}
            style={{ marginTop: "-1px" }}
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
      </button>

      {/* Quiet serif field-note whisper — invisible at rest, discovered only on hover/tap */}
      <span
        aria-live="polite"
        className={`pointer-events-none hidden sm:inline-block absolute left-[calc(50%+44px)] top-[22px] font-editorial italic text-[13px] leading-none whitespace-nowrap transition-opacity duration-300 ${
          breached ? "text-crimson" : "text-ink-muted"
        } ${showWhisper ? "opacity-90" : "opacity-0"}`}
      >
        {activeWhisper}
      </span>
    </div>
  );
}
