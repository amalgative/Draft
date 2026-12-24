/**
 * BIM 4.0 — Native MEP-in-BIM Hosting (pure domain module).
 *
 * Hosts HVAC ducts, plumbing/hydronic pipes, and electrical conduits directly as native
 * `.ambd` BIM elements (`category: "genericModel"`, tagged `mepKind: "mepRun"`) on a Level,
 * emitting 2D plan centerlines + 3D extruded solids and providing automatic wall-penetration
 * detection & 1-click sleeved `opening` cutouts in intersecting host walls.
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import type { Element } from "./element";
import { graphKey, type ElementId, type LevelId } from "./ids";
import { BIM_MATERIAL_IDS } from "./materials";
import type { ElementModel } from "./model";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "./opening";

export const MEP_KIND_PARAMETER = "mepKind";
export const MEP_KIND_RUN = "mepRun";
export const MEP_SYSTEM_PARAMETER = "mepSystem";
export const MEP_SHAPE_PARAMETER = "mepShape";
export const MEP_DIAMETER_PARAMETER = "mepDiameterMm";
export const MEP_WIDTH_PARAMETER = "mepWidthMm";
export const MEP_HEIGHT_PARAMETER = "mepHeightMm";
export const MEP_ELEVATION_PARAMETER = "mepElevationMm";
export const MEP_SLOPE_PARAMETER = "mepSlopePct";
export const MEP_SLEEVE_SOURCE_PARAMETER = "mepSleeveFor";

export const BIM_MEP_SYSTEMS = [
  "supply_air",
  "return_air",
  "cold_water",
  "hot_water",
  "sanitary",
  "conduit",
] as const;

export type BimMepSystem = (typeof BIM_MEP_SYSTEMS)[number];

export interface CreateBimMepRunOptions {
  readonly start: Point;
  readonly end: Point;
  readonly levelId?: LevelId;
  readonly system: BimMepSystem;
  readonly shape?: "round" | "rect";
  readonly diameterMm?: number;
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly elevationMm?: number;
  readonly slopePct?: number;
}

export function isBimMepRun(element: Element): boolean {
  return (
    element.category === "genericModel" &&
    element.parameters[MEP_KIND_PARAMETER] === MEP_KIND_RUN
  );
}

export function mepSystemColor(system: string): string {
  switch (system) {
    case "supply_air":
      return "#0284c7";
    case "return_air":
      return "#0ea5e9";
    case "cold_water":
      return "#2563eb";
    case "hot_water":
      return "#dc2626";
    case "sanitary":
      return "#16a34a";
    case "conduit":
      return "#d97706";
    default:
      return "#64748b";
  }
}

export function createBimMepRun(
  model: ElementModel,
  opts: CreateBimMepRunOptions,
): Element | null {
  const level = (opts.levelId ? model.level(opts.levelId) : undefined) ?? model.activeLevel() ?? model.levels()[0];
  if (!level) return null;
  const shape = opts.shape ?? (opts.system === "supply_air" || opts.system === "return_air" ? "rect" : "round");
  const diam = Math.max(25, opts.diameterMm ?? 150);
  const w = Math.max(50, opts.widthMm ?? (shape === "rect" ? 400 : diam));
  const h = Math.max(50, opts.heightMm ?? (shape === "rect" ? 250 : diam));
  const elev = opts.elevationMm ?? (opts.system === "sanitary" ? 400 : 2400);
  const typeName = ["MEP", opts.system].join(":");
  let typeId = model.types().find((ty) => ty.category === "genericModel" && ty.name === typeName)?.id;
  if (!typeId) {
    typeId = model.mint();
    model.addType({
      id: typeId,
      category: "genericModel",
      name: typeName,
      parameters: [],
      values: { [MEP_SYSTEM_PARAMETER]: opts.system },
    });
  }
  const el: Element = {
    id: model.mint(),
    category: "genericModel",
    typeId,
    host: { kind: "level", id: level.id },
    level: level.id,
    location: { kind: "line", start: { ...opts.start }, end: { ...opts.end } },
    parameters: {
      [MEP_KIND_PARAMETER]: MEP_KIND_RUN,
      [MEP_SYSTEM_PARAMETER]: opts.system,
      [MEP_SHAPE_PARAMETER]: shape,
      [MEP_DIAMETER_PARAMETER]: diam,
      [MEP_WIDTH_PARAMETER]: w,
      [MEP_HEIGHT_PARAMETER]: h,
      [MEP_ELEVATION_PARAMETER]: elev,
      [MEP_SLOPE_PARAMETER]: opts.slopePct ?? 0,
    },
  };
  const refused = model.addElement(el);
  return refused ? null : el;
}

/** Emit 2D plan centerline + duct/pipe outline and 3D extruded solid for a hosted BIM MEP run. */
export function emitBimMepRunEntities(model: ElementModel, element: Element): Entity[] {
  if (!isBimMepRun(element) || element.location?.kind !== "line") return [];
  const { start, end } = element.location;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return [];

  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const shape = element.parameters[MEP_SHAPE_PARAMETER] === "rect" ? "rect" : "round";
  const diam = Math.max(25, Number(element.parameters[MEP_DIAMETER_PARAMETER] ?? 150));
  const width = shape === "rect" ? Math.max(50, Number(element.parameters[MEP_WIDTH_PARAMETER] ?? 400)) : diam;
  const height = shape === "rect" ? Math.max(50, Number(element.parameters[MEP_HEIGHT_PARAMETER] ?? 250)) : diam;
  const elevRel = Number(element.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
  const levelBase = model.level(element.level)?.elevation ?? 0;
  const sys = String(element.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air");
  const color = mepSystemColor(sys);
  const half = width / 2;
  const key = graphKey("element", element.id);

  const p0 = { x: start.x + px * half, y: start.y + py * half };
  const p1 = { x: end.x + px * half, y: end.y + py * half };
  const p2 = { x: end.x - px * half, y: end.y - py * half };
  const p3 = { x: start.x - px * half, y: start.y - py * half };

  const out: Entity[] = [
    { ...makeLine(`${element.id}:cl`, start, end, "0"), color, linetype: "CENTER", generatedBy: key },
    { ...makeLine(`${element.id}:e0`, p0, p1, "0"), color, generatedBy: key },
    { ...makeLine(`${element.id}:e1`, p3, p2, "0"), color, generatedBy: key },
    { ...makeLine(`${element.id}:c0`, p0, p3, "0"), color, generatedBy: key },
    { ...makeLine(`${element.id}:c1`, p1, p2, "0"), color, generatedBy: key },
  ];

  const solidLoop = [p0, p1, p2, p3];
  const origin = solidLoop[0]!;
  const zBase = levelBase + Math.max(0, elevRel - height / 2);
  const solid: SolidEntity = {
    id: `${element.id}:mep3d`,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    color,
    material: BIM_MATERIAL_IDS.steel,
    at: { x: origin.x, y: origin.y },
    rotation: 0,
    primitive: {
      kind: "extrusion",
      profileId: key,
      loop: toLocal(origin, 0, solidLoop),
      height,
    },
    generatedBy: key,
  };
  out.push(zBase !== 0 ? { ...solid, elevation: zBase } : solid);
  return out;
}

export interface MepWallPenetration {
  readonly mepId: ElementId;
  readonly wallId: ElementId;
  readonly system: string;
  readonly distAlongWallMm: number;
  readonly sillMm: number;
  readonly sleeveWidthMm: number;
  readonly sleeveHeightMm: number;
  readonly alreadySleeved: boolean;
}

function segmentIntersectParams(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): { ta: number; tb: number; point: Point } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const ta = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  const tb = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;
  if (ta <= 0.01 || ta >= 0.99 || tb <= 0.01 || tb >= 0.99) return null;
  return { ta, tb, point: { x: a1.x + ta * dax, y: a1.y + ta * day } };
}

/** Detect every hosted BIM MEP run crossing a straight wall on the same level within wall height. */
export function detectMepWallPenetrations(
  model: ElementModel,
  clearanceMm = 50,
): MepWallPenetration[] {
  const mepRuns = model.elements().filter(isBimMepRun);
  const walls = model.elementsOfCategory("wall").filter((w) => w.location?.kind === "line");
  const openings = model.elementsOfCategory("opening");
  const out: MepWallPenetration[] = [];

  for (const run of mepRuns) {
    if (run.location?.kind !== "line") continue;
    const shape = run.parameters[MEP_SHAPE_PARAMETER] === "rect" ? "rect" : "round";
    const diam = Math.max(25, Number(run.parameters[MEP_DIAMETER_PARAMETER] ?? 150));
    const rw = shape === "rect" ? Math.max(50, Number(run.parameters[MEP_WIDTH_PARAMETER] ?? 400)) : diam;
    const rh = shape === "rect" ? Math.max(50, Number(run.parameters[MEP_HEIGHT_PARAMETER] ?? 250)) : diam;
    const elev = Number(run.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
    const sys = String(run.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air");
    const sleeveW = Math.round(rw + clearanceMm * 2);
    const sleeveH = Math.round(rh + clearanceMm * 2);
    const sill = Math.max(0, Math.round(elev - sleeveH / 2));

    for (const wall of walls) {
      if (wall.level !== run.level || wall.location?.kind !== "line") continue;
      const wallH = Number(wall.parameters.height ?? model.type(wall.typeId)?.values.height ?? 3000);
      if (sill >= wallH) continue;
      const hit = segmentIntersectParams(
        run.location.start,
        run.location.end,
        wall.location.start,
        wall.location.end,
      );
      if (!hit) continue;
      const wallLen = Math.hypot(
        wall.location.end.x - wall.location.start.x,
        wall.location.end.y - wall.location.start.y,
      );
      const distAlong = Math.round(hit.tb * wallLen);
      const sleeveKey = [run.id, wall.id].join(":");
      const alreadySleeved = openings.some(
        (op) =>
          op.host.kind === "element" &&
          op.host.id === wall.id &&
          (op.parameters[MEP_SLEEVE_SOURCE_PARAMETER] === sleeveKey ||
            Math.abs(Number(op.parameters[DISTANCE_PARAMETER] ?? -9999) - distAlong) < sleeveW * 0.6),
      );
      out.push({
        mepId: run.id,
        wallId: wall.id,
        system: sys,
        distAlongWallMm: distAlong,
        sillMm: sill,
        sleeveWidthMm: sleeveW,
        sleeveHeightMm: sleeveH,
        alreadySleeved,
      });
    }
  }
  return out;
}

/** Create properly sized wall-opening penetration sleeves for every unsleeved MEP wall crossing. */
export function createWallPenetrationSleeves(
  model: ElementModel,
  clearanceMm = 50,
): { created: number; sleeveIds: ElementId[] } {
  const pens = detectMepWallPenetrations(model, clearanceMm).filter((p) => !p.alreadySleeved);
  if (pens.length === 0) return { created: 0, sleeveIds: [] };

  let sleeveTypeId = model
    .types()
    .find((ty) => ty.category === "opening" && ty.name === "MEP Sleeve")?.id;
  if (!sleeveTypeId) {
    sleeveTypeId = model.mint();
    model.addType({
      id: sleeveTypeId,
      category: "opening",
      name: "MEP Sleeve",
      parameters: [
        { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
        { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
        { name: SILL_PARAMETER, kind: "length", binding: "type" },
      ],
      values: { width: 300, height: 300, sillHeight: 2200 },
    });
  }

  const sleeveIds: ElementId[] = [];
  for (const p of pens) {
    const wall = model.element(p.wallId);
    if (!wall) continue;
    const id = model.mint();
    const refused = model.addElement({
      id,
      category: "opening",
      typeId: sleeveTypeId,
      host: { kind: "element", id: wall.id },
      level: wall.level,
      parameters: {
        [DISTANCE_PARAMETER]: p.distAlongWallMm,
        [WIDTH_PARAMETER]: p.sleeveWidthMm,
        [HEIGHT_PARAMETER]: p.sleeveHeightMm,
        [SILL_PARAMETER]: p.sillMm,
        [MEP_SLEEVE_SOURCE_PARAMETER]: [p.mepId, wall.id].join(":"),
      },
    });
    if (!refused) sleeveIds.push(id);
  }
  return { created: sleeveIds.length, sleeveIds };
}

export interface AutoRouteMepOptions {
  readonly start: Point;
  readonly end: Point;
  readonly levelId?: LevelId;
  readonly system: BimMepSystem;
  readonly shape?: "round" | "rect";
  readonly diameterMm?: number;
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly elevationMm?: number;
  readonly clearanceMm?: number;
}

function segmentHitsRect(a: Point, b: Point, minX: number, minY: number, maxX: number, maxY: number): boolean {
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = a.x + (b.x - a.x) * u;
    const y = a.y + (b.y - a.y) * u;
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
  }
  return false;
}

/**
 * Auto-route an orthogonal BIM MEP run between `start` and `end`, choosing an L-route
 * when clear or a 3-segment Z-detour when columns on the same level obstruct the direct elbow.
 */
export function autoRouteBimMepRun(
  model: ElementModel,
  opts: AutoRouteMepOptions,
): Element[] {
  const level = (opts.levelId ? model.level(opts.levelId) : undefined) ?? model.activeLevel() ?? model.levels()[0];
  if (!level) return [];
  const clearance = Math.max(50, opts.clearanceMm ?? 150);
  const halfRun =
    (opts.shape === "rect" ? Math.max(opts.widthMm ?? 400, opts.heightMm ?? 250) : (opts.diameterMm ?? 150)) / 2;
  const pad = clearance + halfRun;

  const obstacles: { minX: number; minY: number; maxX: number; maxY: number }[] = [];
  for (const col of model.elementsOfCategory("column")) {
    if (col.level !== level.id) continue;
    const loc = col.location;
    const cx = loc?.kind === "line" ? loc.start.x : loc?.kind === "boundary" && loc.points[0] ? loc.points[0].x : null;
    const cy = loc?.kind === "line" ? loc.start.y : loc?.kind === "boundary" && loc.points[0] ? loc.points[0].y : null;
    if (cx === null || cy === null) continue;
    const cw = Number(col.parameters.width ?? model.type(col.typeId)?.values.width ?? 300) / 2;
    const cd = Number(col.parameters.depth ?? model.type(col.typeId)?.values.depth ?? 300) / 2;
    obstacles.push({ minX: cx - cw - pad, minY: cy - cd - pad, maxX: cx + cw + pad, maxY: cy + cd + pad });
  }

  const hitsAny = (a: Point, b: Point): boolean =>
    obstacles.some((o) => segmentHitsRect(a, b, o.minX, o.minY, o.maxX, o.maxY));

  const dx = Math.abs(opts.end.x - opts.start.x);
  const dy = Math.abs(opts.end.y - opts.start.y);
  let waypoints: Point[];

  if (dx < 1 || dy < 1) {
    waypoints = [opts.start, opts.end];
  } else {
    const elbowA: Point = { x: opts.end.x, y: opts.start.y };
    const elbowB: Point = { x: opts.start.x, y: opts.end.y };
    if (!hitsAny(opts.start, elbowA) && !hitsAny(elbowA, opts.end)) {
      waypoints = [opts.start, elbowA, opts.end];
    } else if (!hitsAny(opts.start, elbowB) && !hitsAny(elbowB, opts.end)) {
      waypoints = [opts.start, elbowB, opts.end];
    } else {
      const midX = (opts.start.x + opts.end.x) / 2;
      const midY = (opts.start.y + opts.end.y) / 2;
      const candH: Point[] = [
        opts.start,
        { x: midX, y: opts.start.y },
        { x: midX, y: opts.end.y },
        opts.end,
      ];
      const candV: Point[] = [
        opts.start,
        { x: opts.start.x, y: midY },
        { x: opts.end.x, y: midY },
        opts.end,
      ];
      const detourOffset = Math.max(pad * 2, 600);
      const clearH = !hitsAny(candH[0]!, candH[1]!) && !hitsAny(candH[1]!, candH[2]!) && !hitsAny(candH[2]!, candH[3]!);
      const clearV = !hitsAny(candV[0]!, candV[1]!) && !hitsAny(candV[1]!, candV[2]!) && !hitsAny(candV[2]!, candV[3]!);
      if (clearH) {
        waypoints = candH;
      } else if (clearV) {
        waypoints = candV;
      } else {
        const yOff = Math.max(opts.start.y, opts.end.y) + detourOffset;
        waypoints = [opts.start, { x: opts.start.x, y: yOff }, { x: opts.end.x, y: yOff }, opts.end];
      }
    }
  }

  const created: Element[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
    const el = createBimMepRun(model, {
      start: a,
      end: b,
      levelId: level.id,
      system: opts.system,
      shape: opts.shape,
      diameterMm: opts.diameterMm,
      widthMm: opts.widthMm,
      heightMm: opts.heightMm,
      elevationMm: opts.elevationMm,
    });
    if (el) created.push(el);
  }
  return created;
}

const MEP_PRIORITY: Record<string, number> = {
  supply_air: 5,
  return_air: 5,
  sanitary: 4,
  cold_water: 3,
  hot_water: 3,
  conduit: 1,
};

function mepHalfHeight(el: Element): number {
  const shape = el.parameters[MEP_SHAPE_PARAMETER] === "rect" ? "rect" : "round";
  return shape === "rect"
    ? Math.max(25, Number(el.parameters[MEP_HEIGHT_PARAMETER] ?? 250) / 2)
    : Math.max(12, Number(el.parameters[MEP_DIAMETER_PARAMETER] ?? 150) / 2);
}

/**
 * Resolve elevation clashes between crossing BIM MEP runs on the same level by stepping
 * the lower-priority run downward by `stepMm` (default 250 mm, floor 400 mm, up to 3 passes).
 */
export function resolveBimMepClashes(
  model: ElementModel,
  opts?: { readonly stepMm?: number; readonly minElevationMm?: number },
): { adjusted: number; remaining: number } {
  const stepMm = Math.max(50, opts?.stepMm ?? 250);
  const minElev = Math.max(100, opts?.minElevationMm ?? 400);
  const runs = model.elements().filter((e) => isBimMepRun(e) && e.location?.kind === "line");
  const touched = new Set<string>();

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < runs.length; i++) {
      const a = runs[i]!;
      if (a.location?.kind !== "line") continue;
      for (let j = i + 1; j < runs.length; j++) {
        const b = runs[j]!;
        if (b.level !== a.level || b.location?.kind !== "line") continue;
        const hit = segmentIntersectParams(a.location.start, a.location.end, b.location.start, b.location.end);
        if (!hit) continue;
        const ea = Number(a.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
        const eb = Number(b.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
        const clearanceNeeded = mepHalfHeight(a) + mepHalfHeight(b) + 25;
        if (Math.abs(ea - eb) >= clearanceNeeded) continue;

        const pa = MEP_PRIORITY[String(a.parameters[MEP_SYSTEM_PARAMETER] ?? "")] ?? 2;
        const pb = MEP_PRIORITY[String(b.parameters[MEP_SYSTEM_PARAMETER] ?? "")] ?? 2;
        const loser = pb <= pa ? b : a;
        const curE = Number(loser.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
        const nextE = Math.max(minElev, curE - stepMm);
        if (nextE !== curE) {
          loser.parameters[MEP_ELEVATION_PARAMETER] = nextE;
          touched.add(loser.id);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  let remaining = 0;
  for (let i = 0; i < runs.length; i++) {
    const a = runs[i]!;
    if (a.location?.kind !== "line") continue;
    for (let j = i + 1; j < runs.length; j++) {
      const b = runs[j]!;
      if (b.level !== a.level || b.location?.kind !== "line") continue;
      if (!segmentIntersectParams(a.location.start, a.location.end, b.location.start, b.location.end)) continue;
      const ea = Number(a.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
      const eb = Number(b.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
      if (Math.abs(ea - eb) < mepHalfHeight(a) + mepHalfHeight(b) + 25) remaining++;
    }
  }
  return { adjusted: touched.size, remaining };
}
