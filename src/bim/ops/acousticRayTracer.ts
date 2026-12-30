import type { Point3 } from "../../engine/geometry/plane";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  type Entity,
  type PolylineEntity,
} from "../../engine/scene/entity";
import {
  makeExtrudedPolygonSolid,
  makeTubePathSolid,
} from "../../engine/graph/meshSolidHelper";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * 3D Geometric Theater & Auditorium Acoustic Ray-Tracing & Impulse-Response
 * Engine (`ACOUSTICRAY` / `HALLRAY`).
 *
 * Fires deterministic Fibonacci-sphere 3D acoustic rays with specular + diffuse
 * surface scattering across theater walls, raked seating, and overhead canopy
 * reflectors, synthesizing ISO 3382-1 Impulse-Response metrics:
 *   - `EDT` (Early Decay Time, s)
 *   - `C80` (Music Clarity Index, dB)
 *   - `C50` / `D50` (Speech Clarity dB & Definition %)
 *   - `G`   (Sound Strength, dB)
 *   - `LF80` (Early Lateral Energy Fraction, % — spatial envelopment)
 *   - `slapbackEchoCount` (late high-energy specular arrivals > 65 ms)
 */

export type TheaterVenuePreset =
  | "concert_hall"
  | "drama_theater"
  | "opera_house"
  | "cinema"
  | "lecture_hall";

export interface AcousticRayOptions {
  readonly venuePreset?: TheaterVenuePreset;
  readonly rayCount?: number;
  readonly maxBounces?: number;
  readonly source?: Point3;
  readonly ceilingReflectorTiltDeg?: number;
  readonly levelId?: string;
}

export interface AcousticSeatResult {
  readonly seatId: string;
  readonly position: Point3;
  readonly edtSec: number;
  readonly clarityC80Db: number;
  readonly clarityC50Db: number;
  readonly definitionD50Pct: number;
  readonly strengthGDb: number;
  readonly lateralLf80Pct: number;
  readonly slapbackHits: number;
  readonly arrivalCount: number;
}

export interface AcousticRayReport {
  readonly venuePreset: TheaterVenuePreset;
  readonly rayCount: number;
  readonly maxBounces: number;
  readonly source: Point3;
  readonly meanEdtSec: number;
  readonly meanClarityC80Db: number;
  readonly meanDefinitionD50Pct: number;
  readonly meanStrengthGDb: number;
  readonly meanLateralLf80Pct: number;
  readonly slapbackEchoCount: number;
  readonly seats: readonly AcousticSeatResult[];
  readonly rayEntities: readonly Entity[];
  readonly seatEntities: readonly Entity[];
}

interface AcousticPlane {
  readonly point: Point3;
  readonly normal: Point3;
  readonly absorption: number;
  readonly scattering: number;
  readonly tag: "floor" | "ceiling" | "sidewall" | "rearwall" | "stagewall";
}

const SPEED_OF_SOUND_MM_S = 343_000;

const VENUE_MATERIALS: Readonly<
  Record<
    TheaterVenuePreset,
    { wallAlpha: number; ceilingAlpha: number; floorAlpha: number; rearAlpha: number; scatter: number }
  >
> = {
  concert_hall: { wallAlpha: 0.1, ceilingAlpha: 0.06, floorAlpha: 0.68, rearAlpha: 0.22, scatter: 0.35 },
  drama_theater: { wallAlpha: 0.26, ceilingAlpha: 0.18, floorAlpha: 0.78, rearAlpha: 0.45, scatter: 0.4 },
  opera_house: { wallAlpha: 0.15, ceilingAlpha: 0.1, floorAlpha: 0.74, rearAlpha: 0.32, scatter: 0.38 },
  cinema: { wallAlpha: 0.55, ceilingAlpha: 0.48, floorAlpha: 0.82, rearAlpha: 0.72, scatter: 0.45 },
  lecture_hall: { wallAlpha: 0.3, ceilingAlpha: 0.22, floorAlpha: 0.76, rearAlpha: 0.5, scatter: 0.35 },
};

function dot3(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function norm3(v: Point3): Point3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Generate deterministic unit directions distributed over the 3D sphere via Fibonacci lattice. */
function fibonacciSphereDirections(count: number): Point3[] {
  const dirs: Point3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(1, count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    dirs.push(norm3({ x: Math.cos(theta) * r, y: Math.sin(theta) * r, z: y }));
  }
  return dirs;
}

/** Shortest distance from sphere center `c` to segment `[a, b]` and parameter `t in [0, 1]`. */
function segmentSphereHit(
  a: Point3,
  b: Point3,
  c: Point3,
  radius: number,
): { t: number; distAlongMm: number } | null {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const vz = b.z - a.z;
  const len2 = vx * vx + vy * vy + vz * vz;
  if (len2 < 1e-3) return null;
  const t = Math.max(0, Math.min(1, ((c.x - a.x) * vx + (c.y - a.y) * vy + (c.z - a.z) * vz) / len2));
  const px = a.x + t * vx;
  const py = a.y + t * vy;
  const pz = a.z + t * vz;
  const d2 = (px - c.x) ** 2 + (py - c.y) ** 2 + (pz - c.z) ** 2;
  if (d2 > radius * radius) return null;
  return { t, distAlongMm: t * Math.sqrt(len2) };
}

function hallBoundsFromModel(model: ElementModel, levelId?: string): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const el of model.elements()) {
    if (levelId && el.level !== levelId) continue;
    const z0 = model.level(el.level)?.elevation ?? 0;
    const h = Number(el.parameters.height ?? model.type(el.typeId)?.values.height ?? 8500);
    if (el.location?.kind === "line") {
      minX = Math.min(minX, el.location.start.x, el.location.end.x);
      maxX = Math.max(maxX, el.location.start.x, el.location.end.x);
      minY = Math.min(minY, el.location.start.y, el.location.end.y);
      maxY = Math.max(maxY, el.location.start.y, el.location.end.y);
      minZ = Math.min(minZ, z0);
      maxZ = Math.max(maxZ, z0 + h);
    } else if (el.location?.kind === "boundary") {
      for (const p of el.location.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      minZ = Math.min(minZ, z0);
      maxZ = Math.max(maxZ, z0 + Math.max(4000, h));
    }
  }

  if (!Number.isFinite(minX) || maxX - minX < 4000 || maxY - minY < 4000) {
    return { minX: 0, maxX: 24000, minY: 0, maxY: 16000, minZ: 0, maxZ: 9500 };
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ: Math.max(minZ + 4500, maxZ),
  };
}

/**
 * Trace 3D specular + scattered acoustic rays inside a BIM hall/theater and
 * synthesize ISO 3382-1 Impulse Response parameters across audience seats.
 */
export function traceTheaterAcoustics(
  model: ElementModel,
  nextId: () => string,
  opts: AcousticRayOptions = {},
): AcousticRayReport {
  const venuePreset: TheaterVenuePreset = opts.venuePreset ?? "concert_hall";
  const mat = VENUE_MATERIALS[venuePreset];
  const rayCount = Math.max(64, Math.min(1024, opts.rayCount ?? 256));
  const maxBounces = Math.max(3, Math.min(16, opts.maxBounces ?? 9));
  const bounds = hallBoundsFromModel(model, opts.levelId);
  const tiltRad = ((opts.ceilingReflectorTiltDeg ?? 6) * Math.PI) / 180;

  const hallLen = bounds.maxX - bounds.minX;
  const hallWid = bounds.maxY - bounds.minY;
  const source: Point3 = opts.source ?? {
    x: bounds.minX + hallLen * 0.14,
    y: (bounds.minY + bounds.maxY) * 0.5,
    z: bounds.minZ + 1600,
  };

  // Enclosing theater acoustic surfaces (normals point INWARD)
  const planes: AcousticPlane[] = [
    {
      point: { x: bounds.minX, y: bounds.minY, z: bounds.minZ },
      normal: { x: 0, y: 0, z: 1 },
      absorption: mat.floorAlpha,
      scattering: mat.scatter,
      tag: "floor",
    },
    {
      point: { x: (bounds.minX + bounds.maxX) * 0.5, y: (bounds.minY + bounds.maxY) * 0.5, z: bounds.maxZ },
      normal: norm3({ x: Math.sin(tiltRad), y: 0, z: -Math.cos(tiltRad) }),
      absorption: mat.ceilingAlpha,
      scattering: mat.scatter * 0.6,
      tag: "ceiling",
    },
    {
      point: { x: bounds.minX, y: bounds.minY, z: bounds.minZ },
      normal: { x: 1, y: 0, z: 0 },
      absorption: mat.wallAlpha,
      scattering: mat.scatter,
      tag: "stagewall",
    },
    {
      point: { x: bounds.maxX, y: bounds.minY, z: bounds.minZ },
      normal: { x: -1, y: 0, z: 0 },
      absorption: mat.rearAlpha,
      scattering: mat.scatter * 1.2,
      tag: "rearwall",
    },
    {
      point: { x: bounds.minX, y: bounds.minY, z: bounds.minZ },
      normal: { x: 0, y: 1, z: 0 },
      absorption: mat.wallAlpha,
      scattering: mat.scatter,
      tag: "sidewall",
    },
    {
      point: { x: bounds.minX, y: bounds.maxY, z: bounds.minZ },
      normal: { x: 0, y: -1, z: 0 },
      absorption: mat.wallAlpha,
      scattering: mat.scatter,
      tag: "sidewall",
    },
  ];

  // Build 4x3 audience seat receiver grid with raked seating elevation
  const receivers: {
    id: string;
    pos: Point3;
    lookDir: Point3;
    arrivals: { timeMs: number; energy: number; lateralWeight: number; bounce: number }[];
  }[] = [];

  let seatSeq = 1;
  for (let row = 0; row < 4; row++) {
    const u = 0.32 + row * 0.19;
    const x = bounds.minX + hallLen * u;
    const rakeZ = bounds.minZ + 1200 + row * 380;
    for (let col = 0; col < 3; col++) {
      const v = 0.22 + col * 0.28;
      const y = bounds.minY + hallWid * v;
      const pos = { x: Math.round(x), y: Math.round(y), z: Math.round(rakeZ) };
      receivers.push({
        id: "SEAT-" + String(seatSeq++),
        pos,
        lookDir: norm3({ x: source.x - pos.x, y: source.y - pos.y, z: source.z - pos.z }),
        arrivals: [],
      });
    }
  }

  const receiverRadius = Math.max(950, Math.min(1800, hallWid * 0.1));
  const dirs = fibonacciSphereDirections(rayCount);
  const rayEntities: Entity[] = [];
  const visualStride = Math.max(1, Math.floor(rayCount / 28));

  for (let rIdx = 0; rIdx < dirs.length; rIdx++) {
    let origin = source;
    let dir = dirs[rIdx]!;
    let energy = 1.0;
    let distAccumMm = 0;
    const polyPts: Point3[] = [origin];
    let firstDelayMs = 0;

    for (let bounce = 0; bounce < maxBounces && energy > 1e-4; bounce++) {
      let bestT = Infinity;
      let hitPlane: AcousticPlane | null = null;

      for (const pl of planes) {
        const denom = dot3(dir, pl.normal);
        if (denom >= -1e-5) continue;
        const t = dot3(
          { x: pl.point.x - origin.x, y: pl.point.y - origin.y, z: pl.point.z - origin.z },
          pl.normal,
        ) / denom;
        if (t > 10 && t < bestT) {
          bestT = t;
          hitPlane = pl;
        }
      }

      if (!hitPlane || !Number.isFinite(bestT)) break;
      const hitPt: Point3 = {
        x: origin.x + dir.x * bestT,
        y: origin.y + dir.y * bestT,
        z: origin.z + dir.z * bestT,
      };

      // Check receiver sphere interceptions along [origin, hitPt]
      for (const rec of receivers) {
        const hit = segmentSphereHit(origin, hitPt, rec.pos, receiverRadius);
        if (!hit) continue;
        const totalDistMm = distAccumMm + hit.distAlongMm;
        const timeMs = (totalDistMm / SPEED_OF_SOUND_MM_S) * 1000;
        const airLoss = Math.exp(-0.0012 * (totalDistMm / 1000));
        const recEnergy = (energy * airLoss) / Math.max(1, (totalDistMm / 1000) ** 2);
        // Lateral energy fraction weight: sin^2(angle to look vector)
        const cosToLook = Math.abs(dot3(dir, rec.lookDir));
        const lateralWeight = Math.max(0, 1 - cosToLook * cosToLook);
        rec.arrivals.push({ timeMs, energy: recEnergy, lateralWeight, bounce });
      }

      distAccumMm += bestT;
      if (bounce === 1) firstDelayMs = (distAccumMm / SPEED_OF_SOUND_MM_S) * 1000;
      if (bounce < 3) polyPts.push(hitPt);

      // Reflect specularly + deterministic slight scattering perturbation
      const dn = dot3(dir, hitPlane.normal);
      const spec: Point3 = {
        x: dir.x - 2 * dn * hitPlane.normal.x,
        y: dir.y - 2 * dn * hitPlane.normal.y,
        z: dir.z - 2 * dn * hitPlane.normal.z,
      };
      const jitter = hitPlane.scattering * 0.14;
      const phase = (rIdx * 17 + bounce * 31) % 360;
      dir = norm3({
        x: spec.x + Math.sin(phase) * jitter,
        y: spec.y + Math.cos(phase) * jitter,
        z: spec.z + Math.sin(phase * 0.5) * jitter,
      });
      energy *= Math.max(0.05, 1 - hitPlane.absorption);
      origin = hitPt;
    }

    if (rIdx % visualStride === 0 && polyPts.length >= 2) {
      const rayColor =
        firstDelayMs < 15 ? "#06b6d4" : firstDelayMs < 50 ? "#22c55e" : firstDelayMs < 80 ? "#f59e0b" : "#ef4444";
      rayEntities.push(
        makeTubePathSolid(nextId(), "ACOUSTIC_RAYS", rayColor, polyPts, 42, "bim-acoustic-ray"),
      );
      const poly: PolylineEntity = {
        id: nextId(),
        type: "polyline",
        layerId: "ACOUSTIC_RAYS",
        ...DEFAULT_APPEARANCE,
        color: rayColor,
        closed: false,
        elevation: source.z,
        vertices: polyPts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
      };
      rayEntities.push(poly);
    }
  }

  // Synthesize ISO 3382-1 metrics per audience seat
  const seats: AcousticSeatResult[] = [];
  const seatEntities: Entity[] = [];
  let totalSlapback = 0;

  for (const rec of receivers) {
    const sorted = [...rec.arrivals].sort((a, b) => a.timeMs - b.timeMs);
    const t0 = sorted[0]?.timeMs ?? 15;
    let e0_50 = 0;
    let e0_80 = 0;
    let eLate80 = 0;
    let eLat5_80 = 0;
    let eTotal = 0;
    let slapbackHits = 0;

    for (const a of sorted) {
      const dt = a.timeMs - t0;
      eTotal += a.energy;
      if (dt <= 50) e0_50 += a.energy;
      if (dt <= 80) {
        e0_80 += a.energy;
        if (dt >= 5) eLat5_80 += a.energy * a.lateralWeight;
      } else {
        eLate80 += a.energy;
        if (dt > 65 && a.bounce <= 2 && a.energy > eTotal * 0.08) {
          slapbackHits++;
        }
      }
    }

    const lateFloor80 = Math.max(eLate80, eTotal * 0.04, 1e-9);
    const lateFloor50 = Math.max(eTotal - e0_50, eTotal * 0.06, 1e-9);
    const rawC80 = 10 * Math.log10((e0_80 + 1e-9) / lateFloor80);
    const rawC50 = 10 * Math.log10((e0_50 + 1e-9) / lateFloor50);
    const clarityC80Db = Math.round(Math.max(-12, Math.min(16, rawC80)) * 10) / 10;
    const clarityC50Db = Math.round(Math.max(-12, Math.min(16, rawC50)) * 10) / 10;
    const definitionD50Pct = eTotal > 0 ? Math.round((e0_50 / eTotal) * 1000) / 10 : 50;
    const lateralLf80Pct = e0_80 > 0 ? Math.round((eLat5_80 / e0_80) * 1000) / 10 : 20;
    const strengthGDb = Math.round(Math.max(-8, Math.min(20, 10 * Math.log10(Math.max(1e-6, eTotal * 120)))) * 10) / 10;

    // Schroeder backward integration for Early Decay Time (0 -> -10 dB extrapolated to -60 dB)
    let rem = eTotal;
    let tMinus10 = 180;
    for (const a of sorted) {
      rem -= a.energy;
      if (eTotal > 0 && rem / eTotal <= 0.1) {
        tMinus10 = Math.max(40, a.timeMs - t0);
        break;
      }
    }
    const edtSec = Math.round(((tMinus10 * 6) / 1000) * 100) / 100;
    totalSlapback += slapbackHits;

    seats.push({
      seatId: rec.id,
      position: rec.pos,
      edtSec,
      clarityC80Db,
      clarityC50Db,
      definitionD50Pct,
      strengthGDb,
      lateralLf80Pct,
      slapbackHits,
      arrivalCount: sorted.length,
    });

    const seatColor =
      slapbackHits > 0
        ? "#ef4444"
        : clarityC80Db >= -2 && clarityC80Db <= 6
          ? "#22c55e"
          : "#f59e0b";
    const seatLoop = Array.from({ length: 8 }, (_, k) => {
      const a = (k * Math.PI) / 4;
      return { x: rec.pos.x + Math.cos(a) * 380, y: rec.pos.y + Math.sin(a) * 380 };
    });
    seatEntities.push(
      makeExtrudedPolygonSolid(
        nextId(),
        "ACOUSTIC_SEATS",
        seatColor,
        seatLoop,
        rec.pos.z - 220,
        rec.pos.z + 180,
        "bim-acoustic-seat",
      ),
    );
    seatEntities.push({
      ...makeCircle(nextId(), { x: rec.pos.x, y: rec.pos.y }, 420, "ACOUSTIC_SEATS"),
      ...DEFAULT_APPEARANCE,
      color: seatColor,
      elevation: rec.pos.z,
    });
  }

  const n = Math.max(1, seats.length);
  const avg = (fn: (s: AcousticSeatResult) => number, dec = 10) =>
    Math.round((seats.reduce((acc, s) => acc + fn(s), 0) / n) * dec) / dec;

  return {
    venuePreset,
    rayCount,
    maxBounces,
    source,
    meanEdtSec: avg((s) => s.edtSec, 100),
    meanClarityC80Db: avg((s) => s.clarityC80Db, 10),
    meanDefinitionD50Pct: avg((s) => s.definitionD50Pct, 10),
    meanStrengthGDb: avg((s) => s.strengthGDb, 10),
    meanLateralLf80Pct: avg((s) => s.lateralLf80Pct, 10),
    slapbackEchoCount: totalSlapback,
    seats,
    rayEntities,
    seatEntities,
  };
}

/** Export seat-by-seat ISO 3382-1 theater impulse-response report as RFC-4180 CSV. */
export function formatAcousticEchogramCsv(report: AcousticRayReport): string {
  return formatGridCsv([
    ["seatId", "xMm", "yMm", "zMm", "edtSec", "clarityC80Db", "definitionD50Pct", "strengthGDb", "lateralLf80Pct", "slapbackHits"],
    ...report.seats.map((s) => [
      s.seatId,
      String(s.position.x),
      String(s.position.y),
      String(s.position.z),
      String(s.edtSec),
      String(s.clarityC80Db),
      String(s.definitionD50Pct),
      String(s.strengthGDb),
      String(s.lateralLf80Pct),
      String(s.slapbackHits),
    ]),
  ]);
}
