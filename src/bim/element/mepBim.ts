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
