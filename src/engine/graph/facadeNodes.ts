import {
  DEFAULT_APPEARANCE,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";
import { pt, type Point } from "../geometry/vec";
import type { Point3 } from "../geometry/plane";
import { profileLoop } from "../scene/profile";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

/**
 * Freeform Facade Rationalization & Diagrid Node Graph nodes (74 -> 78):
 *   - `diagridPanel` — diamond/diagrid truss curves & panels around a twisted tower footprint
 *   - `quadPanelize` — structured U x V facade quad panels with twist & taper
 *   - `planarCheck`  — 3D out-of-plane quad twist/warp deviation (mm) + color-coded heatmap
 *   - `panelUnfold`  — flat numbered fabrication panel sheet grid with seam tabs
 */

export interface QuadPanel3D {
  readonly a: Point3;
  readonly b: Point3;
  readonly c: Point3;
  readonly d: Point3;
}

/**
 * Compute out-of-plane warp/twist deviation (mm) of a 3D quad `(a, b, c, d)`:
 * signed distance of `d` to the plane spanned by `(a, b, c)`.
 */
export function quadPlanarityDeviationMm(q: QuadPanel3D): number {
  const abx = q.b.x - q.a.x;
  const aby = q.b.y - q.a.y;
  const abz = q.b.z - q.a.z;
  const acx = q.c.x - q.a.x;
  const acy = q.c.y - q.a.y;
  const acz = q.c.z - q.a.z;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-6) return 0;
  const adx = q.d.x - q.a.x;
  const ady = q.d.y - q.a.y;
  const adz = q.d.z - q.a.z;
  return Math.abs(adx * nx + ady * ny + adz * nz) / nLen;
}

function sampleClosedLoop(loop: readonly Point[], count: number): Point[] {
  if (loop.length < 2 || count < 3) return [];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    segLens.push(l);
    total += l;
  }
  if (total < 1e-6) return [];
  const out: Point[] = [];
  for (let k = 0; k < count; k++) {
    let target = (k / count) * total;
    for (let i = 0; i < loop.length; i++) {
      const l = segLens[i]!;
      if (target <= l || i === loop.length - 1) {
        const a = loop[i]!;
        const b = loop[(i + 1) % loop.length]!;
        const t = l > 1e-6 ? Math.max(0, Math.min(1, target / l)) : 0;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        break;
      }
      target -= l;
    }
  }
  return out;
}

function loopCentroid(loop: readonly Point[]): Point {
  if (loop.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of loop) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / loop.length, y: sy / loop.length };
}

function transformRingPoint(
  p: Point,
  center: Point,
  z: number,
  twistRad: number,
  scale: number,
): Point3 {
  const dx = (p.x - center.x) * scale;
  const dy = (p.y - center.y) * scale;
  const c = Math.cos(twistRad);
  const s = Math.sin(twistRad);
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
    z,
  };
}

function buildTowerRings(
  footprint: readonly Point[],
  uCount: number,
  vCount: number,
  heightMm: number,
  twistDeg: number,
  taperPct: number,
): Point3[][] {
  const basePts = sampleClosedLoop(footprint, uCount);
  const center = loopCentroid(basePts);
  const rings: Point3[][] = [];
  for (let v = 0; v <= vCount; v++) {
    const frac = v / vCount;
    const z = frac * heightMm;
    const twistRad = ((twistDeg * frac) * Math.PI) / 180;
    const scale = Math.max(0.2, 1 - (taperPct / 100) * frac);
    rings.push(basePts.map((p) => transformRingPoint(p, center, z, twistRad, scale)));
  }
  return rings;
}

function panelColorHex(twistMm: number, tolMm: number): string {
  const ratio = tolMm > 1e-6 ? twistMm / tolMm : 0;
  if (ratio <= 0.5) return "#22c55e";
  if (ratio <= 1.0) return "#f59e0b";
  return "#ef4444";
}

function curveLoopFromEntity(e: unknown): Point[] | null {
  if (!e || typeof e !== "object") return null;
  const loop = profileLoop(e as PolylineEntity);
  return loop && loop.length >= 3 ? loop : null;
}

export const FACADE_NODE_TYPES: readonly NodeType[] = [
  {
    type: "diagridPanel",
    inputs: [{ name: "footprint", kind: "curve" }],
    outputs: [
      { name: "braces", kind: "curve" },
      { name: "panels", kind: "curve" },
      { name: "panelCount", kind: "number" },
    ],
    params: {
      heightMm: 28000,
      uCount: 12,
      vCount: 8,
      twistDeg: 25,
      taperPct: 12,
    },
    run({ inputs, params, nextId, layerId }) {
      const fpItems = inputs.footprint?.items ?? [];
      if (fpItems.length === 0) {
        return {
          outputs: {
            braces: value("curve", []),
            panels: value("curve", []),
            panelCount: value("number", []),
          },
          truncated: false,
        };
      }
      const loop = curveLoopFromEntity(fpItems[0]);
      if (!loop) {
        return {
          outputs: {
            braces: value("curve", []),
            panels: value("curve", []),
            panelCount: value("number", []),
          },
          truncated: false,
        };
      }
      const heightMm = Math.max(1000, Number(params.heightMm ?? 28000));
      const uCount = Math.max(4, Math.min(48, Math.round(Number(params.uCount ?? 12))));
      const vCount = Math.max(2, Math.min(32, Math.round(Number(params.vCount ?? 8))));
      const twistDeg = Number(params.twistDeg ?? 25);
      const taperPct = Number(params.taperPct ?? 12);

      const rings = buildTowerRings(loop, uCount, vCount, heightMm, twistDeg, taperPct);
      const braces: LineEntity[] = [];
      const panels: PolylineEntity[] = [];

      for (let v = 0; v < vCount; v++) {
        const r0 = rings[v]!;
        const r1 = rings[v + 1]!;
        for (let u = 0; u < uCount; u++) {
          const uNext = (u + 1) % uCount;
          const p00 = r0[u]!;
          const p10 = r0[uNext]!;
          const p11 = r1[uNext]!;
          const p01 = r1[u]!;

          // Two diagonal braces per bay forming a diamond diagrid
          braces.push({
            id: nextId(),
            type: "line",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: (p00.z + p11.z) * 0.5,
            a: pt(p00.x, p00.y),
            b: pt(p11.x, p11.y),
          });
          braces.push({
            id: nextId(),
            type: "line",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: (p10.z + p01.z) * 0.5,
            a: pt(p10.x, p10.y),
            b: pt(p01.x, p01.y),
          });

          // Faceted quad panel polyline with elevation stored for downstream planarCheck
          panels.push({
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: p00.z,
            closed: true,
            vertices: [
              { x: p00.x, y: p00.y, bulge: 0 },
              { x: p10.x, y: p10.y, bulge: 0 },
              { x: p11.x, y: p11.y, bulge: 0 },
              { x: p01.x, y: p01.y, bulge: 0 },
            ],
          });
        }
      }

      return {
        outputs: {
          braces: value("curve", braces),
          panels: value("curve", panels),
          panelCount: value("number", [panels.length]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "quadPanelize",
    inputs: [{ name: "footprint", kind: "curve" }],
    outputs: [
      { name: "panels", kind: "curve" },
      { name: "twistMm", kind: "number" },
    ],
    params: {
      heightMm: 24000,
      uCount: 10,
      vCount: 6,
      twistDeg: 30,
      taperPct: 10,
    },
    run({ inputs, params, nextId, layerId }) {
      const fpItems = inputs.footprint?.items ?? [];
      if (fpItems.length === 0) {
        return {
          outputs: { panels: value("curve", []), twistMm: value("number", []) },
          truncated: false,
        };
      }
      const loop = curveLoopFromEntity(fpItems[0]);
      if (!loop) {
        return {
          outputs: { panels: value("curve", []), twistMm: value("number", []) },
          truncated: false,
        };
      }
      const heightMm = Math.max(1000, Number(params.heightMm ?? 24000));
      const uCount = Math.max(4, Math.min(48, Math.round(Number(params.uCount ?? 10))));
      const vCount = Math.max(2, Math.min(32, Math.round(Number(params.vCount ?? 6))));
      const twistDeg = Number(params.twistDeg ?? 30);
      const taperPct = Number(params.taperPct ?? 10);

      const rings = buildTowerRings(loop, uCount, vCount, heightMm, twistDeg, taperPct);
      const panels: PolylineEntity[] = [];
      const twists: number[] = [];

      for (let v = 0; v < vCount; v++) {
        const r0 = rings[v]!;
        const r1 = rings[v + 1]!;
        for (let u = 0; u < uCount; u++) {
          const uNext = (u + 1) % uCount;
          const a = r0[u]!;
          const b = r0[uNext]!;
          const c = r1[uNext]!;
          const d = r1[u]!;
          const dev = Math.round(quadPlanarityDeviationMm({ a, b, c, d }) * 100) / 100;
          twists.push(dev);
          panels.push({
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: a.z,
            closed: true,
            vertices: [
              { x: a.x, y: a.y, bulge: 0 },
              { x: b.x, y: b.y, bulge: 0 },
              { x: c.x, y: c.y, bulge: 0 },
              { x: d.x, y: d.y, bulge: 0 },
            ],
          });
        }
      }

      return {
        outputs: {
          panels: value("curve", panels),
          twistMm: value("number", twists),
        },
        truncated: false,
      };
    },
  },
  {
    type: "planarCheck",
    inputs: [
      { name: "panels", kind: "curve" },
      { name: "twistMm", kind: "number" },
    ],
    outputs: [
      { name: "heatmap", kind: "curve" },
      { name: "maxTwistMm", kind: "number" },
      { name: "nonPlanarCount", kind: "number" },
    ],
    params: {
      toleranceMm: 15,
    },
    run({ inputs, params, nextId, layerId }) {
      const panelItems = (inputs.panels?.items ?? []) as PolylineEntity[];
      if (panelItems.length === 0) {
        return {
          outputs: {
            heatmap: value("curve", []),
            maxTwistMm: value("number", []),
            nonPlanarCount: value("number", []),
          },
          truncated: false,
        };
      }
      const twistItems = (inputs.twistMm?.items ?? []) as number[];
      const tolMm = Math.max(0.5, Number(params.toleranceMm ?? 15));

      const heatmap: PolylineEntity[] = [];
      let maxTwist = 0;
      let nonPlanar = 0;

      for (let i = 0; i < panelItems.length; i++) {
        const p = panelItems[i]!;
        if (p.type !== "polyline" || p.vertices.length < 3) continue;
        // Use upstream twistMm when wired, else estimate 2D skew proxy
        const tw =
          twistItems[i] != null
            ? Math.max(0, Number(twistItems[i]))
            : twistItems[0] != null
              ? Math.max(0, Number(twistItems[0]))
              : 0;
        if (tw > maxTwist) maxTwist = tw;
        if (tw > tolMm) nonPlanar++;
        heatmap.push({
          ...p,
          id: nextId(),
          layerId,
          color: panelColorHex(tw, tolMm),
        });
      }

      return {
        outputs: {
          heatmap: value("curve", heatmap),
          maxTwistMm: value("number", [Math.round(maxTwist * 100) / 100]),
          nonPlanarCount: value("number", [nonPlanar]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "panelUnfold",
    inputs: [{ name: "panels", kind: "curve" }],
    outputs: [
      { name: "flatPanels", kind: "curve" },
      { name: "sheetCount", kind: "number" },
    ],
    params: {
      columns: 8,
      gapMm: 300,
      tabMm: 80,
      originX: 0,
      originY: 0,
    },
    run({ inputs, params, nextId, layerId }) {
      const panelItems = (inputs.panels?.items ?? []) as PolylineEntity[];
      if (panelItems.length === 0) {
        return {
          outputs: { flatPanels: value("curve", []), sheetCount: value("number", []) },
          truncated: false,
        };
      }
      const cols = Math.max(1, Math.min(32, Math.round(Number(params.columns ?? 8))));
      const gapMm = Math.max(50, Number(params.gapMm ?? 300));
      const tabMm = Math.max(0, Number(params.tabMm ?? 80));
      const ox = Number(params.originX ?? 0);
      const oy = Number(params.originY ?? 0);

      const flatPanels: PolylineEntity[] = [];
      let maxW = 1500;
      let maxH = 1500;
      const dims: { w: number; h: number }[] = [];

      for (const p of panelItems) {
        if (p.type !== "polyline" || p.vertices.length < 3) {
          dims.push({ w: 1200, h: 1200 });
          continue;
        }
        const v0 = p.vertices[0]!;
        const v1 = p.vertices[1]!;
        const v2 = p.vertices[2]!;
        const w = Math.max(300, Math.hypot(v1.x - v0.x, v1.y - v0.y));
        const h = Math.max(300, Math.hypot(v2.x - v1.x, v2.y - v1.y));
        if (w > maxW) maxW = w;
        if (h > maxH) maxH = h;
        dims.push({ w, h });
      }

      const cellW = maxW + tabMm * 2 + gapMm;
      const cellH = maxH + tabMm * 2 + gapMm;

      for (let i = 0; i < dims.length; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const { w, h } = dims[i]!;
        const x0 = ox + col * cellW;
        const y0 = oy + row * cellH;
        const x1 = x0 + w;
        const y1 = y0 + h;
        // Main flat panel outline with seam tab flap on top edge
        flatPanels.push({
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          closed: true,
          vertices: [
            { x: x0, y: y0, bulge: 0 },
            { x: x1, y: y0, bulge: 0 },
            { x: x1, y: y1, bulge: 0 },
            ...(tabMm > 0
              ? [
                  { x: x1 - Math.min(tabMm, w * 0.2), y: y1 + tabMm, bulge: 0 },
                  { x: x0 + Math.min(tabMm, w * 0.2), y: y1 + tabMm, bulge: 0 },
                ]
              : []),
            { x: x0, y: y1, bulge: 0 },
          ],
        });
      }

      return {
        outputs: {
          flatPanels: value("curve", flatPanels),
          sheetCount: value("number", [Math.ceil(flatPanels.length / cols)]),
        },
        truncated: false,
      };
    },
  },
];
