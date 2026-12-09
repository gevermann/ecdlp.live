#!/usr/bin/env node
/**
 * Multi-venue, multi-aspect-ratio CLI generator for the ECDLP Asymptotic Danger Zone
 * (both Prime-field and Pairing-friendly tracks).
 *
 * Imports the exact shared pure-SVG renderer from web/src/lib/dangerZonePlate.ts
 * (native Node 24 TypeScript support) so CLI exports and the live /hall-of-fame
 * in-browser Export Plate studio are guaranteed pixel-identical.
 *
 * Usage:
 *   npm run figures:danger-zone
 *   node scripts/render-asymptotic-danger-zone.mjs --track pairing --preset slide-16x9,twitter-16x9
 *   node scripts/render-asymptotic-danger-zone.mjs --width 1600 --height 900 --scale 2 --theme night --track prime
 *   node scripts/render-asymptotic-danger-zone.mjs --start-bits 36 --out exports/asymptotic-danger-zone-36b
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  buildDangerZonePlateSvg,
  DANGER_ZONE_PRESETS,
  FALLBACK_LIVE_RECORDS,
  inferDangerZoneArchetype,
} from "../web/src/lib/dangerZonePlate.ts";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapSvgInHtml(svg, width, height) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400;1,6..72,500;1,6..72,600&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; -webkit-font-smoothing: antialiased; }
  svg { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>${svg}</body>
</html>`;
}

async function fetchLiveSolvedMap() {
  const map = new Map();
  try {
    const res = await fetch("https://ecdlp.live/api/hall-of-fame", {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    for (const r of data.curveRecords ?? []) {
      const entries = r.topRecords?.length
        ? r.topRecords
        : r.fastestRecord
          ? [r.fastestRecord]
          : [];
      const secs = entries
        .map((e) => (typeof e.solveMs === "number" && e.solveMs > 0 ? e.solveMs / 1000 : null))
        .filter((x) => x !== null)
        .sort((a, b) => a - b);
      if (secs.length > 0) map.set(r.curveId, secs);
    }
    return { map, source: "live https://ecdlp.live/api/hall-of-fame" };
  } catch (err) {
    for (const [id, secs] of Object.entries(FALLBACK_LIVE_RECORDS)) {
      map.set(id, secs);
    }
    return { map, source: `offline fallback (${err.message})` };
  }
}

function parseArgs(argv) {
  const args = {
    track: "both",
    preset: "all",
    theme: "both",
    startBits: 80,
    out: path.resolve(process.cwd(), "exports/asymptotic-danger-zone"),
    width: null,
    height: null,
    scale: 2,
    name: null,
    noPng: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--track") args.track = argv[++i];
    else if (a === "--preset") args.preset = argv[++i];
    else if (a === "--theme") args.theme = argv[++i];
    else if (a === "--start-bits") args.startBits = Number(argv[++i]);
    else if (a === "--out") args.out = path.resolve(process.cwd(), argv[++i]);
    else if (a === "--width") args.width = Number(argv[++i]);
    else if (a === "--height") args.height = Number(argv[++i]);
    else if (a === "--scale") args.scale = Number(argv[++i]);
    else if (a === "--name") args.name = argv[++i];
    else if (a === "--no-png") args.noPng = true;
    else if (a === "--help" || a === "-h") {
      console.log(`Usage: node scripts/render-asymptotic-danger-zone.mjs [options]
  --track <both|prime|pairing> Track(s) to render (default: both)
  --preset <all|id1,id2>       Presets: ${DANGER_ZONE_PRESETS.map((p) => p.id).join(", ")}
  --theme <both|day|night>     Theme(s) to render (default: both)
  --start-bits <80|36>         Starting curve size (default: 80)
  --out <dir>                  Output directory (default: exports/asymptotic-danger-zone)
  --width <px>                 Custom logical width (pair with --height)
  --height <px>                Custom logical height (pair with --width)
  --scale <1|2|3>              PNG device scale factor (default: 2)
  --name <slug>                Custom output basename for --width/--height
  --no-png                     Write SVGs only (skip Chrome PNG rasterization)`);
      process.exit(0);
    }
  }
  return args;
}

function buildContactSheetHtml(manifest, dateLabel) {
  const renderSection = (trackId, heading, sub) => {
    const items = manifest.filter((m) => m.track === trackId);
    if (items.length === 0) return "";
    const cards = items
      .map((m) => {
        const darkClass = m.theme === "night" ? "card-dark" : "";
        return `<article class="card ${darkClass}">
        <div class="meta">
          <div>
            <h3>${escapeXml(m.name)} · <span class="tag">${m.theme}</span></h3>
            <p class="venue">${escapeXml(m.venue)}</p>
          </div>
          <div class="dims">
            <strong>${m.pixelWidth} × ${m.pixelHeight}</strong>
            <span>${escapeXml(m.aspect)}</span>
          </div>
        </div>
        <a class="preview" href="${encodeURI(m.pngFile)}" target="_blank">
          <img src="${encodeURI(m.pngFile)}" alt="${escapeXml(m.name)} (${m.track} · ${m.theme})" loading="lazy" />
        </a>
        <div class="links">
          <a href="${encodeURI(m.pngFile)}" download>PNG (${m.pngKb} KB)</a>
          <a href="${encodeURI(m.svgFile)}" download>Vector SVG (${m.svgKb} KB)</a>
        </div>
      </article>`;
      })
      .join("\n");
    return `<section class="track-section" data-track="${trackId}">
      <div class="section-head">
        <h2>${escapeXml(heading)}</h2>
        <p>${escapeXml(sub)}</p>
      </div>
      <div class="grid">${cards}</div>
    </section>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ECDLP Asymptotic Danger Zone · Multi-Venue Export Pack</title>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Newsreader:ital,wght@0,500;1,400&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #f5f0e7; color: #1b1414; font-family: "Archivo", sans-serif; padding: 40px 32px 64px; max-width: 1440px; margin: 0 auto; }
  header { border-bottom: 1px solid rgba(27,20,20,0.14); padding-bottom: 18px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 12px; }
  h1 { font-family: "Newsreader", Georgia, serif; font-size: 34px; font-weight: 500; letter-spacing: -0.02em; }
  .sub { color: #524541; font-size: 14px; margin-top: 6px; }
  .tabs { display: flex; gap: 20px; border-bottom: 1px solid rgba(27,20,20,0.12); margin-bottom: 28px; }
  .tab { background: none; border: none; border-bottom: 2px solid transparent; padding: 8px 2px 10px; font-family: "Archivo", sans-serif; font-size: 14px; color: #524541; cursor: pointer; }
  .tab.active { border-bottom-color: #6d2222; color: #1b1414; font-weight: 600; }
  .section-head { margin-bottom: 16px; }
  .section-head h2 { font-family: "Newsreader", Georgia, serif; font-size: 24px; font-weight: 500; }
  .section-head p { font-size: 13px; color: #574a45; margin-top: 4px; }
  .track-section + .track-section { margin-top: 44px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 24px; }
  .card { background: #faf7f1; border: 1px solid rgba(27,20,20,0.12); padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  .card-dark { background: #1c1816; border-color: rgba(237,230,218,0.14); color: #ede6da; }
  .meta { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .meta h3 { font-size: 14.5px; font-weight: 600; }
  .tag { font-family: "Newsreader", Georgia, serif; font-style: italic; font-weight: 400; color: #6d2222; }
  .card-dark .tag { color: #d46d64; }
  .venue { font-size: 12px; color: #574a45; margin-top: 3px; }
  .card-dark .venue { color: #9a8d80; }
  .dims { text-align: right; font-size: 12px; white-space: nowrap; }
  .dims span { display: block; color: #6d5d57; font-size: 11px; }
  .card-dark .dims span { color: #877b6f; }
  .preview { display: block; background: rgba(0,0,0,0.03); border: 1px solid rgba(27,20,20,0.08); }
  .card-dark .preview { border-color: rgba(237,230,218,0.08); }
  .preview img { width: 100%; height: auto; display: block; }
  .links { display: flex; gap: 16px; font-size: 12.5px; }
  .links a { color: #6d2222; text-decoration: none; border-bottom: 1px solid rgba(109,34,34,0.35); padding-bottom: 1px; }
  .card-dark .links a { color: #d46d64; border-bottom-color: rgba(212,109,100,0.4); }
</style>
</head>
<body>
  <header>
    <div>
      <h1>ECDLP Asymptotic Danger Zone · Export Pack</h1>
      <p class="sub">${manifest.length} venue-tuned plates (${dateLabel}) · 2× Retina PNG + standalone vector SVG in Daylight &amp; Night themes.</p>
    </div>
    <div style="font-family: 'Newsreader', Georgia, serif; font-style: italic; color: #6d5d57;">ecdlp.live</div>
  </header>
  <nav class="tabs">
    <button class="tab active" onclick="filterTrack('all', this)">All (${manifest.length})</button>
    <button class="tab" onclick="filterTrack('prime', this)">Prime curves (${manifest.filter((m) => m.track === "prime").length})</button>
    <button class="tab" onclick="filterTrack('pairing', this)">Pairing-friendly (${manifest.filter((m) => m.track === "pairing").length})</button>
  </nav>
  ${renderSection("prime", "Prime-Field Curves (ECDLP)", "80b through P-521 compared with generic Pollard's rho scaling.")}
  ${renderSection("pairing", "Pairing-Friendly Curves (Two-Front)", "SS-192 through BLS12-381 compared with target-field NFS and Pollard's rho scaling.")}
  <script>
    function filterTrack(t, btn) {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.track-section').forEach((s) => {
        s.style.display = t === 'all' || s.dataset.track === t ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.out, { recursive: true });

  const { map: solvedMap, source } = await fetchLiveSolvedMap();
  console.log(`Loaded Hall of Fame records (${solvedMap.size} solved curves) from ${source}`);

  const now = new Date();
  const dateLabel = now.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  const tracks =
    args.track === "both" ? ["prime", "pairing"] : [args.track];
  if (tracks.some((t) => t !== "prime" && t !== "pairing")) {
    throw new Error(`Unknown track: ${args.track}. Use prime, pairing, or both.`);
  }

  let targets = [];
  if (args.width && args.height) {
    const g = (a, b) => (b === 0 ? a : g(b, a % b));
    const div = g(args.width, args.height);
    targets = [
      {
        id: args.name ?? `custom-${args.width}x${args.height}`,
        name: `Custom (${args.width}×${args.height})`,
        shortName: `Custom (${args.width}×${args.height})`,
        group: args.width <= 540 ? "Small Screen & Messages" : "Large Slides & Stage",
        aspect: `${args.width / div}:${args.height / div}`,
        venue: "Custom dimensions",
        width: args.width,
        height: args.height,
        scale: args.scale,
        archetype: inferDangerZoneArchetype(args.width, args.height),
      },
    ];
  } else if (args.preset === "all") {
    targets = [...DANGER_ZONE_PRESETS];
  } else {
    const wanted = new Set(args.preset.split(",").map((s) => s.trim()));
    targets = DANGER_ZONE_PRESETS.filter((p) => wanted.has(p.id));
    if (targets.length === 0) {
      throw new Error(
        `Unknown preset(s): ${args.preset}. Available: ${DANGER_ZONE_PRESETS.map((p) => p.id).join(", ")}`
      );
    }
  }

  const themeIds = args.theme === "both" ? ["day", "night"] : [args.theme];
  if (themeIds.some((t) => t !== "day" && t !== "night")) {
    throw new Error(`Unknown theme: ${args.theme}. Use day, night, or both.`);
  }

  const jobs = [];
  for (const track of tracks) {
    for (const preset of targets) {
      for (const themeId of themeIds) {
        const base = `ecdlp-danger-zone-${track}-${preset.id}-${themeId}`;
        const svgFile = `${base}.svg`;
        const pngFile = `${base}.png`;
        const svg = buildDangerZonePlateSvg({
          track,
          preset,
          themeId,
          solvedMap,
          startBits: args.startBits,
          dateLabel,
        });
        const svgPath = path.join(args.out, svgFile);
        fs.writeFileSync(svgPath, svg, "utf8");
        jobs.push({
          track,
          preset,
          themeId,
          base,
          svgFile,
          pngFile,
          svgPath,
          pngPath: path.join(args.out, pngFile),
          svg,
        });
      }
    }
  }

  if (!args.noPng) {
    if (!CHROME) {
      throw new Error("Could not find Chrome/Chromium binary. Set CHROME_PATH or pass --no-png.");
    }
    const tmpDir = `/tmp/ecdlp-dz-chrome-${Date.now()}`;
    const tmpHtmlPath = path.join(tmpDir, "plate.html");
    fs.mkdirSync(tmpDir, { recursive: true });
    const debugPort = 9480 + Math.floor(Math.random() * 400);
    const chrome = spawn(
      CHROME,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--user-data-dir=${path.join(tmpDir, "profile")}`,
        `--remote-debugging-port=${debugPort}`,
        "--window-size=1920,1080",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let ws;
    try {
      let wsUrl;
      for (let i = 0; i < 60; i++) {
        try {
          const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
          const pg = list.find((t) => t.type === "page");
          if (pg?.webSocketDebuggerUrl) {
            wsUrl = pg.webSocketDebuggerUrl;
            break;
          }
        } catch {}
        await sleep(150);
      }
      if (!wsUrl) throw new Error("Failed to connect to headless Chrome CDP");

      ws = new WebSocket(wsUrl);
      await new Promise((res, rej) => {
        ws.addEventListener("open", res);
        ws.addEventListener("error", rej);
      });

      let id = 1;
      const pend = new Map();
      ws.addEventListener("message", (ev) => {
        const d = JSON.parse(String(ev.data));
        if (d.id && pend.has(d.id)) {
          const { resolve, reject } = pend.get(d.id);
          pend.delete(d.id);
          if (d.error) reject(new Error(d.error.message));
          else resolve(d.result);
        }
      });
      const cdp = (method, params = {}) =>
        new Promise((resolve, reject) => {
          const mid = id++;
          pend.set(mid, { resolve, reject });
          ws.send(JSON.stringify({ id: mid, method, params }));
        });

      await cdp("Page.enable");
      await cdp("Runtime.enable");

      let firstLoad = true;
      for (const job of jobs) {
        const { width, height, scale } = job.preset;
        fs.writeFileSync(tmpHtmlPath, wrapSvgInHtml(job.svg, width, height), "utf8");
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: scale,
          mobile: false,
        });
        await cdp("Page.navigate", { url: `file://${tmpHtmlPath}` });
        await sleep(firstLoad ? 1300 : 250);
        firstLoad = false;
        await cdp("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true });
        await sleep(100);
        const { data } = await cdp("Page.captureScreenshot", {
          format: "png",
          clip: { x: 0, y: 0, width, height, scale },
        });
        fs.writeFileSync(job.pngPath, Buffer.from(data, "base64"));
        console.log(
          `  ✓ ${job.pngFile} (${width * scale}×${height * scale}) + ${job.svgFile}`
        );
      }
    } finally {
      try {
        ws?.close();
      } catch {}
      try {
        chrome.kill("SIGTERM");
      } catch {}
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }

  const manifest = jobs.map((j) => {
    const svgKb = Math.round(fs.statSync(j.svgPath).size / 1024);
    const pngKb = fs.existsSync(j.pngPath) ? Math.round(fs.statSync(j.pngPath).size / 1024) : 0;
    return {
      track: j.track,
      preset: j.preset.id,
      name: j.preset.name,
      aspect: j.preset.aspect,
      venue: j.preset.venue,
      theme: j.themeId,
      logicalWidth: j.preset.width,
      logicalHeight: j.preset.height,
      scale: j.preset.scale,
      pixelWidth: j.preset.width * j.preset.scale,
      pixelHeight: j.preset.height * j.preset.scale,
      pngFile: j.pngFile,
      svgFile: j.svgFile,
      pngKb,
      svgKb,
    };
  });

  fs.writeFileSync(
    path.join(args.out, "manifest.json"),
    JSON.stringify(
      { generatedAt: now.toISOString(), startBits: args.startBits, source, plates: manifest },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(args.out, "index.html"),
    buildContactSheetHtml(manifest, dateLabel),
    "utf8"
  );
  console.log(`\nWrote ${manifest.length} plates + manifest.json + index.html to ${args.out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
