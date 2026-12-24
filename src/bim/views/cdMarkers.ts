/**
 * Live CD Callout Views & Plan Markers (Track 1 Phase 3).
 *
 * Emits associative section lines, callout crop bubbles, and elevation marker
 * symbols referencing live sheet numbers (`A101`, etc.) derived directly from
 * `model.sheets()` viewports — never hardcoded labels that go stale.
 */

import {
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
} from "../../engine/scene/entity";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import { resolveRoom, roomLabel, roomPoint } from "../element/room";
import {
  makeView,
  paperToModel,
  type ElevationDirection,
  type View,
  type ViewCropBox,
} from "./view";

export const CD_MARKERS_OWNER = "cd:markers";
const EMIT_LAYER = "0";

export interface SheetViewportRef {
  readonly sheetNumber: string;
  readonly viewportIndex: number;
}

/** Resolve the live sheet number and viewport index where `viewId` is placed. */
export function resolveSheetRef(
  model: ElementModel,
  viewId: string,
): SheetViewportRef | null {
  for (const sheet of model.sheets()) {
    const idx = sheet.viewports.findIndex((vp) => vp.viewId === viewId);
    if (idx >= 0) {
      return { sheetNumber: sheet.number, viewportIndex: idx + 1 };
    }
  }
  return null;
}

/**
 * Resolve the automatic back-reference for a detail callout, section, or elevation view
 * back to the parent plan view's sheet and viewport number (e.g. `{ sheetNumber: "A-101", viewportIndex: 1 }`).
 * Returns `null` when the view has no parent plan or its parent plan is not yet placed on a sheet.
 */
export function resolveBackReference(
  model: ElementModel,
  view: View,
): SheetViewportRef | null {
  if (view.type !== "callout" && view.type !== "section" && view.type !== "elevation") {
    return null;
  }
  let parent = view.parentViewId ? model.view(view.parentViewId) : undefined;
  if (!parent && view.level) {
    parent = model
      .views()
      .find(
        (v) =>
          v.id !== view.id &&
          (v.type === "plan" || v.type === "reflectedCeilingPlan") &&
          v.level === view.level &&
          resolveSheetRef(model, v.id) !== null,
      );
  }
  if (!parent || parent.id === view.id) return null;
  return resolveSheetRef(model, parent.id);
}

function normalizeCrop(box: ViewCropBox): ViewCropBox {
  const minX = Math.min(box.minX, box.maxX);
  const maxX = Math.max(box.minX, box.maxX);
  const minY = Math.min(box.minY, box.maxY);
  const maxY = Math.max(box.minY, box.maxY);
  return { minX, minY, maxX, maxY };
}

/** Create a cropped `callout` view linked to a parent plan view. */
export function createCalloutView(
  model: ElementModel,
  parentView: View,
  name: string,
  cropBox: ViewCropBox,
  scale = 20,
): View {
  const id = model.mint();
  const view = makeView(id, name.trim() || "Callout", "callout", parentView.level);
  view.parentViewId = parentView.id;
  view.cropBox = normalizeCrop(cropBox);
  view.detailLevel = "fine";
  view.scale = scale;
  view.phaseId = parentView.phaseId;
  view.phaseFilterId = parentView.phaseFilterId;
  model.addView(view);
  return view;
}

function drawBubble(
  out: Entity[],
  idPrefix: string,
  cx: number,
  cy: number,
  radius: number,
  topText: string,
  bottomText: string,
): void {
  out.push({
    ...makeCircle(`${idPrefix}:ring`, { x: cx, y: cy }, radius, EMIT_LAYER),
    generatedBy: CD_MARKERS_OWNER,
  } as Entity);
  out.push({
    ...makeLine(
      `${idPrefix}:div`,
      { x: cx - radius, y: cy },
      { x: cx + radius, y: cy },
      EMIT_LAYER,
    ),
    generatedBy: CD_MARKERS_OWNER,
  } as Entity);
  const th = radius * 0.52;
  out.push({
    ...makeText(`${idPrefix}:top`, { x: cx, y: cy + radius * 0.36 }, topText, th, EMIT_LAYER, {
      hAlign: "center",
      vAlign: "middle",
    }),
    generatedBy: CD_MARKERS_OWNER,
  } as Entity);
  out.push({
    ...makeText(`${idPrefix}:bot`, { x: cx, y: cy - radius * 0.36 }, bottomText, th, EMIT_LAYER, {
      hAlign: "center",
      vAlign: "middle",
    }),
    generatedBy: CD_MARKERS_OWNER,
  } as Entity);
}

/**
 * Create (or refresh) a linked 4-way set of interior room elevation views (`N`, `E`, `S`, `W`)
 * cropped around the room's enclosing bounds, anchored at the room's interior center.
 */
export function createInteriorElevationSet(
  model: ElementModel,
  room: Element,
  parentView?: View,
  scale = 50,
): View[] {
  const geom = resolveRoom(model, room);
  let center = roomPoint(room) ?? { x: 0, y: 0 };
  let cropBox: ViewCropBox = {
    minX: center.x - 2500,
    minY: center.y - 2500,
    maxX: center.x + 2500,
    maxY: center.y + 2500,
  };
  if (geom.loop && geom.loop.length >= 3) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let sx = 0;
    let sy = 0;
    for (const p of geom.loop) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      sx += p.x;
      sy += p.y;
    }
    center = { x: sx / geom.loop.length, y: sy / geom.loop.length };
    const pad = 300;
    cropBox = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  const label = roomLabel(room);
  const dirs: readonly { readonly dir: ElevationDirection; readonly suffix: string }[] = [
    { dir: "north", suffix: "N" },
    { dir: "east", suffix: "E" },
    { dir: "south", suffix: "S" },
    { dir: "west", suffix: "W" },
  ];
  const existing = model
    .views()
    .filter((v) => v.type === "elevation" && v.roomId === room.id);

  const out: View[] = [];
  for (const { dir, suffix } of dirs) {
    const found = existing.find((v) => v.elevationDirection === dir);
    if (found) {
      found.interiorOrigin = { x: center.x, y: center.y };
      found.cropBox = cropBox;
      found.level = room.level;
      if (parentView) found.parentViewId = parentView.id;
      out.push(found);
      continue;
    }
    const v = makeView(model.mint(), `${label} ${suffix}`, "elevation", room.level);
    v.elevationDirection = dir;
    v.roomId = room.id;
    v.interiorOrigin = { x: center.x, y: center.y };
    v.cropBox = cropBox;
    v.scale = scale;
    v.detailLevel = "fine";
    if (parentView) {
      v.parentViewId = parentView.id;
      v.phaseId = parentView.phaseId;
      v.phaseFilterId = parentView.phaseFilterId;
    }
    model.addView(v);
    out.push(v);
  }
  return out;
}

/**
 * Emit live associative section, callout, exterior elevation, and 4-way interior elevation
 * markers onto a plan view.
 */
export function emitCdPlanMarkers(model: ElementModel, activeView: View): Entity[] {
  if (activeView.type !== "plan" && activeView.type !== "reflectedCeilingPlan") {
    return [];
  }
  const out: Entity[] = [];
  const bubbleR = paperToModel(4.5, activeView);
  const elevationOffset = paperToModel(16, activeView);
  const interiorGroups = new Map<
    string,
    { origin: { x: number; y: number }; views: View[] }
  >();

  for (const v of model.views()) {
    if (v.id === activeView.id) continue;
    const ref = resolveSheetRef(model, v.id);
    const numLabel = ref ? String(ref.viewportIndex) : "-";
    const sheetLabel = ref ? ref.sheetNumber : "—";

    if (v.type === "callout" && v.cropBox && (!v.parentViewId || v.parentViewId === activeView.id) && (!v.level || v.level === activeView.level)) {
      const b = normalizeCrop(v.cropBox);
      const id = `cd:callout:${v.id}`;
      const p0 = { x: b.minX, y: b.minY };
      const p1 = { x: b.maxX, y: b.minY };
      const p2 = { x: b.maxX, y: b.maxY };
      const p3 = { x: b.minX, y: b.maxY };
      for (const [i, a, c] of [
        [0, p0, p1],
        [1, p1, p2],
        [2, p2, p3],
        [3, p3, p0],
      ] as const) {
        out.push({
          ...makeLine(`${id}:e${i}`, a, c, EMIT_LAYER),
          linetype: "DASHED",
          generatedBy: CD_MARKERS_OWNER,
        } as Entity);
      }
      const bx = b.maxX + bubbleR * 1.4;
      const by = b.maxY + bubbleR * 0.4;
      out.push({
        ...makeLine(`${id}:lead`, { x: b.maxX, y: b.maxY }, { x: bx - bubbleR, y: by }, EMIT_LAYER),
        generatedBy: CD_MARKERS_OWNER,
      } as Entity);
      drawBubble(out, `${id}:b`, bx, by, bubbleR, numLabel, sheetLabel);
    }

    if (v.type === "section" && v.sectionCut) {
      const s = v.sectionCut.start;
      const e = v.sectionCut.end;
      const id = `cd:sec:${v.id}`;
      out.push({
        ...makeLine(`${id}:line`, s, e, EMIT_LAYER),
        linetype: "DASHDOT",
        generatedBy: CD_MARKERS_OWNER,
      } as Entity);
      drawBubble(out, `${id}:b`, s.x, s.y, bubbleR, numLabel, sheetLabel);
    }

    if (v.type === "elevation" && v.elevationDirection) {
      if (v.interiorOrigin !== undefined) {
        if (!v.level || v.level === activeView.level) {
          const gKey =
            v.roomId ??
            `${Math.round(v.interiorOrigin.x)},${Math.round(v.interiorOrigin.y)}`;
          const group = interiorGroups.get(gKey) ?? {
            origin: { x: v.interiorOrigin.x, y: v.interiorOrigin.y },
            views: [],
          };
          group.views.push(v);
          interiorGroups.set(gKey, group);
        }
        continue;
      }
      const dir: ElevationDirection = v.elevationDirection;
      const pos =
        dir === "north"
          ? { x: 0, y: elevationOffset }
          : dir === "south"
            ? { x: 0, y: -elevationOffset }
            : dir === "east"
              ? { x: elevationOffset, y: 0 }
              : { x: -elevationOffset, y: 0 };
      drawBubble(out, `cd:elev:${v.id}`, pos.x, pos.y, bubbleR, numLabel, sheetLabel);
    }
  }

  // Render grouped 4-way interior elevation marker hubs (circle + directional pointer arrows).
  for (const [gKey, group] of interiorGroups.entries()) {
    const { x: cx, y: cy } = group.origin;
    const hubId = `cd:ielev:${gKey}`;
    out.push({
      ...makeCircle(`${hubId}:hub`, { x: cx, y: cy }, bubbleR, EMIT_LAYER),
      generatedBy: CD_MARKERS_OWNER,
    } as Entity);
    const th = bubbleR * 0.44;
    for (const v of group.views) {
      const dir = v.elevationDirection;
      if (!dir) continue;
      const ref = resolveSheetRef(model, v.id);
      const lbl = ref ? `${ref.viewportIndex}/${ref.sheetNumber}` : dir[0]!.toUpperCase();
      const angle =
        dir === "east"
          ? 0
          : dir === "north"
            ? Math.PI / 2
            : dir === "west"
              ? Math.PI
              : -Math.PI / 2;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const px = -uy;
      const py = ux;
      const baseR = bubbleR;
      const tipR = bubbleR * 1.55;
      const halfW = bubbleR * 0.48;
      out.push({
        ...makePolyline(
          `${hubId}:ptr:${dir}`,
          [
            { x: cx + ux * tipR, y: cy + uy * tipR, bulge: 0 },
            { x: cx + ux * baseR + px * halfW, y: cy + uy * baseR + py * halfW, bulge: 0 },
            { x: cx + ux * baseR - px * halfW, y: cy + uy * baseR - py * halfW, bulge: 0 },
          ],
          true,
          EMIT_LAYER,
        ),
        generatedBy: CD_MARKERS_OWNER,
      } as Entity);
      out.push({
        ...makeText(
          `${hubId}:lbl:${dir}`,
          { x: cx + ux * (tipR + bubbleR * 0.55), y: cy + uy * (tipR + bubbleR * 0.55) },
          lbl,
          th,
          EMIT_LAYER,
          { hAlign: "center", vAlign: "middle" },
        ),
        generatedBy: CD_MARKERS_OWNER,
      } as Entity);
    }
  }

  return out;
}
