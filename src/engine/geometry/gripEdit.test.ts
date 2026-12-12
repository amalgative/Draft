import { describe, expect, test } from "vitest";
import {
  applyGripStretch,
  applyMultiGripStretch,
  gripRoles,
  translateEntity,
} from "./gripEdit";
import { dist, pt } from "./vec";
import {
  arcOf,
  gripPoints,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  polylineSegments,
  type ArcEntity,
  type CircleEntity,
  type Entity,
  type LineEntity,
  type PolylineEntity,
} from "../scene/entity";
import { arcMidpoint, arcStart, arcEnd, pointOnArc } from "./arc";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

describe("grip roles stay aligned with grip points", () => {
  // A mismatch here would silently apply the wrong mutation to a grip, which is
  // the kind of bug that looks like "grips are janky" rather than a clear failure.
  const cases: Entity[] = [
    makeLine("1", pt(0, 0), pt(10, 0), L),
    makeCircle("2", pt(0, 0), 5, L),
    makeArc("3", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI / 2 }, L),
    makePolyline("4", [v(0, 0), v(5, 5), v(10, 0)], false, L),
  ];
  for (const e of cases) {
    test(`${e.type}`, () => {
      expect(gripRoles(e).length).toBe(gripPoints(e).length);
    });
  }
});

describe("line grips", () => {
  const line = makeLine("1", pt(0, 0), pt(10, 0), L) as LineEntity;

  test("endpoint drag moves only that end", () => {
    const r = applyGripStretch(line, 2, pt(10, 5)) as LineEntity;
    expect(r.a).toEqual(pt(0, 0)); // far end anchored
    expect(r.b).toEqual(pt(10, 5));
  });

  test("midpoint drag translates the whole line, preserving length and angle", () => {
    const r = applyGripStretch(line, 1, pt(5, 7)) as LineEntity;
    expect(r.a).toEqual(pt(0, 7));
    expect(r.b).toEqual(pt(10, 7));
    expect(dist(r.a, r.b)).toBeCloseTo(dist(line.a, line.b), 9);
  });

  test("collapsing a line onto its other end is rejected", () => {
    expect(applyGripStretch(line, 2, pt(0, 0))).toBeNull();
  });
});

describe("circle grips", () => {
  const circle = makeCircle("1", pt(0, 0), 5, L) as CircleEntity;

  test("quadrant drag changes radius, centre anchored", () => {
    const r = applyGripStretch(circle, 1, pt(8, 0)) as CircleEntity;
    expect(r.center).toEqual(pt(0, 0));
    expect(r.radius).toBeCloseTo(8, 9);
  });

  test("centre drag translates the circle, radius unchanged", () => {
    const r = applyGripStretch(circle, 0, pt(3, 4)) as CircleEntity;
    expect(r.center).toEqual(pt(3, 4));
    expect(r.radius).toBe(5);
  });

  test("collapsing to zero radius is rejected", () => {
    expect(applyGripStretch(circle, 1, pt(0, 0))).toBeNull();
  });
});

describe("arc grips", () => {
  const arc = makeArc(
    "1",
    { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
    L,
  ) as ArcEntity;

  test("dragging an endpoint keeps the arc through the other two visible points", () => {
    // The property that matters: whatever the sweep bookkeeping does internally,
    // the arc must still pass through the points the user can see.
    const original = arcOf(arc);
    const keepMid = arcMidpoint(original);
    const keepEnd = arcEnd(original);

    const moved = applyGripStretch(arc, 0, pt(12, -3)) as ArcEntity;
    expect(moved).toBeTruthy();
    const rebuilt = arcOf(moved);
    expect(pointOnArc(rebuilt, pt(12, -3), 1e-6)).toBe(true);
    expect(pointOnArc(rebuilt, keepMid, 1e-6)).toBe(true);
    expect(pointOnArc(rebuilt, keepEnd, 1e-6)).toBe(true);
  });

  test("dragging the midpoint reshapes the bulge but keeps both ends", () => {
    const original = arcOf(arc);
    const s = arcStart(original);
    const en = arcEnd(original);

    const moved = applyGripStretch(arc, 1, pt(9, 9)) as ArcEntity;
    const rebuilt = arcOf(moved);
    expect(pointOnArc(rebuilt, s, 1e-6)).toBe(true);
    expect(pointOnArc(rebuilt, en, 1e-6)).toBe(true);
    expect(pointOnArc(rebuilt, pt(9, 9), 1e-6)).toBe(true);
  });

  test("centre drag translates the arc, radius and sweep unchanged", () => {
    const moved = applyGripStretch(arc, 3, pt(5, 5)) as ArcEntity;
    expect(moved.center).toEqual(pt(5, 5));
    expect(moved.radius).toBe(10);
    expect(moved.startAngle).toBe(arc.startAngle);
    expect(moved.endAngle).toBe(arc.endAngle);
  });

  test("dragging a point that makes the three collinear is rejected", () => {
    // Straightening an arc has no valid circumcircle; refusing beats emitting a
    // zero-curvature arc with an infinite radius.
    const original = arcOf(arc);
    const m = arcMidpoint(original);
    const en = arcEnd(original);
    // Put the dragged start exactly on the line through mid and end.
    const dir = { x: en.x - m.x, y: en.y - m.y };
    const collinear = pt(m.x - dir.x, m.y - dir.y);
    expect(applyGripStretch(arc, 0, collinear)).toBeNull();
  });
});

describe("polyline grips", () => {
  const pl = makePolyline("1", [v(0, 0), v(10, 0, 0.5), v(20, 0)], false, L) as PolylineEntity;

  test("vertex drag moves only that vertex and preserves bulges", () => {
    const r = applyGripStretch(pl, 1, pt(10, 6)) as PolylineEntity;
    expect(r.vertices[0]).toEqual(v(0, 0));
    expect(r.vertices[1]).toEqual(v(10, 6, 0.5));
    expect(r.vertices[2]).toEqual(v(20, 0));
    // The bulged span survives as an arc.
    expect(polylineSegments(r)[1].arc).toBeTruthy();
  });

  test("collapsing a span to zero length is rejected", () => {
    // Would leave the neighbouring bulge arc undefined.
    expect(applyGripStretch(pl, 1, pt(0, 0))).toBeNull();
  });

  test("an out-of-range index is rejected", () => {
    expect(applyGripStretch(pl, 99, pt(1, 1))).toBeNull();
  });

  test("closed polylines guard the wraparound span too", () => {
    const closed = makePolyline("2", [v(0, 0), v(10, 0), v(10, 10)], true, L) as PolylineEntity;
    // Dragging vertex 0 onto vertex 2 collapses the CLOSING span, which an
    // open-polyline-only guard would miss.
    expect(applyGripStretch(closed, 0, pt(10, 10))).toBeNull();
  });
});

describe("multi-grip drag", () => {
  test("moves the selected grips and anchors the rest", () => {
    const pl = makePolyline("1", [v(0, 0), v(10, 0), v(20, 0)], false, L) as PolylineEntity;
    const r = applyMultiGripStretch(pl, [0, 1], 0, 5) as PolylineEntity;
    expect(r.vertices[0]).toEqual(v(0, 5));
    expect(r.vertices[1]).toEqual(v(10, 5));
    expect(r.vertices[2]).toEqual(v(20, 0)); // anchored
  });

  test("is all-or-nothing when a step would be degenerate", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    // Dragging endpoint 0 exactly onto endpoint 2's position collapses the line.
    expect(applyMultiGripStretch(line, [0], 10, 0)).toBeNull();
  });
});

describe("translateEntity", () => {
  test("shifts every coordinate of each type", () => {
    const cases: Entity[] = [
      makeLine("1", pt(0, 0), pt(10, 0), L),
      makeCircle("2", pt(1, 1), 5, L),
      makeArc("3", { center: pt(2, 2), radius: 5, startAngle: 0, endAngle: 1 }, L),
      makePolyline("4", [v(0, 0), v(5, 5)], false, L),
    ];
    for (const e of cases) {
      const before = gripPoints(e);
      const after = gripPoints(translateEntity(e, 3, -4));
      expect(after.length).toBe(before.length);
      for (let i = 0; i < before.length; i++) {
        expect(after[i].x).toBeCloseTo(before[i].x + 3, 9);
        expect(after[i].y).toBeCloseTo(before[i].y - 4, 9);
      }
    }
  });
});
