import type { Mat } from "./mat";
import { EPS, pt, type Point } from "./vec";

/**
 * The entity plane (spec.md §16.1, `plan.md` 4.10).
 *
 * **An entity carries a NORMAL, and derives its in-plane axes from it.** That is
 * DXF's own model — group 210 plus the arbitrary axis algorithm — and `plan.md`
 * 4.10 records why it was chosen over a stored frame, a plane table and the
 * quaternion solids already carry. The short version is about STATE: a plane has
 * two degrees of freedom, and the third — rotation WITHIN the plane — is already
 * expressed in the entity's own 2D coordinates, so anything that stores a frame
 * stores something that can disagree with the geometry it describes.
 *
 * The consequence this module exists to serve is that **entity coordinates and
 * world coordinates stop being the same thing**. An entity's stored points are
 * in-plane; `place` is the one thing that produces world 3D from them, and
 * `planProjection` is the one thing that produces what the 2D pane draws.
 */

/** A point in world space. Lives here because `Point` does. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** The plane every drawing that never leaves the plan is on. */
export const WORLD_NORMAL: Point3 = { x: 0, y: 0, z: 1 };

/**
 * The in-plane axes derived from a normal, plus the normal itself.
 *
 * Right-handed: `x × y = z`. Never stored — always derived, which is the whole
 * point of the representation.
 */
export interface PlaneFrame {
  x: Point3;
  y: Point3;
  z: Point3;
}

/** The frame of the WCS XY plane, and the fast path for every 2D drawing. */
export const WORLD_FRAME: PlaneFrame = {
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 },
};

/**
 * ⚠ Exported since §6's plane-TURNING transforms need it (`plan.md` 4.10(b)):
 * ROTATE and MIRROR re-derive a frame, which is a cross product twice over.
 * `solid.ts` still carries its own copy, deliberately untouched here — merging
 * them is a change to that module's imports, not to this one's.
 */
export const cross3 = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/** The scalar product, in the world. */
export const dot3 = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const length3 = (a: Point3): number => Math.hypot(a.x, a.y, a.z);

const scale3 = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });

/** Unit vector, or null when there is no direction in it. */
export function normalize3(a: Point3): Point3 | null {
  const len = length3(a);
  return len <= EPS ? null : scale3(a, 1 / len);
}

/**
 * Snap a normal to the exact values its neighbourhood rounds to.
 *
 * **Coplanarity has to be EXACT** (§16.1): TRIM, FILLET, §7.6's boundary walker
 * and §16.6's apparent-intersection setting all ask whether two entities share a
 * plane, and a tolerance there means two entities a drafter drew on one plane can
 * answer no. Two entities drawn under the same UCS get bitwise-identical normals
 * for free, because they copy the same numbers — this exists for the OTHER case:
 * `UCS X 90` then `UCS X -90` must land back on the world plane rather than on
 * (0, 1.2e-16, 1), which is a different plane by any exact test and would leave a
 * drawing quietly unable to trim against itself.
 *
 * The window is far below any angle a drafter can mean — 1e-12 is a
 * ten-thousandth of an arcsecond — and far above the rounding a chain of
 * trigonometric turns accumulates.
 */
export function canonicalNormal(n: Point3): Point3 {
  const snap = (v: number): number =>
    Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v;
  const snapped = { x: snap(n.x), y: snap(n.y), z: snap(n.z) };
  return normalize3(snapped) ?? WORLD_NORMAL;
}

/** Is this the WCS XY plane — the state a 2D drawing never leaves? */
export const isWorldNormal = (n: Point3): boolean => n.x === 0 && n.y === 0 && n.z === 1;

/**
 * Do these two normals name the same plane orientation?
 *
 * EXACT, per `canonicalNormal` above. An OPPOSITE normal is deliberately a
 * different answer: it is the same geometric plane, but its derived X axis and
 * its elevation both run the other way, so two entities that disagree about it
 * disagree about what their own coordinates mean.
 */
export const sameNormal = (a: Point3, b: Point3): boolean =>
  a.x === b.x && a.y === b.y && a.z === b.z;

/**
 * DXF's **arbitrary axis algorithm**: a normal to a full right-handed frame.
 *
 * The rule is a single branch, and the branch is the whole subtlety. Crossing the
 * world Z axis into the normal gives an in-plane X for any normal that is not
 * itself near ±Z; near the pole that cross product vanishes, so the world Y axis
 * is used instead. The 1/64 threshold is DXF's, not a choice — matching it
 * exactly is what makes a round-trip through a file put coordinates back where
 * they started.
 *
 * **The cost, admitted rather than hidden** (`plan.md` 4.10): the algorithm is
 * DISCONTINUOUS at that threshold, so a normal a hair either side of it derives
 * an X axis about a quarter turn away. The GEOMETRY does not move — an entity's
 * stored coordinates are expressed in whatever frame comes back, so they flip
 * with it — which makes this a property of the numbers in a file rather than of
 * the drawing. The DXF format has carried it since 1990.
 */
export function planeFrame(n: Point3): PlaneFrame {
  if (isWorldNormal(n)) return WORLD_FRAME;
  const z = normalize3(n) ?? WORLD_NORMAL;
  const near = Math.abs(z.x) < 1 / 64 && Math.abs(z.y) < 1 / 64;
  const seed: Point3 = near ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  // Guaranteed non-degenerate by the branch above: the seed is chosen to be the
  // world axis `z` is NOT aligned with.
  const x = normalize3(cross3(seed, z)) ?? { x: 1, y: 0, z: 0 };
  const y = normalize3(cross3(z, x)) ?? { x: 0, y: 1, z: 0 };
  return { x, y, z };
}

/**
 * In-plane coordinates plus an elevation, in the world.
 *
 * **This is the only thing that produces world 3D from an entity's own
 * coordinates.** `elevation` is the distance along the plane NORMAL, which is
 * what makes §16.8's existing sentence — thickness sweeps an entity "along its
 * own plane normal" — literally true rather than approximately.
 */
export function place(p: Point, f: PlaneFrame, elevation = 0): Point3 {
  return {
    x: p.x * f.x.x + p.y * f.y.x + elevation * f.z.x,
    y: p.x * f.x.y + p.y * f.y.y + elevation * f.z.y,
    z: p.x * f.x.z + p.y * f.y.z + elevation * f.z.z,
  };
}

/**
 * A world point read back in a plane's own frame.
 *
 * The frame is orthonormal, so the inverse is the transpose — no solve, and no
 * accumulated error from one.
 */
export function unplace(w: Point3, f: PlaneFrame): { point: Point; elevation: number } {
  return {
    point: pt(w.x * f.x.x + w.y * f.x.y + w.z * f.x.z, w.x * f.y.x + w.y * f.y.y + w.z * f.y.z),
    elevation: w.x * f.z.x + w.y * f.z.y + w.z * f.z.z,
  };
}

/**
 * What the 2D pane sees: in-plane coordinates → plan coordinates.
 *
 * The 2D pane is a fixed top view (§3.1, §16.1), so projecting means dropping the
 * world Z — and dropping a coordinate from an affine map leaves an affine map.
 * That is the fact this whole feature rests on: **the projection of a planar
 * entity is an AFFINE image of it**, so a circle projects to an ellipse, a spline
 * to a spline and a line to a line, all exactly, with no tessellation and no new
 * entity types.
 *
 * **Its determinant is exactly the normal's z**, since the columns are the
 * in-plane axes and `x × y = z`. Two things follow, and both are used:
 * `|n.z|` is the area foreshortening, and the map is singular exactly when the
 * plane is vertical — which is §16.3's edge-on case, where the whole plane
 * projects to a line and pixel error becomes unbounded distance.
 */
export function planProjection(f: PlaneFrame, elevation = 0): Mat {
  return {
    a: f.x.x,
    b: f.x.y,
    c: f.y.x,
    d: f.y.y,
    e: elevation * f.z.x,
    f: elevation * f.z.y,
  };
}

/**
 * How near edge-on a plane may get before a top-view pick stops meaning
 * anything (spec.md §16.3).
 *
 * A pick resolves by intersecting the cursor's downward ray with the plane, and
 * the distance travelled along the plane per pixel of cursor error goes as
 * `1 / |n.z|`. At this threshold one pixel is worth about 175 pixels' worth of
 * in-plane distance, which is already past useless; the refusal is not a
 * numerical guard but the point where the answer stops being about the drawing.
 */
export const EDGE_ON_LIMIT = Math.sin(0.35 * (Math.PI / 180));

/** Is the construction plane too near edge-on for a top-view pick? (§16.3.) */
export const isEdgeOn = (n: Point3): boolean => Math.abs(n.z) < EDGE_ON_LIMIT;

/**
 * A pick, as §16.6 defines one: "a pick is a ray, not a point."
 *
 * The origin and the direction are both in the WORLD. `dir` need not be a unit
 * vector — nothing below divides by its length — which is what lets a pane hand
 * over the difference of two unprojected points without normalising first.
 */
export interface Ray3 {
  origin: Point3;
  dir: Point3;
}

/**
 * Where a pick ray meets the plane, in the plane's own coordinates — §16.6's
 * rule 1, for a camera pointing any which way.
 *
 * **This is rule 1 itself**, and both panes are cases of it: the 2D pane's ray
 * runs straight down (`planPickOnPlane` below), and the 3D pane's comes from
 * wherever its camera is. Written once, because a second derivation of "the
 * cursor lands here" is a second answer, and two panes that disagree about where
 * a click landed is the kind of disagreement a drafter reports as the geometry
 * being in the wrong place.
 *
 * Null when the ray is too near PARALLEL to the plane, which is §16.3's edge-on
 * refusal in its general form: the distance travelled along the plane per pixel
 * of cursor error goes as `1 / |n · d|`, so the same threshold bounds the same
 * error whatever the camera. Looking along a plane is exactly as useless as
 * looking at a vertical one from above.
 */
export function rayPickOnPlane(ray: Ray3, f: PlaneFrame, elevation = 0): Point | null {
  const d = normalize3(ray.dir);
  if (!d) return null;
  const denom = d.x * f.z.x + d.y * f.z.y + d.z * f.z.z;
  if (Math.abs(denom) < EDGE_ON_LIMIT) return null;
  // The plane is `p · n = elevation` — that IS what an elevation along the
  // normal means — so the parameter is one subtraction and one division.
  const from = ray.origin.x * f.z.x + ray.origin.y * f.z.y + ray.origin.z * f.z.z;
  const t = (elevation - from) / denom;
  return unplace(
    {
      x: ray.origin.x + d.x * t,
      y: ray.origin.y + d.y * t,
      z: ray.origin.z + d.z * t,
    },
    f,
  ).point;
}

/**
 * The point on the plane that a top-view cursor is pointing at, in the plane's
 * own coordinates — §16.6's rule 1 for the one camera the 2D pane has.
 *
 * A straight-down ray through the cursor, and therefore the general rule above
 * rather than its own 2×2 inverse: `|(0, 0, −1) · n|` is `|n.z|`, so the
 * parallel test IS `isEdgeOn` and the two panes cannot disagree about where the
 * plane stops answering. It used to invert `planProjection` here, which computed
 * the same point by a different route.
 *
 * Null when the plane is edge-on, which is the refusal above rather than a
 * silent large number.
 */
export function planPickOnPlane(
  plan: Point,
  f: PlaneFrame,
  elevation = 0,
): Point | null {
  return rayPickOnPlane(
    { origin: { x: plan.x, y: plan.y, z: 0 }, dir: { x: 0, y: 0, z: -1 } },
    f,
    elevation,
  );
}

/**
 * The point on the LINE `origin + t·dir` nearest to a pick RAY — how a cursor
 * slides along a direction that is not an axis of the UCS: a face's normal when
 * it is pushed (spec.md §16.13), or PRESSPULL on a selected face.
 *
 * The 3D pane's analogue of `lockToUcsAxis` for one arbitrary direction, and the
 * same refusal: null when the ray runs (nearly) PARALLEL to the line, where the
 * nearest point is undefined and a pixel of cursor is worth an unbounded
 * distance. `dir` need not be a unit vector; `t` is returned in its units.
 */
export function nearestOnLineToRay(
  origin: Point3,
  dir: Point3,
  ray: Ray3,
): { point: Point3; t: number } | null {
  const u = dir;
  const v = ray.dir;
  const w = { x: origin.x - ray.origin.x, y: origin.y - ray.origin.y, z: origin.z - ray.origin.z };
  const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const a = dot(u, u);
  const b = dot(u, v);
  const c = dot(v, v);
  const d = dot(u, w);
  const e = dot(v, w);
  const denom = a * c - b * b;
  // Parallel, by the same sine-squared measure `EDGE_ON_LIMIT` bounds.
  if (a === 0 || c === 0 || denom / (a * c) < EDGE_ON_LIMIT * EDGE_ON_LIMIT) return null;
  const t = (b * e - c * d) / denom;
  return { point: { x: origin.x + u.x * t, y: origin.y + u.y * t, z: origin.z + u.z * t }, t };
}
