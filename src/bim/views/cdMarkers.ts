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
  makeText,
  type Entity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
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
 * Emit live associative section, callout, and elevation markers onto a plan view.
 */
export function emitCdPlanMarkers(model: ElementModel, activeView: View): Entity[] {
  if (activeView.type !== "plan" && activeView.type !== "reflectedCeilingPlan") {
    return [];
  }
  const out: Entity[] = [];
  const bubbleR = paperToModel(4.5, activeView);
  const elevationOffset = paperToModel(16, activeView);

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

  return out;
}
