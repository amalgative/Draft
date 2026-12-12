import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { entityBounds, flatten, gripPoints, hitTest, intersectsBox, makeEllipse, splineOf,
  type FitPointSpline,
} from "./entity";
import type { EllipseEntity } from "./entity";
import {
  closestOnEllipse,
  ellipseLength,
  ellipsePointAt,
  ellipseTilt,
  majorRadius,
  minorRadius,
  paramAtDistance,
  type Ellipse,
} from "../geometry/ellipse";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { applyGripStretch, gripRoles } from "../geometry/gripEdit";
import { boxCapture, stretchEntity } from "../geometry/stretch";
import { extendEntity, trimEntity } from "../geometry/trim";
import { offsetEntity } from "../geometry/offset";
import { profileRefusal } from "./profile";
import { pathRefusal } from "./sweep";
import { findSnap, DEFAULT_SNAPS, type SnapSettings } from "../snap/snap";
import { dist, pt, TAU } from "../geometry/vec";
import { editableFields, fieldNamed } from "./properties";

/**
 * The ELLIPSE entity through the switches that had to grow a case for it
 * (spec.md §5.6).
 *
 * The kernel maths is covered in `geometry/ellipse.test.ts`; this is about what
 * each CONSUMER decided — including the three that deliberately refuse, which
 * are as much a decision as the ones that answer.
 *
 * Every fixture is 2:1 and TILTED. An axis-aligned ellipse cannot tell a tilt
 * that was applied from one that was dropped, and a circle cannot tell the major
 * axis from the minor.
 */

const shape = (over: Partial<Ellipse> = {}): Ellipse => ({
  center: pt(7, -3),
  major: pt(10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)),
  ratio: 0.5,
  ...over,
});

const ent = (over: Partial<Ellipse> = {}): EllipseEntity =>
  makeEllipse("e1", shape(over), "0");

const arcEnt = () => ent({ startParam: 0, endParam: Math.PI / 2 });

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
const asEllipse = (e: unknown): Ellipse => e as Ellipse;

describe("what the entity stores", () => {
  it("carries NO parameter fields at all when it is a closed ellipse", () => {
    // So `isFullEllipse` reads an absence rather than two numbers that happen to
    // be equal — and so a saved file for a plain ellipse says nothing about
    // sweeps, the same sparseness `elevation` has.
    const e = ent();
    expect("startParam" in e).toBe(false);
    expect("endParam" in e).toBe(false);
    expect("startParam" in arcEnt()).toBe(true);
  });
});

describe("bounds and picking", () => {
  it("bounds the TILTED curve, not its axis endpoints", () => {
    const b = entityBounds(ent());
    const t = Math.PI / 6;
    near(b.maxX - 7, Math.hypot(10 * Math.cos(t), 5 * Math.sin(t)));
    expect(b.maxX - 7).toBeGreaterThan(10 * Math.cos(t) + 1e-6);
  });

  it("picks by its PERIMETER, as a circle does, not by its interior", () => {
    const e = ent();
    expect(hitTest(e, ellipsePointAt(shape(), 1.1), 1e-6)).toBe(true);
    expect(hitTest(e, pt(7, -3), 1e-6)).toBe(false); // the centre
  });

  it("misses a point off the curve by more than the tolerance", () => {
    // A pick tested against the RADIAL point rather than the nearest one would
    // wrongly reject here: out to the side of a 2:1 ellipse the two differ by
    // much more than a pickbox.
    const e = ent();
    const on = ellipsePointAt(shape(), 2.2);
    expect(hitTest(e, pt(on.x + 0.05, on.y), 0.2)).toBe(true);
    expect(hitTest(e, pt(on.x + 3, on.y), 0.2)).toBe(false);
  });

  it("crosses a box it passes through but does not contain", () => {
    const e = ent();
    // A TINY box, and centred at a parameter deliberately BETWEEN the vertices
    // a coarse flatten would produce. The crossing test derives its facet size
    // from the box; a fixed subdivision would step straight over one this small
    // and report a miss where the curve visibly runs through it.
    const on = ellipsePointAt(shape(), 0.393);
    const tiny = { minX: on.x - 0.02, minY: on.y - 0.02, maxX: on.x + 0.02, maxY: on.y + 0.02 };
    expect(intersectsBox(e, tiny)).toBe(true);
    // A box INSIDE the ellipse touches nothing — the failure a bounding-box
    // test would get wrong, since the box is well within the entity's bounds.
    expect(intersectsBox(e, { minX: 6.5, minY: -3.5, maxX: 7.5, maxY: -2.5 })).toBe(false);
  });

  it("flattens within tolerance and spans an arc's sweep exactly", () => {
    const [curve] = flatten(arcEnt(), 0.01);
    expect(dist(curve[0], ellipsePointAt(shape(), 0))).toBeLessThan(1e-9);
    expect(dist(curve[curve.length - 1], ellipsePointAt(shape(), Math.PI / 2))).toBeLessThan(1e-9);
  });
});

describe("transforms", () => {
  it("moves without touching the axis or the parameters", () => {
    // The payoff for storing an axis VECTOR: nothing but the centre changes.
    const out = asEllipse(translateEntity(arcEnt(), 3, -4));
    expect(out.center).toEqual(pt(10, -7));
    expect(out.major).toEqual(ent().major);
    near(out.startParam!, 0);
  });

  it("rotates the AXIS about the ORIGIN and the center about the pivot", () => {
    // The pivot is deliberately NOT the origin. `major` is a DIRECTION, so it
    // turns about the origin; turning it about the pivot instead would add the
    // pivot's offset to a vector and stretch the ellipse by the distance
    // between them — which on a far-off pivot is arbitrarily large.
    const pivot = pt(40, 25);
    const out = asEllipse(rotateEntity(ent(), pivot, Math.PI / 3));
    near(ellipseTilt(out), Math.PI / 6 + Math.PI / 3);
    near(majorRadius(out), 10);
    near(minorRadius(out), 5);
    // And the centre turned about the pivot, staying the same distance from it.
    near(dist(out.center, pivot), dist(pt(7, -3), pivot));
  });

  it("scales the axis and leaves the RATIO alone", () => {
    const out = asEllipse(scaleEntity(ent(), pt(0, 0), 3));
    near(majorRadius(out), 30);
    near(out.ratio, 0.5);
  });

  it("RE-DERIVES the axes under a mirror, and swaps an arc's ends", () => {
    // A reflection reverses the parameter direction. Left alone, a mirrored
    // quarter-arc comes back sweeping the other three quarters.
    const e = arcEnt();
    const out = asEllipse(mirrorEntity(e, pt(0, 0), pt(0, 1))); // mirror in x
    near(majorRadius(out), 10);
    near(out.ratio, 0.5);
    const reflect = (p: { x: number; y: number }) => pt(-p.x, p.y);
    // The mirrored START is now the END.
    expect(
      dist(ellipsePointAt(out, out.endParam!), reflect(ellipsePointAt(shape(), 0))),
    ).toBeLessThan(1e-6);
    near(
      (out.endParam! - out.startParam! + TAU) % TAU,
      Math.PI / 2,
      1e-6,
    );
  });

  it("mirrors a CLOSED ellipse onto the reflected curve", () => {
    const out = asEllipse(mirrorEntity(ent(), pt(0, 0), pt(1, 1))); // mirror in y = x
    for (let i = 0; i < 32; i++) {
      const p = ellipsePointAt(shape(), (TAU * i) / 32);
      const image = pt(p.y, p.x);
      // Somewhere on the mirrored curve, within a whisker.
      let best = Infinity;
      for (let k = 0; k < 720; k++) {
        best = Math.min(best, dist(image, ellipsePointAt(out, (TAU * k) / 720)));
      }
      expect(best).toBeLessThan(0.05);
    }
  });
});

describe("grips", () => {
  it("gives a CLOSED ellipse a center and four axis ends, like a circle", () => {
    const g = gripPoints(ent());
    expect(g).toHaveLength(5);
    expect(gripRoles(ent())).toEqual(["center", "quadrant", "quadrant", "quadrant", "quadrant"]);
    near(dist(g[0], g[1]), 10);
    near(dist(g[0], g[2]), 5);
  });

  it("gives an ARC two ends, a midpoint and a center, like an arc", () => {
    // And the grips are ON the curve. An arc offered its axis ends would put
    // grips a drafter cannot find, mostly nowhere near the entity.
    const g = gripPoints(arcEnt());
    expect(gripRoles(arcEnt())).toEqual(["endpoint", "midpoint", "endpoint", "center"]);
    expect(dist(g[0], ellipsePointAt(shape(), 0))).toBeLessThan(1e-9);
    expect(dist(g[2], ellipsePointAt(shape(), Math.PI / 2))).toBeLessThan(1e-9);
  });

  it("turns the ellipse when a MAJOR axis grip is dragged", () => {
    const out = asEllipse(applyGripStretch(ent(), 1, pt(7, 7)));
    near(ellipseTilt(out), Math.PI / 2);
    near(majorRadius(out), 10);
    // The minor RADIUS is preserved, not the ratio: a drag that silently
    // changed the other axis would be two edits from one gesture.
    near(minorRadius(out), 5);
  });

  it("SWAPS the axes when a minor grip is dragged past the major length", () => {
    // §5.6's sorting rule reaching a drag. Stored unsorted, the ratio would go
    // above 1 and every consumer would read the ellipse inside out.
    const g = gripPoints(ent());
    const dir = { x: (g[2].x - g[0].x) / 5, y: (g[2].y - g[0].y) / 5 };
    const out = asEllipse(
      applyGripStretch(ent(), 2, pt(g[0].x + dir.x * 25, g[0].y + dir.y * 25)),
    );
    expect(out.ratio).toBeLessThanOrEqual(1);
    near(majorRadius(out), 25);
    near(minorRadius(out), 10);
  });

  it("re-parameterises an arc when an END is dragged, keeping the curve", () => {
    const e = arcEnt();
    const target = ellipsePointAt(shape(), 2);
    const out = asEllipse(applyGripStretch(e, 2, target));
    // Same ellipse.
    expect(out.major).toEqual(e.major);
    near(out.ratio, 0.5);
    // New end.
    near(out.endParam!, 2, 1e-6);
  });

  it("refuses an end drag that would close the arc", () => {
    // A zero sweep reads as a FULL ellipse everywhere, so committing it would
    // silently turn an arc into a closed ellipse.
    const e = arcEnt();
    expect(applyGripStretch(e, 2, ellipsePointAt(shape(), 0))).toBeNull();
  });

  it("MOVES rather than rebuilding when an arc's midpoint is dragged", () => {
    // Five points determine an ellipse, so three do not — a "rebuild through
    // the visible points" the way a circular arc does would be picking one of
    // infinitely many answers.
    const e = arcEnt();
    const g = gripPoints(e);
    const out = asEllipse(applyGripStretch(e, 1, pt(g[1].x + 2, g[1].y + 5)));
    expect(out.major).toEqual(e.major);
    expect(out.center).toEqual(pt(9, 2));
  });
});

describe("STRETCH treats it as a fixed-ratio object", () => {
  it("moves when its CENTRE is captured", () => {
    const box = { minX: 6, minY: -4, maxX: 8, maxY: -2 };
    const out = asEllipse(stretchEntity(ent(), boxCapture(box), 1, 1));
    expect(out.center).toEqual(pt(8, -2));
  });

  it("does NOT deform when only an end of the arc is captured", () => {
    // Unlike a circular arc, which follows a dragged endpoint by changing
    // radius: an ellipse has four other degrees of freedom that a single moved
    // point cannot determine.
    const end = ellipsePointAt(shape(), 0);
    const box = { minX: end.x - 0.5, minY: end.y - 0.5, maxX: end.x + 0.5, maxY: end.y + 0.5 };
    expect(stretchEntity(arcEnt(), boxCapture(box), 1, 1)).toBeNull();
  });
});

describe("the operations that REFUSE, and say why", () => {
  it("OFFSETS as a SPLINE — never as a polyline, and never as an ellipse", () => {
    // The offset of an ellipse is not an ellipse; a tessellation would look
    // right and would have no curve to snap or grip. §5.8's spline is what it is
    // approximated with, so the result is a smooth curve of its own.
    const r = offsetEntity(ent(), 2, pt(20, 20));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entity.type).toBe("spline");
    // Every point of the offset really is 2 from the source, which is the claim
    // "offset" makes and the one a fitted curve could quietly break.
    const s = splineOf(r.entity as FitPointSpline);
    for (const p of s.points) {
      near(dist(p, closestOnEllipse(shape(), p)), 2, 1e-9);
    }
    expect(s.closed).toBe(true);
  });

  it("refuses an inward offset tighter than the curve bends, and says how far it can go", () => {
    // A 10 × 5 ellipse has its tightest bend at the ends of the MAJOR axis,
    // where the radius of curvature is b²/a = 2.5. Offsetting inward by 3 folds
    // the curve through a cusp into a loop — geometry §6.7 forbids emitting.
    const inside = shape().center;
    expect(offsetEntity(ent(), 2, inside).ok).toBe(true);
    const r = offsetEntity(ent(), 3, inside);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/cross itself/);
    expect(r.reason).toContain("is 2.5.");
  });

  it("TRIMS and EXTENDS now, and says why when it cannot", () => {
    // Both landed with the curve-intersection family; the behaviour lives in
    // `geometry/trim.test.ts`. What is checked here is the REFUSAL that
    // remains, which is about having nothing to cut against rather than about
    // ellipses.
    const t = trimEntity(ent(), [], pt(0, 0), () => "x");
    expect(t.kind).toBe("none");
    expect(t.kind === "none" && t.reason).toMatch(/two intersections/);
    const x = extendEntity(ent(), [], pt(0, 0));
    expect(x.kind === "none" && x.reason).toMatch(/already closed/);
  });

  it("accepts a CLOSED ellipse as an extrusion profile and refuses an arc", () => {
    // An elliptical cylinder is exactly the body a circle's profile gives with
    // one radius changed; an arc is open, like a circular arc.
    expect(profileRefusal(ent())).toBeNull();
    expect(profileRefusal(arcEnt())).toMatch(/open/);
  });

  it("accepts both forms as a SWEEP path, because both are curves", () => {
    expect(pathRefusal(ent())).toBeNull();
    expect(pathRefusal(arcEnt())).toBeNull();
  });
});

describe("snapping", () => {
  const all = (): SnapSettings =>
    Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((k) => [k, true])) as SnapSettings;
  const only = (k: keyof SnapSettings): SnapSettings =>
    ({
      ...Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((x) => [x, false])),
      [k]: true,
    }) as SnapSettings;

  function withEllipse(e: EllipseEntity): Drawing {
    const d = new Drawing("d", "t");
    d.add({ ...e, id: d.nextId() });
    return d;
  }

  it("offers the CENTRE", () => {
    const d = withEllipse(ent());
    const s = findSnap(d, { cursor: pt(7.1, -3.1), aperture: 1, enabled: all() });
    expect(s?.kind).toBe("center");
    expect(s?.point).toEqual(pt(7, -3));
  });

  it("offers QUADRANTS at the ends of the AXES, not the box corners", () => {
    const d = withEllipse(ent());
    const axisEnd = ellipsePointAt(shape(), 0);
    const s = findSnap(d, {
      cursor: pt(axisEnd.x + 0.1, axisEnd.y),
      aperture: 1,
      enabled: only("quadrant"),
    });
    expect(s?.kind).toBe("quadrant");
    expect(dist(s!.point, axisEnd)).toBeLessThan(1e-9);
    // And the box's own extreme in x is NOT a quadrant — it is a different point.
    const b = entityBounds(ent());
    expect(Math.abs(axisEnd.x - b.maxX)).toBeGreaterThan(0.1);
  });

  it("offers only the quadrants an ARC actually reaches", () => {
    // Offering a snap to a point that is not on the entity is worse than
    // offering none — the rule the arc case already follows.
    //
    // The arc sweeps from parameter 2 all the way round to 1, so it misses only
    // the sliver containing the minor axis end at π/2 — deliberately, because
    // that point is deep INSIDE the arc's bounding box. An arc that merely
    // excluded a quadrant outside its bounds would never be queried, and the
    // test would pass whether or not the sweep was checked.
    const d = withEllipse(ent({ startParam: 2, endParam: 1 }));
    const missing = ellipsePointAt(shape(), Math.PI / 2);
    const b = entityBounds(ent({ startParam: 2, endParam: 1 }));
    expect(missing.x).toBeGreaterThan(b.minX);
    expect(missing.x).toBeLessThan(b.maxX);

    const s = findSnap(d, {
      cursor: pt(missing.x + 0.05, missing.y),
      aperture: 1,
      enabled: only("quadrant"),
    });
    expect(s).toBeNull();
    // But the one at π IS reached, so the arc is genuinely being snapped to.
    const present = ellipsePointAt(shape(), Math.PI);
    const t = findSnap(d, {
      cursor: pt(present.x + 0.05, present.y),
      aperture: 1,
      enabled: only("quadrant"),
    });
    expect(t?.kind).toBe("quadrant");
  });

  it("puts an arc's MIDPOINT half its LENGTH along, not half its parameter", () => {
    // Those are different points on an ellipse, and the parameter one drifts
    // towards the ends of the minor axis. A marker labelled Midpoint that is
    // not in the middle is what §2.5 forbids.
    const d = withEllipse(arcEnt());
    const byLength = ellipsePointAt(shape(), paramAtDistance(shape({ startParam: 0, endParam: Math.PI / 2 }), ellipseLength(shape({ startParam: 0, endParam: Math.PI / 2 })) / 2));
    const byParam = ellipsePointAt(shape(), Math.PI / 4);
    expect(dist(byLength, byParam)).toBeGreaterThan(0.05);

    const s = findSnap(d, {
      cursor: pt(byLength.x + 0.05, byLength.y),
      aperture: 1,
      enabled: only("midpoint"),
    });
    expect(s?.kind).toBe("midpoint");
    expect(dist(s!.point, byLength)).toBeLessThan(1e-6);
  });

  it("finds NEAREST at the true foot, not at the radial point", () => {
    const d = withEllipse(ent());
    const cursor = pt(16, 6);
    const s = findSnap(d, { cursor, aperture: 100, enabled: only("nearest") });
    expect(s?.kind).toBe("nearest");
    // Beats every sample on the curve.
    for (let i = 0; i < 360; i++) {
      expect(dist(cursor, s!.point)).toBeLessThanOrEqual(
        dist(cursor, ellipsePointAt(shape(), (TAU * i) / 360)) + 1e-6,
      );
    }
  });

  it("offers PERPENDICULAR only where the foot is on the sweep", () => {
    const d = withEllipse(arcEnt());
    // The rubber band starts far on the OPPOSITE side, so the perpendicular
    // foot lands on the half of the ellipse the quarter-arc does not cover.
    // The nearest thing there is an ENDPOINT, and an endpoint is not a
    // perpendicular foot — offering it would put the marker where the angle is
    // not ninety degrees, which §2.5 forbids.
    const base = pt(-30, -40);
    const nearerEnd = ellipsePointAt(shape(), Math.PI / 2);
    const s = findSnap(d, {
      cursor: pt(nearerEnd.x + 0.1, nearerEnd.y),
      aperture: 5,
      enabled: only("perpendicular"),
      basePoint: base,
    });
    expect(s).toBeNull();

    // And the CLOSED ellipse, where the foot is genuinely on the curve, does
    // offer one — so the refusal above is about the sweep, not about ellipses.
    const full = withEllipse(ent());
    const foot = closestOnEllipse(shape(), base);
    const t = findSnap(full, {
      cursor: pt(foot.x + 0.1, foot.y),
      aperture: 5,
      enabled: only("perpendicular"),
      basePoint: base,
    });
    expect(t?.kind).toBe("perpendicular");
  });
});

describe("the properties palette", () => {
  const labels = (e: EllipseEntity) => editableFields(e).map((f) => f.label);
  const field = (e: EllipseEntity, label: string) =>
    fieldNamed(e, label, "number");

  it("shows two RADII and a rotation, not the stored axis vector", () => {
    // A drafter measures an ellipse by its half-widths; "the y component of the
    // major axis" is not a number anyone has in mind.
    expect(labels(ent())).toEqual(["Center X", "Center Y", "Major radius", "Minor radius", "Rotation"]);
    near(field(ent(), "Major radius").get(ent()), 10);
    near(field(ent(), "Minor radius").get(ent()), 5);
    near(field(ent(), "Rotation").get(ent()), 30);
  });

  it("offers start and end ANGLES only on an ARC", () => {
    // A closed ellipse has no ends, and boxes that turned one into an arc the
    // moment either was touched would be a trap.
    expect(labels(ent())).not.toContain("Start angle");
    expect(labels(arcEnt())).toContain("Start angle");
    expect(labels(arcEnt())).toContain("End angle");
  });

  it("shows an ANGLE, which is not the stored parameter", () => {
    // Parameter π/4 on a 2:1 ellipse sits at 26.57°, and a box labelled
    // "End angle" showing 45 would not match a protractor on the drawing.
    const e = ent({ startParam: 0, endParam: Math.PI / 4 });
    near(field(e, "End angle").get(e), 26.565, 1e-3);
  });

  it("round-trips an angle back to the parameter it names", () => {
    const e = arcEnt();
    const out = field(e, "End angle").set(e, 26.565) as EllipseEntity;
    near(out.endParam!, Math.PI / 4, 1e-4);
  });

  it("SWAPS the axes when a minor radius larger than the major is typed", () => {
    const out = field(ent(), "Minor radius").set(ent(), 40) as EllipseEntity;
    expect(out.ratio).toBeLessThanOrEqual(1);
    near(majorRadius(out), 40);
    near(minorRadius(out), 10);
  });

  it("REFUSES a radius of zero rather than collapsing the ellipse", () => {
    expect(field(ent(), "Major radius").set(ent(), 0)).toBeNull();
    expect(field(ent(), "Minor radius").set(ent(), -3)).toBeNull();
  });

  it("REFUSES a value that is not a number at all", () => {
    // A box the drafter typed nonsense into parses to NaN, and NaN survives
    // every comparison in the axis construction — it would be stored, and every
    // later read of the ellipse would come back NaN with nothing to point at.
    expect(field(ent(), "Major radius").set(ent(), Number.NaN)).toBeNull();
    expect(field(ent(), "Minor radius").set(ent(), Number.NaN)).toBeNull();
  });
});
