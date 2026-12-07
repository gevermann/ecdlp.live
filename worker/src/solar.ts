/**
 * Zero-dependency astronomical solar elevation engine for automatic
 * IP-based day/night theming on Cloudflare Workers.
 *
 * Uses the NOAA / Jean Meeus solar position equations to compute the sun's
 * instantaneous altitude above the horizon for any (latitude, longitude, UTC ms),
 * safely handling all latitudes including Arctic/Antarctic polar day & polar night
 * without acos domain failures.
 *
 * Privacy: coordinates are consumed strictly in memory at the Cloudflare edge
 * (`request.cf.latitude` / `request.cf.longitude`) and are never serialized into
 * HTML, response headers, or `/api/solar` JSON.
 */

export type SolarTheme = "day" | "night";
export type SolarSource = "ip" | "override" | "unknown";

/** Standard USNO/NOAA geometric sunrise/sunset altitude (refraction + solar semi-diameter). */
export const SUN_HORIZON_DEG = -0.833;

export const DAY_THEME_COLOR = "#F5F0E7";
export const NIGHT_THEME_COLOR = "#141110";

export interface SolarComputation {
  theme: SolarTheme;
  sunUp: boolean;
  elevationDeg: number;
  /** Epoch ms of the next sunrise or sunset within 24h, or null during polar day/night. */
  nextTransitionMs: number | null;
}

export interface SolarThemeResolution {
  theme: SolarTheme;
  sunUp: boolean;
  nextTransitionMs: number | null;
  source: SolarSource;
  themeColor: string;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MS_PER_DAY = 86_400_000;
const STEP_MS = 15 * 60 * 1000; // 15-minute coarse scan across 24h (96 samples)
const SEARCH_WINDOW_MS = 24 * 60 * 60 * 1000;

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Returns the Sun's apparent geometric elevation angle in degrees above the horizon
 * at `(latDeg, lonDeg)` for UTC `timestampMs`.
 */
export function solarElevationDeg(
  latDeg: number,
  lonDeg: number,
  timestampMs: number
): number {
  const jd = timestampMs / MS_PER_DAY + 2440587.5;
  const t = (jd - 2451545.0) / 36525.0;

  // Geometric mean longitude & anomaly of the Sun (degrees)
  const l0 = normalizeDeg(280.46646 + t * (36000.76983 + 0.0003032 * t));
  const mDeg = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const mRad = mDeg * DEG_TO_RAD;

  // Equation of center & true longitude
  const eqCenter =
    Math.sin(mRad) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mRad) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mRad) * 0.000289;
  const sunTrueLon = l0 + eqCenter;

  // Apparent longitude (aberration + nutation)
  const omegaRad = (125.04 - 1934.136 * t) * DEG_TO_RAD;
  const lambdaRad = (sunTrueLon - 0.00569 - 0.00478 * Math.sin(omegaRad)) * DEG_TO_RAD;

  // Mean & corrected obliquity of the ecliptic
  const meanObliqDeg =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliqRad = (meanObliqDeg + 0.00256 * Math.cos(omegaRad)) * DEG_TO_RAD;

  // Solar declination
  const sinDecl = Math.sin(obliqRad) * Math.sin(lambdaRad);
  const declRad = Math.asin(Math.max(-1, Math.min(1, sinDecl)));

  // Equation of time (minutes)
  const y = Math.tan(obliqRad / 2) ** 2;
  const ecc = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const l0Rad = l0 * DEG_TO_RAD;
  const eqTimeMin =
    4 *
    RAD_TO_DEG *
    (y * Math.sin(2 * l0Rad) -
      2 * ecc * Math.sin(mRad) +
      4 * ecc * y * Math.sin(mRad) * Math.cos(2 * l0Rad) -
      0.5 * y * y * Math.sin(4 * l0Rad) -
      1.25 * ecc * ecc * Math.sin(2 * mRad));

  // True solar time (minutes past local solar midnight) and hour angle (degrees)
  const utcMinutes = (((timestampMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / 60_000;
  const trueSolarMin = (((utcMinutes + eqTimeMin + 4 * lonDeg) % 1440) + 1440) % 1440;
  const hourAngleRad = (trueSolarMin / 4 - 180) * DEG_TO_RAD;

  // Solar elevation angle
  const latRad = latDeg * DEG_TO_RAD;
  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD_TO_DEG;
}

/**
 * Computes whether the sun is currently up at `(latDeg, lonDeg)` and locates
 * the next sunrise or sunset transition within 24 hours to ~1-second precision.
 */
export function computeSolarState(
  latDeg: number,
  lonDeg: number,
  nowMs: number = Date.now()
): SolarComputation {
  const elevationDeg = solarElevationDeg(latDeg, lonDeg, nowMs);
  const sunUp = elevationDeg >= SUN_HORIZON_DEG;
  const theme: SolarTheme = sunUp ? "day" : "night";

  let prevT = nowMs;
  let nextTransitionMs: number | null = null;

  for (let offset = STEP_MS; offset <= SEARCH_WINDOW_MS; offset += STEP_MS) {
    const curT = nowMs + offset;
    const curSunUp = solarElevationDeg(latDeg, lonDeg, curT) >= SUN_HORIZON_DEG;
    if (curSunUp !== sunUp) {
      // Binary search [prevT, curT] down to ~0.9s precision (10 iterations over 15 min)
      let lo = prevT;
      let hi = curT;
      for (let i = 0; i < 10; i++) {
        const mid = Math.floor((lo + hi) / 2);
        const midSunUp = solarElevationDeg(latDeg, lonDeg, mid) >= SUN_HORIZON_DEG;
        if (midSunUp === sunUp) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      nextTransitionMs = hi;
      break;
    }
    prevT = curT;
  }

  return {
    theme,
    sunUp,
    elevationDeg,
    nextTransitionMs,
  };
}

/**
 * Extracts validated IP-geolocated coordinates from Cloudflare's `request.cf`
 * object, rejecting missing values, out-of-range numbers, and Null Island (0, 0).
 */
export function extractCfCoordinates(
  request: Request
): { lat: number; lon: number } | null {
  const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
  if (!cf || typeof cf !== "object") return null;

  const rawLat = cf.latitude;
  const rawLon = cf.longitude;
  if (rawLat === undefined || rawLat === null || rawLat === "") return null;
  if (rawLon === undefined || rawLon === null || rawLon === "") return null;

  const lat = typeof rawLat === "number" ? rawLat : Number(rawLat);
  const lon = typeof rawLon === "number" ? rawLon : Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  // Cloudflare emits (0, 0) when IP geolocation is unavailable
  if (lat === 0 && lon === 0) return null;

  return { lat, lon };
}

/**
 * Parses an optional `?theme=light|dark` (or `day|night`) URL query override.
 * Returns null when omitted or unrecognized so automatic IP-solar detection applies.
 */
export function parseThemeQueryOverride(urlOrString: URL | string): SolarTheme | null {
  try {
    const url = typeof urlOrString === "string" ? new URL(urlOrString) : urlOrString;
    const raw = url.searchParams.get("theme")?.trim().toLowerCase();
    if (raw === "dark" || raw === "night") return "night";
    if (raw === "light" || raw === "day") return "day";
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves the visitor's day/night archival theme from an explicit `?theme=light|dark`
 * query parameter if present, otherwise solely from Cloudflare's IP-derived `request.cf`
 * coordinates. Defaults cleanly to daytime archival paper if IP coordinates are unavailable.
 */
export function resolveSolarThemeFromRequest(
  request: Request,
  nowMs: number = Date.now()
): SolarThemeResolution {
  const override = parseThemeQueryOverride(request.url);
  if (override) {
    return {
      theme: override,
      sunUp: override === "day",
      nextTransitionMs: null,
      source: "override",
      themeColor: override === "night" ? NIGHT_THEME_COLOR : DAY_THEME_COLOR,
    };
  }

  const coords = extractCfCoordinates(request);
  if (!coords) {
    return {
      theme: "day",
      sunUp: true,
      nextTransitionMs: null,
      source: "unknown",
      themeColor: DAY_THEME_COLOR,
    };
  }

  const state = computeSolarState(coords.lat, coords.lon, nowMs);
  return {
    theme: state.theme,
    sunUp: state.sunUp,
    nextTransitionMs: state.nextTransitionMs,
    source: "ip",
    themeColor: state.theme === "night" ? NIGHT_THEME_COLOR : DAY_THEME_COLOR,
  };
}
