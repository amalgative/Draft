import type { Entity, EntityId } from "../scene/entity";
import { closestOnSegment, type Point } from "../geometry/vec";
import { segmentIntersectsBox } from "../geometry/intersect";
import { worldPathsOf, type CompositeParts, type Point3 } from "./wireframe";
import type { Bounds } from "../viewport/camera";

/**
 * Picking in the 3D pane (spec.md §16.6's selecting half).
 *
 * **A pick is a ray, and this resolves it in SCREEN space.** §16.6 says the
 * pickbox stays a screen-space box, "which in 3D means picking accuracy degrades
 * with distance exactly as the projection does — that is correct: it matches
 * what the user can see". Projecting the geometry and measuring there is that
 * sentence written as code: a box in pixels tests the same way at every depth,
 * where a ray with a world-space radius would catch a distant object a drafter
 * cannot see and miss a near one they are pointing straight at.
 *
 * **Headless, like everything else in `engine/`.** The camera stays in the pane;
 * what crosses the boundary is a `Projector` — one function from a world point
 * to a screen point and a depth. So "does this click select the near box or the
 * far one" is answerable in a test with a projector written by hand, and no
 * WebGL context anywhere.
 *
 * **Geometry comes from `worldPathsOf`**, which is the same accessor the pane
 * draws from. That is not tidiness: it is what makes clicking what you can see
 * true by construction, and it is the seam §16.1's entity plane will move
 * through (`plan.md` 4.10) without picking needing to know.
 *
 * **EDGES pick, faces do not**, in every visual style. §16.8's thickened wall is
 * drawn as the wireframe of its outline, so its middle is empty and a click
 * there finds nothing — which is also what the 2D pane does, where a stroked
 * path picks and an interior does not. Style-independence is worth more than
 * matching a shaded view: the same click has to mean the same thing whatever
 * §16.7 style is current, and picking a FACE is subobject selection (§16.13),
 * which is a different operation.
 *
 * ⚠⚠ ~~"…and is not built."~~ **STALE, struck 2026-08-14 — and it was COPIED
 * FROM THE SPEC**, whose §16.6 says the same sentence and has been struck with
 * it. `render3d/subobject.ts` derives a body's faces, edges and vertices and
 * `subobjectSelection()` holds the current one; `commands/availability.ts` and
 * `commands/draw3d/subobjectEdit.ts` both read it.
 * ⚠ The SECTION was wrong too: §16.6 mentions subobject selection in passing
 * and calls it "this section's", §16.13 is where Ctrl+click is specified.
 * ⚠ **EDGES pick and faces do not is still the rule here** — a decision, and
 * unaffected. What rotted is the clause that explained why.
 */

/** A world point as the camera sees it: pixels, plus how far away it is. */
export interface Projected {
  x: number;
  y: number;
  /** Distance along the view direction. Smaller is nearer the camera. */
  depth: number;
}

export type Projector = (p: Point3) => Projected;

export interface Pick3dHit {
  entity: Entity;
  /** Depth of the nearest point of this entity that the pickbox caught. */
  depth: number;
}

/**
 * Everything under `at`, nearest to the camera first.
 *
 * The whole ordered list rather than one answer, because §16.6's cycling
 * "cycles in depth order, near to far, rather than in draw order — draw order is
 * meaningless once geometry overlaps because of where the camera is". A caller
 * that wants the top one takes the first.
 */
export function pick3d(
  entities: Iterable<Entity>,
  project: Projector,
  at: Point,
  pickboxPx: number,
  tolerance: number,
  /**
   * ⚠⚠ **The same expansion the pane draws with.** An array was unpickable
   * BECAUSE it was undrawn — one fault with two symptoms — and passing this here
   * is what keeps them one fault. See `worldPathsOf`.
   */
  parts?: CompositeParts,
): Pick3dHit[] {
  const hits: Pick3dHit[] = [];
  for (const e of entities) {
    let best = Infinity;
    for (const path of worldPathsOf(e, tolerance, parts)) {
      let prev = project(path[0]);
      for (let i = 1; i < path.length; i++) {
        const next = project(path[i]);
        const near = closestOnSegment(at, prev, next);
        if (near.distance <= pickboxPx) {
          // Depth AT the closest point, not at either end: a segment running
          // away from the camera is nearer at one end than the other, and the
          // part being pointed at is the part that decides what is in front.
          best = Math.min(best, prev.depth + (next.depth - prev.depth) * near.t);
        }
        prev = next;
      }
    }
    if (best < Infinity) hits.push({ entity: e, depth: best });
  }
  return hits.sort((a, b) => a.depth - b.depth);
}

/**
 * The next entity in a cycle of overlapping ones (spec.md §3.2, §16.6).
 *
 * `seen` is what the cycle has already offered. Exhausting the stack starts it
 * over rather than selecting nothing, which is what makes repeated clicking feel
 * like a carousel instead of a dead end.
 */
export function cycle3d(
  hits: readonly Pick3dHit[],
  seen: ReadonlySet<EntityId>,
): Entity | null {
  if (!hits.length) return null;
  return (hits.find((h) => !seen.has(h.entity.id)) ?? hits[0]).entity;
}

/**
 * Window and Crossing, as §16.6 extends §3.1: the rectangle sweeps a FRUSTUM
 * through the scene, and the test is whether the entity's projection falls
 * inside the rectangle.
 *
 * That equivalence is worth stating, because it is why this is a screen-space
 * test and not a volume one: a point is inside the frustum exactly when its
 * projection is inside the rectangle. Building the four side planes and
 * clipping against them computes the same answer more expensively, and gets
 * the near/far planes wrong at the edges of an orthographic camera.
 *
 * `crossing` false is Window — entirely inside; true is Crossing — touched.
 * Left→right versus right→left is the caller's to decide, unchanged from §3.1.
 */
export function pickWindow3d(
  entities: Iterable<Entity>,
  project: Projector,
  rect: Bounds,
  crossing: boolean,
  tolerance: number,
  // ⚠ Same reason as `pick3d`: a marquee must catch what the pane draws.
  parts?: CompositeParts,
): Entity[] {
  const out: Entity[] = [];
  for (const e of entities) {
    // No guard for an entity with no paths: `caught` starts false, so it is
    // neither enclosed nor touched, and both answers fall out of the loop.
    const paths = worldPathsOf(e, tolerance, parts);
    let caught = false;
    let escaped = false;
    for (const path of paths) {
      let prev = project(path[0]);
      if (inside(prev, rect)) caught = true;
      else escaped = true;
      for (let i = 1; i < path.length; i++) {
        const next = project(path[i]);
        if (inside(next, rect)) caught = true;
        else escaped = true;
        // A long segment can cross the rectangle without either end being in
        // it, which is most of what Crossing is FOR — a marquee dropped across
        // the middle of a wall.
        if (crossing && !caught && segmentIntersectsBox(prev, next, rect)) caught = true;
        prev = next;
      }
      if (crossing && caught) break;
    }
    if (crossing ? caught : caught && !escaped) out.push(e);
  }
  return out;
}

const inside = (p: Projected, b: Bounds): boolean =>
  p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
