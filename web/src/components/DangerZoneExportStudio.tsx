import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Download, FileCode2, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  buildDangerZonePlateSvg,
  DANGER_ZONE_PRESETS,
  type DangerZonePreset,
  type DangerZoneThemeId,
  type DangerZoneTrack,
} from "@/lib/dangerZonePlate";
import { downloadDangerZonePng, downloadDangerZoneSvg } from "@/lib/exportDangerZoneSvg";
import { getActiveTheme, subscribeThemeChange } from "@/lib/solarTheme";
import type { HallOfFameCurveRecord } from "@/lib/api";
import type { CurveId } from "@worker/curves";

interface DangerZoneExportStudioProps {
  track: DangerZoneTrack;
  recordsById: Map<CurveId, HallOfFameCurveRecord>;
  basis: "elapsed" | "compute";
  onClose: () => void;
}

const PRESET_GROUPS: ReadonlyArray<DangerZonePreset["group"]> = [
  "Small Screen & Messages",
  "Twitter / X & Social",
  "Large Slides & Stage",
];

function defaultPresetForViewport(): string {
  if (typeof window !== "undefined" && window.innerWidth < 640) {
    return "mobile-card-4x5";
  }
  return "slide-16x9";
}

export function DangerZoneExportStudio({
  track,
  recordsById,
  basis,
  onClose,
}: DangerZoneExportStudioProps) {
  const [presetId, setPresetId] = useState<string>(() => defaultPresetForViewport());
  const [themeId, setThemeId] = useState<DangerZoneThemeId>(() => getActiveTheme());
  const [themePinned, setThemePinned] = useState(false);
  const [busyFormat, setBusyFormat] = useState<"png" | "svg" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeThemeChange((next) => {
      if (!themePinned) setThemeId(next);
    });
  }, [themePinned]);

  const preset = useMemo(
    () => DANGER_ZONE_PRESETS.find((p) => p.id === presetId) ?? DANGER_ZONE_PRESETS[0],
    [presetId]
  );

  const solvedMap = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const [curveId, rec] of recordsById.entries()) {
      if (!rec || rec.totalSolves === 0) continue;
      const entries =
        rec.topRecords && rec.topRecords.length > 0
          ? rec.topRecords
          : rec.fastestRecord
            ? [rec.fastestRecord]
            : [];
      const secs = entries
        .map((e) => {
          const rawMs = basis === "compute" && e.computeMs && e.computeMs > 0 ? e.computeMs : e.solveMs;
          return typeof rawMs === "number" && rawMs > 0 ? rawMs / 1000 : null;
        })
        .filter((x): x is number => x !== null)
        .sort((a, b) => a - b);
      if (secs.length > 0) map.set(curveId, secs);
    }
    return map;
  }, [recordsById, basis]);

  const dateLabel = useMemo(
    () =>
      new Date().toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }),
    []
  );

  const previewSvg = useMemo(
    () =>
      buildDangerZonePlateSvg({
        track,
        preset,
        themeId,
        solvedMap,
        dateLabel,
      }),
    [track, preset, themeId, solvedMap, dateLabel]
  );

  const pixelW = preset.width * preset.scale;
  const pixelH = preset.height * preset.scale;
  const aspectRatio = preset.width / preset.height;

  async function handleDownload(format: "png" | "svg") {
    setExportError(null);
    setBusyFormat(format);
    try {
      const payload = { track, preset, themeId, solvedMap, dateLabel };
      if (format === "png") {
        await downloadDangerZonePng(payload);
      } else {
        await downloadDangerZoneSvg(payload);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Could not export figure");
    } finally {
      setBusyFormat(null);
    }
  }

  return (
    <div
      data-testid="danger-zone-export-studio"
      className="border-y border-ink/12 bg-paper-lift/65 px-4 py-4 sm:px-5 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="font-editorial italic text-base font-medium text-ink leading-snug">
            {track === "pairing"
              ? "Pairing Curve Asymptotic Danger Zone plate"
              : "ECDLP Asymptotic Danger Zone plate"}
          </h3>
          <p className="text-xs text-ink-secondary leading-relaxed">
            Publication-ready figures rendered from live verified records for slides, social posts,
            and mobile messages.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close export plate studio"
          className="p-1 text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Single calm control bar: grouped venue/aspect picker + theme switch + PNG/SVG actions */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 pt-0.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 w-full lg:w-auto">
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary w-full sm:w-auto">
            <span className="shrink-0 text-ink-muted">Size</span>
            <div className="relative flex items-center w-full sm:w-auto">
              <select
                aria-label="Figure venue and aspect ratio"
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
                className="h-8 w-full sm:w-auto min-w-[230px] appearance-none rounded-[2px] border border-ink/18 bg-paper-lift pl-2.5 pr-7 text-xs font-medium text-ink transition-colors hover:border-ink/35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-oxblood cursor-pointer"
              >
                {PRESET_GROUPS.map((group) => (
                  <optgroup key={group} label={group}>
                    {DANGER_ZONE_PRESETS.filter((p) => p.group === group).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.shortName} ({p.width * p.scale}×{p.height * p.scale})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-ink-muted"
              />
            </div>
          </label>

          <div
            role="group"
            aria-label="Plate color theme"
            className="inline-flex items-center gap-3 text-xs shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                setThemePinned(true);
                setThemeId("day");
              }}
              className={`pb-0.5 border-b transition-colors cursor-pointer ${
                themeId === "day"
                  ? "border-oxblood text-ink font-semibold"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              Daylight paper
            </button>
            <button
              type="button"
              onClick={() => {
                setThemePinned(true);
                setThemeId("night");
              }}
              className={`pb-0.5 border-b transition-colors cursor-pointer ${
                themeId === "night"
                  ? "border-oxblood text-ink font-semibold"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              Dark folio
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busyFormat !== null}
            onClick={() => void handleDownload("png")}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busyFormat === "png"
                ? "Rendering PNG..."
                : `Download PNG (${pixelW}×${pixelH})`}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyFormat !== null}
            onClick={() => void handleDownload("svg")}
          >
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busyFormat === "svg" ? "Exporting..." : "Vector SVG"}</span>
          </Button>
        </div>
      </div>

      {exportError && (
        <p role="alert" className="text-xs text-crimson">
          {exportError}
        </p>
      )}

      {/* Live preview frame honoring the selected aspect ratio */}
      <div className="pt-1 flex flex-col items-center gap-2">
        <div
          className="w-full flex justify-center overflow-hidden border border-ink/12 bg-paper/70 p-2 sm:p-3"
        >
          <div
            className="w-full [&>svg]:block [&>svg]:w-full [&>svg]:h-auto shadow-xs"
            style={{
              maxWidth: preset.archetype.startsWith("mobile-")
                ? `${Math.min(preset.width, 380)}px`
                : aspectRatio < 0.85
                  ? "300px"
                  : aspectRatio < 1.15
                    ? "440px"
                    : aspectRatio < 1.55
                      ? "620px"
                      : "820px",
            }}
            dangerouslySetInnerHTML={{ __html: previewSvg }}
          />
        </div>
        <p className="text-[11px] text-ink-muted text-center">
          {preset.venue} · {preset.aspect} aspect ratio · {pixelW}×{pixelH} Retina PNG or
          self-contained vector SVG
        </p>
      </div>
    </div>
  );
}
