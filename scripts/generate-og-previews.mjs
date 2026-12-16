#!/usr/bin/env node
/**
 * Automated 1200x630 Open Graph preview generator & freshness verifier for ecdlp.live.
 *
 * Captures the actual built React app (dist/) in headless Chrome so OG cards never drift
 * from live typography, mineral-pigment gradients, or WatchfulCanary artwork.
 *
 * Modes:
 *   --if-version-changed Regenerate whenever package.json version (X.Y.Z) differs from
 *                        web/public/og-manifest.json (or a preview PNG / ?v= ref is stale).
 *                        Applies to every release (patch, minor, and major).
 *   --force              Always regenerate og-image.png, og-pairings.png, manifest, and ?v= refs.
 *   --check              Zero-browser verification used by safe-deploy.mjs & CI. Exits non-zero
 *                        if previews, manifest, or ?v= references are stale for current X.Y.Z.
 *   --skip-build         Assume dist/ is already up to date.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeWebBuildStampFile } from "./tree-hash.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const PUBLIC_DIR = path.join(ROOT, "web/public");
const MANIFEST_PATH = path.join(PUBLIC_DIR, "og-manifest.json");
const PRIME_PNG = path.join(PUBLIC_DIR, "og-image.png");
const PAIRING_PNG = path.join(PUBLIC_DIR, "og-pairings.png");
const SUBEXP_PNG = path.join(PUBLIC_DIR, "og-subexponential.png");
const OG_META_PATH = path.join(ROOT, "worker/src/ogMeta.ts");
const INDEX_HTML_PATH = path.join(ROOT, "web/index.html");
const LLMS_FULL_PATH = path.join(PUBLIC_DIR, "llms-full.txt");

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const argv = new Set(process.argv.slice(2));
const MODE_CHECK = argv.has("--check");
const MODE_FORCE = argv.has("--force");
const MODE_IF_VERSION_CHANGED =
  argv.has("--if-version-changed") ||
  argv.has("--if-minor-or-major") ||
  (!MODE_CHECK && !MODE_FORCE);
const SKIP_BUILD = argv.has("--skip-build");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function parseMajorMinor(semver) {
  const m = String(semver).trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) {
    throw new Error(`Invalid package.json semver '${semver}' (expected X.Y.Z)`);
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    majorMinor: `${m[1]}.${m[2]}`,
    full: `${m[1]}.${m[2]}.${m[3]}`,
  };
}

export function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature (8 bytes) + IHDR length (4) + "IHDR" (4) + width (4 BE) + height (4 BE)
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    throw new Error(`${path.relative(ROOT, filePath)} is not a valid PNG file`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
  };
}

function readManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  } catch {
    return null;
  }
}

export function checkOgFreshness(pkgVersion) {
  const { majorMinor, full } = parseMajorMinor(pkgVersion);
  const issues = [];

  const manifest = readManifest();
  if (!manifest) {
    issues.push(`Missing ${path.relative(ROOT, MANIFEST_PATH)}`);
  } else if (manifest.version !== full) {
    issues.push(
      `OG preview manifest version (${manifest.version ?? "none"}) != package.json (${full})`
    );
  }

  for (const pngPath of [PRIME_PNG, PAIRING_PNG, SUBEXP_PNG]) {
    const rel = path.relative(ROOT, pngPath);
    if (!fs.existsSync(pngPath)) {
      issues.push(`Missing ${rel}`);
      continue;
    }
    try {
      const dims = readPngDimensions(pngPath);
      if (dims.width !== OG_WIDTH || dims.height !== OG_HEIGHT) {
        issues.push(`${rel} dimensions are ${dims.width}x${dims.height} (expected ${OG_WIDTH}x${OG_HEIGHT})`);
      }
      const manifestEntry = manifest?.images?.[path.basename(pngPath)];
      if (manifestEntry?.sha256 && manifestEntry.sha256 !== dims.sha256) {
        issues.push(`${rel} SHA-256 differs from og-manifest.json`);
      }
    } catch (err) {
      issues.push(err instanceof Error ? err.message : String(err));
    }
  }

  const expectedPrime = `/og-image.png?v=${full}`;
  const expectedPairing = `/og-pairings.png?v=${full}`;
  const expectedSubexp = `/og-subexponential.png?v=${full}`;

  const ogMeta = fs.readFileSync(OG_META_PATH, "utf8");
  if (!ogMeta.includes(`OG_PRIME_IMAGE_PATH = "${expectedPrime}"`)) {
    issues.push(`worker/src/ogMeta.ts OG_PRIME_IMAGE_PATH does not match "${expectedPrime}"`);
  }
  if (!ogMeta.includes(`OG_PAIRING_IMAGE_PATH = "${expectedPairing}"`)) {
    issues.push(`worker/src/ogMeta.ts OG_PAIRING_IMAGE_PATH does not match "${expectedPairing}"`);
  }
  if (!ogMeta.includes(`OG_SUBEXPONENTIAL_IMAGE_PATH = "${expectedSubexp}"`)) {
    issues.push(
      `worker/src/ogMeta.ts OG_SUBEXPONENTIAL_IMAGE_PATH does not match "${expectedSubexp}"`
    );
  }

  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const expectedAbsPrime = `https://ecdlp.live${expectedPrime}`;
  const staleHtmlMatches = [...indexHtml.matchAll(/https:\/\/ecdlp\.live\/og-image\.png(?:\?v=[^"'\s)]+)?/g)]
    .map((m) => m[0])
    .filter((u) => u !== expectedAbsPrime);
  if (staleHtmlMatches.length > 0 || !indexHtml.includes(expectedAbsPrime)) {
    issues.push(`web/index.html og-image.png URLs are not synced to ${expectedAbsPrime}`);
  }

  return { ok: issues.length === 0, version: full, majorMinor, manifest, issues };
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.CHROMIUM_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }

  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try {
      const resolved = execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (resolved) return resolved;
    } catch {}
  }

  throw new Error(
    "Could not locate Chrome/Chromium binary. Install Chrome or set CHROME_PATH=/path/to/chrome."
  );
}

async function buildMockOverviewPayload() {
  const curvesMod = await import("../worker/src/curves.ts");
  const today = process.env.OG_UTC_DATE || curvesMod.todayUtcDate();
  const anchor = curvesMod.dailyAnchorForDate(today);
  const activeCurves = curvesMod.getActiveCurves(today);
  const curves = activeCurves.map((c) => ({
    id: c.id,
    displayName: c.displayName,
    alias: c.alias,
    bits: c.bits,
    track: c.track,
    effectiveSecurityBits: c.effectiveSecurityBits,
    expectedRhoOps: c.expectedRhoOps,
    belowProductionLine: c.belowProductionLine,
    auxiliary: Boolean(c.auxiliary),
    ...(c.startDate ? { startDate: c.startDate } : {}),
    browserSolvable: c.browserSolvable,
    sigScheme: c.sigScheme,
    usageNote: c.usageNote,
    dailySolveCount: 0,
    dailyFastestMs: null,
    dailyFirstBlood: null,
    allTimeRecord: null,
    totalCurveSolves: 0,
  }));

  return {
    beacon: {
      round: anchor.round,
      utcDate: anchor.utcDate,
      beaconTimeSec: anchor.beaconTimeSec,
      randomnessHex: "0".repeat(64),
      signatureHex: "0".repeat(96),
      blsVerified: true,
    },
    utcDate: anchor.utcDate,
    round: anchor.round,
    nextDropSec: anchor.midnightSec + 86400,
    totalVerifiedBreaks: 0,
    totalCurves: curves.length,
    breachedCanaries: [],
    breachedSpecialKeys: [],
    pendingSpecialValidationCount: 0,
    curves,
  };
}

function buildOgCaptureCss(track, rowCount = 12) {
  const isPairing = track === "pairing";
  const isDense = rowCount > 13;
  const isRoomy = rowCount <= 9;
  const headerHeight = isDense ? "38px" : "44px";
  const rowPadY = isDense ? "2.5px" : isRoomy ? "8.5px" : "5.2px";
  const birdHeight = isDense ? "42px" : isRoomy ? "58px" : "50px";
  const heroPadTop = isDense ? "6px" : "12px";
  const heroPadBottom = isDense ? "3px" : "6px";
  const nameFontSize = isDense ? "12.5px" : isRoomy ? "14px" : "13.5px";
  const useCaseFontSize = isDense ? "10.5px" : "11.5px";
  const heroH1Size = isDense ? "27px" : "33px";
  const tabMarginBottom = isDense ? "4px" : "9px";
  const tabPadBottom = isDense ? "4px" : "6px";
  const prodPadY = isDense ? "1px" : "5px";

  return `
    html, body {
      overflow: hidden !important;
      width: ${OG_WIDTH}px !important;
      height: ${OG_HEIGHT}px !important;
      margin: 0 !important;
    }

    /* Expand header & main cleanly to fill the 1200x630 social card */
    header > div,
    main {
      max-width: 1112px !important;
      padding-left: 36px !important;
      padding-right: 36px !important;
    }

    header > div {
      height: ${headerHeight} !important;
    }

    /* Compact editorial hero; hide volatile date/countdown row so cached OG cards never go stale */
    main > section:first-of-type {
      padding-top: ${heroPadTop} !important;
      padding-bottom: ${heroPadBottom} !important;
    }

    main > section:first-of-type h1 {
      font-size: ${heroH1Size} !important;
      line-height: 1.06 !important;
    }

    main > section:first-of-type > p {
      max-width: none !important;
      font-size: ${isDense ? "11.5px" : "12.5px"} !important;
      line-height: 1.3 !important;
      margin-top: 3px !important;
    }

    main > section:first-of-type > div {
      display: none !important;
    }

    main > section:first-of-type > svg {
      display: block !important;
      top: ${isDense ? "2px" : "4px"} !important;
      width: ${isDense ? "178px" : "212px"} !important;
      height: ${isDense ? "54px" : "66px"} !important;
    }

    /* Compact track switcher */
    [data-testid="track-switcher"] {
      margin-bottom: ${tabMarginBottom} !important;
    }

    [data-testid="track-switcher"] a[role="tab"] {
      padding-bottom: ${tabPadBottom} !important;
      font-size: ${isDense ? "12.5px" : "13px"} !important;
    }

    /* Ladder: omit volatile 3rd column (All-time best) and widen the vernier log2 meter */
    section[data-ladder-track] > div:first-of-type {
      grid-template-columns: minmax(0, 1fr) 268px !important;
      padding-bottom: ${isDense ? "2px" : "3px"} !important;
      padding-left: 14px !important;
      padding-right: 14px !important;
      font-size: ${isDense ? "10px" : "11px"} !important;
    }

    section[data-ladder-track] > div:first-of-type > span:nth-of-type(2) {
      display: none !important;
    }

    a.ledger-specimen-row {
      grid-template-columns: minmax(0, 1fr) 268px !important;
      padding-top: ${rowPadY} !important;
      padding-bottom: ${rowPadY} !important;
      padding-left: 14px !important;
      padding-right: 14px !important;
      gap: 18px !important;
      ${isDense ? "margin-top: 1px !important;" : ""}
    }

    /* Inline curve identity + concise use-case on one scannable line */
    a.ledger-specimen-row > div:first-child {
      display: flex !important;
      align-items: baseline !important;
      gap: 8px !important;
      overflow: hidden !important;
    }

    a.ledger-specimen-row > div:first-child > div:first-child {
      flex-shrink: 0 !important;
    }

    a.ledger-specimen-row > div:first-child > p {
      margin-top: 0 !important;
      padding-left: 0 !important;
      font-size: ${useCaseFontSize} !important;
      line-height: 1.2 !important;
      color: var(--color-ink-muted) !important;
    }

    a.ledger-specimen-row > div:first-child > p::before {
      content: "· ";
      opacity: 0.65;
    }

    a.ledger-specimen-row > div:first-child span.text-\\[15px\\] {
      font-size: ${nameFontSize} !important;
      line-height: 1.15 !important;
    }

    a.ledger-specimen-row > div:nth-child(2) {
      font-size: ${isDense ? "11px" : "12px"} !important;
    }

    /* Hide volatile All-time best cell */
    a.ledger-specimen-row > div:nth-child(3) {
      display: none !important;
    }

    /* Production Use Line + overhanging Audubon crimson finch proportions */
    [data-testid="production-use-line"] {
      padding-top: ${prodPadY} !important;
      padding-bottom: ${prodPadY} !important;
    }

    [data-testid="production-use-line"] [data-canary-state] > span:last-of-type {
      width: ${birdHeight} !important;
      height: ${birdHeight} !important;
      right: 306px !important;
      bottom: -2px !important;
    }

    /* Tighten tier-break spacing slightly on dense Prime OG card so bottom curve has clean paper margin */
    ${
      isDense && !isPairing
        ? `section[data-ladder-track] a.ledger-specimen-row.mt-2 {
      margin-top: 3px !important;
    }`
        : ""
    }

    /* Hide Vault bar, Auxiliary section, achievement banner, proof drawer link & page footer below the 630px card frame */
    [data-testid="famous-keys-bar"],
    [data-testid="auxiliary-challenges-section"],
    [data-testid="auxiliary-challenges-bar"],
    [data-testid="latest-achievement-banner"],
    [data-testid="most-impressive-banner"],
    main > section:last-of-type,
    footer {
      display: none !important;
    }
  `;
}

function buildSubexpOgCaptureCss() {
  return `
    html, body {
      overflow: hidden !important;
      width: ${OG_WIDTH}px !important;
      height: ${OG_HEIGHT}px !important;
      margin: 0 !important;
    }
    header > div, main {
      max-width: 1120px !important;
      padding-left: 36px !important;
      padding-right: 36px !important;
    }
    header > div {
      height: 44px !important;
    }
    main {
      padding-top: 18px !important;
      padding-bottom: 18px !important;
      display: grid !important;
      grid-template-columns: 1fr 1fr !important;
      column-gap: 28px !important;
      row-gap: 16px !important;
    }
    main > * {
      margin-top: 0 !important;
    }
    main > section:first-of-type {
      grid-column: 1 / -1 !important;
      display: block !important;
      padding: 0 !important;
    }
    main > section:first-of-type > div {
      max-width: none !important;
    }
    main > section:first-of-type > div:first-of-type,
    main > section:first-of-type > nav,
    main > section:first-of-type p:nth-of-type(2),
    main > section:first-of-type p:nth-of-type(3),
    #sequence,
    #plate-halve,
    #plate-arrows,
    #scaling,
    footer {
      display: none !important;
    }
    main > section:first-of-type h1 {
      font-size: 32px !important;
      line-height: 1.08 !important;
      max-width: none !important;
    }
    main > section:first-of-type p:first-of-type {
      font-size: 13px !important;
      line-height: 1.4 !important;
      margin-top: 6px !important;
      max-width: 96ch !important;
    }
    #plate-pinch, #plate-collapse {
      display: block !important;
      padding-top: 10px !important;
      margin-top: 0 !important;
      border-top: 1px solid rgba(27, 20, 20, 0.16) !important;
    }
    #plate-pinch > div:last-child,
    #plate-collapse > div:last-child,
    #plate-pinch button,
    #plate-collapse button,
    #plate-pinch input[type="range"],
    #plate-collapse input[type="range"],
    #plate-pinch label,
    #plate-collapse label {
      display: none !important;
    }
    #plate-pinch canvas,
    #plate-collapse canvas {
      height: 296px !important;
    }
  `;
}

async function startLocalServer(overviewPayload) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.pathname === "/api/solar") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          theme: "day",
          sunUp: true,
          nextTransitionMs: null,
          source: "override",
          serverNowMs: Date.now(),
        })
      );
      return;
    }
    if (reqUrl.pathname === "/api/overview") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(overviewPayload));
      return;
    }

    let filePath = path.join(DIST_DIR, reqUrl.pathname === "/" ? "index.html" : reqUrl.pathname);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, "index.html");
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function capturePreviews(baseUrl) {
  const chromeBin = findChromeBinary();
  const debugPort = 9311 + Math.floor(Math.random() * 400);
  const userDataDir = `/tmp/ecdlp-og-chrome-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const chrome = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${debugPort}`,
      `--window-size=${OG_WIDTH},${OG_HEIGHT}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let ws;
  try {
    let wsUrl = null;
    for (let i = 0; i < 240; i++) {
      try {
        const resp = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const targets = await resp.json();
        const page = targets.find((t) => t.type === "page");
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await sleep(250);
    }
    if (!wsUrl) throw new Error("Timed out waiting for headless Chrome DevTools endpoint");

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });

    let msgId = 1;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      const data = JSON.parse(String(ev.data));
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      }
    });

    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const targets = [
      { route: "/?theme=light", track: "prime", outPath: PRIME_PNG },
      { route: "/pairings?theme=light", track: "pairing", outPath: PAIRING_PNG },
      { route: "/subexponential?theme=light&og=1", track: "subexponential", outPath: SUBEXP_PNG },
    ];

    for (const target of targets) {
      await cdp("Page.navigate", { url: `${baseUrl}${target.route}` });
      await sleep(900);

      let css;
      if (target.track === "subexponential") {
        await cdp("Runtime.evaluate", {
          expression: `(() => new Promise((resolve) => {
            const check = () => {
              if (document.querySelector('#plate-pinch canvas') && document.querySelector('#plate-collapse canvas')) {
                resolve(true);
              } else {
                setTimeout(check, 80);
              }
            };
            check();
          }))()`,
          awaitPromise: true,
        });
        css = buildSubexpOgCaptureCss();
      } else {
        const evalRes = await cdp("Runtime.evaluate", {
          expression: `(() => {
            return new Promise((resolve) => {
              const check = () => {
                const rows = document.querySelectorAll('section[data-ladder-track] a.ledger-specimen-row');
                if (rows.length > 0) {
                  resolve(rows.length);
                } else {
                  setTimeout(check, 80);
                }
              };
              check();
            });
          })()`,
          awaitPromise: true,
          returnByValue: true,
        });
        const rowCount = Number(evalRes?.result?.value) || 12;
        css = buildOgCaptureCss(target.track, rowCount);
      }
      await cdp("Runtime.evaluate", {
        expression: `(() => {
          const prev = document.getElementById('__ecdlp_og_capture_css');
          if (prev) prev.remove();
          const style = document.createElement('style');
          style.id = '__ecdlp_og_capture_css';
          style.textContent = ${JSON.stringify(css)};
          document.head.appendChild(style);
        })()`,
      });

      await cdp("Runtime.evaluate", {
        expression: `Promise.all([
          document.fonts.ready,
          new Promise((r) => {
            const img = new Image();
            img.onload = img.onerror = () => r();
            img.src = '/canary-finch.png';
          })
        ])`,
        awaitPromise: true,
      });
      await sleep(350);

      const { data } = await cdp("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width: OG_WIDTH, height: OG_HEIGHT, scale: 1 },
      });
      fs.writeFileSync(target.outPath, Buffer.from(data, "base64"));

      const dims = readPngDimensions(target.outPath);
      if (dims.width !== OG_WIDTH || dims.height !== OG_HEIGHT) {
        throw new Error(
          `Captured ${path.basename(target.outPath)} with unexpected dimensions ${dims.width}x${dims.height}`
        );
      }
      console.log(
        `  ✓ Rendered ${path.relative(ROOT, target.outPath)} (${dims.width}x${dims.height}, ${(dims.bytes / 1024).toFixed(1)} KiB)`
      );
    }
  } finally {
    try {
      ws?.close();
    } catch {}
    chrome.kill("SIGTERM");
    await sleep(300);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

function updateCacheBusters(versionTag) {
  // 1. worker/src/ogMeta.ts
  let ogMeta = fs.readFileSync(OG_META_PATH, "utf8");
  ogMeta = ogMeta
    .replace(
      /export const OG_PRIME_IMAGE_PATH = "\/og-image\.png\?v=[^"]+";/,
      `export const OG_PRIME_IMAGE_PATH = "/og-image.png?v=${versionTag}";`
    )
    .replace(
      /export const OG_PAIRING_IMAGE_PATH = "\/og-pairings\.png\?v=[^"]+";/,
      `export const OG_PAIRING_IMAGE_PATH = "/og-pairings.png?v=${versionTag}";`
    )
    .replace(
      /export const OG_SUBEXPONENTIAL_IMAGE_PATH = "\/og-subexponential\.png\?v=[^"]+";/,
      `export const OG_SUBEXPONENTIAL_IMAGE_PATH = "/og-subexponential.png?v=${versionTag}";`
    );
  fs.writeFileSync(OG_META_PATH, ogMeta);

  // 2. web/index.html
  let indexHtml = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  indexHtml = indexHtml.replace(
    /https:\/\/ecdlp\.live\/og-image\.png(?:\?v=[^"'\s)]+)?/g,
    `https://ecdlp.live/og-image.png?v=${versionTag}`
  );
  fs.writeFileSync(INDEX_HTML_PATH, indexHtml);

  // 3. web/public/llms-full.txt (if present)
  if (fs.existsSync(LLMS_FULL_PATH)) {
    let llms = fs.readFileSync(LLMS_FULL_PATH, "utf8");
    llms = llms
      .replace(
        /https:\/\/ecdlp\.live\/og-image\.png(?:\?v=[^"'\s)]+)?/g,
        `https://ecdlp.live/og-image.png?v=${versionTag}`
      )
      .replace(
        /https:\/\/ecdlp\.live\/og-pairings\.png(?:\?v=[^"'\s)]+)?/g,
        `https://ecdlp.live/og-pairings.png?v=${versionTag}`
      );
    fs.writeFileSync(LLMS_FULL_PATH, llms);
  }
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const ver = parseMajorMinor(pkg.version);

  if (MODE_CHECK) {
    const res = checkOgFreshness(pkg.version);
    if (!res.ok) {
      console.error(`✗ OG preview check failed for v${ver.full}:`);
      for (const issue of res.issues) {
        console.error(`  - ${issue}`);
      }
      console.error("  Run `npm run og:generate` to refresh previews and cache-busters.");
      process.exit(1);
    }
    console.log(`✓ OG previews up to date for v${ver.full} (?v=${ver.full}, 1200x630).`);
    return;
  }

  if (MODE_IF_VERSION_CHANGED && !MODE_FORCE) {
    const status = checkOgFreshness(pkg.version);
    if (status.ok) {
      console.log(`OG previews already up to date for v${ver.full} (?v=${ver.full}).`);
      return;
    }
    console.log(`Regenerating OG previews for release v${ver.full} (?v=${ver.full})...`);
  } else {
    console.log(`Force-regenerating OG previews for v${ver.full} (?v=${ver.full})...`);
  }

  // Update ?v= references before building so dist/index.html matches immediately
  updateCacheBusters(ver.full);

  if (!SKIP_BUILD) {
    console.log("  Building fresh dist/ bundle...");
    execFileSync("npm", ["run", "build:web"], { cwd: ROOT, stdio: "inherit" });
  }

  const overviewPayload = await buildMockOverviewPayload();
  const { server, baseUrl } = await startLocalServer(overviewPayload);
  try {
    await capturePreviews(baseUrl);
  } finally {
    server.close();
  }

  const primeInfo = readPngDimensions(PRIME_PNG);
  const pairingInfo = readPngDimensions(PAIRING_PNG);
  const subexpInfo = readPngDimensions(SUBEXP_PNG);
  const manifest = {
    majorMinor: ver.majorMinor,
    version: ver.full,
    generatedAtUtc: new Date().toISOString(),
    images: {
      "og-image.png": {
        width: primeInfo.width,
        height: primeInfo.height,
        bytes: primeInfo.bytes,
        sha256: primeInfo.sha256,
      },
      "og-pairings.png": {
        width: pairingInfo.width,
        height: pairingInfo.height,
        bytes: pairingInfo.bytes,
        sha256: pairingInfo.sha256,
      },
      "og-subexponential.png": {
        width: subexpInfo.width,
        height: subexpInfo.height,
        bytes: subexpInfo.bytes,
        sha256: subexpInfo.sha256,
      },
    },
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");

  // Mirror newly generated OG previews + manifest + llms*.txt straight into dist/ so releases never need a second build:web
  if (fs.existsSync(DIST_DIR)) {
    for (const fileName of ["og-image.png", "og-pairings.png", "og-subexponential.png", "og-manifest.json", "llms.txt", "llms-full.txt"]) {
      const src = path.join(PUBLIC_DIR, fileName);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(DIST_DIR, fileName));
      }
    }
    writeWebBuildStampFile({ version: ver.full });
  }

  console.log(`  ✓ Updated ${path.relative(ROOT, MANIFEST_PATH)} & synced ?v=${ver.full}`);
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCliEntry) {
  main().catch((err) => {
    console.error(`\n✗ OG preview generator failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
