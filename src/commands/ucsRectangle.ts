import type { Point } from "../engine/geometry/vec";
import type { Ucs } from "../engine/scene/ucs";

/**
 * The rectangle two opposite corners span, squared to the CURRENT UCS's axes —
 * for RECTANGLE, BOX and WEDGE (spec.md §16.3: the UCS sets "the axes Ortho
 * locks to", and a rectangle drawn in a frame is a rectangle in that frame).
 *
 * The corners a command receives are CONSTRUCTION-PLANE coordinates (`fromUcs`
 * has already been applied), and the plane's own axes are not the UCS's once
 * the UCS is turned within its plane. Reading `other.x - first.x` there as the
 * length squared the rectangle to the PLANE: on a UCS turned 30° in plan, BOX
 * `1,2` `5,4` made a 4.3 × 4.1 box set square to the world — volume 27.59
 * where 24 was typed (measured, fix/066-extrude-tilted).
 *
 * `along` and `across` are SIGNED, along the UCS's X and Y from `a`, and
 * `bearing` is the UCS X's direction in the plane — the `rotation` a solid built
 * on these corners takes.
 *
 * ⚠ On a UCS with no in-plane angle — the World UCS and every frame only moved
 * or tilted — this is the arithmetic that was always done, to the bit: the
 * corners are the two picks' own ordinates and the sides are their differences,
 * not a rotation by zero that could round them.
 */
export function ucsRectangle(
  u: Ucs,
  a: Point,
  b: Point,
): { along: number; across: number; bearing: number; corners: [Point, Point, Point, Point] } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (u.angle === 0) {
    return {
      along: dx,
      across: dy,
      bearing: 0,
      corners: [{ ...a }, { x: b.x, y: a.y }, { ...b }, { x: a.x, y: b.y }],
    };
  }
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  // The diagonal read in the UCS's axes: X is (c, s) in the plane, Y is (-s, c).
  const along = dx * c + dy * s;
  const across = -dx * s + dy * c;
  return {
    along,
    across,
    bearing: u.angle,
    corners: [
      { ...a },
      { x: a.x + along * c, y: a.y + along * s },
      { ...b },
      { x: a.x - across * s, y: a.y + across * c },
    ],
  };
}

/**
 * The point `along` the UCS's X and `across` its Y from `a`, in the
 * construction plane — `ucsRectangle`'s inverse, for BOX's **Cube** and
 * **Length**, whose sides are TYPED along the UCS's axes rather than read off a
 * second corner (spec.md §16.10).
 *
 * ⚠ On a UCS with no in-plane angle this is the plain sum, to the bit, as
 * `ucsRectangle` is the plain difference there.
 */
export function ucsOffset(u: Ucs, a: Point, along: number, across: number): Point {
  if (u.angle === 0) return { x: a.x + along, y: a.y + across };
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  return { x: a.x + along * c - across * s, y: a.y + along * s + across * c };
}

/**
 * `f` applied in the UCS's axes: the points turned into them, `f`, and the
 * answer turned back — for a rectangle helper written for the plane's axes
 * (REVCLOUD's `rectanglePath`, which orders its corners by min and max).
 *
 * A turn about the plane's origin and not a full `toUcs`, because a rectangle's
 * shape does not depend on where the origin is. ⚠ The identity, untouched, on a
 * UCS with no in-plane angle.
 */
export function inUcsAxes(u: Ucs, pts: readonly Point[], f: (pts: Point[]) => Point[]): Point[] {
  if (u.angle === 0) return f([...pts]);
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  const into = pts.map((q) => ({ x: q.x * c + q.y * s, y: -q.x * s + q.y * c }));
  return f(into).map((q) => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c }));
}
