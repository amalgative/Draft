import type { Point3 } from "../geometry/plane";
import type { Point } from "../geometry/vec";
import { solidFacesOf, type RegionEntity, type SolidEntity } from "./entity";
import { regionNetArea, regionPerimeter } from "./regionArea";
import { geometricCentreOf } from "../geometry/centroid";

/**
 * §6.12's MASSPROP — what a §16.9 solid physically is.
 *
 * **Its own module rather than a body inside the command**, for the reason
 * `region.ts` states about itself: a number a drafter reads and a number a test
 * asserts must not be able to disagree. Volume is the strongest single check
 * available on a mesh — one figure says the body CLOSES, that every normal points
 * outward, and that it is the size its inputs claim — so it is worth having
 * exactly one of.
 *
 * ⚠⚠ **`loft.test.ts` keeps its own copy of the volume integral ON PURPOSE, and
 * it must stay.** That copy is an ORACLE for `solidFaces`: it exists to catch a
 * face set that is wrong. If it called this function, the thing under test would
 * be measuring itself and a mis-wound face would agree with its own error. Two
 * implementations here is not duplication to be tidied away — it is the
 * independent-implementation check this project has used before, and deleting it
 * would silently retire a real guard.
 *
 * **Everything is computed from `solidFacesOf`**, never from `solidFaces`, so a
 * TILTED body is measured where it actually is. Volume and surface area happen
 * to be rotation-invariant; the centroid and the bounding box are not, and a
 * consumer that reached past the tilt would report a leaning cylinder's centroid
 * at the position it would have had standing up.
 */
export interface MassProperties {
  /** Enclosed volume, in cubic drawing units. */
  readonly volume: number;
  /** Total area of every face, in square drawing units. */
  readonly surfaceArea: number;
  /** The centre of volume, in world coordinates. */
  readonly centroid: Point3;
  /** The world axis-aligned bounding box. */
  readonly min: Point3;
  readonly max: Point3;
  /** How many solids were measured. */
  readonly count: number;
}

/**
 * The volume below which a body has no meaningful centre of volume.
 *
 * Not a tuned tolerance: it is the point at which dividing by the volume stops
 * being arithmetic and starts being noise. A zero-height extrusion is the case
 * that reaches it, and it is a real thing a drafter can make.
 */
const DEGENERATE = 1e-12;

/**
 * The fraction of its own bounding box below which a body has no usable volume.
 *
 * ⚠ A flat plate is zero and a solid body is a good fraction of its box, so the
 * two are separated by many orders of magnitude and the exact figure is not
 * delicate. What the tests establish: a plate falls below it and a 5e-5 cube does
 * not. They do not distinguish `1e-9` from `1e-6`, and that is a judgement.
 */
const NEGLIGIBLE_FRACTION = 1e-9;

/**
 * Is this volume negligible *for a body of this size*?
 *
 * ⚠⚠ **`DEGENERATE` alone is an absolute volume, and Draft stores unitless
 * drawing units.** The note above is right that a zero-height extrusion is the
 * case it exists for, and wrong that it is "not a tuned tolerance" — anything
 * compared against a quantity rather than a ratio is one, and carries whatever
 * unit `$INSUNITS` gives it.
 *
 * Measured before this was relative: a 5e-5 box beside a tenth-scale one 100
 * units away reported its centroid at **x = 50**, midway between them, rather
 * than essentially on the larger. A plain mean where a volume-weighted answer
 * was available — from `MASSPROP`, whose whole output is numbers a drafter
 * writes down.
 *
 * ⚠ Scaled by the BOUNDING BOX, which is the only extent to hand and is exactly
 * the right one. A flat plate has a real box and no volume, so the fallback still
 * fires for the case it was written for; a tiny solid body has a volume
 * comparable to its box and keeps its weighting. **An absolute figure cannot tell
 * those two apart**, which is why it caught the second.
 */
function negligibleVolume(
  volume: number,
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
): boolean {
  const extent =
    Math.abs(max.x - min.x) * Math.abs(max.y - min.y) * Math.abs(max.z - min.z);
  /**
   * ⚠ A RATIO, with no absolute floor above it. Taking `max(DEGENERATE, extent *
   * DEGENERATE)` was the first attempt and it changed nothing: the box around two
   * separated bodies is mostly empty space, so `extent * 1e-12` came out far
   * below `1e-12` and the floor went on deciding. **A floor under a relative test
   * is the absolute test wearing a ratio's clothes.**
   *
   * `extent` of zero means there is no body to weight — a single point, or
   * nothing measured — so the volume is zero as well and either answer is the
   * same answer.
   */
  if (!(extent > 0) || !Number.isFinite(extent)) return Math.abs(volume) < DEGENERATE;
  /**
   * ⚠ **What the tests pin, and a survivor that is a fact rather than a gap.**
   * Replacing this line with `return false` passes every test — because a flat
   * body is caught by the `extent > 0` guard above, not here: a 10 x 10 x 0 box
   * has an extent of ZERO, so the real degenerate case never reaches the ratio.
   *
   * For a box, volume EQUALS extent, so a box can never be negligible by ratio.
   * This line exists for a closed mesh whose volume cancels toward zero while its
   * bounding box does not — which Draft can produce from a boolean but has no
   * fixture for. Recorded as reachable-in-principle and untested, rather than
   * left to read as covered.
   */
  return Math.abs(volume) < extent * NEGLIGIBLE_FRACTION;
}

/**
 * Measure one solid.
 *
 * The volume and the centroid come from the divergence theorem over a triangle
 * fan of each face, taking the origin as the apex of every tetrahedron: the
 * signed contributions of the faces facing away cancel the ones facing towards,
 * which is why the answer does not depend on where the origin happens to be.
 *
 * ⚠ **The volume is returned ABSOLUTE.** The sign is a fact about winding rather
 * than about the body, and a drafter asking how big a thing is has no use for a
 * negative answer. Winding is guarded where it is established (§16.10's outward
 * rule) rather than re-litigated here — this is a measuring command, not a mesh
 * validator, and saying so is better than half-doing it.
 */
export function solidMassProperties(solid: SolidEntity, tolerance?: number): MassProperties {
  const faces = solidFacesOf(solid, tolerance);

  let v6 = 0;
  let area = 0;
  const cAcc = { x: 0, y: 0, z: 0 };
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };

  /**
   * ⚠⚠ **The integral is taken about the SOLID'S OWN FIRST VERTEX, and without
   * that a box of volume 8 measures 2.67e9 at a coordinate of 1e9.**
   *
   * The tetrahedron term multiplies three coordinates together, so at 1e9 the
   * products are ~1e27 while the body's contribution is ~1e0 — eighteen orders of
   * magnitude below the noise, and a double has sixteen digits. The whole answer
   * is round-off.
   *
   * Volume and surface area are translation-invariant, so nothing is owed back
   * for them; the centroid is not, and has the origin added at the end. `min` and
   * `max` are comparisons rather than arithmetic and lose nothing, so they stay
   * in world coordinates.
   *
   * ⚠ A drawing in MILLIMETRES on a state-plane grid reaches 1e9 without anything
   * unusual happening. Found by sweeping the class after the geometry-kernel
   * session hit it in their extrusion fillet and asked whether `loopArea` was the
   * only instance in Draft. It was not: six accumulators share this shape and
   * this is the one that reaches MASSPROP.
   */
  const o = faces[0]?.[0] ?? { x: 0, y: 0, z: 0 };

  for (const f of faces) {
    for (const p of f) {
      if (p.x < min.x) min.x = p.x;
      if (p.y < min.y) min.y = p.y;
      if (p.z < min.z) min.z = p.z;
      if (p.x > max.x) max.x = p.x;
      if (p.y > max.y) max.y = p.y;
      if (p.z > max.z) max.z = p.z;
    }
    for (let i = 1; i + 1 < f.length; i++) {
      // ⚠ All three localised together, and to the SAME point across every face
      // — a per-face origin would move the faces relative to one another and the
      // solid would no longer close.
      const a = { x: f[0].x - o.x, y: f[0].y - o.y, z: f[0].z - o.z };
      const b = { x: f[i].x - o.x, y: f[i].y - o.y, z: f[i].z - o.z };
      const c = { x: f[i + 1].x - o.x, y: f[i + 1].y - o.y, z: f[i + 1].z - o.z };

      // Six times the signed volume of the tetrahedron (origin, a, b, c).
      const d =
        a.x * (b.y * c.z - b.z * c.y) -
        a.y * (b.x * c.z - b.z * c.x) +
        a.z * (b.x * c.y - b.y * c.x);
      v6 += d;

      // The tetrahedron's own centroid is the mean of its four vertices, and the
      // fourth is the origin, so it contributes nothing to the sum.
      cAcc.x += d * (a.x + b.x + c.x);
      cAcc.y += d * (a.y + b.y + c.y);
      cAcc.z += d * (a.z + b.z + c.z);

      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const wx = c.x - a.x;
      const wy = c.y - a.y;
      const wz = c.z - a.z;
      area +=
        Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    }
  }

  const volume = v6 / 6;
  const bboxCentre = {
    x: (min.x + max.x) / 2,
    y: (min.y + max.y) / 2,
    z: (min.z + max.z) / 2,
  };
  // The 1/4 from the tetrahedron centroid and the 1/6 from its volume, against a
  // sum already carrying the 6 — so the accumulator divides by 4 and by v6.
  // ⚠ The origin restored: the accumulator worked in local coordinates, and a
  // centroid is a POSITION rather than a measure, so it is the one result that
  // owes the translation back.
  const centroid =
    negligibleVolume(volume, min, max)
      ? bboxCentre
      : {
          x: cAcc.x / (4 * v6) + o.x,
          y: cAcc.y / (4 * v6) + o.y,
          z: cAcc.z / (4 * v6) + o.z,
        };

  return { volume: Math.abs(volume), surfaceArea: area, centroid, min, max, count: 1 };
}

/**
 * Measure a selection.
 *
 * ⚠ **Volumes are summed as measured, and OVERLAPPING BODIES ARE COUNTED
 * TWICE.** That is the honest arithmetic for a set of solids and it is what
 * other CAD programs do with an un-unioned selection; the fix is `UNION` (§16.12), which
 * a drafter has and which the command's own report makes obvious by naming how
 * many bodies it added together.
 *
 * The centroid is the volume-weighted mean of the parts, which is the centre of
 * volume of the whole set — right for disjoint bodies and wrong in the same way
 * the summed volume is for overlapping ones, so the two answers stay consistent
 * with each other.
 *
 * Returns `null` for an empty list rather than a zeroed record. A zero volume is
 * a legitimate measurement of a degenerate body; nothing measured at all is not
 * a measurement, and giving the two the same shape is how a caller reports
 * `0` for a selection it never looked at.
 */
export function massPropertiesOf(
  solids: readonly SolidEntity[],
  tolerance?: number,
): MassProperties | null {
  if (!solids.length) return null;

  const parts = solids.map((s) => solidMassProperties(s, tolerance));
  const volume = parts.reduce((n, p) => n + p.volume, 0);
  const surfaceArea = parts.reduce((n, p) => n + p.surfaceArea, 0);

  const min = {
    x: Math.min(...parts.map((p) => p.min.x)),
    y: Math.min(...parts.map((p) => p.min.y)),
    z: Math.min(...parts.map((p) => p.min.z)),
  };
  const max = {
    x: Math.max(...parts.map((p) => p.max.x)),
    y: Math.max(...parts.map((p) => p.max.y)),
    z: Math.max(...parts.map((p) => p.max.z)),
  };

  // Volume-weighted, falling back to the plain mean when every part is
  // degenerate — otherwise a selection of flat bodies divides by zero.
  const centroid =
    negligibleVolume(volume, min, max)
      ? {
          x: parts.reduce((n, p) => n + p.centroid.x, 0) / parts.length,
          y: parts.reduce((n, p) => n + p.centroid.y, 0) / parts.length,
          z: parts.reduce((n, p) => n + p.centroid.z, 0) / parts.length,
        }
      : {
          x: parts.reduce((n, p) => n + p.centroid.x * p.volume, 0) / volume,
          y: parts.reduce((n, p) => n + p.centroid.y * p.volume, 0) / volume,
          z: parts.reduce((n, p) => n + p.centroid.z * p.volume, 0) / volume,
        };

  return { volume, surfaceArea, centroid, min, max, count: solids.length };
}

/**
 * §6.12's MASSPROP for §5.14's REGIONS — the same four quantities, one dimension
 * down.
 *
 * ⚠⚠ **The list is not new, it is §6.12's applied.** That section chose volume,
 * surface area, centroid and bounding box for a solid and calls them "the ones a
 * drafter checks a model with"; area, perimeter, centroid and bounding box are
 * that same list for an area. Nothing here decides what MASSPROP is for.
 *
 * ⚠ **Moments of inertia, products of inertia, radii of gyration and principal
 * axes are NOT built, and that is §6.12's existing decision rather than a second
 * one.** It declines them for solids because they are "wanted by structural
 * analysis, which is not what Draft is for; §0.1 asks for familiarity rather than
 * parity". Building them for areas and not for bodies would turn that principle
 * into a statement about which code was written when.
 *
 * ⚠ **Area is NET and perimeter INCLUDES the holes**, which are opposite on
 * purpose: a hole removes material and adds edge. Both exact — `exactLoopArea`
 * and `regionPerimeter` carry the arcs in closed form, so a region of two bulged
 * semicircles measures pi r squared rather than a tessellation of it.
 *
 * ⚠ The CENTROID is the area centroid, holes subtracted, which is the same
 * quantity §2.5's Geometric Centre snap offers — one definition, so the palette
 * and the marker cannot disagree about where a plate balances.
 */
export interface RegionMassProperties {
  /** Net enclosed area, holes subtracted, in square drawing units. */
  readonly area: number;
  /** Total boundary length, holes INCLUDED, in drawing units. */
  readonly perimeter: number;
  /**
   * The area centroid, or null when the areas cancel to nothing.
   *
   * ⚠ Nullable where the solid path's is not: a selection of regions whose holes
   * exactly consume them has no centroid, and a point divided out of zero area
   * would be an infinity presented as a position.
   */
  readonly centroid: Point | null;
  /** The world axis-aligned bounding box, over every loop of every region. */
  readonly min: Point;
  readonly max: Point;
  /** How many regions were measured. */
  readonly count: number;
}

export function regionMassPropertiesOf(
  regions: readonly RegionEntity[],
): RegionMassProperties | null {
  if (!regions.length) return null;

  let area = 0;
  let perimeter = 0;
  let mx = 0;
  let my = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const r of regions) {
    const a = regionNetArea(r.loops);
    area += a;
    perimeter += regionPerimeter(r.loops);
    // ⚠ AREA-WEIGHTED, exactly as the solid path weights by volume: the centroid
    // of two regions is not the mean of their centroids unless they are equal.
    const c = geometricCentreOf(r);
    if (c) {
      mx += a * c.x;
      my += a * c.y;
    }
    // ⚠ EVERY loop, not just the outer one. A hole is inside its boundary for a
    // well-formed region, so this changes nothing for one — and a malformed
    // region out of another program's file still boxes what it actually covers,
    // which is the same argument `entityBounds` records for §5.14.
    for (const loop of r.loops) {
      for (const v of loop) {
        if (v.x < minX) minX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.x > maxX) maxX = v.x;
        if (v.y > maxY) maxY = v.y;
      }
    }
  }

  /**
   * ⚠⚠ A relative floor, not an absolute one. `1e-12` square units is nothing on
   * a survey grid and everything on a watch face, and an epsilon with an unstated
   * unit is what `regionBoolean`'s no-op test already records getting wrong. The
   * bounding box gives the scale the areas were computed at.
   */
  const span = Math.max(maxX - minX, maxY - minY, 0);
  const negligible = Math.abs(area) <= span * span * 1e-12;

  return {
    area,
    perimeter,
    centroid: negligible ? null : { x: mx / area, y: my / area },
    min: { x: minX, y: minY },
    max: { x: maxX, y: maxY },
    count: regions.length,
  };
}
