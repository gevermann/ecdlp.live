import { useEffect } from "react";

export type ActiveSolarTheme = "day" | "night";

export interface SolarApiResponse {
  theme: ActiveSolarTheme;
  sunUp: boolean;
  nextTransitionMs: number | null;
  source: "ip" | "override" | "unknown";
  serverNowMs: number;
}

export interface CanvasThemePalette {
  paperBg: string;
  gridHairline: string;
  axisHairline: string;
  frameBorder: string;
  subtlePoint: string;
  subtlePointLight: string;
  walkRgb: string;
  ochreRgb: string;
  ochre: string;
  moss: string;
  mossStroke: string;
  oxblood: string;
  oxbloodCrosshair: string;
  oxbloodStroke: string;
  inkPrimary: string;
  inkFaint: string;
  labelBg: string;
}

const THEME_CHANGE_EVENT = "ecdlp-theme-change";
const DAY_THEME_COLOR = "#F5F0E7";
const NIGHT_THEME_COLOR = "#141110";
const MAX_TIMER_MS = 6 * 60 * 60 * 1000; // 6h ceiling prevents 32-bit timer drift & handles polar regions
const TRANSITION_BUFFER_MS = 5_000; // Re-query 5s past predicted sunrise/sunset

export function getActiveTheme(): ActiveSolarTheme {
  if (typeof document === "undefined") return "day";
  return document.documentElement.dataset.theme === "night" ? "night" : "day";
}

export function getCanvasThemePalette(
  theme: ActiveSolarTheme = getActiveTheme()
): CanvasThemePalette {
  if (theme === "night") {
    return {
      paperBg: "#1C1816",
      gridHairline: "rgba(237, 230, 218, 0.07)",
      axisHairline: "rgba(237, 230, 218, 0.20)",
      frameBorder: "rgba(237, 230, 218, 0.16)",
      subtlePoint: "rgba(237, 230, 218, 0.24)",
      subtlePointLight: "rgba(237, 230, 218, 0.18)",
      walkRgb: "237, 230, 218",
      ochreRgb: "209, 165, 84",
      ochre: "#D1A554",
      moss: "#6CA87F",
      mossStroke: "rgba(108, 168, 127, 0.72)",
      oxblood: "#D46D64",
      oxbloodCrosshair: "rgba(212, 109, 100, 0.45)",
      oxbloodStroke: "rgba(212, 109, 100, 0.55)",
      inkPrimary: "#EDE6DA",
      inkFaint: "#988B7E",
      labelBg: "rgba(20, 17, 16, 0.94)",
    };
  }

  return {
    paperBg: "#FAF7F1",
    gridHairline: "rgba(27, 20, 20, 0.065)",
    axisHairline: "rgba(27, 20, 20, 0.18)",
    frameBorder: "rgba(27, 20, 20, 0.14)",
    subtlePoint: "rgba(27, 20, 20, 0.2)",
    subtlePointLight: "rgba(27, 20, 20, 0.16)",
    walkRgb: "27, 20, 20",
    ochreRgb: "138, 90, 25",
    ochre: "#8A5A19",
    moss: "#27543E",
    mossStroke: "rgba(39, 84, 62, 0.65)",
    oxblood: "#6D2222",
    oxbloodCrosshair: "rgba(109, 34, 34, 0.38)",
    oxbloodStroke: "rgba(109, 34, 34, 0.45)",
    inkPrimary: "#1B1414",
    inkFaint: "#6D5D57",
    labelBg: "rgba(250, 247, 241, 0.94)",
  };
}

function parseClientThemeOverride(search: string): ActiveSolarTheme | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get("theme")?.trim().toLowerCase();
    if (raw === "dark" || raw === "night") return "night";
    if (raw === "light" || raw === "day") return "day";
    return null;
  } catch {
    return null;
  }
}

/**
 * Applies the active solar theme to `<html>` and `<meta name="theme-color">`.
 * When `animate` is true and the theme actually changes, applies a brief CSS
 * cross-fade class so dusk/dawn transitions glide gently in open tabs.
 */
function applySolarTheme(
  nextTheme: ActiveSolarTheme,
  nextTransitionMs: number | null,
  source: "ip" | "override" | "unknown",
  animate: boolean
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const prevTheme = root.dataset.theme === "night" ? "night" : "day";

  root.dataset.solarSource = source;
  if (nextTransitionMs !== null && Number.isFinite(nextTransitionMs)) {
    root.dataset.solarNext = String(nextTransitionMs);
  } else {
    delete root.dataset.solarNext;
  }

  if (prevTheme !== nextTheme) {
    if (animate) {
      root.classList.add("solar-transition");
      window.setTimeout(() => {
        root.classList.remove("solar-transition");
      }, 950);
    }
    root.dataset.theme = nextTheme;

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute(
        "content",
        nextTheme === "night" ? NIGHT_THEME_COLOR : DAY_THEME_COLOR
      );
    }

    window.dispatchEvent(
      new CustomEvent<ActiveSolarTheme>(THEME_CHANGE_EVENT, { detail: nextTheme })
    );
  } else if (!root.dataset.theme) {
    root.dataset.theme = nextTheme;
  }
}

/**
 * Subscribe to background solar theme flips (used by Canvas 2D visualizations
 * to redraw immediately if sunset/sunrise occurs while the tab is open).
 */
export function subscribeThemeChange(
  listener: (theme: ActiveSolarTheme) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<ActiveSolarTheme>;
    listener(custom.detail ?? getActiveTheme());
  };
  window.addEventListener(THEME_CHANGE_EVENT, handler);

  // Also observe direct attribute changes (e.g., automated visual QA or DevTools)
  const observer = new MutationObserver(() => {
    listener(getActiveTheme());
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, handler);
    observer.disconnect();
  };
}

/**
 * Silent, zero-UI background hook mounted once at the App root.
 *
 * Initial theme is stamped synchronously on first byte by the Cloudflare Worker
 * from `request.cf` IP geolocation (`<html data-theme="day|night">`). This hook
 * handles two silent background cases:
 *  1. Long-lived open tabs crossing local sunrise or sunset (schedules a single
 *     re-check right after `data-solar-next` and smoothly transitions colors).
 *  2. Returning to a backgrounded/sleeping tab after sunset/sunrise.
 */
export function useSolarTheme(locationSearch?: string): void {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const search = locationSearch ?? window.location.search;
    const queryOverride = parseClientThemeOverride(search);
    if (queryOverride) {
      applySolarTheme(queryOverride, null, "override", false);
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let lastCheckedAt = Date.now();

    const readNextTransition = (): number | null => {
      const raw = document.documentElement.dataset.solarNext;
      if (!raw) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    };

    const scheduleCheck = (nextTransitionMs: number | null) => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (cancelled) return;

      const now = Date.now();
      let delayMs = MAX_TIMER_MS;
      if (nextTransitionMs !== null) {
        const untilTransition = nextTransitionMs + TRANSITION_BUFFER_MS - now;
        delayMs = Math.max(15_000, Math.min(MAX_TIMER_MS, untilTransition));
      }

      timerId = window.setTimeout(() => {
        void syncFromEdge(true);
      }, delayMs);
    };

    const syncFromEdge = async (animate: boolean) => {
      try {
        const res = await fetch("/api/solar", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as Partial<SolarApiResponse>;
        if (cancelled) return;
        if (data.theme !== "day" && data.theme !== "night") return;

        lastCheckedAt = Date.now();
        const nextMs =
          typeof data.nextTransitionMs === "number" && Number.isFinite(data.nextTransitionMs)
            ? data.nextTransitionMs
            : null;
        const src =
          data.source === "ip"
            ? "ip"
            : data.source === "override"
              ? "override"
              : "unknown";
        applySolarTheme(data.theme, nextMs, src, animate);
        scheduleCheck(nextMs);
      } catch {
        // Network offline or transient edge failure — keep current theme quietly and retry later
        scheduleCheck(null);
      }
    };

    const initialSource = document.documentElement.dataset.solarSource;
    const initialNext = readNextTransition();

    if (!initialSource || initialSource === "override") {
      // Dev server, non-Worker shell, or navigated away from a previous ?theme= override
      void syncFromEdge(false);
    } else if (initialSource === "ip") {
      scheduleCheck(initialNext);
    }

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const nextMs = readNextTransition();
      const crossedTransition = nextMs !== null && now >= nextMs;
      const stale = now - lastCheckedAt > 30 * 60 * 1000;
      if (crossedTransition || stale) {
        void syncFromEdge(true);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [locationSearch]);
}
