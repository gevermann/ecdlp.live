import { useEffect, useId, useRef, useState } from "react";

interface WatchfulCanaryProps {
  breached?: boolean;
  lineColor?: string;
}

/**
 * Vintage ornithological oxblood songbird perched on a genuinely continuous
 * Production Use Line in a single shared SVG coordinate system (wire at y=46).
 *
 * Layering conveys physical contact at all responsive widths:
 *   1. Behind rule: forked tail feathers + rear hallux toes
 *   2. Continuous rule: unbroken dashed line (x1=0..100%, y=46)
 *   3. In front of rule: anchored tarsi + curved anterior toes wrapping over y=46,
 *      plus restrained breathing torso, subtle head tilt, tracking eye & blink.
 */
export function WatchfulCanary({
  breached = false,
  lineColor,
}: WatchfulCanaryProps) {
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pupilRef = useRef<SVGCircleElement | null>(null);
  const glintRef = useRef<SVGCircleElement | null>(null);
  const [blinking, setBlinking] = useState(false);

  const ruleStroke =
    lineColor ?? (breached ? "var(--accent-crimson)" : "var(--accent-prod-line)");

  // Subtle cursor-tracking pupil via rAF + cached DOMRect (0 React re-renders)
  useEffect(() => {
    if (breached) return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    let cachedRect: DOMRect | null = null;
    let rafId: number | null = null;
    let lastClientX = 0;
    let lastClientY = 0;

    const refreshRect = () => {
      cachedRect = svgRef.current?.getBoundingClientRect() ?? null;
    };

    const flush = () => {
      rafId = null;
      if (!cachedRect) refreshRect();
      if (!cachedRect || !pupilRef.current || !glintRef.current) return;

      // Exact 1:1 pixel coords: bird is anchored at x = 50% with translate(-56, 0);
      // eye center sits at local (75.2, 14.9).
      const eyeX = cachedRect.left + cachedRect.width * 0.5 + (75.2 - 56);
      const eyeY = cachedRect.top + 14.9;
      const dx = lastClientX - eyeX;
      const dy = lastClientY - eyeY;
      const dist = Math.hypot(dx, dy) || 1;
      const factor = Math.min(1, dist / 260);
      const shiftX = (dx / dist) * 0.62 * factor;
      const shiftY = (dy / dist) * 0.62 * factor;

      pupilRef.current.setAttribute("cx", (75.5 + shiftX).toFixed(2));
      pupilRef.current.setAttribute("cy", (14.9 + shiftY).toFixed(2));
      glintRef.current.setAttribute("cx", (74.65 + shiftX * 0.5).toFixed(2));
      glintRef.current.setAttribute("cy", (14.2 + shiftY * 0.5).toFixed(2));
    };

    const onMove = (e: MouseEvent) => {
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    const invalidateRect = () => {
      cachedRect = null;
    };

    refreshRect();
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("scroll", invalidateRect, { passive: true });
    window.addEventListener("resize", invalidateRect, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("scroll", invalidateRect);
      window.removeEventListener("resize", invalidateRect);
    };
  }, [breached]);

  // Occasional unhurried natural blink
  useEffect(() => {
    if (breached) return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    let outerTimer: number;
    let innerTimer: number;

    const scheduleBlink = () => {
      const delay = 4800 + Math.random() * 4600;
      outerTimer = window.setTimeout(() => {
        setBlinking(true);
        innerTimer = window.setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 135);
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(outerTimer);
      window.clearTimeout(innerTimer);
    };
  }, [breached]);

  const gradCrown = `${uid}-crown`;
  const gradBreast = `${uid}-breast`;
  const gradWing = `${uid}-wing`;
  const gradTail = `${uid}-tail`;
  const gradBeak = `${uid}-beak`;

  return (
    <div
      className="w-full select-none"
      title={
        breached
          ? "Canary down — a load-bearing curve below this line has a validated break"
          : "Still watching — perched on the Production Use Line guarding load-bearing curves below"
      }
    >
      <svg
        ref={svgRef}
        width="100%"
        height="58"
        role="img"
        aria-label={
          breached
            ? "A fallen crimson canary on the Production Use Line — a production elliptic curve has been broken"
            : "A watchful oxblood songbird perched directly on the dashed Production Use Line"
        }
        className="block w-full h-[58px] overflow-visible"
      >
        <defs>
          <linearGradient id={gradCrown} x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="var(--canary-crown-0)" />
            <stop offset="55%" stopColor="var(--canary-crown-1)" />
            <stop offset="100%" stopColor="var(--canary-crown-2)" />
          </linearGradient>
          <linearGradient id={gradBreast} x1="35%" y1="0%" x2="52%" y2="100%">
            <stop offset="0%" stopColor="var(--canary-breast-0)" />
            <stop offset="44%" stopColor="var(--canary-breast-1)" />
            <stop offset="68%" stopColor="var(--canary-breast-2)" />
            <stop offset="100%" stopColor="var(--canary-breast-3)" />
          </linearGradient>
          <linearGradient id={gradWing} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--canary-wing-0)" />
            <stop offset="100%" stopColor="var(--canary-wing-1)" />
          </linearGradient>
          <linearGradient id={gradTail} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--canary-tail-0)" />
            <stop offset="100%" stopColor="var(--canary-tail-1)" />
          </linearGradient>
          <linearGradient id={gradBeak} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--canary-beak-0)" />
            <stop offset="100%" stopColor="var(--canary-beak-1)" />
          </linearGradient>
        </defs>

        {!breached ? (
          <>
            {/* LAYER 1: Behind the continuous dashed wire (forked tail + rear hallux toes) */}
            <svg x="50%" y="0" width="120" height="58" viewBox="0 0 120 58" overflow="visible">
              <g transform="translate(-56, 0)">
                <g className="canary-tail">
                  <path
                    d="M 38.5 36.2 L 13.8 54.8 L 18.2 55.2 L 22.8 52.4 L 20.8 55.8 L 24.6 55.0 L 45.8 41.0 Z"
                    fill={`url(#${gradTail})`}
                    stroke="var(--canary-tail-stroke)"
                    strokeWidth="0.4"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M 37.5 38.0 L 18.4 53.2"
                    fill="none"
                    stroke="var(--canary-wingbar)"
                    strokeOpacity="0.48"
                    strokeWidth="0.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 40.8 39.2 L 23.2 53.0"
                    fill="none"
                    stroke="var(--canary-tail-spine)"
                    strokeOpacity="0.52"
                    strokeWidth="0.45"
                    strokeLinecap="round"
                  />
                </g>

                {/* Rear hallux (back) toes curling BEHIND the wire at y=46 */}
                <path
                  d="M 55.2 44.9 C 52.7 44.8, 50.8 45.8, 50.4 47.4"
                  fill="none"
                  stroke="var(--canary-toe-back)"
                  strokeWidth="1.05"
                  strokeLinecap="round"
                />
                <path
                  d="M 66.8 44.9 C 64.3 44.8, 62.4 45.8, 62.0 47.4"
                  fill="none"
                  stroke="var(--canary-toe-back)"
                  strokeWidth="1.05"
                  strokeLinecap="round"
                />
              </g>
            </svg>

            {/* LAYER 2: Genuinely continuous dashed Production Use Line at y=46 */}
            <line
              x1="0"
              y1="46"
              x2="100%"
              y2="46"
              stroke={ruleStroke}
              strokeWidth="2"
              strokeDasharray="7 5.2"
              strokeLinecap="round"
            />

            {/* LAYER 3: In front of the wire (anchored legs & curved front toes + living songbird) */}
            <svg x="50%" y="0" width="120" height="58" viewBox="0 0 120 58" overflow="visible">
              <g transform="translate(-56, 0)">
                {/* Permanently anchored tarsi & curved anterior toes wrapping OVER y=46 */}
                <g>
                  {/* Rear leg & 3 curved gripping toes */}
                  <path
                    d="M 50.0 39.4 L 55.4 44.8"
                    fill="none"
                    stroke="var(--canary-leg)"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 54.9 44.5 C 56.3 44.3, 57.1 45.6, 56.3 47.5"
                    fill="none"
                    stroke="var(--canary-toe-0)"
                    strokeWidth="0.95"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 55.4 44.4 C 57.6 44.2, 58.7 45.8, 57.7 48.2"
                    fill="none"
                    stroke="var(--canary-toe-1)"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 55.9 44.6 C 58.9 44.6, 60.1 46.0, 59.1 47.9"
                    fill="none"
                    stroke="var(--canary-toe-2)"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  />

                  {/* Front leg & 3 curved gripping toes */}
                  <path
                    d="M 60.6 39.8 L 67.0 44.8"
                    fill="none"
                    stroke="var(--canary-leg)"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 66.5 44.5 C 67.9 44.3, 68.7 45.6, 67.9 47.5"
                    fill="none"
                    stroke="var(--canary-toe-0)"
                    strokeWidth="0.95"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 67.0 44.4 C 69.2 44.2, 70.3 45.8, 69.3 48.2"
                    fill="none"
                    stroke="var(--canary-toe-1)"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 67.5 44.6 C 70.5 44.6, 71.7 46.0, 70.7 47.9"
                    fill="none"
                    stroke="var(--canary-toe-2)"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  />
                </g>

                {/* Restrained breathing torso (toes remain completely stationary) */}
                <g className="canary-torso">
                  {/* Plump rounded breast & cream-blended belly */}
                  <path
                    d="M 35.0 38.2 C 37.2 30.8, 46.8 21.8, 57.6 18.2 C 64.4 16.0, 72.2 17.4, 76.8 22.0 C 80.6 26.0, 81.2 32.2, 77.2 37.2 C 72.8 42.4, 63.8 43.0, 53.8 41.6 C 46.0 40.5, 39.8 39.6, 35.0 38.2 Z"
                    fill={`url(#${gradBreast})`}
                  />
                  <path
                    d="M 50.8 39.6 C 59.8 42.2, 71.2 41.2, 76.0 35.6 C 77.8 33.4, 78.2 30.2, 77.2 27.6 C 73.6 32.8, 66.2 36.6, 56.2 38.0 C 53.5 38.4, 51.6 38.8, 50.8 39.6 Z"
                    fill="#F2E9DC"
                    fillOpacity="0.86"
                  />
                  {/* Feathered tibial cuffs blended along lower belly rim */}
                  <path
                    d="M 48.0 39.2 Q 50.2 41.4 52.6 40.6"
                    fill="none"
                    stroke="#9D6257"
                    strokeOpacity="0.65"
                    strokeWidth="1.1"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 58.6 40.4 Q 60.8 42.2 63.2 41.2"
                    fill="none"
                    stroke="#C59889"
                    strokeOpacity="0.7"
                    strokeWidth="1.1"
                    strokeLinecap="round"
                  />

                  {/* Folded layered wings with vintage cream wingbar & primary quills */}
                  <path
                    d="M 46.0 23.4 C 53.8 19.2, 63.8 19.2, 66.8 23.0 C 68.2 25.0, 65.4 29.0, 58.4 33.2 C 49.8 38.0, 37.8 42.0, 26.6 45.0 C 30.6 39.2, 37.4 30.8, 46.0 23.4 Z"
                    fill={`url(#${gradWing})`}
                  />
                  <path
                    d="M 42.5 30.4 C 48.8 29.4, 57.0 27.0, 63.8 23.2 C 64.8 24.2, 64.2 25.8, 62.4 27.0 C 55.8 31.0, 48.2 33.0, 41.0 33.2 C 40.8 32.0, 41.4 31.0, 42.5 30.4 Z"
                    fill="#EFE6D8"
                    fillOpacity="0.93"
                  />
                  <path
                    d="M 46.8 32.2 L 49.2 29.2 M 52.4 31.0 L 54.8 27.4 M 58.0 29.0 L 60.0 25.4"
                    fill="none"
                    stroke="#6D2222"
                    strokeOpacity="0.52"
                    strokeWidth="0.55"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 55.4 31.4 L 31.6 42.4 M 57.8 32.8 L 35.6 42.6 M 47.8 24.2 C 53.8 21.8, 60.0 21.6, 63.6 23.0"
                    fill="none"
                    stroke="#EFE6D8"
                    strokeOpacity="0.5"
                    strokeWidth="0.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 27.6 44.6 C 39.2 41.0, 51.4 36.6, 60.0 31.8"
                    fill="none"
                    stroke="#3B1010"
                    strokeOpacity="0.62"
                    strokeWidth="0.55"
                    strokeLinecap="round"
                  />

                  {/* Differentiated head with occasional gentle curious tilt */}
                  <g className="canary-head">
                    <path
                      d="M 56.5 19.6 C 58.8 13.8, 64.6 9.8, 71.0 9.6 C 76.8 9.4, 81.2 12.2, 82.2 16.4 C 82.8 18.8, 81.8 21.4, 79.4 23.4 C 76.2 26.0, 70.6 26.2, 65.4 24.2 C 60.6 22.4, 57.4 21.0, 56.5 19.6 Z"
                      fill={`url(#${gradCrown})`}
                    />
                    <path
                      d="M 65.8 16.8 C 67.6 14.6, 71.8 14.4, 74.8 15.8 C 77.2 17.0, 77.4 19.6, 75.2 21.0 C 72.6 22.4, 68.0 21.6, 65.8 19.2"
                      fill="none"
                      stroke="#4D1515"
                      strokeOpacity="0.38"
                      strokeWidth="0.6"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 64.8 11.4 C 68.6 10.2, 73.6 10.4, 77.2 12.2"
                      fill="none"
                      stroke="#B6695D"
                      strokeOpacity="0.52"
                      strokeWidth="0.75"
                      strokeLinecap="round"
                    />

                    {/* Short conical songbird beak */}
                    <path
                      d="M 80.8 13.8 C 83.8 13.8, 86.4 14.9, 88.4 16.4 L 81.0 16.9 Z"
                      fill={`url(#${gradBeak})`}
                    />
                    <path
                      d="M 81.0 16.9 L 87.6 16.5 C 85.8 17.7, 83.4 18.3, 80.6 18.1 Z"
                      fill="var(--canary-beak-1)"
                    />
                    <path
                      d="M 81.8 14.8 L 86.5 16.0"
                      fill="none"
                      stroke="var(--canary-beak-highlight)"
                      strokeOpacity="0.6"
                      strokeWidth="0.4"
                      strokeLinecap="round"
                    />

                    {/* Smaller natural songbird eye with cursor tracking & occasional blink */}
                    {blinking ? (
                      <path
                        d="M 73.3 15.0 Q 75.2 15.9 77.1 15.0"
                        fill="none"
                        stroke="var(--canary-eye-rim)"
                        strokeWidth="0.9"
                        strokeLinecap="round"
                      />
                    ) : (
                      <g>
                        <circle
                          cx="75.2"
                          cy="14.9"
                          r="1.95"
                          fill="var(--canary-eye-iris)"
                          stroke="var(--canary-eye-rim)"
                          strokeOpacity="0.88"
                          strokeWidth="0.45"
                        />
                        <circle
                          ref={pupilRef}
                          cx="75.5"
                          cy="14.9"
                          r="1.0"
                          fill="#0B0707"
                        />
                        <circle
                          ref={glintRef}
                          cx="74.65"
                          cy="14.2"
                          r="0.52"
                          fill="#FAF7F1"
                        />
                      </g>
                    )}
                  </g>
                </g>
              </g>
            </svg>
          </>
        ) : (
          <>
            {/* Breached state: continuous arterial-crimson dashed rule + fallen songbird */}
            <line
              x1="0"
              y1="46"
              x2="100%"
              y2="46"
              stroke="var(--accent-crimson)"
              strokeWidth="2"
              strokeDasharray="7 5.2"
              strokeLinecap="round"
            />
            <svg x="50%" y="0" width="120" height="58" viewBox="0 0 120 58" overflow="visible">
              <g transform="translate(52, 62) rotate(172)">
                <path
                  d="M 38.5 36.2 L 13.8 54.8 L 18.2 55.2 L 22.8 52.4 L 20.8 55.8 L 24.6 55.0 L 45.8 41.0 Z"
                  fill="var(--canary-breached-tail)"
                />
                <path
                  d="M 50.0 39.4 L 54.8 45.2 M 60.6 39.8 L 65.4 45.4"
                  fill="none"
                  stroke="var(--canary-breached-leg)"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
                <path
                  d="M 35.0 38.2 C 37.2 30.8, 46.8 21.8, 57.6 18.2 C 64.4 16.0, 72.2 17.4, 76.8 22.0 C 80.6 26.0, 81.2 32.2, 77.2 37.2 C 72.8 42.4, 63.8 43.0, 53.8 41.6 Z"
                  fill="var(--canary-breached-body)"
                />
                <path
                  d="M 46.0 23.4 C 53.8 19.2, 63.8 19.2, 66.8 23.0 C 68.2 25.0, 65.4 29.0, 58.4 33.2 C 49.8 38.0, 37.8 42.0, 26.6 45.0 Z"
                  fill="var(--canary-breached-wing)"
                />
                <path
                  d="M 42.5 30.4 C 48.8 29.4, 57.0 27.0, 63.8 23.2 C 64.8 24.2, 64.2 25.8, 62.4 27.0 C 55.8 31.0, 48.2 33.0, 41.0 33.2 Z"
                  fill="var(--canary-wingbar)"
                  fillOpacity="0.72"
                />
                <path
                  d="M 56.5 19.6 C 58.8 13.8, 64.6 9.8, 71.0 9.6 C 76.8 9.4, 81.2 12.2, 82.2 16.4 C 82.8 18.8, 81.8 21.4, 79.4 23.4 Z"
                  fill="var(--canary-breached-body)"
                />
                <path
                  d="M 80.8 13.8 C 83.8 13.8, 86.4 14.9, 88.4 16.4 L 80.6 18.1 Z"
                  fill="var(--canary-beak-1)"
                />
                <path
                  d="M 73.6 13.4 L 76.8 16.6 M 76.8 13.4 L 73.6 16.6"
                  stroke="#FAF7F1"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
              </g>
            </svg>
          </>
        )}
      </svg>
    </div>
  );
}
