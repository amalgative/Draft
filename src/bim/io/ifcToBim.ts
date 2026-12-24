/**
 * IFC4 / IFC2x3 -> `.ambd` BIM ElementModel importer reusing Draft's GeoK STEP
 * `readIfcBodies` + `extractIfcMetadata` + `.ifczip` reader (zero duplicate Part-21 parser).
 */

import { parseStepFile, type StepValue } from "@amalgative/geometry-kernel";
import { t, tPlural } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { extractIfcFromZip, readIfcBodies } from "../../io/ifcImport";
import type { IfcElementInfo, IfcSpatialNode } from "../../io/ifcMetadata";
import type { Category } from "../element/category";
import { END_A_PARAMETER, END_B_PARAMETER, SECTION_DEPTH_PARAMETER as BEAM_DEPTH_PARAMETER, SECTION_WIDTH_PARAMETER as BEAM_WIDTH_PARAMETER, writeEnd } from "../element/beam";
import { BRACE_END_PARAMETER, BRACE_START_PARAMETER, writeBraceEnd } from "../element/brace";
import { GRID_A_PARAMETER, GRID_B_PARAMETER, SECTION_DEPTH_PARAMETER, SECTION_WIDTH_PARAMETER } from "../element/column";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { trueNorthDegFromAxes } from "../element/coordinates";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import { STRUCTURAL_PARAMETER } from "../element/structural";
import { LAYERS_PARAMETER, writeLayers } from "../element/wallType";
import { BIM_MEP_SYSTEMS, createBimMepRun, type BimMepSystem } from "../element/mepBim";

export interface IfcToBimResult {
  readonly schema: string;
  readonly importedElements: number;
  readonly levelsAdded: number;
  readonly detachedEntities: Entity[];
  readonly losses: string[];
  readonly refusal?: string;
}

const IFC_CATEGORY_MAP: Record<string, Category> = {
  IFCWALL: "wall",
  IFCWALLSTANDARDCASE: "wall",
  IFCWALLELEMENTEDCASE: "wall",
  IFCSLAB: "floor",
  IFCROOF: "roof",
  IFCCOVERING: "ceiling",
  IFCCOLUMN: "column",
  IFCBEAM: "beam",
  IFCMEMBER: "brace",
  IFCFOOTING: "foundation",
  IFCSPACE: "room",
  IFCSTAIR: "stair",
  IFCSTAIRFLIGHT: "stair",
  IFCRAMP: "ramp",
  IFCRAMPFLIGHT: "ramp",
  IFCRAILING: "railing",
  IFCCURTAINWALL: "curtainWall",
};

function footprintFromSolid(solid: SolidEntity): Point[] {
  const prim = solid.primitive;
  if (prim.kind === "extrusion" && prim.loop.length >= 3) {
    const c = Math.cos(solid.rotation);
    const s = Math.sin(solid.rotation);
    const pts = prim.loop.map((p) => ({
      x: solid.at.x + p.x * c - p.y * s,
      y: solid.at.y + p.x * s + p.y * c,
    }));
    if (
      pts.length > 3 &&
      Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.y - pts[pts.length - 1]!.y) < 1e-6
    ) {
      pts.pop();
    }
    return pts;
  }
  if (prim.kind === "box") {
    const hw = prim.length / 2;
    const hd = prim.width / 2;
    const c = Math.cos(solid.rotation);
    const s = Math.sin(solid.rotation);
    return [
      { x: solid.at.x - hw * c + hd * s, y: solid.at.y - hw * s - hd * c },
      { x: solid.at.x + hw * c + hd * s, y: solid.at.y + hw * s - hd * c },
      { x: solid.at.x + hw * c - hd * s, y: solid.at.y + hw * s + hd * c },
      { x: solid.at.x - hw * c - hd * s, y: solid.at.y - hw * s + hd * c },
    ];
  }
  if (prim.kind === "cylinder") {
    const r = prim.radius;
    return [
      { x: solid.at.x - r, y: solid.at.y - r },
      { x: solid.at.x + r, y: solid.at.y - r },
      { x: solid.at.x + r, y: solid.at.y + r },
      { x: solid.at.x - r, y: solid.at.y + r },
    ];
  }
  return [];
}

function centerAndSpanOfLoop(loop: readonly Point[]): {
  start: Point;
  end: Point;
  thickness: number;
  center: Point;
  width: number;
  depth: number;
} | null {
  if (loop.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };

  // Find longest edge to approximate principal run direction (walls, beams, braces).
  let bestLen = 0;
  let ux = 1;
  let uy = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > bestLen) {
      bestLen = d;
      ux = (b.x - a.x) / d;
      uy = (b.y - a.y) / d;
    }
  }
  const vx = -uy;
  const vy = ux;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of loop) {
    const u = (p.x - center.x) * ux + (p.y - center.y) * uy;
    const v = (p.x - center.x) * vx + (p.y - center.y) * vy;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const midV = (minV + maxV) / 2;
  return {
    start: { x: center.x + ux * minU + vx * midV, y: center.y + uy * minU + vy * midV },
    end: { x: center.x + ux * maxU + vx * midV, y: center.y + uy * maxU + vy * midV },
    thickness: Math.max(10, Math.round(maxV - minV)),
    center,
    width: Math.max(50, Math.round(maxX - minX)),
    depth: Math.max(50, Math.round(maxY - minY)),
  };
}

function extractCommonPsetParams(info: IfcElementInfo): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const ps of info.propertySets) {
    if (!ps.name.toLowerCase().startsWith("pset_")) continue;
    for (const prop of ps.properties) {
      const k = prop.name.toLowerCase();
      if (k === "firerating" && prop.value) out["fireRating"] = prop.value;
      else if (k === "acousticrating" && prop.value) out["acousticRating"] = prop.value;
      else if (k === "isexternal") {
        out["isExternal"] = prop.value.toLowerCase() === "true" || prop.value === "T";
      } else if (k === "thermaltransmittance") {
        const n = Number(prop.value);
        if (Number.isFinite(n)) out["thermalTransmittance"] = n;
      }
    }
  }
  return out;
}

function stepRefId(v: StepValue | undefined): number | null {
  return v && v.kind === "ref" ? v.id : null;
}

function stepNumValue(v: StepValue | undefined): number | null {
  if (!v) return null;
  if (v.kind === "real" || v.kind === "integer") return Number.isFinite(v.value) ? v.value : null;
  return null;
}

function buildFillHostMap(stepText: string): Map<number, number> {
  const parsed = parseStepFile(stepText);
  if (!parsed.ok) return new Map();
  const openingToHost = new Map<number, number>();
  const fillToOpening = new Map<number, number>();
  for (const inst of parsed.value.instances.values()) {
    const rec = inst.records[0];
    if (!rec) continue;
    const tName = rec.name.toUpperCase();
    if (tName === "IFCRELVOIDSELEMENT") {
      // IFCRELVOIDSELEMENT(GlobalId, OwnerHistory, Name, Description, RelatingBuildingElement, RelatedOpeningElement)
      const hostId = stepRefId(rec.params[4]);
      const openingId = stepRefId(rec.params[5]);
      if (hostId !== null && openingId !== null) openingToHost.set(openingId, hostId);
    } else if (tName === "IFCRELFILLSELEMENT") {
      // IFCRELFILLSELEMENT(GlobalId, OwnerHistory, Name, Description, RelatingOpeningElement, RelatedBuildingElement)
      const openingId = stepRefId(rec.params[4]);
      const fillId = stepRefId(rec.params[5]);
      if (openingId !== null && fillId !== null) fillToOpening.set(fillId, openingId);
    }
  }
  const fillToHost = new Map<number, number>();
  for (const [fillId, openingId] of fillToOpening) {
    const hostId = openingToHost.get(openingId);
    if (hostId !== undefined) fillToHost.set(fillId, hostId);
  }
  return fillToHost;
}

function parseOpeningDims(stepText: string): Map<number, { width?: number; height?: number }> {
  const parsed = parseStepFile(stepText);
  if (!parsed.ok) return new Map();
  const dims = new Map<number, { width?: number; height?: number }>();
  for (const inst of parsed.value.instances.values()) {
    const rec = inst.records[0];
    if (!rec) continue;
    const tName = rec.name.toUpperCase();
    if (tName === "IFCDOOR" || tName === "IFCWINDOW") {
      // IFCDOOR / IFCWINDOW: [8] OverallHeight, [9] OverallWidth
      const h = stepNumValue(rec.params[8]);
      const w = stepNumValue(rec.params[9]);
      if (h !== null || w !== null) {
        dims.set(inst.id, {
          ...(w !== null && w > 0 ? { width: w } : {}),
          ...(h !== null && h > 0 ? { height: h } : {}),
        });
      }
    }
  }
  return dims;
}

function distanceAlongWall(host: Element, center: Point): number | null {
  const loc = host.location;
  if (!loc) return null;
  if (loc.kind === "line") {
    const dx = loc.end.x - loc.start.x;
    const dy = loc.end.y - loc.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    const tProj = ((center.x - loc.start.x) * dx + (center.y - loc.start.y) * dy) / (len * len);
    return Math.round(Math.max(0, Math.min(len, tProj * len)));
  }
  if (loc.kind === "arc") {
    const sweep = loc.endAngle - loc.startAngle;
    const arcLen = Math.abs(sweep) * loc.radius;
    if (arcLen < 1e-6) return null;
    let theta = Math.atan2(center.y - loc.center.y, center.x - loc.center.x);
    let delta = theta - loc.startAngle;
    while (sweep > 0 && delta < 0) delta += Math.PI * 2;
    while (sweep < 0 && delta > 0) delta -= Math.PI * 2;
    const frac = Math.max(0, Math.min(1, delta / sweep));
    return Math.round(frac * arcLen);
  }
  return null;
}

function collectStoreys(nodes: readonly IfcSpatialNode[], out: IfcSpatialNode[] = []): IfcSpatialNode[] {
  for (const n of nodes) {
    if (n.ifcType === "IFCBUILDINGSTOREY") out.push(n);
    collectStoreys(n.children, out);
  }
  return out;
}

/** Decode IFC or `.ifczip` bytes and import levels, structural/architectural elements, and Psets into `model`. */
export async function importIfcToBim(
  model: ElementModel,
  input: string | Uint8Array,
): Promise<IfcToBimResult> {
  let stepText: string;
  if (typeof input === "string") {
    stepText = input;
  } else if (input.length >= 2 && input[0] === 0x50 && input[1] === 0x4b) {
    const unzipped = await extractIfcFromZip(input);
    if (!unzipped.ok) {
      return {
        schema: "",
        importedElements: 0,
        levelsAdded: 0,
        detachedEntities: [],
        losses: [],
        refusal: t("bim.ifc.refuseZip", { reason: unzipped.refusal }),
      };
    }
    stepText = unzipped.text;
  } else {
    stepText = new TextDecoder("utf-8").decode(input);
  }

  let seq = 0;
  const bodiesRes = readIfcBodies(stepText, () => `ifc-raw-${++seq}`, "0", 1, { include3D: true });
  if (!bodiesRes.ok) {
    return {
      schema: "",
      importedElements: 0,
      levelsAdded: 0,
      detachedEntities: [],
      losses: [],
      refusal: t("bim.ifc.refuseInvalid"),
    };
  }

  const bodies = bodiesRes.value;

  // Phase D: parse IFC4 IFCPROJECTEDCRS & IFCMAPCONVERSION georeferencing when present.
  try {
    const stepRes = parseStepFile(stepText);
    if (stepRes.ok) {
      let crsName: string | undefined;
      let geodeticDatum: string | undefined;
      let verticalDatum: string | undefined;
      let mapRow: readonly StepValue[] | null = null;
      for (const inst of stepRes.value.instances.values()) {
        const rec = inst.records[0];
        if (!rec) continue;
        const tName = rec.name.toUpperCase();
        if (tName === "IFCPROJECTEDCRS") {
          const nameArg = rec.params[0];
          if (nameArg?.kind === "string" && nameArg.value.trim()) crsName = nameArg.value.trim();
          const geoArg = rec.params[2];
          if (geoArg?.kind === "string" && geoArg.value.trim()) geodeticDatum = geoArg.value.trim();
          const vertArg = rec.params[3];
          if (vertArg?.kind === "string" && vertArg.value.trim()) verticalDatum = vertArg.value.trim();
        } else if (tName === "IFCMAPCONVERSION") {
          mapRow = rec.params;
        }
      }
      if (mapRow || crsName) {
        const easting = stepNumValue(mapRow?.[2]) ?? 0;
        const northing = stepNumValue(mapRow?.[3]) ?? 0;
        const elevation = stepNumValue(mapRow?.[4]) ?? 0;
        const ax = stepNumValue(mapRow?.[5]) ?? 1;
        const ay = stepNumValue(mapRow?.[6]) ?? 0;
        const scale = stepNumValue(mapRow?.[7]) ?? 1;
        model.project.sharedCoordinates = {
          projectBasePoint: { x: 0, y: 0, z: 0 },
          surveyPoint: { easting, northing, elevation },
          trueNorthDeg: trueNorthDegFromAxes(ax, ay),
          ...(crsName ? { crsName } : {}),
          ...(geodeticDatum ? { geodeticDatum } : {}),
          ...(verticalDatum ? { verticalDatum } : {}),
          ...(scale !== 1 ? { mapScale: scale } : {}),
        };
      }
    }
  } catch {
    // Non-fatal: georeferencing stays absent on malformed/legacy STEP headers.
  }
  const unitScale = bodies.report.unitScale || 1;
  const losses: string[] = [];

  // Map or create Levels from IFCBUILDINGSTOREY
  const storeyToLevelId = new Map<number, string>();
  const storeys = collectStoreys(bodies.metadata.roots);
  let levelsAdded = 0;
  for (const st of storeys) {
    const elevMm = Math.round((st.elevation ?? 0) * unitScale);
    const match = model.levels().find((l) => Math.abs(l.elevation - elevMm) <= 1);
    if (match) {
      storeyToLevelId.set(st.id, match.id);
    } else {
      const id = model.mint();
      const baseName = st.name?.trim() || "L" + String(model.levels().length + 1);
      const uniqueName = model.levels().some((l) => l.name === baseName)
        ? baseName + "-" + String(model.levels().length + 1)
        : baseName;
      model.addLevel({
        id,
        name: uniqueName,
        elevation: elevMm,
        story: true,
        generatesPlan: true,
      });
      storeyToLevelId.set(st.id, id);
      levelsAdded++;
    }
  }
  const fallbackLevelId = model.levels()[0]?.id ?? "";

  const gridXCache = new Map<number, string>();
  const gridYCache = new Map<number, string>();
  const ensureColumnGridPair = (at: Point): [string, string] => {
    const rx = Math.round(at.x);
    const ry = Math.round(at.y);
    let gx = gridXCache.get(rx);
    if (!gx) {
      const existingX = model.grids().find((g) => Math.abs(g.start.x - rx) <= 1 && Math.abs(g.end.x - rx) <= 1);
      if (existingX) gx = existingX.id;
      else {
        gx = model.mint();
        model.addGrid({
          id: gx,
          name: `X${gridXCache.size + 1}`,
          sequence: "letter",
          start: { x: rx, y: ry - 2000 },
          end: { x: rx, y: ry + 2000 },
          bubbleStart: true,
          bubbleEnd: false,
          bottomLevelId: null,
          topLevelId: null,
        });
      }
      gridXCache.set(rx, gx);
    }
    let gy = gridYCache.get(ry);
    if (!gy) {
      const existingY = model.grids().find((g) => Math.abs(g.start.y - ry) <= 1 && Math.abs(g.end.y - ry) <= 1);
      if (existingY) gy = existingY.id;
      else {
        gy = model.mint();
        model.addGrid({
          id: gy,
          name: `${gridYCache.size + 1}`,
          sequence: "number",
          start: { x: rx - 2000, y: ry },
          end: { x: rx + 2000, y: ry },
          bubbleStart: true,
          bubbleEnd: false,
          bottomLevelId: null,
          topLevelId: null,
        });
      }
      gridYCache.set(ry, gy);
    }
    return [gx, gy];
  };

  let importedElements = 0;
  const detachedEntities: Entity[] = [];
  const entityById = new Map(bodies.entities.map((e) => [e.id, e]));
  const consumedEntityIds = new Set<string>();
  const stepToElementId = new Map<number, string>();
  const fillToHostStep = buildFillHostMap(stepText);
  const openingDimsByStep = parseOpeningDims(stepText);

  for (const [, info] of bodies.metadata.elements) {
    const category = IFC_CATEGORY_MAP[info.ifcType];
    const mappedEntIds = bodies.entityIdsByStepId.get(info.id) ?? [];
    const solids = mappedEntIds
      .map((eid) => entityById.get(eid))
      .filter((e): e is SolidEntity => e !== undefined && e.type === "solid");

    const loadBearingProp = info.propertySets
      .flatMap((ps) => ps.properties)
      .find((p) => p.name.toLowerCase() === "loadbearing");
    const isLoadBearing =
      loadBearingProp?.value.toLowerCase() === "true" || loadBearingProp?.value === "T";
    const commonPsets = extractCommonPsetParams(info);

    if (
      (info.ifcType === "IFCDUCTSEGMENT" ||
        info.ifcType === "IFCPIPESEGMENT" ||
        info.ifcType === "IFCCABLECARRIERSEGMENT") &&
      solids.length > 0
    ) {
      const levelId =
        (info.parentSpatialId ? storeyToLevelId.get(info.parentSpatialId) : undefined) ?? fallbackLevelId;
      const firstSolid = solids[0]!;
      const loop = footprintFromSolid(firstSolid);
      const geom = centerAndSpanOfLoop(loop);
      if (levelId && geom) {
        const mepProps = new Map<string, string>();
        for (const ps of info.propertySets) {
          if (ps.name === "Pset_AmalgativeMep") {
            for (const p of ps.properties) mepProps.set(p.name, p.value);
          }
        }
        const rawSys = mepProps.get("System");
        const system: BimMepSystem =
          rawSys && (BIM_MEP_SYSTEMS as readonly string[]).includes(rawSys)
            ? (rawSys as BimMepSystem)
            : info.ifcType === "IFCDUCTSEGMENT"
              ? "supply_air"
              : info.ifcType === "IFCCABLECARRIERSEGMENT"
                ? "conduit"
                : "cold_water";
        const shape =
          mepProps.get("Shape") === "round" || mepProps.get("SectionProfile") === "CIRCLE"
            ? "round"
            : "rect";
        const diam = Number(mepProps.get("DiameterMm")) || geom.thickness || 150;
        const w = Number(mepProps.get("WidthMm")) || geom.thickness || 400;
        const h =
          Number(mepProps.get("HeightMm")) ||
          (firstSolid.primitive.kind === "extrusion" || firstSolid.primitive.kind === "box"
            ? firstSolid.primitive.height
            : 250);
        const elev = Number(mepProps.get("ElevationMm")) || (firstSolid.elevation ?? 2400) + h / 2;
        const slopePct = Number(mepProps.get("SlopePct")) || 0;
        const createdMep = createBimMepRun(model, {
          start: geom.start,
          end: geom.end,
          levelId,
          system,
          shape,
          diameterMm: diam,
          widthMm: w,
          heightMm: h,
          elevationMm: elev,
          slopePct,
        });
        if (createdMep) {
          importedElements++;
          for (const eid of mappedEntIds) consumedEntityIds.add(eid);
          stepToElementId.set(info.id, createdMep.id);
        }
      }
      continue;
    }

    if (!category || solids.length === 0) {
      if (category && solids.length === 0) {
        losses.push(t("bim.ifc.lossNoImportSolid", { ifcType: info.ifcType, name: info.name || info.globalId }));
      }
      continue;
    }

    const levelId =
      (info.parentSpatialId ? storeyToLevelId.get(info.parentSpatialId) : undefined) ?? fallbackLevelId;
    if (!levelId) continue;

    const firstSolid = solids[0]!;
    const loop = footprintFromSolid(firstSolid);
    const geom = centerAndSpanOfLoop(loop);
    if (!geom) continue;
    const height =
      firstSolid.primitive.kind === "extrusion" ||
      firstSolid.primitive.kind === "box" ||
      firstSolid.primitive.kind === "cylinder"
        ? firstSolid.primitive.height
        : 2700;

    let created: Element | null = null;
    if (category === "wall") {
      const typeId = ensureDefaultElementTypeFromModel(
        model,
        "wall",
        `IFC-W${geom.thickness}`,
        [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
        {
          thickness: geom.thickness,
          [LAYERS_PARAMETER]: writeLayers([{ material: "Masonry", thickness: geom.thickness, function: "structure" }]),
        },
      );
      created = {
        id: model.mint(),
        category: "wall",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: geom.start, end: geom.end },
        parameters: {
          height: Math.round(height),
          ...commonPsets,
          ...(isLoadBearing ? { [STRUCTURAL_PARAMETER]: true } : {}),
          ifcGlobalId: info.globalId,
        },
      };
    } else if (category === "beam") {
      const typeId = ensureDefaultElementTypeFromModel(
        model,
        "beam",
        `IFC-B${geom.thickness}x${Math.round(height)}`,
        [],
        {
          [BEAM_WIDTH_PARAMETER]: geom.thickness,
          [BEAM_DEPTH_PARAMETER]: Math.round(height),
        },
      );
      created = {
        id: model.mint(),
        category: "beam",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: geom.start, end: geom.end },
        parameters: {
          [END_A_PARAMETER]: writeEnd({ kind: "point", at: geom.start }),
          [END_B_PARAMETER]: writeEnd({ kind: "point", at: geom.end }),
          ...commonPsets,
          ifcGlobalId: info.globalId,
        },
      };
    } else if (category === "brace") {
      const typeId = ensureDefaultElementTypeFromModel(
        model,
        "brace",
        `IFC-BR${geom.thickness}x${Math.round(height)}`,
        [],
        { width: geom.thickness, depth: Math.round(height) },
      );
      const baseZ = firstSolid.elevation ?? 0;
      created = {
        id: model.mint(),
        category: "brace",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: geom.start, end: geom.end },
        parameters: {
          [BRACE_START_PARAMETER]: writeBraceEnd({ kind: "point", x: geom.start.x, y: geom.start.y, z: baseZ }),
          [BRACE_END_PARAMETER]: writeBraceEnd({ kind: "point", x: geom.end.x, y: geom.end.y, z: baseZ + height }),
          ...commonPsets,
          ifcGlobalId: info.globalId,
        },
      };
    } else if (category === "column") {
      const typeId = ensureDefaultElementTypeFromModel(
        model,
        "column",
        `IFC-C${geom.width}x${geom.depth}`,
        [],
        {
          [SECTION_WIDTH_PARAMETER]: geom.width,
          [SECTION_DEPTH_PARAMETER]: geom.depth,
        },
      );
      const [gridA, gridB] = ensureColumnGridPair(geom.center);
      created = {
        id: model.mint(),
        category: "column",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        parameters: {
          [GRID_A_PARAMETER]: gridA,
          [GRID_B_PARAMETER]: gridB,
          ...commonPsets,
          ifcGlobalId: info.globalId,
        },
      };
    } else {
      const typeId = ensureDefaultElementTypeFromModel(model, category, `IFC ${category}`, [], {});
      created = {
        id: model.mint(),
        category,
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location:
          category === "room"
            ? { kind: "line", start: geom.center, end: geom.center }
            : { kind: "boundary", points: loop },
        parameters: {
          height: Math.round(height),
          ...commonPsets,
          ...(info.name ? { name: info.name } : {}),
          ...(isLoadBearing ? { [STRUCTURAL_PARAMETER]: true } : {}),
          ifcGlobalId: info.globalId,
        },
      };
    }

    if (created) {
      const refusal = model.addElement(created);
      if (refusal) {
        losses.push(
          t("bim.ifc.lossElementRefused", {
            ifcType: info.ifcType,
            name: info.name || info.globalId,
            reason: refusal,
          }),
        );
      } else {
        importedElements++;
        stepToElementId.set(info.id, created.id);
        for (const eid of mappedEntIds) consumedEntityIds.add(eid);
      }
    }
  }

  // Second pass: reconstruct hosted IFCDOOR / IFCWINDOW via IFCRELVOIDSELEMENT + IFCRELFILLSELEMENT
  for (const [, info] of bodies.metadata.elements) {
    if (info.ifcType !== "IFCDOOR" && info.ifcType !== "IFCWINDOW") continue;
    const hostStepId = fillToHostStep.get(info.id);
    if (hostStepId === undefined) continue;
    const hostElId = stepToElementId.get(hostStepId);
    const hostEl = hostElId ? model.element(hostElId) : undefined;
    if (!hostEl) continue;

    const mappedEntIds = bodies.entityIdsByStepId.get(info.id) ?? [];
    const solids = mappedEntIds
      .map((eid) => entityById.get(eid))
      .filter((e): e is SolidEntity => e !== undefined && e.type === "solid");
    const firstSolid = solids[0];
    const loop = firstSolid ? footprintFromSolid(firstSolid) : [];
    const geom = loop.length >= 3 ? centerAndSpanOfLoop(loop) : null;
    const stepDims = openingDimsByStep.get(info.id);
    const category: Category = info.ifcType === "IFCDOOR" ? "door" : "window";
    const width = Math.round(
      stepDims?.width ? stepDims.width * unitScale : geom ? Math.max(geom.width, geom.depth) : 900,
    );
    const height = Math.round(
      stepDims?.height
        ? stepDims.height * unitScale
        : firstSolid && (firstSolid.primitive.kind === "extrusion" || firstSolid.primitive.kind === "box")
          ? firstSolid.primitive.height
          : category === "window"
            ? 1200
            : 2100,
    );
    const hostLevelZ = model.level(hostEl.level)?.elevation ?? 0;
    const sillHeight = Math.max(
      0,
      Math.round(
        firstSolid?.elevation !== undefined
          ? firstSolid.elevation - hostLevelZ
          : category === "window"
            ? 900
            : 0,
      ),
    );
    const distAlong =
      (geom ? distanceAlongWall(hostEl, geom.center) : null) ??
      (hostEl.location?.kind === "line"
        ? Math.round(Math.hypot(hostEl.location.end.x - hostEl.location.start.x, hostEl.location.end.y - hostEl.location.start.y) / 2)
        : 1000);

    const prefix = category === "door" ? "IFC-D" : "IFC-WN";
    const typeId = ensureDefaultElementTypeFromModel(
      model,
      category,
      prefix + String(width) + "x" + String(height),
      [],
      {
        [WIDTH_PARAMETER]: width,
        [HEIGHT_PARAMETER]: height,
      },
    );
    const commonPsets = extractCommonPsetParams(info);
    const el: Element = {
      id: model.mint(),
      category,
      typeId,
      host: { kind: "element", id: hostEl.id },
      level: hostEl.level,
      parameters: {
        [DISTANCE_PARAMETER]: distAlong,
        [WIDTH_PARAMETER]: width,
        [HEIGHT_PARAMETER]: height,
        [SILL_PARAMETER]: sillHeight,
        ...commonPsets,
        ifcGlobalId: info.globalId,
      },
    };
    const refusal = model.addElement(el);
    if (refusal) {
      losses.push(
        t("bim.ifc.lossElementRefused", {
          ifcType: info.ifcType,
          name: info.name || info.globalId,
          reason: refusal,
        }),
      );
    } else {
      importedElements++;
      for (const eid of mappedEntIds) consumedEntityIds.add(eid);
    }
  }

  for (const ent of bodies.entities) {
    if (!consumedEntityIds.has(ent.id)) {
      detachedEntities.push(ent);
    }
  }
  if (detachedEntities.length > 0) {
    losses.push(tPlural("bim.ifc.lossDetached", detachedEntities.length));
  }

  return {
    schema: bodies.report.schema || "IFC4",
    importedElements,
    levelsAdded,
    detachedEntities,
    losses,
  };
}
