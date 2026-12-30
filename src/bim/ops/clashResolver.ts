import {
  DEFAULT_APPEARANCE,
  makeCircle,
  type Entity,
} from "../../engine/scene/entity";
import { makeExtrudedPolygonSolid } from "../../engine/graph/meshSolidHelper";
import {
  isBimMepRun,
  MEP_DIAMETER_PARAMETER,
  MEP_ELEVATION_PARAMETER,
  MEP_HEIGHT_PARAMETER,
  MEP_SYSTEM_PARAMETER,
  MEP_WIDTH_PARAMETER,
} from "../element/mepBim";
import type { ElementModel } from "../element/model";

/**
 * Automated Multi-Discipline 3D BIM Clash Resolver (`CLASHSOLVE` / `FIXCLASH`).
 *
 * Detects hard 3D AABB intersections between MEP runs (`isBimMepRun`) and
 * Structural / Architectural barriers (`beam`, `wall`, `floor`, `column`),
 * then applies rule-based resolution:
 *   - `duck-under`: lowers MEP element elevation below beam/floor soffit when
 *     headroom >= 2100 mm.
 *   - `wall-sleeve` / `web-sleeve`: inserts firestopped penetration sleeve
 *     markers through walls or deep beam webs.
 *   - `manual-reroute`: preserves structural columns untouched and flags BCF.
 */

export type ClashSolveMode = "auto" | "duck-under" | "sleeves";

export interface ClashResolutionItem {
  readonly clashId: string;
  readonly mepId: string;
  readonly mepCategory: string;
  readonly barrierId: string;
  readonly barrierCategory: string;
  readonly action: "duck-under" | "wall-sleeve" | "web-sleeve" | "manual-reroute";
  readonly deltaZMm: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ClashResolveReport {
  readonly clashesBefore: number;
  readonly resolvedDuckCount: number;
  readonly resolvedSleeveCount: number;
  readonly clashesRemaining: number;
  readonly items: readonly ClashResolutionItem[];
  readonly overlayEntities: readonly Entity[];
}

interface Box3 {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function elementBox3(model: ElementModel, el: ReturnType<ElementModel["elements"]>[number]): Box3 | null {
  const lvZ = model.level(el.level)?.elevation ?? 0;
  const p = el.parameters ?? {};
  const isMep = isBimMepRun(el);

  const offset = isMep
    ? Number(p[MEP_ELEVATION_PARAMETER] ?? p.baseOffset ?? 2850)
    : Number(
        p.baseOffset ??
          p.elevationOffset ??
          (el.category === "beam" ? 2750 : el.category === "floor" ? 3000 : 0),
      );
  const h = isMep
    ? Number(p[MEP_HEIGHT_PARAMETER] ?? p[MEP_DIAMETER_PARAMETER] ?? p.height ?? 250)
    : Number(
        p.height ??
          p.depth ??
          p.thickness ??
          (el.category === "wall" || el.category === "column"
            ? 3200
            : el.category === "beam"
              ? 400
              : 250),
      );
  const halfW = isMep
    ? Number(p[MEP_WIDTH_PARAMETER] ?? p[MEP_DIAMETER_PARAMETER] ?? p.width ?? 300) * 0.5
    : Number(p.width ?? p.thickness ?? 300) * 0.5;

  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;

  if (el.location?.kind === "line") {
    minX = Math.min(el.location.start.x, el.location.end.x) - halfW;
    maxX = Math.max(el.location.start.x, el.location.end.x) + halfW;
    minY = Math.min(el.location.start.y, el.location.end.y) - halfW;
    maxY = Math.max(el.location.start.y, el.location.end.y) + halfW;
  } else if (
    (el.location?.kind === "boundary" || el.location?.kind === "polyline") &&
    el.location.points.length > 0
  ) {
    minX = Math.min(...el.location.points.map((pt) => pt.x));
    maxX = Math.max(...el.location.points.map((pt) => pt.x));
    minY = Math.min(...el.location.points.map((pt) => pt.y));
    maxY = Math.max(...el.location.points.map((pt) => pt.y));
  } else if (el.location?.kind === "arc") {
    const r = el.location.radius + halfW;
    minX = el.location.center.x - r;
    maxX = el.location.center.x + r;
    minY = el.location.center.y - r;
    maxY = el.location.center.y + r;
  } else {
    return null;
  }

  return { minX, maxX, minY, maxY, minZ: lvZ + offset, maxZ: lvZ + offset + Math.max(50, h) };
}

function boxesOverlap(a: Box3, b: Box3): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

export function resolveBimClashes(
  model: ElementModel,
  nextId: () => string,
  mode: ClashSolveMode = "auto",
): ClashResolveReport {
  const barrierCats = new Set<string>(["beam", "wall", "floor", "column"]);
  const meps = model
    .elements()
    .filter(
      (e) =>
        isBimMepRun(e) ||
        (e.category === "genericModel" &&
          (e.parameters.baseOffset !== undefined || e.parameters[MEP_ELEVATION_PARAMETER] !== undefined)),
    );
  const barriers = model.elements().filter((e) => barrierCats.has(e.category));

  const items: ClashResolutionItem[] = [];
  const overlayEntities: Entity[] = [];
  const layerId = "BIM_CLASH_SOLVED";

  let clashesBefore = 0;
  let resolvedDuckCount = 0;
  let resolvedSleeveCount = 0;
  let clashesRemaining = 0;
  let seq = 1;

  for (const mep of meps) {
    const mepCat = String(mep.parameters[MEP_SYSTEM_PARAMETER] ?? mep.category);
    for (const bar of barriers) {
      const mb = elementBox3(model, mep);
      const bb = elementBox3(model, bar);
      if (!mb || !bb || !boxesOverlap(mb, bb)) continue;
      clashesBefore++;

      const ix = Math.round((Math.max(mb.minX, bb.minX) + Math.min(mb.maxX, bb.maxX)) * 0.5);
      const iy = Math.round((Math.max(mb.minY, bb.minY) + Math.min(mb.maxY, bb.maxY)) * 0.5);
      const iz = Math.round((Math.max(mb.minZ, bb.minZ) + Math.min(mb.maxZ, bb.maxZ)) * 0.5);
      const clashId = "CL-" + String(seq++).padStart(3, "0");

      if (bar.category === "column") {
        clashesRemaining++;
        items.push({
          clashId,
          mepId: mep.id,
          mepCategory: mepCat,
          barrierId: bar.id,
          barrierCategory: bar.category,
          action: "manual-reroute",
          deltaZMm: 0,
          x: ix,
          y: iy,
          z: iz,
        });
        overlayEntities.push({
          ...makeCircle(nextId(), { x: ix, y: iy }, 320, layerId),
          ...DEFAULT_APPEARANCE,
          color: "#ef4444",
          elevation: iz,
        });
        continue;
      }

      const lvZ = model.level(mep.level)?.elevation ?? 0;
      const mepH = mb.maxZ - mb.minZ;
      const targetBottomZ = bb.minZ - 75 - mepH;
      const canDuck =
        (bar.category === "beam" || bar.category === "floor") &&
        mode !== "sleeves" &&
        targetBottomZ - lvZ >= 2100;

      if (canDuck) {
        const newOffset = Math.round(targetBottomZ - lvZ);
        const oldOffset = Math.round(mb.minZ - lvZ);
        const deltaZMm = newOffset - oldOffset;
        mep.parameters[MEP_ELEVATION_PARAMETER] = newOffset;
        mep.parameters.baseOffset = newOffset;
        resolvedDuckCount++;
        items.push({
          clashId,
          mepId: mep.id,
          mepCategory: mepCat,
          barrierId: bar.id,
          barrierCategory: bar.category,
          action: "duck-under",
          deltaZMm,
          x: ix,
          y: iy,
          z: iz,
        });
        overlayEntities.push({
          ...makeCircle(nextId(), { x: ix, y: iy }, 240, layerId),
          ...DEFAULT_APPEARANCE,
          color: "#22c55e",
          elevation: Math.round(targetBottomZ),
        });
      } else {
        const sleeveAction = bar.category === "wall" ? "wall-sleeve" : "web-sleeve";
        resolvedSleeveCount++;
        items.push({
          clashId,
          mepId: mep.id,
          mepCategory: mepCat,
          barrierId: bar.id,
          barrierCategory: bar.category,
          action: sleeveAction,
          deltaZMm: 0,
          x: ix,
          y: iy,
          z: iz,
        });
        const sR = 220;
        overlayEntities.push(
          makeExtrudedPolygonSolid(
            nextId(),
            layerId,
            "#06b6d4",
            [
              { x: ix - sR, y: iy - sR },
              { x: ix + sR, y: iy - sR },
              { x: ix + sR, y: iy + sR },
              { x: ix - sR, y: iy + sR },
            ],
            iz - sR,
            iz + sR,
            "mep-sleeve-3d",
          ),
        );
      }
    }
  }

  return {
    clashesBefore,
    resolvedDuckCount,
    resolvedSleeveCount,
    clashesRemaining,
    items,
    overlayEntities,
  };
}

export function formatClashResolutionGrid(report: ClashResolveReport): string[][] {
  return [
    ["clashId", "mepId", "mepCategory", "barrierId", "barrierCategory", "action", "deltaZMm"],
    ...report.items.map((it) => [
      it.clashId,
      it.mepId,
      it.mepCategory,
      it.barrierId,
      it.barrierCategory,
      it.action,
      String(it.deltaZMm),
    ]),
  ];
}

export function exportClashResolutionBcfJson(report: ClashResolveReport): string {
  return JSON.stringify(
    {
      bcfVersion: "3.0",
      generator: "Amalgative-Draft-ClashSolve",
      summary: {
        clashesBefore: report.clashesBefore,
        resolvedDuckCount: report.resolvedDuckCount,
        resolvedSleeveCount: report.resolvedSleeveCount,
        clashesRemaining: report.clashesRemaining,
      },
      topics: report.items.map((it) => ({
        guid: it.clashId,
        topicStatus: it.action === "manual-reroute" ? "Open" : "Resolved",
        resolution: it.action,
        mepId: it.mepId,
        barrierId: it.barrierId,
        deltaZMm: it.deltaZMm,
        viewpoint: { x: it.x, y: it.y, z: it.z },
      })),
    },
    null,
    2,
  );
}
