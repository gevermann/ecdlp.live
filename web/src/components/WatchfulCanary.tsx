import type { CSSProperties } from "react";

interface WatchfulCanaryProps {
  breached?: boolean;
  lineColor?: string;
}

/**
 * Concept 5: Tapered Gallery Wire
 * A 1.25px hairline dissolving smoothly to zero opacity at both outer edges so
 * visual gravity centers naturally under the perched Audubon crimson finch.
 */
export function WatchfulCanary({
  breached = false,
  lineColor,
}: WatchfulCanaryProps) {
  const ruleStroke =
    lineColor ?? (breached ? "var(--accent-crimson)" : "var(--accent-prod-line)");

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
          ? "Fallen crimson finch on the Production Use Line"
          : "Crimson finch perched on the Production Use Line"
      }
    >
      {/* Tapered 1.25px gallery wire: dissolves cleanly to 0 opacity at both outer edges */}
      <span
        aria-hidden="true"
        style={wireStyle}
        className="prod-wire pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.25px]"
      />

      {/* Perched Audubon crimson finch: 87.2% talon grip aligned flush on the wire centerline */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[40px] -bottom-[2px] w-[64px] h-[63px] sm:right-[344px] sm:-bottom-[2.5px] sm:w-[68px] sm:h-[67px] lg:right-[426px] lg:-bottom-[3px] lg:w-[72px] lg:h-[71px]"
      >
        {!breached ? (
          <span className="block w-full h-full finch-perched">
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
      </span>
    </div>
  );
}
