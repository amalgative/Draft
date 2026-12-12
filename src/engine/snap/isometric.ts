import type { StringKey } from "../../i18n/catalog";
import { t } from "../../i18n/t";
import type { Point } from "../geometry/vec";

/**
 * ISOMETRIC drafting (spec.md §2.3).
 *
 * §2.3's remaining [OPEN]: "a grid on three axes at 30° rather than a square one
 * turned, which is a different lattice and not a frame". That sentence is the
 * whole design — a rotated grid is the UCS and needs nothing here, while this is
 * a genuinely different lattice, so it lives in its own module rather than as a
 * flag inside the square one.
 *
 * ⚠ **NOT §16.4's "isometric VIEW", and the two share only a word.** Those are 3D
 * camera directions — SW, SE, NE, NW — that look at real geometry from a corner.
 * This is a 2D drafting aid: the drawing stays flat, and the lattice fakes the
 * look of three dimensions so a drafter can draw a pictorial by hand. A drawing
 * made on this grid is not 3D and Draft does not pretend it is.
 *
 * **The lattice.** Two basis vectors at 30° and 150°:
 *
 *     u = s·(cos 30°,  sin 30°)      v = s·(cos 150°, sin 150°)
 *
 * ⚠ **The VERTICAL is not a third basis vector, it is `u + v`** — which is why
 * three families of lines can be drawn through one lattice of points, and why the
 * grid looks like isometric paper rather than like two overlaid rhombic grids
 * that miss each other. Getting that wrong produces a grid whose vertical lines
 * pass between the snap points instead of through them.
 */

export type Isoplane = "left" | "top" | "right";

/**
 * An isoplane's DISPLAY name — the identity/display split, again.
 *
 * ⚠⚠ The token is what `settings.json` stores and what `PLANES` in
 * `isoplaneCommand` resolves a typed `L`/`TOP`/`R` to, so it stays canonical.
 * Two surfaces were capitalising it for DISPLAY instead — `ISOPLANE`'s echo
 * built *"Isoplane Left"* by hand, and `StatusBar`'s tooltip substituted the
 * raw token, so a French drafter read *"isoplan left"*. `snapLabel` in
 * `snap.ts` is the same shape and this sits beside it deliberately.
 *
 * ⚠ An explicit map, not `` t(`isoplane.name.${p}`) `` — a templated key is
 * invisible to the orphan sweep (`booleanCommands.ts`).
 */
const ISOPLANE_NAME: Record<Isoplane, StringKey> = {
  left: "isoplane.name.left",
  top: "isoplane.name.top",
  right: "isoplane.name.right",
};

export const isoplaneName = (plane: Isoplane): string => t(ISOPLANE_NAME[plane]);

const DEG30 = Math.PI / 6;

/** The lattice's two basis directions, unit length. */
export const ISO_U: Point = { x: Math.cos(DEG30), y: Math.sin(DEG30) };
export const ISO_V: Point = { x: -Math.cos(DEG30), y: Math.sin(DEG30) };

/**
 * The two axes a given isoplane is drawn on (spec.md §2.3, §2.4).
 *
 * The names are the conventional ones and they describe the FACE of a cube a drafter is
 * working on, which is why "top" is the pair that has no vertical in it: the top
 * face of a cube in isometric is a rhombus of the two 30° axes, and the left and
 * right faces each pair one of them with the vertical.
 */
export function isoAxes(plane: Isoplane): [Point, Point] {
  const vertical: Point = { x: 0, y: 1 };
  switch (plane) {
    case "left":
      return [ISO_V, vertical];
    case "right":
      return [ISO_U, vertical];
    case "top":
      return [ISO_U, ISO_V];
  }
}

/** Left → Top → Right → Left, which is the order F5 cycles them in. */
export const nextIsoplane = (plane: Isoplane): Isoplane =>
  plane === "left" ? "top" : plane === "top" ? "right" : "left";

/**
 * Round a point onto the isometric lattice (spec.md §2.3's snap half).
 *
 * Solved rather than searched: the point is expressed in the lattice's own basis,
 * both coordinates are rounded, and the result is converted back. That is one
 * 2×2 inverse and it is exact — the alternative, testing nearby candidates, has
 * to decide how many are "nearby" and gets the answer wrong at the edges.
 *
 * ⚠ **This is NOT `roundTo` on each axis with a rotation round it.** A rotated
 * SQUARE lattice is what the UCS already gives (§16.3); this lattice is RHOMBIC,
 * its two axes are 120° apart, and rounding in a non-orthogonal basis is what
 * makes the nearest lattice point the nearest one.
 */
export function snapIsometric(p: Point, spacing: number): Point {
  if (!(spacing > 0)) return p;
  const ux = ISO_U.x * spacing;
  const uy = ISO_U.y * spacing;
  const vx = ISO_V.x * spacing;
  const vy = ISO_V.y * spacing;
  // p = i·u + j·v, solved by inverting [u v].
  const det = ux * vy - uy * vx;
  if (det === 0) return p;
  const i = Math.round((p.x * vy - p.y * vx) / det);
  const j = Math.round((ux * p.y - uy * p.x) / det);
  return { x: i * ux + j * vx, y: i * uy + j * vy };
}

/**
 * Ortho, on an isometric grid: lock to whichever of the isoplane's two axes the
 * cursor is closer to (spec.md §2.4, §2.3).
 *
 * §2.4's dominant-axis rule, in the plane's own axes rather than in X and Y —
 * which is the same reading §16.6 gave it for three dimensions: "the axis the
 * user is visibly dragging along is the one that wins". The point lands on the
 * chosen axis at its PROJECTION, so the cursor slides along the lock rather than
 * jumping to a fixed distance.
 */
export function applyIsoOrtho(
  base: Point,
  cursor: Point,
  plane: Isoplane,
): { point: Point; angle: number } {
  const dx = cursor.x - base.x;
  const dy = cursor.y - base.y;
  const [a, b] = isoAxes(plane);
  const alongA = dx * a.x + dy * a.y;
  const alongB = dx * b.x + dy * b.y;
  const [axis, along] =
    Math.abs(alongA) >= Math.abs(alongB) ? [a, alongA] : [b, alongB];
  return {
    point: { x: base.x + axis.x * along, y: base.y + axis.y * along },
    // ⚠ The angle reported is the direction actually TRAVELLED, which is the
    // axis reversed when the drag runs backwards along it. A tracking vector
    // drawn at the axis's own bearing would point away from the cursor for half
    // of every drag.
    angle: Math.atan2(axis.y * Math.sign(along || 1), axis.x * Math.sign(along || 1)),
  };
}
