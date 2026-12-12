import { add, angleTo, dist, dot, normalizeAngle, scale, sub, TAU, type Point } from "../geometry/vec";
import type { DimensionEntityFields } from "../scene/dimension";
import { linearBaseline } from "./linearGeometry";
import { sweepContaining } from "./angularGeometry";
import { radialRayEnds } from "./radialGeometry";

/**
 * A dimension's GRIPS, per kind — what each one is, where it sits, and what
 * dragging it does (spec.md §6.11, §8.5).
 *
 * ⛔⛔ **A linear dimension had three grips, and the drafter saw one.** The two
 * measured points sit ON the geometry being measured, under that geometry's own
 * grips, and the third — `linePoint`, wherever the placement click happened to
 * land on the line — was the only one that read as the dimension's. Reported
 * 2026-10-30: *"it only has the height grip"*. What a drafter reaches for, and
 * what the reference application offers, is five: the two measured points, the
 * two ENDS of the dimension line, and the text.
 *
 * ⚠ **The two line ends are ONE parameter shown at two places.** Dragging either
 * moves the whole dimension line — its offset from the measured points — and
 * the other end comes with it. Only the drag's component ACROSS the line counts:
 * along the line there is nothing for the line to do, its ends being where the
 * extension lines meet it.
 *
 * ⚠ **The text stays ON the dimension line**, the reference application's
 * default behaviour (DIMTMOVE 0): dragging it along the line slides the label
 * (`textAlong`), and dragging it off the line takes the line with it — so the
 * text grip is a line grip as well, and both land exactly where they are
 * dropped.
 *
 * ⚠ One list, read by `gripPoints` (entity.ts), `gripPointsOf` and `gripRoles`
 * (gripEdit.ts) and `applyGripStretch` — the three arrays have to stay
 * index-aligned, and they cannot drift if all three are this one list.
 */
export type DimGripKind =
  /** A measured point — dragging it re-measures and detaches that end (§8.4). */
  | "origin1"
  | "origin2"
  /** An angular dimension's vertex — re-measures, detaching the vertex's ref. */
  | "vertex"
  /** One end of the dimension line; the two are one offset (see above). */
  | "lineEnd1"
  | "lineEnd2"
  /** An angular dimension's arc, at its placement point: sets radius and sweep. */
  | "arc"
  /** A radius or diameter's arrowhead on the curve: turns the dimension about the centre. */
  | "curve"
  /** An ordinate's leader end. */
  | "leaderEnd"
  /** The text. */
  | "text"
  /** The kinds this does not reshape keep their three stored points as grips. */
  | "linePoint";

export interface DimGrip {
  kind: DimGripKind;
  at: Point;
}

/** True for the kinds whose grips are the reference application's set. */
function hasOwnGripSet(d: DimensionEntityFields): boolean {
  switch (d.dimType) {
    case "linear":
    case "aligned":
    case "angular":
    case "arclength":
    case "radial":
    case "diameter":
    case "ordinate":
      return true;
    default:
      return false;
  }
}

/**
 * The angular sweep the dimension measures — the one `angularDimensionGeometry`
 * draws, from the same `sweepContaining`, so the grips and the picture cannot
 * disagree about which of the four angles it is.
 */
function angularFrame(d: DimensionEntityFields): { v: Point; radius: number; start: number; sweep: number } | null {
  const v = d.vertex;
  if (!v) return null;
  const radius = dist(v, d.linePoint);
  if (!(radius > 0) || dist(v, d.origin1) === 0 || dist(v, d.origin2) === 0) return null;
  const { start, sweep } = sweepContaining(angleTo(v, d.origin1), angleTo(v, d.origin2), angleTo(v, d.linePoint));
  return { v, radius, start, sweep };
}

const polar = (c: Point, r: number, a: number): Point => ({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });

/**
 * Where the text grip sits: where the text was last DRAWN (`cachedTextAt`), or —
 * before any recompute has run — its station on the dimension line.
 */
function textGripAt(d: DimensionEntityFields): Point {
  if (d.cachedTextAt) return { ...d.cachedTextAt };
  switch (d.dimType) {
    case "linear":
    case "aligned": {
      const base = linearBaseline(d);
      if (!base) return { ...d.linePoint };
      const t = d.textAlong ?? 0.5;
      return add(base.p1, scale(sub(base.p2, base.p1), t));
    }
    case "angular":
    case "arclength": {
      const f = angularFrame(d);
      if (!f) return { ...d.linePoint };
      return polar(f.v, f.radius, f.start + f.sweep * (d.textAlong ?? 0.5));
    }
    default:
      return { ...d.linePoint };
  }
}

export function dimensionGrips(d: DimensionEntityFields): DimGrip[] {
  if (!hasOwnGripSet(d)) {
    return [
      { kind: "origin1", at: { ...d.origin1 } },
      { kind: "origin2", at: { ...d.origin2 } },
      { kind: "linePoint", at: { ...d.linePoint } },
    ];
  }
  switch (d.dimType) {
    case "linear":
    case "aligned": {
      const base = linearBaseline(d);
      // Coincident aligned origins define no line, so there are no line ends to
      // offer — the measured points and the placement point are what is left.
      const ends = base ? [base.p1, base.p2] : [d.linePoint, d.linePoint];
      return [
        { kind: "origin1", at: { ...d.origin1 } },
        { kind: "origin2", at: { ...d.origin2 } },
        { kind: "lineEnd1", at: { ...ends[0] } },
        { kind: "lineEnd2", at: { ...ends[1] } },
        { kind: "text", at: textGripAt(d) },
      ];
    }
    case "angular":
    case "arclength":
      return [
        { kind: "origin1", at: { ...d.origin1 } },
        { kind: "origin2", at: { ...d.origin2 } },
        { kind: "vertex", at: { ...(d.vertex ?? d.origin1) } },
        { kind: "arc", at: { ...d.linePoint } },
        { kind: "text", at: textGripAt(d) },
      ];
    case "radial":
    case "diameter": {
      const ray = radialRayEnds(d);
      return [
        { kind: "curve", at: { ...(ray ? ray.near : d.origin1) } },
        { kind: "text", at: textGripAt(d) },
      ];
    }
    case "ordinate":
      return [
        { kind: "origin1", at: { ...d.origin1 } },
        { kind: "leaderEnd", at: { ...d.linePoint } },
        { kind: "text", at: textGripAt(d) },
      ];
    default:
      return [];
  }
}

/**
 * The across-the-line part of a drag: `delta` less its component along `dir`.
 * What moves a dimension line, whose along-the-line position is not its own.
 */
function across(delta: Point, dir: Point): Point {
  return sub(delta, scale(dir, dot(delta, dir)));
}

/** A field set dropping both caches, which no longer describe the edited entity. */
const STALE = { cachedBounds: undefined, cachedTextAt: undefined } as const;

/**
 * Drag grip `index` of a dimension to `to`: the edited dimension, or null when
 * the result would be degenerate (and the drag is not committed).
 */
export function applyDimensionGrip<T extends DimensionEntityFields>(d: T, index: number, to: Point): T | null {
  const grip = dimensionGrips(d)[index];
  if (!grip) return null;
  const delta = sub(to, grip.at);
  switch (grip.kind) {
    // Dragging a measured point DETACHES that end from the geometry it was
    // following (§8.4). It has to: the point no longer sits on that entity, and
    // leaving the ref attached would make the next recompute silently snap the
    // grip back to where the user dragged it from.
    case "origin1":
      return { ...d, origin1: { ...to }, ref1: undefined, ...STALE };
    case "origin2":
      return { ...d, origin2: { ...to }, ref2: undefined, ...STALE };
    case "vertex":
      return { ...d, vertex: { ...to }, refVertex: undefined, ...STALE };
    // The kinds without their own set: the placement point goes where it is
    // dropped, exactly as it always did.
    case "linePoint":
      return { ...d, linePoint: { ...to }, ...STALE };

    case "lineEnd1":
    case "lineEnd2": {
      const base = linearBaseline(d);
      if (!base) return null;
      return { ...d, linePoint: add(d.linePoint, across(delta, base.dir)), ...STALE };
    }

    case "arc":
      // The placement point, as DIMANGULAR's own last pick: its distance is the
      // arc's radius and its side of the legs chooses the sweep (§8.6).
      if (d.vertex && dist(d.vertex, to) === 0) return null;
      return { ...d, linePoint: { ...to }, ...STALE };

    case "curve": {
      // The arrowhead slides round the curve: the placement point turns about
      // the centre to the dropped direction, keeping its distance — so a label
      // outside the curve stays outside, and the radius it measures is the
      // curve's, untouched.
      const ray = radialRayEnds(d);
      if (!ray || dist(ray.center, to) === 0) return null;
      const r = dist(ray.center, d.linePoint) || ray.radius;
      return { ...d, linePoint: polar(ray.center, r, angleTo(ray.center, to)), ...STALE };
    }

    case "leaderEnd":
      return { ...d, linePoint: { ...to }, ...STALE };

    case "text":
      return moveText(d, grip.at, to, delta);
  }
}

function moveText<T extends DimensionEntityFields>(d: T, from: Point, to: Point, delta: Point): T | null {
  switch (d.dimType) {
    case "linear":
    case "aligned": {
      const base = linearBaseline(d);
      if (!base) return null;
      const { dir, p1, p2 } = base;
      const span = dot(sub(p2, p1), dir);
      const linePoint = add(d.linePoint, across(delta, dir));
      // A dimension measuring nothing has no line to slide along: the text can
      // still carry its line across, which is all a zero span has to offer.
      if (Math.abs(span) < 1e-12) return { ...d, linePoint, ...STALE };
      const station = dot(sub(from, p1), dir) + dot(delta, dir);
      return { ...d, linePoint, textAlong: station / span, ...STALE };
    }
    case "angular":
    case "arclength": {
      const f = angularFrame(d);
      if (!f) return null;
      // Across the arc: the radius follows the drag by however far the grip
      // was standing off the arc, so the text lands where it is dropped. The
      // placement point keeps its ANGLE, so the sweep — which side of the legs
      // — is never changed by moving a label.
      const lift = dist(f.v, from) - f.radius;
      const radius = dist(f.v, to) - lift;
      if (!(radius > 0)) return null;
      const linePoint = polar(f.v, radius, angleTo(f.v, d.linePoint));
      // Along the arc: the fraction of the sweep, and beyond an end the nearer
      // way round, so a label dragged just past a leg reads as just past it.
      const a = normalizeAngle(angleTo(f.v, to) - f.start);
      const t = a <= f.sweep ? a / f.sweep : a - f.sweep < TAU - a ? a / f.sweep : -(TAU - a) / f.sweep;
      return { ...d, linePoint, textAlong: t, ...STALE };
    }
    // Radius, diameter and ordinate text sits at the placement point (inside a
    // curve, at the middle of the radius line through it), so the drag carries
    // that point.
    default:
      return { ...d, linePoint: add(d.linePoint, delta), ...STALE };
  }
}
