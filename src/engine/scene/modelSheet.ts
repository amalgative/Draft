import { Layout, type PaperSize } from "./layout";
import type { Point } from "../geometry/vec";

/**
 * A MODEL-SPACE PLOT, as the sheet it is printed on (decided 2026-10-06: in
 * model space a plot should focus on the current layer settings and on model
 * space).
 *
 * ⚠⚠ **A transient sheet, never added to the drawing.** The plot walk
 * (`plotSheet`) already knows how to put model geometry on paper: through a
 * viewport, at a scale, clipped to a window, through §9's directed projection
 * for an elevation. A model plot is exactly that, so it is built as a sheet of
 * the chosen PAPER holding one viewport per region (one, or four for the
 * four-panel view) — and the PDF, the printer and the preview all plot it
 * through the one walk. A second walk for model space would be the
 * screen-versus-plot seam a fourth time.
 *
 * ⚠ What makes it different from a drawn sheet is said by its TYPE, so the walk
 * cannot be handed one and treat it as the other:
 *
 * - its viewports are not drawn as frames — they are the edge of the plot, not
 *   objects on a layer;
 * - annotative objects are sized and filtered at the drawing's CURRENT
 *   annotation scale, which is what model space shows on screen, not at the
 *   viewport's plot scale (a fit scale of 1:37.2 is not a scale any label was
 *   set up for);
 * - a projected (3D pane) viewport is centred on a point given in VIEW
 *   coordinates, because a 3D pane's camera looks at a point with a height and
 *   a viewport's `target` is a plan point.
 */
export class ModelSheet extends Layout {
  constructor(
    name: string,
    paper: PaperSize,
    /** The drawing's annotation scale when the plot was set up — §8.8. */
    readonly annotationScale: number,
    /**
     * The centre of each PROJECTED viewport, in that view's own 2D frame, by
     * viewport id. A plan viewport is centred by its `target` and is absent.
     */
    readonly viewCentres: ReadonlyMap<string, Point> = new Map(),
  ) {
    super(MODEL_SHEET_ID, name, paper);
  }
}

/**
 * The id a model sheet carries. ⚠ Not a layout id the drawing can hold: no
 * layout's id is empty-prefixed like this, so nothing that looks a sheet up by
 * id can find this one and edit it.
 */
export const MODEL_SHEET_ID = "~model-plot";

/**
 * The layer a model sheet's viewports sit on — one the drawing does not have.
 *
 * ⚠ The plot walk asks whether a viewport's layer is visible before plotting
 * through it. A model plot's window is not on any layer the drafter can turn
 * off; putting it on layer 0 would make freezing 0 blank the whole plot.
 */
export const MODEL_SHEET_LAYER = "~model-plot";
