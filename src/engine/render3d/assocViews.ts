import type { Point } from "../geometry/vec";
import type { BlockDefinition } from "../scene/block";
import type { Drawing } from "../scene/drawing";
import {
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  solidFacesOf,
  type Entity,
  type SolidEntity,
  type SurfaceEntity,
} from "../scene/entity";
import type { Layer } from "../scene/layer";
import type { Point3 } from "../scene/solid";
import { surfaceWorldTriangles } from "../scene/surface";
import { flatshot, viewFrame, type FlatEdge } from "./flatshot";
import type { ViewAngles } from "./views";

export interface AssocViewSpec {
  readonly kind: "base" | "section" | "detail";
  readonly view: ViewAngles;
  readonly scale: number;
  readonly curvedHlr?: boolean;
  readonly sectionPlane?: { readonly normal: Point3; readonly offset: number };
  readonly detail?: { readonly center: Point; readonly radius: number };
}

export type HlrPrimitive =
  | { readonly kind: "line"; readonly a: Point; readonly b: Point }
  | {
      readonly kind: "arc";
      readonly center: Point;
      readonly radius: number;
      readonly startAngle: number;
      readonly endAngle: number;
    }
  | { readonly kind: "circle"; readonly center: Point; readonly radius: number };

const VISIBLE_LAYER = "FLATSHOT";
const HIDDEN_LAYER = "FLATSHOT-HIDDEN";
const SECTION_LAYER = "SECTION-CUT";
const DETAIL_BORDER_LAYER = "DETAIL-BORDER";
const PROJECTION_TOL = 0.005;

function viewLayer(id: string, linetype: string, lineweight = 0.25): Layer {
  return {
    id,
    name: id,
    color: id === SECTION_LAYER ? "#ff8844" : "#d8dce3",
    lineweight,
    linetype,
    on: true,
    frozen: false,
    locked: false,
    plot: true,
  };
}

function circumcircle(
  p1: Point,
  p2: Point,
  p3: Point,
): { center: Point; radius: number } | null {
  const ax = p1.x;
  const ay = p1.y;
  const bx = p2.x;
  const by = p2.y;
  const cx = p3.x;
  const cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(r) || r <= 1e-3 || r >= 1e6) return null;
  return { center: { x: ux, y: uy }, radius: r };
}

/**
 * Reconstruct exact analytical `Circle` and `Arc` primitives from tessellated HLR
 * polylines where chains lie within `tol` of a true circle with consistent turning.
 */
export function fitCurvedHlrEdges(
  edges: readonly FlatEdge[],
  tol = 1e-2,
): HlrPrimitive[] {
  if (edges.length === 0) return [];
  const key = (p: Point) => [Math.round(p.x * 1e4), Math.round(p.y * 1e4)].join(",");

  interface Seg {
    readonly a: Point;
    readonly b: Point;
    used: boolean;
  }
  const seenSegs = new Set<string>();
  const segs: Seg[] = [];
  for (const e of edges) {
    const ka = key(e.a);
    const kb = key(e.b);
    if (ka === kb) continue;
    const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (seenSegs.has(ek)) continue;
    seenSegs.add(ek);
    segs.push({ a: e.a, b: e.b, used: false });
  }
  if (segs.length === 0) return [];
  const adj = new Map<string, number[]>();
  const addAdj = (k: string, idx: number) => {
    const arr = adj.get(k);
    if (arr) arr.push(idx);
    else adj.set(k, [idx]);
  };
  for (let i = 0; i < segs.length; i++) {
    addAdj(key(segs[i]!.a), i);
    addAdj(key(segs[i]!.b), i);
  }

  const nextStep = (curPt: Point, prevDir: Point | null): { idx: number; nextPt: Point } | null => {
    const k = key(curPt);
    const list = adj.get(k) ?? [];
    const unused = list.filter((i) => !segs[i]!.used);
    if (unused.length === 0) return null;
    if (prevDir && list.length > 2) return null; // Stop at junction vertices

    for (const idx of unused) {
      const s = segs[idx]!;
      const sameA = key(s.a) === k;
      const nxt = sameA ? s.b : s.a;
      const dx = nxt.x - curPt.x;
      const dy = nxt.y - curPt.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      if (prevDir) {
        const dot = (dx / len) * prevDir.x + (dy / len) * prevDir.y;
        if (dot < Math.SQRT1_2) continue; // > 45 deg corner ends smooth curve chain
      }
      return { idx, nextPt: nxt };
    }
    return null;
  };

  const out: HlrPrimitive[] = [];
  for (let i = 0; i < segs.length; i++) {
    if (segs[i]!.used) continue;
    segs[i]!.used = true;
    const pts: Point[] = [segs[i]!.a, segs[i]!.b];

    // Extend forward
    for (;;) {
      const n = pts.length;
      const dx = pts[n - 1]!.x - pts[n - 2]!.x;
      const dy = pts[n - 1]!.y - pts[n - 2]!.y;
      const len = Math.hypot(dx, dy) || 1;
      const step = nextStep(pts[n - 1]!, { x: dx / len, y: dy / len });
      if (!step) break;
      segs[step.idx]!.used = true;
      pts.push(step.nextPt);
      if (key(step.nextPt) === key(pts[0]!)) break;
    }

    // Extend backward if still open
    const isClosedInit = key(pts[0]!) === key(pts[pts.length - 1]!);
    if (!isClosedInit) {
      for (;;) {
        const dx = pts[0]!.x - pts[1]!.x;
        const dy = pts[0]!.y - pts[1]!.y;
        const len = Math.hypot(dx, dy) || 1;
        const step = nextStep(pts[0]!, { x: dx / len, y: dy / len });
        if (!step) break;
        segs[step.idx]!.used = true;
        pts.unshift(step.nextPt);
        if (key(step.nextPt) === key(pts[pts.length - 1]!)) break;
      }
    }

    const closed = pts.length >= 6 && key(pts[0]!) === key(pts[pts.length - 1]!);
    const uniquePts = closed ? pts.slice(0, -1) : pts;

    let fitted = false;
    if (uniquePts.length >= 5) {
      const p1 = uniquePts[0]!;
      const p2 = closed
        ? uniquePts[Math.floor(uniquePts.length / 3)]!
        : uniquePts[Math.floor(uniquePts.length / 2)]!;
      const p3 = closed
        ? uniquePts[Math.floor((2 * uniquePts.length) / 3)]!
        : uniquePts[uniquePts.length - 1]!;

      const cc = circumcircle(p1, p2, p3);
      if (cc) {
        const maxRadialErr = Math.max(
          ...uniquePts.map((p) => Math.abs(Math.hypot(p.x - cc.center.x, p.y - cc.center.y) - cc.radius)),
        );
        // Reject straight-ish long chords masquerading as giant circles
        let maxSegErr = 0;
        for (let k = 0; k + 1 < pts.length; k++) {
          const mid = { x: 0.5 * (pts[k]!.x + pts[k + 1]!.x), y: 0.5 * (pts[k]!.y + pts[k + 1]!.y) };
          maxSegErr = Math.max(
            maxSegErr,
            Math.abs(Math.hypot(mid.x - cc.center.x, mid.y - cc.center.y) - cc.radius),
          );
        }
        // Check consistent monotonic angular sweep
        let posTurns = 0;
        let negTurns = 0;
        for (let k = 0; k + 1 < pts.length; k++) {
          const a0 = pts[k]!;
          const a1 = pts[k + 1]!;
          const cross =
            (a0.x - cc.center.x) * (a1.y - cc.center.y) -
            (a0.y - cc.center.y) * (a1.x - cc.center.x);
          if (cross > 0) posTurns++;
          else if (cross < 0) negTurns++;
        }
        const monotonic = (posTurns > 0 && negTurns === 0) || (negTurns > 0 && posTurns === 0);

        const segTol = Math.max(tol * 2, cc.radius * 0.025);
        if (maxRadialErr <= tol && maxSegErr <= segTol && monotonic) {
          if (closed) {
            out.push({ kind: "circle", center: cc.center, radius: cc.radius });
            fitted = true;
          } else {
            const ccw = posTurns > 0;
            const angStart = Math.atan2(
              (ccw ? p1.y : pts[pts.length - 1]!.y) - cc.center.y,
              (ccw ? p1.x : pts[pts.length - 1]!.x) - cc.center.x,
            );
            const angEnd = Math.atan2(
              (ccw ? pts[pts.length - 1]!.y : p1.y) - cc.center.y,
              (ccw ? pts[pts.length - 1]!.x : p1.x) - cc.center.x,
            );
            out.push({
              kind: "arc",
              center: cc.center,
              radius: cc.radius,
              startAngle: angStart,
              endAngle: angEnd,
            });
            fitted = true;
          }
        }
      }
    }

    if (!fitted) {
      for (let k = 0; k + 1 < pts.length; k++) {
        out.push({ kind: "line", a: pts[k]!, b: pts[k + 1]! });
      }
    }
  }

  return out;
}

/** Analytically clip 2D HLR edges to the interior of circle `(center, radius)`. */
export function clipHlrToCircle(
  edges: readonly FlatEdge[],
  center: Point,
  radius: number,
): FlatEdge[] {
  if (!(radius > 0)) return [];
  const r2 = radius * radius;
  const out: FlatEdge[] = [];
  for (const e of edges) {
    const ax = e.a.x - center.x;
    const ay = e.a.y - center.y;
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const A = dx * dx + dy * dy;
    if (A < 1e-12) continue;
    const B = 2 * (ax * dx + ay * dy);
    const C = ax * ax + ay * ay - r2;
    const disc = B * B - 4 * A * C;
    if (disc <= 0) {
      if (C < 0) out.push(e);
      continue;
    }
    const sq = Math.sqrt(disc);
    const t0 = Math.max(0, (-B - sq) / (2 * A));
    const t1 = Math.min(1, (-B + sq) / (2 * A));
    if (t1 - t0 > 1e-6) {
      out.push({
        a: { x: e.a.x + dx * t0, y: e.a.y + dy * t0 },
        b: { x: e.a.x + dx * t1, y: e.a.y + dy * t1 },
      });
    }
  }
  return out;
}

/**
 * Slice solid meshes with an arbitrary 3D plane (`normal · p = offset`) and return
 * closed 2D loops in the section plane's canonical frame.
 */
export function sectionSolidsByPlane(
  solids: readonly SolidEntity[],
  plane: { readonly normal: Point3; readonly offset: number },
): Point[][] {
  const len = Math.hypot(plane.normal.x, plane.normal.y, plane.normal.z) || 1;
  const n = { x: plane.normal.x / len, y: plane.normal.y / len, z: plane.normal.z / len };
  const worldUp = Math.abs(n.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  const rightRaw = {
    x: worldUp.y * n.z - worldUp.z * n.y,
    y: worldUp.z * n.x - worldUp.x * n.z,
    z: worldUp.x * n.y - worldUp.y * n.x,
  };
  const rLen = Math.hypot(rightRaw.x, rightRaw.y, rightRaw.z) || 1;
  const right = { x: rightRaw.x / rLen, y: rightRaw.y / rLen, z: rightRaw.z / rLen };
  const up = {
    x: n.y * right.z - n.z * right.y,
    y: n.z * right.x - n.x * right.z,
    z: n.x * right.y - n.y * right.x,
  };

  const to2d = (p: Point3): Point => ({
    x: p.x * right.x + p.y * right.y + p.z * right.z,
    y: p.x * up.x + p.y * up.y + p.z * up.z,
  });

  const segments: [Point, Point][] = [];
  for (const s of solids) {
    for (const face of solidFacesOf(s, PROJECTION_TOL)) {
      if (face.length < 3) continue;
      for (let i = 1; i + 1 < face.length; i++) {
        const tri = [face[0]!, face[i]!, face[i + 1]!] as const;
        const dists = tri.map((p) => p.x * n.x + p.y * n.y + p.z * n.z - plane.offset);
        const hits: Point3[] = [];
        for (let k = 0; k < 3; k++) {
          const kn = (k + 1) % 3;
          const d0 = dists[k]!;
          const d1 = dists[kn]!;
          if ((d0 > 1e-7 && d1 < -1e-7) || (d0 < -1e-7 && d1 > 1e-7)) {
            const t = d0 / (d0 - d1);
            const p0 = tri[k]!;
            const p1 = tri[kn]!;
            hits.push({
              x: p0.x + (p1.x - p0.x) * t,
              y: p0.y + (p1.y - p0.y) * t,
              z: p0.z + (p1.z - p0.z) * t,
            });
          } else if (Math.abs(d0) <= 1e-7 && Math.abs(d1) > 1e-7) {
            hits.push(tri[k]!);
          }
        }
        if (hits.length >= 2) {
          const a = to2d(hits[0]!);
          const b = to2d(hits[1]!);
          if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) {
            segments.push([a, b]);
          }
        }
      }
    }
  }

  // Chain segments into polylines
  const ptKey = (p: Point) => [Math.round(p.x * 1e4), Math.round(p.y * 1e4)].join(",");
  const used = new Array<boolean>(segments.length).fill(false);
  const loops: Point[][] = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const loop: Point[] = [segments[i]![0], segments[i]![1]];
    let grew = true;
    while (grew) {
      grew = false;
      const tailKey = ptKey(loop[loop.length - 1]!);
      if (loop.length >= 3 && tailKey === ptKey(loop[0]!)) break;
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const [a, b] = segments[j]!;
        if (ptKey(a) === tailKey) {
          used[j] = true;
          loop.push(b);
          grew = true;
          break;
        }
        if (ptKey(b) === tailKey) {
          used[j] = true;
          loop.push(a);
          grew = true;
          break;
        }
      }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

function primitivesToEntities(
  primitives: readonly HlrPrimitive[],
  nextId: () => string,
  layerId: string,
  scale: number,
  offset: Point,
): Entity[] {
  const s = (p: Point): Point => ({
    x: (p.x - offset.x) * scale,
    y: (p.y - offset.y) * scale,
  });
  return primitives.map((pr) => {
    if (pr.kind === "circle") {
      return makeCircle(nextId(), s(pr.center), pr.radius * scale, layerId);
    }
    if (pr.kind === "arc") {
      return makeArc(
        nextId(),
        {
          center: s(pr.center),
          radius: pr.radius * scale,
          startAngle: pr.startAngle,
          endAngle: pr.endAngle,
        },
        layerId,
      );
    }
    return makeLine(nextId(), s(pr.a), s(pr.b), layerId);
  });
}

function collectVisibleBodies(drawing: Drawing): {
  solids: SolidEntity[];
  bodies: Point3[][][];
} {
  const solids: SolidEntity[] = [];
  const bodies: Point3[][][] = [];
  for (const e of drawing.modelSpace().all()) {
    if (!drawing.visible(e)) continue;
    if (e.type === "solid" && !e.consumedBy) {
      solids.push(e);
      bodies.push(solidFacesOf(e, PROJECTION_TOL));
    } else if (e.type === "surface") {
      bodies.push(surfaceWorldTriangles(e as SurfaceEntity));
    }
  }
  return { solids, bodies };
}

/** Generate 2D linework/arc/circle entities for an associative 2D view block definition. */
export function generateAssocViewEntities(
  drawing: Drawing,
  spec: AssocViewSpec,
  nextId: () => string,
): { entities: Entity[]; basePoint: Point } {
  const { solids, bodies } = collectVisibleBodies(drawing);
  if (bodies.length === 0) {
    return { entities: [], basePoint: { x: 0, y: 0 } };
  }

  drawing.addLayer(viewLayer(VISIBLE_LAYER, "Continuous"));
  drawing.addLayer(viewLayer(HIDDEN_LAYER, "Hidden"));

  const useCurved = spec.curvedHlr !== false;
  const emitEdgeSet = (
    edges: readonly FlatEdge[],
    layerId: string,
    offset: Point,
  ): Entity[] => {
    if (edges.length === 0) return [];
    const primitives: HlrPrimitive[] = useCurved
      ? fitCurvedHlrEdges(edges)
      : edges.map((e) => ({ kind: "line", a: e.a, b: e.b }));
    return primitivesToEntities(primitives, nextId, layerId, spec.scale, offset);
  };

  if (spec.kind === "section") {
    drawing.addLayer(viewLayer(SECTION_LAYER, "Continuous", 0.5));
    const plane = spec.sectionPlane ?? { normal: { x: 0, y: 0, z: 1 }, offset: 0 };
    const cutLoops = sectionSolidsByPlane(solids, plane);
    const out: Entity[] = cutLoops.map((loop) =>
      makePolyline(
        nextId(),
        loop.map((p) => ({ x: p.x * spec.scale, y: p.y * spec.scale, bulge: 0 })),
        true,
        SECTION_LAYER,
      ),
    );
    return { entities: out, basePoint: computeBoundsCentre(out) };
  }

  if (spec.kind === "detail" && spec.detail) {
    drawing.addLayer(viewLayer(DETAIL_BORDER_LAYER, "Continuous", 0.35));
    const shot = flatshot(bodies, spec.view);
    const visClipped = clipHlrToCircle(shot.visible, spec.detail.center, spec.detail.radius);
    const hidClipped = clipHlrToCircle(shot.hidden, spec.detail.center, spec.detail.radius);
    const out: Entity[] = [
      ...emitEdgeSet(visClipped, VISIBLE_LAYER, spec.detail.center),
      ...emitEdgeSet(hidClipped, HIDDEN_LAYER, spec.detail.center),
      makeCircle(nextId(), { x: 0, y: 0 }, spec.detail.radius * spec.scale, DETAIL_BORDER_LAYER),
    ];
    return { entities: out, basePoint: { x: 0, y: 0 } };
  }

  // Base / Orthographic / Isometric view
  const shot = flatshot(bodies, spec.view);
  const out: Entity[] = [
    ...emitEdgeSet(shot.visible, VISIBLE_LAYER, { x: 0, y: 0 }),
    ...emitEdgeSet(shot.hidden, HIDDEN_LAYER, { x: 0, y: 0 }),
  ];
  return { entities: out, basePoint: computeBoundsCentre(out) };
}

function computeBoundsCentre(entities: readonly Entity[]): Point {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const bump = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const e of entities) {
    if (e.type === "line") {
      bump(e.a.x, e.a.y);
      bump(e.b.x, e.b.y);
    } else if (e.type === "circle" || e.type === "arc") {
      bump(e.center.x - e.radius, e.center.y - e.radius);
      bump(e.center.x + e.radius, e.center.y + e.radius);
    } else if (e.type === "polyline") {
      for (const v of e.vertices) bump(v.x, v.y);
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

let autoUpdateAssocViewsEnabled = true;

/** Whether model edits automatically regenerate associative 2D projection/section/detail views. */
export function isAutoUpdateAssocViewsEnabled(): boolean {
  return autoUpdateAssocViewsEnabled;
}

/** Enable or pause automatic associative view regeneration on model changes. */
export function setAutoUpdateAssocViewsEnabled(on: boolean): void {
  autoUpdateAssocViewsEnabled = on;
}

/**
 * Re-generate every `BlockDefinition` marked with `assocView` from the current
 * 3D solids and surfaces in `drawing`. Returns the count of refreshed view blocks.
 */
export function refreshAssocViews(drawing: Drawing): number {
  const assocDefs: BlockDefinition[] = drawing.blocks().filter((b) => b.assocView !== undefined);
  if (assocDefs.length === 0) return 0;

  let refreshed = 0;
  for (const def of assocDefs) {
    if (!def.assocView) continue;
    const { entities } = generateAssocViewEntities(drawing, def.assocView, () => drawing.nextId());
    drawing.setBlock({
      ...def,
      entities,
    });
    refreshed++;
  }
  return refreshed;
}

/** Helper to compute view normal for a cutting plane given `ViewAngles` (unused directly outside). */
export function viewNormalOf(view: ViewAngles): Point3 {
  return viewFrame(view).toward;
}
