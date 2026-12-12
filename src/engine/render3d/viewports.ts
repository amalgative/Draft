import type { PresetView } from "./views";
import { rotatedAboutX, rotatedAboutZ, WORLD_UCS, type Ucs } from "../scene/ucs";

/**
 * Viewport configurations — §16.18's four-up.
 *
 * The arrangement and the UCS each pane implies, kept here rather than in the
 * shell for the reason every other engine module in this project gives: they are
 * decisions with tests, and the shell is where things stop being checkable.
 */

/** Which quadrant a pane occupies. The 2D pane always takes one of them. */
export type Quadrant = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";

/**
 * What a pane shows: the 2D drawing pane, or a 3D pane at a preset view.
 *
 * The 2D pane is `"drawing"` and not a `top` preset, and §16.18 says why that is
 * forced rather than chosen — it is the only pane §5–§8 can draw in, and its
 * fixed camera is what keeps every hit-test and exporter unchanged.
 */
export type PaneView = "drawing" | PresetView;

/**
 * How the four panes are laid out (spec.md §16.18).
 *
 * A SETTING with three values rather than one convention hardcoded, because
 * projection convention is regional: third angle is the US and conventional CAD default,
 * first angle is ISO and what a European drawing office reads without thinking.
 * A tool that picked one would be wrong for half its users about something they
 * look at all day.
 */
export type VportArrangement = "third-angle" | "first-angle" | "reading";

export const VPORT_ARRANGEMENTS: VportArrangement[] = [
  "third-angle",
  "first-angle",
  "reading",
];

export const DEFAULT_ARRANGEMENT: VportArrangement = "third-angle";

/**
 * The four-up, as quadrant → what it shows.
 *
 * **Third angle** puts Front directly BELOW Top and Right to the RIGHT of Front,
 * which is what makes the three orthographic panes line up as a projection: each
 * view sits on the side of the object it is seen from. **First angle** is the
 * mirror of that rule — each view sits on the side AWAY from where it is seen —
 * so Top goes below Front and Right goes to the left. **Reading** ignores
 * projection entirely and fills the grid; it matches no standard and is offered
 * because some people want the drawing pane top-left and do not care.
 *
 * The DRAWING pane keeps the position the Top view would have had, in every
 * arrangement, because it IS the top view (§16.1).
 */
export function vportLayout(
  arrangement: VportArrangement,
): Record<Quadrant, PaneView> {
  switch (arrangement) {
    case "first-angle":
      return {
        topLeft: "front",
        topRight: "right",
        bottomLeft: "drawing",
        bottomRight: "se",
      };
    case "reading":
      return {
        topLeft: "drawing",
        topRight: "front",
        bottomLeft: "right",
        bottomRight: "se",
      };
    case "third-angle":
    default:
      return {
        topLeft: "drawing",
        topRight: "se",
        bottomLeft: "front",
        bottomRight: "right",
      };
  }
}

/**
 * The construction plane a pane implies, or null when it implies none.
 *
 * §16.18's chosen behaviour: activating an elevation pane sets the UCS to the
 * plane that pane looks at, so drawing there does what it looks like it does.
 * The entity plane (`plan.md` 4.10a) is what makes that expressible at all — a
 * vertical construction plane had nowhere to store its geometry before it.
 *
 * **Only the ORTHOGRAPHIC panes imply a plane.** An isometric view is not a
 * plane and has no honest answer, so it returns null and leaves the frame alone;
 * silently picking one for it would change what a typed coordinate means for a
 * reason the drafter could not see. The drawing pane implies the WORLD frame,
 * because that is what it is.
 *
 * A pane whose view has been ORBITED away from its preset is no longer that
 * elevation, and the caller is responsible for not asking — this maps the
 * PRESET, not a live camera.
 */
export function ucsForPane(view: PaneView): Ucs | null {
  switch (view) {
    case "drawing":
    case "top":
      return WORLD_UCS;
    // Looking north at the XZ plane: the world turned a quarter about its own X,
    // so in-plane X is world +X and in-plane Y is world +Z. A drafter drawing in
    // the Front pane draws elevations, which is the whole point.
    case "front":
      return rotatedAboutX(WORLD_UCS, Math.PI / 2);
    case "back":
      return rotatedAboutX(rotatedAboutZ(WORLD_UCS, Math.PI), Math.PI / 2);
    // The YZ plane. **Turned about world Z FIRST, then tipped up** — the other
    // order spins the frame about its own normal, which is the elevation's own
    // plane, and leaves an upright view lying on its side. In-plane Y must come
    // out world +Z for every elevation, or a drafter typing `0,10` in one of
    // these panes gets a horizontal line in a vertical plane.
    case "right":
      return rotatedAboutX(rotatedAboutZ(WORLD_UCS, Math.PI / 2), Math.PI / 2);
    case "left":
      return rotatedAboutX(rotatedAboutZ(WORLD_UCS, -Math.PI / 2), Math.PI / 2);
    // Bottom is a plane, but it is the world plane seen from underneath, and
    // setting a frame whose normal points DOWN would mirror everything typed
    // into it. World is the honest answer for the plane it looks at.
    case "bottom":
      return WORLD_UCS;
    default:
      return null;
  }
}
