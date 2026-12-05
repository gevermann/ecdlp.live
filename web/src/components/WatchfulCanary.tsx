import { useEffect, useRef, useState } from "react";

interface WatchfulCanaryProps {
  breached?: boolean;
  compact?: boolean;
  /** Perch the canary directly on a horizontal dividing line (feet gripping the rule). */
  perchedOnLine?: boolean;
  /** Subtle mood line rendered beneath the drawing */
  caption?: string;
}

/**
 * Bespoke calligraphic canary. In `perchedOnLine` mode, it perches directly on the
 * Production Use Line separating toy/weak curves from load-bearing curves; otherwise
 * it perches on a sweeping elliptic curve. Its eye quietly tracks the visitor's pointer
 * and blinks every few seconds — deadpan, minimalist, and faintly unnerving.
 */
export function WatchfulCanary({
  breached = false,
  compact = false,
  perchedOnLine = false,
  caption,
}: WatchfulCanaryProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pupil, setPupil] = useState<{ x: number; y: number }>({ x: 0.4, y: 0 });
  const [blinking, setBlinking] = useState(false);

  // Subtle cursor-tracking pupil (honors prefers-reduced-motion)
  useEffect(() => {
    if (breached) return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    const onMove = (e: MouseEvent) => {
      const el = svgRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Eye lives near (106/180, 41/116) in full mode, or ((106-48)/84, (39-26)/48) in perchedOnLine mode
      const eyeX = perchedOnLine
        ? rect.left + rect.width * ((106 - 48) / 84)
        : rect.left + rect.width * (106 / 180);
      const eyeY = perchedOnLine
        ? rect.top + rect.height * ((39 - 26) / 48)
        : rect.top + rect.height * (41 / 116);
      const dx = e.clientX - eyeX;
      const dy = e.clientY - eyeY;
      const dist = Math.hypot(dx, dy) || 1;
      const maxShift = 1.65;
      const factor = Math.min(1, dist / 240);
      setPupil({
        x: (dx / dist) * maxShift * factor,
        y: (dy / dist) * maxShift * factor,
      });
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, [breached, perchedOnLine]);

  // Occasional unhurried blink
  useEffect(() => {
    if (breached) return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    let outerTimer: number;
    let innerTimer: number;

    const scheduleBlink = () => {
      const delay = 4400 + Math.random() * 4200;
      outerTimer = window.setTimeout(() => {
        setBlinking(true);
        innerTimer = window.setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 145);
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(outerTimer);
      window.clearTimeout(innerTimer);
    };
  }, [breached]);

  if (perchedOnLine) {
    return (
      <span
        className="inline-flex items-end select-none"
        title={
          breached
            ? "Canary down — a load-bearing curve below this line has a validated break"
            : "Still watching — guarding the load-bearing curves below this line"
        }
      >
        <svg
          ref={svgRef}
          width="74"
          height="42"
          viewBox="48 26 84 48"
          role="img"
          aria-label={
            breached
              ? "A fallen canary on the production use line — a load-bearing curve has been broken"
              : "A watchful canary perched on the production use dividing line"
          }
          className="overflow-visible block"
        >
          {!breached ? (
            <g>
              {/* Hairline feet gripping the Production Use Line cleanly at y=72 */}
              <path
                d="M 85 65 L 84 72 M 81 72 L 87 72 M 93 65 L 93 72 M 90 72 L 96.5 72"
                fill="none"
                stroke="#1B1414"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Calligraphic oxblood canary body with jaunty lifted tail above y=72 */}
              <path
                d="M 52 62
                   C 64 59, 73 56, 78 51
                   C 82 43, 88 34, 98 31.5
                   C 105 29.5, 113 31.5, 115.5 37.5
                   C 117.5 42.5, 115 48.5, 111.5 52.5
                   C 107.5 57.5, 102 64, 91 65.5
                   C 81 67, 68 65.5, 52 62 Z"
                fill="#6D2222"
              />

              {/* Subtle cream-edged folded wing feather */}
              <path
                d="M 75 55 C 83 51, 93 48, 102 44 C 95 52, 85 57, 73 59.5"
                fill="none"
                stroke="#F4EFE6"
                strokeOpacity="0.72"
                strokeWidth="1.25"
                strokeLinecap="round"
              />

              {/* Sharp beak */}
              <path d="M 115 37.5 L 126 39.8 L 114.5 43 Z" fill="#1B1414" />

              {/* Subtle cursor-tracking / blinking watchful eye */}
              {blinking ? (
                <path
                  d="M 102.2 39 Q 106 40.6 109.8 39"
                  fill="none"
                  stroke="#F4EFE6"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                />
              ) : (
                <g>
                  <circle
                    cx="106"
                    cy="39"
                    r="4.3"
                    fill="#FAF7F1"
                    stroke="#1B1414"
                    strokeWidth="0.95"
                  />
                  <circle
                    cx={106 + pupil.x}
                    cy={39 + pupil.y}
                    r="1.95"
                    fill="#1B1414"
                  />
                  <circle
                    cx={105.3 + pupil.x * 0.5}
                    cy={38.2 + pupil.y * 0.5}
                    r="0.55"
                    fill="#FAF7F1"
                  />
                </g>
              )}
            </g>
          ) : (
            /* Fallen canary — flips upside-down on breach below the Production Use Line */
            <g transform="translate(184, 112) rotate(174)">
              <path
                d="M 52 62
                   C 64 59, 73 56, 78 51
                   C 82 43, 88 34, 98 31.5
                   C 105 29.5, 113 31.5, 115.5 37.5
                   C 117.5 42.5, 115 48.5, 111.5 52.5
                   C 107.5 57.5, 102 64, 91 65.5
                   C 81 67, 68 65.5, 52 62 Z"
                fill="#A61C24"
              />
              <path d="M 115 37.5 L 126 39.8 L 114.5 43 Z" fill="#1B1414" />
              <path
                d="M 103.5 36.5 L 108.5 41.5 M 108.5 36.5 L 103.5 41.5"
                stroke="#FAF7F1"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </g>
          )}
        </svg>
      </span>
    );
  }

  return (
    <figure className="flex flex-col items-center select-none">
      <svg
        ref={svgRef}
        width={compact ? "128" : "164"}
        height={compact ? "82" : "106"}
        viewBox="0 0 180 116"
        role="img"
        aria-label={
          breached
            ? "A fallen canary beneath an elliptic curve — an internet curve has been broken"
            : "A watchful canary perched calmly on an elliptic curve"
        }
        className="overflow-visible"
      >
        {/* Delicate horizontal x-axis hairline */}
        <line
          x1="14"
          y1="82"
          x2="166"
          y2="82"
          stroke="#1B1414"
          strokeOpacity="0.14"
          strokeWidth="0.9"
          strokeDasharray="2 3"
        />

        {/* Calligraphic sweeping elliptic curve (upper + lower real branch) */}
        <path
          d="M 38 82 C 38 56, 62 52, 82 65 C 102 78, 128 74, 156 30"
          fill="none"
          stroke="#1B1414"
          strokeWidth="1.5"
          strokeLinecap="round"
          className="animate-draw-ink"
        />
        <path
          d="M 38 82 C 38 102, 62 104, 82 94 C 102 84, 128 88, 152 108"
          fill="none"
          stroke="#1B1414"
          strokeOpacity="0.32"
          strokeWidth="1.2"
          strokeLinecap="round"
          className="animate-draw-ink"
        />

        {/* Generator point G dot on the lower curve */}
        <circle cx="38" cy="82" r="2.2" fill="#6D2222" />

        {!breached ? (
          <g className="transition-transform duration-300">
            {/* Hairline feet gripping the curve */}
            <path
              d="M 86 64 L 84 68.5 M 84 68.5 L 81 68 M 84 68.5 L 87 69.5 M 93 67 L 92 71.5 M 92 71.5 L 89 71.5 M 92 71.5 L 95.5 72"
              fill="none"
              stroke="#1B1414"
              strokeWidth="1.15"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Calligraphic oxblood canary body & tail */}
            <path
              d="M 55 77
                 C 66 72, 74 66, 78 58
                 C 82 48, 88 38, 98 34
                 C 105 31.5, 113 33.5, 115.5 39
                 C 117.5 43.5, 115 49, 111.5 53
                 C 107.5 58, 102 65, 92 67
                 C 82 69, 71 71.5, 55 77 Z"
              fill="#6D2222"
            />

            {/* Subtle folded cream-edged wing feather line */}
            <path
              d="M 76 59 C 84 55, 94 52, 102 47 C 96 55, 86 61, 74 64"
              fill="none"
              stroke="#F4EFE6"
              strokeOpacity="0.65"
              strokeWidth="1.15"
              strokeLinecap="round"
            />

            {/* Sharp little beak pointing slightly right */}
            <path
              d="M 115 39.5 L 125 41.5 L 114.5 44.5 Z"
              fill="#1B1414"
            />

            {/* Unblinking / subtly blinking watchful eye */}
            {blinking ? (
              <path
                d="M 102.2 41 Q 106 42.5 109.8 41"
                fill="none"
                stroke="#F4EFE6"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            ) : (
              <g>
                <circle
                  cx="106"
                  cy="41"
                  r="4.3"
                  fill="#FAF7F1"
                  stroke="#1B1414"
                  strokeWidth="0.9"
                />
                <circle
                  cx={106 + pupil.x}
                  cy={41 + pupil.y}
                  r="1.9"
                  fill="#1B1414"
                />
                {/* Tiny specular glint */}
                <circle
                  cx={105.3 + pupil.x * 0.5}
                  cy={40.2 + pupil.y * 0.5}
                  r="0.55"
                  fill="#FAF7F1"
                />
              </g>
            )}
          </g>
        ) : (
          /* Fallen canary state — reserved strictly for an actual 256/384b breach */
          <g transform="translate(188, 134) rotate(172)">
            <path
              d="M 55 77
                 C 66 72, 74 66, 78 58
                 C 82 48, 88 38, 98 34
                 C 105 31.5, 113 33.5, 115.5 39
                 C 117.5 43.5, 115 49, 111.5 53
                 C 107.5 58, 102 65, 92 67
                 C 82 69, 71 71.5, 55 77 Z"
              fill="#A61C1C"
            />
            <path d="M 115 39.5 L 125 41.5 L 114.5 44.5 Z" fill="#1B1414" />
            <path
              d="M 103.5 38.5 L 108.5 43.5 M 108.5 38.5 L 103.5 43.5"
              stroke="#FAF7F1"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>

      {caption && (
        <figcaption className="mt-1 text-[12px] italic tracking-[0.02em] text-[#84736D]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
