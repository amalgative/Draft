import type { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, makeText } from "../../engine/scene/entity";
import { makeMeshSolid, makeQuadSlabSolid } from "../../engine/graph/meshSolidHelper";
import { BIM_MATERIAL_IDS, ensureBimMaterialsOnDrawing } from "../element/materials";
import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";

/**
 * Parametric BIM Topography & Cut/Fill Retaining Wall Generator
 * (`TOPOSITE` / `BIMTOPO` / `SITEGRADE`).
 *
 * Grades a flat building pad around the BIM model's exterior walls, sculpts
 * smooth surrounding TIN terrain on layer `SITE_TOPO`, emits retaining wall
 * solids wherever cut exceeds 600 mm, and reports cut/fill earthwork volumes.
 */

export type TopoProfile = "gentleSlope" | "hillside" | "bowl" | "terraced";

export interface TopoSiteOptions {
  readonly profile: TopoProfile;
  readonly marginMm?: number;
  readonly maxRiseMm?: number;
  readonly gridStepMm?: number;
}

export interface TopoSiteResult {
  readonly entityIds: readonly string[];
  readonly cutVolumeM3: number;
  readonly fillVolumeM3: number;
  readonly netVolumeM3: number;
  readonly retainingWallCount: number;
  readonly contourSegmentCount: number;
  readonly padBounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  };
}

export const TOPO_LAYER_ID = "SITE_TOPO";
export const TOPO_GENERATED_BY = "bim:toposite";

function sampleNaturalZ(
  x: number,
  y: number,
  cx: number,
  cy: number,
  halfSpan: number,
  profile: TopoProfile,
  maxRiseMm: number,
): number {
  const nx = (x - cx) / Math.max(1000, halfSpan);
  const ny = (y - cy) / Math.max(1000, halfSpan);
  if (profile === "gentleSlope") {
    return (nx * 0.45 + ny * 0.35) * maxRiseMm * 0.55;
  }
  if (profile === "hillside") {
    return (ny * 0.72 + Math.sin(nx * 2.1) * 0.18 + Math.cos(ny * 1.4) * 0.12) * maxRiseMm;
  }
  if (profile === "bowl") {
    const r = Math.min(1.4, Math.hypot(nx, ny));
    return (r * r * 0.85 - 0.15) * maxRiseMm;
  }
  // terraced
  const raw = (ny * 0.75 + nx * 0.25) * maxRiseMm;
  const step = Math.max(400, maxRiseMm / 4);
  return Math.round(raw / step) * step;
}

export function generateBimTopoSite(
  model: ElementModel,
  drawing: Drawing,
  opts: TopoSiteOptions,
): TopoSiteResult {
  // Replace previous generated toposite cleanly
  const ms = drawing.modelSpace();
  const prevIds: string[] = [];
  for (const e of ms.all()) {
    if (e.generatedBy === TOPO_GENERATED_BY) prevIds.push(e.id);
  }
  if (prevIds.length > 0) ms.remove(prevIds);

  if (!drawing.layer(TOPO_LAYER_ID)) {
    drawing.addLayer(makeLayer(TOPO_LAYER_ID, "#4d7c0f"));
  }

  // Extract BIM building footprint
  let pMinX = Infinity;
  let pMaxX = -Infinity;
  let pMinY = Infinity;
  let pMaxY = -Infinity;
  for (const el of model.elements()) {
    if (el.category !== "wall" && el.category !== "floor") continue;
    if (el.location?.kind === "line") {
      pMinX = Math.min(pMinX, el.location.start.x, el.location.end.x);
      pMaxX = Math.max(pMaxX, el.location.start.x, el.location.end.x);
      pMinY = Math.min(pMinY, el.location.start.y, el.location.end.y);
      pMaxY = Math.max(pMaxY, el.location.start.y, el.location.end.y);
    } else if (el.location?.kind === "boundary") {
      for (const pt of el.location.points) {
        pMinX = Math.min(pMinX, pt.x);
        pMaxX = Math.max(pMaxX, pt.x);
        pMinY = Math.min(pMinY, pt.y);
        pMaxY = Math.max(pMaxY, pt.y);
      }
    }
  }
  if (!Number.isFinite(pMinX)) {
    pMinX = -4000;
    pMaxX = 4000;
    pMinY = -3000;
    pMaxY = 3000;
  }

  const margin = Math.max(8000, opts.marginMm ?? 16000);
  const maxRiseMm = Math.max(600, opts.maxRiseMm ?? 3200);
  const padTol = 1200;
  const minX = pMinX - margin;
  const maxX = pMaxX + margin;
  const minY = pMinY - margin;
  const maxY = pMaxY + margin;
  const cx = (pMinX + pMaxX) * 0.5;
  const cy = (pMinY + pMaxY) * 0.5;
  const halfSpan = Math.max(maxX - minX, maxY - minY) * 0.5;

  const targetStep = Math.max(2000, opts.gridStepMm ?? 3500);
  const nx = Math.max(6, Math.min(20, Math.round((maxX - minX) / targetStep)));
  const ny = Math.max(6, Math.min(20, Math.round((maxY - minY) / targetStep)));
  const dx = (maxX - minX) / nx;
  const dy = (maxY - minY) / ny;
  const cellAreaM2 = (dx * dy) / 1e6;

  const padZ = -40; // slightly under floor slab so z-fighting never happens
  const blendDist = 4500;

  const verts: number[] = [];
  const tris: number[] = [];
  const gridZ: number[] = new Array((nx + 1) * (ny + 1)).fill(0);
  let cutVolumeM3 = 0;
  let fillVolumeM3 = 0;

  for (let j = 0; j <= ny; j++) {
    const y = minY + j * dy;
    for (let i = 0; i <= nx; i++) {
      const x = minX + i * dx;
      const natZ = sampleNaturalZ(x, y, cx, cy, halfSpan, opts.profile, maxRiseMm);
      const distX = Math.max(0, pMinX - padTol - x, x - (pMaxX + padTol));
      const distY = Math.max(0, pMinY - padTol - y, y - (pMaxY + padTol));
      const distPad = Math.hypot(distX, distY);
      const t = Math.max(0, Math.min(1, distPad / blendDist));
      const smooth = t * t * (3 - 2 * t);
      const finalZ = padZ + (natZ - padZ) * smooth;
      gridZ[j * (nx + 1) + i] = finalZ;
      verts.push(x, y, finalZ);

      if (i < nx && j < ny) {
        const diffM = (natZ - finalZ) / 1000;
        if (diffM > 0) cutVolumeM3 += diffM * cellAreaM2;
        else fillVolumeM3 += -diffM * cellAreaM2;
      }
    }
  }

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = (j + 1) * (nx + 1) + i;
      const d = c + 1;
      tris.push(a, b, d, a, d, c);
    }
  }

  const plan: Point[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];

  const entityIds: string[] = [];
  const terrainId = drawing.nextId();
  const terrainSolid = {
    ...makeMeshSolid(terrainId, TOPO_LAYER_ID, "#4d7c0f", verts, tris, plan, "site_topo_terrain"),
    generatedBy: TOPO_GENERATED_BY,
  };
  ms.put(terrainSolid);
  entityIds.push(terrainId);

  // Extract 2D marching-squares topographic contour lines (500mm minor / 1000mm major)
  let minGridZ = Infinity;
  let maxGridZ = -Infinity;
  for (const z of gridZ) {
    if (z < minGridZ) minGridZ = z;
    if (z > maxGridZ) maxGridZ = z;
  }
  const minorStep = 500;
  const startIso = Math.ceil(minGridZ / minorStep) * minorStep;
  const endIso = Math.floor(maxGridZ / minorStep) * minorStep;
  let contourSegmentCount = 0;

  const interpEdge = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    iso: number,
  ): Point | null => {
    if ((z0 < iso && z1 < iso) || (z0 >= iso && z1 >= iso)) return null;
    const denom = z1 - z0;
    if (Math.abs(denom) < 1e-6) return null;
    const t = (iso - z0) / denom;
    return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
  };

  for (let iso = startIso; iso <= endIso; iso += minorStep) {
    if (Math.abs(iso - padZ) < 120) continue;
    const isMajor = Math.abs(iso % 1000) < 1e-3;
    const color = isMajor ? "#a3e635" : "#65a30d";
    let labeled = false;
    for (let j = 0; j < ny; j++) {
      const y0 = minY + j * dy;
      const y1 = y0 + dy;
      for (let i = 0; i < nx; i++) {
        const x0 = minX + i * dx;
        const x1 = x0 + dx;
        const z00 = gridZ[j * (nx + 1) + i]!;
        const z10 = gridZ[j * (nx + 1) + i + 1]!;
        const z11 = gridZ[(j + 1) * (nx + 1) + i + 1]!;
        const z01 = gridZ[(j + 1) * (nx + 1) + i]!;
        // Skip flat building pad cells
        if (
          Math.abs(z00 - padZ) < 1 &&
          Math.abs(z10 - padZ) < 1 &&
          Math.abs(z11 - padZ) < 1 &&
          Math.abs(z01 - padZ) < 1
        ) {
          continue;
        }
        const pts: Point[] = [];
        const e0 = interpEdge(x0, y0, z00, x1, y0, z10, iso);
        const e1 = interpEdge(x1, y0, z10, x1, y1, z11, iso);
        const e2 = interpEdge(x1, y1, z11, x0, y1, z01, iso);
        const e3 = interpEdge(x0, y1, z01, x0, y0, z00, iso);
        if (e0) pts.push(e0);
        if (e1) pts.push(e1);
        if (e2) pts.push(e2);
        if (e3) pts.push(e3);
        if (pts.length >= 2) {
          const cid = drawing.nextId();
          ms.put({
            ...makeLine(cid, pts[0]!, pts[1]!, TOPO_LAYER_ID),
            ...DEFAULT_APPEARANCE,
            color,
            elevation: iso + 15,
            generatedBy: TOPO_GENERATED_BY,
          });
          entityIds.push(cid);
          contourSegmentCount++;
          if (isMajor && !labeled) {
            const tid = drawing.nextId();
            const sign = iso > 0 ? "+" : "";
            ms.put({
              ...makeText(
                tid,
                { x: (pts[0]!.x + pts[1]!.x) * 0.5, y: (pts[0]!.y + pts[1]!.y) * 0.5 },
                `${sign}${(iso / 1000).toFixed(1)}m`,
                320,
                TOPO_LAYER_ID,
              ),
              ...DEFAULT_APPEARANCE,
              color: "#bef264",
              elevation: iso + 25,
              generatedBy: TOPO_GENERATED_BY,
            });
            entityIds.push(tid);
            labeled = true;
          }
        }
      }
    }
  }

  // Bind concrete PBR material for retaining walls
  ensureBimMaterialsOnDrawing(drawing, new Set([BIM_MATERIAL_IDS.concrete]));

  // Add retaining walls along any pad edge where natural uphill ground rises > 600 mm
  let retainingWallCount = 0;
  const edgeChecks: readonly { p0: Point; p1: Point; nx: number; ny: number }[] = [
    { p0: { x: pMinX - padTol, y: pMaxY + padTol }, p1: { x: pMaxX + padTol, y: pMaxY + padTol }, nx: 0, ny: 1 },
    { p0: { x: pMinX - padTol, y: pMinY - padTol }, p1: { x: pMaxX + padTol, y: pMinY - padTol }, nx: 0, ny: -1 },
    { p0: { x: pMaxX + padTol, y: pMinY - padTol }, p1: { x: pMaxX + padTol, y: pMaxY + padTol }, nx: 1, ny: 0 },
    { p0: { x: pMinX - padTol, y: pMinY - padTol }, p1: { x: pMinX - padTol, y: pMaxY + padTol }, nx: -1, ny: 0 },
  ];
  const rwThick = 280;
  for (const edge of edgeChecks) {
    const mx = (edge.p0.x + edge.p1.x) * 0.5 + edge.nx * 2200;
    const my = (edge.p0.y + edge.p1.y) * 0.5 + edge.ny * 2200;
    const natEdgeZ = sampleNaturalZ(mx, my, cx, cy, halfSpan, opts.profile, maxRiseMm);
    const cutDepth = natEdgeZ - padZ;
    if (cutDepth > 600) {
      const id = drawing.nextId();
      const topZ = Math.min(2800, cutDepth + 200);
      const tx = edge.nx * rwThick;
      const ty = edge.ny * rwThick;
      const rwSolid = {
        ...makeQuadSlabSolid(
          id,
          TOPO_LAYER_ID,
          "#94a3b8",
          [
            { x: edge.p0.x, y: edge.p0.y, z: topZ },
            { x: edge.p1.x, y: edge.p1.y, z: topZ },
            { x: edge.p1.x + tx, y: edge.p1.y + ty, z: topZ },
            { x: edge.p0.x + tx, y: edge.p0.y + ty, z: topZ },
          ],
          topZ - padZ + 200,
          "retaining_wall",
        ),
        material: BIM_MATERIAL_IDS.concrete,
        generatedBy: TOPO_GENERATED_BY,
      };
      ms.put(rwSolid);
      entityIds.push(id);
      retainingWallCount++;
    }
  }

  cutVolumeM3 = Math.round(cutVolumeM3 * 10) / 10;
  fillVolumeM3 = Math.round(fillVolumeM3 * 10) / 10;

  return {
    entityIds,
    cutVolumeM3,
    fillVolumeM3,
    netVolumeM3: Math.round((cutVolumeM3 - fillVolumeM3) * 10) / 10,
    retainingWallCount,
    contourSegmentCount,
    padBounds: {
      minX: pMinX - padTol,
      maxX: pMaxX + padTol,
      minY: pMinY - padTol,
      maxY: pMaxY + padTol,
    },
  };
}
