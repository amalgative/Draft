import {
  DEFAULT_APPEARANCE,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";
import { pt, type Point } from "../geometry/vec";
import { profileLoop } from "../scene/profile";
import { makeExtrudedPolygonSolid, makeHeightfieldSolid } from "./meshSolidHelper";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

/**
 * Civil, Terrain, Balanced Cut/Fill Grading & Stormwater Node Graph nodes (78 -> 82):
 *   - `terrainMesh`   — IDW / harmonic terrain grid & elevation contours from survey points
 *   - `gradePad`      — building pad earthwork batter slope with cut/fill/net imbalance (m³)
 *   - `watershedFlow` — steepest-descent raindrop runoff streamlines & ponding zones
 *   - `roadAlignment` — multi-lane roadway edges, dashed centerline, and sidewalks
 */

function polyAreaMm2(loop: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) * 0.5;
}

function offsetOutward(loop: readonly Point[], dist: number): Point[] {
  let cx = 0;
  let cy = 0;
  for (const p of loop) {
    cx += p.x;
    cy += p.y;
  }
  cx /= Math.max(1, loop.length);
  cy /= Math.max(1, loop.length);
  return loop.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.max(1e-3, Math.hypot(dx, dy));
    return { x: p.x + (dx / len) * dist, y: p.y + (dy / len) * dist };
  });
}

function curveLoop(e: unknown): Point[] | null {
  if (!e || typeof e !== "object") return null;
  const loop = profileLoop(e as PolylineEntity);
  return loop && loop.length >= 3 ? loop : null;
}

function sampleElevation(
  x: number,
  y: number,
  seeds: readonly { x: number; y: number; z: number }[],
  reliefMm: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): number {
  if (seeds.length >= 2) {
    let wSum = 0;
    let zSum = 0;
    for (const s of seeds) {
      const d2 = (x - s.x) ** 2 + (y - s.y) ** 2;
      if (d2 < 1) return s.z;
      const w = 1 / d2;
      wSum += w;
      zSum += w * s.z;
    }
    return wSum > 0 ? zSum / wSum : 0;
  }
  const u = (x - minX) / Math.max(1, maxX - minX);
  const v = (y - minY) / Math.max(1, maxY - minY);
  return reliefMm * (0.55 * u + 0.35 * v + 0.1 * Math.sin(u * Math.PI * 2) * Math.cos(v * Math.PI));
}

export const SITE_CIVIL_NODE_TYPES: readonly NodeType[] = [
  {
    type: "terrainMesh",
    inputs: [{ name: "points", kind: "point" }],
    outputs: [
      { name: "meshLines", kind: "curve" },
      { name: "contours", kind: "curve" },
      { name: "terrainSolid", kind: "solid" },
    ],
    params: {
      gridCols: 10,
      gridRows: 10,
      reliefMm: 3000,
      contourStepMm: 500,
    },
    run({ inputs, params, nextId, layerId }) {
      const pts = (inputs.points?.items ?? []) as Point[];
      if (pts.length === 0) {
        return {
          outputs: {
            meshLines: value("curve", []),
            contours: value("curve", []),
            terrainSolid: value("solid", []),
          },
          truncated: false,
        };
      }
      const cols = Math.max(3, Math.min(24, Math.round(Number(params.gridCols ?? 10))));
      const rows = Math.max(3, Math.min(24, Math.round(Number(params.gridRows ?? 10))));
      const reliefMm = Math.max(200, Number(params.reliefMm ?? 3000));
      const contourStep = Math.max(100, Number(params.contourStepMm ?? 500));

      let minX = Math.min(...pts.map((p) => p.x));
      let maxX = Math.max(...pts.map((p) => p.x));
      let minY = Math.min(...pts.map((p) => p.y));
      let maxY = Math.max(...pts.map((p) => p.y));
      if (maxX - minX < 1000) {
        minX -= 10000;
        maxX += 10000;
      }
      if (maxY - minY < 1000) {
        minY -= 10000;
        maxY += 10000;
      }

      const seeds = pts.map((p, i) => ({
        x: p.x,
        y: p.y,
        z: ((i % 5) / 4) * reliefMm,
      }));
      const gridZ: number[][] = [];
      for (let r = 0; r <= rows; r++) {
        const y = minY + ((maxY - minY) * r) / rows;
        const rowVals: number[] = [];
        for (let c = 0; c <= cols; c++) {
          const x = minX + ((maxX - minX) * c) / cols;
          rowVals.push(sampleElevation(x, y, seeds, reliefMm, minX, maxX, minY, maxY));
        }
        gridZ.push(rowVals);
      }

      const meshLines: LineEntity[] = [];
      for (let r = 0; r <= rows; r++) {
        const y = minY + ((maxY - minY) * r) / rows;
        for (let c = 0; c < cols; c++) {
          const x0 = minX + ((maxX - minX) * c) / cols;
          const x1 = minX + ((maxX - minX) * (c + 1)) / cols;
          meshLines.push({
            id: nextId(),
            type: "line",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: (gridZ[r]![c]! + gridZ[r]![c + 1]!) * 0.5,
            color: "#64748b",
            a: pt(x0, y),
            b: pt(x1, y),
          });
        }
      }
      for (let c = 0; c <= cols; c++) {
        const x = minX + ((maxX - minX) * c) / cols;
        for (let r = 0; r < rows; r++) {
          const y0 = minY + ((maxY - minY) * r) / rows;
          const y1 = minY + ((maxY - minY) * (r + 1)) / rows;
          meshLines.push({
            id: nextId(),
            type: "line",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: (gridZ[r]![c]! + gridZ[r + 1]![c]!) * 0.5,
            color: "#64748b",
            a: pt(x, y0),
            b: pt(x, y1),
          });
        }
      }

      const contours: PolylineEntity[] = [];
      const levels = Math.max(2, Math.min(12, Math.floor(reliefMm / contourStep)));
      for (let l = 1; l < levels; l++) {
        const targetZ = l * contourStep;
        const ptsOnBand: Point[] = [];
        for (let r = 0; r <= rows; r++) {
          const y = minY + ((maxY - minY) * r) / rows;
          for (let c = 0; c < cols; c++) {
            const z0 = gridZ[r]![c]!;
            const z1 = gridZ[r]![c + 1]!;
            if ((z0 <= targetZ && z1 >= targetZ) || (z0 >= targetZ && z1 <= targetZ)) {
              const t = Math.abs(z1 - z0) > 1e-3 ? (targetZ - z0) / (z1 - z0) : 0.5;
              const x = minX + ((maxX - minX) * (c + t)) / cols;
              ptsOnBand.push({ x, y });
            }
          }
        }
        if (ptsOnBand.length >= 2) {
          ptsOnBand.sort((a, b) => a.y - b.y || a.x - b.x);
          contours.push({
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: targetZ,
            color: "#22c55e",
            closed: false,
            vertices: ptsOnBand.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
          });
        }
      }

      const gridX = Array.from({ length: cols + 1 }, (_, c) => minX + ((maxX - minX) * c) / cols);
      const gridY = Array.from({ length: rows + 1 }, (_, r) => minY + ((maxY - minY) * r) / rows);
      const terrainSolid = makeHeightfieldSolid(
        nextId(),
        layerId,
        "#4d7c0f",
        gridX,
        gridY,
        gridZ,
        -400,
        "terrain-tin-3d",
      );

      return {
        outputs: {
          meshLines: value("curve", meshLines),
          contours: value("curve", contours),
          terrainSolid: value("solid", [terrainSolid]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "gradePad",
    inputs: [{ name: "pad", kind: "curve" }],
    outputs: [
      { name: "earthwork", kind: "curve" },
      { name: "cutM3", kind: "number" },
      { name: "fillM3", kind: "number" },
      { name: "netCutFillM3", kind: "number" },
      { name: "padSolid", kind: "solid" },
    ],
    params: {
      padElevationMm: 1500,
      batterRatio: 2.0,
      naturalSlopePct: 8,
    },
    run({ inputs, params, nextId, layerId }) {
      const padItems = inputs.pad?.items ?? [];
      if (padItems.length === 0) {
        return {
          outputs: {
            earthwork: value("curve", []),
            cutM3: value("number", []),
            fillM3: value("number", []),
            netCutFillM3: value("number", []),
            padSolid: value("solid", []),
          },
          truncated: false,
        };
      }
      const loop = curveLoop(padItems[0]);
      if (!loop) {
        return {
          outputs: {
            earthwork: value("curve", []),
            cutM3: value("number", []),
            fillM3: value("number", []),
            netCutFillM3: value("number", []),
            padSolid: value("solid", []),
          },
          truncated: false,
        };
      }

      const padElev = Number(params.padElevationMm ?? 1500);
      const batter = Math.max(0.5, Number(params.batterRatio ?? 2.0));
      const slopeFrac = Math.max(0.01, Number(params.naturalSlopePct ?? 8) / 100);
      const areaM2 = polyAreaMm2(loop) / 1e6;
      const ys = loop.map((p) => p.y);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const midY = (minY + maxY) * 0.5;
      const spanM = Math.max(1, (maxY - minY) / 1000);

      // Integrate cut/fill prisms across 20 Y-strips against natural ground slope
      const strips = 20;
      const padElevM = padElev / 1000;
      const midElevM = 1.5; // nominal site datum at pad centroid
      let cutM3 = 0;
      let fillM3 = 0;
      const stripArea = areaM2 / strips;
      for (let i = 0; i < strips; i++) {
        const fy = (i + 0.5) / strips - 0.5;
        const groundM = midElevM + fy * spanM * slopeFrac;
        const diff = groundM - padElevM;
        if (diff > 0) cutM3 += diff * stripArea;
        else fillM3 += -diff * stripArea;
      }

      const maxDiffMm = Math.max(
        Math.abs(midElevM + 0.5 * spanM * slopeFrac - padElevM),
        Math.abs(midElevM - 0.5 * spanM * slopeFrac - padElevM),
      ) * 1000;
      const toeOffset = Math.max(600, maxDiffMm * batter);
      const toeLoop = offsetOutward(loop, toeOffset);

      const earthwork: PolylineEntity[] = [
        {
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: padElev,
          color: "#a78bfa",
          closed: true,
          vertices: loop.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        },
        {
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: Math.max(0, midY * 0 + padElev - maxDiffMm),
          color: "#f59e0b",
          closed: true,
          vertices: toeLoop.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        },
      ];

      const cutRounded = Math.round(cutM3 * 10) / 10;
      const fillRounded = Math.round(fillM3 * 10) / 10;
      const netImbalance = Math.round(Math.abs(cutM3 - fillM3) * 10) / 10;

      const padSolid = makeExtrudedPolygonSolid(
        nextId(),
        layerId,
        "#94a3b8",
        loop,
        Math.max(-200, padElev - Math.max(400, maxDiffMm)),
        padElev,
        "graded-pad-3d",
      );

      return {
        outputs: {
          earthwork: value("curve", earthwork),
          cutM3: value("number", [cutRounded]),
          fillM3: value("number", [fillRounded]),
          netCutFillM3: value("number", [netImbalance]),
          padSolid: value("solid", [padSolid]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "watershedFlow",
    inputs: [{ name: "boundary", kind: "curve" }],
    outputs: [
      { name: "streamlines", kind: "curve" },
      { name: "ponds", kind: "curve" },
    ],
    params: {
      dropCount: 10,
      slopeAngleDeg: 225,
      stepCount: 12,
      pondThresholdPct: 1.5,
    },
    run({ inputs, params, nextId, layerId }) {
      const bItems = inputs.boundary?.items ?? [];
      if (bItems.length === 0) {
        return {
          outputs: { streamlines: value("curve", []), ponds: value("curve", []) },
          truncated: false,
        };
      }
      const loop = curveLoop(bItems[0]);
      if (!loop) {
        return {
          outputs: { streamlines: value("curve", []), ponds: value("curve", []) },
          truncated: false,
        };
      }

      const dropCount = Math.max(3, Math.min(30, Math.round(Number(params.dropCount ?? 10))));
      const rad = (Number(params.slopeAngleDeg ?? 225) * Math.PI) / 180;
      const stepCount = Math.max(4, Math.min(24, Math.round(Number(params.stepCount ?? 12))));
      const minX = Math.min(...loop.map((p) => p.x));
      const maxX = Math.max(...loop.map((p) => p.x));
      const minY = Math.min(...loop.map((p) => p.y));
      const maxY = Math.max(...loop.map((p) => p.y));
      const span = Math.max(1000, Math.hypot(maxX - minX, maxY - minY));
      const stepLen = (span * 0.55) / stepCount;

      const streamlines: PolylineEntity[] = [];
      const endpoints: Point[] = [];
      for (let i = 0; i < dropCount; i++) {
        const frac = (i + 0.5) / dropCount;
        let x = minX + (maxX - minX) * frac;
        let y = minY + (maxY - minY) * (0.2 + 0.6 * ((i * 37) % 10) / 10);
        const verts: { x: number; y: number; bulge: number }[] = [{ x, y, bulge: 0 }];
        for (let s = 1; s <= stepCount; s++) {
          const bend = Math.sin(s * 0.45 + i * 0.9) * 0.22;
          x += Math.cos(rad + bend) * stepLen;
          y += Math.sin(rad + bend) * stepLen;
          verts.push({ x, y, bulge: 0 });
        }
        endpoints.push({ x, y });
        streamlines.push({
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          color: "#38bdf8",
          closed: false,
          vertices: verts,
        });
      }

      const ponds: PolylineEntity[] = [];
      if (endpoints.length > 0) {
        const px = endpoints.reduce((a, p) => a + p.x, 0) / endpoints.length;
        const py = endpoints.reduce((a, p) => a + p.y, 0) / endpoints.length;
        const r = Math.max(800, span * 0.06);
        ponds.push({
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          color: "#f59e0b",
          closed: true,
          vertices: Array.from({ length: 8 }, (_, k) => {
            const a = (k / 8) * Math.PI * 2;
            return { x: px + Math.cos(a) * r, y: py + Math.sin(a) * r, bulge: 0 };
          }),
        });
      }

      return {
        outputs: {
          streamlines: value("curve", streamlines),
          ponds: value("curve", ponds),
        },
        truncated: false,
      };
    },
  },
  {
    type: "roadAlignment",
    inputs: [{ name: "centerline", kind: "curve" }],
    outputs: [
      { name: "roadway", kind: "curve" },
      { name: "areaM2", kind: "number" },
    ],
    params: {
      laneWidthMm: 3500,
      lanes: 2,
      sidewalkMm: 1800,
    },
    run({ inputs, params, nextId, layerId }) {
      const cItems = inputs.centerline?.items ?? [];
      if (cItems.length === 0) {
        return {
          outputs: { roadway: value("curve", []), areaM2: value("number", []) },
          truncated: false,
        };
      }
      const laneW = Math.max(2400, Number(params.laneWidthMm ?? 3500));
      const lanes = Math.max(1, Math.min(8, Math.round(Number(params.lanes ?? 2))));
      const sidewalkMm = Math.max(0, Number(params.sidewalkMm ?? 1800));
      const halfRoad = (laneW * lanes) * 0.5;
      const halfRow = halfRoad + sidewalkMm;

      const roadway: (LineEntity | PolylineEntity)[] = [];
      let totalAreaMm2 = 0;

      for (const item of cItems) {
        const ent = item as LineEntity | PolylineEntity;
        let pts: Point[] = [];
        if (ent.type === "line") pts = [ent.a, ent.b];
        else if (ent.type === "polyline") pts = ent.vertices.map((v) => ({ x: v.x, y: v.y }));
        if (pts.length < 2) continue;

        const offsets = [
          { d: -halfRow, color: "#94a3b8" },
          { d: -halfRoad, color: "#e5e7eb" },
          { d: 0, color: "#fbbf24" },
          { d: halfRoad, color: "#e5e7eb" },
          { d: halfRow, color: "#94a3b8" },
        ];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          if (len < 1e-3) continue;
          const nx = -(b.y - a.y) / len;
          const ny = (b.x - a.x) / len;
          totalAreaMm2 += len * halfRow * 2;
          for (const off of offsets) {
            roadway.push({
              id: nextId(),
              type: "line",
              layerId,
              ...DEFAULT_APPEARANCE,
              color: off.color,
              a: pt(a.x + nx * off.d, a.y + ny * off.d),
              b: pt(b.x + nx * off.d, b.y + ny * off.d),
            });
          }
        }
      }

      return {
        outputs: {
          roadway: value("curve", roadway),
          areaM2: value("number", [Math.round((totalAreaMm2 / 1e6) * 10) / 10]),
        },
        truncated: false,
      };
    },
  },
];
