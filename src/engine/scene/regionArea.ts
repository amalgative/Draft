import {
  bulgeOfArc,
  edgeFromBulge,
  edgeEnd,
  edgeStart,
  type Area,
  type Bulge,
  type Edge,
  type Loop,
} from "@amalgative/geometry-kernel";
import type { PolyVertex } from "./entity";

/**
 * The seam between §5.14's REGION and the geometry kernel's 2D area booleans.
 *
 * ⚠⚠ **THE ONLY PLACE IN DRAFT THAT ASSERTS THE BULGE CONVENTION.** The kernel's
 * `Bulge` is branded `number & { __unit: "tan-quarter-sweep" }`; Draft's
 * `PolyVertex.bulge` is a plain `number` and will stay one — there are **367**
 * sites that build one against **13** for `ProfilePoint`, so branding it here
 * would be the kernel's arithmetic problem arriving in Draft's polyline code.
 *
 * So the cast happens once, in this file, in functions that know what a bulge
 * means. Everywhere else a plain number simply cannot reach that API.
 *
 * ⚠ The marker says `"tan-quarter-sweep"` rather than `"bulge"` deliberately: a
 * `tan(θ/2)` value from anyone who also called theirs a bulge would type-check
 * and be numerically wrong, which is worse than no brand because it reads as
 * verified.
 *
 * ## The four correspondences, each checked against BOTH sides
 *
 * None of these are derivable from the types, and three of the four are wrong in
 * a way that produces plausible geometry rather than an error.
 *
 * 1. **`bulge = tan(sweep / 4)`**, signed, positive running `p1 → p2`
 *    counter-clockwise. Draft: `arc.ts:195`. Kernel: `sweepOf = 4 * atan(b)`.
 *    ⚠ `tan(θ/2)`, `tan(θ/4)` and `θ/2` are all dimensionless and all agree at
 *    zero, so a fixture set of rectangles cannot tell them apart.
 *
 * 2. **The bulge belongs to the segment LEAVING the vertex**, not arriving at
 *    it. Draft: `entity.ts:471`, *"the curvature of the segment FOLLOWING"*.
 *    Kernel says the same. ⚠ An off-by-one here rotates every arc in the loop
 *    by one segment — a closed shape of the right size, made of the right arcs,
 *    in the wrong places.
 *
 * 3. **Closure is implicit.** The last vertex does not repeat the first; the
 *    final segment wraps, and the LAST vertex's bulge describes it. ⚠ Appending
 *    a closing point duplicates a vertex; omitting the wrap silently loses one
 *    edge of every region.
 *
 * 4. **`startAngle` corresponds to `from` only when the bulge is POSITIVE.**
 *    Draft's `bulgeToArc` swaps the ends for a negative bulge so a stored `Arc`
 *    is always counter-clockwise — direction lives on the polyline, not on the
 *    arc. The kernel's `Edge` carries its own traversal direction instead.
 *    ⚠⚠ Found by the geometry-kernel session reading a table of Draft's actual
 *    output against theirs, and confirmed here at `arc.ts:222`. Not two
 *    quantities that differ — the same two that SWAP PLACES under a condition,
 *    which reads as obvious and is wrong half the time.
 */

const ORIGIN_ZERO = { x: 0, y: 0 } as const;

/**
 * A COMMON origin for every operand of one boolean, so the kernel works on small
 * coordinates.
 *
 * ⚠⚠ **Far from the origin the kernel returns silently wrong areas, including
 * ZERO.** Measured, two squares overlapping in a quarter, unioned as drawn
 * against the same pair translated to the origin:
 *
 * | case          | as drawn                | localised |
 * |---------------|-------------------------|-----------|
 * | 1 at 1e6      | correct                 | correct   |
 * | 1e-3 at 1e6   | **0.000** area returned | correct   |
 * | 1e-2 at 1e7   | wrong by 88x            | correct   |
 * | 1 at 1e9      | **0.000** area returned | correct   |
 *
 * A union that returns NO AREA is the worst available outcome: it is not a
 * refusal, and a drafter sees their region vanish.
 *
 * This is not a kernel defect — it is catastrophic cancellation in ordinary
 * double arithmetic, and §16.12's 3D booleans already answer it the same way:
 * *"the result is framed on the FIRST operand ... it is also what keeps the
 * mesh's coordinates small."* A site plan drawn on a survey grid puts every
 * coordinate near 1e6 as a matter of course.
 *
 * ⚠⚠ **EVERY operand of one operation must use the SAME origin.** Localising
 * each to its own bounding box would move them relative to each other, and two
 * regions that overlap would come back as two that do not — a plausible answer
 * to a question nobody asked.
 */
export function originFor(...sets: readonly (readonly (readonly PolyVertex[])[])[]): {
  x: number;
  y: number;
} {
  let x = Infinity;
  let y = Infinity;
  for (const loops of sets) {
    for (const loop of loops) {
      for (const v of loop) {
        if (v.x < x) x = v.x;
        if (v.y < y) y = v.y;
      }
    }
  }
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : { x: 0, y: 0 };
}

/** ⚠ The one cast. See the header. */
const asBulge = (n: number): Bulge => n as Bulge;

/**
 * A modelling tolerance PROPORTIONAL to the geometry, not a fixed constant.
 *
 * ⚠⚠ **A fixed tolerance is silently wrong in a narrow band, and this is
 * measured rather than feared.** Two squares overlapping in a quarter, unioned
 * at a fixed `1e-9`:
 *
 * | side  | result                                        |
 * |-------|-----------------------------------------------|
 * | 1e-7  | correct                                       |
 * | 1e-8  | **WRONG by 43%, and does not refuse**         |
 * | 1e-9  | refuses, `areaLoopNotClosed`                  |
 *
 * At 1e-8 it returns one square's area instead of the union — the two are close
 * enough to the tolerance to be merged, and far enough from it not to trip the
 * closure check. A silently wrong area is the one outcome a drafter cannot
 * detect, and it is the family this whole seam exists to prevent.
 *
 * With the tolerance scaled to the geometry, every size from 1e-12 to 1e6 is
 * correct. **So this is not a kernel defect; it is Draft handing it the wrong
 * question.** A CAD drawing spans microns to kilometres and no single absolute
 * epsilon is right across that.
 *
 * ⚠ Derived from the bounding box's DIAGONAL rather than from a coordinate,
 * because a region far from the origin has large coordinates and a small extent
 * — a tolerance from `max(|x|,|y|)` would be enormous for a 1 mm detail drawn a
 * kilometre out, which is exactly the case that merges two distinct vertices.
 *
 * ⚠⚠ **BUT THE COORDINATE MAGNITUDE SETS A FLOOR, and the first version of this
 * function omitted it and was 100% wrong on a 1e-3 region at x = 1e6.** The
 * comment above was right that the magnitude must not SET the tolerance and
 * wrong to conclude it does not matter. A double carries about sixteen
 * significant digits, so near 1e6 the representable spacing is roughly 2e-10 —
 * and a tolerance of 1.4e-12 asks the kernel to resolve distinctions finer than
 * the coordinates can express. Two points that differ are then indistinguishable
 * whatever the tolerance says.
 *
 * So the floor is `maxAbsCoordinate * 1e-14`: a few dozen ULPs of the largest
 * number in play, which is the smallest difference that survives arithmetic on
 * it. Found by extending the sweep to a small region FAR from the origin, which
 * is an ordinary thing in a site plan and was in none of the fixtures.
 */
export function toleranceFor(loops: readonly (readonly PolyVertex[])[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const loop of loops) {
    for (const v of loop) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  // ⚠ A degenerate or empty set has no extent to scale by. `1e-9` is the floor
  // rather than a divide-by-nothing, and the caller refuses such loops anyway.
  if (!Number.isFinite(diag) || diag <= 0) return 1e-9;
  const far = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY));
  // ⚠ The larger of "fine enough for this shape" and "coarse enough to be
  // representable at these coordinates". Asking for the first alone is what
  // failed a 1 mm detail a kilometre from the origin.
  return Math.max(diag * 1e-9, Number.isFinite(far) ? far * 1e-14 : 0);
}

/**
 * One of Draft's closed loops as a kernel `Loop`.
 *
 * ⚠ `edgeFromBulge` decides line-vs-arc itself, including that a zero bulge is a
 * LINE rather than a degenerate arc — so this does not second-guess it.
 */
function toLoop(
  vs: readonly PolyVertex[],
  tol: number,
  origin: { readonly x: number; readonly y: number },
): Loop | null {
  /**
   * ⚠⚠ **The floor is TWO, and it was three — which put this file at odds with
   * the command that creates the regions it converts.** `regionCommand` says it
   * outright: *"Two vertices can still bound an area — a circle written as two
   * bulged semicircles is exactly that shape — so the floor is 2, not 3."*
   *
   * The comment here said *"fewer than three vertices bounds no area"*, which is
   * true only for straight edges. The consequence was not a wrong number but a
   * dead end: `REGION` accepted a circle drawn as a two-vertex polyline and every
   * boolean on it then refused with `notAnArea` — a region a drafter could make
   * and could never combine.
   *
   * Two vertices with NO bulge really do bound nothing: the loop is a chord out
   * and the same chord back. So the test is on the arcs, not on the count.
   */
  const bulged = vs.some((v) => (v.bulge ?? 0) !== 0);
  if (vs.length < 2 || (vs.length === 2 && !bulged)) return null;
  const edges: Edge[] = [];
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i]!;
    // ⚠ Correspondence 3: the last vertex wraps to the first.
    const b = vs[(i + 1) % vs.length]!;
    // ⚠ Correspondence 2: `a`'s bulge, because it describes the segment LEAVING `a`.
    edges.push(
      edgeFromBulge(
        { x: a.x - origin.x, y: a.y - origin.y },
        { x: b.x - origin.x, y: b.y - origin.y },
        asBulge(a.bulge ?? 0),
        tol,
      ),
    );
  }
  return { edges };
}

/**
 * A `RegionEntity`'s loops as a kernel `Area`.
 *
 * ⚠ Outer boundary first, then holes — by POSITION in the array, which is what
 * `RegionEntity` documents. Not by winding and not by a flag, so a caller that
 * reorders them changes the shape.
 */
/**
 * A loop traversed the other way round, arcs included.
 *
 * ⚠⚠ **A bulge belongs to the segment LEAVING its vertex**, so reversing is not
 * `[...loop].reverse()`. The first vertex stays put and the rest run backwards —
 * `u[k] = v[(n - k) % n]` — and each vertex takes the NEGATED bulge of the
 * original segment now being travelled backwards, `−b[(n - k - 1) % n]`.
 * Reversing the array alone keeps every bulge on the wrong edge and flips none
 * of them, which turns every arc inside out while leaving the vertices right.
 */
export function reverseLoop(loop: readonly PolyVertex[]): PolyVertex[] {
  const n = loop.length;
  const out: PolyVertex[] = [];
  for (let k = 0; k < n; k++) {
    const v = loop[(n - k) % n]!;
    const b = loop[(((n - k - 1) % n) + n) % n]!.bulge ?? 0;
    out.push({ x: v.x, y: v.y, bulge: -b });
  }
  return out;
}

/**
 * §5.14's loops in the winding the KERNEL requires: outer CCW, holes CW.
 *
 * ⚠⚠⚠ **Without this, a region a drafter drew CLOCKWISE could not be combined
 * whenever the operation had real work to do.** The kernel expects an outer loop
 * wound counter-clockwise and its holes clockwise, and Draft's entity promises
 * neither. Measured, one 20x20 square unioned with another placed six ways:
 *
 *     B position          A wound CCW    A wound CW
 *     inside                  ok            ok
 *     disjoint                ok            ok
 *     containing A            ok            ok
 *     overlapping (10,10)     ok          REFUSED
 *     overlapping (5,5)       ok          REFUSED
 *     edge-touching           ok          REFUSED
 *
 * ⚠⚠ **The refusal is not universal, and reading it as universal was this
 * comment's first version.** A clockwise region combines happily while the
 * operands are nested or apart — cases where the answer is one operand or both —
 * and fails exactly where the boundaries genuinely cross, which is the case a
 * drafter reaches for a boolean to resolve. Sweeping the operand's POSITION is
 * what showed it; a single placement gave a flat "clockwise is refused", which
 * is both too strong and less alarming than the truth.
 *
 * Driven through `REGION` itself: a closed polyline drawn anticlockwise becomes a
 * region that unions, and the SAME square drawn clockwise becomes one that is
 * refused — with `regionBoolean.refuse.kernel`, naming no cause. Nothing on
 * screen tells a drafter which way round they drew a PLINE, or offers to change
 * it, while the region renders, snaps, grips, plots and measures perfectly.
 *
 * ⚠ **Normalised here rather than refused, which is the PM's ruling and the
 * right one:** Draft accepts either winding everywhere else — `regionNetArea`
 * takes hole areas by MAGNITUDE precisely so *"the answer does not depend on a
 * convention nobody declared"*, and rendering, hatching, gripping and DXF all
 * work — so a boolean refusing what every other operation accepts is Draft
 * contradicting itself about one object. A refusal is only worth giving when the
 * drafter can act on it, and here there is nothing to act on.
 *
 * ⚠ The difference belongs at THIS seam: the kernel has a convention, Draft's
 * entity does not, and an adapter is exactly the thing that reconciles them.
 */
const orient = (loop: readonly PolyVertex[], wantPositive: boolean): readonly PolyVertex[] => {
  const a = exactLoopArea(loop);
  // ⚠ Zero area has no direction to correct — a degenerate loop is left as it is
  // and refused downstream by `toLoop`, which is the function that can say why.
  if (a === 0) return loop;
  return a > 0 === wantPositive ? loop : reverseLoop(loop);
};

/**
 * A region's loops in the winding the kernel's booleans require.
 *
 * ⚠⚠ **Applied HERE and not inside `toKernelArea`, and a test failure is what
 * moved it.** `toKernelArea` is also the instrument `regionArea.test.ts` uses to
 * verify the BULGE CONVENTION — it sweeps twenty-two bulges and asserts the
 * kernel loop's SIGNED area is `100 + segmentArea(b)`, which for a strongly
 * negative bulge is itself negative. Normalising inside the converter flipped
 * those signs and broke three of those tests: a converter that quietly reorients
 * cannot be used to check an orientation. So `toKernelArea` stays faithful and
 * the kernel's convention is applied where the kernel is actually called.
 */
export const orientedForKernel = (
  loops: readonly (readonly PolyVertex[])[],
): readonly (readonly PolyVertex[])[] =>
  loops.map((l, i) => orient(l, i === 0));

export function toKernelArea(
  loops: readonly (readonly PolyVertex[])[],
  tol = 1e-9,
  origin: { readonly x: number; readonly y: number } = ORIGIN_ZERO,
): Area | null {
  if (!loops.length) return null;
  const outer = toLoop(loops[0]!, tol, origin);
  if (!outer) return null;
  const holes: Loop[] = [];
  for (const h of loops.slice(1)) {
    const loop = toLoop(h, tol, origin);
    // ⚠ A hole that cannot be built is dropped rather than silently turning the
    // region solid: a null here means the loop bounds no area at all — too few
    // vertices, or two with no arc between them — so there was no hole to lose.
    if (loop) holes.push(loop);
  }
  return { outer, holes };
}

/** One kernel `Loop` back to Draft's vertices. */
function fromLoop(loop: Loop): PolyVertex[] {
  return loop.edges.map((e) => {
    const p = edgeStart(e);
    if (e.kind === "line") return { x: p.x, y: p.y, bulge: 0 };
    /**
     * ⚠⚠ **`ccw` comes from the SIGN of the sweep, not from comparing angles.**
     * The kernel's arc is *"signed: counter-clockwise is increasing, and the
     * sign carries the direction"*, so `to > from` IS the direction — including
     * for a reflex arc, where the two angles alone would suggest the short way
     * round. Reading it as `atan2` values and comparing them would be right for
     * gentle arcs and wrong past a half turn, which is correspondence 1's trap
     * wearing correspondence 4's clothes.
     */
    return { x: p.x, y: p.y, bulge: bulgeOfArc(e.centre, p, edgeEnd(e), e.to > e.from) };
  });
}

/**
 * A kernel `Area` back to a `RegionEntity`'s loops — outer first, then holes.
 *
 * ⚠ An `Area` whose outer loop has no edges yields no loops at all rather than
 * one empty loop. A region holding `loops: []` would render as nothing while
 * still existing, selectable and empty; the caller deletes it instead.
 */
export function fromKernelArea(
  area: Area,
  origin: { readonly x: number; readonly y: number } = ORIGIN_ZERO,
): PolyVertex[][] {
  if (!area.outer.edges.length) return [];
  const back = (l: PolyVertex[]): PolyVertex[] =>
    l.map((v) => ({ ...v, x: v.x + origin.x, y: v.y + origin.y }));
  return [
    back(fromLoop(area.outer)),
    ...area.holes.map(fromLoop).filter((l) => l.length > 0).map(back),
  ];
}

/**
 * The signed area a loop encloses, EXACTLY, with its arcs.
 *
 * ⚠⚠ **Not a shoelace, and not a tessellation.** A shoelace over the vertices
 * measures the polygon through them and loses every bulge; tessellating first is
 * accurate only to the tolerance it was tessellated at. Both are wrong in the
 * same direction for the same reason — a circle written as two bulged
 * semicircles has a polygon area of ZERO.
 *
 * Each edge contributes its chord's shoelace term plus, when it is an arc, the
 * circular segment between chord and arc:
 *
 *     theta = 4 * atan(bulge)          the signed sweep
 *     r     = chord / (2 * sin(theta/2))
 *     A_seg = r^2 * (theta - sin theta) / 2
 *
 * `theta` carries the bulge's sign, so a segment bulging outward adds and one
 * bulging inward subtracts, with no special case per quadrant. Checked against
 * the closed form: a circle as two `bulge = 1` semicircles on a chord of 10
 * gives 78.5398, which is pi * 5^2.
 *
 * ⚠ The sign follows the winding — positive counter-clockwise — because callers
 * need to tell an outer boundary from a hole, and `Math.abs` at the wrong moment
 * is how a region's holes stop being subtracted.
 */
export function exactLoopArea(loop: readonly PolyVertex[]): number {
  const n = loop.length;
  if (n < 2) return 0;
  /**
   * ⚠⚠ **Measured about the loop's OWN first point, not about the origin.**
   *
   * The shoelace multiplies two coordinates together: on a survey grid at 1e6
   * those products are ~1e12, and for a shape a metre across the answer is the
   * difference between two nearly equal huge numbers, so it cancels away. **This
   * function was written about the origin first**, which is the same defect that
   * was found in EIGHT of Draft's area accumulators — including the ones behind
   * AREA and MASSPROP — and that made a union of two squares a kilometre out
   * return zero. The kernel's own `loopArea` carries the identical note; reading
   * it is what caught this before it had a test.
   */
  const ox = loop[0]!.x;
  const oy = loop[0]!.y;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = loop[i]!;
    const w = loop[(i + 1) % n]!;
    const a = { x: v.x - ox, y: v.y - oy, bulge: v.bulge };
    const b = { x: w.x - ox, y: w.y - oy };
    // The chord's contribution to twice the polygon area.
    total += (a.x * b.y - b.x * a.y) / 2;
    const bulge = a.bulge ?? 0;
    if (bulge === 0) continue;
    const theta = 4 * Math.atan(bulge);
    const half = Math.sin(theta / 2);
    if (half === 0) continue;
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (chord === 0) continue;
    const r = chord / (2 * half);
    total += (r * r * (theta - Math.sin(theta))) / 2;
  }
  return total;
}

/**
 * The NET area of one region — its outer loop less its holes.
 *
 * ⚠⚠ **This summed SIGNED areas, and a comment here claimed that was what made
 * it safe.** The claim was exactly backwards. Draft's model is `loops[0]` outer
 * and the rest holes, so a hole wound the SAME way as its outer boundary adds
 * instead of subtracting: measured at **436 for a 20×20 square with a 6×6 hole**,
 * where the answer is 364. The comment said signed summing prevented that; signed
 * summing is what caused it, and I had rejected "first minus the rest" in the
 * same sentence — which is the correct rule for this model.
 *
 * ⚠ The kernel's booleans do NOT produce co-wound holes — a subtract comes back
 * outer +400, hole −36, net 364 — so nothing in Draft reaches this today. It is
 * fixed anyway, because the winding is not this function's to assume: the
 * geometry-kernel session found the mirror of it on its own side, where one
 * rarely-taken branch imposed a hole-winding convention **no other part of either
 * system knew about**, and Draft's adapter deliberately preserves whatever
 * winding a drafter's region carries.
 *
 * Magnitudes, so the answer does not depend on a convention nobody declared.
 */
export const regionNetArea = (loops: readonly (readonly PolyVertex[])[]): number => {
  if (!loops.length) return 0;
  const outer = Math.abs(exactLoopArea(loops[0]!));
  return loops.slice(1).reduce((n, l) => n - Math.abs(exactLoopArea(l)), outer);
};

/**
 * The total length of a region's BOUNDARY — every loop, holes included.
 *
 * ⚠ **Holes count.** A region's perimeter is the length of everything that
 * bounds it, and the edge of a hole bounds it exactly as the outer loop does: a
 * plate with a bore has more edge than a plate without one, which is the number
 * a fabricator cuts. The area subtracts a hole and the perimeter adds it, and
 * they are not inconsistent for being opposite — they measure different things.
 *
 * ⚠⚠ **Exact, not tessellated.** An arc span contributes `|r · Δθ|`, which is
 * the same reason `exactLoopArea` above exists: `AREA` reached a circle through
 * `loopOf` at a display tolerance and reported **302.39 for a shape whose area is
 * 314.16**, with "a perimeter to match". A closed form is not merely more
 * accurate here, it is free.
 */
export const regionPerimeter = (loops: readonly (readonly PolyVertex[])[]): number => {
  let total = 0;
  for (const loop of loops) {
    const n = loop.length;
    if (n < 2) continue;
    for (let i = 0; i < n; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % n]!;
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      const bulge = a.bulge ?? 0;
      if (bulge === 0) {
        total += chord;
        continue;
      }
      // theta = 4·atan(bulge); the chord subtends it, so r = chord / (2·sin(θ/2))
      // and the arc is |r·θ|. Straight through, with no tessellation anywhere.
      const theta = 4 * Math.atan(bulge);
      const half = Math.sin(theta / 2);
      if (half === 0) {
        total += chord;
        continue;
      }
      total += Math.abs((chord / (2 * half)) * theta);
    }
  }
  return total;
};
