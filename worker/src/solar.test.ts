import { describe, expect, it } from "vitest";
import { createApp } from "./index";
import {
  computeSolarState,
  DAY_THEME_COLOR,
  extractCfCoordinates,
  NIGHT_THEME_COLOR,
  resolveSolarThemeFromRequest,
  solarElevationDeg,
} from "./solar";

describe("solar elevation & IP-based day/night theming", () => {
  it("resolves San Francisco daytime vs Tokyo nighttime at the exact same UTC instant", () => {
    // 2026-12-07 20:00:00 UTC = 12:00 PM PST in San Francisco, 5:00 AM JST in Tokyo
    const ts = Date.UTC(2026, 11, 7, 20, 0, 0);

    const sf = computeSolarState(37.7749, -122.4194, ts);
    expect(sf.sunUp).toBe(true);
    expect(sf.theme).toBe("day");
    expect(sf.elevationDeg).toBeGreaterThan(25);
    expect(sf.nextTransitionMs).not.toBeNull();
    // Sunset in SF on Dec 7 is around 00:51 UTC on Dec 8 (~4h51m later)
    const sfSunsetOffsetHours = ((sf.nextTransitionMs ?? 0) - ts) / 3_600_000;
    expect(sfSunsetOffsetHours).toBeGreaterThan(4.5);
    expect(sfSunsetOffsetHours).toBeLessThan(5.2);

    const tokyo = computeSolarState(35.6762, 139.6503, ts);
    expect(tokyo.sunUp).toBe(false);
    expect(tokyo.theme).toBe("night");
    expect(tokyo.elevationDeg).toBeLessThan(-15);
    expect(tokyo.nextTransitionMs).not.toBeNull();
    // Sunrise in Tokyo on Dec 8 is around 21:38 UTC on Dec 7 (~1h38m later)
    const tokyoSunriseOffsetHours = ((tokyo.nextTransitionMs ?? 0) - ts) / 3_600_000;
    expect(tokyoSunriseOffsetHours).toBeGreaterThan(1.3);
    expect(tokyoSunriseOffsetHours).toBeLessThan(2.0);
  });

  it("handles Southern Hemisphere summer (Sydney) accurately", () => {
    // 2026-12-07 02:00:00 UTC = 1:00 PM AEDT in Sydney (high summer sun)
    const ts = Date.UTC(2026, 11, 7, 2, 0, 0);
    const sydney = computeSolarState(-33.8688, 151.2093, ts);
    expect(sydney.sunUp).toBe(true);
    expect(sydney.theme).toBe("day");
    expect(sydney.elevationDeg).toBeGreaterThan(65);
  });

  it("handles Arctic polar night and midnight sun cleanly without NaN", () => {
    // Tromso, Norway (69.6492 N, 18.9553 E)
    const decNoonUtc = Date.UTC(2026, 11, 21, 11, 0, 0);
    const polarNight = computeSolarState(69.6492, 18.9553, decNoonUtc);
    expect(Number.isFinite(polarNight.elevationDeg)).toBe(true);
    expect(polarNight.sunUp).toBe(false);
    expect(polarNight.theme).toBe("night");
    expect(polarNight.nextTransitionMs).toBeNull();

    const junMidnightUtc = Date.UTC(2026, 5, 21, 23, 0, 0);
    const midnightSun = computeSolarState(69.6492, 18.9553, junMidnightUtc);
    expect(Number.isFinite(midnightSun.elevationDeg)).toBe(true);
    expect(midnightSun.sunUp).toBe(true);
    expect(midnightSun.theme).toBe("day");
    expect(midnightSun.nextTransitionMs).toBeNull();
  });

  it("transitions accurately right across sunset", () => {
    const tsBefore = Date.UTC(2026, 11, 7, 20, 0, 0);
    const state = computeSolarState(37.7749, -122.4194, tsBefore);
    expect(state.nextTransitionMs).not.toBeNull();
    const transition = state.nextTransitionMs!;

    // 2 minutes before transition -> day; 2 minutes after transition -> night
    expect(solarElevationDeg(37.7749, -122.4194, transition - 120_000)).toBeGreaterThan(-0.833);
    expect(solarElevationDeg(37.7749, -122.4194, transition + 120_000)).toBeLessThan(-0.833);
  });

  it("extracts Cloudflare request.cf coordinates and rejects missing or Null Island values", () => {
    const reqWithCf = new Request("https://ecdlp.live/");
    Object.defineProperty(reqWithCf, "cf", {
      value: { latitude: "35.67620", longitude: "139.65030" },
    });
    expect(extractCfCoordinates(reqWithCf)).toEqual({ lat: 35.6762, lon: 139.6503 });

    const reqNullIsland = new Request("https://ecdlp.live/");
    Object.defineProperty(reqNullIsland, "cf", {
      value: { latitude: "0", longitude: "0" },
    });
    expect(extractCfCoordinates(reqNullIsland)).toBeNull();

    const reqMissing = new Request("https://ecdlp.live/");
    expect(extractCfCoordinates(reqMissing)).toBeNull();
  });

  it("resolves theme and theme-color from request.cf without leaking coordinates", () => {
    const ts = Date.UTC(2026, 11, 7, 20, 0, 0);

    const nightReq = new Request("https://ecdlp.live/");
    Object.defineProperty(nightReq, "cf", {
      value: { latitude: "35.6762", longitude: "139.6503" },
    });
    const nightRes = resolveSolarThemeFromRequest(nightReq, ts);
    expect(nightRes.theme).toBe("night");
    expect(nightRes.sunUp).toBe(false);
    expect(nightRes.source).toBe("ip");
    expect(nightRes.themeColor).toBe(NIGHT_THEME_COLOR);
    expect(nightRes.nextTransitionMs).not.toBeNull();

    const fallbackRes = resolveSolarThemeFromRequest(new Request("https://ecdlp.live/"), ts);
    expect(fallbackRes.theme).toBe("day");
    expect(fallbackRes.source).toBe("unknown");
    expect(fallbackRes.themeColor).toBe(DAY_THEME_COLOR);
    expect(fallbackRes.nextTransitionMs).toBeNull();
  });

  it("serves GET /api/solar with private no-store caching and never leaks IP coordinates", async () => {
    const app = createApp();

    const req = new Request("https://ecdlp.live/api/solar");
    Object.defineProperty(req, "cf", {
      value: { latitude: "69.6492", longitude: "18.9553", city: "Tromso", country: "NO" },
    });

    const res = await app.fetch(req, {} as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cache-control")).toContain("private");
    expect(res.headers.get("vary")).toContain("CF-Connecting-IP");

    const rawText = await res.text();
    expect(rawText).not.toContain("69.6492");
    expect(rawText).not.toContain("18.9553");
    expect(rawText).not.toContain("Tromso");

    const body = JSON.parse(rawText) as {
      theme: string;
      sunUp: boolean;
      source: string;
      serverNowMs: number;
    };
    expect(["day", "night"]).toContain(body.theme);
    expect(typeof body.sunUp).toBe("boolean");
    expect(body.source).toBe("ip");
    expect(typeof body.serverNowMs).toBe("number");
  });

  it("supports ?theme=light|dark (and day|night) query parameter overrides", async () => {
    const app = createApp();
    const ts = Date.UTC(2026, 11, 7, 20, 0, 0);

    // Force dark during SF daytime
    const forceDarkReq = new Request("https://ecdlp.live/?theme=dark");
    Object.defineProperty(forceDarkReq, "cf", {
      value: { latitude: "37.7749", longitude: "-122.4194" },
    });
    const darkRes = resolveSolarThemeFromRequest(forceDarkReq, ts);
    expect(darkRes.theme).toBe("night");
    expect(darkRes.source).toBe("override");
    expect(darkRes.themeColor).toBe(NIGHT_THEME_COLOR);
    expect(darkRes.nextTransitionMs).toBeNull();

    // Force light during Tokyo nighttime
    const forceLightReq = new Request("https://ecdlp.live/pairings?theme=light");
    Object.defineProperty(forceLightReq, "cf", {
      value: { latitude: "35.6762", longitude: "139.6503" },
    });
    const lightRes = resolveSolarThemeFromRequest(forceLightReq, ts);
    expect(lightRes.theme).toBe("day");
    expect(lightRes.source).toBe("override");
    expect(lightRes.themeColor).toBe(DAY_THEME_COLOR);

    // Invalid query param falls back to IP solar
    const invalidReq = new Request("https://ecdlp.live/?theme=neon");
    Object.defineProperty(invalidReq, "cf", {
      value: { latitude: "35.6762", longitude: "139.6503" },
    });
    const fallbackRes = resolveSolarThemeFromRequest(invalidReq, ts);
    expect(fallbackRes.theme).toBe("night");
    expect(fallbackRes.source).toBe("ip");

    // /api/solar honors ?theme=light directly
    const apiRes = await app.fetch(new Request("https://ecdlp.live/api/solar?theme=light"), {} as never);
    expect(apiRes.status).toBe(200);
    const apiJson = (await apiRes.json()) as { theme: string; source: string };
    expect(apiJson.theme).toBe("day");
    expect(apiJson.source).toBe("override");
  });
});
