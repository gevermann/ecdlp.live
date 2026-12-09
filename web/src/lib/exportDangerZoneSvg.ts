/**
 * Browser-side vector SVG and 2x Retina PNG exporter for Asymptotic Danger Zone plates.
 *
 * Lazily fetches the same-origin /og-fonts/*.ttf assets (~80 KB total, cached once per session)
 * and embeds them as base64 @font-face rules inside the SVG before download or Canvas
 * rasterization, guaranteeing authentic Newsreader & Archivo typography offline and in PNGs.
 */

import {
  buildDangerZonePlateSvg,
  type DangerZonePreset,
  type DangerZoneThemeId,
  type DangerZoneTrack,
} from "@/lib/dangerZonePlate";

let cachedFontCssPromise: Promise<string> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchFontBase64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return arrayBufferToBase64(buf);
  } catch {
    return null;
  }
}

export function loadEmbeddedPlateFonts(): Promise<string> {
  if (!cachedFontCssPromise) {
    cachedFontCssPromise = (async () => {
      const [archivo400, archivo600, news500, news400i] = await Promise.all([
        fetchFontBase64("/og-fonts/Archivo-400.ttf"),
        fetchFontBase64("/og-fonts/Archivo-600.ttf"),
        fetchFontBase64("/og-fonts/Newsreader-500.ttf"),
        fetchFontBase64("/og-fonts/Newsreader-400-italic.ttf"),
      ]);
      const rules: string[] = [];
      if (archivo400) {
        rules.push(
          `@font-face{font-family:'Archivo';font-style:normal;font-weight:400 500;src:url(data:font/ttf;base64,${archivo400}) format('truetype');}`
        );
      }
      if (archivo600) {
        rules.push(
          `@font-face{font-family:'Archivo';font-style:normal;font-weight:600 700;src:url(data:font/ttf;base64,${archivo600}) format('truetype');}`
        );
      }
      if (news500) {
        rules.push(
          `@font-face{font-family:'Newsreader';font-style:normal;font-weight:400 600;src:url(data:font/ttf;base64,${news500}) format('truetype');}`
        );
      }
      if (news400i) {
        rules.push(
          `@font-face{font-family:'Newsreader';font-style:italic;font-weight:400 600;src:url(data:font/ttf;base64,${news400i}) format('truetype');}`
        );
      }
      return rules.join("");
    })();
  }
  return cachedFontCssPromise;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function buildPlateFilename(
  track: DangerZoneTrack,
  preset: DangerZonePreset,
  themeId: DangerZoneThemeId,
  ext: "png" | "svg"
): string {
  const trackSlug = track === "pairing" ? "pairing" : "prime";
  return `ecdlp-danger-zone-${trackSlug}-${preset.id}-${themeId}.${ext}`;
}

export async function downloadDangerZoneSvg(params: {
  track: DangerZoneTrack;
  preset: DangerZonePreset;
  themeId: DangerZoneThemeId;
  solvedMap: Map<string, number[]>;
  dateLabel?: string;
}): Promise<void> {
  const embeddedFontCss = await loadEmbeddedPlateFonts();
  const svg = buildDangerZonePlateSvg({
    ...params,
    embeddedFontCss,
  });
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  triggerBlobDownload(blob, buildPlateFilename(params.track, params.preset, params.themeId, "svg"));
}

export async function renderDangerZonePngBlob(params: {
  track: DangerZoneTrack;
  preset: DangerZonePreset;
  themeId: DangerZoneThemeId;
  solvedMap: Map<string, number[]>;
  dateLabel?: string;
}): Promise<Blob> {
  const embeddedFontCss = await loadEmbeddedPlateFonts();
  const svg = buildDangerZonePlateSvg({
    ...params,
    embeddedFontCss,
  });
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "sync";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode SVG plate image"));
      el.src = svgUrl;
    });

    const outW = params.preset.width * params.preset.scale;
    const outH = params.preset.height * params.preset.scale;
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, outW, outH);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!pngBlob) throw new Error("Could not encode PNG plate");
    return pngBlob;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function downloadDangerZonePng(params: {
  track: DangerZoneTrack;
  preset: DangerZonePreset;
  themeId: DangerZoneThemeId;
  solvedMap: Map<string, number[]>;
  dateLabel?: string;
}): Promise<void> {
  const blob = await renderDangerZonePngBlob(params);
  triggerBlobDownload(blob, buildPlateFilename(params.track, params.preset, params.themeId, "png"));
}
