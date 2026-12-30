import { toLocal } from "../scene/solid";
import { DETACHED_PROFILE } from "../geometry/transform";
import { profileBase, profileLoop } from "../scene/profile";
import { pt, type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import type { LoftSection } from "../scene/solid";
import type { Refusal } from "./nodeGraph";
import type { NodeType } from "./nodeTypes";
import { itemAt, matchLengths, value } from "./values";

const fail = (key: Refusal["key"], params?: Record<string, string>): { refusal: Refusal } => ({
  refusal: params ? { key, params } : { key },
});

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

function rotatePoint(p: Point, center: Point, rad: number): Point {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return pt(center.x + dx * cos - dy * sin, center.y + dx * sin + dy * cos);
}

/** Extract an open or closed polyline vertex path from a curve entity. */
function curvePathPoints(e: Entity): Point[] | null {
  if (e.type === "line") return [pt(e.a.x, e.a.y), pt(e.b.x, e.b.y)];
  if (e.type === "polyline" && e.vertices.length >= 2) {
    const pts = e.vertices.map((v) => pt(v.x, v.y));
    if (e.closed) pts.push(pts[0]!);
    return pts;
  }
  return profileLoop(e);
}

/** Build a closed footprint polygon offset ±halfThick around an open/closed 2D path. */
function offsetPathStrip(path: readonly Point[], halfThick: number): Point[] | null {
  if (path.length < 2 || halfThick <= 0) return null;
  const left: Point[] = [];
  const right: Point[] = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const prev = path[Math.max(0, i - 1)]!;
    const next = path[Math.min(path.length - 1, i + 1)]!;
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;
    left.push(pt(p.x + nx * halfThick, p.y + ny * halfThick));
    right.push(pt(p.x - nx * halfThick, p.y - ny * halfThick));
  }
  if (left.length < 2) return null;
  return [...left, ...right.reverse()];
}

/**
 * Eleven computational architecture and BIM-bridge node types for `NodeGraph`:
 * `remap`, `attractor`, `subdividePanel`, `twist`, `bimWallFromCurve`,
 * `bimFloorFromCurve`, `bimColumnFromPoint`, `bimBeamFromCurve`,
 * `bimRoofFromCurve`, `bimCurtainWallFromCurve`, and `bimRoomFromCurve`.
 * Pure, synchronous, and zero `src/bim/` imports.
 */
export const ARCH_NODE_TYPES: readonly NodeType[] = [
  {
    type: "remap",
    inputs: [num("value"), num("inMin"), num("inMax"), num("outMin"), num("outMax")],
    outputs: [num("value")],
    params: { inMin: 0, inMax: 1, outMin: 0, outMax: 100, clamp: false },
    run: ({ inputs, params }) => {
      const vals = inputs.value ?? value("number", []);
      const inMinArr = inputs.inMin;
      const inMaxArr = inputs.inMax;
      const outMinArr = inputs.outMin;
      const outMaxArr = inputs.outMax;
      const clamp = Boolean(params.clamp);

      const wired = [vals];
      if (inMinArr && inMinArr.items.length > 0) wired.push(inMinArr);
      if (inMaxArr && inMaxArr.items.length > 0) wired.push(inMaxArr);
      if (outMinArr && outMinArr.items.length > 0) wired.push(outMinArr);
      if (outMaxArr && outMaxArr.items.length > 0) wired.push(outMaxArr);
      const m = matchLengths(wired);

      const out: number[] = [];
      for (let i = 0; i < m.count; i++) {
        const v = Number(itemAt(vals, i));
        const a0 = inMinArr?.items.length ? Number(itemAt(inMinArr, i)) : Number(params.inMin ?? 0);
        const a1 = inMaxArr?.items.length ? Number(itemAt(inMaxArr, i)) : Number(params.inMax ?? 1);
        const b0 = outMinArr?.items.length ? Number(itemAt(outMinArr, i)) : Number(params.outMin ?? 0);
        const b1 = outMaxArr?.items.length ? Number(itemAt(outMaxArr, i)) : Number(params.outMax ?? 100);
        const span = a1 - a0;
        let t = Math.abs(span) < 1e-12 ? 0 : (v - a0) / span;
        if (clamp) t = Math.max(0, Math.min(1, t));
        out.push(b0 + t * (b1 - b0));
      }
      return { outputs: { value: value("number", out) }, truncated: m.truncated };
    },
  },
  {
    type: "attractor",
    inputs: [point("point"), point("target")],
    outputs: [num("value"), num("distance")],
    params: { minDist: 0, maxDist: 1000, minVal: 0.1, maxVal: 1, falloff: 1 },
    run: ({ inputs, params }) => {
      const pts = (inputs.point?.items ?? []) as Point[];
      const targets = (inputs.target?.items ?? []) as Point[];
      if (pts.length === 0 || targets.length === 0) {
        return {
          outputs: { value: value("number", []), distance: value("number", []) },
          truncated: false,
        };
      }
      const minDist = Number(params.minDist ?? 0);
      const maxDist = Math.max(minDist + 1e-6, Number(params.maxDist ?? 1000));
      const minVal = Number(params.minVal ?? 0.1);
      const maxVal = Number(params.maxVal ?? 1);
      const falloff = Math.max(0.05, Number(params.falloff ?? 1));

      const vals: number[] = [];
      const dists: number[] = [];
      for (const p of pts) {
        let best = Infinity;
        for (const t of targets) {
          const d = Math.hypot(p.x - t.x, p.y - t.y);
          if (d < best) best = d;
        }
        const norm = Math.max(0, Math.min(1, (best - minDist) / (maxDist - minDist)));
        const shaped = Math.pow(1 - norm, falloff);
        dists.push(best);
        vals.push(minVal + shaped * (maxVal - minVal));
      }
      return {
        outputs: { value: value("number", vals), distance: value("number", dists) },
        truncated: false,
      };
    },
  },
  {
    type: "subdividePanel",
    inputs: [point("corner")],
    outputs: [curve("curve"), point("center")],
    params: { width: 4000, height: 3000, cols: 4, rows: 3, gap: 25 },
    run: ({ inputs, params, nextId, layerId }) => {
      const corners = (inputs.corner?.items ?? []) as Point[];
      if (corners.length === 0) {
        return {
          outputs: { curve: value("curve", []), center: value("point", []) },
          truncated: false,
        };
      }
      const origin = corners[0];
      const totalW = Math.max(10, Number(params.width ?? 4000));
      const totalH = Math.max(10, Number(params.height ?? 3000));
      const cols = Math.max(1, Math.min(40, Math.round(Number(params.cols ?? 4))));
      const rows = Math.max(1, Math.min(40, Math.round(Number(params.rows ?? 3))));
      const gap = Math.max(0, Number(params.gap ?? 25));

      const cellW = (totalW - gap * (cols - 1)) / cols;
      const cellH = (totalH - gap * (rows - 1)) / rows;
      const curves: PolylineEntity[] = [];
      const centers: Point[] = [];
      if (cellW <= 0 || cellH <= 0) {
        return {
          outputs: { curve: value("curve", []), center: value("point", []) },
          truncated: false,
        };
      }
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x0 = origin.x + c * (cellW + gap);
          const y0 = origin.y + r * (cellH + gap);
          const x1 = x0 + cellW;
          const y1 = y0 + cellH;
          curves.push({
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            closed: true,
            vertices: [
              { x: x0, y: y0, bulge: 0 },
              { x: x1, y: y0, bulge: 0 },
              { x: x1, y: y1, bulge: 0 },
              { x: x0, y: y1, bulge: 0 },
            ],
          });
          centers.push(pt((x0 + x1) / 2, (y0 + y1) / 2));
        }
      }
      return {
        outputs: { curve: value("curve", curves), center: value("point", centers) },
        truncated: false,
      };
    },
  },
  {
    type: "twist",
    inputs: [curve("curve"), num("height")],
    outputs: [sol("solid")],
    params: { height: 3000, angle: 45, segments: 8 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height;
      const hasH = Boolean(h && h.items.length > 0);
      const m = matchLengths(hasH ? [c, h!] : [c]);
      const angleDeg = Number(params.angle ?? 45);
      const segments = Math.max(2, Math.min(32, Math.round(Number(params.segments ?? 8))));
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return fail("graph.refuse.extrudeOpen", { type: e.type });
        }
        const height = hasH ? Number(itemAt(h!, i)) : Number(params.height ?? 3000);
        if (!height) continue;
        const at = profileBase(loop);
        const localLoop = toLocal(at, 0, loop);
        const sections: LoftSection[] = [];
        for (let s = 0; s <= segments; s++) {
          const frac = s / segments;
          const rad = (angleDeg * frac * Math.PI) / 180;
          sections.push({
            id: `${e.id}:twist:${s}`,
            loop: localLoop.map((p) => rotatePoint(p, pt(0, 0), rad)),
            z: height * frac,
          });
        }
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          at,
          rotation: 0,
          primitive: { kind: "loft", sections },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimWallFromCurve",
    inputs: [curve("curve"), num("height"), num("thickness")],
    outputs: [sol("solid")],
    params: { height: 3000, thickness: 200, baseElevation: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height;
      const th = inputs.thickness;
      const wired = [c];
      if (h && h.items.length > 0) wired.push(h);
      if (th && th.items.length > 0) wired.push(th);
      const m = matchLengths(wired);
      const baseElev = Number(params.baseElevation ?? 0);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const path = curvePathPoints(e);
        if (!path || path.length < 2) continue;
        const height = h?.items.length ? Number(itemAt(h, i)) : Number(params.height ?? 3000);
        const thickness = th?.items.length ? Number(itemAt(th, i)) : Number(params.thickness ?? 200);
        if (height <= 0 || thickness <= 0) continue;
        const strip = offsetPathStrip(path, thickness / 2);
        if (!strip || strip.length < 3) continue;
        const at = profileBase(strip);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: baseElev,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, strip),
            height,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimFloorFromCurve",
    inputs: [curve("curve"), num("thickness")],
    outputs: [sol("solid")],
    params: { thickness: 250, elevation: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const th = inputs.thickness;
      const hasTh = Boolean(th && th.items.length > 0);
      const m = matchLengths(hasTh ? [c, th!] : [c]);
      const elev = Number(params.elevation ?? 0);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return fail("graph.refuse.extrudeOpen", { type: e.type });
        }
        const thickness = hasTh ? Number(itemAt(th!, i)) : Number(params.thickness ?? 250);
        if (thickness <= 0) continue;
        const at = profileBase(loop);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: elev - thickness,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, loop),
            height: thickness,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimColumnFromPoint",
    inputs: [point("point"), num("height")],
    outputs: [sol("solid")],
    params: { width: 400, depth: 400, height: 3000, baseElevation: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const pts = inputs.point ?? value("point", []);
      const h = inputs.height;
      const hasH = Boolean(h && h.items.length > 0);
      const m = matchLengths(hasH ? [pts, h!] : [pts]);
      const hw = Math.max(10, Number(params.width ?? 400)) / 2;
      const hd = Math.max(10, Number(params.depth ?? 400)) / 2;
      const baseElev = Number(params.baseElevation ?? 0);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const c = itemAt(pts, i) as Point;
        const height = hasH ? Number(itemAt(h!, i)) : Number(params.height ?? 3000);
        if (height <= 0) continue;
        const loop: Point[] = [
          pt(c.x - hw, c.y - hd),
          pt(c.x + hw, c.y - hd),
          pt(c.x + hw, c.y + hd),
          pt(c.x - hw, c.y + hd),
        ];
        const at = profileBase(loop);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: baseElev,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, loop),
            height,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimBeamFromCurve",
    inputs: [curve("curve"), num("depth")],
    outputs: [sol("solid")],
    params: { width: 300, depth: 500, elevation: 3000 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const d = inputs.depth;
      const hasD = Boolean(d && d.items.length > 0);
      const m = matchLengths(hasD ? [c, d!] : [c]);
      const width = Math.max(10, Number(params.width ?? 300));
      const elev = Number(params.elevation ?? 3000);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const path = curvePathPoints(e);
        if (!path || path.length < 2) continue;
        const depth = hasD ? Number(itemAt(d!, i)) : Number(params.depth ?? 500);
        if (depth <= 0) continue;
        const strip = offsetPathStrip(path, width / 2);
        if (!strip || strip.length < 3) continue;
        const at = profileBase(strip);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: elev - depth,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, strip),
            height: depth,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimRoofFromCurve",
    inputs: [curve("curve"), num("slope")],
    outputs: [sol("solid")],
    params: { slope: 15, overhang: 450, thickness: 250, elevation: 3000 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const sl = inputs.slope;
      const hasSl = Boolean(sl && sl.items.length > 0);
      const m = matchLengths(hasSl ? [c, sl!] : [c]);
      const thickness = Math.max(10, Number(params.thickness ?? 250));
      const overhang = Math.max(0, Number(params.overhang ?? 450));
      const elev = Number(params.elevation ?? 3000);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return fail("graph.refuse.extrudeOpen", { type: e.type });
        }
        const slopeDeg = hasSl ? Number(itemAt(sl!, i)) : Number(params.slope ?? 15);
        const expanded =
          overhang > 0
            ? (() => {
                const cx = loop.reduce((s, p) => s + p.x, 0) / loop.length;
                const cy = loop.reduce((s, p) => s + p.y, 0) / loop.length;
                return loop.map((p) => {
                  const dx = p.x - cx;
                  const dy = p.y - cy;
                  const d = Math.hypot(dx, dy);
                  return d > 1e-6 ? pt(p.x + (dx / d) * overhang, p.y + (dy / d) * overhang) : p;
                });
              })()
            : loop;
        const rise = Math.max(0, Math.tan((Math.min(75, Math.max(0, slopeDeg)) * Math.PI) / 180) * 1000);
        const at = profileBase(expanded);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: elev,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, expanded),
            height: thickness + rise * 0.25,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimCurtainWallFromCurve",
    inputs: [curve("curve"), num("height"), num("spacing")],
    outputs: [sol("solid")],
    params: { height: 3200, spacing: 1500, thickness: 120, baseElevation: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const c = inputs.curve ?? value("curve", []);
      const h = inputs.height;
      const sp = inputs.spacing;
      const wired = [c];
      if (h?.items.length) wired.push(h);
      if (sp?.items.length) wired.push(sp);
      const m = matchLengths(wired);
      const thickness = Math.max(20, Number(params.thickness ?? 120));
      const baseElev = Number(params.baseElevation ?? 0);
      const out: SolidEntity[] = [];

      for (let i = 0; i < m.count; i++) {
        const e = itemAt(c, i) as Entity;
        const path = curvePathPoints(e);
        if (!path || path.length < 2) continue;
        const height = h?.items.length ? Number(itemAt(h, i)) : Number(params.height ?? 3200);
        if (height <= 0) continue;
        const strip = offsetPathStrip(path, thickness / 2);
        if (!strip || strip.length < 3) continue;
        const at = profileBase(strip);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: baseElev,
          at,
          rotation: 0,
          primitive: {
            kind: "extrusion",
            profileId: DETACHED_PROFILE,
            loop: toLocal(at, 0, strip),
            height,
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "bimRoomFromCurve",
    inputs: [curve("curve")],
    outputs: [point("center"), num("area")],
    params: { name: "Parametric Room", number: "101" },
    run: ({ inputs }) => {
      const c = inputs.curve ?? value("curve", []);
      const centers: Point[] = [];
      const areas: number[] = [];

      for (const raw of c.items) {
        const e = raw as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) continue;
        let twiceA = 0;
        let cx = 0;
        let cy = 0;
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i]!;
          const b = loop[(i + 1) % loop.length]!;
          const cross = a.x * b.y - b.x * a.y;
          twiceA += cross;
          cx += (a.x + b.x) * cross;
          cy += (a.y + b.y) * cross;
        }
        const area = Math.abs(twiceA) / 2;
        const center =
          Math.abs(twiceA) > 1e-6
            ? pt(cx / (3 * twiceA), cy / (3 * twiceA))
            : pt(
                loop.reduce((s, p) => s + p.x, 0) / loop.length,
                loop.reduce((s, p) => s + p.y, 0) / loop.length,
              );
        centers.push(center);
        areas.push(area);
      }
      return {
        outputs: { center: value("point", centers), area: value("number", areas) },
        truncated: false,
      };
    },
  },
];
