import { add, dist, scale, sub, type Point } from "../geometry/vec";
import type { PolyVertex } from "../scene/entity";
import type { CutPath } from "./profileExport";

const norm = (v: Point): Point => {
  const len = Math.hypot(v.x, v.y);
  return len > 1e-12 ? { x: v.x / len, y: v.y / len } : { x: 0, y: 0 };
};
const perpLeft = (v: Point): Point => ({ x: -v.y, y: v.x });

export interface TabSpan {
  readonly pathIndex: number;
  readonly startDist: number;
  readonly endDist: number;
  readonly mid: Point;
}

export interface HoldingTabsResult {
  readonly paths: CutPath[];
  readonly tabCount: number;
  readonly tabs: readonly TabSpan[];
}

export interface HoldingTabsOptions {
  /** Number of holding tabs per contour (`<= 0` leaves paths unchanged). */
  readonly count: number;
  /** Tab bridge width in drawing units (`<= 0` leaves paths unchanged). */
  readonly width: number;
  /** True (default) adds tabs only to outer `"part"` contours, skipping `"hole"` and `"open"`. */
  readonly outerOnly?: boolean;
  /** Optional normalized `[0, 1)` perimeter fractions placing tabs manually instead of uniform spacing. */
  readonly customFractions?: readonly number[];
}

interface SegSpan {
  readonly a: PolyVertex;
  readonly b: PolyVertex;
  readonly length: number;
  readonly cumStart: number;
  readonly cumEnd: number;
}

function segmentArcLength(a: Point, b: Point, bulge: number): number {
  const chord = dist(a, b);
  if (chord <= 1e-12 || Math.abs(bulge) <= 1e-9) return chord;
  const theta = 4 * Math.atan(Math.abs(bulge));
  const half = theta / 2;
  const sinHalf = Math.sin(half);
  if (Math.abs(sinHalf) <= 1e-12) return chord;
  const r = chord / (2 * sinHalf);
  return r * theta;
}

function interpolateOnSeg(seg: SegSpan, s: number): { pt: Point; bulgeTail: number; bulgeHead: number } {
  const t = seg.length <= 1e-12 ? 0 : Math.max(0, Math.min(1, (s - seg.cumStart) / seg.length));
  if (Math.abs(seg.a.bulge) <= 1e-9) {
    return {
      pt: {
        x: seg.a.x + (seg.b.x - seg.a.x) * t,
        y: seg.a.y + (seg.b.y - seg.a.y) * t,
      },
      bulgeTail: 0,
      bulgeHead: 0,
    };
  }
  // Split circular arc cleanly into two sub-bulges matching sub-angles t*theta and (1-t)*theta.
  const theta = 4 * Math.atan(seg.a.bulge);
  const halfAngleA = (t * theta) / 4;
  const halfAngleB = ((1 - t) * theta) / 4;
  const chord = dist(seg.a, seg.b);
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  const r = chord / (2 * sinHalf);
  const midChord = sub(seg.b, seg.a);
  const dir = norm(midChord);
  const left = perpLeft(dir);
  const sign = theta >= 0 ? 1 : -1;
  const sagittaCenterDist = r * Math.cos(Math.abs(theta) / 2);
  const center = add(
    scale(add(seg.a, seg.b), 0.5),
    scale(left, sign * sagittaCenterDist),
  );
  const a0 = Math.atan2(seg.a.y - center.y, seg.a.x - center.x);
  const ang = a0 + t * theta;
  return {
    pt: {
      x: center.x + r * Math.cos(ang),
      y: center.y + r * Math.sin(ang),
    },
    bulgeTail: Math.tan(halfAngleA),
    bulgeHead: Math.tan(halfAngleB),
  };
}

function measureSegments(path: CutPath): { segs: SegSpan[]; perimeter: number } {
  const vs = path.vertices;
  const segCount = path.closed ? vs.length : Math.max(0, vs.length - 1);
  const segs: SegSpan[] = [];
  let cum = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i]!;
    const b = vs[(i + 1) % vs.length]!;
    const length = segmentArcLength(a, b, a.bulge);
    segs.push({ a, b, length, cumStart: cum, cumEnd: cum + length });
    cum += length;
  }
  return { segs, perimeter: cum };
}

function samplePointAt(segs: readonly SegSpan[], distAt: number): Point {
  for (const s of segs) {
    if (distAt <= s.cumEnd + 1e-9 || s === segs[segs.length - 1]) {
      return interpolateOnSeg(s, distAt).pt;
    }
  }
  return segs[0]?.a ?? { x: 0, y: 0 };
}

function extractArcSubpath(
  base: CutPath,
  segs: readonly SegSpan[],
  fromDist: number,
  toDist: number,
): CutPath {
  const pts: PolyVertex[] = [];
  const start = findAt(segs, fromDist);
  const end = findAt(segs, toDist);
  if (start.segIndex === end.segIndex) {
    const seg = segs[start.segIndex]!;
    const pA = interpolateOnSeg(seg, fromDist);
    const pB = interpolateOnSeg(seg, toDist);
    // Remaining bulge between fromDist and toDist.
    const ratio = seg.length > 1e-12 ? (toDist - fromDist) / seg.length : 0;
    const subBulge =
      Math.abs(seg.a.bulge) <= 1e-9 ? 0 : Math.tan((4 * Math.atan(seg.a.bulge) * ratio) / 4);
    pts.push({ x: pA.pt.x, y: pA.pt.y, bulge: subBulge });
    pts.push({ x: pB.pt.x, y: pB.pt.y, bulge: 0 });
  } else {
    const first = segs[start.segIndex]!;
    const pA = interpolateOnSeg(first, fromDist);
    pts.push({ x: pA.pt.x, y: pA.pt.y, bulge: pA.bulgeHead });
    for (let i = start.segIndex + 1; i < end.segIndex; i++) {
      const s = segs[i]!;
      pts.push({ x: s.a.x, y: s.a.y, bulge: s.a.bulge });
    }
    const last = segs[end.segIndex]!;
    const pB = interpolateOnSeg(last, toDist);
    pts.push({ x: last.a.x, y: last.a.y, bulge: pB.bulgeTail });
    pts.push({ x: pB.pt.x, y: pB.pt.y, bulge: 0 });
  }
  return {
    ...base,
    closed: false,
    role: base.role,
    vertices: pts,
    at: { x: pts[0]!.x, y: pts[0]!.y },
  };
}

function findAt(segs: readonly SegSpan[], d: number): { segIndex: number } {
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i]!.cumEnd + 1e-9) return { segIndex: i };
  }
  return { segIndex: Math.max(0, segs.length - 1) };
}

/**
 * Place evenly distributed holding tabs along closed contours. Returns both
 * micro-bridged open cut segments and exact `TabSpan` intervals so CNC G-code
 * writers can execute clean Z-hop bridges while laser/DXF paths keep physical gaps.
 */
export function applyHoldingTabs(
  paths: readonly CutPath[],
  opts: HoldingTabsOptions,
): HoldingTabsResult {
  const count = Math.floor(opts.count);
  const width = opts.width;
  const outerOnly = opts.outerOnly ?? true;
  const hasCustom = Boolean(opts.customFractions && opts.customFractions.length > 0);
  if ((!hasCustom && count <= 0) || !Number.isFinite(width) || width <= 0) {
    return { paths: [...paths], tabCount: 0, tabs: [] };
  }

  const out: CutPath[] = [];
  const tabs: TabSpan[] = [];

  for (let pathIndex = 0; pathIndex < paths.length; pathIndex++) {
    const path = paths[pathIndex]!;
    if (!path.closed || (outerOnly && path.role !== "part")) {
      out.push(path);
      continue;
    }
    const { segs, perimeter } = measureSegments(path);
    const custom = opts.customFractions?.filter((f) => Number.isFinite(f)).map((f) => ((f % 1) + 1) % 1).sort((a, b) => a - b);
    const useCustom = custom && custom.length > 0;
    const effCount = useCustom ? custom.length : count;
    if (segs.length === 0 || perimeter <= width * effCount * 1.15) {
      out.push(path);
      continue;
    }

    const step = perimeter / effCount;
    const halfW = width / 2;
    const intervals: { start: number; end: number }[] = [];
    for (let k = 0; k < effCount; k++) {
      const center = useCustom ? custom[k]! * perimeter : (k + 0.5) * step;
      const start = Math.max(0, center - halfW);
      const end = Math.min(perimeter, center + halfW);
      if (end - start <= 1e-6) continue;
      intervals.push({ start, end });
      tabs.push({
        pathIndex,
        startDist: start,
        endDist: end,
        mid: samplePointAt(segs, center),
      });
    }
    if (intervals.length === 0) {
      out.push(path);
      continue;
    }

    // Cut segments between consecutive holding tabs.
    let cursor = intervals[0]!.end;
    for (let k = 1; k < intervals.length; k++) {
      const nextStart = intervals[k]!.start;
      if (nextStart - cursor > 1e-6) {
        out.push(extractArcSubpath(path, segs, cursor, nextStart));
      }
      cursor = intervals[k]!.end;
    }
    // Wrap tail from last tab end around perimeter to first tab start.
    const wrapTailLen = perimeter - cursor;
    const wrapHeadLen = intervals[0]!.start;
    if (wrapTailLen > 1e-6 && wrapHeadLen > 1e-6) {
      const tailSeg = extractArcSubpath(path, segs, cursor, perimeter);
      const headSeg = extractArcSubpath(path, segs, 0, wrapHeadLen);
      const merged: PolyVertex[] = [
        ...tailSeg.vertices.slice(0, -1),
        ...headSeg.vertices,
      ];
      out.push({
        ...path,
        closed: false,
        vertices: merged,
        at: { x: merged[0]!.x, y: merged[0]!.y },
      });
    } else if (wrapTailLen > 1e-6) {
      out.push(extractArcSubpath(path, segs, cursor, perimeter));
    } else if (wrapHeadLen > 1e-6) {
      out.push(extractArcSubpath(path, segs, 0, wrapHeadLen));
    }
  }

  return { paths: out, tabCount: tabs.length, tabs };
}

/**
 * Compute a safe entry lead-in point (`entry` -> `start`) perpendicular/angled to
 * the first span of `path`. Outer parts enter from the outside (right of CCW) and
 * inner holes enter from the inside (right of CW).
 */
export function computeLeadIn(
  path: CutPath,
  opts: { length: number; angleDeg?: number },
): { entry: Point; start: Point } | null {
  if (path.vertices.length < 2 || !Number.isFinite(opts.length) || opts.length <= 0) return null;
  const start = { x: path.vertices[0]!.x, y: path.vertices[0]!.y };
  const next = path.vertices[1]!;
  const tangent = norm(sub(next, start));
  if (Math.hypot(tangent.x, tangent.y) < 1e-9) return null;
  // Normal toward waste side: parts are CCW (waste on right = -perpLeft), holes CW (waste on right = -perpLeft too!).
  const intoWaste = scale(perpLeft(tangent), -1);
  const rad = ((opts.angleDeg ?? 90) * Math.PI) / 180;
  const normalScale = Math.sin(rad);
  const backScale = Math.cos(rad);
  const dir = norm({
    x: intoWaste.x * normalScale - tangent.x * backScale,
    y: intoWaste.y * normalScale - tangent.y * backScale,
  });
  return {
    entry: add(start, scale(dir, opts.length)),
    start,
  };
}

/**
 * Shift the seam / lead-in start point of a closed contour to normalized perimeter fraction `[0, 1)`.
 */
export function rotateContourStart(path: CutPath, startFraction: number): CutPath {
  if (!path.closed || path.vertices.length < 2 || !Number.isFinite(startFraction)) return path;
  const frac = ((startFraction % 1) + 1) % 1;
  if (frac <= 1e-6 || frac >= 1 - 1e-6) return path;
  const { segs, perimeter } = measureSegments(path);
  if (segs.length === 0 || perimeter <= 1e-9) return path;
  const splitAt = frac * perimeter;
  const tail = extractArcSubpath(path, segs, splitAt, perimeter);
  const head = extractArcSubpath(path, segs, 0, splitAt);
  const rotated: PolyVertex[] = [
    ...tail.vertices.slice(0, -1),
    ...head.vertices.slice(0, -1),
  ];
  if (rotated.length < 2) return path;
  return {
    ...path,
    closed: true,
    vertices: rotated,
    at: { x: rotated[0]!.x, y: rotated[0]!.y },
  };
}
