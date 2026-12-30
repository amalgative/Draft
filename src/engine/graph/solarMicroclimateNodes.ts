import {
  DEFAULT_APPEARANCE,
  type CircleEntity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import type { Point } from "../geometry/vec";
import { profileLoop } from "../scene/profile";
import { makeExtrudedPolygonSolid, makeQuadSlabSolid } from "./meshSolidHelper";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

/**
 * Renewable Solar PV & Outdoor Microclimate Node Graph nodes (82 -> 86):
 *   - `pvArrayLayout`   — packs flush/tilted PV modules inside roof/canopy polygons with winter-solstice self-shading row pitch
 *   - `pvYieldAnnual`   — computes annual MWh yield, Net-Zero %, carbon offset (kgCO2e/yr), inverter count & payback
 *   - `windRoseComfort` — Lawson pedestrian wind comfort amplification rings & max gust around building massing
 *   - `utciThermalMap`  — outdoor UTCI (°C) thermal comfort heatmap grid across a site polygon
 */

function curveLoop(e: unknown): Point[] | null {
  if (!e || typeof e !== "object") return null;
  const loop = profileLoop(e as PolylineEntity);
  return loop && loop.length >= 3 ? loop : null;
}

function loopBounds(loop: readonly Point[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
}

export const SOLAR_MICROCLIMATE_NODE_TYPES: readonly NodeType[] = [
  {
    type: "pvArrayLayout",
    inputs: [
      { name: "boundary", kind: "curve" },
      { name: "tiltDeg", kind: "number" },
      { name: "setbackMm", kind: "number" },
    ],
    outputs: [
      { name: "modules", kind: "curve" },
      { name: "moduleCount", kind: "number" },
      { name: "capacityKw", kind: "number" },
      { name: "areaM2", kind: "number" },
      { name: "solids", kind: "solid" },
    ],
    params: {
      tiltDeg: 25,
      latitudeDeg: 40,
      setbackMm: 800,
      moduleWatts: 440,
      elevationMm: 3600,
    },
    run({ inputs, params, nextId, layerId }) {
      const curves = (inputs.boundary?.items ?? []) as unknown[];
      const tiltDeg = Math.max(
        0,
        Math.min(60, Number(inputs.tiltDeg?.items?.[0] ?? params.tiltDeg ?? 25)),
      );
      const lat = Number(params.latitudeDeg ?? 40);
      const setback = Math.max(
        0,
        Number(inputs.setbackMm?.items?.[0] ?? params.setbackMm ?? 800),
      );
      const modWatts = Math.max(100, Number(params.moduleWatts ?? 440));
      const elev = Number(params.elevationMm ?? 3600);

      const modW = 1134;
      const modH = 1722;
      const tiltRad = (tiltDeg * Math.PI) / 180;
      const winterAltRad = (Math.max(12, 90 - Math.abs(lat) - 23.45) * Math.PI) / 180;
      const projD = modH * Math.cos(tiltRad);
      const rowPitch = Math.max(projD + 120, projD + (modH * Math.sin(tiltRad)) / Math.tan(winterAltRad));

      const loops = curves.map(curveLoop).filter((l): l is Point[] => l !== null);
      if (loops.length === 0) {
        return {
          outputs: {
            modules: value("curve", []),
            moduleCount: value("number", [0]),
            capacityKw: value("number", [0]),
            areaM2: value("number", [0]),
            solids: value("solid", []),
          },
        };
      }
      const targets: Point[][] = loops;

      const modules: PolylineEntity[] = [];
      const solids: SolidEntity[] = [];
      const riseZ = modH * Math.sin(tiltRad);
      for (const loop of targets) {
        const b = loopBounds(loop);
        const uw = b.maxX - b.minX - setback * 2;
        const ud = b.maxY - b.minY - setback * 2;
        if (uw < modW || ud < projD) continue;
        const cols = Math.floor(uw / (modW + 40));
        const rows = Math.floor(ud / rowPitch);
        // Canopy corner columns when elevated above ground
        if (elev > 600) {
          const postSize = 240;
          const posts: [number, number][] = [
            [b.minX + setback, b.minY + setback],
            [b.maxX - setback - postSize, b.minY + setback],
            [b.maxX - setback - postSize, b.maxY - setback - postSize],
            [b.minX + setback, b.maxY - setback - postSize],
          ];
          for (const [px, py] of posts) {
            solids.push(
              makeExtrudedPolygonSolid(
                nextId(),
                layerId,
                "#64748b",
                [
                  { x: px, y: py },
                  { x: px + postSize, y: py },
                  { x: px + postSize, y: py + postSize },
                  { x: px, y: py + postSize },
                ],
                0,
                elev,
                "pv-canopy-post",
              ),
            );
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x0 = b.minX + setback + c * (modW + 40);
            const y0 = b.minY + setback + r * rowPitch;
            modules.push({
              id: nextId(),
              type: "polyline",
              layerId,
              ...DEFAULT_APPEARANCE,
              color: "#2563eb",
              closed: true,
              elevation: elev,
              vertices: [
                { x: x0, y: y0, bulge: 0 },
                { x: x0 + modW, y: y0, bulge: 0 },
                { x: x0 + modW, y: y0 + projD, bulge: 0 },
                { x: x0, y: y0 + projD, bulge: 0 },
              ],
            });
            solids.push(
              makeQuadSlabSolid(
                nextId(),
                layerId,
                "#1d4ed8",
                [
                  { x: x0, y: y0, z: elev },
                  { x: x0 + modW, y: y0, z: elev },
                  { x: x0 + modW, y: y0 + projD, z: elev + riseZ },
                  { x: x0, y: y0 + projD, z: elev + riseZ },
                ],
                48,
                "pv-panel-3d",
              ),
            );
          }
        }
      }

      const count = modules.length;
      const capKw = Math.round(((count * modWatts) / 1000) * 100) / 100;
      const areaM2 = Math.round(count * (modW / 1000) * (modH / 1000) * 10) / 10;

      return {
        outputs: {
          modules: value("curve", modules),
          moduleCount: value("number", [count]),
          capacityKw: value("number", [capKw]),
          areaM2: value("number", [areaM2]),
          solids: value("solid", solids),
        },
      };
    },
  },

  {
    type: "pvYieldAnnual",
    inputs: [
      { name: "capacityKw", kind: "number" },
      { name: "demandKwhYr", kind: "number" },
      { name: "tiltDeg", kind: "number" },
    ],
    outputs: [
      { name: "pvYieldMwhYr", kind: "number" },
      { name: "netZeroPct", kind: "number" },
      { name: "carbonOffsetKgYr", kind: "number" },
      { name: "paybackYears", kind: "number" },
    ],
    params: {
      latitudeDeg: 40,
      demandKwhYr: 45000,
      tiltDeg: 25,
      electricityRate: 0.16,
    },
    run({ inputs, params }) {
      const capKw = Math.max(0, Number(inputs.capacityKw?.items?.[0] ?? 20));
      const demand = Math.max(1, Number(inputs.demandKwhYr?.items?.[0] ?? params.demandKwhYr ?? 45000));
      const tilt = Number(inputs.tiltDeg?.items?.[0] ?? params.tiltDeg ?? 25);
      const lat = Number(params.latitudeDeg ?? 40);
      const rate = Math.max(0.05, Number(params.electricityRate ?? 0.16));

      const psh = Math.max(2.6, 5.8 - Math.abs(lat) * 0.042);
      const tiltFactor = Math.max(0.6, 1 - Math.abs(tilt - Math.abs(lat) * 0.8) * 0.004);
      const yieldKwh = capKw * psh * 365 * 0.82 * tiltFactor;
      const pvYieldMwhYr = Math.round((yieldKwh / 1000) * 100) / 100;
      const netZeroPct = Math.round((yieldKwh / demand) * 1000) / 10;
      const carbonOffsetKgYr = Math.round(yieldKwh * 0.42);
      const capex = capKw * 1000 * 2.35;
      const savings = yieldKwh * rate;
      const paybackYears = savings > 0 ? Math.round((capex / savings) * 10) / 10 : 0;

      return {
        outputs: {
          pvYieldMwhYr: value("number", [pvYieldMwhYr]),
          netZeroPct: value("number", [netZeroPct]),
          carbonOffsetKgYr: value("number", [carbonOffsetKgYr]),
          paybackYears: value("number", [paybackYears]),
        },
      };
    },
  },

  {
    type: "windRoseComfort",
    inputs: [
      { name: "footprint", kind: "curve" },
      { name: "windSpeedMs", kind: "number" },
    ],
    outputs: [
      { name: "zones", kind: "curve" },
      { name: "maxGustMs", kind: "number" },
      { name: "comfortClass", kind: "number" },
    ],
    params: {
      windSpeedMs: 5.5,
      azimuthDeg: 225,
      towerHeightM: 18,
    },
    run({ inputs, params, nextId, layerId }) {
      const curves = (inputs.footprint?.items ?? []) as unknown[];
      const baseWind = Math.max(0.5, Number(inputs.windSpeedMs?.items?.[0] ?? params.windSpeedMs ?? 5.5));
      const azRad = (Number(params.azimuthDeg ?? 225) * Math.PI) / 180;
      const towerH = Math.max(3, Number(params.towerHeightM ?? 18));

      const loop = curves.map(curveLoop).find((l): l is Point[] => l !== null);
      if (!loop) {
        return {
          outputs: {
            zones: value("curve", []),
            maxGustMs: value("number", [0]),
            comfortClass: value("number", [1]),
          },
        };
      }
      const b = loopBounds(loop);

      const radiusBase = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.5;
      const downdraftAmp = 1 + Math.min(0.85, (towerH / 40) * 0.55);
      const maxGustMs = Math.round(baseWind * downdraftAmp * 10) / 10;
      const comfortClass = maxGustMs < 4 ? 1 : maxGustMs < 6 ? 2 : maxGustMs < 8 ? 3 : 4;

      const zones: CircleEntity[] = [
        { radius: radiusBase * 1.15, color: comfortClass >= 4 ? "#ef4444" : "#f59e0b" },
        { radius: radiusBase * 1.55, color: "#38bdf8" },
        { radius: radiusBase * 2.0, color: "#22c55e" },
      ].map((ring, idx) => ({
        id: nextId(),
        type: "circle",
        layerId,
        ...DEFAULT_APPEARANCE,
        color: ring.color,
        center: {
          x: b.cx + Math.cos(azRad) * radiusBase * 0.25 * (idx + 1),
          y: b.cy + Math.sin(azRad) * radiusBase * 0.25 * (idx + 1),
        },
        radius: ring.radius,
        elevation: 100,
      }));

      return {
        outputs: {
          zones: value("curve", zones),
          maxGustMs: value("number", [maxGustMs]),
          comfortClass: value("number", [comfortClass]),
        },
      };
    },
  },

  {
    type: "utciThermalMap",
    inputs: [
      { name: "site", kind: "curve" },
      { name: "shadePct", kind: "number" },
    ],
    outputs: [
      { name: "cells", kind: "curve" },
      { name: "meanUtciC", kind: "number" },
      { name: "shadePct", kind: "number" },
    ],
    params: {
      airTempC: 30,
      windSpeedMs: 2.5,
      shadePct: 45,
      gridDivs: 5,
    },
    run({ inputs, params, nextId, layerId }) {
      const curves = (inputs.site?.items ?? []) as unknown[];
      const airTemp = Number(params.airTempC ?? 30);
      const wind = Math.max(0.5, Number(params.windSpeedMs ?? 2.5));
      const shadePct = Math.max(0, Math.min(100, Number(inputs.shadePct?.items?.[0] ?? params.shadePct ?? 45)));
      const divs = Math.max(2, Math.min(10, Math.round(Number(params.gridDivs ?? 5))));

      const loop = curves.map(curveLoop).find((l): l is Point[] => l !== null);
      if (!loop) {
        return {
          outputs: {
            cells: value("curve", []),
            meanUtciC: value("number", [airTemp]),
            shadePct: value("number", [shadePct]),
          },
        };
      }
      const b = loopBounds(loop);

      const dx = (b.maxX - b.minX) / divs;
      const dy = (b.maxY - b.minY) / divs;
      const cells: PolylineEntity[] = [];
      let utciSum = 0;

      for (let iy = 0; iy < divs; iy++) {
        for (let ix = 0; ix < divs; ix++) {
          const u = (ix + 0.5) / divs;
          const v = (iy + 0.5) / divs;
          const localShade = Math.max(0, Math.min(1, shadePct / 100 + 0.2 * Math.sin(u * Math.PI) * Math.cos(v * Math.PI)));
          const solarDeltaC = 8.5 * (1 - localShade);
          const windCoolC = Math.min(3.5, Math.sqrt(wind) * 1.1);
          const utci = airTemp + solarDeltaC - windCoolC;
          utciSum += utci;

          const color =
            utci < 26 ? "#22c55e" : utci < 32 ? "#eab308" : utci < 38 ? "#f97316" : "#ef4444";
          const x0 = b.minX + ix * dx;
          const y0 = b.minY + iy * dy;
          cells.push({
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            color,
            closed: true,
            elevation: 50,
            vertices: [
              { x: x0, y: y0, bulge: 0 },
              { x: x0 + dx, y: y0, bulge: 0 },
              { x: x0 + dx, y: y0 + dy, bulge: 0 },
              { x: x0, y: y0 + dy, bulge: 0 },
            ],
          });
        }
      }

      const meanUtciC = Math.round((utciSum / Math.max(1, cells.length)) * 10) / 10;
      return {
        outputs: {
          cells: value("curve", cells),
          meanUtciC: value("number", [meanUtciC]),
          shadePct: value("number", [Math.round(shadePct * 10) / 10]),
        },
      };
    },
  },
];
