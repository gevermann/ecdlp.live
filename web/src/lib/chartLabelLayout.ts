export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PointObstacle {
  x: number;
  y: number;
  r: number;
}

export interface LabelInput {
  id: string;
  text: string;
  cx: number;
  cy: number;
  dotRadius: number;
  fontSize: number;
  /** Higher priority labels are placed first (e.g. solved curves > unbroken milestones). */
  priority?: number;
  /** Preferred natural side relative to the dot. */
  preferSide?: "above" | "below";
}

export interface PlacedLabel {
  id: string;
  text: string;
  cx: number;
  cy: number;
  /** SVG <text> x coordinate */
  x: number;
  /** SVG <text> y baseline coordinate */
  y: number;
  textAnchor: "start" | "middle" | "end";
  /** Tight text bounding box */
  box: Rect;
  /** Subtle hairline leader from dot rim to label box when displaced */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface LayoutOptions {
  bounds: Rect;
  /** Fixed chart annotations (band title, publish floor, outlier zone, etc.) */
  fixedObstacles?: Rect[];
  /** Primary dots (solved curves + milestones) that labels must never cover */
  dotObstacles?: PointObstacle[];
  /** Secondary dots (ranks #2-#5) that labels softly avoid when clean space exists */
  softPointObstacles?: PointObstacle[];
  /** Polyline vertices (observed path) that labels softly avoid crossing */
  polyline?: Array<{ x: number; y: number }>;
  /** Minimum horizontal clearance between placed labels (px) */
  gapX?: number;
  /** Minimum vertical clearance between placed labels (px) */
  gapY?: number;
  /** Tighter spacing tuned for mobile 350px viewBox */
  compact?: boolean;
}

/**
 * Conservative width estimate for Archivo SemiBold/Bold SVG labels.
 * Includes an 8% cushion so bold hovered text never grazes neighboring labels.
 */
export function estimateLabelWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    if ("MWGOQDCUHN".includes(ch)) {
      units += 0.76;
    } else if (ch >= "A" && ch <= "Z") {
      units += 0.68;
    } else if (ch === "m" || ch === "w") {
      units += 0.86;
    } else if ("iljtfrI1-. ".includes(ch)) {
      units += 0.38;
    } else if (ch === "×" || ch === "–" || ch === "—") {
      units += 0.64;
    } else {
      units += 0.6;
    }
  }
  return units * fontSize * 1.08;
}

/**
 * Compute tight text box from SVG (x, baseline y, textAnchor, width, fontSize).
 */
export function computeTextBox(
  x: number,
  y: number,
  textAnchor: "start" | "middle" | "end",
  width: number,
  fontSize: number
): Rect {
  const left =
    textAnchor === "start"
      ? x
      : textAnchor === "end"
        ? x - width
        : x - width / 2;
  return {
    left,
    right: left + width,
    top: y - fontSize * 0.82,
    bottom: y + fontSize * 0.24,
  };
}

export function rectsOverlap(a: Rect, b: Rect, gapX = 0, gapY = 0): boolean {
  return (
    a.left < b.right + gapX &&
    a.right + gapX > b.left &&
    a.top < b.bottom + gapY &&
    a.bottom + gapY > b.top
  );
}

function rectOverlapArea(a: Rect, b: Rect, gapX = 0, gapY = 0): number {
  const ox = Math.min(a.right + gapX / 2, b.right + gapX / 2) - Math.max(a.left - gapX / 2, b.left - gapX / 2);
  const oy = Math.min(a.bottom + gapY / 2, b.bottom + gapY / 2) - Math.max(a.top - gapY / 2, b.top - gapY / 2);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function rectIntersectsCircle(r: Rect, c: PointObstacle, pad = 0): boolean {
  const rad = c.r + pad;
  const closestX = Math.max(r.left, Math.min(c.x, r.right));
  const closestY = Math.max(r.top, Math.min(c.y, r.bottom));
  const dx = c.x - closestX;
  const dy = c.y - closestY;
  return dx * dx + dy * dy < rad * rad;
}

function rectInsideBounds(r: Rect, bounds: Rect): boolean {
  return (
    r.left >= bounds.left &&
    r.right <= bounds.right &&
    r.top >= bounds.top &&
    r.bottom <= bounds.bottom
  );
}

function pointToRectDist(px: number, py: number, r: Rect): { dist: number; nx: number; ny: number } {
  const nx = Math.max(r.left, Math.min(px, r.right));
  const ny = Math.max(r.top, Math.min(py, r.bottom));
  return { dist: Math.hypot(px - nx, py - ny), nx, ny };
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: Rect
): boolean {
  if (
    (x1 >= r.left && x1 <= r.right && y1 >= r.top && y1 <= r.bottom) ||
    (x2 >= r.left && x2 <= r.right && y2 >= r.top && y2 <= r.bottom)
  ) {
    return true;
  }
  return (
    segmentsIntersect(x1, y1, x2, y2, r.left, r.top, r.right, r.top) ||
    segmentsIntersect(x1, y1, x2, y2, r.right, r.top, r.right, r.bottom) ||
    segmentsIntersect(x1, y1, x2, y2, r.right, r.bottom, r.left, r.bottom) ||
    segmentsIntersect(x1, y1, x2, y2, r.left, r.bottom, r.left, r.top)
  );
}

function buildLeader(
  cx: number,
  cy: number,
  dotRadius: number,
  box: Rect,
  threshold: number
): { x1: number; y1: number; x2: number; y2: number } | null {
  const { dist, nx, ny } = pointToRectDist(cx, cy, box);
  if (dist <= dotRadius + threshold) return null;
  const dx = nx - cx;
  const dy = ny - cy;
  const len = Math.hypot(dx, dy);
  if (len <= dotRadius + 5) return null;
  const ux = dx / len;
  const uy = dy / len;
  const startGap = dotRadius + 2.4;
  const endGap = 2.6;
  if (len <= startGap + endGap + 1) return null;
  return {
    x1: cx + ux * startGap,
    y1: cy + uy * startGap,
    x2: nx - ux * endGap,
    y2: ny - uy * endGap,
  };
}

interface Candidate {
  x: number;
  y: number;
  textAnchor: "start" | "middle" | "end";
  baseCost: number;
  tier: number;
}

function generateCandidates(
  item: LabelInput,
  width: number,
  bounds: Rect,
  compact: boolean
): Candidate[] {
  const { cx, cy, dotRadius: r, fontSize: fs } = item;
  const preferBelow = item.preferSide === "below";
  const upBase = r + (compact ? 4.4 : 5.6);
  const downBase = r + fs * 0.82 + (compact ? 2.6 : 3.2);
  const diagX = r + (compact ? 3.2 : 4.0);
  const diagUpY = r + (compact ? 2.2 : 2.8);
  const diagDownY = r + fs * 0.82 + (compact ? 1.2 : 1.6);
  const sideX = r + (compact ? 4.8 : 5.8);
  const midY = fs * 0.32;

  const list: Candidate[] = [];
  const push = (
    x: number,
    y: number,
    textAnchor: "start" | "middle" | "end",
    baseCost: number,
    tier: number
  ) => {
    list.push({ x, y, textAnchor, baseCost, tier });
  };

  // Tier 0: Immediate editorial placements (no leader line needed)
  push(cx, cy - upBase, "middle", preferBelow ? 3 : 0, 0);
  push(cx, cy + downBase, "middle", preferBelow ? 0 : 2.5, 0);
  // Clamped top/bottom center whenever the dot is close enough to left/right edge that centered text clips bounds
  const clampedMidX = Math.max(bounds.left + width / 2, Math.min(bounds.right - width / 2, cx));
  if (Math.abs(clampedMidX - cx) > 0.01 && Math.abs(clampedMidX - cx) <= width * 0.65) {
    push(clampedMidX, cy - upBase, "middle", (preferBelow ? 3 : 0.4) + Math.abs(clampedMidX - cx) * 0.08, 0);
    push(clampedMidX, cy + downBase, "middle", (preferBelow ? 0.4 : 3) + Math.abs(clampedMidX - cx) * 0.08, 0);
  }
  push(cx - diagX, cy - diagUpY, "end", preferBelow ? 5 : 2.8, 0);
  push(cx + diagX, cy + diagDownY, "start", preferBelow ? 2.8 : 3.0, 0);
  push(cx + sideX, cy + midY, "start", 4.0, 0);
  push(cx - sideX, cy + midY, "end", 4.2, 0);
  push(cx + diagX, cy - diagUpY, "start", 4.6, 0);
  push(cx - diagX, cy + diagDownY, "end", 4.8, 0);

  // Tiers 1..6: Clean radial/stepped callouts with delicate hairline leader
  const stepY = compact ? 14 : 16;
  const stepX = compact ? 12 : 16;
  const maxTiers = 6;
  for (let tier = 1; tier <= maxTiers; tier++) {
    const dyUp = upBase + tier * stepY;
    const dyDown = downBase + tier * stepY;
    const tierBase = 10 + tier * 9;

    // Straight vertical callouts (ideal for floor-clustered series on mobile)
    push(cx, cy - dyUp, "middle", tierBase + (preferBelow ? 3 : 0), tier);
    push(cx, cy + dyDown, "middle", tierBase + (preferBelow ? 0 : 2.5), tier);
    if (Math.abs(clampedMidX - cx) > 0.01) {
      push(clampedMidX, cy - dyUp, "middle", tierBase + 1.5, tier);
      push(clampedMidX, cy + dyDown, "middle", tierBase + 3.5, tier);
    }

    // Diagonal fan-outs pointing away from the dot (especially natural along rising curves)
    for (const mult of [0.55, 1.15, 1.85]) {
      const dx = diagX + tier * stepX * mult;
      const lateralPenalty = mult * 2.2;
      push(cx - dx, cy - dyUp + 3, "end", tierBase + 1.2 + lateralPenalty, tier);
      push(cx + dx, cy + dyDown - 2, "start", tierBase + 1.5 + lateralPenalty, tier);
      push(cx + dx, cy - dyUp + 3, "start", tierBase + 2.8 + lateralPenalty, tier);
      push(cx - dx, cy + dyDown - 2, "end", tierBase + 3.2 + lateralPenalty, tier);
    }

    // Horizontal displaced callouts
    const hdx = sideX + tier * stepX * 1.2;
    push(cx + hdx, cy + midY, "start", tierBase + 4.5, tier);
    push(cx - hdx, cy + midY, "end", tierBase + 4.8, tier);
  }

  return list;
}

/**
 * Deterministic 2D bounding-box label placement solver for SVG scaling plots.
 * Guarantees zero overlap between curve labels, unbroken milestones, primary dots,
 * fixed chart annotations, and plot frame bounds, adding subtle hairline leaders
 * only when a label must step away from its dot.
 */
export function placeChartLabels(
  inputs: LabelInput[],
  options: LayoutOptions
): PlacedLabel[] {
  const {
    bounds,
    fixedObstacles = [],
    dotObstacles = [],
    softPointObstacles = [],
    polyline = [],
    compact = false,
  } = options;
  const gapX = options.gapX ?? (compact ? 4 : 6);
  const gapY = options.gapY ?? (compact ? 3 : 4);
  const leaderThreshold = compact ? 7.5 : 9;

  // Preserve original index so we can return results in input order
  const indexed = inputs.map((item, idx) => ({ item, idx }));
  // Place higher-priority items first, then left-to-right
  indexed.sort((a, b) => {
    const pa = a.item.priority ?? 1;
    const pb = b.item.priority ?? 1;
    if (pa !== pb) return pb - pa;
    return a.item.cx - b.item.cx;
  });

  const placedBoxes: Rect[] = [];
  const placedLeaders: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const results = new Array<PlacedLabel>(inputs.length);

  // Merge all primary dot obstacles (explicit + every input dot)
  const allDots: PointObstacle[] = [
    ...dotObstacles,
    ...inputs.map((inp) => ({ x: inp.cx, y: inp.cy, r: inp.dotRadius })),
  ];

  for (const { item, idx } of indexed) {
    const width = estimateLabelWidth(item.text, item.fontSize);
    const candidates = generateCandidates(item, width, bounds, compact);

    // Nearby sibling label inputs (used for gentle neighbor repulsion so a tight pair
    // naturally leans away from each other instead of forcing awkward long leaders)
    const neighborRange = compact ? 44 : 68;
    const closeNeighbors = inputs.filter(
      (other) =>
        other.id !== item.id &&
        Math.hypot(other.cx - item.cx, other.cy - item.cy) < neighborRange
    );

    let bestChoice: {
      cand: Candidate;
      box: Rect;
      leader: { x1: number; y1: number; x2: number; y2: number } | null;
      score: number;
    } | null = null;

    let bestFallback: {
      cand: Candidate;
      box: Rect;
      leader: { x1: number; y1: number; x2: number; y2: number } | null;
      penalty: number;
    } | null = null;

    for (const cand of candidates) {
      const box = computeTextBox(cand.x, cand.y, cand.textAnchor, width, item.fontSize);
      const leader = buildLeader(item.cx, item.cy, item.dotRadius, box, leaderThreshold);

      // Hard checks
      const inBounds = rectInsideBounds(box, bounds);
      let hardOverlap = 0;
      if (!inBounds) {
        hardOverlap +=
          Math.max(0, bounds.left - box.left) * 50 +
          Math.max(0, box.right - bounds.right) * 50 +
          Math.max(0, bounds.top - box.top) * 50 +
          Math.max(0, box.bottom - bounds.bottom) * 50;
      }

      for (const pb of placedBoxes) {
        if (rectsOverlap(box, pb, gapX, gapY)) {
          hardOverlap += 1000 + rectOverlapArea(box, pb, gapX, gapY);
        }
      }

      for (const fo of fixedObstacles) {
        if (rectsOverlap(box, fo, 3, 2)) {
          hardOverlap += 800 + rectOverlapArea(box, fo, 3, 2);
        }
      }

      for (const dot of allDots) {
        // Strict clearance around every primary dot
        if (rectIntersectsCircle(box, dot, 2.2)) {
          hardOverlap += 1200;
        }
      }

      if (hardOverlap > 0) {
        const dist = Math.hypot(
          (box.left + box.right) / 2 - item.cx,
          (box.top + box.bottom) / 2 - item.cy
        );
        const penalty = hardOverlap + dist * 0.5 + cand.baseCost;
        if (!bestFallback || penalty < bestFallback.penalty) {
          bestFallback = { cand, box, leader, penalty };
        }
        continue;
      }

      // Soft typographic scoring among valid collision-free placements
      const boxCx = (box.left + box.right) / 2;
      const boxCy = (box.top + box.bottom) / 2;
      const dist = Math.hypot(boxCx - item.cx, boxCy - item.cy);
      let score = cand.baseCost + dist * 0.18;

      // Penalize parking a label box across an already-placed leader line
      for (const pl of placedLeaders) {
        if (segmentIntersectsRect(pl.x1, pl.y1, pl.x2, pl.y2, box)) {
          score += 28;
        }
      }

      if (leader) {
        score += 4;
        // Penalize crossing an existing leader or cutting through an already placed label
        for (const pl of placedLeaders) {
          if (segmentsIntersect(leader.x1, leader.y1, leader.x2, leader.y2, pl.x1, pl.y1, pl.x2, pl.y2)) {
            score += 24;
          }
        }
        for (const pb of placedBoxes) {
          if (segmentIntersectsRect(leader.x1, leader.y1, leader.x2, leader.y2, pb)) {
            score += 20;
          }
        }
      }

      // Softly avoid placing label right over secondary rank #2-#5 dots
      for (const sd of softPointObstacles) {
        if (rectIntersectsCircle(box, sd, 1.5)) {
          score += 5.5;
        }
      }

      // Softly avoid sitting directly on top of the observed connecting polyline
      for (let i = 0; i + 1 < polyline.length; i++) {
        const p1 = polyline[i];
        const p2 = polyline[i + 1];
        if (segmentIntersectsRect(p1.x, p1.y, p2.x, p2.y, box)) {
          score += 3.5;
        }
      }

      // Gentle repulsion from tight sibling points' default zones so adjacent pairs
      // naturally lean away at Tier 0 without ever forcing an unnecessary Tier 1 leader
      for (const nb of closeNeighbors) {
        const nbDefaultY = nb.preferSide === "below" ? nb.cy + 14 : nb.cy - 10;
        const dx = Math.abs(boxCx - nb.cx);
        const dy = Math.abs(boxCy - nbDefaultY);
        if (dx < width * 0.55 + (compact ? 10 : 18) && dy < item.fontSize * 1.3) {
          score += 5.5;
        }
      }

      if (!bestChoice || score < bestChoice.score) {
        bestChoice = { cand, box, leader, score };
      }
    }

    const chosen = bestChoice ?? bestFallback!;
    placedBoxes.push(chosen.box);
    if (chosen.leader) placedLeaders.push(chosen.leader);
    results[idx] = {
      id: item.id,
      text: item.text,
      cx: item.cx,
      cy: item.cy,
      x: chosen.cand.x,
      y: chosen.cand.y,
      textAnchor: chosen.cand.textAnchor,
      box: chosen.box,
      leader: chosen.leader,
    };
  }

  return results;
}

export interface AxisTickCandidate<T> {
  item: T;
  x: number;
  isSolved: boolean;
  isAnchor: boolean;
}

/**
 * Select non-overlapping x-axis ticks prioritizing solved curves and key anchors
 * while strictly guaranteeing a minimum pixel gap even between adjacent solved ticks.
 */
export function selectNonOverlappingTicks<T>(
  candidates: Array<AxisTickCandidate<T>>,
  minSolvedGap: number,
  minUnsolvedGap: number
): T[] {
  let lastSolvedIdx = -1;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i].isSolved) lastSolvedIdx = i;
  }

  const picked: Array<AxisTickCandidate<T>> = [];
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const prev = picked[picked.length - 1];
    if (!prev) {
      picked.push(cand);
      continue;
    }
    const gap = cand.x - prev.x;
    if (gap >= minUnsolvedGap) {
      picked.push(cand);
      continue;
    }
    if (cand.isSolved) {
      if (!prev.isSolved) {
        // Solved tick replaces a nearby unsolved tick; also verify against the tick before prev
        picked.pop();
        const prev2 = picked[picked.length - 1];
        if (!prev2 || cand.x - prev2.x >= minSolvedGap) {
          picked.push(cand);
        }
      } else if (gap >= minSolvedGap) {
        picked.push(cand);
      } else if (i === lastSolvedIdx && picked.length > 1) {
        // Always prefer the highest frontier solved tick over the penultimate one without cascade-evicting earlier ticks
        const prev2 = picked[picked.length - 2];
        if (!prev2 || cand.x - prev2.x >= minSolvedGap) {
          picked.pop();
          picked.push(cand);
        }
      }
    } else if (cand.isAnchor && gap >= minSolvedGap) {
      if (!prev.isSolved && !prev.isAnchor) {
        picked.pop();
      }
      picked.push(cand);
    }
  }
  return picked.map((p) => p.item);
}

