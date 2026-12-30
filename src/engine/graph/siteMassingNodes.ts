import { pt, type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type LineEntity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import { profileBase, profileLoop } from "../scene/profile";
import { toLocal, type LoftSection } from "../scene/solid";
import { DETACHED_PROFILE } from "../geometry/transform";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

function signedArea(pts: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s * 0.5;
}

function polygonCentroid(pts: readonly Point[]): Point {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  const n = Math.max(1, pts.length);
  return pt(cx / n, cy / n);
}

function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const intersect =
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 1e-12) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Inset a closed polygon inward by `dist` mm using mitered edge offsets with
 * a centroidal fallback if the polygon is degenerate or collapses.
 */
export function insetPolygon(rawLoop: readonly Point[], dist: number): Point[] | null {
  if (rawLoop.length < 3) return null;
  // Strip duplicate closing vertex if present.
  const pts: Point[] =
    rawLoop.length > 3 &&
    Math.hypot(
      rawLoop[0]!.x - rawLoop[rawLoop.length - 1]!.x,
      rawLoop[0]!.y - rawLoop[rawLoop.length - 1]!.y,
    ) < 1e-6
      ? rawLoop.slice(0, -1)
      : [...rawLoop];
  if (pts.length < 3) return null;
  if (dist <= 0) return pts;

  // Ensure CCW orientation so inward normal is (-dy, dx).
  const ccw = signedArea(pts) >= 0 ? pts : [...pts].reverse();
  const area0 = Math.abs(signedArea(ccw));
  if (area0 < 1e-3) return null;

  const out: Point[] = [];
  const n = ccw.length;
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n]!;
    const curr = ccw[i]!;
    const next = ccw[(i + 1) % n]!;
    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const l1 = Math.hypot(e1x, e1y);
    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const l2 = Math.hypot(e2x, e2y);
    if (l1 < 1e-9 || l2 < 1e-9) continue;
    const n1x = -e1y / l1;
    const n1y = e1x / l1;
    const n2x = -e2y / l2;
    const n2y = e2x / l2;
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-6) {
      out.push(pt(curr.x + n1x * dist, curr.y + n1y * dist));
    } else {
      const cosHalf = (bx * n1x + by * n1y) / bLen;
      const scale = Math.min(3, 1 / Math.max(0.25, cosHalf));
      out.push(pt(curr.x + (bx / bLen) * dist * scale, curr.y + (by / bLen) * dist * scale));
    }
  }
  if (out.length >= 3 && signedArea(out) > 100 && Math.abs(signedArea(out)) < area0) {
    return out;
  }

  // Fallback: uniform centroidal inset when miter self-intersects.
  const c = polygonCentroid(ccw);
  let avgR = 0;
  for (const p of ccw) avgR += Math.hypot(p.x - c.x, p.y - c.y);
  avgR /= ccw.length;
  if (avgR <= dist * 1.1) return null;
  const f = (avgR - dist) / avgR;
  return ccw.map((p) => pt(c.x + (p.x - c.x) * f, c.y + (p.y - c.y) * f));
}

function closedPolyline(id: string, layerId: string, loop: readonly Point[], elevation = 0): PolylineEntity {
  return {
    id,
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    ...(elevation !== 0 ? { elevation } : {}),
    closed: true,
    vertices: loop.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
  };
}

function scaleLoopAboutCentroid(loop: readonly Point[], scale: number): Point[] {
  const c = polygonCentroid(loop);
  return loop.map((p) => pt(c.x + (p.x - c.x) * scale, c.y + (p.y - c.y) * scale));
}

function solidFootprintAndHeight(s: SolidEntity): { loop: Point[]; zMin: number; zMax: number } | null {
  const baseZ = s.elevation ?? 0;
  if (s.primitive.kind === "extrusion") {
    const loop = s.primitive.loop.map((p) => pt(s.at.x + p.x, s.at.y + p.y));
    const h = s.primitive.height;
    return { loop, zMin: Math.min(baseZ, baseZ + h), zMax: Math.max(baseZ, baseZ + h) };
  }
  if (s.primitive.kind === "loft" && s.primitive.sections.length >= 2) {
    const first = s.primitive.sections[0]!;
    const last = s.primitive.sections[s.primitive.sections.length - 1]!;
    const loop = first.loop.map((p) => pt(s.at.x + p.x, s.at.y + p.y));
    return {
      loop,
      zMin: baseZ + Math.min(first.z, last.z),
      zMax: baseZ + Math.max(first.z, last.z),
    };
  }
  return null;
}

function segmentRayHitT(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number | null {
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = ax - ox;
  const qy = ay - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  if (t > 1e-4 && t < 1 - 1e-4 && u >= 0 && u <= 1) return t;
  return null;
}

/**
 * Urban & Site Massing parametric nodes (Wave v6):
 * `setbackEnvelope`, `floorPlateStack`, `viewConeCheck`, `parkingGrid`.
 */
export const SITE_MASSING_NODE_TYPES: readonly NodeType[] = [
  {
    type: "setbackEnvelope",
    inputs: [curve("lot")],
    outputs: [curve("footprint"), sol("envelope"), num("buildableM2")],
    params: { setback: 3000, maxHeight: 18000, stepbackZ: 12000, stepback: 2500 },
    run: ({ inputs, params, nextId, layerId }) => {
      const lots = (inputs.lot?.items ?? []) as Entity[];
      if (lots.length === 0) {
        return {
          outputs: {
            footprint: value("curve", []),
            envelope: value("solid", []),
            buildableM2: value("number", []),
          },
          truncated: false,
        };
      }
      const setback = Math.max(0, Number(params.setback ?? 3000));
      const maxHeight = Math.max(1000, Number(params.maxHeight ?? 18000));
      const stepbackZ = Math.max(0, Math.min(maxHeight, Number(params.stepbackZ ?? 12000)));
      const stepback = Math.max(0, Number(params.stepback ?? 2500));

      const footprints: PolylineEntity[] = [];
      const envelopes: SolidEntity[] = [];
      const areas: number[] = [];

      for (const e of lots) {
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) continue;
        const inner = insetPolygon(loop, setback);
        if (!inner || inner.length < 3) continue;

        footprints.push(closedPolyline(nextId(), layerId, inner));
        areas.push(Math.round((Math.abs(signedArea(inner)) / 1e6) * 100) / 100);

        const at = profileBase(inner);
        const upper = stepback > 0 && stepbackZ > 0 && stepbackZ < maxHeight
          ? insetPolygon(inner, stepback)
          : null;

        if (upper && upper.length === inner.length) {
          const sections: LoftSection[] = [
            { id: `${e.id}:sb0`, loop: toLocal(at, 0, inner), z: 0 },
            { id: `${e.id}:sb1`, loop: toLocal(at, 0, inner), z: stepbackZ },
            { id: `${e.id}:sb2`, loop: toLocal(at, 0, upper), z: stepbackZ + 1 },
            { id: `${e.id}:sb3`, loop: toLocal(at, 0, upper), z: maxHeight },
          ];
          envelopes.push({
            id: nextId(),
            type: "solid",
            layerId,
            ...DEFAULT_APPEARANCE,
            at,
            rotation: 0,
            primitive: { kind: "loft", sections },
          });
        } else {
          envelopes.push({
            id: nextId(),
            type: "solid",
            layerId,
            ...DEFAULT_APPEARANCE,
            at,
            rotation: 0,
            primitive: {
              kind: "extrusion",
              profileId: DETACHED_PROFILE,
              loop: toLocal(at, 0, inner),
              height: maxHeight,
            },
          });
        }
      }

      return {
        outputs: {
          footprint: value("curve", footprints),
          envelope: value("solid", envelopes),
          buildableM2: value("number", areas),
        },
        truncated: false,
      };
    },
  },
  {
    type: "floorPlateStack",
    inputs: [curve("footprint")],
    outputs: [curve("plates"), sol("slabs"), num("gfaM2")],
    params: { floors: 5, floorHeight: 3600, slabThickness: 250, taperPct: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const fps = (inputs.footprint?.items ?? []) as Entity[];
      if (fps.length === 0) {
        return {
          outputs: {
            plates: value("curve", []),
            slabs: value("solid", []),
            gfaM2: value("number", []),
          },
          truncated: false,
        };
      }
      const floors = Math.max(1, Math.min(80, Math.round(Number(params.floors ?? 5))));
      const floorHeight = Math.max(2000, Number(params.floorHeight ?? 3600));
      const slabThickness = Math.max(50, Math.min(floorHeight * 0.5, Number(params.slabThickness ?? 250)));
      const taperPct = Math.max(0, Math.min(75, Number(params.taperPct ?? 0)));

      const plates: PolylineEntity[] = [];
      const slabs: SolidEntity[] = [];
      let totalGfaMm2 = 0;

      for (const e of fps) {
        const baseLoop = profileLoop(e);
        if (!baseLoop || baseLoop.length < 3) continue;
        for (let f = 0; f < floors; f++) {
          const frac = floors > 1 ? f / (floors - 1) : 0;
          const scale = Math.max(0.2, 1 - (taperPct / 100) * frac);
          const loop = scale < 0.999 ? scaleLoopAboutCentroid(baseLoop, scale) : baseLoop;
          const z = f * floorHeight;
          plates.push(closedPolyline(nextId(), layerId, loop, z));
          totalGfaMm2 += Math.abs(signedArea(loop));
          const at = profileBase(loop);
          slabs.push({
            id: nextId(),
            type: "solid",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: z,
            at,
            rotation: 0,
            primitive: {
              kind: "extrusion",
              profileId: DETACHED_PROFILE,
              loop: toLocal(at, 0, loop),
              height: slabThickness,
            },
          });
        }
      }

      const gfaM2 = Math.round((totalGfaMm2 / 1e6) * 100) / 100;
      return {
        outputs: {
          plates: value("curve", plates),
          slabs: value("solid", slabs),
          gfaM2: value("number", plates.length > 0 ? [gfaM2] : []),
        },
        truncated: false,
      };
    },
  },
  {
    type: "viewConeCheck",
    inputs: [point("eye"), point("target"), sol("obstruction")],
    outputs: [curve("rays"), num("clearRatio")],
    params: { coneDeg: 30, rayCount: 7, eyeZ: 1600, targetZ: 1600 },
    run: ({ inputs, params, nextId, layerId }) => {
      const eyes = (inputs.eye?.items ?? []) as Point[];
      const targets = (inputs.target?.items ?? []) as Point[];
      if (eyes.length === 0 || targets.length === 0) {
        return {
          outputs: { rays: value("curve", []), clearRatio: value("number", []) },
          truncated: false,
        };
      }
      const eye = eyes[0]!;
      const target = targets[0]!;
      const obstructions = ((inputs.obstruction?.items ?? []) as SolidEntity[])
        .map(solidFootprintAndHeight)
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const coneDeg = Math.max(0, Math.min(180, Number(params.coneDeg ?? 30)));
      const rayCount = Math.max(1, Math.min(31, Math.round(Number(params.rayCount ?? 7))));
      const eyeZ = Number(params.eyeZ ?? 1600);
      const targetZ = Number(params.targetZ ?? 1600);

      const baseDx = target.x - eye.x;
      const baseDy = target.y - eye.y;
      const dist = Math.hypot(baseDx, baseDy);
      if (dist < 1e-3) {
        return {
          outputs: { rays: value("curve", []), clearRatio: value("number", [1]) },
          truncated: false,
        };
      }
      const baseAngle = Math.atan2(baseDy, baseDx);
      const halfRad = (coneDeg * Math.PI) / 360;

      const rays: LineEntity[] = [];
      let clear = 0;

      for (let i = 0; i < rayCount; i++) {
        const frac = rayCount === 1 ? 0 : (i / (rayCount - 1)) * 2 - 1;
        const ang = baseAngle + frac * halfRad;
        const dx = Math.cos(ang) * dist;
        const dy = Math.sin(ang) * dist;

        let blocked = false;
        let hitT = 1;
        for (const obs of obstructions) {
          for (let j = 0; j < obs.loop.length; j++) {
            const a = obs.loop[j]!;
            const b = obs.loop[(j + 1) % obs.loop.length]!;
            const tHit = segmentRayHitT(eye.x, eye.y, dx, dy, a.x, a.y, b.x, b.y);
            if (tHit !== null) {
              const zAt = eyeZ + (targetZ - eyeZ) * tHit;
              if (zAt >= obs.zMin && zAt <= obs.zMax) {
                blocked = true;
                if (tHit < hitT) hitT = tHit;
              }
            }
          }
        }
        if (!blocked) clear++;
        rays.push({
          id: nextId(),
          type: "line",
          layerId,
          ...DEFAULT_APPEARANCE,
          color: blocked ? "#ef4444" : "#22c55e",
          a: pt(eye.x, eye.y),
          b: pt(eye.x + dx * hitT, eye.y + dy * hitT),
        });
      }

      const ratio = Math.round((clear / rayCount) * 1000) / 1000;
      return {
        outputs: {
          rays: value("curve", rays),
          clearRatio: value("number", [ratio]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "parkingGrid",
    inputs: [curve("boundary")],
    outputs: [curve("stalls"), num("stallCount")],
    params: { stallW: 2600, stallD: 5500, aisleW: 6200, angleDeg: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const bounds = (inputs.boundary?.items ?? []) as Entity[];
      if (bounds.length === 0) {
        return {
          outputs: { stalls: value("curve", []), stallCount: value("number", []) },
          truncated: false,
        };
      }
      const stallW = Math.max(1800, Number(params.stallW ?? 2600));
      const stallD = Math.max(3500, Number(params.stallD ?? 5500));
      const aisleW = Math.max(3000, Number(params.aisleW ?? 6200));
      const angleRad = (Number(params.angleDeg ?? 0) * Math.PI) / 180;
      const cosA = Math.cos(angleRad);
      const sinA = Math.sin(angleRad);

      const stalls: PolylineEntity[] = [];
      for (const e of bounds) {
        const poly = profileLoop(e);
        if (!poly || poly.length < 3) continue;
        const c = polygonCentroid(poly);
        // Project polygon vertices into rotated local space.
        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        for (const p of poly) {
          const rx = p.x - c.x;
          const ry = p.y - c.y;
          const u = rx * cosA + ry * sinA;
          const v = -rx * sinA + ry * cosA;
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const toWorld = (u: number, v: number): Point =>
          pt(c.x + u * cosA - v * sinA, c.y + u * sinA + v * cosA);

        const bayPitch = stallD * 2 + aisleW;
        const maxRows = 60;
        const maxCols = 120;
        let rowCount = 0;
        for (let vBay = minV; vBay + stallD <= maxV && rowCount < maxRows; vBay += bayPitch, rowCount++) {
          const rowVs = [vBay, vBay + stallD + aisleW];
          for (const v0 of rowVs) {
            if (v0 + stallD > maxV + 1) continue;
            let colCount = 0;
            for (let u0 = minU; u0 + stallW <= maxU && colCount < maxCols; u0 += stallW, colCount++) {
              const corners = [
                toWorld(u0, v0),
                toWorld(u0 + stallW, v0),
                toWorld(u0 + stallW, v0 + stallD),
                toWorld(u0, v0 + stallD),
              ];
              if (corners.every((corner) => pointInPolygon(corner, poly))) {
                stalls.push(closedPolyline(nextId(), layerId, corners));
              }
            }
          }
        }
      }

      return {
        outputs: {
          stalls: value("curve", stalls),
          stallCount: value("number", [stalls.length]),
        },
        truncated: false,
      };
    },
  },
];
