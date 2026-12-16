import { t } from "../../i18n/t";
import {
  DRAWING_PANE,
  current2dWindow,
  drawingPaneRectKey,
  paneRect,
  type PaneRect,
  paneAspect,
  paneCamera,
  paneShows,
  pointedPane,
} from "../../engine/render3d/currentView";
import { paneStyle } from "../../engine/render3d/paneStyle";
import {
  DEFAULT_ARRANGEMENT,
  vportLayout,
  type Quadrant,
} from "../../engine/render3d/viewports";
import {
  buildModelSheet,
  displayRegion,
  modelPlotExtents,
  orientFor,
  paneRegion,
  windowRegion,
  type ModelRegion,
  type ModelScale,
  type ModelSheetProblem,
  type ModelTile,
} from "../../engine/export/modelPlot";
import { allPaperNames, formatScale, paperSizeIn, paperStockByName } from "../../engine/scene/layout";
import { unitName, type BaseUnit } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";
import { fitBorder, type FitBorder, type PlotOutput } from "../../engine/scene/printerBorder";
import type { ModelSheet } from "../../engine/scene/modelSheet";
import type { PlotSettings } from "../../ui/common/plotDialogModel";
import type { PlotPlacement } from "../../ui/common/plotCamera";
import type { Drawing } from "../../engine/scene/drawing";

/**
 * WHAT a model plot plots (decided 2026-10-06) — the areas, resolved to model
 * regions, for both doors: the typed `PLOT` and the dialog. One resolver, so
 * the two cannot mean different things by "Display" or "the current viewport".
 *
 * - **Window** — a rectangle picked on screen, kept in the drawing as the LAST
 *   window (`Drawing.lastPlotWindow`), so **Last** plots it again.
 * - **Extents** — everything that will plot (`modelPlotExtents`).
 * - **Display** — what the 2D pane shows.
 * - **View** — the CURRENT viewport: §16.18's active viewport, the pane with the
 *   border (`pointedPane` IS `activeViewport`), the 2D pane included.
 * - **Pane** — one pane of the four-panel view; **All4** — all four, tiled on
 *   one page as on screen (by ruling).
 */
export type ModelAreaKind = "last" | "extents" | "display" | "view" | "pane" | "all4";

/** The typed KEYWORD for each — canonical in every language (§8.1). */
export const MODEL_AREA_KEYWORDS = ["Window", "Last", "Extents", "Display", "View", "All4", "Pane"] as const;

/** The quadrants as typed keywords, in screen order. */
export const QUADRANT_KEYWORD: Record<Quadrant, string> = {
  topLeft: "TopLeft",
  topRight: "TopRight",
  bottomLeft: "BottomLeft",
  bottomRight: "BottomRight",
};

export const QUADRANTS: readonly Quadrant[] = ["topLeft", "topRight", "bottomLeft", "bottomRight"];

export type ResolvedArea =
  | {
      readonly tiles: readonly ModelTile[];
      /**
       * All4 only: the four panes' union ON SCREEN, width over height — the
       * shape the page turns to (`pageAspect`). Absent while any pane has not
       * measured itself.
       */
      readonly aspect?: number;
    }
  | { readonly refusal: string };

const single = (region: ModelRegion): ResolvedArea => ({ tiles: [{ region, row: 0, col: 0 }] });

/** The 2D pane's view as a region, or null when it has published none with an aspect. */
function displayOf(): ModelRegion | null {
  const w = current2dWindow();
  if (!w || !(w.halfHeight > 0) || !(w.aspect && w.aspect > 0)) return null;
  return displayRegion({ ...w, aspect: w.aspect });
}

/** A 3D pane of this drawing as a region, or null when it is not open. */
function paneOf(drawing: Drawing, paneId: string): ModelRegion | null {
  if (!paneShows(paneId, drawing.id)) return null;
  const cam = paneCamera(paneId);
  const aspect = paneAspect(paneId);
  if (!cam || !aspect) return null;
  return paneRegion(cam, aspect, paneStyle(paneId) ?? undefined);
}

/**
 * The four panes, by quadrant, as regions — or null when the four-panel view is
 * not open for this drawing (no 3D pane of it in any quadrant).
 *
 * ⚠ A quadrant whose pane cannot say what it shows (the 2D pane has not
 * published an aspect yet, a pane mid-close) is LEFT OUT rather than guessed:
 * a tile framed on an invented camera is a plausible wrong picture.
 */
export function fourUpRegions(
  drawing: Drawing,
): { quadrant: Quadrant; region: ModelRegion; rect: PaneRect | null }[] | null {
  const arrangement = useSettingsStore.getState().drafting.vportArrangement ?? DEFAULT_ARRANGEMENT;
  const layout = vportLayout(arrangement);
  const open = QUADRANTS.some((q) => layout[q] !== "drawing" && paneShows(`view3d:${q}`, drawing.id));
  if (!open) return null;
  const out: { quadrant: Quadrant; region: ModelRegion; rect: PaneRect | null }[] = [];
  for (const q of QUADRANTS) {
    const isDrawing = layout[q] === "drawing";
    const region = isDrawing ? displayOf() : paneOf(drawing, `view3d:${q}`);
    const rect = paneRect(isDrawing ? drawingPaneRectKey(drawing.id) : `view3d:${q}`);
    if (region) out.push({ quadrant: q, region, rect });
  }
  return out;
}

/**
 * Each pane's ON-SCREEN cell, as fractions of the four panes' union (decided
 * 2026-10-06: All four matches the on-screen split sizes) — or null when any
 * pane has not measured itself, and the page falls back to equal quarters.
 */
export function splitCells(
  rects: readonly (PaneRect | null)[],
): { x0: number; y0: number; x1: number; y1: number }[] | null {
  if (!rects.length || rects.some((r) => !r)) return null;
  const rs = rects as PaneRect[];
  const left = Math.min(...rs.map((r) => r.left));
  const top = Math.min(...rs.map((r) => r.top));
  const right = Math.max(...rs.map((r) => r.left + r.width));
  const bottom = Math.max(...rs.map((r) => r.top + r.height));
  const w = right - left;
  const h = bottom - top;
  if (!(w > 0) || !(h > 0)) return null;
  return rs.map((r) => ({
    x0: (r.left - left) / w,
    y0: (r.top - top) / h,
    x1: (r.left + r.width - left) / w,
    y1: (r.top + r.height - top) / h,
  }));
}

/** The panes' union on screen, width over height — or null unless every pane has measured itself. */
export function unionAspect(rects: readonly (PaneRect | null)[]): number | null {
  if (!rects.length || rects.some((r) => !r)) return null;
  const rs = rects as PaneRect[];
  const w = Math.max(...rs.map((r) => r.left + r.width)) - Math.min(...rs.map((r) => r.left));
  const h = Math.max(...rs.map((r) => r.top + r.height)) - Math.min(...rs.map((r) => r.top));
  return w > 0 && h > 0 ? w / h : null;
}

/** Which way the paper is turned: to suit what is plotted, or as chosen. */
export type ModelOrientation = "auto" | "landscape" | "portrait";

/**
 * The shape `auto` turns the paper to suit — width over height, ≥ 1 landscape.
 *
 * ⚠⚠ **All four (decided 2026-10-06): the panes' OWN shape.** The four tiles are
 * laid out at the on-screen split, so the page is turned the way the four panes
 * together are: PORTRAIT when they are taller than wide, landscape otherwise
 * (a square is landscape, as `orientFor` has always had it). Until then All4
 * was always landscape, which squeezed a tall arrangement into a wide page.
 * Panes that have not measured themselves keep that old answer.
 *
 * ⚠ ONLY `auto`. A drafter who picks Landscape or Portrait has said which, and
 * that holds — for All4 as for everything else — until the dialog reopens.
 */
export function pageAspect(area: { readonly tiles: readonly ModelTile[]; readonly aspect?: number }): number {
  if (area.tiles.length > 1) return area.aspect ?? 2;
  const first = area.tiles[0]!.region;
  return first.width / Math.max(first.height, 1e-12);
}

/** Every answer a model plot needs — what the dialog holds and the prompts ask. */
export interface ModelPlotChoice {
  readonly kind: ModelAreaKind;
  readonly pane?: Quadrant;
  /** A key of `PAPER_SIZES`. */
  readonly paperName: string;
  readonly orientation: ModelOrientation;
  readonly scale: ModelScale;
  /** The preset's answers (`modelPlotSettings`, or the one picked). */
  readonly settings: PlotSettings;
  readonly presetName?: string;
  /** A pen table for this plot only, or `NO_PEN_TABLE`; absent follows the settings. */
  readonly penTable?: string;
  readonly placement?: PlotPlacement;
  /**
   * Where it goes, for the border a FIT keeps (`printerBorder.ts`). Absent is
   * a PDF: the stated quarter-inch stand-in.
   */
  readonly output?: PlotOutput;
}

export type ModelPlotPlan =
  | {
      readonly sheet: ModelSheet;
      /** Paper per model unit, one per tile — what the plot is SAID to be at. */
      readonly scales: readonly number[];
      /**
       * The border the plot keeps off the paper's edge, when it is not the
       * preset's own margins — so the dialog can say whose it is, and say so
       * when a printer could not answer.
       */
      readonly border?: FitBorder;
    }
  | { readonly refusal: string };

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * The model plot as a sheet, or the sentence that says why there is none.
 *
 * ⚠ ONE builder for the typed route, the dialog's picture, its PDF and its
 * print — so the four cannot plot different paper, regions or scales.
 */
export function planModelPlot(drawing: Drawing, choice: ModelPlotChoice): ModelPlotPlan {
  const area = resolveModelArea(drawing, choice.kind, choice.pane);
  if ("refusal" in area) return area;
  const base = useSettingsStore.getState().units.baseUnit;
  const stock = paperStockByName(choice.paperName);
  if (!stock) return { refusal: t("layout.validate.oneOf", { options: allPaperNames().join(", ") }) };
  const flat = paperSizeIn(stock, base);
  const paper =
    choice.orientation === "landscape"
      ? orientFor(flat, 2)
      : choice.orientation === "portrait"
        ? orientFor(flat, 0.5)
        : orientFor(flat, pageAspect(area));
  // ⚠ After the paper is turned: a printer's border is per axis, and the axes
  // are only known once the page has a way up.
  const border = choice.settings.margins ? undefined : fitBorder(paper, base, choice.output);
  const built = buildModelSheet({
    name: t("spaceTabs.model"),
    paper,
    tiles: area.tiles,
    scale: choice.scale,
    ...(choice.placement ? { placement: choice.placement } : {}),
    settings: choice.settings,
    ...(choice.presetName !== undefined ? { pageSetup: choice.presetName } : {}),
    ...(choice.penTable !== undefined ? { penTable: choice.penTable } : {}),
    annotationScale: drawing.annotationScale,
    // ⚠ A fit fills the PRINTABLE area: the preset's margins, else this —
    // the printer's own when it is the output, else the stated stand-in.
    ...(border ? { hardwareMargin: { left: border.x, right: border.x, top: border.y, bottom: border.y } } : {}),
  });
  if ("problem" in built) return { refusal: problemText(built.problem, choice.scale, base) };
  return border ? { ...built, border } : built;
}

/** A builder problem in the drafter's words. */
function problemText(problem: ModelSheetProblem, scale: ModelScale, base: BaseUnit): string {
  switch (problem.kind) {
    case "noArea":
      return t("modelPlot.refuse.noArea");
    case "offPaper":
      return t("modelPlot.refuse.offPaper");
    case "tooBig":
      return t("modelPlot.refuse.tooBig", {
        scale: scale.kind === "ratio" ? formatScale(scale.ratio) : "Fit",
        w: round(problem.need.width),
        h: round(problem.need.height),
        pw: round(problem.room.width),
        ph: round(problem.room.height),
        unit: unitName(base),
        fit: "Fit",
      });
  }
}

/** Resolve one area to the tiles it plots, or the sentence that says why it cannot. */
export function resolveModelArea(drawing: Drawing, kind: ModelAreaKind, pane?: Quadrant): ResolvedArea {
  switch (kind) {
    case "last": {
      const w = drawing.lastPlotWindow;
      return w ? single(windowRegion(w)) : { refusal: t("modelPlot.refuse.noLastWindow", { window: "Window" }) };
    }
    case "extents": {
      const b = modelPlotExtents(drawing);
      return b ? single(windowRegion(b)) : { refusal: t("modelPlot.refuse.nothingToPlot") };
    }
    case "display": {
      const r = displayOf();
      return r ? single(r) : { refusal: t("modelPlot.refuse.noDisplay") };
    }
    case "view": {
      const id = pointedPane(drawing.id);
      const r = id === DRAWING_PANE ? displayOf() : (paneOf(drawing, id) ?? displayOf());
      return r ? single(r) : { refusal: t("modelPlot.refuse.noDisplay") };
    }
    case "pane":
    case "all4": {
      const four = fourUpRegions(drawing);
      if (!four) return { refusal: t("modelPlot.refuse.noFourUp", { vports: "VPORTS 4" }) };
      if (kind === "pane") {
        const hit = four.find((f) => f.quadrant === pane);
        return hit ? single(hit.region) : { refusal: t("modelPlot.refuse.paneClosed") };
      }
      // ⚠ Split as the SCREEN is split when every pane has measured itself.
      const cells = splitCells(four.map((f) => f.rect));
      const union = unionAspect(four.map((f) => f.rect));
      return {
        ...(union !== null ? { aspect: union } : {}),
        tiles: four.map((f, i) => ({
          region: f.region,
          row: f.quadrant.startsWith("top") ? 0 : 1,
          col: f.quadrant.endsWith("Left") ? 0 : 1,
          ...(cells ? { cell: cells[i]! } : {}),
        })),
      };
    }
  }
}
