import type { Point } from "../geometry/vec";
import type { Entity } from "../scene/entity";
import { solidFacesOf } from "../scene/entity";
import type { ViewportEntityFields, ViewportView } from "../scene/layout";
import { viewFrame, flatshot, type ViewFrame } from "../render3d/flatshot";
import { worldPathsOf, type Point3 } from "../render3d/wireframe";
import { VISUAL_STYLE_TRAITS, type VisualStyle } from "../render3d/visualStyle";
import { t } from "../../i18n/t";
import { visualStyleLabel } from "../render3d/visualStyle";

/**
 * What a viewport with a VIEW shows (spec.md §9, §16.4, §16.7).
 *
 * §9's last paragraph: "View direction, projection and visual style are viewport
 * properties too... A viewport that has never been assigned one shows a top view,
 * which is the only thing viewports do today." This module is the other case.
 *
 * **A directed viewport draws LINEWORK, not entities**, and that is the decision
 * everything else here follows from. A plan viewport draws model entities through
 * a second camera — a circle is still a circle, text is still text, and
 * `strokeEntity` does all of it. Projected along an arbitrary direction none of
 * that survives: a circle is an ellipse, a dimension's text has no plane to sit
 * on, and a hatch has no interior to fill. So the geometry is reduced to polylines
 * in the view's own 2D frame, exactly as §16.14's FLATSHOT reduces it, and drawn
 * with each entity's OWN resolved appearance — a projected wall keeps its layer's
 * colour and lineweight, which is what makes an elevation read as a drawing.
 *
 * **It is the SAME projection FLATSHOT uses.** `viewFrame` is imported rather than
 * re-derived: a viewport showing an elevation and a FLATSHOT of the same direction
 * must produce the same linework, or one of them is lying about the model. Hidden
 * style goes further and calls `flatshot` itself.
 *
 * **What a directed viewport cannot draw**, stated here because a drafter will
 * notice: text, dimensions, hatches and block references produce no world
 * geometry (`worldPathsOf`), so they do not appear — the same one gap §16.6 records
 * for picking in the 3D pane, and for the same reason. Annotation belongs on the
 * SHEET beside the viewport, which is where a drafter puts it anyway; what is lost
 * is annotation authored in model space, and it is lost visibly rather than
 * wrongly.
 */

/** The view basis a viewport projects through, or null for a plan viewport. */
export function viewportFrame(v: ViewportEntityFields): ViewFrame | null {
  // ⚠ Roll ZERO, always: §16.5's rule that a projection goes on the sheet upright.
  return v.view ? viewFrame({ azimuth: v.view.azimuth, elevation: v.view.elevation, roll: 0 }) : null;
}

/** Project a world point into the viewport's own 2D frame. */
export const projectToViewport = (p: Point3, f: ViewFrame): Point => ({
  x: p.x * f.right.x + p.y * f.right.y + p.z * f.right.z,
  y: p.x * f.up.x + p.y * f.up.y + p.z * f.up.z,
});

/**
 * Where the viewport's TARGET lands in that frame.
 *
 * The target is a model point in plan (§9), so a directed viewport frames the
 * projection of it. Without this the window would centre on the target's plan
 * coordinates read as view coordinates — a sheet framed on a point that is not the
 * one the drafter chose, and off by more the further the view is from a plan.
 */
export const viewportTargetInView = (v: ViewportEntityFields, f: ViewFrame): Point =>
  projectToViewport({ x: v.target.x, y: v.target.y, z: 0 }, f);

/**
 * Does this viewport's style plot as VECTORS? (spec.md §16.7.)
 *
 * §16.7: "Wireframe and Hidden plot as vectors; shaded plots as raster and must
 * say so in the plot report." Draft plots vectors and only vectors, so a shaded
 * style on a sheet is drawn as its linework and SAID rather than silently
 * approximated — `plotStyleNote` below is what says it.
 */
export const plotsAsVectors = (style: VisualStyle | undefined): boolean =>
  // Read off §16.7's own table rather than listed here: a style plots as vectors
  // unless it SHADES. Hidden's faces are `occlude` — painted in the background and
  // never seen, existing only to write depth — so hidden-line removal is vector
  // work, which is exactly why §16.7 groups Hidden with Wireframe.
  //
  // ⚠ `!traits.faces` would be wrong and was: `faces` is a MODE string, so
  // `!"none"` is false and every style would have plotted as raster.
  !style || VISUAL_STYLE_TRAITS[style].faces !== "shade";

/**
 * What the plot report has to say about a viewport's style, or null when there is
 * nothing to report.
 *
 * §16.7 requires the report to say when a viewport plotted as raster. Draft has no
 * raster path, so what it reports is the truth: the shaded style plotted as its
 * linework. A sheet that came back looking like a wireframe with no explanation
 * would read as a plotting fault.
 */
export function plotStyleNote(style: VisualStyle | undefined): string | null {
  // ⚠ `!style` is redundant with `plotsAsVectors`, which already returns true
  // for it — but it is what NARROWS the type for the label below, and saying it
  // here is better than a non-null assertion that hides the reasoning.
  if (!style || plotsAsVectors(style)) return null;
  // ⚠⚠ `visualStyleLabel`, NOT the token. `${style}` interpolated the STORED
  // value, so this read "shadedEdges plots as linework" — the identity-token
  // trap this repo has met four times, and the display half already existed.
  return t("plot.note.shadedAsLinework", { style: visualStyleLabel(style) });
}

/**
 * The linework one entity contributes to a directed viewport, in view
 * coordinates.
 *
 * `hidden` styles remove obscured edges, which is what §16.7's Hidden means and
 * what makes an elevation of a solid readable. ⚠ Only SOLIDS occlude: curve
 * geometry is projected as it stands, so a line behind a box still shows through
 * it. That is `flatshot`'s own limitation (it works from faces) rather than a new
 * one, and it is recorded in §16.7 rather than approximated by projecting curves
 * into the occlusion pass, which would make every drawn line depend on a
 * tessellation.
 */
export function viewportLinework(
  e: Entity,
  v: ViewportEntityFields,
  f: ViewFrame,
  tolerance: number,
): Point[][] {
  if (e.type === "solid" && v.view?.visualStyle === "hidden") {
    const faces = solidFacesOf(e, tolerance);
    if (faces.length) {
      // One body at a time: a silhouette is a per-BODY question, and asking each
      // entity for its own linework is what lets the renderer keep per-entity
      // appearance. The cost is that one solid cannot hide another — §16.7 says so.
      //
      // The angles come from the viewport rather than from the frame beside them,
      // so there is nothing to keep in step: `viewportFrame` built that frame from
      // these two numbers, with the roll dropped.
      const shot = flatshot([faces], {
        azimuth: v.view.azimuth,
        elevation: v.view.elevation,
        roll: 0,
      });
      return shot.visible.map((edge) => [edge.a, edge.b]);
    }
  }
  return worldPathsOf(e, tolerance).map((path) => path.map((p) => projectToViewport(p, f)));
}

/** A viewport's view as a stored record, for the command that assigns one. */
export const viewportViewOf = (
  azimuth: number,
  elevation: number,
  visualStyle?: VisualStyle,
): ViewportView => ({
  azimuth,
  elevation,
  ...(visualStyle && visualStyle !== "wireframe" ? { visualStyle } : {}),
});
