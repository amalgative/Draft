/**
 * Pure-TS room-by-room solar gain, daylight ratio, and simplified HVAC load analyzer.
 */

import { solarPosition } from "../../engine/render3d/solarCalc";
import type { ElementModel } from "../element/model";
import { HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { resolveRooms, roomHeight } from "../element/room";
import { wallHeight } from "../element/solve";
import type { Element } from "../element/element";

function wallLengthMm(w: Element): number {
  if (!w.location) return 0;
  if (w.location.kind === "line") {
    return Math.hypot(w.location.end.x - w.location.start.x, w.location.end.y - w.location.start.y);
  }
  if (w.location.kind === "arc") {
    let sweep = w.location.endAngle - w.location.startAngle;
    if (sweep < 0) sweep += Math.PI * 2;
    return w.location.radius * sweep;
  }
  return 0;
}

export type DaylightRating = "good" | "marginal" | "low";

export interface RoomEnergyDaylightRow {
  readonly roomId: string;
  readonly number: string;
  readonly name: string;
  readonly levelName: string;
  readonly areaM2: number;
  readonly heightM: number;
  readonly volumeM3: number;
  readonly exteriorWallAreaM2: number;
  readonly glazingAreaM2: number;
  readonly wwrPct: number;
  readonly daylightRatioPct: number;
  readonly daylightRating: DaylightRating;
  readonly envelopeUValue: number;
  readonly summerSolarGainW: number;
  readonly coolingLoadW: number;
  readonly coolingBtuH: number;
  readonly heatingLoadW: number;
}

export interface EnergyDaylightReport {
  readonly latitudeDeg: number;
  readonly northOffsetDeg: number;
  readonly summerPeakElevationDeg: number;
  readonly rooms: readonly RoomEnergyDaylightRow[];
  readonly totalAreaM2: number;
  readonly avgWwrPct: number;
  readonly totalCoolingW: number;
  readonly totalHeatingW: number;
  readonly totalCoolingTons: number;
}

export interface EnergyDaylightOpts {
  readonly latitudeDeg?: number;
  readonly northOffsetDeg?: number;
  readonly coolingDeltaC?: number;
  readonly heatingDeltaC?: number;
}

function pointNearSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/**
 * Compute per-room daylight ratios, WWR, solar gain, and simplified cooling/heating loads
 * driven by project latitude, True North rotation, and hosted window geometry.
 */
export function analyzeModelDaylightAndEnergy(
  model: ElementModel,
  opts: EnergyDaylightOpts = {},
): EnergyDaylightReport {
  const coords = model.project.sharedCoordinates;
  const latitudeDeg = opts.latitudeDeg ?? 40;
  const northOffsetDeg = opts.northOffsetDeg ?? coords?.trueNorthDeg ?? 0;
  const coolingDeltaC = opts.coolingDeltaC ?? 11;
  const heatingDeltaC = opts.heatingDeltaC ?? 22;

  const summerSolar = solarPosition({
    latitudeDeg,
    month: 6,
    day: 21,
    hour: 13,
    northOffsetDeg,
  });
  const solarIntensityFactor = Math.max(0.25, Math.sin((Math.max(10, summerSolar.elevationDeg) * Math.PI) / 180));
  const peakSolarWm2 = 620 * solarIntensityFactor;

  const resolved = resolveRooms(model);
  const windows = model.elements().filter((e) => e.category === "window");
  const walls = model.elements().filter((e) => e.category === "wall");
  const rows: RoomEnergyDaylightRow[] = [];

  for (const [roomId, geometry] of resolved.byId.entries()) {
    const room = model.element(roomId);
    if (!room || !geometry.loop || !geometry.area || geometry.area <= 0) continue;
    const areaM2 = geometry.area / 1e6;
    const heightMm = roomHeight(model, room) ?? 3000;
    const heightM = heightMm / 1000;
    const volumeM3 = areaM2 * heightM;
    const levelName = model.level(room.level)?.name ?? room.level;
    const number = typeof room.parameters.number === "string" ? room.parameters.number : "";
    const name = typeof room.parameters.name === "string" ? room.parameters.name : room.id;

    // Collect walls on this level close to the room boundary polygon
    const roomWallIds = new Set<string>();
    let exteriorWallAreaM2 = 0;
    const bPts = geometry.loop;
    let perimeterMm = 0;
    for (let i = 0; i < bPts.length; i++) {
      const p0 = bPts[i]!;
      const p1 = bPts[(i + 1) % bPts.length]!;
      perimeterMm += Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;
      for (const w of walls) {
        if (w.level !== room.level || !w.location) continue;
        if (w.location.kind === "line") {
          const dist = pointNearSegment(midX, midY, w.location.start.x, w.location.start.y, w.location.end.x, w.location.end.y);
          if (dist <= 650) {
            if (!roomWallIds.has(w.id)) {
              roomWallIds.add(w.id);
              const isExt = w.parameters.isExternal !== false;
              if (isExt) {
                exteriorWallAreaM2 += (wallLengthMm(w) * wallHeight(model, w)) / 1e6;
              }
            }
          }
        } else if (w.location.kind === "arc") {
          const dx = midX - w.location.center.x;
          const dy = midY - w.location.center.y;
          if (Math.abs(Math.hypot(dx, dy) - w.location.radius) <= 650) {
            if (!roomWallIds.has(w.id)) {
              roomWallIds.add(w.id);
              if (w.parameters.isExternal !== false) {
                exteriorWallAreaM2 += (wallLengthMm(w) * wallHeight(model, w)) / 1e6;
              }
            }
          }
        }
      }
    }
    if (exteriorWallAreaM2 <= 0) {
      exteriorWallAreaM2 = ((perimeterMm * 0.5) / 1000) * heightM;
    }

    let glazingAreaM2 = 0;
    let weightedU = 0;
    for (const win of windows) {
      const hostId = win.host.kind === "element" ? win.host.id : undefined;
      if (hostId && !roomWallIds.has(hostId)) continue;
      if (!hostId && win.level !== room.level) continue;
      const ty = model.type(win.typeId);
      const wMm = Number(win.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 1200);
      const hMm = Number(win.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER] ?? 1400);
      const area = (Math.max(100, wMm) * Math.max(100, hMm)) / 1e6;
      glazingAreaM2 += area;
      const winU = Number(win.parameters.thermalTransmittance ?? ty?.values.thermalTransmittance ?? 1.8);
      weightedU += area * (Number.isFinite(winU) && winU > 0 ? winU : 1.8);
    }

    const wwrPct = exteriorWallAreaM2 > 0 ? Math.min(100, (glazingAreaM2 / exteriorWallAreaM2) * 100) : 0;
    const daylightRatioPct = areaM2 > 0 ? (glazingAreaM2 / areaM2) * 100 : 0;
    const daylightRating: DaylightRating =
      daylightRatioPct >= 10 ? "good" : daylightRatioPct >= 5 ? "marginal" : "low";

    const opaqueAreaM2 = Math.max(0, exteriorWallAreaM2 - glazingAreaM2);
    const opaqueU = 0.35;
    const glazeU = glazingAreaM2 > 0 ? weightedU / glazingAreaM2 : 1.8;
    const envelopeUValue =
      exteriorWallAreaM2 > 0
        ? (opaqueAreaM2 * opaqueU + glazingAreaM2 * glazeU) / exteriorWallAreaM2
        : opaqueU;

    const shgc = 0.42;
    const summerSolarGainW = glazingAreaM2 * peakSolarWm2 * shgc;
    const internalGainW = areaM2 * 18;
    const envelopeCoolingW = exteriorWallAreaM2 * envelopeUValue * coolingDeltaC;
    const coolingLoadW = Math.max(0, envelopeCoolingW + summerSolarGainW + internalGainW);
    const coolingBtuH = coolingLoadW * 3.41214;
    const infiltrationW = volumeM3 * 0.5 * 0.33 * heatingDeltaC;
    const heatingLoadW = Math.max(0, exteriorWallAreaM2 * envelopeUValue * heatingDeltaC + infiltrationW);

    rows.push({
      roomId: room.id,
      number,
      name,
      levelName,
      areaM2,
      heightM,
      volumeM3,
      exteriorWallAreaM2,
      glazingAreaM2,
      wwrPct,
      daylightRatioPct,
      daylightRating,
      envelopeUValue,
      summerSolarGainW,
      coolingLoadW,
      coolingBtuH,
      heatingLoadW,
    });
  }

  const totalAreaM2 = rows.reduce((s, r) => s + r.areaM2, 0);
  const avgWwrPct = rows.length > 0 ? rows.reduce((s, r) => s + r.wwrPct, 0) / rows.length : 0;
  const totalCoolingW = rows.reduce((s, r) => s + r.coolingLoadW, 0);
  const totalHeatingW = rows.reduce((s, r) => s + r.heatingLoadW, 0);
  const totalCoolingTons = totalCoolingW / 3516.85;

  return {
    latitudeDeg,
    northOffsetDeg,
    summerPeakElevationDeg: summerSolar.elevationDeg,
    rooms: rows,
    totalAreaM2,
    avgWwrPct,
    totalCoolingW,
    totalHeatingW,
    totalCoolingTons,
  };
}

export function formatEnergyDaylightCsv(report: EnergyDaylightReport): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    "Number",
    "Name",
    "Level",
    "AreaM2",
    "HeightM",
    "ExtWallM2",
    "GlazingM2",
    "WWR%",
    "Daylight%",
    "Rating",
    "UValue",
    "SolarGainW",
    "CoolingW",
    "CoolingBtuH",
    "HeatingW",
  ].join(",");
  const body = report.rooms.map((r) =>
    [
      r.number,
      r.name,
      r.levelName,
      r.areaM2.toFixed(2),
      r.heightM.toFixed(2),
      r.exteriorWallAreaM2.toFixed(2),
      r.glazingAreaM2.toFixed(2),
      r.wwrPct.toFixed(1),
      r.daylightRatioPct.toFixed(1),
      r.daylightRating,
      r.envelopeUValue.toFixed(2),
      r.summerSolarGainW.toFixed(0),
      r.coolingLoadW.toFixed(0),
      r.coolingBtuH.toFixed(0),
      r.heatingLoadW.toFixed(0),
    ].map(esc).join(","),
  );
  return [header, ...body].join("\n");
}
