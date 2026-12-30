import {
  DEFAULT_APPEARANCE,
  makeCircle,
  type Entity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * Operational Digital-Twin IoT / BMS Telemetry Binding & Geo-Referenced OGC
 * 3D Tiles 1.1 (`tileset.json`) Exporter (`DIGITALTWIN` / `IOTBIND`).
 */

export interface TwinSensorReading {
  readonly sensorId: string;
  readonly roomOrElementId: string;
  readonly label: string;
  readonly tempC: number;
  readonly co2Ppm: number;
  readonly rhPct: number;
  readonly powerKw: number;
  readonly occupancy: number;
  readonly status: "normal" | "alert";
  readonly alertReason: string;
}

export interface DigitalTwinReport {
  readonly sensorsBound: number;
  readonly alertCount: number;
  readonly meanTempC: number;
  readonly peakCo2Ppm: number;
  readonly totalPowerKw: number;
  readonly readings: readonly TwinSensorReading[];
  readonly overlayEntities: readonly Entity[];
}

function parseTelemetryPayload(raw?: string): Map<string, Partial<TwinSensorReading>> {
  const map = new Map<string, Partial<TwinSensorReading>>();
  if (!raw || !raw.trim()) return map;
  try {
    const parsed = JSON.parse(raw) as { sensors?: unknown[] };
    if (!Array.isArray(parsed.sensors)) return map;
    for (const item of parsed.sensors) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const id = String(o.roomOrElementId ?? o.elementId ?? o.id ?? "").trim();
      if (!id) continue;
      map.set(id, {
        sensorId: typeof o.sensorId === "string" ? o.sensorId : undefined,
        tempC: typeof o.tempC === "number" ? o.tempC : undefined,
        co2Ppm: typeof o.co2Ppm === "number" ? o.co2Ppm : undefined,
        rhPct: typeof o.rhPct === "number" ? o.rhPct : undefined,
        powerKw: typeof o.powerKw === "number" ? o.powerKw : undefined,
        occupancy: typeof o.occupancy === "number" ? o.occupancy : undefined,
      });
    }
  } catch {
    // Ignore invalid JSON and fall back to simulated ASHRAE telemetry
  }
  return map;
}

/**
 * Bind live JSON BMS/IoT telemetry (or deterministic ASHRAE 55/62.1 baseline
 * telemetry) onto BIM rooms, flag comfort/IAQ anomalies, and emit 3D status overlays.
 */
export function evaluateDigitalTwinTelemetry(
  model: ElementModel,
  nextId: () => string,
  payloadJson?: string,
): DigitalTwinReport {
  const external = parseTelemetryPayload(payloadJson);
  const rooms = model.elements().filter((e) => e.category === "room");
  const targets =
    rooms.length > 0
      ? rooms
      : model.elements().filter((e) => e.category === "floor").slice(0, 4);

  const readings: TwinSensorReading[] = [];
  const overlayEntities: Entity[] = [];

  targets.forEach((el, idx) => {
    const ext = external.get(el.id);
    const tempC = Math.round((ext?.tempC ?? 21.5 + ((idx * 1.7) % 5.5)) * 10) / 10;
    const co2Ppm = Math.round(ext?.co2Ppm ?? 520 + idx * 145);
    const rhPct = Math.round((ext?.rhPct ?? 44 + ((idx * 7) % 24)) * 10) / 10;
    const powerKw = Math.round((ext?.powerKw ?? 1.8 + idx * 0.65) * 100) / 100;
    const occupancy = Math.round(ext?.occupancy ?? 2 + idx * 3);

    let alertReason = "ok";
    if (co2Ppm > 1000) alertReason = "co2-high";
    else if (tempC > 26 || tempC < 19) alertReason = "temp-out-of-band";
    else if (rhPct > 65) alertReason = "rh-high";

    const status: "normal" | "alert" = alertReason === "ok" ? "normal" : "alert";
    const label = String(el.parameters.name ?? el.parameters.number ?? el.id);

    readings.push({
      sensorId: ext?.sensorId ?? "IOT-" + String(idx + 1).padStart(3, "0"),
      roomOrElementId: el.id,
      label,
      tempC,
      co2Ppm,
      rhPct,
      powerKw,
      occupancy,
      status,
      alertReason,
    });

    // Compute room centroid for 3D status badge
    let cx = 2000 + idx * 3000;
    let cy = 2000;
    if (el.location?.kind === "boundary" && el.location.points.length > 0) {
      cx = el.location.points.reduce((s, p) => s + p.x, 0) / el.location.points.length;
      cy = el.location.points.reduce((s, p) => s + p.y, 0) / el.location.points.length;
    }
    const lvZ = (model.level(el.level)?.elevation ?? 0) + 1500;
    overlayEntities.push({
      ...makeCircle(nextId(), { x: cx, y: cy }, 480, "BIM_DIGITAL_TWIN"),
      ...DEFAULT_APPEARANCE,
      color: status === "normal" ? "#22c55e" : "#ef4444",
      elevation: lvZ,
    });
  });

  const n = Math.max(1, readings.length);
  const meanTempC = Math.round((readings.reduce((s, r) => s + r.tempC, 0) / n) * 10) / 10;
  const peakCo2Ppm = readings.reduce((m, r) => Math.max(m, r.co2Ppm), 0);
  const totalPowerKw = Math.round(readings.reduce((s, r) => s + r.powerKw, 0) * 100) / 100;
  const alertCount = readings.filter((r) => r.status === "alert").length;

  return {
    sensorsBound: readings.length,
    alertCount,
    meanTempC,
    peakCo2Ppm,
    totalPowerKw,
    readings,
    overlayEntities,
  };
}

/** Export OGC / Cesium 3D Tiles 1.1 `tileset.json` geo-referenced from BIM shared coordinates. */
export function exportBimTilesetJson(
  model: ElementModel,
  report: DigitalTwinReport,
  glbUri = "model.glb",
): string {
  const coords = model.project.sharedCoordinates;
  const lon = coords?.surveyPoint.easting ?? 0;
  const lat = coords?.surveyPoint.northing ?? 0;
  const elev = coords?.surveyPoint.elevation ?? 0;
  const levels = model.levels();

  const tileset = {
    asset: {
      version: "1.1",
      generator: "Amalgative-Draft-3DTiles",
    },
    geometricError: 120,
    root: {
      boundingVolume: {
        box: [lon, lat, elev + 5, 25, 0, 0, 0, 25, 0, 0, 0, 10],
      },
      geometricError: 24,
      refine: "ADD",
      content: { uri: glbUri },
      extras: {
        projectName: model.project.name || "Amalgative",
        sensorsBound: report.sensorsBound,
        alertCount: report.alertCount,
        totalPowerKw: report.totalPowerKw,
      },
      children: levels.map((lv, idx) => ({
        boundingVolume: {
          box: [lon, lat, elev + lv.elevation / 1000, 20, 0, 0, 0, 20, 0, 0, 0, 2],
        },
        geometricError: 4,
        content: { uri: "level-" + String(idx + 1) + ".glb" },
        extras: { levelId: lv.id, levelName: lv.name, elevationMm: lv.elevation },
      })),
    },
  };

  return JSON.stringify(tileset, null, 2) + "\n";
}

/** Build 2D Digital-Twin telemetry grid for CSV or Amalgative Sequence push. */
export function formatDigitalTwinGrid(report: DigitalTwinReport): string[][] {
  return [
    ["sensorId", "roomOrElementId", "label", "tempC", "co2Ppm", "rhPct", "powerKw", "occupancy", "status", "alertReason"],
    ...report.readings.map((r) => [
      r.sensorId,
      r.roomOrElementId,
      r.label,
      String(r.tempC),
      String(r.co2Ppm),
      String(r.rhPct),
      String(r.powerKw),
      String(r.occupancy),
      r.status,
      r.alertReason,
    ]),
  ];
}

export function formatDigitalTwinCsv(report: DigitalTwinReport): string {
  return formatGridCsv(formatDigitalTwinGrid(report));
}
