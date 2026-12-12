import type { SolidEntity } from "../scene/entity";
import type { Point3 } from "../scene/solid";
import type { Projected, Projector } from "./pick3d";
import { depthInPolygon, distToSegment, paramOnSegment, solidTopology, type SolidTopology } from "./subobject";

/**
 * Picking an EDGE of a solid ANYWHERE along it — the pickbox, tested against the
 * projected edges (decided 2026-10-03, choosing from options the one that works
 * as other CAD programs do).
 *
 * ⛔ **Before this, an edge prompt in the 3D pane answered only where an object
 * snap fired.** Between snaps (Nearest is off by default) the cursor resolved to
 * the construction plane, which states no Z, so CHAMFERSOLID's hover drew
 * nothing and a click a quarter of the way along an edge was refused with "No
 * edge of a solid there" — a drafter pointing straight at the edge, told it was
 * not there.
 *
 * **What it answers: the nearest projected edge within the pickbox, and the
 * point ON that edge under the cursor**, in the world. A command that asks for
 * an edge (`PointRequest.edgePick`) gets that point as an ordinary 3D pick, so
 * it maps a point to its own notion of an edge exactly as it maps a snapped or
 * typed one — CHAMFER through the kernel's tagged segments. One mapping, not a
 * second one for picks.
 *
 * **The edges are the DRAWN ones** — `solidTopology`'s, which re-keys
 * `featureEdges`, the rule the wireframe is drawn by. What can be pointed at is
 * what is on screen; a tessellation seam across a flat face is never an edge.
 *
 * ## Nearest wins
 *
 * Every edge within the pickbox is a candidate; the one nearest the cursor IN
 * PIXELS is taken, and between two equally near — within `SAME_PIXEL` — the one
 * nearer the camera. Pixels rather than world distance for §16.6's reason: the
 * pickbox is a screen quantity, and it is the screen the drafter is aiming at.
 *
 * ## Occlusion — a hidden back edge is not taken through a face
 *
 * ⚠⚠ **Decided by what the pane DRAWS, which is the visual style** (`occlude`).
 * In Hidden and the shaded styles a body's back edges are not on screen, and
 * picking one through the front face would chamfer an edge the drafter cannot
 * see — the nearest-wins rule would hand it over whenever the back edge happened
 * to project a pixel closer than the front one. In Wireframe and X-Ray the back
 * edges ARE drawn, and refusing them would refuse an edge the drafter is
 * pointing straight at. That is the conventional rule (a hidden edge cannot be picked
 * in a shaded style, every edge can in wireframe), and it is "you can pick what
 * you can see" stated once.
 *
 * ⚠ This differs on purpose from `pick3d`, which picks whole ENTITIES by their
 * edges identically in every style. Its reason — the same click must mean the
 * same thing whatever style is current — is about choosing an OBJECT, where an
 * object behind another is still drawn somewhere. A back edge of one body in
 * Hidden is not drawn anywhere.
 *
 * An occluded nearest edge does not end the search: the next nearest VISIBLE
 * edge within the pickbox is taken, so pointing at a front edge whose hidden
 * twin projects beside it still takes the front edge.
 *
 * Only SOLIDS' faces occlude here — the candidates' own and each other's. A
 * thickened 2D entity's faces do not, which is a gap for a scene with walls in
 * front of a solid; a drafter would see the edge highlighted and can orbit.
 *
 * ## Headless
 *
 * A `Projector` in, as `pick3d` and `subobject` take, so every rule above is
 * tested with a camera written by hand. The world point on the edge is
 * interpolated at the SCREEN parameter, which is exact under the parallel
 * projection the pane uses (§16.5): a line's projection is affine there.
 */

export interface SolidEdgeHit {
  readonly entity: SolidEntity;
  /** The edge's index in `solidTopology(entity, tolerance).edges`. */
  readonly index: number;
  /** The drawn edge, in the world. */
  readonly a: Point3;
  readonly b: Point3;
  /** The point ON the edge under the cursor, in the world. */
  readonly point: Point3;
  /** How far the cursor is from the projected edge, in pixels. */
  readonly distancePx: number;
  /** Depth of `point`. Smaller is nearer the camera. */
  readonly depth: number;
}

export interface EdgePickOptions {
  /**
   * Refuse an edge hidden behind a solid's face — true in a style that paints
   * opaque faces (Hidden, Shaded, Shaded with Edges), false in Wireframe and
   * X-Ray. See the module comment.
   */
  readonly occlude: boolean;
}

/**
 * Topologies by entity, at the tolerance they were built at. Entities are
 * replaced rather than mutated, so a changed body is a new key and the stale
 * one is collected with the object it describes.
 */
const cache = new WeakMap<SolidEntity, { tolerance: number; topo: SolidTopology }>();

function topologyOf(e: SolidEntity, tolerance: number): SolidTopology {
  const hit = cache.get(e);
  if (hit && hit.tolerance === tolerance) return hit.topo;
  const topo = solidTopology(e, tolerance);
  cache.set(e, { tolerance, topo });
  return topo;
}

interface Body {
  readonly entity: SolidEntity;
  readonly topo: SolidTopology;
  readonly screen: readonly Projected[];
}

const lerp3 = (a: Point3, b: Point3, t: number): Point3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/**
 * The edge under `at`, or null when no edge of these solids is within the
 * pickbox (or every one that is lies hidden, with `occlude`).
 */
export function pickSolidEdge(
  solids: Iterable<SolidEntity>,
  project: Projector,
  at: { x: number; y: number },
  pickboxPx: number,
  tolerance: number,
  opts: EdgePickOptions,
): SolidEdgeHit | null {
  const bodies: Body[] = [];
  for (const entity of solids) {
    const topo = topologyOf(entity, tolerance);
    bodies.push({ entity, topo, screen: topo.points.map(project) });
  }

  const candidates: { body: Body; hit: SolidEdgeHit; at: Projected }[] = [];
  for (const body of bodies) {
    body.topo.edges.forEach((edge, index) => {
      const sa = body.screen[edge.a];
      const sb = body.screen[edge.b];
      const d = distToSegment(at, sa, sb);
      if (d > pickboxPx) return;
      const t = paramOnSegment(at, sa, sb);
      const a = body.topo.points[edge.a];
      const b = body.topo.points[edge.b];
      const onScreen: Projected = {
        x: sa.x + (sb.x - sa.x) * t,
        y: sa.y + (sb.y - sa.y) * t,
        depth: sa.depth + (sb.depth - sa.depth) * t,
      };
      candidates.push({
        body,
        at: onScreen,
        hit: { entity: body.entity, index, a, b, point: lerp3(a, b, t), distancePx: d, depth: onScreen.depth },
      });
    });
  }
  if (!candidates.length) return null;
  const ordered = nearestFirst(candidates);
  if (!opts.occlude) return ordered[0].hit;

  for (const c of ordered) {
    if (!hidden(c.body, c.hit.index, c.at, bodies)) return c.hit;
  }
  return null;
}

/**
 * How much nearer, in pixels, one edge must be to beat another outright.
 *
 * ⚠⚠ **Not zero, and the default view is why.** The pane opens on an exact
 * isometric, where a box's near top edge and its far bottom edge project onto
 * ONE line — so "which is nearer the cursor" between them was decided by
 * rounding in the last bit, and the far bottom edge won a hover over the near
 * top one (measured in `chamferOutline3d.test.tsx`, 2026-10-03). Edges closer
 * than this at the cursor are one line to the eye, and the drafter means the
 * one in FRONT. Half a pixel is below what anyone can aim at.
 */
export const SAME_PIXEL = 0.5;

/**
 * Nearest the cursor first; among those within `SAME_PIXEL` of each other,
 * nearest the CAMERA first.
 *
 * Grouped rather than sorted with a tolerant comparator, which would not be a
 * consistent order: each run of candidates within `SAME_PIXEL` of the run's
 * nearest is ordered by depth, and the runs by distance.
 */
function nearestFirst<T extends { hit: SolidEdgeHit }>(cs: readonly T[]): T[] {
  const byDistance = [...cs].sort((p, q) => p.hit.distancePx - q.hit.distancePx);
  const out: T[] = [];
  for (let i = 0; i < byDistance.length; ) {
    let j = i;
    while (j < byDistance.length && byDistance[j].hit.distancePx <= byDistance[i].hit.distancePx + SAME_PIXEL) j++;
    out.push(...byDistance.slice(i, j).sort((p, q) => p.hit.depth - q.hit.depth));
    i = j;
  }
  return out;
}

/**
 * Whether some solid's face lies IN FRONT of a point on an edge.
 *
 * ⚠⚠ **A face whose PLANE CONTAINS THE EDGE is skipped** — the edge's own two
 * faces, and a flush neighbour's face lying in one of their planes. The point
 * is IN such a face's plane, so its depth there equals the point's own, and
 * whether it reads a hair nearer is rounding: tested without this, 21% of the
 * VISIBLE edges of rotated boxes, wedges and pyramids in arbitrary views were
 * reported hidden (measured 2026-10-03). Decided in the WORLD, where the
 * rounding is bounded by the coordinates' own size (`coplanar`), rather than in
 * the pane's depth, whose unit is the camera's near-to-far range.
 *
 * Every other face — this body's and every other's — is tested at the point's
 * own screen position, and is in front when its depth there is smaller.
 *
 * ⚠ **No depth tolerance**, on measurement: the first build had a relative one
 * as well, and with the coplanar skip in place it changed nothing — zero
 * visible edges reported hidden either way, over 3,480 picks at the origin and
 * at 1e9. A face that does not contain the edge but touches it at a corner
 * differs in depth by an amount proportional to the distance from that corner,
 * which is a real answer and not rounding.
 */
function hidden(owner: Body, edgeIndex: number, p: Projected, bodies: readonly Body[]): boolean {
  const edge = owner.topo.edges[edgeIndex];
  const a = owner.topo.points[edge.a];
  const b = owner.topo.points[edge.b];
  for (const body of bodies) {
    for (const face of body.topo.faces) {
      if (coplanar(face.normal, face.centroid, a) && coplanar(face.normal, face.centroid, b)) continue;
      for (const poly of face.polys) {
        const d = depthInPolygon(
          poly.map((i) => body.screen[i]),
          p,
        );
        if (d !== null && d < p.depth) return true;
      }
    }
  }
  return false;
}

/**
 * Whether `q` lies in the plane through `on` with unit normal `n`.
 *
 * Relative to the size of the COORDINATES, not of the body: a face's normal is
 * computed from its corners, and at a georeferenced 1e9 its rounding is a
 * fraction of 1e9, however small the box (measured: a flush neighbour hid 1% of
 * shared edges at 1e9 with a body-relative test). A trillionth of the
 * coordinates is four orders above that rounding and, at 1e6, two micro-units.
 */
function coplanar(n: Point3, on: Point3, q: Point3): boolean {
  const scale = Math.max(1, Math.abs(on.x), Math.abs(on.y), Math.abs(on.z), Math.abs(q.x), Math.abs(q.y), Math.abs(q.z));
  return Math.abs(n.x * (q.x - on.x) + n.y * (q.y - on.y) + n.z * (q.z - on.z)) <= scale * 1e-12;
}
