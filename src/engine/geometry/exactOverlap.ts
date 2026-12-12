import type { Point } from "./vec";

/** Is `p` within `tol` of the entity — the PICKER's answer, not a geometric one. */
export type HitAt = (p: Point, tol: number) => boolean;

/**
 * **Do two entities EXACTLY OVERLAP under the cursor?** — the test §3.2's
 * selection cycling steps by.
 *
 * spec.md §3.2: *"repeated clicks at the same spot cycle through exactly
 * overlapping entities"*. The ruling (2026-10-07): cycling steps ONLY
 * through objects that exactly overlap, as other CAD programs do, and a repeat click
 * near a crossing keeps the object clicked. Until then the pane cycled through
 * anything within the 5 px pickbox, so a second click on a selected line near
 * where another crossed it selected the OTHER line.
 *
 * ## The definition, and why this one
 *
 * **One of them lies on the other throughout the pickbox round the click**:
 * every place near the cursor where `a` is drawn, `b` is drawn too (or the
 * other way round), to within a pixel.
 *
 * The reason is what cycling is FOR. An object a drafter can reach by moving
 * the cursor a few pixels does not need cycling, and offering it anyway is the
 * complaint of something selected that the drafter did not intend. An object that is covered by
 * another everywhere near the cursor cannot be reached by clicking there at
 * all, and cycling is the only way. So the test asks exactly that, and it
 * decides the three shapes the PM named:
 * - **Duplicates** (an import's double lines) cover each other: cycle.
 * - **Crossing lines** separate a few pixels from the crossing: no cycle, at
 *   any angle wider than about `asin(pixel / pickbox)` — 11° at today's 1 px
 *   and 5 px, where the two strokes are within a pixel of each other across
 *   the whole pickbox and are, to the eye, one stroke there.
 * - **A partial collinear overlap** cycles INSIDE the shared span, and only
 *   there. Outside it only one of them is under the cursor anyway. At either
 *   end of the shared span the one that ENDS there still lies on the other, so
 *   the shorter is reachable right up to its end — which is what "one entity
 *   lying entirely on another" has to mean to be useful.
 * - ⚠ **A line TANGENT to a large curve** cycles at the tangent point, by the
 *   same arithmetic as the shallow crossing: a radius-20 px circle leaves its
 *   tangent by 0.6 px across a 5 px pickbox, so there the two are one stroke.
 *   Pinned in `exactOverlap.test.ts` rather than left to be discovered.
 *
 * ⚠ **ONE-WAY, deliberately, not "the two look identical".** A symmetric test
 * would refuse a short line lying on a long one whenever the click is within a
 * pickbox of the short one's end, and a POINT sitting on a line always — and
 * both of those are exactly the objects that only cycling can reach.
 *
 * ⚠ **Through the PICK's own hit test**, sampled on a pixel grid, rather than
 * by comparing geometry: the question is "would a click there find it", and a
 * second answer to that question — a geometric overlap test per entity pair —
 * would disagree with the picker for blocks, arrays, text, hatches and every
 * annotative size. So a line drawn over a hatch's fill cycles with it (the fill
 * picks everywhere inside, so the line is covered), and a line crossing a
 * circle's interior does not (a circle picks by its perimeter).
 *
 * @param a Hit test for the first entity, as the picker answers it.
 * @param b The same for the second.
 * @param at The click, in world units.
 * @param radius The pickbox, in world units — the neighbourhood that is "under
 *   the cursor".
 * @param pixel One pixel in world units: the grid step, the hit tolerance, and
 *   half the slack allowed between the two.
 */
export function overlapsExactlyAt(
  a: HitAt,
  b: HitAt,
  at: Point,
  radius: number,
  pixel: number,
): boolean {
  if (!(pixel > 0) || !(radius > 0)) return false;
  return liesOn(a, b, at, radius, pixel) || liesOn(b, a, at, radius, pixel);
}

/**
 * Does `a`, everywhere it is drawn within `radius` of `at`, have `b` drawn
 * there too?
 *
 * ⚠ `b` gets TWICE the tolerance `a` was found with. Without the slack a
 * duplicate imported a billionth of a unit off — which is what a DWG round trip
 * produces — would fail on whichever probe sat exactly on `a`'s band edge, and
 * "exactly" would mean "bit-identical".
 *
 * ⚠ False when `a` is not near the click at all: nothing lies on anything
 * vacuously, or an entity a whole pickbox away would "lie on" every other.
 */
function liesOn(a: HitAt, b: HitAt, at: Point, radius: number, pixel: number): boolean {
  const n = Math.ceil(radius / pixel);
  let seen = false;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const dx = i * pixel;
      const dy = j * pixel;
      if (Math.hypot(dx, dy) > radius) continue;
      const p = { x: at.x + dx, y: at.y + dy };
      if (!a(p, pixel)) continue;
      seen = true;
      if (!b(p, 2 * pixel)) return false;
    }
  }
  return seen;
}
