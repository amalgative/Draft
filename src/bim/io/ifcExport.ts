/**
 * Pure-TypeScript IFC4 STEP (ISO 10303-21) exporter for `.ambd` BIM models.
 *
 * Emits spatial containment (`IfcProject -> IfcSite -> IfcBuilding -> IfcBuildingStorey`),
 * `IfcGrid` axes, extruded 3D element geometry (`IfcExtrudedAreaSolid`), hosted openings
 * (`IfcRelVoidsElement` / `IfcOpeningElement` / `IfcRelFillsElement`), and `Pset_*Common`
 * property sets (including `LoadBearing` from `structural.ts`).
 */

import { t } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { SolidEntity } from "../../engine/scene/entity";
import type { Category } from "../element/category";
import { beamRun, beamSection, beamSoffit } from "../element/beam";
import { beamSystemRuns, isBeamSystem } from "../element/beamSystem";
import { braceRun, braceSection } from "../element/brace";
import { columnAt, columnExtent, columnSection } from "../element/column";
import type { Level } from "../element/datum/level";
import type { Element } from "../element/element";
import { resolveFoundation } from "../element/foundation";
import type { Issue } from "../element/issue";
import type { ElementModel } from "../element/model";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
  WRAPPING_PARAMETER,
  cutsItsHost,
  hostedOpenings,
  readWrapping,
} from "../element/opening";
import { resolveRooms, roomPoint } from "../element/room";
import { elementOfEmitted, regenerate } from "../element/solve";
import { isStructural } from "../element/structural";
import { resolveProjectParamValue } from "../element/projectParam";
import { isGeoreferenced, mapConversionAxes } from "../element/coordinates";
import { FAMILY_ID_PARAMETER, FAMILY_TYPE_ID_PARAMETER } from "../element/family";
import {
  isBimMepRun,
  MEP_DIAMETER_PARAMETER,
  MEP_ELEVATION_PARAMETER,
  MEP_HEIGHT_PARAMETER,
  MEP_SHAPE_PARAMETER,
  MEP_SLOPE_PARAMETER,
  MEP_SYSTEM_PARAMETER,
  MEP_WIDTH_PARAMETER,
} from "../element/mepBim";
import { SLAB_SLOPE_PARAMETER, readSlabSlope, slabSlopeGrade } from "../element/slabSlope";
import {
  STACKED_SUBWALLS_PARAMETER,
  WALL_PROFILES_PARAMETER,
  readStackedSubWalls,
  readWallProfiles,
} from "../element/wallProfile";
import { totalThickness, readLayers, LAYERS_PARAMETER } from "../element/wallType";

export interface IfcExportOptions {
  readonly author?: string;
  readonly organization?: string;
  readonly application?: string;
}

export interface IfcExportResult {
  readonly step: string;
  readonly exportedCount: number;
  readonly skippedCount: number;
  readonly losses: string[];
  readonly issues: Issue[];
}

const IFC_GUID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** Deterministic IFC 22-char base-64 GlobalId derived from a stable key. */
function ifcGlobalId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const chars: string[] = [];
  // First char must be 0..3 per IFC GUID spec.
  chars.push(IFC_GUID_CHARS[h1 & 3]!);
  let state = BigInt(h1) | (BigInt(h2) << 32n);
  for (let i = 1; i < 22; i++) {
    state = (state * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    chars.push(IFC_GUID_CHARS[Number((state >> 56n) & 63n)]!);
  }
  return chars.join("");
}

function stepStr(raw: string): string {
  return `'${raw.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

function stepNum(n: number): string {
  const clean = Math.abs(n) < 1e-9 ? 0 : n;
  const s = Number.isInteger(clean) ? `${clean}.` : clean.toFixed(6).replace(/0+$/, "");
  return s.endsWith(".") ? s : s.includes(".") ? s : `${s}.`;
}

class StepBuilder {
  private nextId = 1;
  readonly lines: string[] = [];

  add(entityType: string, ...args: string[]): number {
    const id = this.nextId++;
    this.lines.push(`#${id}=${entityType}(${args.join(",")});`);
    return id;
  }

  pt3(x: number, y: number, z: number): number {
    return this.add("IFCCARTESIANPOINT", `(${stepNum(x)},${stepNum(y)},${stepNum(z)})`);
  }

  pt2(x: number, y: number): number {
    return this.add("IFCCARTESIANPOINT", `(${stepNum(x)},${stepNum(y)})`);
  }

  dir3(x: number, y: number, z: number): number {
    return this.add("IFCDIRECTION", `(${stepNum(x)},${stepNum(y)},${stepNum(z)})`);
  }

  axis3(origin: number, axisZ?: number, refX?: number): number {
    return this.add(
      "IFCAXIS2PLACEMENT3D",
      `#${origin}`,
      axisZ ? `#${axisZ}` : "$",
      refX ? `#${refX}` : "$",
    );
  }

  axis2(origin: number): number {
    return this.add("IFCAXIS2PLACEMENT2D", `#${origin}`, "$");
  }

  localPlacement(parentId: number | null, x: number, y: number, z: number, angleRad = 0): number {
    const pt = this.pt3(x, y, z);
    const zDir = this.dir3(0, 0, 1);
    const xDir =
      Math.abs(angleRad) > 1e-9
        ? this.dir3(Math.cos(angleRad), Math.sin(angleRad), 0)
        : this.dir3(1, 0, 0);
    const ax = this.axis3(pt, zDir, xDir);
    return this.add("IFCLOCALPLACEMENT", parentId ? `#${parentId}` : "$", `#${ax}`);
  }
}

interface PrismSpec {
  readonly worldLoop: Point[];
  readonly baseZ: number;
  readonly height: number;
}

function solidPrisms(solid: SolidEntity): PrismSpec[] {
  const baseZ = solid.elevation ?? 0;
  const prim = solid.primitive;
  if (prim.kind === "box") {
    const hw = prim.length / 2;
    const hd = prim.width / 2;
    const c = Math.cos(solid.rotation);
    const s = Math.sin(solid.rotation);
    const corners = [
      { lx: -hw, ly: -hd },
      { lx: hw, ly: -hd },
      { lx: hw, ly: hd },
      { lx: -hw, ly: hd },
    ];
    return [
      {
        worldLoop: corners.map((p) => ({
          x: solid.at.x + p.lx * c - p.ly * s,
          y: solid.at.y + p.lx * s + p.ly * c,
        })),
        baseZ,
        height: prim.height,
      },
    ];
  }
  if (prim.kind === "cylinder") {
    const r = prim.radius;
    const pts: Point[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16;
      pts.push({ x: solid.at.x + r * Math.cos(a), y: solid.at.y + r * Math.sin(a) });
    }
    return [{ worldLoop: pts, baseZ, height: prim.height }];
  }
  if (prim.kind === "extrusion" && prim.loop.length >= 3 && !solid.tilt) {
    const c = Math.cos(solid.rotation);
    const s = Math.sin(solid.rotation);
    const pts = prim.loop.map((p) => ({
      x: solid.at.x + p.x * c - p.y * s,
      y: solid.at.y + p.x * s + p.y * c,
    }));
    return [{ worldLoop: pts, baseZ, height: prim.height }];
  }
  return [];
}

function elementPrisms(
  model: ElementModel,
  element: Element,
  solidsByElement: ReadonlyMap<string, SolidEntity[]>,
): PrismSpec[] {
  if ((element.category === "wall" || element.category === "curtainWall") && element.location?.kind === "line") {
    const { start, end } = element.location;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      const type = model.type(element.typeId);
      const { layers } = readLayers(type?.values[LAYERS_PARAMETER] ?? null);
      const thickness =
        layers.length > 0
          ? totalThickness(layers)
          : typeof type?.values["thickness"] === "number" && (type.values["thickness"] as number) > 0
            ? (type.values["thickness"] as number)
            : 200;
      const nx = (-dy / len) * (thickness / 2);
      const ny = (dx / len) * (thickness / 2);
      const level = model.level(element.level);
      const baseZ = (level?.elevation ?? 0) + (typeof element.parameters["baseOffset"] === "number" ? element.parameters["baseOffset"] : 0);
      const rawH = element.parameters["height"] ?? element.parameters["unconnectedHeight"];
      const height = typeof rawH === "number" && rawH > 0 ? rawH : 2700;
      return [
        {
          worldLoop: [
            { x: start.x - nx, y: start.y - ny },
            { x: end.x - nx, y: end.y - ny },
            { x: end.x + nx, y: end.y + ny },
            { x: start.x + nx, y: start.y + ny },
          ],
          baseZ,
          height,
        },
      ];
    }
  }

  if (element.category === "column") {
    const at = columnAt(model, element);
    if (!("refusal" in at)) {
      const { width, depth } = columnSection(model, element);
      const { base, top } = columnExtent(model, element);
      const hw = width / 2;
      const hd = depth / 2;
      return [
        {
          worldLoop: [
            { x: at.at.x - hw, y: at.at.y - hd },
            { x: at.at.x + hw, y: at.at.y - hd },
            { x: at.at.x + hw, y: at.at.y + hd },
            { x: at.at.x - hw, y: at.at.y + hd },
          ],
          baseZ: base,
          height: Math.max(100, top - base),
        },
      ];
    }
  }

  if (element.category === "beam") {
    const { width, depth } = beamSection(model, element);
    const soffit = beamSoffit(model, element);
    const runs = isBeamSystem(element)
      ? (() => {
          const s = beamSystemRuns(model, element);
          return "refusal" in s ? [] : s.runs;
        })()
      : (() => {
          const r = beamRun(model, element);
          return "refusal" in r ? [] : [r];
        })();
    const out: PrismSpec[] = [];
    for (const r of runs) {
      const dx = r.b.x - r.a.x;
      const dy = r.b.y - r.a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const nx = (-dy / len) * (width / 2);
      const ny = (dx / len) * (width / 2);
      out.push({
        worldLoop: [
          { x: r.a.x - nx, y: r.a.y - ny },
          { x: r.b.x - nx, y: r.b.y - ny },
          { x: r.b.x + nx, y: r.b.y + ny },
          { x: r.a.x + nx, y: r.a.y + ny },
        ],
        baseZ: soffit,
        height: depth,
      });
    }
    if (out.length) return out;
  }

  if (element.category === "brace") {
    const r = braceRun(model, element);
    if (!("refusal" in r)) {
      const { width, depth } = braceSection(model, element);
      const dx = r.b.x - r.a.x;
      const dy = r.b.y - r.a.y;
      const planLen = Math.hypot(dx, dy);
      const nx = planLen > 1e-6 ? (-dy / planLen) * (width / 2) : width / 2;
      const ny = planLen > 1e-6 ? (dx / planLen) * (width / 2) : 0;
      const minZ = Math.min(r.a.z, r.b.z);
      const maxZ = Math.max(r.a.z, r.b.z);
      return [
        {
          worldLoop: [
            { x: r.a.x - nx, y: r.a.y - ny },
            { x: r.b.x - nx, y: r.b.y - ny },
            { x: r.b.x + nx, y: r.b.y + ny },
            { x: r.a.x + nx, y: r.a.y + ny },
          ],
          baseZ: minZ,
          height: Math.max(depth, maxZ - minZ),
        },
      ];
    }
  }

  if (element.category === "foundation") {
    const f = resolveFoundation(model, element);
    if (!("refusal" in f)) {
      return [{ worldLoop: f.loop, baseZ: f.base, height: Math.max(50, f.top - f.base) }];
    }
  }

  const emitted = solidsByElement.get(element.id) ?? [];
  const fromSolids: PrismSpec[] = [];
  for (const s of emitted) {
    fromSolids.push(...solidPrisms(s));
  }
  if (fromSolids.length) return fromSolids;

  if (element.category === "room") {
    const rooms = resolveRooms(model);
    const resolved = rooms.byId.get(element.id);
    const levelZ = model.level(element.level)?.elevation ?? 0;
    if (resolved && resolved.loop && resolved.loop.length >= 3) {
      const h = resolved.volume && resolved.area ? Math.round(resolved.volume / resolved.area) : 2700;
      return [{ worldLoop: resolved.loop, baseZ: levelZ, height: Math.max(50, h) }];
    }
    const pt = roomPoint(element);
    if (pt) {
      return [
        {
          worldLoop: [
            { x: pt.x - 500, y: pt.y - 500 },
            { x: pt.x + 500, y: pt.y - 500 },
            { x: pt.x + 500, y: pt.y + 500 },
            { x: pt.x - 500, y: pt.y + 500 },
          ],
          baseZ: levelZ,
          height: 2700,
        },
      ];
    }
  }

  if (element.location?.kind === "boundary" && element.location.points.length >= 3) {
    const levelZ = model.level(element.level)?.elevation ?? 0;
    const h = typeof element.parameters["height"] === "number" ? element.parameters["height"] : 200;
    return [{ worldLoop: [...element.location.points], baseZ: levelZ, height: Math.max(50, h) }];
  }

  return [];
}

function ifcClassForCategory(cat: Category): { entity: string; pset: string; predef?: string } {
  switch (cat) {
    case "wall":
      return { entity: "IFCWALL", pset: "Pset_WallCommon", predef: ".STANDARD." };
    case "floor":
      return { entity: "IFCSLAB", pset: "Pset_SlabCommon", predef: ".FLOOR." };
    case "roof":
      return { entity: "IFCROOF", pset: "Pset_RoofCommon", predef: ".NOTDEFINED." };
    case "ceiling":
      return { entity: "IFCCOVERING", pset: "Pset_CoveringCommon", predef: ".CEILING." };
    case "column":
      return { entity: "IFCCOLUMN", pset: "Pset_ColumnCommon", predef: ".COLUMN." };
    case "beam":
      return { entity: "IFCBEAM", pset: "Pset_BeamCommon", predef: ".BEAM." };
    case "brace":
      return { entity: "IFCMEMBER", pset: "Pset_MemberCommon", predef: ".BRACE." };
    case "foundation":
      return { entity: "IFCFOOTING", pset: "Pset_FootingCommon", predef: ".PAD_FOOTING." };
    case "room":
      return { entity: "IFCSPACE", pset: "Pset_SpaceCommon", predef: ".INTERNAL." };
    case "stair":
      return { entity: "IFCSTAIR", pset: "Pset_StairCommon", predef: ".NOTDEFINED." };
    case "ramp":
      return { entity: "IFCRAMP", pset: "Pset_RampCommon", predef: ".NOTDEFINED." };
    case "railing":
      return { entity: "IFCRAILING", pset: "Pset_RailingCommon", predef: ".HANDRAIL." };
    case "curtainWall":
      return { entity: "IFCCURTAINWALL", pset: "Pset_CurtainWallCommon", predef: ".NOTDEFINED." };
    case "door":
      return { entity: "IFCDOOR", pset: "Pset_DoorCommon", predef: ".DOOR." };
    case "window":
      return { entity: "IFCWINDOW", pset: "Pset_WindowCommon", predef: ".WINDOW." };
    case "opening":
      return { entity: "IFCOPENINGELEMENT", pset: "Pset_OpeningElementCommon", predef: ".OPENING." };
    case "roofTrim":
      return { entity: "IFCMEMBER", pset: "Pset_MemberCommon", predef: ".MEMBER." };
    case "mass":
    default:
      return { entity: "IFCBUILDINGELEMENTPROXY", pset: "Pset_BuildingElementProxyCommon", predef: ".NOTDEFINED." };
  }
}

function buildExtrudedShapeRep(
  sb: StepBuilder,
  subCtxId: number,
  prisms: readonly PrismSpec[],
  storeyElev: number,
): number | null {
  if (!prisms.length) return null;
  const itemIds: number[] = [];
  const upDir = sb.dir3(0, 0, 1);

  for (const prism of prisms) {
    if (prism.worldLoop.length < 3 || prism.height <= 0) continue;
    const pts = prism.worldLoop.map((p) => sb.pt2(p.x, p.y));
    pts.push(pts[0]!);
    const poly = sb.add("IFCPOLYLINE", `(${pts.map((id) => `#${id}`).join(",")})`);
    const profile = sb.add("IFCARBITRARYCLOSEDPROFILEDEF", ".AREA.", "$", `#${poly}`);
    const origin = sb.pt3(0, 0, prism.baseZ - storeyElev);
    const ax = sb.axis3(origin, sb.dir3(0, 0, 1), sb.dir3(1, 0, 0));
    const solidId = sb.add(
      "IFCEXTRUDEDAREASOLID",
      `#${profile}`,
      `#${ax}`,
      `#${upDir}`,
      stepNum(prism.height),
    );
    itemIds.push(solidId);
  }
  if (!itemIds.length) return null;

  const rep = sb.add(
    "IFCSHAPEREPRESENTATION",
    `#${subCtxId}`,
    "'Body'",
    "'SweptSolid'",
    `(${itemIds.map((id) => `#${id}`).join(",")})`,
  );
  return sb.add("IFCPRODUCTDEFINITIONSHAPE", "$", "$", `(${`#${rep}`})`);
}

/** Export a parametric BIM `ElementModel` to deterministic IFC4 STEP text. */
export function exportModelToIfc4(
  model: ElementModel,
  opts: IfcExportOptions = {},
): IfcExportResult {
  const sb = new StepBuilder();
  const losses: string[] = [];
  const issues: Issue[] = [];

  const person = sb.add("IFCPERSON", "$", stepStr(opts.author || "Architect"), "$", "$", "$", "$", "$", "$");
  const org = sb.add("IFCORGANIZATION", "$", stepStr(opts.organization || "Amalgative"), "$", "$", "$");
  const personOrg = sb.add("IFCPERSONANDORGANIZATION", `#${person}`, `#${org}`, "$");
  const app = sb.add(
    "IFCAPPLICATION",
    `#${org}`,
    "'0.9.7'",
    stepStr(opts.application || "Amalgative Draft"),
    "'DraftBIM'",
  );
  const ts = Math.floor(Date.now() / 1000);
  const owner = sb.add("IFCOWNERHISTORY", `#${personOrg}`, `#${app}`, "$", ".NOCHANGE.", "$", "$", "$", `${ts}`);

  const worldOrigin = sb.pt3(0, 0, 0);
  const zAxis = sb.dir3(0, 0, 1);
  const xAxis = sb.dir3(1, 0, 0);
  const worldAx = sb.axis3(worldOrigin, zAxis, xAxis);
  const ctx3d = sb.add(
    "IFCGEOMETRICREPRESENTATIONCONTEXT",
    "$",
    "'Model'",
    "3",
    "1.E-05",
    `#${worldAx}`,
    "$",
  );
  const coords = model.project.sharedCoordinates;
  if (coords && isGeoreferenced(coords)) {
    const crsName = coords.crsName?.trim() || "LOCAL";
    const geoDatum = coords.geodeticDatum?.trim() ? stepStr(coords.geodeticDatum.trim()) : "$";
    const vertDatum = coords.verticalDatum?.trim() ? stepStr(coords.verticalDatum.trim()) : "$";
    const crsId = sb.add(
      "IFCPROJECTEDCRS",
      stepStr(crsName),
      "$",
      geoDatum,
      vertDatum,
      "$",
      "$",
      "$",
    );
    const axes = mapConversionAxes(coords.trueNorthDeg);
    const mapScale = coords.mapScale && coords.mapScale > 0 ? coords.mapScale : 1;
    sb.add(
      "IFCMAPCONVERSION",
      "#" + String(ctx3d),
      "#" + String(crsId),
      stepNum(coords.surveyPoint.easting),
      stepNum(coords.surveyPoint.northing),
      stepNum(coords.surveyPoint.elevation),
      stepNum(axes.xAxisAbscissa),
      stepNum(axes.xAxisOrdinate),
      stepNum(mapScale),
    );
  }
  const bodySubCtx = sb.add(
    "IFCGEOMETRICREPRESENTATIONSUBCONTEXT",
    "'Body'",
    "'Model'",
    "*",
    "*",
    "*",
    "*",
    `#${ctx3d}`,
    "$",
    ".MODEL_VIEW.",
    "$",
  );

  const uLen = sb.add("IFCSIUNIT", "*", ".LENGTHUNIT.", ".MILLI.", ".METRE.");
  const uArea = sb.add("IFCSIUNIT", "*", ".AREAUNIT.", "$", ".SQUARE_METRE.");
  const uVol = sb.add("IFCSIUNIT", "*", ".VOLUMEUNIT.", "$", ".CUBIC_METRE.");
  const uAng = sb.add("IFCSIUNIT", "*", ".PLANEANGLEUNIT.", "$", ".RADIAN.");
  const units = sb.add("IFCUNITASSIGNMENT", `(#${uLen},#${uArea},#${uVol},#${uAng})`);

  const projName = model.project.name || "Untitled";
  const projectId = sb.add(
    "IFCPROJECT",
    stepStr(ifcGlobalId(`proj:${projName}`)),
    `#${owner}`,
    stepStr(projName),
    stepStr(model.project.number || ""),
    "$",
    "$",
    "$",
    `(#${ctx3d})`,
    `#${units}`,
  );

  const sitePlace = sb.localPlacement(null, 0, 0, 0);
  const siteId = sb.add(
    "IFCSITE",
    stepStr(ifcGlobalId("site:default")),
    `#${owner}`,
    stepStr(model.project.siteAddress || "Site"),
    "$",
    "$",
    `#${sitePlace}`,
    "$",
    "$",
    ".ELEMENT.",
    "$",
    "$",
    "$",
    "$",
    "$",
  );
  const bldgPlace = sb.localPlacement(sitePlace, 0, 0, 0);
  const bldgId = sb.add(
    "IFCBUILDING",
    stepStr(ifcGlobalId("bldg:default")),
    `#${owner}`,
    stepStr(projName),
    "$",
    "$",
    `#${bldgPlace}`,
    "$",
    "$",
    ".ELEMENT.",
    "$",
    "$",
    "$",
  );

  sb.add(
    "IFCRELAGGREGATES",
    stepStr(ifcGlobalId("agg:proj-site")),
    `#${owner}`,
    "$",
    "$",
    `#${projectId}`,
    `(#${siteId})`,
  );
  sb.add(
    "IFCRELAGGREGATES",
    stepStr(ifcGlobalId("agg:site-bldg")),
    `#${owner}`,
    "$",
    "$",
    `#${siteId}`,
    `(#${bldgId})`,
  );

  // Storeys (one per Level, or a synthetic ground storey if none exists).
  const levels: readonly Level[] = model.levels().length
    ? model.levels()
    : [{ id: "level-0", name: "Ground", elevation: 0, story: true, generatesPlan: true }];
  const storeyByLevel = new Map<string, { stepId: number; placeId: number; elevation: number; contained: number[]; spaces: number[] }>();
  const storeyStepIds: number[] = [];
  for (const lvl of levels) {
    const placeId = sb.localPlacement(bldgPlace, 0, 0, lvl.elevation);
    const stepId = sb.add(
      "IFCBUILDINGSTOREY",
      stepStr(ifcGlobalId(`level:${lvl.id}`)),
      `#${owner}`,
      stepStr(lvl.name),
      "$",
      "$",
      `#${placeId}`,
      "$",
      "$",
      ".ELEMENT.",
      stepNum(lvl.elevation),
    );
    storeyByLevel.set(lvl.id, { stepId, placeId, elevation: lvl.elevation, contained: [], spaces: [] });
    storeyStepIds.push(stepId);
  }
  sb.add(
    "IFCRELAGGREGATES",
    stepStr(ifcGlobalId("agg:bldg-storeys")),
    `#${owner}`,
    "$",
    "$",
    `#${bldgId}`,
    `(${storeyStepIds.map((id) => `#${id}`).join(",")})`,
  );

  // Grids -> IFCGRID + IFCGRIDAXIS
  const grids = model.grids();
  if (grids.length > 0) {
    const uAxes: number[] = [];
    const vAxes: number[] = [];
    const axisCurves: number[] = [];
    for (const g of grids) {
      const p1 = sb.pt3(g.start.x, g.start.y, 0);
      const p2 = sb.pt3(g.end.x, g.end.y, 0);
      const poly = sb.add("IFCPOLYLINE", `(#${p1},#${p2})`);
      axisCurves.push(poly);
      const axId = sb.add("IFCGRIDAXIS", stepStr(g.name), `#${poly}`, ".T.");
      const dx = Math.abs(g.end.x - g.start.x);
      const dy = Math.abs(g.end.y - g.start.y);
      if (dy >= dx) uAxes.push(axId);
      else vAxes.push(axId);
    }
    if (uAxes.length === 0 && vAxes.length > 0) uAxes.push(vAxes[0]!);
    if (vAxes.length === 0 && uAxes.length > 0) vAxes.push(uAxes[0]!);
    const gridRep = sb.add("IFCSHAPEREPRESENTATION", `#${ctx3d}`, "'FootPrint'", "'GeometricCurveSet'", `(${axisCurves.map((c) => `#${c}`).join(",")})`);
    const gridProdShape = sb.add("IFCPRODUCTDEFINITIONSHAPE", "$", "$", `(#${gridRep})`);
    const gridPlace = sb.localPlacement(bldgPlace, 0, 0, 0);
    const gridId = sb.add(
      "IFCGRID",
      stepStr(ifcGlobalId("grid:project")),
      `#${owner}`,
      "'Grid'",
      "$",
      "$",
      `#${gridPlace}`,
      `#${gridProdShape}`,
      `(${uAxes.map((a) => `#${a}`).join(",")})`,
      `(${vAxes.map((a) => `#${a}`).join(",")})`,
      "$",
      ".RECTANGULAR.",
    );
    const firstStorey = storeyByLevel.values().next().value;
    if (firstStorey) firstStorey.contained.push(gridId);
  }

  // Group regenerated solids per element id as geometry fallback.
  const regen = regenerate(model);
  const solidsByEl = new Map<string, SolidEntity[]>();
  for (const ent of regen.entities) {
    if (ent.type !== "solid") continue;
    const ownerId = elementOfEmitted(ent);
    if (!ownerId) continue;
    const list = solidsByEl.get(ownerId) ?? [];
    list.push(ent);
    solidsByEl.set(ownerId, list);
  }

  const elementStepById = new Map<string, { stepId: number; placeId: number; levelZ: number }>();
  let exportedCount = 0;
  let skippedCount = 0;
  const fallbackStorey = storeyByLevel.values().next().value!;

  const attachCommonPset = (productId: number, element: Element, psetName: string): void => {
    const structVal = sb.add(
      "IFCPROPERTYSINGLEVALUE",
      "'LoadBearing'",
      "$",
      isStructural(model, element) ? "IFCBOOLEAN(.T.)" : "IFCBOOLEAN(.F.)",
      "$",
    );
    const typ = model.type(element.typeId);
    const typeName = typ?.name || element.typeId;
    const refVal = sb.add(
      "IFCPROPERTYSINGLEVALUE",
      "'Reference'",
      "$",
      `IFCLABEL(${stepStr(typeName)})`,
      "$",
    );
    const propIds: number[] = [structVal, refVal];
    const fireRating = element.parameters["fireRating"] ?? typ?.values["fireRating"];
    if (typeof fireRating === "string" && fireRating.trim()) {
      propIds.push(
        sb.add("IFCPROPERTYSINGLEVALUE", "'FireRating'", "$", `IFCLABEL(${stepStr(fireRating.trim())})`, "$"),
      );
    }
    const isExternal = element.parameters["isExternal"] ?? typ?.values["isExternal"];
    if (typeof isExternal === "boolean") {
      propIds.push(
        sb.add(
          "IFCPROPERTYSINGLEVALUE",
          "'IsExternal'",
          "$",
          isExternal ? "IFCBOOLEAN(.T.)" : "IFCBOOLEAN(.F.)",
          "$",
        ),
      );
    }
    const thermal = element.parameters["thermalTransmittance"] ?? typ?.values["thermalTransmittance"];
    if (typeof thermal === "number" && Number.isFinite(thermal)) {
      propIds.push(
        sb.add(
          "IFCPROPERTYSINGLEVALUE",
          "'ThermalTransmittance'",
          "$",
          `IFCTHERMALTRANSMITTANCEMEASURE(${stepNum(thermal)})`,
          "$",
        ),
      );
    }
    const acoustic = element.parameters["acousticRating"] ?? typ?.values["acousticRating"];
    if (typeof acoustic === "string" && acoustic.trim()) {
      propIds.push(
        sb.add("IFCPROPERTYSINGLEVALUE", "'AcousticRating'", "$", `IFCLABEL(${stepStr(acoustic.trim())})`, "$"),
      );
    }
    const psetId = sb.add(
      "IFCPROPERTYSET",
      stepStr(ifcGlobalId(`pset:${element.id}`)),
      `#${owner}`,
      stepStr(psetName),
      "$",
      `(${propIds.map((id) => `#${id}`).join(",")})`,
    );
    sb.add(
      "IFCRELDEFINESBYPROPERTIES",
      stepStr(ifcGlobalId(`reldef:${element.id}`)),
      `#${owner}`,
      "$",
      "$",
      `(#${productId})`,
      `#${psetId}`,
    );

    const projectDefs = model.projectParametersForCategory(element.category);
    if (projectDefs.length > 0) {
      const customPropIds: number[] = [];
      for (const def of projectDefs) {
        const val = resolveProjectParamValue(model, element, def);
        if (val === null) continue;
        let ifcVal: string;
        if (typeof val === "boolean") {
          ifcVal = val ? "IFCBOOLEAN(.T.)" : "IFCBOOLEAN(.F.)";
        } else if (typeof val === "number" && Number.isFinite(val)) {
          ifcVal =
            def.kind === "length"
              ? `IFCLENGTHMEASURE(${stepNum(val)})`
              : def.kind === "area"
                ? `IFCAREAMEASURE(${stepNum(val)})`
                : `IFCREAL(${stepNum(val)})`;
        } else {
          ifcVal = `IFCLABEL(${stepStr(String(val))})`;
        }
        customPropIds.push(
          sb.add("IFCPROPERTYSINGLEVALUE", stepStr(def.name), "$", ifcVal, "$"),
        );
      }
      if (customPropIds.length > 0) {
        const projPsetId = sb.add(
          "IFCPROPERTYSET",
          stepStr(ifcGlobalId(`pset:proj:${element.id}`)),
          `#${owner}`,
          "'Pset_AmalgativeProject'",
          "$",
          `(${customPropIds.map((id) => `#${id}`).join(",")})`,
        );
        sb.add(
          "IFCRELDEFINESBYPROPERTIES",
          stepStr(ifcGlobalId(`reldef:proj:${element.id}`)),
          `#${owner}`,
          "$",
          "$",
          `(#${productId})`,
          `#${projPsetId}`,
        );
      }
    }

    // Phase B: slab slope angle Pset for sloped floors.
    if (element.category === "floor") {
      const slopeSpec = readSlabSlope(element.parameters[SLAB_SLOPE_PARAMETER] ?? null);
      if (slopeSpec?.kind === "arrow") {
        const { angleRad } = slabSlopeGrade(slopeSpec);
        const pitchDeg = (angleRad * 180) / Math.PI;
        const slopeProp = sb.add(
          "IFCPROPERTYSINGLEVALUE",
          "'PitchAngle'",
          "$",
          `IFCPLANEANGLEMEASURE(${stepNum(pitchDeg)})`,
          "$",
        );
        const slopePset = sb.add(
          "IFCPROPERTYSET",
          stepStr(ifcGlobalId(`pset:slope:${element.id}`)),
          `#${owner}`,
          "'Pset_AmalgativeSlabSlope'",
          "$",
          `(#${slopeProp})`,
        );
        sb.add(
          "IFCRELDEFINESBYPROPERTIES",
          stepStr(ifcGlobalId(`reldef:slope:${element.id}`)),
          `#${owner}`,
          "$",
          "$",
          `(#${productId})`,
          `#${slopePset}`,
        );
      }
    }

    // Phase B: wall envelope metadata (wrapping, stacked wall tiers, sweeps & reveals).
    if (element.category === "wall") {
      const typeObj = model.type(element.typeId);
      const wrap = readWrapping(typeObj?.values[WRAPPING_PARAMETER] ?? null);
      const stacked = readStackedSubWalls(
        element.parameters[STACKED_SUBWALLS_PARAMETER] ??
          typeObj?.values[STACKED_SUBWALLS_PARAMETER] ??
          null,
      );
      const profiles = readWallProfiles(
        element.parameters[WALL_PROFILES_PARAMETER] ??
          typeObj?.values[WALL_PROFILES_PARAMETER] ??
          null,
      );
      if (wrap !== "none" || stacked.length > 0 || profiles.length > 0) {
        const sweepCount = profiles.filter((p) => p.kind === "sweep").length;
        const revealCount = profiles.filter((p) => p.kind === "reveal").length;
        const envProps = [
          sb.add("IFCPROPERTYSINGLEVALUE", "'Wrapping'", "$", `IFCLABEL(${stepStr(wrap)})`, "$"),
          sb.add(
            "IFCPROPERTYSINGLEVALUE",
            "'StackedTierCount'",
            "$",
            `IFCINTEGER(${stacked.length})`,
            "$",
          ),
          sb.add("IFCPROPERTYSINGLEVALUE", "'SweepCount'", "$", `IFCINTEGER(${sweepCount})`, "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'RevealCount'", "$", `IFCINTEGER(${revealCount})`, "$"),
        ];
        const envPset = sb.add(
          "IFCPROPERTYSET",
          stepStr(ifcGlobalId(`pset:env:${element.id}`)),
          `#${owner}`,
          "'Pset_AmalgativeWallEnvelope'",
          "$",
          `(${envProps.map((id) => `#${id}`).join(",")})`,
        );
        sb.add(
          "IFCRELDEFINESBYPROPERTIES",
          stepStr(ifcGlobalId(`reldef:env:${element.id}`)),
          `#${owner}`,
          "$",
          "$",
          `(#${productId})`,
          `#${envPset}`,
        );
      }
    }

    // Phase C: custom .amfam family metadata Pset.
    if (element.category === "genericModel") {
      const typeObj = model.type(element.typeId);
      const famId = String(
        element.parameters[FAMILY_ID_PARAMETER] ?? typeObj?.values[FAMILY_ID_PARAMETER] ?? "",
      );
      const customFam = famId ? model.customFamily(famId) : undefined;
      if (customFam) {
        const ifcCls = customFam.ifcClass ?? "IfcBuildingElementProxy";
        const connCount = customFam.connectors?.length ?? 0;
        const famProps = [
          sb.add("IFCPROPERTYSINGLEVALUE", "'FamilyId'", "$", "IFCLABEL(" + stepStr(customFam.id) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'FamilyName'", "$", "IFCLABEL(" + stepStr(customFam.name) + ")", "$"),
          sb.add(
            "IFCPROPERTYSINGLEVALUE",
            "'IfcClass'",
            "$",
            "IFCLABEL(" + stepStr(ifcCls) + ")",
            "$",
          ),
          sb.add(
            "IFCPROPERTYSINGLEVALUE",
            "'ConnectorCount'",
            "$",
            "IFCINTEGER(" + String(connCount) + ")",
            "$",
          ),
        ];
        const variantId =
          typeof element.parameters[FAMILY_TYPE_ID_PARAMETER] === "string"
            ? (element.parameters[FAMILY_TYPE_ID_PARAMETER] as string)
            : "";
        if (variantId) {
          const variant = customFam.types?.find((tv) => tv.id === variantId);
          famProps.push(
            sb.add("IFCPROPERTYSINGLEVALUE", "'FamilyTypeId'", "$", "IFCLABEL(" + stepStr(variantId) + ")", "$"),
          );
          if (variant) {
            famProps.push(
              sb.add("IFCPROPERTYSINGLEVALUE", "'FamilyTypeName'", "$", "IFCLABEL(" + stepStr(variant.name) + ")", "$"),
            );
          }
        }
        const famPset = sb.add(
          "IFCPROPERTYSET",
          stepStr(ifcGlobalId(`pset:fam:${element.id}`)),
          `#${owner}`,
          "'Pset_AmalgativeFamily'",
          "$",
          `(${famProps.map((id) => `#${id}`).join(",")})`,
        );
        sb.add(
          "IFCRELDEFINESBYPROPERTIES",
          stepStr(ifcGlobalId(`reldef:fam:${element.id}`)),
          `#${owner}`,
          "$",
          "$",
          `(#${productId})`,
          `#${famPset}`,
        );
      }
      if (isBimMepRun(element)) {
        const sys = String(element.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air");
        const shape = String(element.parameters[MEP_SHAPE_PARAMETER] ?? "rect");
        const diam = Number(element.parameters[MEP_DIAMETER_PARAMETER] ?? 150);
        const w = Number(element.parameters[MEP_WIDTH_PARAMETER] ?? 400);
        const h = Number(element.parameters[MEP_HEIGHT_PARAMETER] ?? 250);
        const elev = Number(element.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
        const slope = Number(element.parameters[MEP_SLOPE_PARAMETER] ?? 0);
        const sectionProfile = shape === "round" ? "CIRCLE" : "RECTANGLE";
        const nominalMm = shape === "round" ? diam : Math.max(w, h);
        const mepProps = [
          sb.add("IFCPROPERTYSINGLEVALUE", "'System'", "$", "IFCLABEL(" + stepStr(sys) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'Shape'", "$", "IFCLABEL(" + stepStr(shape) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'SectionProfile'", "$", "IFCLABEL(" + stepStr(sectionProfile) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'DiameterMm'", "$", "IFCREAL(" + stepNum(diam) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'WidthMm'", "$", "IFCREAL(" + stepNum(w) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'HeightMm'", "$", "IFCREAL(" + stepNum(h) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'ElevationMm'", "$", "IFCREAL(" + stepNum(elev) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'SlopePct'", "$", "IFCREAL(" + stepNum(slope) + ")", "$"),
          sb.add("IFCPROPERTYSINGLEVALUE", "'NominalSizeMm'", "$", "IFCREAL(" + stepNum(nominalMm) + ")", "$"),
        ];
        const mepPset = sb.add(
          "IFCPROPERTYSET",
          stepStr(ifcGlobalId(`pset:mep:${element.id}`)),
          `#${owner}`,
          "'Pset_AmalgativeMep'",
          "$",
          `(${mepProps.map((id) => `#${id}`).join(",")})`,
        );
        sb.add(
          "IFCRELDEFINESBYPROPERTIES",
          stepStr(ifcGlobalId(`reldef:mep:${element.id}`)),
          `#${owner}`,
          "$",
          "$",
          `(#${productId})`,
          `#${mepPset}`,
        );
      }
    }
  };

  // Pass 1: Non-opening elements
  for (const element of model.elements()) {
    if (cutsItsHost(element)) continue;
    const storey = storeyByLevel.get(element.level) ?? fallbackStorey;
    const prisms = elementPrisms(model, element, solidsByEl);
    const shapeRep = buildExtrudedShapeRep(sb, bodySubCtx, prisms, storey.elevation);
    if (!shapeRep) {
      skippedCount++;
      const msg = t("bim.ifc.lossNoSolid", { id: element.id, category: element.category });
      losses.push(msg);
      issues.push({ kind: "lossyExport", subject: element.id, category: element.category, message: msg });
      continue;
    }

    let typeInfo = ifcClassForCategory(element.category);
    if (isBimMepRun(element)) {
      const sys = String(element.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air");
      typeInfo =
        sys === "supply_air" || sys === "return_air"
          ? { entity: "IFCDUCTSEGMENT", pset: "Pset_DuctSegmentTypeCommon", predef: ".RIGIDSEGMENT." }
          : sys === "conduit"
            ? { entity: "IFCCABLECARRIERSEGMENT", pset: "Pset_CableCarrierSegmentTypeCommon", predef: ".CONDUITSEGMENT." }
            : { entity: "IFCPIPESEGMENT", pset: "Pset_PipeSegmentTypeCommon", predef: ".RIGIDSEGMENT." };
    }
    const typeName = model.type(element.typeId)?.name || element.category;
    const elemName =
      typeof element.parameters["name"] === "string" && element.parameters["name"]
        ? (element.parameters["name"] as string)
        : `${typeName} (${element.id})`;
    const placeId = sb.localPlacement(storey.placeId, 0, 0, 0);

    let prodId: number;
    if (element.category === "room") {
      const longName =
        typeof element.parameters["number"] === "string" ? (element.parameters["number"] as string) : elemName;
      prodId = sb.add(
        "IFCSPACE",
        stepStr(ifcGlobalId(`el:${element.id}`)),
        `#${owner}`,
        stepStr(elemName),
        "$",
        "$",
        `#${placeId}`,
        `#${shapeRep}`,
        stepStr(longName),
        ".ELEMENT.",
        ".INTERNAL.",
        "$",
      );
      storey.spaces.push(prodId);
    } else if (typeInfo.entity === "IFCWALL") {
      prodId = sb.add(
        "IFCWALL",
        stepStr(ifcGlobalId(`el:${element.id}`)),
        `#${owner}`,
        stepStr(elemName),
        "$",
        stepStr(typeName),
        `#${placeId}`,
        `#${shapeRep}`,
        stepStr(element.id),
        typeInfo.predef ?? ".STANDARD.",
      );
      storey.contained.push(prodId);
    } else {
      prodId = sb.add(
        typeInfo.entity,
        stepStr(ifcGlobalId(`el:${element.id}`)),
        `#${owner}`,
        stepStr(elemName),
        "$",
        stepStr(typeName),
        `#${placeId}`,
        `#${shapeRep}`,
        stepStr(element.id),
        ...(typeInfo.predef ? [typeInfo.predef] : []),
      );
      storey.contained.push(prodId);
    }

    attachCommonPset(prodId, element, typeInfo.pset);
    elementStepById.set(element.id, { stepId: prodId, placeId, levelZ: storey.elevation });
    exportedCount++;
  }

  // Pass 2: Hosted openings, doors, windows, slab/roof voids, and cross-level shafts
  const emitOpeningVoid = (
    voidKey: string,
    labelId: string,
    hostStep: { stepId: number; placeId: number; levelZ: number },
    openPrism: PrismSpec,
  ): { openingElemId: number; openPlace: number } | null => {
    const openShape = buildExtrudedShapeRep(sb, bodySubCtx, [openPrism], hostStep.levelZ);
    if (!openShape) return null;
    const openPlace = sb.localPlacement(hostStep.placeId, 0, 0, 0);
    const openingElemId = sb.add(
      "IFCOPENINGELEMENT",
      stepStr(ifcGlobalId(`void:${voidKey}`)),
      `#${owner}`,
      stepStr(labelId),
      "$",
      "$",
      `#${openPlace}`,
      `#${openShape}`,
      stepStr(labelId),
      ".OPENING.",
    );
    sb.add(
      "IFCRELVOIDSELEMENT",
      stepStr(ifcGlobalId(`relvoid:${voidKey}`)),
      `#${owner}`,
      "$",
      "$",
      `#${hostStep.stepId}`,
      `#${openingElemId}`,
    );
    return { openingElemId, openPlace };
  };

  for (const element of model.elements()) {
    const isShaft = element.category === "opening" && element.parameters["shaft"] === true;
    if (!cutsItsHost(element) && !isShaft) continue;

    const type = model.type(element.typeId);
    const width = Number(type?.values[WIDTH_PARAMETER] ?? element.parameters[WIDTH_PARAMETER] ?? 900);
    const height = Number(type?.values[HEIGHT_PARAMETER] ?? element.parameters[HEIGHT_PARAMETER] ?? 2100);
    const depth = Number(type?.values["depth"] ?? element.parameters["depth"] ?? width);
    const sill = Number(element.parameters[SILL_PARAMETER] ?? (element.category === "window" ? 900 : 0));

    // Cross-level shaft opening cutting every intersected floor/roof slab
    if (isShaft && element.host?.kind !== "element") {
      const baseZ = model.level(element.level)?.elevation ?? 0;
      const z0 = baseZ + sill;
      const z1 = z0 + height;
      let cx = 0;
      let cy = 0;
      let hasCenter = false;
      if (element.location?.kind === "line") {
        cx = element.location.start.x;
        cy = element.location.start.y;
        hasCenter = true;
      } else if (element.location?.kind === "boundary" && element.location.points.length >= 3) {
        for (const p of element.location.points) {
          cx += p.x;
          cy += p.y;
        }
        cx /= element.location.points.length;
        cy /= element.location.points.length;
        hasCenter = true;
      }
      if (!hasCenter) continue;
      const loop: Point[] =
        element.location?.kind === "boundary" && element.location.points.length >= 3
          ? element.location.points.map((p) => ({ x: p.x, y: p.y }))
          : [
              { x: cx - width / 2, y: cy - depth / 2 },
              { x: cx + width / 2, y: cy - depth / 2 },
              { x: cx + width / 2, y: cy + depth / 2 },
              { x: cx - width / 2, y: cy + depth / 2 },
            ];
      let cutAny = false;
      for (const slab of model.elements()) {
        if (slab.category !== "floor" && slab.category !== "roof") continue;
        const slabStep = elementStepById.get(slab.id);
        if (!slabStep || slab.location?.kind !== "boundary") continue;
        if (slabStep.levelZ < z0 - 1e-3 || slabStep.levelZ > z1 + 1e-3) continue;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const p of slab.location.points) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        if (cx < minX - 1 || cx > maxX + 1 || cy < minY - 1 || cy > maxY + 1) continue;
        const slabThick = Number(model.type(slab.typeId)?.values["thickness"] ?? 200) || 200;
        const emitted = emitOpeningVoid(
          `${element.id}:${slab.id}`,
          `Opening ${element.id}`,
          slabStep,
          { worldLoop: loop, baseZ: slabStep.levelZ - slabThick - 20, height: slabThick + 40 },
        );
        if (emitted) cutAny = true;
      }
      if (cutAny) exportedCount++;
      continue;
    }

    const hostId = element.host?.kind === "element" ? element.host.id : null;
    const host = hostId ? model.element(hostId) : undefined;
    const hostStep = hostId ? elementStepById.get(hostId) : undefined;
    if (!host || !hostStep) {
      skippedCount++;
      const msg = t("bim.ifc.lossNoHost", { id: element.id, category: element.category });
      losses.push(msg);
      issues.push({ kind: "lossyExport", subject: element.id, category: element.category, message: msg });
      continue;
    }

    // Hosted slab/roof opening (floor/roof boundary host)
    if (host.location?.kind === "boundary") {
      let loop: Point[] | null = null;
      if (element.location?.kind === "boundary" && element.location.points.length >= 3) {
        loop = element.location.points.map((p) => ({ x: p.x, y: p.y }));
      } else if (element.location?.kind === "line") {
        const cx = element.location.start.x;
        const cy = element.location.start.y;
        loop = [
          { x: cx - width / 2, y: cy - depth / 2 },
          { x: cx + width / 2, y: cy - depth / 2 },
          { x: cx + width / 2, y: cy + depth / 2 },
          { x: cx - width / 2, y: cy + depth / 2 },
        ];
      }
      if (!loop) continue;
      const slabThick = Number(model.type(host.typeId)?.values["thickness"] ?? 200) || 200;
      const emitted = emitOpeningVoid(element.id, `Opening ${element.id}`, hostStep, {
        worldLoop: loop,
        baseZ: hostStep.levelZ - slabThick - 20,
        height: slabThick + 40,
      });
      if (emitted) exportedCount++;
      continue;
    }

    // Hosted door/window inside straight or curved arc wall (or curtain wall)
    let cx = 0;
    let cy = 0;
    let ux = 1;
    let uy = 0;
    if (host.location?.kind === "line") {
      const dx = host.location.end.x - host.location.start.x;
      const dy = host.location.end.y - host.location.start.y;
      const wallLen = Math.hypot(dx, dy);
      if (wallLen < 1e-6) continue;
      const distAlong = Number(element.parameters[DISTANCE_PARAMETER] ?? wallLen / 2);
      ux = dx / wallLen;
      uy = dy / wallLen;
      cx = host.location.start.x + ux * distAlong;
      cy = host.location.start.y + uy * distAlong;
    } else if (host.location?.kind === "arc") {
      const loc = host.location;
      const sweep = loc.endAngle - loc.startAngle;
      const arcLen = Math.abs(sweep) * loc.radius;
      if (!(loc.radius > 0) || arcLen < 1e-6) continue;
      const distAlong = Number(element.parameters[DISTANCE_PARAMETER] ?? arcLen / 2);
      const theta = loc.startAngle + (distAlong / arcLen) * sweep;
      const tangentAngle = theta + (sweep >= 0 ? Math.PI / 2 : -Math.PI / 2);
      ux = Math.cos(tangentAngle);
      uy = Math.sin(tangentAngle);
      cx = loc.center.x + Math.cos(theta) * loc.radius;
      cy = loc.center.y + Math.sin(theta) * loc.radius;
    } else {
      skippedCount++;
      const msg = t("bim.ifc.lossNoHost", { id: element.id, category: element.category });
      losses.push(msg);
      issues.push({ kind: "lossyExport", subject: element.id, category: element.category, message: msg });
      continue;
    }

    const wallThickness = Number(model.type(host.typeId)?.values["thickness"] ?? 200) || 200;
    const tx = ux * (width / 2);
    const ty = uy * (width / 2);
    const nx = -uy * (wallThickness / 2 + 20);
    const ny = ux * (wallThickness / 2 + 20);

    const openPrism: PrismSpec = {
      worldLoop: [
        { x: cx - tx - nx, y: cy - ty - ny },
        { x: cx + tx - nx, y: cy + ty - ny },
        { x: cx + tx + nx, y: cy + ty + ny },
        { x: cx - tx + nx, y: cy - ty + ny },
      ],
      baseZ: hostStep.levelZ + sill,
      height,
    };

    const voidRes = emitOpeningVoid(element.id, `Opening ${element.id}`, hostStep, openPrism);
    if (!voidRes) continue;
    const { openingElemId, openPlace } = voidRes;

    if (element.category === "door" || element.category === "window") {
      const leafNx = -uy * 35;
      const leafNy = ux * 35;
      const leafPrism: PrismSpec = {
        worldLoop: [
          { x: cx - tx - leafNx, y: cy - ty - leafNy },
          { x: cx + tx - leafNx, y: cy + ty - leafNy },
          { x: cx + tx + leafNx, y: cy + ty + leafNy },
          { x: cx - tx + leafNx, y: cy - ty + leafNy },
        ],
        baseZ: hostStep.levelZ + sill,
        height,
      };
      const fillShape = buildExtrudedShapeRep(sb, bodySubCtx, [leafPrism], hostStep.levelZ);
      const fillPlace = sb.localPlacement(openPlace, 0, 0, 0);
      const cls = ifcClassForCategory(element.category);
      const fillId = sb.add(
        cls.entity,
        stepStr(ifcGlobalId(`el:${element.id}`)),
        `#${owner}`,
        stepStr((type?.name ?? element.category) + " (" + element.id + ")"),
        "$",
        stepStr(type?.name ?? element.category),
        `#${fillPlace}`,
        fillShape ? `#${fillShape}` : "$",
        stepStr(element.id),
        stepNum(height),
        stepNum(width),
        cls.predef ?? ".NOTDEFINED.",
        ".NOTDEFINED.",
        "$",
      );
      sb.add(
        "IFCRELFILLSELEMENT",
        stepStr(ifcGlobalId(`relfill:${element.id}`)),
        `#${owner}`,
        "$",
        "$",
        `#${openingElemId}`,
        `#${fillId}`,
      );
      const hostStorey = storeyByLevel.get(host.level) ?? fallbackStorey;
      hostStorey.contained.push(fillId);
      attachCommonPset(fillId, element, cls.pset);
      void hostedOpenings;
    }
    exportedCount++;
  }

  // Pass 3: IFC4 distribution ports + port-to-port connections for touching MEP runs
  interface ExportedMepPort {
    readonly portId: number;
    readonly system: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }
  const mepPorts: ExportedMepPort[] = [];
  for (const element of model.elements()) {
    if (!isBimMepRun(element) || element.location?.kind !== "line") continue;
    const hostStep = elementStepById.get(element.id);
    if (!hostStep) continue;
    const sys = String(element.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air");
    const elev = Number(element.parameters[MEP_ELEVATION_PARAMETER] ?? 2400);
    const slopePct = Number(element.parameters[MEP_SLOPE_PARAMETER] ?? 0);
    const { start, end } = element.location;
    const runLen = Math.hypot(end.x - start.x, end.y - start.y);
    const dz = runLen * (slopePct / 100);
    const pts: readonly [string, number, number, number, string][] = [
      ["src", start.x, start.y, hostStep.levelZ + elev, ".SOURCE."],
      ["snk", end.x, end.y, hostStep.levelZ + elev + dz, ".SINK."],
    ];
    for (const [tag, px, py, pz, flow] of pts) {
      const pPlace = sb.localPlacement(hostStep.placeId, px, py, pz - hostStep.levelZ);
      const portId = sb.add(
        "IFCDISTRIBUTIONPORT",
        stepStr(ifcGlobalId(`port:${element.id}:${tag}`)),
        `#${owner}`,
        stepStr(`${element.id}:${tag}`),
        "$",
        "$",
        `#${pPlace}`,
        "$",
        stepStr(`${element.id}:${tag}`),
        flow,
      );
      sb.add(
        "IFCRELCONNECTSPORTTOELEMENT",
        stepStr(ifcGlobalId(`relportel:${element.id}:${tag}`)),
        `#${owner}`,
        "$",
        "$",
        `#${portId}`,
        `#${hostStep.stepId}`,
      );
      mepPorts.push({ portId, system: sys, x: px, y: py, z: pz });
    }
  }
  const connectedPairs = new Set<string>();
  for (let i = 0; i < mepPorts.length; i++) {
    for (let j = i + 1; j < mepPorts.length; j++) {
      const a = mepPorts[i]!;
      const b = mepPorts[j]!;
      if (a.system !== b.system) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 25) continue;
      const key = `${a.portId}:${b.portId}`;
      if (connectedPairs.has(key)) continue;
      connectedPairs.add(key);
      sb.add(
        "IFCRELCONNECTSPORTS",
        stepStr(ifcGlobalId(`relports:${key}`)),
        `#${owner}`,
        "$",
        "$",
        `#${a.portId}`,
        `#${b.portId}`,
        "$",
      );
    }
  }

  for (const s of storeyByLevel.values()) {
    if (s.contained.length > 0) {
      sb.add(
        "IFCRELCONTAINEDINSPATIALSTRUCTURE",
        stepStr(ifcGlobalId(`relcontain:${s.stepId}`)),
        `#${owner}`,
        "$",
        "$",
        `(${s.contained.map((id) => `#${id}`).join(",")})`,
        `#${s.stepId}`,
      );
    }
    if (s.spaces.length > 0) {
      sb.add(
        "IFCRELAGGREGATES",
        stepStr(ifcGlobalId(`relspaces:${s.stepId}`)),
        `#${owner}`,
        "$",
        "$",
        `#${s.stepId}`,
        `(${s.spaces.map((id) => `#${id}`).join(",")})`,
      );
    }
  }

  const timestamp = new Date().toISOString().replace(/\.\d+Z$/, "");
  const fnArgs = [
    stepStr(`${projName}.ifc`),
    stepStr(timestamp),
    `(${stepStr(opts.author || "Architect")})`,
    `(${stepStr(opts.organization || "Amalgative")})`,
    "'Amalgative Draft'",
    "'Amalgative Draft'",
    "''",
  ].join(",");
  const header = [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');",
    `FILE_NAME(${fnArgs});`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
  ].join("\n");

  const body = sb.lines.join("\n");
  const step = `${header}\n${body}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return { step, exportedCount, skippedCount, losses, issues };
}
