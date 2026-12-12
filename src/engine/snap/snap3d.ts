import { normalOf, solidEdgesOf, type Entity, type SolidEntity } from "../scene/entity";
import {
  cross3,
  nearestOnLineToRay,
  place,
  planeFrame,
  rayPickOnPlane,
  unplace,
  type Point3,
  type Ray3,
} from "../geometry/plane";

/** How far a point is from the infinite line of a pick ray. */
function distanceToRay(p: Point3, ray: Ray3): number {
  const w = { x: p.x - ray.origin.x, y: p.y - ray.origin.y, z: p.z - ray.origin.z };
  const c = cross3(w, ray.dir);
  return Math.hypot(c.x, c.y, c.z) / (Math.hypot(ray.dir.x, ray.dir.y, ray.dir.z) || 1);
}
import { coplanar } from "../scene/entity";
import { intersectEntities } from "../geometry/curveIntersect";
import type { Point } from "../geometry/vec";
import { worldPathsOf } from "../render3d/wireframe";
import { hasAnalyticSnaps, solidSnapPoints } from "./solidSnaps";
import { trackPoint3, type Acquisition3, type ParallelRef3 } from "./track3";
import { profileRefusal } from "../scene/profile";
import { applyTilt } from "../scene/solid";
import type { Projector } from "../render3d/pick3d";
import {
  PRIORITY,
  characteristicPoints,
  nearestOn,
  onlySnap,
  perpendicularOn,
  tangentsOn,
  type SnapKind,
  type SnapOverride,
  type SnapSettings,
} from "./snap";

/**
 * Object snap in the 3D pane (spec.md §16.6's rule 2).
 *
 * **"Object snaps override the construction plane and return true 3D points."**
 * That is the whole of this module's job, and it is why it exists beside
 * `snap.ts` rather than inside it: the 2D engine works in the pane's PLAN, where
 * every candidate is two numbers and the session drops the answer onto the
 * construction plane. Here a candidate is a point in space, and the answer keeps
 * its height — snapping to an endpoint ten units above the plane yields that
 * endpoint, Z included.
 *
 * **The candidates are the same ones**, which is what stops the two panes
 * disagreeing about where an endpoint is: `characteristicPoints` answers in an
 * entity's OWN coordinates, so placing each one through the frame its normal
 * derives (§16.1) is the entire conversion. Nothing here knows what a midpoint
 * of an elliptical arc is.
 *
 * **Resolved in SCREEN space**, like picking (`pick3d.ts`): the aperture is a
 * radius in pane pixels, so reach stays constant with distance exactly as
 * §16.6's pickbox does. A world-space aperture would magnetize to a far endpoint
 * the drafter cannot see and miss a near one under the cursor.
 *
 * **What the pane cannot DRAW it cannot snap to**, which is §16.6's own sentence
 * and is enforced rather than restated: an entity contributes candidates only if
 * `worldPathsOf` gives it geometry. Text, dimensions, hatches and block
 * references draw nothing here, so Insertion has no candidate; a POINT entity and
 * a construction line draw nothing either, so Node has none. Offering a snap to
 * something invisible would be worse than the absence.
 */
export interface Snap3dCandidate {
  /** In the WORLD — the point itself, not a projection of it. */
  point: Point3;
  kind: SnapKind;
  entityId?: string;
}

export interface Snap3dQuery {
  /** Which types are active — §2.5's per-type toggles. */
  enabled: SnapSettings;
  /**
   * A one-shot type override, or `"none"` to suppress snapping for this pick
   * (spec.md §2.5). Handled here rather than by the pane so the two panes cannot
   * disagree about what an override means.
   */
  override?: SnapOverride | null;
  /**
   * The pick ray, for the candidates that are defined by WHERE THE DRAFTER IS
   * POINTING rather than by the entity alone. Nearest is the only one built.
   */
  ray?: Ray3 | null;
  /** Tessellation tolerance, only so the drawn-geometry test matches the pane. */
  tolerance: number;
  /**
   * The command's previous point, in the construction plane's frame.
   *
   * Perpendicular and Tangent are defined relative to it (§2.5) and are simply
   * absent without one — which is what the override menu means by greying them at
   * a first point.
   */
  base?: Point3 | null;
  /**
   * How to reach an entity by id — §16.6's snapping to a DERIVED solid.
   *
   * An extrusion's cached section is a flattened point loop, and §16.6 forbids
   * answering with a facet. Its PROFILE is still in the drawing though (§16.11
   * consumes it rather than deleting it), curves intact — so what this needs is
   * not a richer solid but a way to reach the thing the solid was made from.
   *
   * Optional, and its absence is the old behaviour: a caller with no drawing to
   * ask gets no candidates on a derived solid, which is what every caller got
   * before this existed.
   */
  lookup?: (id: string) => Entity | undefined;
  /**
   * §6.10's ARRAY items, resolved by the caller.
   *
   * ⚠ A function rather than the drawing, exactly as `lookup` above is and as the
   * 2D engine's own resolver is: an array's sources are entities in the TABLE
   * rather than a definition, and this module has no drawing to ask.
   *
   * Optional, and its absence is the old behaviour — an array offers nothing,
   * which is the honest answer for a caller that cannot place the items rather
   * than a marker over geometry it cannot resolve.
   */
  items?: (e: Entity) => Entity[];
  /**
   * §2.5's tracking snaps, whose lines come from what the drafter has ACQUIRED
   * rather than from any entity near the cursor (`track3.ts`).
   *
   * ⚠ Held by the pane and passed in, exactly as the 2D engine's `acquired` is,
   * so this stays a pure function of its arguments. Absent means no tracking,
   * which is what every caller had before these existed.
   */
  acquired?: readonly Acquisition3[];
  parallelRefs?: readonly ParallelRef3[];
}

/**
 * A solid's MESH is snappable only when the body has no curved edge.
 *
 * §16.6 is explicit that "snapping to a tessellated circular edge must return the
 * true circle's point, not a facet vertex" — the facets are a display artefact
 * (§16.9), and a snap that exposed them would put every dimension a fraction of a
 * sagitta out. A mesh cannot tell a corner from a facet, so a body bounded by
 * PLANES is the only one whose vertices can be taken from it: a box, a wedge and a
 * pyramid, where every vertex of an edge is a genuine corner and every edge
 * midpoint is the midpoint of a real edge.
 *
 * Curved bodies are answered from their PARAMETERS instead (`solidSnaps.ts`) —
 * §16.9's numbers know where the circles are — and everything neither straight nor
 * parametric offers nothing, which §16.6 records with what would clear it.
 */
const STRAIGHT_EDGED = new Set(["box", "wedge", "pyramid"]);

const isStraightEdged = (e: SolidEntity): boolean => STRAIGHT_EDGED.has(e.primitive.kind);

/**
 * One entity's snap candidates, in the WORLD.
 *
 * Exported because it is the half worth testing without a camera: "does a line on
 * a roof offer its endpoints at the height the roof puts them" is a question about
 * geometry, and answering it needs no projector at all.
 */
export function worldSnapCandidates(
  e: Entity,
  enabled: SnapSettings,
  tolerance: number,
  ray?: Ray3 | null,
  /**
   * The command's previous point, in the CONSTRUCTION PLANE's frame — what
   * Perpendicular and Tangent measure from (§2.5). Absent at a first point, where
   * §2.5 says both types are meaningless and the override menu greys them.
   */
  base?: Point3 | null,
  /** §16.6's derived solids — see `Snap3dQuery.lookup`. */
  lookup?: (id: string) => Entity | undefined,
  /** §6.10's ARRAY items, resolved by the caller — see `Snap3dQuery.items`. */
  items?: (e: Entity) => Entity[],
  depth = 0,
): Snap3dCandidate[] {
  /**
   * §6.10's ARRAY answers as its ITEMS do, each in its OWN plane.
   *
   * ⚠⚠ **Arrays were inert here while the 2D pane answered every snap type for
   * one** — `findSnap3d` took a list of entities and no drawing, so nothing could
   * resolve an array's sources. A drafter who learns that an array snaps in plan
   * and finds it dead in 3D has met an inconsistency rather than a design.
   *
   * ⚠⚠ **Expanded HERE rather than by handing the resolver down to
   * `characteristicPoints`, and the difference is a real defect avoided.** The
   * block below places 2D results into THIS entity's plane frame; an array's
   * items keep their own planes, and a source on a different plane from its array
   * would have every candidate placed in the wrong one. Recursing gives each item
   * the whole per-entity routine, frame included.
   *
   * ⚠ Every candidate is re-tagged with the ARRAY's id, as the 2D engine does and
   * for the same reason: the items are transient, so an id naming one dangles.
   */
  if (e.type === "array") {
    if (!items || depth >= 4) return [];
    return items(e)
      .flatMap((item) => worldSnapCandidates(item, enabled, tolerance, ray, base, lookup, items, depth + 1))
      .map((c) => ({ ...c, entityId: e.id }));
  }

  // The drawn-geometry test, and the reason it is a test rather than a list of
  // entity types: `worldPathsOf` is what the pane draws from, so this cannot
  // drift away from what is visible (§16.6).
  if (!worldPathsOf(e, tolerance).length) return [];

  const out: Snap3dCandidate[] = [];
  const push = (kind: SnapKind, point: Point3) => {
    if (enabled[kind]) out.push({ point, kind, entityId: e.id });
  };

  if (e.type === "solid") {
    // §16.6's table, from the primitive: a cylinder's rim centre and quadrants at
    // the TRUE radius, a cone's apex, a sphere's centre. This is the case the
    // mesh cannot answer without exposing its facets.
    if (hasAnalyticSnaps(e)) {
      return solidSnapPoints(e, enabled).map((s) => ({ ...s, entityId: e.id }));
    }
    const derived = extrusionProfileCandidates(e, enabled, tolerance, ray, base, lookup);
    if (derived) return derived.map((c) => ({ ...c, entityId: e.id }));
    if (!isStraightEdged(e)) return [];
    // Already in the world, tilt included — `solidEdgesOf` is the accessor the
    // pane draws a body's edges with, so a corner offered here is a corner drawn
    // there.
    for (const edge of solidEdgesOf(e, tolerance)) {
      for (let i = 0; i < edge.length; i++) {
        push("endpoint", { ...edge[i] });
        const b = edge[i + 1];
        if (!b) continue;
        push("midpoint", {
          x: (edge[i].x + b.x) / 2,
          y: (edge[i].y + b.y) / 2,
          z: (edge[i].z + b.z) / 2,
        });
      }
    }
    return out;
  }

  /**
   * ⚠⚠ A SURFACE is not planar either, and fell into the planar walk below:
   * its NEAREST was the plan outline's nearest, placed at the entity's
   * elevation — a point on no ring of a sloped, raised or tilted sheet. It
   * offers what it offers in plan (NEAREST, on its rings; no characteristic
   * points, and no foot — `perpendicularOn` says why), but on its rings in the
   * WORLD: the point of the drawn ring nearest the pick ray.
   */
  if (e.type === "surface") {
    if (!enabled.nearest || !ray) return out;
    let best: { point: Point3; d: number } | null = null;
    for (const ring of worldPathsOf(e, tolerance)) {
      for (let i = 0; i + 1 < ring.length; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        const along = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
        const hit = nearestOnLineToRay(a, along, ray);
        const t = hit ? Math.max(0, Math.min(1, hit.t)) : 0;
        const point = { x: a.x + along.x * t, y: a.y + along.y * t, z: a.z + along.z * t };
        const d = distanceToRay(point, ray);
        if (!best || d < best.d) best = { point, d };
      }
    }
    if (best) push("nearest", best.point);
    return out;
  }

  // Every other entity is PLANAR (§16.1), so its own coordinates plus its plane
  // are a world point. This is the whole of rule 2 for curve geometry.
  const f = planeFrame(normalOf(e));
  const z = e.elevation ?? 0;
  for (const c of characteristicPoints(e, enabled)) {
    out.push({ point: place(c.point, f, z), kind: c.kind, entityId: e.id });
  }

  // NEAREST needs the ray, and it is exact rather than a walk of the drawn
  // polyline: the ray meets the entity's OWN plane at one point, and the nearest
  // point on the curve to that is the same analytic solve the 2D pane makes. A
  // nearest computed from the tessellation would answer a facet vertex on every
  // curve, which §16.6 forbids for exactly this reason.
  if (enabled.nearest && ray) {
    const inPlane = rayPickOnPlane(ray, f, z);
    const p = inPlane ? nearestOn(e, inPlane) : null;
    if (p) out.push({ point: place(p, f, z), kind: "nearest", entityId: e.id });
  }

  // PERPENDICULAR and TANGENT are measured from the command's previous point
  // (§2.5), so they need it read in the ENTITY's own plane — which is the one
  // conversion that made them look harder here than they are. `unplace` is the
  // whole of it, and the solvers are the 2D engine's, unchanged.
  //
  // ⚠ The base point is dropped onto the entity's plane along its NORMAL rather
  // than being required to lie on it. A perpendicular from a point above a roof to
  // a line on that roof is a question with an answer — the foot of the
  // perpendicular within the plane — and refusing it because the drafter's last
  // point was not coplanar would make both types unusable in three dimensions,
  // which is where they are most wanted.
  if (base && (enabled.perpendicular || enabled.tangent)) {
    const from = unplace(base, f).point;
    if (enabled.perpendicular) {
      // ⚠ Every foot, as the tangent branch below already does — the caller
      // ranks by the cursor, which is what names the edge a pick meant.
      for (const p of perpendicularOn(e, from)) {
        out.push({ point: place(p, f, z), kind: "perpendicular", entityId: e.id });
      }
    }
    if (enabled.tangent) {
      for (const p of tangentsOn(e, from)) {
        out.push({ point: place(p, f, z), kind: "tangent", entityId: e.id });
      }
    }
  }

  return out;
}

/**
 * INTERSECTIONS, which are a question about a PAIR and so cannot come from the
 * per-entity walk above (spec.md §16.6, §2.5).
 *
 * ⚠ **Only COPLANAR pairs**, and that is the honest limit rather than a shortcut:
 * two curves in different planes generally do not meet in space at all, and what a
 * drafter wants where they cross on SCREEN is §16.6's Apparent Intersection —
 * specified there, ranked in tier 1 with this one, and not built. Answering a true
 * Intersection where the curves miss by ten units would be the marker lying about
 * what it found, which §2.5 forbids in as many words.
 *
 * Coplanar means what §16.1 makes it mean and nothing looser: the same canonical
 * NORMAL and the same elevation, tested exactly. That exactness is the reason
 * `canonicalNormal` exists — two entities drawn under one UCS get bitwise-identical
 * normals, so the test says yes for the case a drafter means by it.
 */
/**
 * §16.6's snapping to a DERIVED solid, and the whole of it is one observation:
 * **the curves are still in the drawing.**
 *
 * §16.6 recorded this as blocked, with "carrying the profile's source CURVES
 * rather than its flattened loop" as what would clear it — a change to the solid.
 * It is not, because §16.11 already keeps the profile: "the profile is CONSUMED,
 * not deleted. It stays in the drawing as the solid's editable source." A circle
 * extruded to a column is still a circle sitting invisibly at the column's base,
 * and its centre and quadrants are exact because nothing ever tessellated it.
 *
 * So the base section's candidates ARE the profile's own, through the ordinary
 * curve path this module already has — `characteristicPoints` in the entity's own
 * coordinates, placed through the frame its normal derives. Nothing here knows
 * what a quadrant of an ellipse is, which is the point.
 *
 * ⚠ **They coincide because §3.10 keeps them coinciding.** The cached loop is
 * re-derived as `toLocal(at, rotation, profileLoop(profile))`, so the base
 * section is exactly where the profile is, and the transform commands carry the
 * profile along. "A solid's section is wherever its profile is" (§16.11) is a
 * fact this relies on rather than a coincidence it exploits.
 *
 * **The TOP is offered too**, translated by the slide and the height — an
 * extrusion's top face is the base rigidly moved, so every candidate moves with
 * it and stays exact. ⚠ **Except under a TAPER**, where the top is the section
 * offset perpendicularly along every edge (§16.11) and is a different curve: a
 * translated circle would be the right centre at the wrong radius, which is the
 * facet problem again wearing a different hat. Tapered extrusions offer the base
 * only, and that is a stated absence.
 *
 * **Only an EXTRUSION**, and the others each have their own reason:
 * - a **REVOLUTION**'s profile is an edge of the body only when the sweep is
 *   partial; turned through a full circle it is interior, and offering it would
 *   be snapping to a curve that is not there;
 * - a **SWEEP**'s section is placed on the path with an alignment of its own, so
 *   the profile's world position is NOT where the section is;
 * - a **LOFT**'s intermediate sections bound nothing at all;
 * - a **BOOLEAN**'s edges are not any operand's profile — that is what the
 *   operation did to them.
 * - and an extrusion made from a §16.11 REGION has no profile entity to ask,
 *   which falls out here as `lookup` returning nothing.
 *
 * Returns null — not `[]` — when this is not a case it handles, so the caller can
 * tell "no candidates" from "not mine" and fall through to the mesh.
 */
function extrusionProfileCandidates(
  e: SolidEntity,
  enabled: SnapSettings,
  tolerance: number,
  ray: Ray3 | null | undefined,
  base: Point3 | null | undefined,
  lookup: ((id: string) => Entity | undefined) | undefined,
): Snap3dCandidate[] | null {
  const p = e.primitive;
  if (p.kind !== "extrusion" || !lookup) return null;
  const profile = lookup(p.profileId);
  if (!profile || profileRefusal(profile)) return null;

  // ⚠ No "and it produced something" guard, deliberately: an empty result here
  // and falling through are the same answer, because an extrusion is not
  // straight-edged either. A mutation run proved it equivalent, so the branch is
  // gone rather than kept and explained.
  const atBase = worldSnapCandidates(profile, enabled, tolerance, ray, base, lookup);
  if (p.taper) return tilted(e, atBase);

  // The slide is a DIRECTION in the solid's local frame, so it turns with the
  // solid — the same rotation `solid.ts` applies to it when it builds the ring,
  // and getting it from there rather than restating it is what keeps the snap on
  // the edge that is drawn.
  const cos = Math.cos(e.rotation);
  const sin = Math.sin(e.rotation);
  const dx = p.slide ? p.slide.x * cos - p.slide.y * sin : 0;
  const dy = p.slide ? p.slide.x * sin + p.slide.y * cos : 0;
  return tilted(e, [
    ...atBase,
    ...atBase.map((c) => ({
      ...c,
      point: { x: c.point.x + dx, y: c.point.y + dy, z: c.point.z + p.height },
    })),
  ]);
}

/**
 * §16.13's TILT, applied LAST to a whole candidate set.
 *
 * ⚠⚠ **The profile knows nothing about the tilt, and that is why this is needed
 * rather than obvious.** Everything above builds the rings in the body's UPRIGHT
 * frame — the profile sits where it was drawn, and the top is the base plus the
 * height along local Z — which is exactly how `solidEdges` builds a body before
 * `solidEdgesOf` turns it. Tilting at the end is therefore not a correction
 * applied to two places; it is the same final step the drawing accessor takes,
 * and it is what makes `entity.ts`'s promise true here: *"a tilted body cannot
 * come out turned in one view and upright in another."*
 *
 * ⚠ Both exits go through it, including the TAPER's early return — that one is a
 * separate `return` above and a fix written only for the pair below it would
 * leave a tapered body's snaps upright, which is the same defect wearing the same
 * hat one branch along.
 *
 * Wrapped as one-point loops because `applyTilt` speaks loops, which is
 * `solidSnaps.ts`'s reasoning and its exact idiom: the alternative is a second
 * copy of the rotation, and a second copy is what put the snaps in the wrong
 * place to begin with.
 */
function tilted(e: SolidEntity, cands: Snap3dCandidate[]): Snap3dCandidate[] {
  if (!cands.length) return cands;
  const turned = applyTilt(
    cands.map((c) => [c.point]),
    e.at,
    e.elevation ?? 0,
    e.tilt,
  );
  return cands.map((c, i) => ({ ...c, point: turned[i][0] }));
}

export function intersectionCandidates(
  entities: readonly Entity[],
  tolerance: number,
): Snap3dCandidate[] {
  const out: Snap3dCandidate[] = [];
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      const a = entities[i];
      const b = entities[j];
      if (!coplanar(a, b)) continue;
      const f = planeFrame(normalOf(a));
      const z = a.elevation ?? 0;
      for (const p of intersectEntities(a, b, tolerance)) {
        out.push({ point: place(p, f, z), kind: "intersection" });
      }
    }
  }
  return out;
}

/**
 * §16.6's APPARENT INTERSECTION: where two entities cross IN THE VIEW and not in
 * space.
 *
 * "It returns the point on the entity NEARER THE CAMERA, and its marker is
 * visually distinct from a true Intersection so the two are never confused."
 *
 * **It is a screen-space question and is answered in screen space**, which is what
 * makes it this pane's snap rather than the engine's: the crossing exists because
 * of where the camera is, so the projected segments are what cross, and the answer
 * is the 3D point that projects there. Both entities have one; §16.6 says which to
 * return, and the reason is the same one picking gives — the near one is the thing
 * the drafter is pointing at.
 *
 * ⚠ **A crossing whose two points COINCIDE is a real intersection**, and it is
 * dropped here rather than offered twice: `intersectionCandidates` has already
 * produced it, in tier 0, with the marker that says the curves genuinely meet. Two
 * markers on one point, one of them lying, is exactly what §2.5 forbids.
 *
 * Only segments near the cursor are paired, which is what keeps this affordable:
 * an apparent intersection is only ever wanted where the drafter is pointing, so
 * the aperture bounds the work rather than the drawing's size doing it.
 */
export function apparentIntersections(
  entities: readonly Entity[],
  project: Projector,
  at: Point,
  aperturePx: number,
  tolerance: number,
): Snap3dCandidate[] {
  /** A projected segment that passes near the cursor, with its 3D ends. */
  const near: { id: string; a: Projected3; b: Projected3 }[] = [];
  for (const e of entities) {
    for (const path of worldPathsOf(e, tolerance)) {
      let prev = { s: project(path[0]), w: path[0] };
      for (let i = 1; i < path.length; i++) {
        const next = { s: project(path[i]), w: path[i] };
        const box = {
          minX: Math.min(prev.s.x, next.s.x) - aperturePx,
          maxX: Math.max(prev.s.x, next.s.x) + aperturePx,
          minY: Math.min(prev.s.y, next.s.y) - aperturePx,
          maxY: Math.max(prev.s.y, next.s.y) + aperturePx,
        };
        if (at.x >= box.minX && at.x <= box.maxX && at.y >= box.minY && at.y <= box.maxY) {
          near.push({ id: e.id, a: prev, b: next });
        }
        prev = next;
      }
    }
  }

  const out: Snap3dCandidate[] = [];
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const p = near[i];
      const q = near[j];
      // Two segments of ONE entity crossing in the view is that entity seen
      // through itself — a helix from the side, a folded polyline — and offering
      // it would put a marker on every self-overlap in the model.
      if (p.id === q.id) continue;
      const hit = crossParams(p.a.s, p.b.s, q.a.s, q.b.s);
      if (!hit) continue;
      const onP = lerp3(p.a.w, p.b.w, hit.t);
      const onQ = lerp3(q.a.w, q.b.w, hit.u);
      const gap = Math.hypot(onP.x - onQ.x, onP.y - onQ.y, onP.z - onQ.z);
      // They MEET: a true intersection, already offered by the coplanar solve with
      // the marker that says so.
      if (gap <= tolerance) continue;
      const depthP = p.a.s.depth + (p.b.s.depth - p.a.s.depth) * hit.t;
      const depthQ = q.a.s.depth + (q.b.s.depth - q.a.s.depth) * hit.u;
      out.push({
        point: depthP <= depthQ ? onP : onQ,
        kind: "apparent",
        entityId: depthP <= depthQ ? p.id : q.id,
      });
    }
  }
  return out;
}

/** A world point and where it projects, kept together while pairing segments. */
interface Projected3 {
  s: { x: number; y: number; depth: number };
  w: Point3;
}

const lerp3 = (a: Point3, b: Point3, t: number): Point3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/**
 * Where two screen segments cross, as a parameter along each, or null.
 *
 * Both parameters are needed rather than the point: the point is wanted in THREE
 * dimensions, on each entity, and a parameter is what carries a 2D crossing back
 * to the 3D geometry it came from.
 */
function crossParams(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): { t: number; u: number } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  // Parallel on screen: no crossing, or an overlap with no single point to name.
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denom;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/**
 * The best snap under `at`, or null — §16.6's rule 2, resolved in screen space.
 *
 * Tiers first and distance only within a tier, which is §2.5's rule and is read
 * from the same table the 2D engine reads. Ranking by distance alone would let
 * Nearest swallow every endpoint here exactly as it would there.
 */
export function findSnap3d(
  entities: Iterable<Entity>,
  project: Projector,
  at: Point,
  aperturePx: number,
  q: Snap3dQuery,
): Snap3dCandidate | null {
  if (aperturePx <= 0) return null;
  // `"none"` is not the same as no override: it suppresses snapping for this one
  // pick (spec.md §2.5), which is what the override menu's None entry is for.
  //
  // ⚠ This line is NOT load-bearing, and that is worth saying rather than leaving
  // to be discovered: `onlySnap("none")` happens to mask every real kind off, so
  // the answer below would be null anyway. A mutation run proved it — deleting
  // this changed no test, because it changes no answer. It stays because the
  // intent should be stated rather than derived from an accident of the mask, and
  // because it skips the walk over every entity.
  if (q.override === "none") return null;
  const enabled = q.override ? onlySnap(q.override) : q.enabled;

  let best: Snap3dCandidate | null = null;
  // Tier, then screen distance, then DEPTH — the third key is this pane's own
  // addition and it is the same rule cycling follows: with two corners under one
  // cursor, the near body is the one being pointed at (§16.6). In the 2D pane
  // there is nothing to break that tie with.
  let bestKey: [number, number, number] = [Infinity, Infinity, Infinity];
  const list = [...entities];
  const consider = (c: Snap3dCandidate) => {
    const s = project(c.point);
    const d = Math.hypot(s.x - at.x, s.y - at.y);
    if (d > aperturePx) return;
    const key: [number, number, number] = [PRIORITY[c.kind], d, s.depth];
    if (key[0] < bestKey[0] ||
        (key[0] === bestKey[0] && (key[1] < bestKey[1] ||
          (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
      best = c;
      bestKey = key;
    }
  };
  /**
   * §2.5's TRACKING snaps — EXTENSION and PARALLEL, the two that fire where there
   * is no entity at all (`track3.ts`).
   *
   * ⚠⚠ Gathered here rather than in the per-entity walk below, and that is not a
   * tidiness choice: their answers lie off every entity, so a producer inside the
   * walk would need an entity near the cursor to be reached at all — which is
   * precisely the trap that made Extension unreachable in the 2D engine until
   * somebody noticed, and the same one Parallel met there a day later.
   *
   * ⚠ EXTENSION is ONE-SIDED: `t > 0` is beyond the acquired endpoint, and the
   * other side is back along the entity, which is the Nearest snap — its own
   * tier, off by default, and not something a drafter who enabled Extension
   * asked for. Parallel runs both ways, because a reference direction has no
   * preferred end.
   */
  if (enabled.extension && q.acquired?.length) {
    for (const a of q.acquired) {
      const hit = trackPoint3(a.at, a.dir, project, at);
      if (hit && hit.t > 1e-9) {
        consider({ point: hit.point, kind: "extension", entityId: a.entityId });
      }
    }
  }
  if (enabled.parallel && q.base && q.parallelRefs?.length) {
    for (const r of q.parallelRefs) {
      const hit = trackPoint3(q.base, r.dir, project, at);
      // Nothing AT the base point — that point is already placed, and a marker
      // there would let a tier-2 type answer a pick meaning "no distance at all".
      if (hit && Math.abs(hit.t) > 1e-9) {
        consider({ point: hit.point, kind: "parallel", entityId: r.entityId });
      }
    }
  }
  // INTERSECTIONS are a question about a pair, so they are gathered once over the
  // whole set rather than per entity (§2.5's own structure, in three dimensions).
  if (enabled.intersection) {
    for (const c of intersectionCandidates(list, q.tolerance)) consider(c);
  }
  // §16.6's APPARENT intersection, which needs the projector as well as the pair —
  // the crossing exists because of where the camera is.
  if (enabled.apparent) {
    for (const c of apparentIntersections(list, project, at, aperturePx, q.tolerance)) {
      consider(c);
    }
  }
  for (const e of list) {
    for (const c of worldSnapCandidates(e, enabled, q.tolerance, q.ray, q.base, q.lookup, q.items)) {
      consider(c);
    }
  }
  return best;
}
