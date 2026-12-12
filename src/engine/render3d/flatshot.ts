import type { Point } from "../geometry/vec";
import type { Point3 } from "../scene/solid";
import { viewDirection, type ViewAngles } from "./views";

/**
 * FLATSHOT — projecting the model into 2D linework (spec.md §16.14).
 *
 * **The reason the 3D pane exists.** A model that cannot become a drawing is not
 * doing Draft's job, and everything in §16 up to here produces bodies rather
 * than drawings. This is where it turns back into one.
 *
 * Pure geometry and no three.js, like `views.ts` beside it: which edges a model
 * shows from a given direction is a question with an answer, and it should be
 * checkable without a renderer.
 *
 * **It works from FACES, not from `solidEdges`.** That is the decision the whole
 * module rests on. `solidEdges` answers "what does this solid look like" with a
 * view-independent set — four indicative verticals on a cylinder, chosen so the
 * wireframe reads as round (§16.9). A projection needs the opposite: the
 * SILHOUETTE, which is wherever a face pointing toward the viewer meets one
 * pointing away, and which moves as the camera moves. Taking a cylinder's four
 * verticals and calling them its outline would draw a body that stays still
 * while the view turns around it.
 */

/** An orthonormal view basis: screen right, screen up, and toward the viewer. */
export interface ViewFrame {
  right: Point3;
  up: Point3;
  /** Unit vector from the model toward the camera. Depth increases along it. */
  toward: Point3;
}

/** A point in view space: screen x and y, and depth — larger is nearer. */
interface Projected {
  x: number;
  y: number;
  z: number;
}

/** A projected edge, in the view's own 2D coordinates. */
export interface FlatEdge {
  a: Point;
  b: Point;
}

export interface FlatshotResult {
  visible: FlatEdge[];
  /** §16.14's obscured edges, kept rather than discarded. */
  hidden: FlatEdge[];
}

const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;

function unit(v: Point3): Point3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * The view basis for a camera direction.
 *
 * World +Z is up on screen, which is §16.5's constrained orbit stated as a
 * matrix: the model can never come out subtly rolled. Looking straight down that
 * axis leaves "up" undefined, so world +Y stands in — and that is not an
 * arbitrary fallback, it is what makes a TOP flatshot come out identical to the
 * 2D pane, which is the one projection a drafter can check by eye.
 */
export function viewFrame(view: ViewAngles): ViewFrame {
  const toward = unit(viewDirection(view));
  const worldUp: Point3 =
    Math.abs(toward.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  const right = unit(cross(worldUp, toward));
  return { right, up: cross(toward, right), toward };
}

const project = (p: Point3, f: ViewFrame): Projected => ({
  x: dot(p, f.right),
  y: dot(p, f.up),
  z: dot(p, f.toward),
});

/**
 * How sharply two faces must meet for their shared edge to be drawn.
 *
 * The same 15° `solid.ts` uses for a corner, and for the same reason: comfortably
 * above the angle between two facets of any curve tessellated to a useful
 * tolerance, and comfortably below the shallowest corner a drafter draws on
 * purpose. It is also what separates §16.14's TANGENT edges — the ones where two
 * faces meet smoothly — from real ones.
 */
const CREASE = Math.cos((15 * Math.PI) / 180);

/** Faces that meet along one edge, as their outward normals. */
interface EdgeUse {
  a: Point3;
  b: Point3;
  normals: Point3[];
}

function faceNormal(f: readonly Point3[]): Point3 {
  const u = { x: f[1].x - f[0].x, y: f[1].y - f[0].y, z: f[1].z - f[0].z };
  const v = { x: f[2].x - f[0].x, y: f[2].y - f[0].y, z: f[2].z - f[0].z };
  return unit(cross(u, v));
}

/**
 * The edges of ONE body that a projection should draw.
 *
 * Three kinds, and each is drawn for its own reason:
 *
 * - a **SILHOUETTE** — one face toward the viewer, one away — which is the body's
 *   outline and is the only one of the three that depends on where the camera is;
 * - a **CREASE** — two faces meeting sharply — which is a real edge of the form
 *   and is drawn from every direction;
 * - a **BOUNDARY** — an edge with one face — which is a hole in the surface. It
 *   should not occur in a closed body, and seeing it when it does is the point.
 *
 * Everything else is §16.14's tangent edge: two faces meeting smoothly, which in
 * a faceted mesh IS the tessellation. Drawing those is the picket fence §16.9
 * refused for the cylinder, drawn over the whole model.
 */
function bodyEdges(faces: readonly Point3[][], toward: Point3): [Point3, Point3][] {
  const key = (p: Point3) => `${p.x},${p.y},${p.z}`;
  const edges = new Map<string, EdgeUse>();

  for (const f of faces) {
    if (f.length < 3) continue;
    const n = faceNormal(f);
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const ka = key(a);
      const kb = key(b);
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const found = edges.get(id);
      if (found) found.normals.push(n);
      else edges.set(id, { a, b, normals: [n] });
    }
  }

  const out: [Point3, Point3][] = [];
  for (const { a, b, normals } of edges.values()) {
    if (normals.length === 1) {
      out.push([a, b]);
      continue;
    }
    const [m, n] = normals;
    // Compared as two BOOLEANS rather than as a product, and the difference is
    // not cosmetic. A facet lying exactly edge-on to the viewer faces neither
    // way — its facing is zero — so a `facing × facing < 0` test fails on BOTH
    // of its edges and the silhouette disappears entirely for that stretch. It
    // happens whenever the view direction lands mid-facet, which for a cylinder
    // is most directions. Counting zero as away-facing puts the outline on the
    // last edge that really does face the viewer.
    const silhouette = dot(m, toward) > 0 !== dot(n, toward) > 0;
    const crease = dot(m, n) < CREASE;
    if (silhouette || crease) out.push([a, b]);
  }
  return out;
}

/** A triangle in view space, with its 2D bounds, for the occlusion pass. */
interface Occluder {
  p: [Projected, Projected, Projected];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Twice the signed 2D area. Zero when the triangle is edge-on to the viewer. */
  area2: number;
}

function occludersOf(faces: readonly Point3[][], f: ViewFrame): Occluder[] {
  const out: Occluder[] = [];
  for (const face of faces) {
    const p = face.map((q) => project(q, f));
    // Fanned, which is how every other consumer of these faces triangulates
    // them — `solidFaces` promises convex loops.
    for (let i = 1; i + 1 < p.length; i++) {
      const t: [Projected, Projected, Projected] = [p[0], p[i], p[i + 1]];
      const area2 = (t[1].x - t[0].x) * (t[2].y - t[0].y) - (t[1].y - t[0].y) * (t[2].x - t[0].x);
      // An edge-on triangle covers no area and can hide nothing. Dropping it is
      // a guard rather than something a fixture here reaches: `inside` divides
      // by this area, and a triangle seen exactly edge-on would divide by a
      // number that is only not zero by rounding.
      if (Math.abs(area2) < 1e-12) continue;
      out.push({
        p: t,
        minX: Math.min(t[0].x, t[1].x, t[2].x),
        minY: Math.min(t[0].y, t[1].y, t[2].y),
        maxX: Math.max(t[0].x, t[1].x, t[2].x),
        maxY: Math.max(t[0].y, t[1].y, t[2].y),
        area2,
      });
    }
  }
  return out;
}

/** Barycentric weights of a 2D point in a triangle, or null if outside. */
function inside(o: Occluder, x: number, y: number): [number, number, number] | null {
  const [p0, p1, p2] = o.p;
  const w0 = ((p1.x - x) * (p2.y - y) - (p1.y - y) * (p2.x - x)) / o.area2;
  if (w0 < 0) return null;
  const w1 = ((p2.x - x) * (p0.y - y) - (p2.y - y) * (p0.x - x)) / o.area2;
  if (w1 < 0) return null;
  const w2 = 1 - w0 - w1;
  if (w2 < 0) return null;
  return [w0, w1, w2];
}

/**
 * Where a 2D segment crosses the line of another, as a parameter along the first.
 * Null when they are parallel or when the crossing is off either span.
 */
function crossingAt(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / denom;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null;
}

/**
 * Project a model and sort its edges into visible and obscured (spec.md §16.14).
 *
 * Each body's faces come in separately because silhouettes are a per-BODY
 * question — an edge is a silhouette of the body it belongs to — while occlusion
 * is a whole-model one: anything can hide anything.
 *
 * The algorithm is the classical one. Every candidate edge is SPLIT wherever its
 * projection crosses the projected outline of any triangle, and each piece is
 * then tested whole, at its midpoint, against every triangle: it is hidden if
 * something covers that point and is nearer the viewer. Splitting first is what
 * makes an edge that passes behind a corner come out half drawn and half dashed
 * rather than one or the other.
 */
export function flatshot(
  bodies: readonly (readonly Point3[][])[],
  view: ViewAngles,
): FlatshotResult {
  const frame = viewFrame(view);
  const occluders = occludersOf(bodies.flat(), frame);

  // An edge lies exactly ON the two faces that meet along it, so without a bias
  // every edge in the model tests as hidden behind its own surface and the
  // drawing comes out empty. That much is load-bearing and tested.
  //
  // Scaling it to the model is the scale-free formulation rather than a fix for
  // an observed failure: at float64 precision a fixed 1e-6 survives survey
  // coordinates too, and no fixture here tells the two apart. It costs one line
  // and stops the question arising on a millimetre part.
  let extent = 1;
  for (const o of occluders) {
    extent = Math.max(extent, o.maxX - o.minX, o.maxY - o.minY);
  }
  const bias = extent * 1e-6;

  const visible: FlatEdge[] = [];
  const hidden: FlatEdge[] = [];

  for (const faces of bodies) {
    for (const [a3, b3] of bodyEdges(faces, frame.toward)) {
      const a = project(a3, frame);
      const b = project(b3, frame);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      // An edge pointing straight at the camera projects to a point. It is not
      // linework, and every parameter below would divide by its length.
      if (Math.hypot(dx, dy) < bias) continue;

      const cuts = splitParams(a, b, occluders);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const t0 = cuts[i];
        const t1 = cuts[i + 1];
        const tm = (t0 + t1) / 2;
        const mx = a.x + dx * tm;
        const my = a.y + dy * tm;
        const mz = a.z + (b.z - a.z) * tm;
        const run = {
          a: { x: a.x + dx * t0, y: a.y + dy * t0 },
          b: { x: a.x + dx * t1, y: a.y + dy * t1 },
        };
        (isHidden(mx, my, mz, occluders, bias) ? hidden : visible).push(run);
      }
    }
  }

  return { visible: merge(visible), hidden: merge(hidden) };
}

/** Where to break an edge: 0, 1, and every crossing of an occluder's outline. */
function splitParams(a: Projected, b: Projected, occluders: readonly Occluder[]): number[] {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const params = [0, 1];

  for (const o of occluders) {
    if (o.maxX < minX || o.minX > maxX || o.maxY < minY || o.minY > maxY) continue;
    for (let k = 0; k < 3; k++) {
      const p = o.p[k];
      const q = o.p[(k + 1) % 3];
      const t = crossingAt(a.x, a.y, b.x, b.y, p.x, p.y, q.x, q.y);
      if (t !== null) params.push(t);
    }
  }

  params.sort((m, n) => m - n);
  const out: number[] = [];
  for (const t of params) {
    if (!out.length || t - out[out.length - 1] > 1e-9) out.push(t);
  }
  return out.length > 1 ? out : [0, 1];
}

/** Is this point covered by anything nearer the viewer? */
function isHidden(
  x: number,
  y: number,
  z: number,
  occluders: readonly Occluder[],
  bias: number,
): boolean {
  for (const o of occluders) {
    if (x < o.minX || x > o.maxX || y < o.minY || y > o.maxY) continue;
    const w = inside(o, x, y);
    if (!w) continue;
    const depth = w[0] * o.p[0].z + w[1] * o.p[1].z + w[2] * o.p[2].z;
    if (depth > z + bias) return true;
  }
  return false;
}

/**
 * Join runs that were split for testing and turned out the same either side.
 *
 * The split is an artefact of the algorithm, not of the drawing: an edge crossed
 * by twenty triangles it is nowhere near should not reach the drawing as twenty
 * collinear lines a drafter has to select one at a time.
 */
function merge(edges: readonly FlatEdge[]): FlatEdge[] {
  const out: FlatEdge[] = [];
  for (const e of edges) {
    const last = out[out.length - 1];
    if (last && same(last.b, e.a) && collinear(last.a, last.b, e.b)) {
      out[out.length - 1] = { a: last.a, b: e.b };
      continue;
    }
    out.push(e);
  }
  return out;
}

const same = (p: Point, q: Point) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;

function collinear(a: Point, b: Point, c: Point): boolean {
  const cr = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const scale = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - a.x, c.y - a.y);
  return Math.abs(cr) <= scale * 1e-9;
}
