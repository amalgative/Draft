import { t } from "../../i18n/t";
import {
  bsplineOf,
  isOnWorldPlane,
  normalOf,
  splineOf,
  type Entity,
  type FitPointSpline,
} from "./entity";
import { bsplineDeriv, domainOf } from "../geometry/bspline";
import { splineTangentAt } from "../geometry/spline";
import {
  canonicalNormal,
  isWorldNormal,
  normalize3,
  place,
  planeFrame,
  planPickOnPlane,
  planProjection,
  rayPickOnPlane,
  sameNormal,
  unplace,
  WORLD_NORMAL,
  type PlaneFrame,
  type Point3,
  type Ray3,
} from "../geometry/plane";
import { applyToPoint } from "../geometry/mat";
import { applyTilt, isUpright, type Quaternion } from "./solid";
import { angleTo, normalizeAngle, pt, type Point } from "../geometry/vec";

/**
 * The user coordinate system (spec.md §16.3, closing §14 gap 2).
 *
 * A UCS is a frame a drafter types and draws in: an origin, a construction-plane
 * NORMAL, and a direction for X within that plane, with Y a quarter turn CCW
 * from it. **The World UCS is the WCS**, and §16.3's closing line is the
 * contract this module keeps — "when the UCS is World, every behaviour specified
 * in §1 through §13 is unchanged". Every conversion below is the identity for
 * it, and every consumer therefore behaves exactly as it did before this
 * existed.
 *
 * **The plane is stored as a normal and the in-plane X as an ANGLE from the
 * plane's own derived axis** (`geometry/plane.ts`). That is not a space saving:
 * it is what makes a tilted UCS and the entities drawn in it speak the same
 * language. §16.1's entity plane derives its in-plane axes from a normal, so an
 * entity's coordinates are expressed in `planeFrame(normal)` — and a UCS whose
 * X is a rotation within that same frame converts to it with one turn, with no
 * frame to store and nothing that can drift out of step. On the world plane the
 * derived X axis IS world +X, so `angle` keeps the exact meaning it had when
 * this module was planar and no stored drawing changes.
 *
 * **The currency of the conversions below is IN-PLANE coordinates, not world
 * ones.** `toUcs`/`fromUcs` move between a UCS coordinate and the construction
 * plane's own frame — which is the frame the entities drawn on it store their
 * points in. Getting from there to the world is `place`, and to the 2D pane is
 * `projectToPlan`; neither belongs to the UCS.
 */
export interface Ucs {
  /** Null for the unnamed working frame; a name once saved (§16.3 Named). */
  readonly name: string | null;
  /** The frame's origin, in WORLD coordinates. */
  readonly origin: Point3;
  /**
   * The construction plane's normal — the frame's Z axis, by the right-hand
   * rule. Canonical (see `canonicalNormal`), so coplanarity with the entities
   * drawn in this frame is an exact test.
   */
  readonly normal: Point3;
  /**
   * Bearing of the frame's X axis WITHIN the plane, radians CCW, measured from
   * the plane's own derived X axis. On the world plane that axis is world +X.
   */
  readonly angle: number;
}

export const WORLD_UCS: Ucs = {
  name: "World",
  origin: { x: 0, y: 0, z: 0 },
  normal: WORLD_NORMAL,
  angle: 0,
};

/** Is this the world frame — the state a 2D drawing never leaves? */
export const isWorldUcs = (u: Ucs): boolean =>
  u.origin.x === 0 &&
  u.origin.y === 0 &&
  u.origin.z === 0 &&
  u.angle === 0 &&
  isWorldNormal(u.normal);

/** Is the construction plane tilted off the plan? */
export const isTiltedUcs = (u: Ucs): boolean => !isWorldNormal(u.normal);

/**
 * Is this entity on the plane the drafter is working on (§16.1)?
 *
 * ⚠⚠ **ONE definition, because two consumers must not disagree about it.**
 * `requireSamePlane` uses it to decide whether a modify command may touch an
 * entity, and `Drawing.grippable` uses it to decide whether that entity is
 * offered grips. A grip a drafter can drag onto an entity the command layer then
 * refuses is worse than no grip: the refusal arrives after the gesture.
 *
 * ⚠ **Parallel planes count as the same plane**, because only the NORMAL is
 * compared. That is `requireSamePlane`'s existing meaning rather than a choice
 * made here — two entities at different elevations on parallel planes share a
 * frame, so the arithmetic that made cross-plane editing unsafe is exact between
 * them. Extracting the predicate inherits that definition deliberately; changing
 * it is a change to both callers at once, which is the point.
 */
export const onConstructionPlane = (e: Entity, u: Ucs): boolean =>
  isTiltedUcs(u) ? sameNormal(normalOf(e), u.normal) : isOnWorldPlane(e);

/**
 * The plane the UCS's XY sits on, as a derived frame — the SAME frame the
 * entities drawn in this UCS store their coordinates in (§16.1).
 */
export const ucsPlane = (u: Ucs): PlaneFrame => planeFrame(u.normal);

/**
 * Where the construction plane sits along its own normal.
 *
 * §16.8's ELEV is measured FROM the UCS XY plane, so the elevation an entity
 * ends up carrying is this plus the current elevation. On the world plane with
 * an origin in the plan it is zero, which is what makes ELEV mean today exactly
 * what it meant yesterday.
 */
export const ucsPlaneElevation = (u: Ucs): number =>
  u.origin.x * u.normal.x + u.origin.y * u.normal.y + u.origin.z * u.normal.z;

/** The UCS origin's position within its own plane. */
const originInPlane = (u: Ucs): Point => unplace(u.origin, ucsPlane(u)).point;

/** An in-plane point, in UCS coordinates. */
export function toUcs(u: Ucs, p: Point): Point {
  const o = originInPlane(u);
  const dx = p.x - o.x;
  const dy = p.y - o.y;
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  // Rotate by MINUS the frame's angle: the inverse of `fromUcs` below.
  return pt(dx * c + dy * s, -dx * s + dy * c);
}

/** A UCS point, in the construction plane's own coordinates. */
export function fromUcs(u: Ucs, p: Point): Point {
  const o = originInPlane(u);
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  return pt(o.x + p.x * c - p.y * s, o.y + p.x * s + p.y * c);
}

/**
 * A bearing typed in the UCS, as an in-plane bearing.
 *
 * Directions rotate and do NOT translate — the distinction that makes `@10<45`
 * mean forty-five degrees off the frame's X axis rather than off the plane's.
 */
export const angleFromUcs = (u: Ucs, a: number): number => a + u.angle;
export const angleToUcs = (u: Ucs, a: number): number => a - u.angle;

/**
 * The construction plane a point pick lands on: the UCS XY plane, offset along
 * its own normal by §16.8's current elevation.
 *
 * On the world plane the offset does not move a plan point at all, which is why
 * ELEV has never had to be part of this conversation before. On a tilted plane
 * it does: raising the working plane on a slope slides everything drawn on it
 * sideways in the top view, exactly as a roof's plan outline moves as it rises.
 */
export const constructionElevation = (u: Ucs, currentElevation: number): number =>
  ucsPlaneElevation(u) + currentElevation;

/**
 * Where a 2D-pane cursor lands on the construction plane, in the plane's own
 * coordinates — §16.6's rule 1 for the one camera the 2D pane has.
 *
 * Null when the plane is too near EDGE-ON to answer (§16.3), which is a refusal
 * with a reason rather than an unbounded number.
 */
export const planToPlane = (u: Ucs, currentElevation: number, plan: Point): Point | null =>
  planPickOnPlane(plan, ucsPlane(u), constructionElevation(u, currentElevation));

/**
 * Where a pick RAY lands on the construction plane, in the plane's own
 * coordinates — §16.6's rule 1 for a pane whose camera can point anywhere.
 *
 * The sibling of `planToPlane` above and the same rule: that one's ray runs
 * straight down. Null when the ray is too near parallel to the plane, which is
 * the edge-on refusal generalised — a 3D pane looking ALONG the construction
 * plane can no more resolve a pick on it than the 2D pane can on a vertical one.
 *
 * ⚠ Note which way the two refusals point. A wall (normal (0, −1, 0)) is edge-on
 * to the 2D pane and refuses every pick there; from a 3D pane looking at it, it
 * answers normally. Being unable to pick is a fact about the CAMERA and the
 * plane together, never about the plane alone.
 */
export const rayToPlane = (u: Ucs, currentElevation: number, ray: Ray3): Point | null =>
  rayPickOnPlane(ray, ucsPlane(u), constructionElevation(u, currentElevation));

/**
 * A WORLD point as a point prompt's answer: in-plane coordinates, plus §16.2's
 * Z — how far off the construction plane it is.
 *
 * What object snap in the 3D pane needs (§16.6 rule 2): a snap returns a true 3D
 * point, which may be nowhere near the plane the drafter is working on, and a
 * command's currency is in-plane coordinates plus that offset. `z` is measured
 * from the UCS XY plane, exactly as §16.8's ELEV is and as a typed third ordinate
 * is, so a command reading `z ?? currentElevation` cannot tell where the number
 * came from.
 */
export const worldToPlane = (u: Ucs, p: Point3): { point: Point; z: number } => {
  const { point, elevation } = unplace(p, ucsPlane(u));
  return { point, z: elevation - ucsPlaneElevation(u) };
};

/** The inverse: a construction-plane point as the 2D pane sees it. */
export const planeToPlan = (u: Ucs, currentElevation: number, p: Point): Point =>
  applyToPoint(planProjection(ucsPlane(u), constructionElevation(u, currentElevation)), p);

/**
 * A point a command received, in the WORLD.
 *
 * Point results are construction-plane coordinates (§16.1), and the few things
 * that need a genuine world position — a UCS origin, a frame built from three
 * picks — go through here rather than each rebuilding the frame.
 */
export const worldPoint = (u: Ucs, p: Point, elevation: number): Point3 =>
  place(p, ucsPlane(u), elevation);

/** The UCS's own axes in WORLD space — X, Y and the normal. */
export function ucsFrame(u: Ucs): PlaneFrame {
  const f = ucsPlane(u);
  const c = Math.cos(u.angle);
  const s = Math.sin(u.angle);
  const combine = (a: number, b: number): Point3 => ({
    x: f.x.x * a + f.y.x * b,
    y: f.x.y * a + f.y.y * b,
    z: f.x.z * a + f.y.z * b,
  });
  return { x: combine(c, s), y: combine(-s, c), z: f.z };
}

/**
 * A frame from an origin, an X direction and a normal — the general
 * constructor, and the one every tilted option below is expressed through.
 *
 * The X direction is projected onto the plane rather than being required to lie
 * in it, so a caller that has two picked directions does not have to make them
 * perpendicular first. Returns null when there is nothing to build a frame from:
 * a degenerate normal, or an X direction that IS the normal.
 */
export function ucsFromAxes(origin: Point3, xDir: Point3, normal: Point3): Ucs | null {
  const n = normalize3(normal);
  if (!n) return null;
  const z = canonicalNormal(n);
  const f = planeFrame(z);
  // The X direction read in the plane's own frame — which drops its out-of-plane
  // component, i.e. projects it — and then read as an angle from the derived X.
  const inPlane = unplace(xDir, f).point;
  if (inPlane.x === 0 && inPlane.y === 0) return null;
  /**
   * ⚠⚠ **The angle is snapped for exactly the reason `canonicalNormal` snaps the
   * normal, and it was not.** A caller with an axis-aligned frame arrives here
   * carrying trigonometric dust: `UCS View` on the top preset — azimuth −90°,
   * elevation at the pole — produces `cos(−π/2) = 6.12e-17`, so the angle came
   * out `6.12e-17` while the normal was snapped to an exact `(0, 0, 1)`.
   *
   * That is not cosmetic. `isWorldUcs` tests `angle === 0`, so a frame that IS
   * the world frame answered NO — and §16.3's rule is that a drafter must never
   * have to *test* which frame they are typing into. Driving the running
   * application is what found it: it reported *"UCS: origin 0.0000, 0.0000,
   * 0.0000, X axis at 0°"* where it should have said *"UCS is World."*, the
   * displayed angle having rounded the dust away while the comparison could not.
   *
   * Normalising before snapping is what makes the axis-aligned cases exact: the
   * projection is not a unit vector, so a bare component test would depend on
   * how long the caller's X happened to be. The 1e-12 window is `canonicalNormal`'s
   * own, and the argument for it is the one written there.
   */
  const len = Math.hypot(inPlane.x, inPlane.y);
  const snap = (v: number): number =>
    Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v;
  return {
    name: null,
    origin: { ...origin },
    normal: z,
    angle: normalizeAngle(Math.atan2(snap(inPlane.y / len), snap(inPlane.x / len))),
  };
}

/** Move the origin, keeping the axis directions — §16.3's Origin option. */
export const withOrigin = (u: Ucs, origin: Point3): Ucs => ({
  name: null,
  origin: { ...origin },
  normal: u.normal,
  angle: u.angle,
});

/** Turn about the frame's own Z axis — §16.3's Z option. */
export const rotatedAboutZ = (u: Ucs, delta: number): Ucs => ({
  name: null,
  origin: { ...u.origin },
  normal: u.normal,
  angle: normalizeAngle(u.angle + delta),
});

/**
 * Turn about the frame's own X or Y axis — §16.3's X and Y options, and the
 * first thing in this project that can TILT a construction plane.
 *
 * Both are one rotation of the frame's own axes, so they share an
 * implementation: rotating about X turns Y toward Z, rotating about Y turns Z
 * toward X, and in each case the new normal and the new in-plane X are read back
 * out through `ucsFromAxes`. Composing the two through the general constructor
 * rather than writing new-normal formulae is what keeps the derived-axis
 * convention in ONE place — the alternative is a second derivation that agrees
 * with `planeFrame` until it doesn't.
 */
function rotatedAboutAxis(u: Ucs, axis: "x" | "y", delta: number): Ucs {
  const f = ucsFrame(u);
  const c = Math.cos(delta);
  const s = Math.sin(delta);
  const mix = (a: Point3, b: Point3, ka: number, kb: number): Point3 => ({
    x: a.x * ka + b.x * kb,
    y: a.y * ka + b.y * kb,
    z: a.z * ka + b.z * kb,
  });
  // About X: (Y, Z) turn into each other and X is fixed.
  // About Y: (Z, X) turn into each other and Y is fixed.
  const nextX = axis === "x" ? f.x : mix(f.z, f.x, s, c);
  const nextZ = axis === "x" ? mix(f.y, f.z, -s, c) : mix(f.z, f.x, c, -s);
  return ucsFromAxes(u.origin, nextX, nextZ) ?? u;
}

export const rotatedAboutX = (u: Ucs, delta: number): Ucs => rotatedAboutAxis(u, "x", delta);
export const rotatedAboutY = (u: Ucs, delta: number): Ucs => rotatedAboutAxis(u, "y", delta);

/**
 * §16.3's 3point: an origin, a point on the positive X axis, and a point on the
 * positive-Y SIDE. "The general case, and the one worth learning."
 *
 * **It builds a TILTED frame when the three picks are not level**, which is what
 * the entity plane bought: the normal is X × (the third pick's direction), so
 * three points on a roof name the roof. Before §16.1's plane existed this could
 * only name a bearing, and a Y pick taken clockwise had to be REFUSED as a frame
 * whose Z pointed into the page with nowhere to record it. That refusal is gone,
 * and its disappearance is the point: a plane facing away from the viewer is now
 * an ordinary plane, and geometry drawn on it reads mirrored in the top view for
 * the same honest reason writing on the underside of a sheet of glass does.
 *
 * Returns a reason rather than null, because both remaining failures are ones a
 * drafter can act on and neither is obvious from what happened on screen.
 */
export function ucsFrom3Points(
  origin: Point3,
  onX: Point3,
  onPositiveY: Point3,
): { ucs: Ucs } | { refusal: string } {
  const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const xDir = normalize3(sub(onX, origin));
  if (!xDir) {
    return { refusal: t("ucs.refuse.xIsOrigin") };
  }
  const toY = sub(onPositiveY, origin);
  const normal: Point3 = {
    x: xDir.y * toY.z - xDir.z * toY.y,
    y: xDir.z * toY.x - xDir.x * toY.z,
    z: xDir.x * toY.y - xDir.y * toY.x,
  };
  const built = ucsFromAxes(origin, xDir, normal);
  if (!built) {
    return { refusal: t("ucs.refuse.onXAxis") };
  }
  return { ucs: built };
}

/**
 * §16.3's Object: adopt a picked entity's own orientation.
 *
 * The origin and the X direction each come from whatever the entity's geometry
 * makes them mean — a line's start and its direction, a circle's centre and the
 * world X (a circle has no bearing of its own to adopt), text's insertion point
 * and its rotation. Anything with no orientation to lend says so.
 *
 * **The entity's PLANE comes too** (§16.1), and it costs nothing: an entity's
 * bearings are already measured from its plane's derived X axis, which is
 * exactly what `Ucs.angle` means — so the angle each case computes passes
 * straight through, and pointing UCS Object at a circle on a sloping roof puts
 * the drafter on the roof.
 */
export function ucsFromObject(e: Entity): { ucs: Ucs } | { refusal: string } {
  const n = normalOf(e);
  const f = planeFrame(n);
  const elevation = e.elevation ?? 0;
  const frame = (origin: Point, angle: number): { ucs: Ucs } => ({
    ucs: {
      name: null,
      origin: place(origin, f, elevation),
      normal: n,
      angle: normalizeAngle(angle),
    },
  });
  switch (e.type) {
    // Its through point and its direction, which is exactly what a construction
    // line is FOR: drawing one at the angle you mean to work at and adopting it
    // is the shortest route to a rotated frame (§16.3).
    case "xline":
      return frame(e.at, Math.atan2(e.dir.y, e.dir.x));
    case "line":
      return frame(e.a, angleTo(e.a, e.b));
    case "spline": {
      // The first point and the direction of the curve leaving it — which is
      // the tangent, not the chord to the second point: those differ, and the
      // tangent is what the curve actually does there.
      const [a] = e.points;
      if (!a) return { refusal: "that spline has no points." };
      // ⚠ The NURBS' own derivative at its start, not the fit-point curve's.
      const dir = e.nurbs
        ? bsplineDeriv(bsplineOf(e.nurbs), domainOf(bsplineOf(e.nurbs))[0])
        : splineTangentAt(splineOf(e as FitPointSpline), 0);
      return frame(a, Math.atan2(dir.y, dir.x));
    }
    case "polyline": {
      const [a, b] = e.vertices;
      if (!b) return { refusal: "that polyline has only one vertex." };
      return frame(a, angleTo(a, b));
    }
    // §5.14: the first edge of the OUTER loop, which is the polyline answer
    // applied to the boundary a drafter can see. A hole's edge would align the
    // UCS to a feature rather than to the shape.
    case "region": {
      const [a, b] = e.loops[0] ?? [];
      if (!a || !b) return { refusal: "that region has no boundary edge." };
      return frame(a, angleTo(a, b));
    }
    case "point":
      // A position and no direction: UCS Object takes its axes FROM the object,
      // and a point has none to give. Moving the origin to it is `UCS Origin`,
      // which is a different request and already exists.
      return { refusal: t("ucs.refuse.pointNoDirection") };
    case "circle":
    case "arc":
      // A circle has no bearing of its own; an ARC does have endpoints, but
      // adopting one would make the frame depend on which way round it happens
      // to be stored — see the CCW convention in `arc.ts`. Both take the centre
      // and leave the axes alone, which is what other CAD programs do.
      return frame(e.center, 0);
    case "ellipse":
      // Unlike a circle, an ellipse HAS a direction: its major axis. Adopting it
      // is the whole reason a drafter would point at one.
      return frame(e.center, Math.atan2(e.major.y, e.major.x));
    case "text":
      return frame(e.at, e.rotation);
    case "table":
      // Its top-left corner and its rotation — the same answer text gives, and
      // the useful one: aligning the frame to a schedule is how a drafter draws
      // a note that lines up with it.
      return frame(e.at, e.rotation);
    case "blockref":
      return frame(e.at, e.rotation);
    case "image":
      // ⚠ An image has a frame and it is the useful one, exactly as the
      // underlay's is: squaring the UCS to a scanned detail that was placed
      // crooked is the same operation on the same kind of object.
      // ⚠ The angle comes from `u` rather than a stored rotation, because the
      // placement has no rotation field — the two edge vectors ARE the
      // orientation, and `u`'s direction is the frame's x axis by construction.
      return frame(e.at, Math.atan2(e.u.y, e.u.x));

    case "underlay":
      // §7.5b's page HAS a frame of its own, and it is the useful one: aligning
      // the UCS to an underlay is how a drafter squares the drawing up to a
      // scanned sheet that was not placed straight. Unlike a hatch, which
      // refuses just below, there is a real origin and a real axis to give.
      return frame(e.at, e.rotation);
    case "surface":
    case "solid": {
      // Its own placement frame: the base point, and `tilt·R(rotation)`.
      //
      // ⚠⚠ The TILT was not read, for a solid or (once it had one, 2026-10-06)
      // a surface: UCS Object on a body tipped onto a slope put the drafter on
      // the plan at its bearing, not on the body. Upright, the plan frame is
      // the whole answer and is kept exactly as it was.
      if (isUpright(e.tilt)) return frame(e.at, e.rotation);
      const q = e.tilt as Quaternion;
      const [x] = applyTilt([[{ x: Math.cos(e.rotation), y: Math.sin(e.rotation), z: 0 }]], pt(0, 0), 0, q);
      const [z] = applyTilt([[{ x: 0, y: 0, z: 1 }]], pt(0, 0), 0, q);
      const normal = canonicalNormal(z[0]);
      const tf = planeFrame(normal);
      const ex = x[0];
      return {
        ucs: {
          name: null,
          origin: { x: e.at.x, y: e.at.y, z: elevation },
          normal,
          angle: normalizeAngle(
            Math.atan2(
              ex.x * tf.y.x + ex.y * tf.y.y + ex.z * tf.y.z,
              ex.x * tf.x.x + ex.y * tf.x.y + ex.z * tf.x.z,
            ),
          ),
        },
      };
    }
    case "array":
      return frame(e.at, e.params.kind === "rectangular" ? e.params.angle : 0);
    case "dimension":
      return { refusal: "a dimension is annotation — it borrows its frame from the geometry it measures." };
    case "hatch":
      return { refusal: "a hatch has no frame of its own; point at its boundary instead." };
    case "viewport":
      return { refusal: "a viewport is a window onto the drawing rather than geometry." };
  }
}

/**
 * The per-drawing UCS state: what is current, what is saved, and where it has
 * been.
 *
 * The HISTORY is per-session and deliberately not saved (§16.3), so it lives
 * here rather than in the file; the NAMED table is part of the drawing, because
 * a frame worth naming is worth reopening the file with.
 */
export class UcsState {
  private currentUcs: Ucs = WORLD_UCS;
  /**
   * §16.3's **Dynamic UCS**: a frame borrowed for the duration of one command.
   *
   * ⚠⚠ **It overrides `current` on purpose, and that is what makes the feature
   * one field rather than a migration.** Fifty-three places read
   * `drawing.ucs.current` — the grid, the snaps, the coordinate readout, the
   * ray-to-plane resolution in both panes, and the normal stamped onto new
   * geometry — and every one of them SHOULD follow a temporary plane while it is
   * in force. A separate "effective plane" accessor would have meant classifying
   * all fifty-three by hand, which is precisely the count-of-one-thing-read-as-
   * another this project keeps recording.
   *
   * **And it still "never becomes the current UCS"** (§16.3's words), because it
   * bypasses `set()`: no history entry, so `UCS Previous` cannot step into it,
   * and `snapshot()` reads `currentUcs` directly, so a save during a hover
   * writes the frame the drafter actually chose.
   */
  private temporaryUcs: Ucs | null = null;
  private readonly past: Ucs[] = [];
  private readonly named = new Map<string, Ucs>();

  get current(): Ucs {
    return this.temporaryUcs ?? this.currentUcs;
  }

  /**
   * The frame the drafter SET, ignoring any temporary one.
   *
   * For the two questions that are about the drafter's choice rather than about
   * where geometry is going right now: what a save records, and what `UCS`
   * itself reports and modifies.
   */
  get persistent(): Ucs {
    return this.currentUcs;
  }

  /** Is a frame currently borrowed from a hovered face? */
  get isTemporary(): boolean {
    return this.temporaryUcs !== null;
  }

  /**
   * Borrow `u` until it is cleared, or clear with `null`. **Returns whether it
   * actually changed.**
   *
   * ⚠ Deliberately NOT `set()`: no history, and no frame ever reaches `past`.
   *
   * ⚠⚠ **The return value exists because the first version notified nothing, and
   * DRIVING found what that costs.** The pane calls this on every pointer move,
   * so notifying unconditionally would repaint the whole application sixty times
   * a second. But notifying NEVER is worse and less obvious: the 3D pane
   * repaints itself on every move, so geometry followed the borrowed face while
   * the React chrome did not — **the status-bar readout would have gone on
   * reporting world coordinates for a click that landed on a wall.** A readout
   * that disagrees with where the point goes is the same class of defect as a
   * refusal that names a false reason.
   *
   * ⚠⚠ **That sentence was ASPIRATIONAL when it was written and is true now.**
   * The 3D pane published no cursor at all until 2026-09-01 — `setCursor` was
   * called from `DrawingView` alone — so the readout it describes could not have
   * been wrong, because there was no readout in this pane to be wrong. The
   * notify was still right, for the rest of the chrome; the consequence it was
   * argued from simply could not happen. `View3D` publishes `cursor3d` now and
   * the status bar reads it, so the reason above has caught up with the code it
   * justifies.
   *
   * Answering "did it change" makes both affordable: a notify per FACE
   * TRANSITION, which is a handful per drag, rather than one per move.
   */
  setTemporary(u: Ucs | null): boolean {
    const before = this.temporaryUcs;
    if (before === null && u === null) return false;
    if (before !== null && u !== null && same(before, u)) return false;
    this.temporaryUcs = u;
    return true;
  }

  /**
   * Make `next` current, remembering where we were.
   *
   * A no-op set records NO history — otherwise `UCS World` pressed twice would
   * make Previous take two goes to get anywhere, which is exactly the sort of
   * thing that makes a history feel broken.
   */
  set(next: Ucs): void {
    if (same(next, this.currentUcs)) {
      this.currentUcs = next; // keep the new NAME, if it has one
      return;
    }
    this.past.push(this.currentUcs);
    // Capped: a long session should not accumulate frames without bound, and
    // nobody steps back through more than a handful.
    if (this.past.length > 64) this.past.shift();
    this.currentUcs = next;
  }

  /** §16.3's Previous. Returns false when there is nowhere further back. */
  previous(): boolean {
    const p = this.past.pop();
    if (!p) return false;
    this.currentUcs = p;
    return true;
  }

  /** Save the current frame under a name (§16.3's Named). */
  save(name: string): void {
    const saved: Ucs = { ...this.currentUcs, name };
    this.named.set(key(name), saved);
    this.currentUcs = saved;
  }

  restore(name: string): boolean {
    const found = this.named.get(key(name));
    if (!found) return false;
    this.set(found);
    return true;
  }

  remove(name: string): boolean {
    return this.named.delete(key(name));
  }

  list(): Ucs[] {
    return [...this.named.values()];
  }

  /** For serialization; the history is deliberately not included. */
  snapshot(): { current: Ucs; named: Ucs[] } {
    return { current: this.currentUcs, named: this.list() };
  }

  load(state: { current?: StoredUcs; named?: StoredUcs[] }): void {
    this.named.clear();
    for (const u of state.named ?? []) if (u.name) this.named.set(key(u.name), normalizeUcs(u));
    this.currentUcs = state.current ? normalizeUcs(state.current) : WORLD_UCS;
    this.past.length = 0;
  }
}

/**
 * A frame as a FILE holds it: written before §16.1's plane existed, it has a 2D
 * origin and no normal at all.
 *
 * Named rather than left implicit because two readers need it — the drawing's
 * own UCS table and every saved VIEW, which embeds a frame by value (§16.4).
 */
export interface StoredUcs {
  name: string | null;
  origin: { x: number; y: number; z?: number };
  normal?: Point3;
  angle: number;
}

/**
 * A stored frame, made whole — both absences mean the plan, so filling them in
 * here is what lets an old file open in a build that tilts.
 */
export const normalizeUcs = (u: StoredUcs): Ucs => ({
  name: u.name,
  origin: { x: u.origin?.x ?? 0, y: u.origin?.y ?? 0, z: u.origin?.z ?? 0 },
  normal: u.normal ? canonicalNormal(u.normal) : WORLD_NORMAL,
  angle: u.angle ?? 0,
});

/** Names are matched case-insensitively, like every other name in the app (§2.1). */
const key = (name: string): string => name.trim().toLowerCase();

/** Same FRAME — the name is a label, not part of what a frame is. */
const same = (a: Ucs, b: Ucs): boolean =>
  a.origin.x === b.origin.x &&
  a.origin.y === b.origin.y &&
  a.origin.z === b.origin.z &&
  a.angle === b.angle &&
  sameNormal(a.normal, b.normal);
