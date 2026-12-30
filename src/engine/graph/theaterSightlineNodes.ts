import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import type { Point } from "../geometry/vec";
import {
  computeAuditoriumSightlines,
  computeIsovist2D,
  type Segment2D,
} from "../geometry/sightlineIsovist";
import { profileLoop } from "../scene/profile";
import {
  makeExtrudedPolygonSolid,
  makeQuadSlabSolid,
  makeTubePathSolid,
} from "./meshSolidHelper";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

/**
 * Spatial Visibility, Auditorium Sightline Bowl & 3D Theater Acoustic
 * Ray-Tracing Node Graph nodes (86 -> 90):
 *   - `tierSeatingBowl`  — parametric curved raked theater seating tiers & overhead acoustic canopy
 *   - `sightlineCheck`   — C-Value clearance rays over front-row heads to stage focal target
 *   - `isovist2d`        — 360-deg 2D visibility viewshed polygon & occlusivity analysis
 *   - `acousticRayTrace` — 3D specular + diffuse theater acoustic ray-tracer (C80, D50, LF80, EDT)
 */

function extractSegments(entities: readonly unknown[]): Segment2D[] {
  const segs: Segment2D[] = [];
  for (const raw of entities) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Entity;
    if (e.type === "line") {
      segs.push({ a: e.a, b: e.b });
    } else if (e.type === "polyline" && e.vertices.length >= 2) {
      const n = e.closed ? e.vertices.length : e.vertices.length - 1;
      for (let i = 0; i < n; i++) {
        const va = e.vertices[i]!;
        const vb = e.vertices[(i + 1) % e.vertices.length]!;
        segs.push({ a: { x: va.x, y: va.y }, b: { x: vb.x, y: vb.y } });
      }
    } else {
      const loop = profileLoop(e as PolylineEntity);
      if (loop && loop.length >= 3) {
        for (let i = 0; i < loop.length; i++) {
          segs.push({ a: loop[i]!, b: loop[(i + 1) % loop.length]! });
        }
      }
    }
  }
  return segs;
}

export const THEATER_SIGHTLINE_NODE_TYPES: readonly NodeType[] = [
  {
    type: "tierSeatingBowl",
    inputs: [
      { name: "rowCount", kind: "number" },
      { name: "riserStepMm", kind: "number" },
    ],
    outputs: [
      { name: "rows", kind: "curve" },
      { name: "seats", kind: "point" },
      { name: "seatCount", kind: "number" },
      { name: "maxBowlHeightMm", kind: "number" },
      { name: "solids", kind: "solid" },
    ],
    params: {
      rowCount: 10,
      rowDepthMm: 950,
      riserStepMm: 220,
      rakeBoostMm: 18,
      arcAngleDeg: 75,
      stageRadiusMm: 5000,
    },
    run({ inputs, params, nextId, layerId }) {
      if (!inputs.rowCount?.items?.length && !inputs.riserStepMm?.items?.length) {
        return {
          outputs: {
            rows: value("curve", []),
            seats: value("point", []),
            seatCount: value("number", [0]),
            maxBowlHeightMm: value("number", [0]),
            solids: value("solid", []),
          },
        };
      }
      const rowCount = Math.max(
        3,
        Math.min(28, Math.round(Number(inputs.rowCount?.items?.[0] ?? params.rowCount ?? 10))),
      );
      const rowDepth = Math.max(750, Number(params.rowDepthMm ?? 950));
      const riserStep = Math.max(
        80,
        Number(inputs.riserStepMm?.items?.[0] ?? params.riserStepMm ?? 220),
      );
      const rakeBoost = Math.max(0, Number(params.rakeBoostMm ?? 18));
      const arcRad = (Math.max(20, Math.min(160, Number(params.arcAngleDeg ?? 75))) * Math.PI) / 180;
      const startR = Math.max(2500, Number(params.stageRadiusMm ?? 5000));

      const rows: PolylineEntity[] = [];
      const solids: SolidEntity[] = [];
      const seats: Point[] = [];
      let totalSeats = 0;
      let maxZ = 0;

      // 3D stage podium at focal origin
      const stageR = Math.max(1800, startR * 0.72);
      const stageLoop: Point[] = [
        { x: -1200, y: -stageR * 0.85 },
        { x: stageR * 0.85, y: -stageR * 0.85 },
        { x: stageR * 0.85, y: stageR * 0.85 },
        { x: -1200, y: stageR * 0.85 },
      ];
      solids.push(
        makeExtrudedPolygonSolid(nextId(), layerId, "#475569", stageLoop, 0, 900, "stage-podium"),
      );

      for (let i = 0; i < rowCount; i++) {
        const r = startR + i * rowDepth;
        const z = i * riserStep + i * i * rakeBoost;
        const prevZ = i === 0 ? 0 : (i - 1) * riserStep + (i - 1) * (i - 1) * rakeBoost;
        if (z > maxZ) maxZ = z;
        const segs = 12;
        const verts: { x: number; y: number; bulge: number }[] = [];
        const innerPts: Point[] = [];
        const outerPts: Point[] = [];
        const rOuter = r + rowDepth * 0.92;
        for (let s = 0; s <= segs; s++) {
          const ang = -arcRad * 0.5 + (arcRad * s) / segs;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          verts.push({ x: ca * r, y: sa * r, bulge: 0 });
          innerPts.push({ x: ca * r, y: sa * r });
          outerPts.push({ x: ca * rOuter, y: sa * rOuter });
        }
        rows.push({
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          color: "#6366f1",
          closed: false,
          elevation: z,
          vertices: verts,
        });

        // Curved stepped 3D riser solid for row `i`
        const riserLoop: Point[] = [...innerPts, ...outerPts.reverse()];
        solids.push(
          makeExtrudedPolygonSolid(
            nextId(),
            layerId,
            i % 2 === 0 ? "#4f46e5" : "#6366f1",
            riserLoop,
            Math.max(0, prevZ - 80),
            z + 180,
            "tier-riser-" + String(i + 1),
          ),
        );

        const arcLen = r * arcRad;
        const seatsInRow = Math.max(4, Math.floor(arcLen / 550));
        totalSeats += seatsInRow;
        seats.push({ x: r, y: 0 });
      }

      // Angled 3D overhead acoustic reflector canopy suspended above stage + front bowl
      const canopyW = (startR + rowCount * rowDepth * 0.55) * Math.sin(arcRad * 0.45);
      const canopyZFront = Math.max(5800, maxZ + 4400);
      const canopyZBack = canopyZFront + 1400;
      solids.push(
        makeQuadSlabSolid(
          nextId(),
          layerId,
          "#d97706",
          [
            { x: startR * 0.35, y: -canopyW, z: canopyZFront },
            { x: startR + rowCount * rowDepth * 0.65, y: -canopyW * 1.15, z: canopyZBack },
            { x: startR + rowCount * rowDepth * 0.65, y: canopyW * 1.15, z: canopyZBack },
            { x: startR * 0.35, y: canopyW, z: canopyZFront },
          ],
          160,
          "acoustic-canopy",
        ),
      );

      return {
        outputs: {
          rows: value("curve", rows),
          seats: value("point", seats),
          seatCount: value("number", [totalSeats]),
          maxBowlHeightMm: value("number", [Math.round(maxZ)]),
          solids: value("solid", solids),
        },
      };
    },
  },

  {
    type: "sightlineCheck",
    inputs: [
      { name: "seats", kind: "point" },
      { name: "riserStepMm", kind: "number" },
    ],
    outputs: [
      { name: "rays", kind: "curve" },
      { name: "minCValueMm", kind: "number" },
      { name: "meanCValueMm", kind: "number" },
      { name: "passPct", kind: "number" },
      { name: "tubes", kind: "solid" },
    ],
    params: {
      focalHeightMm: 950,
      riserStepMm: 220,
      rakeBoostMm: 18,
    },
    run({ inputs, params, nextId, layerId }) {
      const pts = (inputs.seats?.items ?? []) as Point[];
      if (pts.length < 2) {
        return {
          outputs: {
            rays: value("curve", []),
            minCValueMm: value("number", [0]),
            meanCValueMm: value("number", [0]),
            passPct: value("number", [0]),
            tubes: value("solid", []),
          },
        };
      }
      const focalZ = Number(params.focalHeightMm ?? 950);
      const riserStep = Math.max(
        80,
        Number(inputs.riserStepMm?.items?.[0] ?? params.riserStepMm ?? 220),
      );
      const rakeBoost = Math.max(0, Number(params.rakeBoostMm ?? 18));

      const tierInputs =
        pts.length >= 2
          ? pts.map((p, idx) => ({
              distanceMm: Math.max(2000, Math.hypot(p.x, p.y)),
              eyeElevationMm: 1150 + idx * riserStep + idx * idx * rakeBoost,
            }))
          : Array.from({ length: 10 }, (_, idx) => ({
              distanceMm: 5000 + idx * 950,
              eyeElevationMm: 1150 + idx * riserStep + idx * idx * rakeBoost,
            }));

      const report = computeAuditoriumSightlines(
        { x: 0, y: 0, z: focalZ },
        tierInputs,
        nextId,
        layerId,
      );

      // True 3D oblique sightline prism tubes pitching from raked seat eye down to stage focal target
      const tubes: SolidEntity[] = report.rows.map((tier, idx) => {
        const col =
          tier.cValueMm >= 60 ? "#22c55e" : tier.cValueMm >= 0 ? "#f59e0b" : "#ef4444";
        const ySpread = (idx - (report.rows.length - 1) * 0.5) * 180;
        return makeTubePathSolid(
          nextId(),
          layerId,
          col,
          [
            { x: tier.distanceMm, y: ySpread, z: tier.eyeElevationMm },
            { x: 0, y: 0, z: focalZ },
          ],
          42,
          "sightline-3d-" + String(idx + 1),
        );
      });

      return {
        outputs: {
          rays: value("curve", [...report.rayEntities]),
          minCValueMm: value("number", [report.minCValueMm]),
          meanCValueMm: value("number", [report.meanCValueMm]),
          passPct: value("number", [report.passPct]),
          tubes: value("solid", tubes),
        },
      };
    },
  },

  {
    type: "isovist2d",
    inputs: [
      { name: "origin", kind: "point" },
      { name: "obstacles", kind: "curve" },
    ],
    outputs: [
      { name: "viewshed", kind: "curve" },
      { name: "visibleAreaM2", kind: "number" },
      { name: "occlusivityPct", kind: "number" },
    ],
    params: {
      rayCount: 64,
      maxRadiusMm: 14000,
    },
    run({ inputs, params, nextId, layerId }) {
      const origin = inputs.origin?.items?.[0] as Point | undefined;
      if (!origin) {
        return {
          outputs: {
            viewshed: value("curve", []),
            visibleAreaM2: value("number", [0]),
            occlusivityPct: value("number", [0]),
          },
        };
      }
      const obstacles = extractSegments((inputs.obstacles?.items ?? []) as unknown[]);
      const rayCount = Math.max(24, Math.min(180, Math.round(Number(params.rayCount ?? 64))));
      const maxRadiusMm = Math.max(2000, Number(params.maxRadiusMm ?? 14000));

      const iso = computeIsovist2D(origin, obstacles, nextId, {
        rayCount,
        maxRadiusMm,
        layerId,
      });

      return {
        outputs: {
          viewshed: value("curve", [...iso.entities]),
          visibleAreaM2: value("number", [iso.visibleAreaM2]),
          occlusivityPct: value("number", [iso.occlusivityPct]),
        },
      };
    },
  },

  {
    type: "acousticRayTrace",
    inputs: [
      { name: "seats", kind: "point" },
      { name: "ceilingHeightMm", kind: "number" },
      { name: "reflectorTiltDeg", kind: "number" },
    ],
    outputs: [
      { name: "rayPaths", kind: "curve" },
      { name: "clarityC80Db", kind: "number" },
      { name: "definitionD50Pct", kind: "number" },
      { name: "lateralLf80Pct", kind: "number" },
      { name: "edtSec", kind: "number" },
      { name: "tubes", kind: "solid" },
    ],
    params: {
      ceilingHeightMm: 9500,
      hallWidthMm: 18000,
      reflectorTiltDeg: 8,
      wallAbsorption: 0.14,
      rayCount: 16,
    },
    run({ inputs, params, nextId, layerId }) {
      const seats = (inputs.seats?.items ?? []) as Point[];
      if (seats.length === 0) {
        return {
          outputs: {
            rayPaths: value("curve", []),
            clarityC80Db: value("number", [0]),
            definitionD50Pct: value("number", [0]),
            lateralLf80Pct: value("number", [0]),
            edtSec: value("number", [0]),
            tubes: value("solid", []),
          },
        };
      }
      const ceilH = Math.max(
        4000,
        Number(inputs.ceilingHeightMm?.items?.[0] ?? params.ceilingHeightMm ?? 9500),
      );
      const hallW = Math.max(8000, Number(params.hallWidthMm ?? 18000));
      const tiltDeg = Number(inputs.reflectorTiltDeg?.items?.[0] ?? params.reflectorTiltDeg ?? 8);
      const alpha = Math.max(0.04, Math.min(0.85, Number(params.wallAbsorption ?? 0.14)));
      const rayCount = Math.max(8, Math.min(40, Math.round(Number(params.rayCount ?? 16))));

      const maxSeatX =
        seats.length > 0 ? Math.max(...seats.map((p) => p.x)) : 16000;
      const hallLen = Math.max(12000, maxSeatX + 3000);
      const halfW = hallW * 0.5;
      const srcX = 1800;
      const srcY = 0;

      const rayPaths: PolylineEntity[] = [];
      const tubes: SolidEntity[] = [];
      let earlyEnergy = 0;
      let early50Energy = 0;
      let lateralEnergy = 0;
      let lateEnergy = 0;
      const tiltRad = (tiltDeg * Math.PI) / 180;
      const srcZ = 1600;

      for (let i = 0; i < rayCount; i++) {
        const frac = (i + 0.5) / rayCount;
        const ang = (-0.42 + frac * 0.84) * Math.PI;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);

        // First wall reflection (sidewall or rear wall)
        const tSide =
          Math.abs(dy) > 1e-4 ? ((dy > 0 ? halfW : -halfW) - srcY) / dy : Infinity;
        const tRear = dx > 1e-4 ? (hallLen - srcX) / dx : Infinity;
        const t1 = Math.min(tSide, tRear);
        const hitX = srcX + dx * t1;
        const hitY = srcY + dy * t1;

        // Second bounce back into audience zone
        const rdx = tRear < tSide ? -dx : dx;
        const rdy = tSide <= tRear ? -dy : dy;
        const t2 = Math.min(hallLen * 0.65, 11000);
        const endX = Math.max(2500, Math.min(hallLen - 500, hitX + rdx * t2));
        const endY = Math.max(-halfW + 400, Math.min(halfW - 400, hitY + rdy * t2));

        // True 3D bounce height: alternate overhead tilted canopy reflections and lateral sidewall reflections
        const isCanopyBounce = i % 2 === 0;
        const bounceX = isCanopyBounce ? srcX + (endX - srcX) * 0.45 : hitX;
        const bounceY = isCanopyBounce ? endY * 0.45 : hitY;
        const bounceZ = isCanopyBounce
          ? Math.max(4200, ceilH - (bounceX - srcX) * Math.tan(tiltRad) * 0.18)
          : ceilH * 0.52;
        const seatZ = 1200 + Math.max(0, (endX - 4500) * 0.24);

        const pathMm =
          Math.hypot(bounceX - srcX, bounceY - srcY, bounceZ - srcZ) +
          Math.hypot(endX - bounceX, endY - bounceY, seatZ - bounceZ);
        const directMm = Math.hypot(endX - srcX, endY - srcY, seatZ - srcZ);
        const delayMs = ((pathMm - directMm) / 343_000) * 1000;
        const e = Math.pow(1 - alpha, 1.5) * (1 + Math.max(0, tiltDeg) * 0.015);

        if (delayMs <= 50) early50Energy += e;
        if (delayMs <= 80) {
          earlyEnergy += e;
          if (!isCanopyBounce) lateralEnergy += e * 0.72;
        } else {
          lateEnergy += e;
        }

        const color =
          delayMs < 15 ? "#06b6d4" : delayMs < 50 ? "#22c55e" : delayMs < 80 ? "#f59e0b" : "#ef4444";
        rayPaths.push({
          id: nextId(),
          type: "polyline",
          layerId,
          ...DEFAULT_APPEARANCE,
          color,
          closed: false,
          elevation: Math.round(bounceZ * 0.45),
          vertices: [
            { x: srcX, y: srcY, bulge: 0 },
            { x: bounceX, y: bounceY, bulge: 0 },
            { x: endX, y: endY, bulge: 0 },
          ],
        });
        tubes.push(
          makeTubePathSolid(
            nextId(),
            layerId,
            color,
            [
              { x: srcX, y: srcY, z: srcZ },
              { x: bounceX, y: bounceY, z: bounceZ },
              { x: endX, y: endY, z: seatZ },
            ],
            52,
            "acoustic-ray-3d-" + String(i + 1),
          ),
        );
      }

      // Add baseline diffuse reverberant tail scaled by hall volume & absorption
      const volM3 = (hallLen / 1000) * (hallW / 1000) * (ceilH / 1000);
      const areaM2 =
        2 * ((hallLen / 1000) * (hallW / 1000) + (hallLen / 1000) * (ceilH / 1000) + (hallW / 1000) * (ceilH / 1000));
      const sabineRt = (0.161 * volM3) / Math.max(10, areaM2 * (alpha + 0.18));
      const edtSec = Math.round(Math.max(0.45, Math.min(3.4, sabineRt * 0.92)) * 100) / 100;

      const tailEnergy = Math.max(0.2, lateEnergy + sabineRt * 1.4);
      const clarityC80Db =
        Math.round(10 * Math.log10((earlyEnergy + 1.5) / tailEnergy) * 10) / 10;
      const definitionD50Pct =
        Math.round(((early50Energy + 1.2) / (earlyEnergy + tailEnergy + 1.2)) * 1000) / 10;
      const lateralLf80Pct =
        Math.round((lateralEnergy / Math.max(0.1, earlyEnergy + 1.0)) * 1000) / 10;

      return {
        outputs: {
          rayPaths: value("curve", rayPaths),
          clarityC80Db: value("number", [clarityC80Db]),
          definitionD50Pct: value("number", [definitionD50Pct]),
          lateralLf80Pct: value("number", [lateralLf80Pct]),
          edtSec: value("number", [edtSec]),
          tubes: value("solid", tubes),
        },
      };
    },
  },
];
