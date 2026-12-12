import { describe, expect, test } from "vitest";
import { chamferLines, filletLines } from "./fillet";
import { arcSweep, pointOnArc } from "./arc";
import { dist, perpendicularFoot, pt } from "./vec";
import { arcOf, makeLine, type ArcEntity, type LineEntity } from "../scene/entity";

const L = "0";
let idc = 5000;
const nextId = () => String(++idc);
const line = (ax: number, ay: number, bx: number, by: number) =>
  makeLine(String(++idc), pt(ax, ay), pt(bx, by), L) as LineEntity;

/** Perpendicular distance from p to the INFINITE line through a and b. */
const distToInfiniteLine = (p: { x: number; y: number }, a: LineEntity): number => {
  const foot = perpendicularFoot(p, a.a, a.b);
  return foot ? dist(p, foot) : Infinity;
};

describe("FILLET — the tangency property", () => {
  test("the arc is genuinely tangent to both lines", () => {
    // The property that defines a fillet: the centre is exactly `radius` from
    // both lines, and each tangency point lies on its own line AND on the arc.
    // Any sign or bisector error breaks one of these three.
    const l1 = line(0, 0, 10, 0); // along +X
    const l2 = line(0, 0, 0, 10); // along +Y
    const r = 3;

    const out = filletLines(l1, l2, pt(6, 0), pt(0, 6), r, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const arc = out.result.connector as ArcEntity;
    expect(arc.type).toBe("arc");
    expect(arc.radius).toBeCloseTo(r, 9);

    // Centre is r from both lines.
    expect(distToInfiniteLine(arc.center, l1)).toBeCloseTo(r, 9);
    expect(distToInfiniteLine(arc.center, l2)).toBeCloseTo(r, 9);
    // For a right angle the centre lands at (r, r).
    expect(arc.center.x).toBeCloseTo(r, 9);
    expect(arc.center.y).toBeCloseTo(r, 9);

    // Each trimmed line ends at its tangency point, which is on the arc.
    const [t1, t2] = out.result.lines;
    for (const trimmed of [t1, t2]) {
      const ends = [trimmed.a, trimmed.b];
      const onArc = ends.filter((p) => pointOnArc(arcOf(arc), p, 1e-6));
      expect(onArc.length).toBe(1);
    }
    // A right-angle fillet sweeps 90°.
    expect(arcSweep(arcOf(arc))).toBeCloseTo(Math.PI / 2, 6);
  });

  test("tangency holds at an acute angle too", () => {
    const l1 = line(0, 0, 10, 0);
    const l2 = line(0, 0, 10, 6); // ~31°
    const r = 1.5;
    const out = filletLines(l1, l2, pt(8, 0), pt(8, 4.8), r, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const arc = out.result.connector as ArcEntity;
    expect(distToInfiniteLine(arc.center, l1)).toBeCloseTo(r, 6);
    expect(distToInfiniteLine(arc.center, l2)).toBeCloseTo(r, 6);
    // Acute corners give a fillet sweeping MORE than 90° (π − angle).
    expect(arcSweep(arcOf(arc))).toBeGreaterThan(Math.PI / 2);
  });

  test("the fillet is the MINOR arc, never its reflex complement", () => {
    // Taking the wrong ordering yields a sweep over π, which visually wraps the
    // long way round and is instantly wrong.
    const cases: [number, number][] = [
      [10, 0],
      [0, 10],
      [-10, 0],
      [0, -10],
      [7, 7],
      [-7, 7],
    ];
    for (const [bx, by] of cases) {
      const l1 = line(0, 0, 10, 0);
      const l2 = line(0, 0, bx, by);
      const out = filletLines(l1, l2, pt(5, 0), pt(bx / 2, by / 2), 1, nextId);
      if (!out.ok) continue; // collinear cases legitimately fail
      const arc = out.result.connector as ArcEntity;
      expect(arcSweep(arcOf(arc))).toBeLessThan(Math.PI + 1e-9);
    }
  });
});

describe("FILLET — the special cases that are features", () => {
  test("radius zero is a CLEAN CORNER: lines meet, nothing is created", () => {
    // spec.md §6.9 — not an error, a distinct tool.
    const l1 = line(0, 0, 10, 0);
    const l2 = line(6, -5, 6, 5);
    const out = filletLines(l1, l2, pt(2, 0), pt(6, -2), 0, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.connector).toBeNull();
    // Both lines now terminate exactly at the intersection (6, 0).
    const [a, b] = out.result.lines;
    const meets = (l: LineEntity) =>
      dist(l.a, pt(6, 0)) < 1e-9 || dist(l.b, pt(6, 0)) < 1e-9;
    expect(meets(a)).toBe(true);
    expect(meets(b)).toBe(true);
  });

  test("a clean corner EXTENDS lines that do not reach the corner", () => {
    // The corner is virtual: neither segment reaches (10, 0).
    const l1 = line(0, 0, 5, 0);
    const l2 = line(10, 5, 10, 20);
    const out = filletLines(l1, l2, pt(4, 0), pt(10, 8), 0, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const [a, b] = out.result.lines;
    expect(Math.max(a.a.x, a.b.x)).toBeCloseTo(10, 9); // line 1 grew to x = 10
    expect(Math.min(b.a.y, b.b.y)).toBeCloseTo(0, 9); // line 2 grew down to y = 0
  });

  test("PARALLEL lines give a semicircle and ignore the radius", () => {
    const l1 = line(0, 0, 10, 0);
    const l2 = line(0, 4, 10, 4);
    // A wildly wrong radius must be ignored rather than honoured or rejected.
    const out = filletLines(l1, l2, pt(0.5, 0), pt(0.5, 4), 999, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const arc = out.result.connector as ArcEntity;
    // Half the 4-unit gap.
    expect(arc.radius).toBeCloseTo(2, 9);
    expect(arcSweep(arcOf(arc))).toBeCloseTo(Math.PI, 6);
    // The joined ends are the ones nearest the picks.
    expect(pointOnArc(arcOf(arc), pt(0, 0), 1e-6)).toBe(true);
    expect(pointOnArc(arcOf(arc), pt(0, 4), 1e-6)).toBe(true);
    // The lines themselves are untouched — a semicircle already meets their ends.
    expect(out.result.lines[0]).toEqual(l1);
  });
});

describe("FILLET — click-side bias", () => {
  test("picking different quadrants of an X fillets different corners", () => {
    // Two crossing lines make four quadrants; the pick points choose one
    // (spec.md §6.9). The centre must land in the picked quadrant.
    const l1 = line(-10, 0, 10, 0);
    const l2 = line(0, -10, 0, 10);
    const r = 2;

    const q1 = filletLines(l1, l2, pt(5, 0), pt(0, 5), r, nextId);
    const q3 = filletLines(l1, l2, pt(-5, 0), pt(0, -5), r, nextId);
    expect(q1.ok && q3.ok).toBe(true);
    if (!q1.ok || !q3.ok) return;

    const c1 = (q1.result.connector as ArcEntity).center;
    const c3 = (q3.result.connector as ArcEntity).center;
    expect(c1.x).toBeGreaterThan(0);
    expect(c1.y).toBeGreaterThan(0);
    expect(c3.x).toBeLessThan(0);
    expect(c3.y).toBeLessThan(0);
  });

  test("the surviving tail is the one the user picked", () => {
    const l1 = line(-10, 0, 10, 0);
    const l2 = line(0, -10, 0, 10);
    const out = filletLines(l1, l2, pt(5, 0), pt(0, 5), 2, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const [h] = out.result.lines;
    // The +X tail survives; the −X tail is discarded, so both endpoints are ≥ 0.
    expect(Math.min(h.a.x, h.b.x)).toBeGreaterThanOrEqual(0);
    expect(Math.max(h.a.x, h.b.x)).toBeCloseTo(10, 9);
  });
});

describe("FILLET — rejections", () => {
  test("a radius too large for the segments is refused", () => {
    const l1 = line(0, 0, 2, 0);
    const l2 = line(0, 0, 0, 2);
    const out = filletLines(l1, l2, pt(1, 0), pt(0, 1), 50, nextId);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("too-large");
  });

  test("collinear lines have no corner to round", () => {
    const l1 = line(0, 0, 5, 0);
    const l2 = line(6, 0, 12, 0);
    const out = filletLines(l1, l2, pt(2, 0), pt(9, 0), 1, nextId);
    expect(out.ok).toBe(false);
  });

  test("a negative radius is refused", () => {
    const out = filletLines(line(0, 0, 10, 0), line(0, 0, 0, 10), pt(5, 0), pt(0, 5), -2, nextId);
    expect(out.ok).toBe(false);
  });

  test("a degenerate (zero-length) segment is refused", () => {
    const out = filletLines(line(3, 3, 3, 3), line(0, 0, 0, 10), pt(3, 3), pt(0, 5), 1, nextId);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("degenerate");
  });
});

describe("CHAMFER", () => {
  test("cuts the corner with a straight segment at the given distances", () => {
    const l1 = line(0, 0, 10, 0);
    const l2 = line(0, 0, 0, 10);
    const out = chamferLines(l1, l2, pt(6, 0), pt(0, 6), 3, 4, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const conn = out.result.connector as LineEntity;
    expect(conn.type).toBe("line");
    // Endpoints are 3 along +X and 4 along +Y from the corner.
    const ends = [conn.a, conn.b];
    expect(ends.some((p) => dist(p, pt(3, 0)) < 1e-9)).toBe(true);
    expect(ends.some((p) => dist(p, pt(0, 4)) < 1e-9)).toBe(true);
    // And the classic 3-4-5 hypotenuse.
    expect(dist(conn.a, conn.b)).toBeCloseTo(5, 9);
  });

  test("equal distances give a symmetric cut", () => {
    const out = chamferLines(
      line(0, 0, 10, 0),
      line(0, 0, 0, 10),
      pt(5, 0),
      pt(0, 5),
      2,
      2,
      nextId,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const conn = out.result.connector as LineEntity;
    expect(dist(conn.a, conn.b)).toBeCloseTo(Math.sqrt(8), 9);
  });

  test("PARALLEL lines are invalid for chamfer, unlike fillet", () => {
    // The asymmetry is deliberate (spec.md §6.9): a semicircle can join parallel
    // lines, a straight cut cannot.
    const out = chamferLines(
      line(0, 0, 10, 0),
      line(0, 4, 10, 4),
      pt(5, 0),
      pt(5, 4),
      1,
      1,
      nextId,
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("parallel");
  });

  test("both distances zero is a clean corner", () => {
    const out = chamferLines(
      line(0, 0, 10, 0),
      line(6, -5, 6, 5),
      pt(2, 0),
      pt(6, -2),
      0,
      0,
      nextId,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.connector).toBeNull();
  });

  test("a distance longer than its segment is refused", () => {
    const out = chamferLines(
      line(0, 0, 2, 0),
      line(0, 0, 0, 2),
      pt(1, 0),
      pt(0, 1),
      50,
      1,
      nextId,
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toBe("too-large");
  });
});

describe("property inheritance", () => {
  test("the new geometry inherits the FIRST picked entity", () => {
    // spec.md §6.9 — and it must be a NEW id, not a reused one.
    const l1 = { ...line(0, 0, 10, 0), layerId: "walls", color: "#ff0000" } as LineEntity;
    const l2 = line(0, 0, 0, 10);
    const out = filletLines(l1, l2, pt(5, 0), pt(0, 5), 2, nextId);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const arc = out.result.connector as ArcEntity;
    expect(arc.layerId).toBe("walls");
    expect(arc.color).toBe("#ff0000");
    expect(arc.id).not.toBe(l1.id);
    expect(arc.id).not.toBe(l2.id);
  });
});
