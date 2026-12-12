import { amdrRead } from "./commands";
import { deserialize } from "../io/amdr";
import { DEFAULT_STYLE, drawEntities } from "../engine/render/entityRenderer";
import { useSettingsStore } from "../state/settingsStore";
import { fitBounds, type CameraState } from "../engine/viewport/camera";
import { MODEL_SPACE } from "../engine/scene/layout";
import { opensDirectly, pathExtension } from "../commands/file/openFormats";

/**
 * A page of a drawing as an object URL — **Draft's half of the chooser preview**.
 *
 * ⚠⚠ **THE PART THAT IS NOT PORTABLE, and that is the design.**
 * `ui/common/ChooserThumbnail.tsx` owns the loading, the cancellation, the zoom,
 * the pager and the four display states; this owns "what a file in THIS app
 * looks like". The Editor's counterpart is `pdfThumbnail.ts` and shares none of
 * this code, which is exactly why the shell could be back-ported without
 * dragging pdf.js along with it.
 *
 * ⚠⚠ **A `null` RESOLVE MEANS "NOTHING TO SHOW"; A THROW MEANS "COULD NOT DRAW
 * IT".** They are different facts and the shell renders them differently —
 * `none` versus `failed`. Draft's case is worse than the Editor's if they are
 * conflated, because an EMPTY DRAWING is a perfectly ordinary thing to preview:
 * "this drawing has nothing in it", "this file could not be read" and "the
 * renderer threw" would otherwise arrive as one grey rectangle. Every `return
 * null` below is a deliberate "nothing to show", and every failure throws.
 *
 * ⚠ **Pages are SPACES.** Page 1 is model space and the rest are the drawing's
 * sheets, in order — so `‹ ›` walks a set the way a drafter thinks of one. A
 * drawing with no layouts reports 1 page and the pager stays hidden, which is
 * the contract `pages` already had.
 */

/** Longest edge of the rendered thumbnail, in CSS pixels. */
const MAX_EDGE = 260;

/** What the shell needs back: the image, and how many pages there are. */
export interface DrawingThumb {
  url: string;
  pages: number;
}

/**
 * The dark canvas the model is drawn on, and the white of a sheet.
 *
 * ⚠ Literals rather than `cssVar`: this runs with no element to read a computed
 * style from, and a thumbnail that silently fell back to transparent would read
 * as a hole in the dialog rather than as a drawing.
 */
const COLORS = {
  defaultStroke: "#d8dce3",
  selection: "#4aa3ff",
  grip: "#4aa3ff",
  gripHot: "#ff8c1a",
  // ⚠ Never painted: a thumbnail has no selection, so no grips. Present only
  // because `RenderColors` requires it.
  gripHover: "#ff8c1a",
  canvasBackground: "#14161a",
  sheet: "#ffffff",
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  viewportFrame: "#6b7280",
  viewportActive: "#4aa3ff",
};

export async function drawingThumbnail(
  path: string,
  signal: AbortSignal,
  page = 1,
): Promise<DrawingThumb | null> {
  // ⚠ `.amdr` only. A `.dxf` is a legitimate thing to have in the list and
  // Draft can import one, but importing a 30 MB drawing per arrow key is not a
  // preview — it is a stall. NOTHING TO SHOW, not a failure.
  //
  // ⚠ Draft's OWN documents — OPEN's list, so a `.amsys` system definition
  // previews in OPEN's chooser exactly as the drawing it also is (2026-10-02).
  if (!opensDirectly(pathExtension(path))) return null;

  const json = await amdrRead(path);
  if (signal.aborted) return null;
  // `amdrRead` answers null for a file that is not there — nothing to show.
  if (!json) return null;

  // ⚠ A file that exists and cannot be parsed is a FAILURE. Returning null here
  // would tell the drafter their drawing has no preview, when what it has is a
  // problem they would want to know about before opening it.
  const { drawing } = deserialize(JSON.parse(json), `thumb:${path}`);
  if (signal.aborted) return null;

  const layouts = drawing.layouts();

  /**
   * ⚠⚠ **A SPACE WITH NOTHING IN IT IS NOT A PAGE — found by DRIVING, and the
   * first version got it wrong in a way that hid the whole drawing.**
   *
   * `fixtures/ruler-check.amdr` holds **zero** model entities and all 22 of its
   * marks on a sheet, which is what any drawing issued as sheets looks like.
   * Page 1 was model space, model space was empty, so this returned `null` —
   * and because `pages` only reaches the shell WITH a successful render, the
   * pager stayed at `1 / 1` and **the sheet could never be reached at all**. The
   * preview read "No drawing preview" over a drawing that is entirely fine.
   *
   * So the page list is what there is to SEE, not what spaces exist. A sheet
   * always counts — blank paper is a true and useful thing to look at — and the
   * model counts only when something is in it.
   */
  const spaces = [MODEL_SPACE, ...layouts.map((l) => l.id)].filter((id) => {
    if (id !== MODEL_SPACE) return true;
    drawing.setActiveSpace(MODEL_SPACE);
    return drawing.extents() !== null;
  });
  // Nothing anywhere: genuinely nothing to show, and now it means that.
  if (!spaces.length) return null;

  // ⚠ Clamped, not trusted: the shell holds a page number across a selection
  // change for one render, so a one-sheet drawing can be asked for page 4.
  const index = Math.min(Math.max(1, Math.floor(page)), spaces.length) - 1;
  drawing.setActiveSpace(spaces[index]);

  /**
   * ⚠ **A SHEET is framed by its PAPER, the model by its GEOMETRY.**
   *
   * Fitting a layout to its entities would crop the sheet to whatever happens
   * to be drawn on it — a title block alone would fill the thumbnail and read
   * as a drawing rather than as a mostly-empty sheet. A drafter picking a file
   * out of a list is asking "which sheet is this", and the paper IS the answer.
   *
   * ⚠ And an empty SHEET is still worth drawing: blank paper is a true and
   * useful thing to see. An empty MODEL is not — there is no frame to draw and
   * nothing in it — so that is the one "nothing to show" here.
   */
  // ⚠ Which SPACE this page is, looked up by id — `index - 1` into `layouts`
  // stopped being right the moment an empty model could be filtered out.
  const layout = layouts.find((l) => l.id === spaces[index]);
  const bounds = layout
    ? { minX: 0, minY: 0, maxX: layout.paper.width, maxY: layout.paper.height }
    : drawing.extents();
  if (!bounds) return null;

  const w = MAX_EDGE;
  const h = MAX_EDGE;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(`${path}: no 2D context for the preview`);

  // The model canvas is dark; a sheet draws its own paper over it.
  ctx.fillStyle = COLORS.canvasBackground;
  ctx.fillRect(0, 0, w, h);

  const cam: CameraState = fitBounds({ scale: 1, offsetX: 0, offsetY: 0 }, bounds, w, h, 8);
  const view = {
    minX: bounds.minX - 1,
    minY: bounds.minY - 1,
    maxX: bounds.maxX + 1,
    maxY: bounds.maxY + 1,
  };
  // The base unit, so a sheet's quarter-inch hardware frame is a quarter inch.
  drawEntities(ctx, cam, drawing, view, COLORS as never, {
    ...DEFAULT_STYLE,
    paperUnit: useSettingsStore.getState().units.baseUnit,
  });
  if (signal.aborted) return null;

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (signal.aborted) {
    return null;
  }
  /**
   * ⚠⚠ **A null from `toBlob` is a FAILURE, not "nothing to show".** This is
   * the exact path that, in the Editor's copy, rendered "No PDF preview" over a
   * perfectly good PDF and went uninvestigated as an unexplained symptom.
   * Throwing routes it to the shell's `failed` state, where it at least says
   * something true.
   */
  if (!blob) throw new Error(`${path}: could not encode the preview`);
  return { url: URL.createObjectURL(blob), pages: spaces.length };
}
