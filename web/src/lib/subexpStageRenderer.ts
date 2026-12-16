/**
 * Pure Canvas 2D + Copperplate 3D Projection rendering engine for /subexponential.
 * Shared identically by the top full-sequence theatre (I -> II -> III -> IV) and the
 * four individually playable, directly manipulable deep-dive specimen plates.
 *
 * Strictly honors ecdlp.live's archival monograph palette (Day rag-paper / Night charcoal-folio),
 * locked 11px/12px Archivo + Newsreader + IBM Plex Mono engraving typography, and 0-overlap responsive layout.
 */
import type { CanvasThemePalette } from "@/lib/solarTheme";
import {
  buildBinarySearchTraceForSecret,
  computeContinuousNodalPhasor,
  formatToyPoint,
  INTERP_TEACHING,
  LIVE_8CHILD_GRAM,
  NODAL_TEACHING_EXAMPLES,
  PHASOR_SPECTRUM_7,
  TOY_DIGIT_CUBE,
  TOY_N,
  TOY_SECRET_D,
} from "@/lib/subexpTrace";

export type SubexpStageKind = "halve" | "pinch" | "arrows" | "collapse";

export interface StageRenderOptions {
  kind: SubexpStageKind;
  progress: number; // 0..1 within this stage
  cssW: number;
  cssH: number;
  pal: CanvasThemePalette;
  /** User 3D camera orbit offset (radians), zero at rest. */
  orbitYaw?: number;
  orbitPitch?: number;
  /** Stage I chosen secret key d in [0, 18] (default 13). */
  secretD?: number;
  /** Stage III optional pinned integer harmonic h in [1, 7] (overrides sweep when set). */
  pinnedH?: number | null;
  /** Stage IV manual rigid-rotation offset (radians) + explicit unlocked test mode. */
  astrolabeOffset?: number;
  unlockGramTest?: boolean;
  /** True for the full-spine top theatre so panes get generous panoramic proportions. */
  panoramic?: boolean;
}

export interface SpectrumPinHitbox {
  h: number;
  x: number;
  y: number;
  w: number;
  hPx: number;
}

export interface StageRenderResult {
  /** Interactive hitboxes for Stage III spectrum pins (CSS px). */
  spectrumPins?: SpectrumPinHitbox[];
  /** Interactive hitboxes for Stage I funnel candidate slots d=0..18 (CSS px). */
  secretSlots?: Array<{ d: number; x: number; y: number; w: number; h: number }>;
  /** Center & radius of Stage IV astrolabe dial for manual rigid rotation drag. */
  astrolabeDial?: { cx: number; cy: number; r: number };
}

export function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

/** Smooth frequency sweep with magnetic plateaus at h = 1, 2, 5, and 7. */
export function stageArrowsFrequencyAt(progress: number): number {
  const p = clamp01(progress);
  if (p < 0.14) return 1;
  if (p < 0.28) return 1 + easeInOut((p - 0.14) / 0.14) * 1; // 1 -> 2
  if (p < 0.38) return 2;
  if (p < 0.54) return 2 + easeInOut((p - 0.38) / 0.16) * 3; // 2 -> 5
  if (p < 0.64) return 5;
  if (p < 0.8) return 5 + easeInOut((p - 0.64) / 0.16) * 2; // 5 -> 7
  return 7;
}

/** Smooth S parameter for Stage II: 1 -> 0 (pinch), pause at 0, then return rail 0 -> 1. */
export function stagePinchStateAt(progress: number): {
  pinchT: number;
  sCurve: number;
  pinched: boolean;
  clockT: number;
  returnT: number;
} {
  const p = clamp01(progress);
  const pinchT = easeInOut(clamp01((p - 0.1) / 0.4));
  const sCurve = Math.max(0, 1 - pinchT);
  const pinched = sCurve < 0.05;
  const clockT = clamp01((p - 0.42) / 0.34);
  const returnT = easeInOut(clamp01((p - 0.76) / 0.22));
  return { pinchT, sCurve, pinched, clockT, returnT };
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ProjPt {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

function project3D(
  v: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  scale: number,
  fov = 4.6
): ProjPt {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Rotate around Y (yaw) then X (pitch)
  const x1 = v.x * cyaw - v.z * syaw;
  const z1 = v.x * syaw + v.z * cyaw;
  const y2 = v.y * cp - z1 * sp;
  const z2 = v.y * sp + z1 * cp;

  const persp = fov / (fov + z2);
  return {
    x: cx + x1 * scale * persp,
    y: cy - y2 * scale * persp,
    depth: z2,
    scale: persp,
  };
}

function sans(sz: number, weight = "400"): string {
  return `${weight} ${sz}px "Archivo", sans-serif`;
}

function mono(sz: number, weight = "400"): string {
  return `${weight} ${sz}px "IBM Plex Mono", monospace`;
}

function serifItalic(sz: number): string {
  return `italic 500 ${sz}px "Newsreader", Georgia, serif`;
}

function drawHatchRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeStyle: string,
  step = 6
) {
  if (w <= 1 || h <= 1) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += step) {
    ctx.moveTo(x + d, y + h);
    ctx.lineTo(x + d + h, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number,
  color: string
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(ang - 0.42), y2 - size * Math.sin(ang - 0.42));
  ctx.lineTo(x2 - size * Math.cos(ang + 0.42), y2 - size * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Main dispatcher rendering any of the four stages onto a CSS-scaled CanvasRenderingContext2D.
 */
export function renderSubexpStage(
  ctx: CanvasRenderingContext2D,
  opts: StageRenderOptions
): StageRenderResult {
  const { kind } = opts;
  if (kind === "halve") return renderStageHalve(ctx, opts);
  if (kind === "pinch") return renderStagePinch(ctx, opts);
  if (kind === "arrows") return renderStageArrows(ctx, opts);
  return renderStageCollapse(ctx, opts);
}

// ============================================================================
// STAGE I: 3D BASE-4 DIGIT CUBE + VEILED SPIKE + BRASS BEAM BALANCE & FUNNEL
// ============================================================================
function renderStageHalve(
  ctx: CanvasRenderingContext2D,
  opts: StageRenderOptions
): StageRenderResult {
  const { cssW, cssH, pal, progress } = opts;
  const compact = cssW < 460;
  const padX = compact ? 12 : 16;
  const secretD = opts.secretD ?? TOY_SECRET_D;
  const trace = buildBinarySearchTraceForSecret(secretD);
  const steps = trace.steps;

  // Phase timing:
  // 0.00 - 0.18: erratic curve-point hop trail inside 3D base-4 digit cube
  // 0.18 - 0.30: elliptic-net scan sweeps cube -> misses flatten to 0, veiled moss spike rises at secretD
  // 0.30 - 0.90: 5 binary-search balance weighings + 3D cube slicing + narrowing funnel
  // 0.90 - 1.00: veil lifts cleanly on secretD -> (x0, x1, x2) & [d]G = Q
  const scrambleT = clamp01(progress / 0.18);
  const scanT = clamp01((progress - 0.18) / 0.12);
  const searchP = clamp01((progress - 0.3) / 0.6);
  const revealT = clamp01((progress - 0.9) / 0.1);

  const roundFloat = searchP * steps.length;
  const activeRound = Math.min(steps.length - 1, Math.floor(roundFloat));
  const roundFrac = searchP >= 1 ? 1 : roundFloat - activeRound;
  const curStep = steps[activeRound];
  const verdictReady = searchP >= 1 || roundFrac > 0.48;

  // Current active retained interval for dimming eliminated 3D cube vertices
  const liveRange: readonly [number, number] =
    progress < 0.3
      ? [0, TOY_N]
      : verdictReady
        ? curStep.retained
        : curStep.current;

  // Layout bounds: stacked vertically on <460px mobile, side-by-side on desktop
  const leftBox = compact
    ? { x: padX, y: 32, w: cssW - padX * 2, h: Math.round((cssH - 54) * 0.48) }
    : { x: padX, y: 34, w: Math.round((cssW - padX * 2) * 0.45) - 8, h: cssH - 60 };
  const rightBox = compact
    ? {
        x: padX,
        y: leftBox.y + leftBox.h + 14,
        w: cssW - padX * 2,
        h: cssH - (leftBox.y + leftBox.h + 36),
      }
    : {
        x: leftBox.x + leftBox.w + 18,
        y: 34,
        w: cssW - padX - (leftBox.x + leftBox.w + 18),
        h: cssH - 60,
      };

  // Top Header
  ctx.font = sans(12, "600");
  ctx.fillStyle = revealT > 0.4 ? pal.moss : pal.inkPrimary;
  ctx.textAlign = "left";
  const headerMsg =
    progress < 0.18
      ? compact
        ? "19 curve points scramble in 3D"
        : "19 curve points scramble in 3D digit space"
      : progress < 0.3
        ? "Elliptic net Ω isolates 1 veiled spike"
        : revealT > 0.4
          ? compact
            ? `Found d = ${secretD} · (${trace.digits.join(",")}) -> ${formatToyPoint(trace.targetPoint)}`
            : `Found d = ${secretD} · digits (${trace.digits.join(",")}) · [${secretD}]G = ${formatToyPoint(trace.targetPoint)}`
          : `Round ${activeRound + 1}/${steps.length} · weigh [${curStep.testedHalf[0]},${curStep.testedHalf[1]})`;
  ctx.fillText(headerMsg, padX, 21);

  // Subtle divider
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (compact) {
    ctx.moveTo(padX, leftBox.y + leftBox.h + 6);
    ctx.lineTo(cssW - padX, leftBox.y + leftBox.h + 6);
  } else {
    ctx.moveTo(leftBox.x + leftBox.w + 9, 34);
    ctx.lineTo(leftBox.x + leftBox.w + 9, cssH - 26);
  }
  ctx.stroke();

  // ---------------------------------------------------------------------------
  // LEFT / TOP PANE: INTERACTIVE 3D BASE-4 DIGIT CUBE (s = 3, x0, x1, x2)
  // ---------------------------------------------------------------------------
  const yaw = -0.62 + Math.sin(progress * Math.PI * 1.4) * 0.2 + (opts.orbitYaw ?? 0);
  const pitch = 0.46 + (opts.orbitPitch ?? 0);
  const cubeCx = leftBox.x + leftBox.w * 0.5;
  const cubeCy = leftBox.y + leftBox.h * 0.47;
  const cubeScale = Math.min(leftBox.w, leftBox.h) * 0.28;

  // Map digit coords (x0, x1, x2) in [0..3]^3 to [-1..1]^3
  const toCubeVec = (x0: number, x1: number, x2: number): Vec3 => ({
    x: (x0 / 3) * 2 - 1,
    y: (x2 / 3) * 2 - 1,
    z: (x1 / 3) * 2 - 1,
  });

  // Draw outer 3D wireframe box edges
  const corners: Vec3[] = [
    { x: -1, y: -1, z: -1 },
    { x: 1, y: -1, z: -1 },
    { x: 1, y: -1, z: 1 },
    { x: -1, y: -1, z: 1 },
    { x: -1, y: 1, z: -1 },
    { x: 1, y: 1, z: -1 },
    { x: 1, y: 1, z: 1 },
    { x: -1, y: 1, z: 1 },
  ];
  const edges: readonly [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  const projCorners = corners.map((c) => project3D(c, yaw, pitch, cubeCx, cubeCy, cubeScale));

  ctx.save();
  edges.forEach(([a, b]) => {
    const pa = projCorners[a];
    const pb = projCorners[b];
    const avgDepth = 0.5 * (pa.depth + pb.depth);
    ctx.strokeStyle = pal.axisHairline;
    ctx.lineWidth = avgDepth < 0 ? 1.2 : 0.8;
    ctx.globalAlpha = avgDepth < 0 ? 0.85 : 0.42;
    ctx.setLineDash(avgDepth > 0.25 ? [3, 3] : []);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  });
  ctx.restore();

  // Subtle floor grid on x2 = 0 slice (where d = 0..15 live)
  ctx.save();
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 0.75;
  for (let i = 1; i < 3; i++) {
    const u = (i / 3) * 2 - 1;
    const p1 = project3D({ x: u, y: -1, z: -1 }, yaw, pitch, cubeCx, cubeCy, cubeScale);
    const p2 = project3D({ x: u, y: -1, z: 1 }, yaw, pitch, cubeCx, cubeCy, cubeScale);
    const p3 = project3D({ x: -1, y: -1, z: u }, yaw, pitch, cubeCx, cubeCy, cubeScale);
    const p4 = project3D({ x: 1, y: -1, z: u }, yaw, pitch, cubeCx, cubeCy, cubeScale);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.stroke();
  }
  ctx.restore();

  // 3D scan plane during elliptic-net sweep (0.18..0.30)
  if (progress >= 0.18 && progress < 0.31) {
    const scanY = -1.05 + scanT * 2.1;
    const sp = [
      project3D({ x: -1.06, y: scanY, z: -1.06 }, yaw, pitch, cubeCx, cubeCy, cubeScale),
      project3D({ x: 1.06, y: scanY, z: -1.06 }, yaw, pitch, cubeCx, cubeCy, cubeScale),
      project3D({ x: 1.06, y: scanY, z: 1.06 }, yaw, pitch, cubeCx, cubeCy, cubeScale),
      project3D({ x: -1.06, y: scanY, z: 1.06 }, yaw, pitch, cubeCx, cubeCy, cubeScale),
    ];
    ctx.save();
    ctx.fillStyle = pal.moss + "1a";
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sp[0].x, sp[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(sp[i].x, sp[i].y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Build projected 19 admissible curve points in 3D digit cube
  const activeCells = TOY_DIGIT_CUBE.filter((c) => c.admissible);
  const projCells = activeCells.map((cell) => {
    const vec = toCubeVec(cell.x0, cell.x1, cell.x2);
    const proj = project3D(vec, yaw, pitch, cubeCx, cubeCy, cubeScale);
    return { cell, vec, proj };
  });

  // Beat 1: erratic ochre hop trail connecting [0]G -> [1]G -> ... -> [18]G
  if (progress < 0.25) {
    const hopAlpha = progress < 0.18 ? 0.72 : 0.72 * (1 - (progress - 0.18) / 0.07);
    const maxHop = Math.max(1, Math.floor(scrambleT * (projCells.length - 1)));
    // Order points by scrambled x-coord of [d]G so visual hops clearly look scrambled
    ctx.save();
    ctx.strokeStyle = pal.ochre;
    ctx.lineWidth = 1.15;
    ctx.globalAlpha = hopAlpha;
    ctx.beginPath();
    for (let i = 0; i <= maxHop; i++) {
      const idx = (i * 7) % projCells.length;
      const p = projCells[idx].proj;
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Synchronized 3D sweep ribbon connecting all lattice cells in the currently weighed half [a, b)
  if (progress >= 0.3 && progress < 0.9) {
    const testedNodes = projCells.filter(
      ({ cell }) => cell.d >= curStep.testedHalf[0] && cell.d < curStep.testedHalf[1]
    );
    const sweepCol = verdictReady && curStep.count === 1 ? pal.moss : pal.oxblood;
    if (testedNodes.length >= 2) {
      ctx.save();
      ctx.strokeStyle = sweepCol;
      ctx.lineWidth = 1.65;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      testedNodes.forEach(({ proj }, idx) => {
        if (idx === 0) ctx.moveTo(proj.x, proj.y);
        else ctx.lineTo(proj.x, proj.y);
      });
      ctx.stroke();
      ctx.restore();
    }
    // Draw translucent halo rings around every cell currently being summed by the interval oracle
    ctx.save();
    ctx.strokeStyle = sweepCol;
    ctx.lineWidth = 1.15;
    ctx.globalAlpha = 0.55;
    testedNodes.forEach(({ proj }) => {
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, 7.2 * proj.scale, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
  }

  // Depth-sorted rendering of the 19 lattice nodes (far to near)
  const sortedNodes = [...projCells].sort((a, b) => b.proj.depth - a.proj.depth);
  sortedNodes.forEach(({ cell, proj }) => {
    const inLive = cell.d >= liveRange[0] && cell.d < liveRange[1];
    const inTested =
      progress >= 0.3 &&
      progress < 0.9 &&
      cell.d >= curStep.testedHalf[0] &&
      cell.d < curStep.testedHalf[1];
    const isSecret = cell.d === secretD;

    // Only reveal the true key vertex and its Ω = 4 value on the final reveal beat (never spoil early,
    // and offset the Ω callout horizontally so it is never confused with the x2 digit axis)
    if (isSecret && revealT > 0.3) {
      ctx.save();
      ctx.strokeStyle = pal.moss;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, 9.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.moss;
      ctx.textAlign = "left";
      ctx.fillText(`d=${secretD}, Ω=${trace.omegaAtHit}`, proj.x + 12, proj.y + 4);
      ctx.restore();
    }

    const r =
      isSecret && revealT > 0.3
        ? 5.2
        : inTested
          ? 4.3 * proj.scale
          : inLive
            ? 3.3 * proj.scale
            : 2.1 * proj.scale;
    const fill =
      isSecret && revealT > 0.3
        ? pal.moss
        : inTested
          ? verdictReady && curStep.count === 1
            ? pal.moss
            : pal.oxblood
          : inLive
            ? pal.inkPrimary
            : pal.subtlePoint;

    ctx.save();
    if (!inLive && !inTested) {
      // Eliminated cells render as faint hollow rings so pruned halves are visually distinct
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = pal.subtlePoint;
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else {
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (inTested || (isSecret && revealT > 0.3)) {
        ctx.strokeStyle = pal.paperBg;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }
    ctx.restore();
  });

  // Compact synchronized subset callout linking the highlighted 3D cube points to the weighed interval
  if (progress >= 0.3 && progress < 0.9) {
    const testedCount = curStep.testedHalf[1] - curStep.testedHalf[0];
    const sweepCol = verdictReady && curStep.count === 1 ? pal.moss : pal.oxblood;
    ctx.save();
    ctx.font = sans(11, "500");
    ctx.fillStyle = sweepCol;
    ctx.textAlign = "center";
    ctx.fillText(
      `Highlighted: [${curStep.testedHalf[0]}, ${curStep.testedHalf[1]}) (${testedCount} ${testedCount === 1 ? "pt" : "pts"})`,
      cubeCx,
      leftBox.y + 13
    );
    ctx.restore();
  }

  // Clean 3D axis labels (kept tight to corners so zero overlap with bottom caption)
  const axX = project3D({ x: 1.16, y: -1, z: -1 }, yaw, pitch, cubeCx, cubeCy, cubeScale);
  const axZ = project3D({ x: -1, y: -1, z: 1.16 }, yaw, pitch, cubeCx, cubeCy, cubeScale);
  const axY = project3D({ x: -1, y: 1.14, z: -1 }, yaw, pitch, cubeCx, cubeCy, cubeScale);
  ctx.font = mono(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText("x0", axX.x + 4, axX.y + 2);
  ctx.fillText("x1", axZ.x - 10, axZ.y + 4);
  ctx.fillText("x2", axY.x - 6, axY.y + 2);

  ctx.font = serifItalic(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    compact ? "d = x0+4x1+16x2 (19 of 64)" : "d = x0 + 4x1 + 16x2 (19 of 64 admissible)",
    cubeCx,
    leftBox.y + leftBox.h - 2
  );

  // ---------------------------------------------------------------------------
  // RIGHT / BOTTOM PANE: INTERVAL ORACLE BALANCE (PRECOMPUTED TOY ANSWERS) + FUNNEL
  // ---------------------------------------------------------------------------
  const balCx = rightBox.x + rightBox.w * 0.5;
  const balTopY = rightBox.y + 12;
  const balH = Math.min(86, rightBox.h * 0.38);
  const fulcrumY = balTopY + balH * 0.56;
  const beamHalf = Math.min(82, rightBox.w * 0.34);

  ctx.font = sans(11, "500");
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    compact ? "Interval oracle (toy answers)" : "Interval oracle (precomputed toy answers)",
    balCx,
    balTopY + 1
  );

  // Tilt angle: stays dead level (0) on misses; tips smoothly down-left on count === 1 hit
  const isHitNow = progress >= 0.3 && curStep.count === 1;
  const tiltEase =
    progress < 0.3
      ? 0
      : searchP >= 1
        ? 0.22
        : isHitNow
          ? easeInOut(clamp01((roundFrac - 0.18) / 0.32)) * 0.24
          : Math.sin(roundFrac * Math.PI * 2) * 0.025;

  // Fulcrum brass pillar
  ctx.save();
  ctx.strokeStyle = pal.axisHairline;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(balCx - 16, fulcrumY + 26);
  ctx.lineTo(balCx + 16, fulcrumY + 26);
  ctx.moveTo(balCx, fulcrumY + 26);
  ctx.lineTo(balCx, fulcrumY);
  ctx.stroke();

  // Tilted balance beam
  const lx = balCx - Math.cos(tiltEase) * beamHalf;
  const ly = fulcrumY + Math.sin(tiltEase) * beamHalf;
  const rx = balCx + Math.cos(tiltEase) * beamHalf;
  const ry = fulcrumY - Math.sin(tiltEase) * beamHalf;

  ctx.strokeStyle = isHitNow && verdictReady ? pal.moss : pal.inkPrimary;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.lineTo(rx, ry);
  ctx.stroke();

  // Center pivot pin
  ctx.beginPath();
  ctx.arc(balCx, fulcrumY, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = pal.ochre;
  ctx.fill();
  ctx.strokeStyle = pal.paperBg;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Two hanging brass pans
  const drawPan = (px: number, py: number, label: string, weighted: boolean) => {
    const panY = py + 20;
    ctx.strokeStyle = pal.axisHairline;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 14, panY);
    ctx.moveTo(px, py);
    ctx.lineTo(px + 14, panY);
    ctx.stroke();

    ctx.strokeStyle = weighted ? pal.moss : pal.oxblood;
    ctx.lineWidth = weighted ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.arc(px, panY - 2, 16, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    if (weighted) {
      // Veiled / revealed moss weight cube on pan
      ctx.fillStyle = pal.moss;
      ctx.fillRect(px - 5, panY - 8, 10, 8);
      // Quiet expanding ink ring on hit
      const ringR = 14 + ((roundFrac * 18) % 16);
      ctx.strokeStyle = pal.moss;
      ctx.globalAlpha = Math.max(0.08, 0.45 * (1 - (ringR - 14) / 16));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, panY - 4, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.font = mono(11, weighted ? "600" : "400");
    ctx.fillStyle = weighted ? pal.moss : pal.inkFaint;
    ctx.textAlign = "center";
    ctx.fillText(label, px, py - 7);
  };

  const leftValLabel =
    progress < 0.3
      ? "Σ Ω"
      : revealT > 0.3
        ? `Ω=${trace.omegaAtHit}`
        : verdictReady
          ? `Σ=${curStep.omegaSumMod17}`
          : `[${curStep.testedHalf[0]},${curStep.testedHalf[1]})`;
  drawPan(lx, ly, leftValLabel, (isHitNow && verdictReady) || revealT > 0.3);
  drawPan(rx, ry, "0 ref", false);
  ctx.restore();

  // Tufte Narrowing Funnel (zero text inside bars, right-margin numeric Σ mod 17)
  const funnelTop = balTopY + balH + 24;
  const funnelW = rightBox.w - 46;
  const slotW = funnelW / TOY_N;
  const rowH = Math.max(12, Math.min(18, (rightBox.y + rightBox.h - funnelTop - 28) / steps.length - 4));
  const rowGap = 4;

  // Candidate ruler ticks 0..18 with explicit numeric labels and generous 28px hitbox
  const secretSlots: Array<{ d: number; x: number; y: number; w: number; h: number }> = [];
  for (let d = 0; d < TOY_N; d++) {
    const sx = rightBox.x + d * slotW;
    const isHit = d === secretD && revealT > 0.35;
    const inNow = d >= liveRange[0] && d < liveRange[1];
    ctx.fillStyle = isHit ? pal.moss : inNow ? pal.inkPrimary : pal.inkFaint;
    ctx.globalAlpha = isHit ? 1 : inNow ? 0.85 : 0.32;
    ctx.fillRect(sx + 1, funnelTop - 8, Math.max(2, slotW - 2), isHit ? 6 : 3);
    ctx.globalAlpha = 1;
    if (d === 0 || d === 4 || d === 8 || d === 12 || d === 16 || d === 18) {
      ctx.font = mono(11);
      ctx.fillStyle = isHit ? pal.moss : pal.inkFaint;
      ctx.textAlign = "center";
      ctx.fillText(String(d), sx + slotW * 0.5, funnelTop - 11);
    }
    secretSlots.push({ d, x: sx, y: funnelTop - 22, w: slotW, h: 28 });
  }

  // Right-margin column unit header ("mod 17")
  ctx.font = mono(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "right";
  ctx.fillText("mod 17", rightBox.x + rightBox.w, funnelTop - 9);

  steps.forEach((st, idx) => {
    const y = funnelTop + idx * (rowH + rowGap);
    const active = progress >= 0.3 && (idx < activeRound || (idx === activeRound) || searchP >= 1);
    const showRes = progress >= 0.3 && (idx < activeRound || searchP >= 1 || (idx === activeRound && verdictReady));

    // Full width baseline track
    ctx.fillStyle = pal.gridHairline;
    ctx.fillRect(rightBox.x, y, funnelW, rowH);

    if (active) {
      const cx0 = rightBox.x + st.current[0] * slotW;
      const cw = (st.current[1] - st.current[0]) * slotW;
      const tx0 = rightBox.x + st.testedHalf[0] * slotW;
      const tw = (st.testedHalf[1] - st.testedHalf[0]) * slotW;
      const rx0 = rightBox.x + st.retained[0] * slotW;
      const rw = (st.retained[1] - st.retained[0]) * slotW;

      // Active candidate band
      ctx.fillStyle = pal.axisHairline;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(cx0, y, cw, rowH);
      ctx.globalAlpha = 1;

      if (showRes) {
        // Hatch out the rejected half cleanly (Tufte subtraction)
        const rejX = st.count === 1 ? tx0 + tw : tx0;
        const rejW = st.count === 1 ? cx0 + cw - (tx0 + tw) : tw;
        drawHatchRect(ctx, rejX, y, rejW, rowH, pal.oxblood + "55", 5);

        // Crisp surviving retained band
        ctx.fillStyle = st.count === 1 ? pal.moss + "48" : pal.inkPrimary + "22";
        ctx.fillRect(rx0, y, rw, rowH);
        ctx.strokeStyle = st.count === 1 ? pal.moss : pal.inkPrimary;
        ctx.lineWidth = idx === steps.length - 1 && revealT > 0.3 ? 1.8 : 1.0;
        ctx.strokeRect(rx0, y, rw, rowH);

        // Right-margin numeric verdict ONLY (0 or 4)
        ctx.font = mono(11, st.count === 1 ? "600" : "400");
        ctx.fillStyle = st.count === 1 ? pal.moss : pal.inkFaint;
        ctx.textAlign = "right";
        ctx.fillText(`${st.omegaSumMod17}`, rightBox.x + rightBox.w, y + rowH - 2);
      } else {
        // Testing highlight
        ctx.fillStyle = pal.oxblood + "32";
        ctx.fillRect(tx0, y, tw, rowH);
        ctx.strokeStyle = pal.oxblood;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(tx0, y, tw, rowH);
      }

      // Converging funnel hairline connector to next row
      if (showRes && idx < steps.length - 1) {
        const ny = y + rowH + rowGap;
        ctx.strokeStyle = pal.axisHairline;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(rx0, y + rowH);
        ctx.lineTo(rx0, ny);
        ctx.moveTo(rx0 + rw, y + rowH);
        ctx.lineTo(rx0 + rw, ny);
        ctx.stroke();
      }
    }
  });

  // Footer caption
  ctx.font = sans(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "left";
  ctx.fillText(
    compact
      ? `Click ruler 0..18 to move secret d (now ${secretD})`
      : `Click ruler 0..18 to move secret d · drag 3D cube to orbit`,
    padX,
    cssH - 9
  );

  return { secretSlots };
}

// ============================================================================
// STAGE II: 3D PINCHING TORUS + REAL WEIERSTRASS ALIDADE + MOD-17 DIAL + k[[S]]
// ============================================================================
function renderStagePinch(
  ctx: CanvasRenderingContext2D,
  opts: StageRenderOptions
): StageRenderResult {
  const { cssW, cssH, pal, progress } = opts;
  const compact = cssW < 460;
  const panoramic = !!opts.panoramic && cssW >= 680;
  const padX = compact ? 12 : 16;

  const { pinchT, sCurve, pinched, clockT, returnT } = stagePinchStateAt(progress);
  const railH = 44;
  const bodyTop = 32;
  const bodyBottom = cssH - railH - 8;
  const bodyH = bodyBottom - bodyTop;

  // Header
  ctx.font = sans(12, "600");
  ctx.fillStyle = returnT > 0.5 ? pal.moss : pinched ? pal.oxblood : pal.inkPrimary;
  ctx.textAlign = "left";
  const hdr =
    returnT > 0.1
      ? compact
        ? `k[[S]] lift -> S = ${returnT.toFixed(2)}`
        : `k[[S]] lift back to S = ${returnT.toFixed(2)} (smooth curve recovered)`
      : pinched
        ? compact
          ? "S = 0.00 · pinched torus -> mod 17"
          : "S = 0.00 · torus pinched to node -> mod 17 gear turns"
        : compact
          ? `S = ${sCurve.toFixed(2)} · pinching 3D torus`
          : `S = ${sCurve.toFixed(2)} · pinching 3D elliptic torus`;
  ctx.fillText(hdr, padX, 20);

  // Compute responsive 3-zone or 2-zone layout (ZERO header overlaps!)
  // Panoramic (>=680px): [3D Torus 36%] | [2D Weierstrass Alidade 32%] | [Mod-17 Dial 32%]
  // Standard Plate (460..679px): [3D Torus 49%] | [Top: Weierstrass, Bottom: Mod-17 Dial 51%]
  // Mobile (<460px): Top [3D Torus 46% height] / Bottom split [Weierstrass 50% | Mod-17 Dial 50%]
  const torusRect = panoramic
    ? { x: padX, y: bodyTop, w: Math.round((cssW - padX * 2) * 0.36) - 8, h: bodyH }
    : compact
      ? { x: padX, y: bodyTop, w: cssW - padX * 2, h: Math.round(bodyH * 0.48) }
      : { x: padX, y: bodyTop, w: Math.round((cssW - padX * 2) * 0.48) - 8, h: bodyH };

  const curveRect = panoramic
    ? {
        x: torusRect.x + torusRect.w + 14,
        y: bodyTop,
        w: Math.round((cssW - padX * 2) * 0.32) - 8,
        h: bodyH,
      }
    : compact
      ? {
          x: padX,
          y: torusRect.y + torusRect.h + 10,
          w: Math.round((cssW - padX * 2) * 0.5) - 6,
          h: bodyBottom - (torusRect.y + torusRect.h + 10),
        }
      : {
          x: torusRect.x + torusRect.w + 16,
          y: bodyTop,
          w: cssW - padX - (torusRect.x + torusRect.w + 16),
          h: Math.round(bodyH * 0.47),
        };

  const dialRect = panoramic
    ? {
        x: curveRect.x + curveRect.w + 14,
        y: bodyTop,
        w: cssW - padX - (curveRect.x + curveRect.w + 14),
        h: bodyH,
      }
    : compact
      ? {
          x: curveRect.x + curveRect.w + 12,
          y: curveRect.y,
          w: cssW - padX - (curveRect.x + curveRect.w + 12),
          h: curveRect.h,
        }
      : {
          x: curveRect.x,
          y: curveRect.y + curveRect.h + 10,
          w: curveRect.w,
          h: bodyBottom - (curveRect.y + curveRect.h + 10),
        };

  // Hairline pane dividers
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (panoramic) {
    ctx.moveTo(torusRect.x + torusRect.w + 7, bodyTop);
    ctx.lineTo(torusRect.x + torusRect.w + 7, bodyBottom);
    ctx.moveTo(curveRect.x + curveRect.w + 7, bodyTop);
    ctx.lineTo(curveRect.x + curveRect.w + 7, bodyBottom);
  } else if (compact) {
    ctx.moveTo(padX, torusRect.y + torusRect.h + 5);
    ctx.lineTo(cssW - padX, torusRect.y + torusRect.h + 5);
    ctx.moveTo(curveRect.x + curveRect.w + 6, curveRect.y);
    ctx.lineTo(curveRect.x + curveRect.w + 6, bodyBottom);
  } else {
    ctx.moveTo(torusRect.x + torusRect.w + 8, bodyTop);
    ctx.lineTo(torusRect.x + torusRect.w + 8, bodyBottom);
    ctx.moveTo(curveRect.x, curveRect.y + curveRect.h + 5);
    ctx.lineTo(cssW - padX, curveRect.y + curveRect.h + 5);
  }
  ctx.stroke();

  // ---------------------------------------------------------------------------
  // PANE A: TRUE 3D PINCHING ELLIPTIC TORUS E_S(C)
  // ---------------------------------------------------------------------------
  const tCx = torusRect.x + torusRect.w * 0.5;
  const tCy = torusRect.y + torusRect.h * 0.48;
  const tScale = Math.min(torusRect.w, torusRect.h) * 0.34;
  const tYaw = 0.55 + Math.sin(progress * Math.PI * 1.2) * 0.25 + (opts.orbitYaw ?? 0);
  const tPitch = 0.58 + (opts.orbitPitch ?? 0);

  const R = 1.02;
  const r0 = 0.44;
  const uSteps = 26;
  const vSteps = 12;

  // Parametric pinched torus: meridian radius pinches smoothly to exact 0 at u = PI when sCurve = 0
  const torusPt = (u: number, v: number, sVal: number): Vec3 => {
    const throat = Math.pow(0.5 * (1 - Math.cos(u)), 2.2); // 1 at u = PI, 0 at u = 0
    const rLocal = r0 * (1 - (1 - sVal) * throat);
    const rr = R + rLocal * Math.cos(v);
    return {
      x: rr * Math.cos(u),
      y: rLocal * Math.sin(v),
      z: rr * Math.sin(u),
    };
  };

  // Depth-sorted translucent parchment-shaded facets for crisp sculptural 3D volume
  interface Face3D {
    pts: ProjPt[];
    depth: number;
    light: number;
    nearPinch: boolean;
  }
  const faces: Face3D[] = [];
  for (let i = 0; i < uSteps; i++) {
    const u0 = (i / uSteps) * Math.PI * 2;
    const u1 = ((i + 1) / uSteps) * Math.PI * 2;
    const uMid = 0.5 * (u0 + u1);
    const nearPinch = Math.abs(uMid - Math.PI) < 0.52;
    for (let j = 0; j < vSteps; j++) {
      const v0 = (j / vSteps) * Math.PI * 2;
      const v1 = ((j + 1) / vSteps) * Math.PI * 2;
      const p00 = project3D(torusPt(u0, v0, sCurve), tYaw, tPitch, tCx, tCy, tScale);
      const p10 = project3D(torusPt(u1, v0, sCurve), tYaw, tPitch, tCx, tCy, tScale);
      const p11 = project3D(torusPt(u1, v1, sCurve), tYaw, tPitch, tCx, tCy, tScale);
      const p01 = project3D(torusPt(u0, v1, sCurve), tYaw, tPitch, tCx, tCy, tScale);
      const depth = 0.25 * (p00.depth + p10.depth + p11.depth + p01.depth);
      const light = 0.5 + 0.5 * Math.sin(0.5 * (v0 + v1) + 0.8);
      faces.push({ pts: [p00, p10, p11, p01], depth, light, nearPinch });
    }
  }
  faces.sort((a, b) => b.depth - a.depth);

  // Subtle translucent fill + crisp copperplate mesh lines
  const meshStroke = returnT > 0.55 ? pal.moss : pinched ? pal.oxblood : pal.inkPrimary;
  ctx.save();
  for (const f of faces) {
    const front = f.depth < 0.15;
    ctx.beginPath();
    ctx.moveTo(f.pts[0].x, f.pts[0].y);
    ctx.lineTo(f.pts[1].x, f.pts[1].y);
    ctx.lineTo(f.pts[2].x, f.pts[2].y);
    ctx.lineTo(f.pts[3].x, f.pts[3].y);
    ctx.closePath();

    ctx.fillStyle =
      f.nearPinch && pinchT > 0.3
        ? pal.oxblood + (front ? "20" : "0c")
        : returnT > 0.55
          ? pal.moss + (front ? "18" : "0a")
          : pal.ochre + (front ? "18" : "09");
    ctx.fill();

    ctx.strokeStyle = meshStroke;
    ctx.globalAlpha = front ? 0.34 + 0.22 * f.light : 0.11;
    ctx.lineWidth = front ? 0.78 : 0.45;
    ctx.stroke();
  }
  ctx.restore();

  // Equatorial multiplicative loop highlighted in moss once pinched
  ctx.save();
  ctx.strokeStyle = pinched ? pal.moss : pal.ochre;
  ctx.lineWidth = pinched ? 2.0 : 1.25;
  ctx.globalAlpha = pinched ? 0.92 : 0.55;
  ctx.beginPath();
  for (let i = 0; i <= 48; i++) {
    const u = (i / 48) * Math.PI * 2;
    const p = project3D(torusPt(u, 0, sCurve), tYaw, tPitch, tCx, tCy, tScale);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.restore();

  // Sharp oxblood pinch node at u = PI once throat closes
  const node3D = project3D(torusPt(Math.PI, 0, sCurve), tYaw, tPitch, tCx, tCy, tScale);
  if (pinchT > 0.35) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(node3D.x, node3D.y, pinched ? 5.0 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = pal.oxblood;
    ctx.fill();
    ctx.strokeStyle = pal.paperBg;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    if (pinched) {
      ctx.font = sans(11, "600");
      ctx.fillStyle = pal.oxblood;
      ctx.textAlign = "left";
      ctx.fillText("node", node3D.x + 8, node3D.y + 4);
    }
    ctx.restore();
  }

  // Re-illuminated ghost smooth torus ring when k[[S]] lifts back to S = 1
  if (returnT > 0.25) {
    ctx.save();
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = returnT * 0.65;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i <= 36; i++) {
      const v = (i / 36) * Math.PI * 2;
      const p = project3D(torusPt(Math.PI, v, 1), tYaw, tPitch, tCx, tCy, tScale);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.font = serifItalic(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText("Topological model (torus pinch)", tCx, torusRect.y + torusRect.h - 3);

  // ---------------------------------------------------------------------------
  // PANE B: EXACT 2D WEIERSTRASS PINCH y^2 = x^3 - 3x + (2 + 2.2 S) & ALIDADE
  // ---------------------------------------------------------------------------
  const wPad = 8;
  const wX0 = curveRect.x + wPad;
  const wW = curveRect.w - wPad * 2;
  const wY0 = curveRect.y + 6;
  const wH = curveRect.h - 22;

  const xMin = -2.35;
  const xMax = 2.45;
  const yMin = -2.7;
  const yMax = 2.7;
  const mapX = (x: number) => wX0 + ((x - xMin) / (xMax - xMin)) * wW;
  const mapY = (y: number) => wY0 + wH - ((y - yMin) / (yMax - yMin)) * wH;
  // Exact depressed Weierstrass cubic: at S = 0 -> (x - 1)^2 (x + 2) with split node at (1, 0), tangents ±sqrt(3)!
  const rhs = (x: number, s: number) => x * x * x - 3 * x + 2 + 2.2 * s;

  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(wX0, mapY(0));
  ctx.lineTo(wX0 + wW, mapY(0));
  ctx.moveTo(mapX(0), wY0);
  ctx.lineTo(mapX(0), wY0 + wH);
  ctx.stroke();

  const drawWeierstrass = (s: number, color: string, width: number, dashed = false) => {
    const N = 220;
    const up: Array<[number, number]> = [];
    const lo: Array<[number, number]> = [];
    let pX = xMin;
    let pV = rhs(pX, s);
    for (let i = 0; i <= N; i++) {
      const x = xMin + ((xMax - xMin) * i) / N;
      const v = rhs(x, s);
      if (i > 0 && pV < 0 && v >= 0) {
        let a = pX;
        let b = x;
        for (let k = 0; k < 14; k++) {
          const m = 0.5 * (a + b);
          if (rhs(m, s) < 0) a = m;
          else b = m;
        }
        up.push([mapX(b), mapY(0)]);
        lo.push([mapX(b), mapY(0)]);
      }
      if (v >= 0) {
        const y = Math.sqrt(v);
        if (y <= yMax) {
          up.push([mapX(x), mapY(y)]);
          lo.push([mapX(x), mapY(-y)]);
        }
      }
      pX = x;
      pV = v;
    }
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dashed) ctx.setLineDash([3, 3]);
    for (const pts of [up, lo]) {
      if (pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Ghost E_1 baseline behind the pinching curve (Munzner superimposition)
  if (sCurve < 0.92) {
    drawWeierstrass(1, returnT > 0.5 ? pal.moss : pal.subtlePoint, returnT > 0.5 ? 1.5 : 0.9, true);
  }
  drawWeierstrass(sCurve, pinched ? pal.oxblood : pal.inkPrimary, 1.85, false);

  // Genuine chord-and-tangent doubling at T = (xT, yT) dissolving into node-pivot sighting ray at S = 0!
  const xT = -0.35;
  const yT = Math.sqrt(Math.max(0.001, rhs(xT, sCurve)));
  // Real tangent slope lam = (3 xT^2 - 3) / (2 yT)
  const lam = (3 * xT * xT - 3) / (2 * yT);
  const x2T = Math.min(xMax - 0.25, Math.max(xMin + 0.2, lam * lam - 2 * xT));
  const yNeg2T = lam * (x2T - xT) + yT;
  const y2T = -yNeg2T;

  if (!pinched) {
    // True tangent line from T to -2T, then vertical reflection to 2T
    ctx.save();
    ctx.strokeStyle = pal.ochre;
    ctx.lineWidth = 1.15;
    ctx.globalAlpha = 1 - pinchT * 0.7;
    ctx.beginPath();
    ctx.moveTo(mapX(xT), mapY(yT));
    ctx.lineTo(mapX(x2T), mapY(yNeg2T));
    ctx.stroke();
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(mapX(x2T), mapY(yNeg2T));
    ctx.lineTo(mapX(x2T), mapY(y2T));
    ctx.stroke();
    ctx.restore();
  } else {
    // Node crosshairs (±sqrt(3)) + genuine nodal slope rays from crossing node (1, 0) through T and 2T!
    const nx = mapX(1);
    const ny = mapY(0);
    const s3 = Math.sqrt(3);
    ctx.save();
    ctx.strokeStyle = pal.axisHairline;
    ctx.lineWidth = 0.9;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(mapX(0.45), mapY(-0.55 * s3));
    ctx.lineTo(mapX(1.55), mapY(0.55 * s3));
    ctx.moveTo(mapX(0.45), mapY(0.55 * s3));
    ctx.lineTo(mapX(1.55), mapY(-0.55 * s3));
    ctx.stroke();
    ctx.setLineDash([]);

    // Slope ray from node (1, 0) through T (moss) -> shows why slope t parameterizes the loop
    const ray1Frac = clamp01(clockT / 0.35 + 0.35);
    const tx = mapX(xT);
    const ty = mapY(yT);
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 1.45;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(nx + (tx - nx) * ray1Frac, ny + (ty - ny) * ray1Frac);
    ctx.stroke();

    // Slope ray from node (1, 0) through 2T (oxblood) -> doubling turns into multiplicative parameter u^2
    if (Math.abs(y2T) < yMax - 0.15) {
      const ray2Frac = clamp01((clockT - 0.18) / 0.35);
      if (ray2Frac > 0.05) {
        const tx2 = mapX(x2T);
        const ty2 = mapY(y2T);
        ctx.strokeStyle = pal.oxblood;
        ctx.lineWidth = 1.45;
        ctx.globalAlpha = 0.85 * ray2Frac;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + (tx2 - nx) * ray2Frac, ny + (ty2 - ny) * ray2Frac);
        ctx.stroke();
      }
    }

    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(nx, ny, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.oxblood;
    ctx.fill();
    ctx.restore();
  }

  // Plot T and 2T dots cleanly (nudge 2T down-right clear of the node on mobile)
  const plotCurveDot = (x: number, y: number, col: string, lbl: string, dy = -7, dx = 0) => {
    const px = mapX(x);
    const py = mapY(y);
    ctx.beginPath();
    ctx.arc(px, py, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = pal.paperBg;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = mono(11, "600");
    ctx.fillStyle = col;
    ctx.textAlign = dx > 0 ? "left" : "center";
    ctx.fillText(lbl, px + dx, py + dy);
  };
  plotCurveDot(xT, yT, pal.moss, "T", -7, 0);
  if (Math.abs(y2T) < yMax - 0.15) {
    plotCurveDot(x2T, y2T, pal.oxblood, "2T", compact ? 13 : 11, compact ? 6 : 8);
  }

  ctx.font = serifItalic(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    compact ? "Real nodal illustration" : "Real nodal illustration (slope = t)",
    curveRect.x + curveRect.w * 0.5,
    curveRect.y + curveRect.h - 3
  );

  // ---------------------------------------------------------------------------
  // PANE C: EXACT ARITHMETIC MOD 17 (NONSINGULAR POINTS, EQUAL 135° ×8 TURNS)
  // ---------------------------------------------------------------------------
  const dCx = dialRect.x + dialRect.w * 0.5;
  const dCy = dialRect.y + dialRect.h * 0.46;
  const dRad = Math.min(dialRect.w * (compact ? 0.27 : 0.32), dialRect.h * 0.34, 60);

  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * pinchT;

  ctx.strokeStyle = pal.axisHairline;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(dCx, dCy, dRad, 0, Math.PI * 2);
  ctx.stroke();

  // Powers of primitive root 3 mod 17 around the 16-element nonsingular rim
  const pow3: number[] = [];
  let cur = 1;
  for (let k = 0; k < 16; k++) {
    pow3.push(cur);
    cur = (cur * 3) % 17;
  }
  const idxOf = (u: number) => pow3.indexOf(u);
  const angOf = (idx: number) => -Math.PI / 2 + (idx / 16) * Math.PI * 2;

  for (let k = 0; k < 16; k++) {
    const a = angOf(k);
    const tx = dCx + Math.cos(a) * dRad;
    const ty = dCy + Math.sin(a) * dRad;
    ctx.beginPath();
    ctx.arc(tx, ty, k === 0 ? 3.2 : 2.0, 0, Math.PI * 2);
    ctx.fillStyle = k === 0 ? pal.inkPrimary : pal.inkFaint;
    ctx.fill();
  }
  // Explicit identity "1" label at 12 o'clock + "×8" step hint in center
  ctx.font = mono(11, "600");
  ctx.fillStyle = pal.inkPrimary;
  ctx.textAlign = "center";
  ctx.fillText("1", dCx, dCy - dRad - 6);
  ctx.font = mono(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.fillText("×8", dCx, dCy + 4);

  // Three identical 135° (-6/16) concentric rim arcs explicitly labeled T->8, 2T->13, 3T->2!
  const arcSteps = [
    { startIdx: 0, targetU: NODAL_TEACHING_EXAMPLES[0].u, rOff: 0, col: pal.moss, lbl: compact ? "T:8" : "T→8" },
    { startIdx: 10, targetU: NODAL_TEACHING_EXAMPLES[1].u, rOff: -6, col: pal.oxblood, lbl: compact ? "2T:13" : "2T→13" },
    { startIdx: 4, targetU: NODAL_TEACHING_EXAMPLES[2].u, rOff: -12, col: pal.ochre, lbl: compact ? "3T:2" : "3T→2" },
  ];
  const stepAngle = -(6 / 16) * Math.PI * 2;

  arcSteps.forEach((step, idx) => {
    const frac = clamp01((clockT - idx * 0.28) / 0.36);
    if (frac <= 0) return;
    const a0 = angOf(step.startIdx);
    const a1 = a0 + stepAngle * easeInOut(frac);
    const rr = Math.max(18, dRad + step.rOff);

    ctx.strokeStyle = step.col;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(dCx, dCy, rr, a0, a1, true);
    ctx.stroke();

    const ex = dCx + Math.cos(a1) * rr;
    const ey = dCy + Math.sin(a1) * rr;
    // Tangent direction for counter-clockwise arc arrowhead
    const tangX = ex + Math.sin(a1) * 7;
    const tangY = ey - Math.cos(a1) * 7;
    drawArrowhead(ctx, tangX, tangY, ex, ey, 6.5, step.col);

    if (frac > 0.8) {
      const targetIdx = idxOf(step.targetU);
      const ta = angOf(targetIdx);
      const cosA = Math.cos(ta);
      const sinA = Math.sin(ta);
      const padR = compact ? 7 : 10;
      const lx = dCx + cosA * (dRad + padR);
      const ly = dCy + sinA * (dRad + 11) + 4;
      ctx.font = mono(11, "600");
      ctx.fillStyle = step.col;
      ctx.textAlign = cosA > 0.25 ? "left" : cosA < -0.25 ? "right" : "center";
      ctx.fillText(step.lbl, lx, ly);
    }
  });

  ctx.font = serifItalic(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    compact ? "Exact mod 17 (nonsingular)" : "Exact arithmetic mod 17 (nonsingular)",
    dCx,
    dialRect.y + dialRect.h - 3
  );
  ctx.restore();

  // ---------------------------------------------------------------------------
  // BOTTOM FULL-WIDTH RAIL: REAL POLYNOMIAL LIFT (INTERP_TEACHING f(S)=2+3S+S^2)
  // ---------------------------------------------------------------------------
  const railY = bodyBottom + 24;
  const rLeft = padX + 44;
  const rRight = cssW - padX - 44;
  const rSpan = Math.max(80, rRight - rLeft);
  const sX = (sVal: number) => rLeft + (sVal / 3) * rSpan;

  ctx.save();
  ctx.strokeStyle = pal.axisHairline;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(rLeft, railY);
  ctx.lineTo(rRight, railY);
  ctx.stroke();

  // Plot real polynomial f(S) = 2 + 3S + S^2 (mod 17) sample nodes (S = 0, 2, 3) & evaluated target S = 1 -> 6
  const sampleNodes = INTERP_TEACHING.samples;
  for (const sn of sampleNodes) {
    const sx = sX(sn.s);
    const isNode = sn.s === 0;
    ctx.beginPath();
    ctx.arc(sx, railY, isNode ? 4.4 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = isNode ? pal.paperBg : pal.ochre;
    ctx.fill();
    ctx.strokeStyle = isNode ? pal.oxblood : pal.ochre;
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.font = mono(11, isNode ? "600" : "400");
    ctx.fillStyle = isNode ? pal.oxblood : pal.inkFaint;
    ctx.textAlign = "center";
    ctx.fillText(`S=${sn.s}:${sn.val}`, sx, railY - 8);
  }

  // Highlight evaluated target S = 1 -> f(1) = 6 (mod 17) once returnT advances
  const tX = sX(INTERP_TEACHING.targetS);
  if (returnT > 0.05) {
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(rLeft, railY);
    ctx.lineTo(rLeft + (tX - rLeft) * returnT, railY);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(tX, railY, 4.6, 0, Math.PI * 2);
  ctx.fillStyle = returnT > 0.7 ? pal.moss : pal.paperBg;
  ctx.fill();
  ctx.strokeStyle = pal.moss;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.font = mono(11, "600");
  ctx.fillStyle = pal.moss;
  ctx.textAlign = "center";
  ctx.fillText(
    returnT > 0.5 ? `S=1:${INTERP_TEACHING.targetVal}` : "S=1",
    tX,
    railY - 8
  );

  ctx.font = sans(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    compact
      ? "f(S)=2+3S+S^2 -> f(1)=6 (mod 17)"
      : "Toy lift: f(S) = 2 + 3S + S^2 -> f(1) = 6 (mod 17)",
    rLeft + rSpan * 0.5,
    railY + 15
  );
  ctx.restore();

  return {};
}

// ============================================================================
// STAGE III: 3D GAUSSIAN PHASE HELIX + WATCHSPRING CHAIN + 7-PIN SPECTRUM
// ============================================================================
function renderStageArrows(
  ctx: CanvasRenderingContext2D,
  opts: StageRenderOptions
): StageRenderResult {
  const { cssW, cssH, pal, progress } = opts;
  const compact = cssW < 460;
  const padX = compact ? 12 : 16;

  const hFloat = opts.pinnedH ?? stageArrowsFrequencyAt(progress);
  const nearestH = Math.round(hFloat);
  const onDetent = Math.abs(hFloat - nearestH) < 0.06;
  const locked7 = Math.abs(hFloat - 7) < 0.08;
  const phasor = computeContinuousNodalPhasor(3, 0, hFloat, 2.4);

  // Header
  const imSign = phasor.totalIm >= 0 ? "+" : "-";
  const complexStr = `${phasor.totalRe.toFixed(2)} ${imSign} ${Math.abs(phasor.totalIm).toFixed(2)}i`;
  ctx.font = sans(12, "600");
  ctx.fillStyle = locked7 ? pal.moss : pal.inkPrimary;
  ctx.textAlign = "left";
  ctx.fillText(
    locked7
      ? compact
        ? `h = 7 aligned · S = ${complexStr}`
        : `Aligned slice (h = 7): S = ${complexStr} (|S| = ${phasor.totalMag.toFixed(2)})`
      : compact
        ? `h = ${onDetent ? nearestH : hFloat.toFixed(2)} · |S| = ${phasor.totalMag.toFixed(2)}`
        : `Harmonic h = ${onDetent ? nearestH : hFloat.toFixed(2)} · S = ${complexStr} (|S| = ${phasor.totalMag.toFixed(2)})`,
    padX,
    20
  );

  // Layout: Mobile stacks [Top: 3D Helix] / [Bottom: Watchspring + Spectrum]; Desktop side-by-side
  const specW = compact ? 64 : 74;
  const helixRect = compact
    ? { x: padX, y: 30, w: cssW - padX * 2, h: Math.round((cssH - 52) * 0.45) }
    : { x: padX, y: 32, w: Math.round((cssW - padX * 2 - specW) * 0.52) - 8, h: cssH - 54 };

  const springRect = compact
    ? {
        x: padX,
        y: helixRect.y + helixRect.h + 12,
        w: cssW - padX * 2 - specW - 8,
        h: cssH - (helixRect.y + helixRect.h + 34),
      }
    : {
        x: helixRect.x + helixRect.w + 14,
        y: 32,
        w: cssW - padX - specW - 10 - (helixRect.x + helixRect.w + 14),
        h: cssH - 54,
      };

  const specRect = {
    x: cssW - padX - specW,
    y: compact ? springRect.y : 32,
    w: specW,
    h: compact ? springRect.h : cssH - 54,
  };

  // Hairline dividers
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (compact) {
    ctx.moveTo(padX, helixRect.y + helixRect.h + 6);
    ctx.lineTo(cssW - padX, helixRect.y + helixRect.h + 6);
  } else {
    ctx.moveTo(helixRect.x + helixRect.w + 7, 32);
    ctx.lineTo(helixRect.x + helixRect.w + 7, cssH - 22);
  }
  ctx.moveTo(specRect.x - 5, specRect.y);
  ctx.lineTo(specRect.x - 5, specRect.y + specRect.h);
  ctx.stroke();

  // ---------------------------------------------------------------------------
  // PANE A: 3D GAUSSIAN-WEIGHTED PHASES (z = -4..+4, ENLARGED + HIGHER CONTRAST)
  // ---------------------------------------------------------------------------
  const hCx = helixRect.x + helixRect.w * 0.5;
  const hCy = helixRect.y + helixRect.h * 0.48;
  const hScale = Math.min(helixRect.w * 0.37, helixRect.h * 0.5);
  const hYaw = -0.44 + Math.sin(progress * Math.PI) * 0.16 + (opts.orbitYaw ?? 0);
  const hPitch = 0.32 + (opts.orbitPitch ?? 0);

  // z-axis spine
  const zMinP = project3D({ x: -1.45, y: 0, z: 0 }, hYaw, hPitch, hCx, hCy, hScale);
  const zMaxP = project3D({ x: 1.45, y: 0, z: 0 }, hYaw, hPitch, hCx, hCy, hScale);
  ctx.strokeStyle = pal.axisHairline;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(zMinP.x, zMinP.y);
  ctx.lineTo(zMaxP.x, zMaxP.y);
  ctx.stroke();

  // Gaussian bell envelope rings around z-axis (>= 3:1 essential mark contrast)
  ctx.save();
  for (let zi = -3; zi <= 3; zi++) {
    const xCoord = (zi / 4) * 1.32;
    const rad = Math.exp((-Math.PI * zi * zi) / (2.4 * 2.4)) * 0.94;
    ctx.strokeStyle = pal.ochre;
    ctx.globalAlpha = zi === 0 ? 0.68 : 0.36;
    ctx.lineWidth = zi === 0 ? 1.35 : 0.9;
    ctx.beginPath();
    for (let k = 0; k <= 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const p = project3D(
        { x: xCoord, y: rad * Math.sin(a), z: rad * Math.cos(a) },
        hYaw,
        hPitch,
        hCx,
        hCy,
        hScale
      );
      if (k === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Outer Gaussian silhouette lines (top & bottom bell profile in 3D)
  ctx.save();
  ctx.strokeStyle = pal.ochre;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.1;
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const zVal = -4 + (8 * i) / 40;
      const xCoord = (zVal / 4) * 1.32;
      const rad = Math.exp((-Math.PI * zVal * zVal) / (2.4 * 2.4)) * 0.92;
      const p = project3D({ x: xCoord, y: 0, z: sgn * rad }, hYaw, hPitch, hCx, hCy, hScale);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Project all 9 radial Gaussian needles + helical ribbon connecting their tips!
  const needlePts = phasor.terms.map((t) => {
    const xCoord = (t.z / 4) * 1.32;
    const base = project3D({ x: xCoord, y: 0, z: 0 }, hYaw, hPitch, hCx, hCy, hScale);
    const tip = project3D(
      { x: xCoord, y: t.im * 0.92, z: t.re * 0.92 },
      hYaw,
      hPitch,
      hCx,
      hCy,
      hScale
    );
    return { t, base, tip };
  });

  // Helical ribbon joining tips
  ctx.save();
  ctx.strokeStyle = locked7 ? pal.moss : pal.ochre;
  ctx.lineWidth = locked7 ? 1.8 : 1.35;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  needlePts.forEach((np, i) => {
    if (i === 0) ctx.moveTo(np.tip.x, np.tip.y);
    else ctx.lineTo(np.tip.x, np.tip.y);
  });
  ctx.stroke();
  ctx.restore();

  // Depth-sorted 9 brass needles (far to near)
  const sortedNeedles = [...needlePts].sort((a, b) => b.tip.depth - a.tip.depth);
  for (const { t, base, tip } of sortedNeedles) {
    const col = locked7 ? pal.moss : t.z === 0 ? pal.oxblood : pal.ochre;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = t.z === 0 ? 2.4 : Math.abs(t.z) === 1 ? 1.9 : 1.35;
    ctx.globalAlpha = Math.max(0.4, t.weight);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, t.z === 0 ? 4.0 : 2.6, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    if (t.z === 0) {
      // Ring the center z = 0 peak needle so the viewer can match it directly into the tip-to-tail chain
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 7.0, 0, Math.PI * 2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.65;
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.font = serifItalic(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText(
    locked7 ? "Aligned Gaussian phases (1D slice)" : "Gaussian-weighted phases (1D slice)",
    hCx,
    helixRect.y + helixRect.h - 3
  );

  // ---------------------------------------------------------------------------
  // PANE B: TIP-TO-TAIL COMPLEX SUM WITH LABELED CONTRAST (NOISE COIL vs PEAK)
  // ---------------------------------------------------------------------------
  const sCx = springRect.x + springRect.w * 0.28;
  const sCy = springRect.y + springRect.h * 0.5;
  const maxSpan = 2.55;
  const sc = Math.min((springRect.w * 0.66) / maxSpan, (springRect.h * 0.46) / 1.35);

  // Labeled Re / Im axes
  ctx.strokeStyle = pal.axisHairline;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(springRect.x + 8, sCy);
  ctx.lineTo(springRect.x + springRect.w - 8, sCy);
  ctx.moveTo(sCx, springRect.y + 12);
  ctx.lineTo(sCx, springRect.y + springRect.h - 22);
  ctx.stroke();

  ctx.font = mono(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "right";
  ctx.fillText("Re", springRect.x + springRect.w - 8, sCy - 5);
  ctx.textAlign = "left";
  ctx.fillText("Im", sCx + 5, springRect.y + 20);

  // Explicit labeled contrast:
  // - At aligned h = 7, draw the exact computed h = 6 cancelling spiral as a faint labeled reference
  // - At off-peak h != 7, mark the h = 7 aligned peak reach along +Re so cancellation is immediately obvious
  if (locked7) {
    const noisePh = computeContinuousNodalPhasor(3, 0, 6, 2.4);
    ctx.save();
    ctx.strokeStyle = pal.ochre;
    ctx.lineWidth = 1.25;
    ctx.globalAlpha = 0.52;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sCx, sCy);
    for (const nt of noisePh.terms) {
      ctx.lineTo(sCx + nt.cumRe * sc, sCy - nt.cumIm * sc);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    const nEndX = sCx + noisePh.totalRe * sc;
    const nEndY = sCy - noisePh.totalIm * sc;
    ctx.beginPath();
    ctx.arc(nEndX, nEndY, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = pal.ochre;
    ctx.fill();
    ctx.font = sans(11);
    ctx.fillStyle = pal.ochre;
    ctx.globalAlpha = 0.92;
    ctx.textAlign = "left";
    ctx.fillText(
      `h = 6 coil (${noisePh.totalMag.toFixed(2)})`,
      sCx + 6,
      Math.max(springRect.y + 34, sCy - 38)
    );
    ctx.restore();
  } else {
    const peakReachX = sCx + 2.4 * sc;
    const peakLabelAbove = phasor.totalIm < 0;
    ctx.save();
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(peakReachX, sCy - 10);
    ctx.lineTo(peakReachX, sCy + 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = sans(11);
    ctx.fillStyle = pal.moss;
    ctx.globalAlpha = 0.85;
    ctx.textAlign = "right";
    ctx.fillText("h = 7 peak", peakReachX, peakLabelAbove ? sCy - 18 : sCy + 22);
    ctx.restore();
  }

  // Articulated tip-to-tail complex vector chain with arrowheads on principal terms
  let prevRe = 0;
  let prevIm = 0;
  for (const t of phasor.terms) {
    const x1 = sCx + prevRe * sc;
    const y1 = sCy - prevIm * sc;
    const x2 = sCx + t.cumRe * sc;
    const y2 = sCy - t.cumIm * sc;
    const segCol = locked7 ? pal.moss : t.z === 0 ? pal.oxblood : pal.ochre;
    ctx.strokeStyle = segCol;
    ctx.lineWidth = t.z === 0 ? 2.5 : 1.85;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (t.z === 0) {
      // Match the center z = 0 needle ring on the 3D helix to its exact segment midpoint
      ctx.save();
      ctx.beginPath();
      ctx.arc((x1 + x2) * 0.5, (y1 + y2) * 0.5, 4.6, 0, Math.PI * 2);
      ctx.strokeStyle = segCol;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.7;
      ctx.stroke();
      ctx.restore();
    }
    if (Math.abs(t.z) <= 1 && Math.hypot(x2 - x1, y2 - y1) > 12) {
      drawArrowhead(ctx, x1, y1, x2, y2, 5.5, segCol);
    } else {
      ctx.beginPath();
      ctx.arc(x2, y2, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = segCol;
      ctx.fill();
    }
    prevRe = t.cumRe;
    prevIm = t.cumIm;
  }

  // Resultant vector S from origin to chain tip
  const resX = sCx + phasor.totalRe * sc;
  const resY = sCy - phasor.totalIm * sc;
  const resCol = locked7 ? pal.moss : pal.oxblood;
  ctx.strokeStyle = resCol;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(sCx, sCy);
  ctx.lineTo(resX, resY);
  ctx.stroke();
  drawArrowhead(ctx, sCx, sCy, resX, resY, 8.5, resCol);

  ctx.font = serifItalic(11);
  ctx.fillStyle = resCol;
  ctx.textAlign = "center";
  ctx.fillText(
    locked7 ? "Tip-to-tail sum · |S| = 2.40" : `Tip-to-tail sum · |S| = ${phasor.totalMag.toFixed(2)}`,
    springRect.x + springRect.w * 0.5,
    springRect.y + springRect.h - 3
  );

  // ---------------------------------------------------------------------------
  // PANE C: SLIM 7-PIN SPECTRUM RAIL (h = 1..7, CLICK OR DRAG, >= 3:1 CONTRAST!)
  // ---------------------------------------------------------------------------
  const spectrumPins: SpectrumPinHitbox[] = [];
  const pinTop = specRect.y + 18;
  const pinH = specRect.h - 36;
  const pinRowH = pinH / 7;
  const barLeft = specRect.x + 18;
  const maxBarW = Math.max(24, specRect.w - 22);

  ctx.font = mono(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "center";
  ctx.fillText("|S(h)|", specRect.x + specRect.w * 0.5, specRect.y + 11);

  PHASOR_SPECTRUM_7.forEach((item, idx) => {
    const py = pinTop + idx * pinRowH + pinRowH * 0.5;
    const active = Math.abs(hFloat - item.h) < 0.35;
    const isPeak = item.h === 7;
    const len = (item.mag / 2.45) * maxBarW;

    ctx.font = mono(11, active ? "600" : "400");
    ctx.fillStyle = active ? (isPeak ? pal.moss : pal.oxblood) : pal.inkFaint;
    ctx.textAlign = "right";
    ctx.fillText(`${item.h}`, barLeft - 5, py + 4);

    ctx.strokeStyle = active ? (isPeak ? pal.moss : pal.oxblood) : pal.inkFaint;
    ctx.lineWidth = active ? 2.4 : 1.3;
    ctx.globalAlpha = active ? 1 : 0.72;
    ctx.beginPath();
    ctx.moveTo(barLeft, py);
    ctx.lineTo(barLeft + len, py);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(barLeft + len, py, active ? 3.8 : 2.6, 0, Math.PI * 2);
    ctx.fillStyle = active ? (isPeak ? pal.moss : pal.oxblood) : pal.inkFaint;
    ctx.fill();
    ctx.globalAlpha = 1;

    spectrumPins.push({
      h: item.h,
      x: specRect.x,
      y: pinTop + idx * pinRowH,
      w: specRect.w,
      hPx: pinRowH,
    });
  });

  ctx.font = sans(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "left";
  ctx.fillText(
    compact ? "Tap h=1..7 · drag 3D slice" : "Click or drag h=1..7 · drag 3D slice to orbit",
    padX,
    cssH - 6
  );

  return { spectrumPins };
}

// ============================================================================
// STAGE IV: 512-TWIG ROOT CHOKE vs. RIGID 8-ARM GRAM ASTROLABE + 3D BELL SHAFT
// ============================================================================
function renderStageCollapse(
  ctx: CanvasRenderingContext2D,
  opts: StageRenderOptions
): StageRenderResult {
  const { cssW, cssH, pal, progress } = opts;
  const compact = cssW < 460;
  const padX = compact ? 12 : 16;

  const children = LIVE_8CHILD_GRAM.children;
  const dom = children.find((c) => c.isDominant) ?? children[3];
  const domAngle = Math.atan2(dom.im, dom.re); // +92.2 deg (+1.609 rad)
  const domMag = dom.mag; // 1.096

  // Beats:
  // 0.00 - 0.25: naive 1 -> 8 -> 64 -> 512 forest chokes left; 8 unknown parity arrows appear
  // 0.25 - 0.48: Gram column welds all 8 arrows into ONE rigid ochre star rocking ±10°
  // 0.48 - 0.70: single oxblood plumb-line drops through 3D halving bell tower (σ -> σ/2 -> σ/4 -> base)
  // 0.70 - 0.88: pivot 011 shoots up & rotates/scales entire rigid star (+92.2°, 1/1.096) into locked moss!
  // 0.88 - 1.00: 8 locked moss needles slide tip-to-tail to close parent S = 0.608 ∠ +165.0°
  const treeT = clamp01(progress / 0.44);
  const gramWeldT = easeInOut(clamp01((progress - 0.22) / 0.22));
  const diveT = easeInOut(clamp01((progress - 0.46) / 0.24));
  const lockT = opts.unlockGramTest ? 0 : easeInOut(clamp01((progress - 0.7) / 0.18));
  const closeT = opts.unlockGramTest ? 0 : easeInOut(clamp01((progress - 0.88) / 0.12));

  // Header (honest computed parent sum, never hardcoded [13]G = Q)
  const pImSign = LIVE_8CHILD_GRAM.parentIm >= 0 ? "+" : "-";
  const parentStr = `${LIVE_8CHILD_GRAM.parentRe.toFixed(2)} ${pImSign} ${Math.abs(LIVE_8CHILD_GRAM.parentIm).toFixed(2)}i`;
  ctx.font = sans(12, "600");
  ctx.fillStyle = lockT > 0.5 ? pal.moss : pal.inkPrimary;
  ctx.textAlign = "left";
  const hdr = opts.unlockGramTest
    ? compact
      ? "Unlocked Gram column · drag to turn"
      : "Unlocked Gram column · drag ring to rotate all 8 pieces rigidly"
    : closeT > 0.4
      ? compact
        ? `Parent S = ${parentStr} (|S|=${LIVE_8CHILD_GRAM.parentMag.toFixed(2)})`
        : `8 recovered pieces sum to S = ${parentStr} (|S| = ${LIVE_8CHILD_GRAM.parentMag.toFixed(2)})`
      : lockT > 0.25
        ? compact
          ? `Pivot ${dom.bits}: +92° & ÷1.10 -> 7 recovered`
          : `Pivot ${dom.bits} sets +92.2° & ÷${domMag.toFixed(2)} -> 7 siblings recovered`
        : diveT > 0.1
          ? compact
            ? `Single-branch halving (σ -> base) for ${dom.bits}`
            : `Single-branch Gaussian halving (σ -> base) for pivot ${dom.bits}`
          : compact
            ? "8^k branching vs. Gram-column identity"
            : "Naive 8^k branching vs. Gram-column recovery (s = 3)";
  ctx.fillText(hdr, padX, 20);

  // Layout
  const treeRect = compact
    ? { x: padX, y: 30, w: cssW - padX * 2, h: Math.round((cssH - 54) * 0.28) }
    : { x: padX, y: 32, w: Math.round((cssW - padX * 2) * 0.34) - 8, h: cssH - 56 };

  const rightArea = compact
    ? {
        x: padX,
        y: treeRect.y + treeRect.h + 10,
        w: cssW - padX * 2,
        h: cssH - (treeRect.y + treeRect.h + 32),
      }
    : {
        x: treeRect.x + treeRect.w + 16,
        y: 32,
        w: cssW - padX - (treeRect.x + treeRect.w + 16),
        h: cssH - 56,
      };

  // Hairline divider
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (compact) {
    ctx.moveTo(padX, treeRect.y + treeRect.h + 5);
    ctx.lineTo(cssW - padX, treeRect.y + treeRect.h + 5);
  } else {
    ctx.moveTo(treeRect.x + treeRect.w + 8, 32);
    ctx.lineTo(treeRect.x + treeRect.w + 8, cssH - 24);
  }
  ctx.stroke();

  // ---------------------------------------------------------------------------
  // LEFT / TOP PANE: TRUE 512-TWIG EXPONENTIAL ROOT CHOKE (1 -> 8 -> 64 -> 512)
  // ---------------------------------------------------------------------------
  const tRootX = treeRect.x + treeRect.w * 0.5;
  const tRootY = treeRect.y + 10;
  const tSpan = treeRect.w - 12;
  const tH = treeRect.h - 28;
  const y1 = tRootY + tH * 0.28;
  const y2 = tRootY + tH * 0.62;
  const y3 = tRootY + tH;

  // Fade choking tree gently to ghost ink once Gram astrolabe locks
  const treeAlpha = 1 - lockT * 0.65;
  const lvl1 = Math.max(0.28, clamp01(treeT / 0.35));
  const lvl2 = clamp01((treeT - 0.25) / 0.38);
  const lvl3 = clamp01((treeT - 0.52) / 0.45);

  ctx.save();
  // Level 1: 8 primary roots
  ctx.strokeStyle = pal.oxblood;
  ctx.lineWidth = 1.25;
  ctx.globalAlpha = 0.72 * treeAlpha;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const x1 = treeRect.x + 6 + ((i + 0.5) / 8) * tSpan;
    ctx.moveTo(tRootX, tRootY);
    ctx.lineTo(tRootX + (x1 - tRootX) * lvl1, tRootY + (y1 - tRootY) * lvl1);
  }
  ctx.stroke();

  // Level 2: 64 branches
  if (lvl2 > 0) {
    ctx.strokeStyle = pal.oxblood;
    ctx.lineWidth = 0.75;
    ctx.globalAlpha = 0.46 * treeAlpha;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const px = treeRect.x + 6 + ((i + 0.5) / 8) * tSpan;
      const subW = tSpan / 8;
      for (let j = 0; j < 8; j++) {
        const x2 = treeRect.x + 6 + i * subW + ((j + 0.5) / 8) * subW;
        ctx.moveTo(px, y1);
        ctx.lineTo(px + (x2 - px) * lvl2, y1 + (y2 - y1) * lvl2);
      }
    }
    ctx.stroke();
  }

  // Level 3: 512 dense canopy twigs choking the bottom edge!
  if (lvl3 > 0) {
    ctx.strokeStyle = pal.oxblood;
    ctx.lineWidth = 0.45;
    ctx.globalAlpha = 0.32 * treeAlpha;
    ctx.beginPath();
    for (let k = 0; k < 64; k++) {
      const px = treeRect.x + 6 + ((k + 0.5) / 64) * tSpan;
      const tinyW = tSpan / 64;
      for (let m = 0; m < 8; m++) {
        const x3 = treeRect.x + 6 + k * tinyW + ((m + 0.5) / 8) * tinyW;
        ctx.moveTo(px, y2);
        ctx.lineTo(px + (x3 - px) * lvl3, y2 + (y3 - y2) * lvl3);
      }
    }
    ctx.stroke();
  }

  // Single surviving pivot spine (child 3 = 011_2 at each level) cutting cleanly through the 512-leaf forest!
  if (diveT > 0.05 || lockT > 0.05) {
    const pIdx1 = 3; // 011_2
    const pX1 = treeRect.x + 6 + ((pIdx1 + 0.5) / 8) * tSpan;
    const subW = tSpan / 8;
    const pX2 = treeRect.x + 6 + pIdx1 * subW + ((3 + 0.5) / 8) * subW;
    const kIdx = pIdx1 * 8 + 3;
    const tinyW = tSpan / 64;
    const pX3 = treeRect.x + 6 + kIdx * tinyW + ((3 + 0.5) / 8) * tinyW;
    const seg1 = clamp01(diveT / 0.34);
    const seg2 = clamp01((diveT - 0.33) / 0.34);
    const seg3 = clamp01((diveT - 0.66) / 0.34);

    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(tRootX, tRootY);
    if (seg1 > 0) ctx.lineTo(tRootX + (pX1 - tRootX) * seg1, tRootY + (y1 - tRootY) * seg1);
    if (seg2 > 0) ctx.lineTo(pX1 + (pX2 - pX1) * seg2, y1 + (y2 - y1) * seg2);
    if (seg3 > 0) ctx.lineTo(pX2 + (pX3 - pX2) * seg3, y2 + (y3 - y2) * seg3);
    ctx.stroke();

    const spinePts: Array<[number, number, boolean]> = [
      [pX1, y1, seg1 >= 0.95],
      [pX2, y2, seg2 >= 0.95],
      [pX3, y3, seg3 >= 0.95],
    ];
    for (const [sx, sy, ok] of spinePts) {
      if (!ok) continue;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
      ctx.fillStyle = pal.moss;
      ctx.fill();
      ctx.strokeStyle = pal.paperBg;
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(tRootX, tRootY, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = pal.inkPrimary;
  ctx.fill();

  ctx.font = serifItalic(11);
  ctx.fillStyle = diveT > 0.2 ? pal.moss : pal.oxblood;
  ctx.textAlign = "center";
  ctx.fillText(
    diveT > 0.2 ? "512 naive leaves vs. 1 pivot path" : "Naive: 1 -> 8 -> 64 -> 512",
    tRootX,
    treeRect.y + treeRect.h - 2
  );
  ctx.restore();

  // ---------------------------------------------------------------------------
  // RIGHT PANE: TOP = RIGID 8-ARM GRAM ASTROLABE DIAL | BOTTOM = 3D BELL SHAFT
  // ---------------------------------------------------------------------------
  const dialZoneH = Math.round(rightArea.h * 0.58);
  const shaftTop = rightArea.y + dialZoneH + 8;
  const shaftH = rightArea.h - dialZoneH - 22;

  const dialCx = rightArea.x + rightArea.w * 0.5;
  const dialCy = rightArea.y + dialZoneH * 0.5;
  const dialR = Math.min(rightArea.w * 0.36, dialZoneH * 0.42, 74);

  // Subtle brass astrolabe azimuth ring & crosshairs
  ctx.save();
  ctx.strokeStyle = pal.gridHairline;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(dialCx - dialR - 12, dialCy);
  ctx.lineTo(dialCx + dialR + 12, dialCy);
  ctx.moveTo(dialCx, dialCy - dialR - 8);
  ctx.lineTo(dialCx, dialCy + dialR + 8);
  ctx.stroke();

  ctx.strokeStyle = lockT > 0.5 ? pal.moss : gramWeldT > 0.2 ? pal.ochre : pal.axisHairline;
  ctx.lineWidth = gramWeldT > 0.2 ? 1.25 : 0.9;
  if (gramWeldT < 0.2) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(dialCx, dialCy, dialR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Astrolabe rotation angle:
  // In Gram coordinates G_{eps, 011} = A_eps * conj(A_011), dominant arm 011 lies along angle 0!
  // Before lock, rock gently ±10° (+ any manual drag offset) to show global orientation is the ONLY unknown!
  // During lock (lockT: 0 -> 1), smoothly swing the ENTIRE rigid star by +domAngle (+92.2°)!
  const rockAngle =
    (Math.sin(progress * Math.PI * 8) * 0.17 + (opts.astrolabeOffset ?? 0)) * (1 - lockT);
  const globalRot = rockAngle + lockT * domAngle;
  // Scale maps Gram vector G = A_eps * conj(A_011) smoothly to true A_eps as lockT -> 1.
  // Since exp(+i * domAngle) has unit norm, G * exp(+i * domAngle) = A_eps * |A_011|, so dividing by |A_011| recovers exact A_eps!
  const vecScale = (dialR * 0.84) / domMag;

  // Compute all 8 star vectors at current rigid rotation & scale
  const starVecs = children.map((ch) => {
    const gRe = ch.colGramRe;
    const gIm = ch.colGramIm;
    const scaleFactor = 1 / (1 + (domMag - 1) * lockT);
    const cosR = Math.cos(globalRot);
    const sinR = Math.sin(globalRot);
    const rx = (gRe * cosR - gIm * sinR) * scaleFactor;
    const ry = (gRe * sinR + gIm * cosR) * scaleFactor;
    return { ch, rx, ry };
  });

  // In finale (closeT: 0 -> 1), slide the 8 locked moss vectors smoothly into tip-to-tail chain closing S!
  let accX = 0;
  let accY = 0;
  starVecs.forEach(({ ch, rx, ry }) => {
    const startX = dialCx + accX * vecScale * closeT;
    const startY = dialCy - accY * vecScale * closeT;
    const endX = startX + rx * vecScale;
    const endY = startY - ry * vecScale;

    // Visually distinguish the 1 measured pivot (bold moss) from the 7 Gram-recovered siblings (ochre)!
    const col = ch.isDominant
      ? lockT > 0.55
        ? pal.moss
        : pal.oxblood
      : closeT > 0.4
        ? pal.moss
        : gramWeldT > 0.25 || lockT > 0.55
          ? pal.ochre
          : pal.subtlePoint;

    ctx.strokeStyle = col;
    ctx.lineWidth = ch.isDominant ? 2.6 : 1.5;
    ctx.globalAlpha = ch.isDominant ? 1 : 0.48 + 0.46 * Math.max(gramWeldT, lockT);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(endX, endY, ch.isDominant ? 4.0 : 2.5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    if (ch.isDominant) {
      ctx.beginPath();
      ctx.arc(endX, endY, 7.2, 0, Math.PI * 2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.65;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Crisp label on dominant pivot 011 placed cleanly outside the azimuth ring stroke
    if (ch.isDominant && closeT < 0.5) {
      ctx.font = sans(11, "600");
      ctx.fillStyle = lockT > 0.55 ? pal.moss : pal.oxblood;
      if (lockT > 0.65) {
        ctx.textAlign = "left";
        ctx.fillText(`${ch.bits} pivot (+92°)`, dialCx + 8, dialCy - dialR - 6);
      } else {
        ctx.textAlign = endX >= dialCx ? "left" : "right";
        ctx.fillText(`${ch.bits} pivot`, endX + (endX >= dialCx ? 8 : -8), endY + 4);
      }
    }
    accX += rx;
    accY += ry;
  });
  ctx.globalAlpha = 1;

  // Compact role callout when Gram siblings are locked by the single pivot
  if (lockT > 0.5 && closeT < 0.5 && !compact) {
    ctx.font = sans(11);
    ctx.fillStyle = pal.ochre;
    ctx.textAlign = "left";
    ctx.fillText("7 via Gram", dialCx + dialR + 10, dialCy + 4);
  }

  // Parent resultant vector S = 0.608 ∠ +165.0° once tip-to-tail closes
  if (closeT > 0.15) {
    const px = dialCx + LIVE_8CHILD_GRAM.parentRe * vecScale;
    const py = dialCy - LIVE_8CHILD_GRAM.parentIm * vecScale;
    ctx.strokeStyle = pal.oxblood;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = closeT;
    ctx.beginPath();
    ctx.moveTo(dialCx, dialCy);
    ctx.lineTo(px, py);
    ctx.stroke();
    drawArrowhead(ctx, dialCx, dialCy, px, py, 7.5, pal.oxblood);
    ctx.font = mono(11, "600");
    ctx.fillStyle = pal.oxblood;
    ctx.textAlign = "right";
    ctx.fillText("S", px - 7, py - 4);
    ctx.globalAlpha = 1;
  }

  // Center hub pin
  ctx.beginPath();
  ctx.arc(dialCx, dialCy, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = pal.inkPrimary;
  ctx.fill();
  ctx.restore();

  // ---------------------------------------------------------------------------
  // RIGHT BOTTOM PANE: SINGLE-BRANCH GAUSSIAN HALVING (EXACT 1, 1/2, 1/4, 1/8)
  // ---------------------------------------------------------------------------
  const shaftX = dialCx;
  const rungCount = 4; // σ, σ/2, σ/4, base
  const rungLabels = ["σ", "σ/2", "σ/4", "base"] as const;
  const bellWidths = [1.0, 0.5, 0.25, 0.125] as const;

  ctx.save();
  // Vertical plumb-line descending from dial hub -> base
  const activeDepthY = shaftTop + diveT * shaftH;
  ctx.strokeStyle = lockT > 0.2 ? pal.moss : pal.oxblood;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(shaftX, shaftTop - 4);
  ctx.lineTo(shaftX, activeDepthY);
  ctx.stroke();

  // Upward moss return connector feeding base measurement back up to lock the Gram wheel!
  if (lockT > 0.05) {
    const retTopY = dialCy + dialR + 4;
    const retY = shaftTop + shaftH - Math.min(1, lockT * 1.15) * (shaftTop + shaftH - retTopY);
    ctx.strokeStyle = pal.moss;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(shaftX, shaftTop + shaftH);
    ctx.lineTo(shaftX, retY);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowhead(ctx, shaftX, retY + 8, shaftX, retY, 6.5, pal.moss);
  }

  for (let i = 0; i < rungCount; i++) {
    const frac = i / (rungCount - 1);
    const ry = shaftTop + frac * shaftH;
    const reached = i === 0 || diveT >= frac - 0.05;

    ctx.beginPath();
    ctx.arc(shaftX, ry, i === 3 ? 4.4 : 3.2, 0, Math.PI * 2);
    ctx.fillStyle = reached ? (i === 3 || lockT > 0.4 ? pal.moss : pal.oxblood) : pal.subtlePoint;
    ctx.fill();

    // Left label (σ, σ/2, σ/4, base)
    ctx.font = mono(11, reached ? "600" : "400");
    ctx.fillStyle = reached ? pal.inkPrimary : pal.inkFaint;
    ctx.textAlign = "right";
    ctx.fillText(rungLabels[i], shaftX - 10, ry + 4);

    // Right miniature 3D wireframe Gaussian bell visibly halving in diameter at each rung!
    if (reached) {
      const bCx = shaftX + Math.min(68, rightArea.w * 0.24);
      const bW = Math.min(48, rightArea.w * 0.18) * bellWidths[i];
      const bH = i === 3 ? 11 : 10;
      ctx.strokeStyle = i === 3 || lockT > 0.4 ? pal.moss : pal.ochre;
      ctx.lineWidth = 1.15;
      // 3D elliptical base ring
      ctx.beginPath();
      ctx.ellipse(bCx, ry + 2, Math.max(4, bW), Math.max(2, bW * 0.26), 0, 0, Math.PI * 2);
      ctx.stroke();
      // 3D bell profile silhouette arch
      ctx.beginPath();
      for (let k = -10; k <= 10; k++) {
        const u = k / 10;
        const bx = bCx + u * Math.max(5, bW);
        const by = ry + 2 - Math.exp(-3.2 * u * u) * bH;
        if (k === -10) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.font = sans(11);
  ctx.fillStyle = pal.inkFaint;
  ctx.textAlign = "left";
  const resTxt = LIVE_8CHILD_GRAM.parentErr.toExponential(1);
  ctx.fillText(
    lockT > 0.5
      ? compact
        ? `Identity check err ${resTxt} (precomputed)`
        : `Gram identity check err ${resTxt} (precomputed 8 children)`
      : compact
        ? "Drag dial to turn rigid Gram column"
        : "Drag dial to rotate all 8 relative vectors before pivot 011 locks them",
    padX,
    cssH - 6
  );

  return { astrolabeDial: { cx: dialCx, cy: dialCy, r: dialR } };
}
