import { applyTextOverride } from "../scene/dimension";
import { emptyGeometry, type DimGeometry } from "./types";
import type { DimensionEntityFields } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import {
  add,
  dist,
  isZero,
  mid,
  normalize,
  scale,
  sub,
  type Point,
} from "../geometry/vec";

/**
 * §8.13's centre marks and centrelines.
 *
 * Both measure NOTHING — §8.11's leader established that a dimension may, and
 * these are the second and third. Their `text.content` is the empty string, and
 * every consumer already guards on it (`plotGeometry.ts` and `dxf.ts` both write
 * text only `if (g.text.content)`), so nothing downstream needs to learn that
 * some dimensions are silent.
 *
 * ⚠ **These builders are PURE functions of the stored points**, exactly as every
 * other builder is. The work of turning *"this circle"* and *"these two lines"*
 * into points happens at creation and again in `associativity.ts` — putting it
 * here would make a geometry builder reach into the drawing, which is the one
 * thing none of them does.
 */

/**
 * The centre-mark cross — **the one place it is produced** (§8.13).
 *
 * ⚠ `radialGeometry.ts` used to inline this. It is shared now because §8.13
 * says CENTERMARK is *the same mark* a radial dimension generates, and two
 * copies of "the same mark" is how they come to differ by a style field
 * somebody only remembered to read in one of them.
 */
export function centerMarkStrokes(centre: Point, size: number): [Point, Point][] {
  if (!(size > 0)) return [];
  return [
    [
      { x: centre.x - size, y: centre.y },
      { x: centre.x + size, y: centre.y },
    ],
    [
      { x: centre.x, y: centre.y - size },
      { x: centre.x, y: centre.y + size },
    ],
  ];
}

/** An empty, unrotated text — what a dimension that says nothing carries. */
const silentText = (at: Point, style: DimStyle) => ({
  at,
  content: applyTextOverride(undefined, ""),
  height: style.textHeight,
  rotation: 0,
  hAlign: "center" as const,
  vAlign: "middle" as const,
});

/**
 * CENTERMARK: the cross at `vertex`.
 *
 * ⚠ **Null when the style's size is zero**, rather than an entity drawing
 * nothing. §8.13 makes zero mean "no centre mark" everywhere it is read, and a
 * committed entity with no geometry is a thing a drafter can select, move and
 * plot while seeing nothing — the shape of defect this repository calls silently
 * lossy. The COMMAND refuses before committing; this is the same answer one
 * level down, for a style edited to zero after the fact.
 */
export function centerMarkGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  _formatted: string,
): DimGeometry | null {
  const centre = d.vertex ?? d.origin1;
  const strokes = centerMarkStrokes(centre, style.centerMarkSize);
  if (!strokes.length) return null;

  const geometry = emptyGeometry();
  geometry.centerMark.push(...strokes);
  return { ...geometry, measurement: 0, text: silentText(centre, style) };
}

/**
 * CENTERLINE: the single stroke from `origin1` to `origin2`.
 *
 * The endpoints already carry §8.3's overshoot — applied by `centerLineBetween`
 * where the two source lines are known, because the overshoot is measured along
 * the centreline and there is nothing here to measure it against.
 */
export function centerLineGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  _formatted: string,
): DimGeometry | null {
  if (dist(d.origin1, d.origin2) < 1e-9) return null;
  const geometry = emptyGeometry();
  geometry.dimLine.push([{ ...d.origin1 }, { ...d.origin2 }]);
  return {
    ...geometry,
    measurement: 0,
    text: silentText(mid(d.origin1, d.origin2), style),
  };
}

/** A straight span, as both of CENTERLINE's picks resolve to. */
export interface Span {
  readonly a: Point;
  readonly b: Point;
}

/**
 * The centreline between two straight spans (§8.13).
 *
 * **ONE construction for both cases**, which is the section's own rule: parallel
 * spans give the midline and converging ones give the angle bisector, and those
 * are the same formula seen from two distances — the bisector's apex simply
 * recedes to infinity as the spans become parallel. Writing them as two
 * functions is how they would come to disagree about the nearly-parallel case,
 * which is the one that actually occurs in a drawing.
 *
 * ⚠ **Direction is normalised before bisecting.** Two lines drawn in opposite
 * directions describe the same pair of edges, and averaging their raw direction
 * vectors gives the PERPENDICULAR bisector instead — a centreline at right
 * angles to the slot it is meant to run down. Flipping the second span to agree
 * with the first is what stops the answer depending on which way somebody drew.
 */
export function centerLineBetween(p: Span, q: Span, overshoot: number): [Point, Point] | null {
  const u = normalize(sub(p.b, p.a));
  let v = normalize(sub(q.b, q.a));
  if (!u || !v) return null;
  // See above: agree on direction first, or the bisector is the wrong one.
  if (u.x * v.x + u.y * v.y < 0) v = { x: -v.x, y: -v.y };

  const dir = normalize(add(u, v));
  // Anti-parallel spans that did not agree even after flipping: the two
  // directions cancel. That is a degenerate input, not a centreline.
  if (!dir) return null;

  // The centreline passes through the midpoint of the two spans' midpoints. For
  // parallel spans that IS the midline; for converging ones it is a point on the
  // bisector, which with `dir` fixes the line. No apex is computed, so nothing
  // divides by an intersection that may not exist.
  const through = mid(mid(p.a, p.b), mid(q.a, q.b));

  // Long enough to span both features, plus the overshoot at each end (§8.13):
  // a centreline that stops at the feature reads as a third edge.
  const reach = Math.max(dist(p.a, p.b), dist(q.a, q.b), dist(mid(p.a, p.b), mid(q.a, q.b))) / 2;
  const half = reach + Math.max(overshoot, 0);
  if (isZero(half)) return null;
  return [add(through, scale(dir, -half)), add(through, scale(dir, half))];
}
