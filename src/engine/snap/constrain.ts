import { normalizeAngle, TAU, type Point } from "../geometry/vec";
import { applyIsoOrtho, snapIsometric, type Isoplane } from "./isometric";
import type { Drawing } from "../scene/drawing";
import { findSnap, type SnapCandidate, type SnapOverride, type SnapSettings } from "./snap";
import type { Acquisition } from "./extension";
import type { ParallelRef } from "./parallel";
import { findOtrack, type OtrackPoint, type OtrackRay } from "./otrack";
import {
  angleFromUcs,
  fromUcs,
  planeToPlan,
  planToPlane,
  toUcs,
  ucsPlane,
  WORLD_UCS,
  type Ucs,
} from "../scene/ucs";
import { planProjection } from "../geometry/plane";

/**
 * The constraint pipeline (spec.md §1.2).
 *
 *   raw cursor → grid snap → ortho / polar → object snap
 *
 * with object snap having FINAL say. That last part is the subtle bit and it is
 * not negotiable: with Ortho on, a cursor inside a live snap's aperture must land
 * on the snap even though that breaks the orthogonal lock. A drafter relies on
 * being able to grab an endpoint without first reaching for F8.
 */
export interface ConstraintSettings {
  gridSnap: boolean;
  snapSpacing: number;
  /**
   * §2.3's ISOMETRIC snap style. Absent means the square lattice, so every
   * existing caller keeps exactly the behaviour it had.
   *
   * ⚠ It changes TWO steps of this pipeline, not one: the grid snap rounds onto
   * a rhombic lattice, and Ortho locks to the isoplane's axes rather than to X
   * and Y. A drafter who turned on an isometric grid and found Ortho still
   * locking horizontally would have half a feature.
   */
  isometric?: boolean;
  /** Which face of the cube is being drawn on (spec.md §2.3). */
  isoplane?: Isoplane;
  ortho: boolean;
  polar: boolean;
  /**
   * §1.1's ANGLE OVERRIDE, in UCS radians, while one is active.
   *
   * ⚠⚠ **It OUTRANKS ortho and polar, and that is the point of it.** A drafter
   * types `<45` precisely because the increment they have set does not include
   * 45 — an override that lost to POLAR would do nothing in exactly the case it
   * is for. It is also why it sits above them in the pipeline rather than
   * beside them: this is one deliberate instruction for one point, and they are
   * standing modes.
   */
  angleLock?: number | null;
  /** Polar tracking increment in degrees. */
  polarIncrement: number;
  /** Angular window, in degrees, within which polar tracking engages. */
  polarThreshold: number;
  osnap: boolean;
  snaps: SnapSettings;
  /**
   * The frame grid snap and the axis locks work in (spec.md §16.3, §2.4).
   *
   * Optional, and absent means World — so every existing caller keeps the
   * behaviour it had, which is §16.3's guarantee that a 2D drawing sees no
   * change at all.
   */
  ucs?: Ucs;
  /**
   * §16.8's current elevation, which offsets the construction plane along its
   * own normal.
   *
   * Absent means zero, and on the world plane it changes nothing at all — an
   * offset along +Z is invisible from directly above. It matters exactly when
   * the plane is tilted, where raising the working plane slides everything on it
   * sideways in the top view.
   */
  elevation?: number;
  /**
   * §2.5's EXTENSION acquisitions — endpoints an earlier snap landed on.
   *
   * ⚠ **Session state travelling in a settings object**, which everything else
   * here is not. It rides along because the alternative is an eighth positional
   * argument to `constrain`, and because the pipeline already carries two other
   * things that are drawing state rather than preferences (`ucs`, `elevation`).
   * Absent means no extensions, so every existing caller keeps what it had.
   */
  acquired?: readonly Acquisition[];
  /**
   * §2.5's PARALLEL references, acquired by HOVER — session state on the same
   * terms as `acquired` above, and absent means no parallel track, so every
   * existing caller keeps what it had.
   */
  parallelRefs?: readonly ParallelRef[];
  /** Object Snap Tracking (F11 / OTRACK) enabled flag and acquired points in plan. */
  otrack?: boolean;
  otrackPoints?: readonly OtrackPoint[];
}

export interface ConstrainedPoint {
  /**
   * The result, in the 2D pane's PLAN coordinates.
   *
   * The pane draws the cursor here and hands it back to the session, which
   * converts it onto the construction plane for the command (§16.1). Keeping the
   * pane in plan is what stops it having to know that planes can tilt.
   */
  point: Point;
  /** Non-null when object snap decided the result. */
  snap: SnapCandidate | null;
  /**
   * The locked direction, in radians, when ortho or polar is constraining — used
   * to draw the tracking vector. Null when unconstrained or when a snap won.
   *
   * In PLAN, like `point`: on a tilted construction plane this is the projection
   * of the locked direction, which is what a top view of an orthogonal lock is.
   */
  trackingAngle: number | null;
  /**
   * Where the tracking vector is drawn FROM, in plan.
   *
   * The base point a command holds is a construction-plane coordinate, so the
   * projection has to happen somewhere; it happens here, beside the one that
   * produced the angle, rather than in the pane.
   */
  trackingBase: Point | null;
  /** Active Object Snap Tracking rays in PLAN coordinates, when OTRACK aligned. */
  otrackRays?: readonly OtrackRay[];
}

const DEG = Math.PI / 180;

/**
 * An in-plane bearing as it appears from above.
 *
 * The projection is affine, so a direction maps through its linear part alone —
 * and it is generally NOT angle-preserving, which is the whole reason this
 * exists: two perpendicular UCS axes on a tilted plane are not perpendicular on
 * screen, and a tracking vector drawn at the unprojected angle would point away
 * from the point it is tracking to.
 */
const planBearing = (u: Ucs, a: number): number => {
  const m = planProjection(ucsPlane(u));
  const x = Math.cos(a);
  const y = Math.sin(a);
  return Math.atan2(x * m.b + y * m.d, x * m.a + y * m.c);
};

/** Round to the nearest multiple of `step`. */
const roundTo = (v: number, step: number): number =>
  step > 0 ? Math.round(v / step) * step : v;

/**
 * Lock `cursor` to the nearest axis through `base` — Ortho (spec.md §2.4).
 *
 * Dominant axis: the larger of |dx| and |dy| survives, the other collapses.
 *
 * Works in whatever frame its arguments are in — `constrain` hands it UCS
 * coordinates, so "horizontal" and "vertical" mean the UCS axes (§2.4, §16.3).
 * Keeping the frame OUT of here is what leaves the rule itself testable in one
 * line and unchanged by the UCS existing at all.
 */
export function applyOrtho(base: Point, cursor: Point): { point: Point; angle: number } {
  const dx = cursor.x - base.x;
  const dy = cursor.y - base.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { point: { x: cursor.x, y: base.y }, angle: dx >= 0 ? 0 : Math.PI };
  }
  return { point: { x: base.x, y: cursor.y }, angle: dy >= 0 ? Math.PI / 2 : -Math.PI / 2 };
}

/**
 * Snap the direction from `base` to the nearest tracked angle, if within the
 * threshold — Polar tracking (spec.md §2.4).
 *
 * Distance along the ray is preserved, so the cursor slides along the tracked
 * direction rather than jumping. Outside the threshold the cursor is free, which
 * is what distinguishes polar from ortho.
 */
export function applyPolar(
  base: Point,
  cursor: Point,
  incrementDeg: number,
  thresholdDeg: number,
): { point: Point; angle: number } | null {
  const dx = cursor.x - base.x;
  const dy = cursor.y - base.y;
  const len = Math.hypot(dx, dy);
  if (len === 0 || incrementDeg <= 0) return null;

  const step = incrementDeg * DEG;
  const raw = Math.atan2(dy, dx);
  const snapped = roundTo(raw, step);

  // Compare on the shortest signed difference so the wrap at ±π behaves.
  let delta = normalizeAngle(snapped - raw);
  if (delta > Math.PI) delta -= TAU;
  if (Math.abs(delta) > thresholdDeg * DEG) return null;

  return {
    point: { x: base.x + len * Math.cos(snapped), y: base.y + len * Math.sin(snapped) },
    angle: snapped,
  };
}

/**
 * Run the full pipeline for one cursor position.
 *
 * `shiftHeld` inverts the ortho state for as long as it is down (spec.md §2.4) —
 * engaging it when off, suspending it when on.
 */
/**
 * Project a point onto the ray from `base` at a fixed bearing (§1.1).
 *
 * ⚠ **The projection is signed and the ray is a LINE, not a half-line.** A
 * cursor behind the base gives a negative distance and a point on the far side,
 * which is what a drafter dragging backwards along a locked 45° expects — and
 * it is what makes a typed NEGATIVE distance mean the same thing here as it
 * does everywhere else.
 */
function applyLockedAngle(base: Point, point: Point, angle: number): { point: Point; angle: number } {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const t = (point.x - base.x) * ux + (point.y - base.y) * uy;
  return { point: { x: base.x + t * ux, y: base.y + t * uy }, angle };
}

export function constrain(
  drawing: Drawing,
  cursor: Point,
  aperture: number,
  settings: ConstraintSettings,
  basePoint: Point | null,
  shiftHeld = false,
  override: SnapOverride | null = null,
): ConstrainedPoint {
  // 1. Object snap first in CODE, because it wins in BEHAVIOUR. Searching from
  //    the raw cursor (not a grid- or ortho-adjusted one) is deliberate: the user
  //    aims at the geometry they can see, and adjusting before searching would
  //    move the aperture away from what they were pointing at.
  //
  //    A `"none"` override suppresses snapping for this pick entirely, even with
  //    OSNAP globally on — that is the whole point of the menu's None entry
  //    (spec.md §2.5). A TYPE override forces that type, likewise ignoring the
  //    global toggles.
  const u = settings.ucs ?? WORLD_UCS;
  const elev = settings.elevation ?? 0;

  if (override !== "none" && (settings.osnap || override)) {
    const snap = findSnap(drawing, {
      cursor,
      aperture,
      enabled: settings.snaps,
      // Object snap works in the pane's PLAN — it finds geometry, and geometry
      // is drawn there — so the command's base point, which is a
      // construction-plane coordinate, is projected on the way in. Perpendicular
      // and Tangent are the two that read it, and both mean "from where the
      // drafter last was", which in a top view is where it appears.
      basePoint: basePoint === null ? null : planeToPlan(u, elev, basePoint),
      override,
      acquired: settings.acquired,
      // ⚠ Passed straight through, NOT projected like `basePoint` above: these
      // are DIRECTIONS in the pane's plan, resolved from geometry the pane drew,
      // and a direction has no position to project.
      parallelRefs: settings.parallelRefs,
    });
    if (snap) return { point: snap.point, snap, trackingAngle: null, trackingBase: null };
  }

  // Steps 2 and 3 happen in the UCS (spec.md §16.3): the grid is drawn on the
  // UCS plane and rounds to it, and Ortho locks to the UCS axes rather than the
  // world's. Object snap above deliberately does NOT — it finds geometry, which
  // lives in the world and does not move because a drafter changed frames.
  //
  // **Getting there is now two steps rather than one** (§16.1): the cursor is a
  // point in the 2D pane's PLAN, and the frame it has to be read in may be
  // tilted, so it is dropped onto the construction plane first and read in the
  // UCS second. On the world plane — every 2D drawing — the first step is the
  // identity and this is exactly the conversion it always was.
  const toPlane = (p: Point): Point | null => planToPlane(u, elev, p);
  const out = (p: Point, trackingAngle: number | null): ConstrainedPoint => ({
    point: planeToPlan(u, elev, fromUcs(u, p)),
    snap: null,
    // Back to a PLAN bearing: the tracking vector is drawn on the canvas, and a
    // UCS-relative angle there would point somewhere else entirely. On a tilted
    // plane the drawn direction is the projection of the locked one, which is
    // what a top view of an orthogonal lock actually looks like.
    trackingAngle:
      trackingAngle === null ? null : planBearing(u, angleFromUcs(u, trackingAngle)),
    trackingBase: basePoint === null ? null : planeToPlan(u, elev, basePoint),
  });

  const onPlane = toPlane(cursor);
  // EDGE-ON (spec.md §16.3): the whole construction plane projects to a line, so
  // there is no answer to give. The raw cursor comes back untouched rather than
  // an invented one — the session refuses the pick with the reason, and typed
  // coordinates and object snaps go on working, which is what §16.3 promises.
  if (!onPlane) return { point: cursor, snap: null, trackingAngle: null, trackingBase: null };

  let point = toUcs(u, onPlane);

  // 1b. Object Snap Tracking (F11 / OTRACK): direct snap lost, check rays off
  //     recently acquired snap points before falling back to grid / ortho.
  if (
    override !== "none" &&
    settings.otrack &&
    settings.otrackPoints &&
    settings.otrackPoints.length > 0
  ) {
    const ucsPts: OtrackPoint[] = [];
    for (const op of settings.otrackPoints) {
      const pOnPlane = toPlane(op.at);
      if (pOnPlane) ucsPts.push({ at: toUcs(u, pOnPlane), entityId: op.entityId });
    }
    const otrackHit = findOtrack(point, ucsPts, {
      aperture,
      polar: settings.polar,
      polarIncrement: settings.polarIncrement,
      polarThreshold: settings.polarThreshold,
      isometric: settings.isometric,
    });
    if (otrackHit) {
      return {
        point: planeToPlan(u, elev, fromUcs(u, otrackHit.point)),
        snap: null,
        trackingAngle: null,
        trackingBase: null,
        otrackRays: otrackHit.rays.map((ray) => ({
          base: planeToPlan(u, elev, fromUcs(u, ray.base)),
          angle: planBearing(u, angleFromUcs(u, ray.angle)),
        })),
      };
    }
  }

  // 2. Grid snap — square, or §2.3's ISOMETRIC lattice.
  if (settings.gridSnap && settings.snapSpacing > 0) {
    point = settings.isometric
      ? snapIsometric(point, settings.snapSpacing)
      : {
          x: roundTo(point.x, settings.snapSpacing),
          y: roundTo(point.y, settings.snapSpacing),
        };
  }

  // 3. Ortho / polar, which need a base point to measure from. The base is a
  // point on the construction plane already — it came from a previous prompt —
  // so it needs the second half of the conversion only.
  if (!basePoint) return out(point, null);
  const base = toUcs(u, basePoint);

  // §1.1's angle override, ahead of both standing modes — see `angleLock`.
  if (settings.angleLock !== null && settings.angleLock !== undefined) {
    const r = applyLockedAngle(base, point, settings.angleLock);
    return out(r.point, r.angle);
  }

  const orthoActive = settings.ortho !== shiftHeld; // XOR: shift inverts
  if (orthoActive) {
    // §2.3: on an isometric grid the two axes Ortho offers are the ISOPLANE's,
    // not the frame's — which is §2.4's dominant-axis rule read in the axes that
    // are actually on the page.
    const r = settings.isometric
      ? applyIsoOrtho(base, point, settings.isoplane ?? "left")
      : applyOrtho(base, point);
    return out(r.point, r.angle);
  }

  if (settings.polar) {
    const r = applyPolar(base, point, settings.polarIncrement, settings.polarThreshold);
    if (r) return out(r.point, r.angle);
  }

  return out(point, null);
}
