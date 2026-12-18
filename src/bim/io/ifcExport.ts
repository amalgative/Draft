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
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER, cutsItsHost, hostedOpenings } from "../element/opening";
import { resolveRooms, roomPoint } from "../element/room";
import { elementOfEmitted, regenerate } from "../element/solve";
import { isStructural } from "../element/structural";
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
  if (element.category === "wall" && element.location?.kind === "line") {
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
    const typeName = model.type(element.typeId)?.name || element.typeId;
    const refVal = sb.add(
      "IFCPROPERTYSINGLEVALUE",
      "'Reference'",
      "$",
      `IFCLABEL(${stepStr(typeName)})`,
      "$",
    );
    const psetId = sb.add(
      "IFCPROPERTYSET",
      stepStr(ifcGlobalId(`pset:${element.id}`)),
      `#${owner}`,
      stepStr(psetName),
      "$",
      `(#${structVal},#${refVal})`,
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

    const typeInfo = ifcClassForCategory(element.category);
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

  // Pass 2: Hosted openings, doors, and windows (IFCRELVOIDSELEMENT + IFCRELFILLSELEMENT)
  for (const element of model.elements()) {
    if (!cutsItsHost(element)) continue;
    const hostId = element.host?.kind === "element" ? element.host.id : null;
    const host = hostId ? model.element(hostId) : undefined;
    const hostStep = hostId ? elementStepById.get(hostId) : undefined;
    if (!host || !hostStep || host.location?.kind !== "line") {
      skippedCount++;
      const msg = t("bim.ifc.lossNoHost", { id: element.id, category: element.category });
      losses.push(msg);
      issues.push({ kind: "lossyExport", subject: element.id, category: element.category, message: msg });
      continue;
    }

    const start = host.location.start;
    const end = host.location.end;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const wallLen = Math.hypot(dx, dy);
    if (wallLen < 1e-6) continue;

    const type = model.type(element.typeId);
    const distAlong = Number(element.parameters[DISTANCE_PARAMETER] ?? wallLen / 2);
    const width = Number(type?.values[WIDTH_PARAMETER] ?? element.parameters[WIDTH_PARAMETER] ?? 900);
    const height = Number(type?.values[HEIGHT_PARAMETER] ?? element.parameters[HEIGHT_PARAMETER] ?? 2100);
    const sill = Number(element.parameters[SILL_PARAMETER] ?? (element.category === "window" ? 900 : 0));
    const wallThickness = Number(model.type(host.typeId)?.values["thickness"] ?? 200) || 200;

    const cx = start.x + (dx / wallLen) * distAlong;
    const cy = start.y + (dy / wallLen) * distAlong;
    const angle = Math.atan2(dy, dx);
    const tx = (dx / wallLen) * (width / 2);
    const ty = (dy / wallLen) * (width / 2);
    const nx = (-dy / wallLen) * (wallThickness / 2 + 20);
    const ny = (dx / wallLen) * (wallThickness / 2 + 20);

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

    const openShape = buildExtrudedShapeRep(sb, bodySubCtx, [openPrism], hostStep.levelZ);
    if (!openShape) continue;
    const openPlace = sb.localPlacement(hostStep.placeId, 0, 0, 0);
    const openingElemId = sb.add(
      "IFCOPENINGELEMENT",
      stepStr(ifcGlobalId(`void:${element.id}`)),
      `#${owner}`,
      stepStr(`Opening ${element.id}`),
      "$",
      "$",
      `#${openPlace}`,
      `#${openShape}`,
      stepStr(element.id),
      ".OPENING.",
    );
    sb.add(
      "IFCRELVOIDSELEMENT",
      stepStr(ifcGlobalId(`relvoid:${element.id}`)),
      `#${owner}`,
      "$",
      "$",
      `#${hostStep.stepId}`,
      `#${openingElemId}`,
    );

    if (element.category === "door" || element.category === "window") {
      const leafNx = (-dy / wallLen) * 35;
      const leafNy = (dx / wallLen) * 35;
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
      void angle;
      void hostedOpenings;
    }
    exportedCount++;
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
