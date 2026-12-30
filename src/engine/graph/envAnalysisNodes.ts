import { solarPosition } from "../render3d/solarCalc";
import { curveLength } from "../geometry/along";
import { type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import { profileLoop } from "../scene/profile";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

/** ICE-v3 approximate embodied carbon density (kg CO2e per cubic metre of material). */
export const CARBON_DENSITY_KG_M3: Readonly<Record<string, number>> = {
  concrete: 340,
  steel: 14500,
  timber: 120,
  clt: 110,
  brick: 440,
  glass: 3100,
  aluminum: 18500,
  stone: 180,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Map normalized `0..1` irradiance/exposure into a crisp blue -> cyan -> green -> amber -> red hex. */
export function falseColorRampHex(t: number): string {
  const c = clamp01(t);
  const stops: readonly (readonly [number, number, number])[] = [
    [37, 99, 235],   // 0.00 deep blue
    [6, 182, 212],   // 0.25 cyan
    [34, 197, 94],   // 0.50 green
    [245, 158, 11],  // 0.75 amber
    [239, 68, 68],   // 1.00 red
  ];
  const scaled = c * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx]!;
  const b = stops[idx + 1]!;
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return "#" + hex(r) + hex(g) + hex(bl);
}

function polygonAreaMm2(pts: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function polygonPerimeterMm(pts: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

function curveOutwardNormal2D(e: Entity): { nx: number; ny: number } | null {
  if (e.type === "line") {
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return null;
    return { nx: dy / len, ny: -dx / len };
  }
  return null;
}

function rayIntersectsSegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  maxDist: number,
): boolean {
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return false;
  const qx = ax - ox;
  const qy = ay - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  return t > 1 && t <= maxDist && u >= 0 && u <= 1;
}

function entitySegments(e: Entity): { a: Point; b: Point }[] {
  if (e.type === "line") return [{ a: e.a, b: e.b }];
  const loop = profileLoop(e);
  if (loop && loop.length >= 2) {
    const out: { a: Point; b: Point }[] = [];
    for (let i = 0; i < loop.length; i++) {
      out.push({ a: loop[i]!, b: loop[(i + 1) % loop.length]! });
    }
    return out;
  }
  if (e.type === "polyline" && e.vertices.length >= 2) {
    const out: { a: Point; b: Point }[] = [];
    for (let i = 0; i < e.vertices.length - 1; i++) {
      out.push({ a: e.vertices[i]!, b: e.vertices[i + 1]! });
    }
    return out;
  }
  return [];
}

/**
 * Four pure environmental, solar/daylight, and embodied-carbon analysis nodes:
 * `solarIrradiance`, `daylightFactor`, `shadowHours`, and `embodiedCarbonKg`.
 * Zero `src/bim/` imports; integrates with `solarPosition` and `DesignOptions`.
 */
export const ENV_ANALYSIS_NODE_TYPES: readonly NodeType[] = [
  {
    type: "solarIrradiance",
    inputs: [curve("curve"), point("point")],
    outputs: [num("kwhM2"), num("peakWm2"), curve("heatmap")],
    params: { latitude: 37.77, month: 6, day: 21, northOffset: 0, shading: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const curves = (inputs.curve?.items ?? []) as Entity[];
      const pts = (inputs.point?.items ?? []) as Point[];
      const lat = Number(params.latitude ?? 37.77);
      const month = Number(params.month ?? 6);
      const day = Number(params.day ?? 21);
      const northOffset = Number(params.northOffset ?? 0);
      const shading = clamp01(Number(params.shading ?? 0));

      const hourly: { dni: number; dhi: number; sx: number; sy: number; sz: number }[] = [];
      for (let h = 6; h <= 18; h++) {
        const s = solarPosition({ latitudeDeg: lat, month, day, hour: h, northOffsetDeg: northOffset });
        if (!s.isDaylight || s.elevationDeg <= 0) continue;
        const elRad = (s.elevationDeg * Math.PI) / 180;
        const azRad = (s.azimuthDeg * Math.PI) / 180;
        const dni = 920 * Math.pow(0.72, 1 / Math.max(0.15, Math.sin(elRad)));
        const dhi = 110 * Math.sin(elRad);
        hourly.push({
          dni,
          dhi,
          sx: Math.sin(azRad) * Math.cos(elRad),
          sy: Math.cos(azRad) * Math.cos(elRad),
          sz: Math.sin(elRad),
        });
      }

      const kwhList: number[] = [];
      const peakList: number[] = [];
      const heatmap: Entity[] = [];

      const evaluateSurface = (normal2D: { nx: number; ny: number } | null): { kwh: number; peak: number } => {
        let totalWh = 0;
        let peakW = 0;
        for (const h of hourly) {
          const cosInc = normal2D
            ? Math.max(0, normal2D.nx * h.sx + normal2D.ny * h.sy)
            : Math.max(0, h.sz);
          const irr = (h.dni * cosInc + h.dhi * (normal2D ? 0.5 : 1)) * (1 - shading);
          totalWh += irr;
          if (irr > peakW) peakW = irr;
        }
        return {
          kwh: Math.round((totalWh / 1000) * 100) / 100,
          peak: Math.round(peakW * 10) / 10,
        };
      };

      if (curves.length > 0) {
        for (const e of curves) {
          const res = evaluateSurface(curveOutwardNormal2D(e));
          kwhList.push(res.kwh);
          peakList.push(res.peak);
          const color = falseColorRampHex(res.kwh / 8.5);
          heatmap.push({ ...e, id: nextId(), layerId, color } as Entity);
        }
      } else if (pts.length > 0) {
        const res = evaluateSurface(null);
        const color = falseColorRampHex(res.kwh / 8.5);
        for (const p of pts) {
          kwhList.push(res.kwh);
          peakList.push(res.peak);
          const r = 120;
          const swatch: PolylineEntity = {
            id: nextId(),
            type: "polyline",
            layerId,
            ...DEFAULT_APPEARANCE,
            color,
            closed: true,
            vertices: [
              { x: p.x - r, y: p.y - r, bulge: 0 },
              { x: p.x + r, y: p.y - r, bulge: 0 },
              { x: p.x + r, y: p.y + r, bulge: 0 },
              { x: p.x - r, y: p.y + r, bulge: 0 },
            ],
          };
          heatmap.push(swatch);
        }
      } else {
        const res = evaluateSurface(null);
        kwhList.push(res.kwh);
        peakList.push(res.peak);
      }

      return {
        outputs: {
          kwhM2: value("number", kwhList),
          peakWm2: value("number", peakList),
          heatmap: value("curve", heatmap),
        },
        truncated: false,
      };
    },
  },
  {
    type: "daylightFactor",
    inputs: [curve("room"), curve("glazing")],
    outputs: [num("dfPct"), num("wwrPct")],
    params: { glazingRatio: 0.25, visibleTransmittance: 0.72, reflectance: 0.5, ceilingHeight: 3000 },
    run: ({ inputs, params }) => {
      const rooms = (inputs.room?.items ?? []) as Entity[];
      const glazing = (inputs.glazing?.items ?? []) as Entity[];
      const defaultWwr = clamp01(Number(params.glazingRatio ?? 0.25));
      const tau = clamp01(Number(params.visibleTransmittance ?? 0.72));
      const refl = Math.max(0.05, Math.min(0.92, Number(params.reflectance ?? 0.5)));
      const ceilH = Math.max(1500, Number(params.ceilingHeight ?? 3000));

      let totalGlazingLenMm = 0;
      for (const g of glazing) {
        const len = curveLength(g);
        if (len !== null && Number.isFinite(len)) totalGlazingLenMm += len;
      }

      const dfList: number[] = [];
      const wwrList: number[] = [];

      for (const rm of rooms) {
        const loop = profileLoop(rm);
        if (!loop || loop.length < 3) continue;
        const floorAreaM2 = polygonAreaMm2(loop) / 1e6;
        const perimM = polygonPerimeterMm(loop) / 1000;
        const wallAreaM2 = perimM * (ceilH / 1000);
        if (floorAreaM2 <= 1e-6 || wallAreaM2 <= 1e-6) continue;

        const wwr =
          totalGlazingLenMm > 0
            ? clamp01(((totalGlazingLenMm / 1000) * Math.min(2.1, ceilH / 1000)) / wallAreaM2)
            : defaultWwr;
        const glazingAreaM2 = wallAreaM2 * wwr;
        const totalSurfaceM2 = 2 * floorAreaM2 + wallAreaM2;
        const df = (tau * glazingAreaM2 * 65) / (totalSurfaceM2 * (1 - refl * refl));
        dfList.push(Math.round(df * 100) / 100);
        wwrList.push(Math.round(wwr * 1000) / 10);
      }

      return {
        outputs: { dfPct: value("number", dfList), wwrPct: value("number", wwrList) },
        truncated: false,
      };
    },
  },
  {
    type: "shadowHours",
    inputs: [point("point"), curve("obstruction")],
    outputs: [num("hours"), num("sunFraction")],
    params: { latitude: 37.77, month: 12, day: 21, northOffset: 0, obstacleHeight: 9000 },
    run: ({ inputs, params }) => {
      const pts = (inputs.point?.items ?? []) as Point[];
      const obs = (inputs.obstruction?.items ?? []) as Entity[];
      const lat = Number(params.latitude ?? 37.77);
      const month = Number(params.month ?? 12);
      const day = Number(params.day ?? 21);
      const northOffset = Number(params.northOffset ?? 0);
      const obsH = Math.max(100, Number(params.obstacleHeight ?? 9000));

      const segs = obs.flatMap(entitySegments);
      const sunSteps: { dx: number; dy: number; reach: number }[] = [];
      for (let h = 7; h <= 17; h++) {
        const s = solarPosition({ latitudeDeg: lat, month, day, hour: h, northOffsetDeg: northOffset });
        if (!s.isDaylight || s.elevationDeg <= 2) continue;
        const azRad = (s.azimuthDeg * Math.PI) / 180;
        const elRad = (s.elevationDeg * Math.PI) / 180;
        sunSteps.push({
          dx: Math.sin(azRad),
          dy: Math.cos(azRad),
          reach: obsH / Math.tan(elRad),
        });
      }

      const hoursOut: number[] = [];
      const sunFracOut: number[] = [];
      const totalDaylight = Math.max(1, sunSteps.length);

      for (const p of pts) {
        let shaded = 0;
        for (const step of sunSteps) {
          let blocked = false;
          for (const seg of segs) {
            if (
              rayIntersectsSegment(
                p.x,
                p.y,
                step.dx,
                step.dy,
                seg.a.x,
                seg.a.y,
                seg.b.x,
                seg.b.y,
                step.reach,
              )
            ) {
              blocked = true;
              break;
            }
          }
          if (blocked) shaded++;
        }
        hoursOut.push(shaded);
        sunFracOut.push(Math.round(((totalDaylight - shaded) / totalDaylight) * 1000) / 1000);
      }

      return {
        outputs: { hours: value("number", hoursOut), sunFraction: value("number", sunFracOut) },
        truncated: false,
      };
    },
  },
  {
    type: "embodiedCarbonKg",
    inputs: [sol("solid"), curve("curve")],
    outputs: [num("kgCO2e"), num("kgPerM2")],
    params: { material: "concrete", thickness: 250 },
    run: ({ inputs, params }) => {
      const solids = (inputs.solid?.items ?? []) as SolidEntity[];
      const curves = (inputs.curve?.items ?? []) as Entity[];
      const matKey = String(params.material ?? "concrete").trim().toLowerCase();
      const density = CARBON_DENSITY_KG_M3[matKey] ?? CARBON_DENSITY_KG_M3.concrete!;
      const fallbackThickM = Math.max(0.01, Number(params.thickness ?? 250) / 1000);

      let totalVolM3 = 0;
      let totalAreaM2 = 0;

      for (const s of solids) {
        if (s.primitive.kind === "extrusion") {
          const areaM2 = polygonAreaMm2(s.primitive.loop) / 1e6;
          const hM = Math.abs(s.primitive.height) / 1000;
          totalAreaM2 += areaM2;
          totalVolM3 += areaM2 * hM;
        } else if (s.primitive.kind === "loft" && s.primitive.sections.length >= 2) {
          const secs = s.primitive.sections;
          totalAreaM2 += polygonAreaMm2(secs[0]!.loop) / 1e6;
          for (let i = 0; i < secs.length - 1; i++) {
            const a0 = polygonAreaMm2(secs[i]!.loop) / 1e6;
            const a1 = polygonAreaMm2(secs[i + 1]!.loop) / 1e6;
            const dzM = Math.abs(secs[i + 1]!.z - secs[i]!.z) / 1000;
            totalVolM3 += (a0 + a1) * 0.5 * dzM;
          }
        }
      }

      for (const e of curves) {
        const loop = profileLoop(e);
        if (loop && loop.length >= 3) {
          const areaM2 = polygonAreaMm2(loop) / 1e6;
          totalAreaM2 += areaM2;
          totalVolM3 += areaM2 * fallbackThickM;
        }
      }

      const kgCO2e = Math.round(totalVolM3 * density * 10) / 10;
      const kgPerM2 = totalAreaM2 > 1e-6 ? Math.round((kgCO2e / totalAreaM2) * 10) / 10 : 0;

      return {
        outputs: {
          kgCO2e: value("number", [kgCO2e]),
          kgPerM2: value("number", [kgPerM2]),
        },
        truncated: false,
      };
    },
  },
];
