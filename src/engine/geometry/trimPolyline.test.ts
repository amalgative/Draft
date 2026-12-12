import { describe, expect, test } from "vitest";
import { paramAtPoint, trimPolyline } from "./trimPolyline";
import { pointOnArc } from "./arc";
import { dist, pt } from "./vec";
import {
  makeCircle,
  makeLine,
  makePolyline,
  polylineLength,
  polylineSegments,
  type Entity,
  type PolylineEntity,
} from "../scene/entity";

const L = "0";
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });
let idc = 20000;
const nextId = () => String(++idc);

const pl = (verts: ReturnType<typeof v>[], closed = false) =>
  makePolyline("P", verts, closed, L) as PolylineEntity;

/** Vertical cutter at x. */
const cutterAt = (x: number) => makeLine(nextId(), pt(x, -50), pt(x, 50), L) as Entity;

describe("paramAtPoint", () => {
  test("locates a point by cumulative length along straight spans", () => {
    const p = pl([v(0, 0), v(10, 0), v(10, 10)]);
    const at = paramAtPoint(p, pt(10, 4));
    expect(at).toBeTruthy();
    expect(at!.span).toBe(1);
    expect(at!.s).toBeCloseTo(14, 6); // 10 along the first span, then 4
  });

  test("measures a bulged span by ARC length, not chord length", () => {
    // Semicircle radius 5: arc length 5π ≈ 15.71, chord only 10. Using the chord
    // would put every parameter on the wrong part of the curve.
    const p = pl([v(0, 0, 1), v(10, 0)]);
    expect(polylineLength(p)).toBeCloseTo(Math.PI * 5, 6);
    const apex = paramAtPoint(p, pt(5, -5));
    expect(apex).toBeTruthy();
    expect(apex!.s).toBeCloseTo((Math.PI * 5) / 2, 6); // halfway by arc length
  });
});

describe("TRIM an open polyline", () => {
  const three = () => pl([v(0, 0), v(10, 0), v(20, 0), v(30, 0)]);

  test("an interior cut splits it into two polylines", () => {
    const out = trimPolyline(three(), [cutterAt(6), cutterAt(24)], pt(15, 0), nextId);
    expect(out.kind).toBe("split");
    if (out.kind !== "split") return;
    const [head, tail] = out.pieces as [PolylineEntity, PolylineEntity];
    // Head runs 0 → 6, tail runs 24 → 30.
    expect(head.vertices[0]).toMatchObject({ x: 0, y: 0 });
    expect(head.vertices[head.vertices.length - 1].x).toBeCloseTo(6, 6);
    expect(tail.vertices[0].x).toBeCloseTo(24, 6);
    expect(tail.vertices[tail.vertices.length - 1].x).toBeCloseTo(30, 6);
    expect(tail.id).not.toBe(head.id);
  });

  test("clicking past the last cut shortens that end", () => {
    const out = trimPolyline(three(), [cutterAt(24)], pt(28, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as PolylineEntity;
    expect(e.vertices[0]).toMatchObject({ x: 0, y: 0 });
    expect(e.vertices[e.vertices.length - 1].x).toBeCloseTo(24, 6);
  });

  test("clicking before the first cut trims the head", () => {
    const out = trimPolyline(three(), [cutterAt(6)], pt(2, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as PolylineEntity;
    expect(e.vertices[0].x).toBeCloseTo(6, 6);
    expect(e.vertices[e.vertices.length - 1].x).toBeCloseTo(30, 6);
  });

  test("no intersections means the click is ignored", () => {
    const out = trimPolyline(three(), [], pt(15, 0), nextId);
    expect(out.kind).toBe("none");
  });

  test("cuts exactly at an endpoint are not interior cuts", () => {
    // Otherwise trimming would emit a zero-length sliver.
    const out = trimPolyline(three(), [cutterAt(0)], pt(15, 0), nextId);
    expect(out.kind).toBe("none");
  });

  test("the polyline never cuts itself", () => {
    const p = three();
    expect(trimPolyline(p, [p], pt(15, 0), nextId).kind).toBe("none");
  });

  test("every piece inherits layer and appearance", () => {
    const out = trimPolyline(three(), [cutterAt(6), cutterAt(24)], pt(15, 0), nextId);
    if (out.kind !== "split") throw new Error("expected split");
    for (const piece of out.pieces) {
      expect(piece.layerId).toBe(L);
      expect(piece.color).toBe("ByLayer");
      expect(piece.linetype).toBe("ByLayer");
    }
  });
});

describe("TRIM a closed polyline", () => {
  test("removing one span leaves exactly ONE open polyline", () => {
    // Same property as trimming a circle: a closed loop minus one span is one
    // open run, however many other cuts exist.
    const square = pl([v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true);
    // Cut the bottom edge twice.
    const out = trimPolyline(square, [cutterAt(3), cutterAt(7)], pt(5, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as PolylineEntity;
    expect(e.closed).toBe(false); // the loop is broken
    // The survivor runs from x=7 round to x=3, so it still contains the far corners.
    const xs = e.vertices.map((q) => q.x);
    expect(Math.min(...xs)).toBeCloseTo(0, 6);
    expect(Math.max(...xs)).toBeCloseTo(10, 6);
  });

  test("a closed polyline with one intersection is not trimmed", () => {
    const square = pl([v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true);
    // A SHORT cutter, stopping inside the square, so it crosses the bottom edge
    // only. `cutterAt` spans y = −50..50 and would cross the top edge as well,
    // giving two intersections — which is a valid trim and not this case.
    const short = makeLine(nextId(), pt(3, -5), pt(3, 5), L) as Entity;
    expect(trimPolyline(square, [short], pt(5, 0), nextId).kind).toBe("none");
  });
});

describe("TRIM through a bulged span", () => {
  test("the surviving curve still passes through the untouched geometry", () => {
    // THE case that catches copying the source bulge to both halves: doing that
    // doubles the curvature, so the remaining arc bulges twice as far and no
    // longer passes through the points it should.
    //
    // A semicircle from (0,0) to (10,0) dipping to (5,-5), then a straight run.
    const p = pl([v(0, 0, 1), v(10, 0), v(20, 0)]);
    // Cut the straight span at x = 15, click past it to trim the tail.
    const out = trimPolyline(p, [cutterAt(15)], pt(18, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as PolylineEntity;

    // The bulged span is untouched, so its apex must still be exactly (5, −5).
    const seg = polylineSegments(e)[0];
    expect(seg.arc).toBeTruthy();
    expect(pointOnArc(seg.arc!, pt(5, -5), 1e-6)).toBe(true);
    expect(seg.arc!.radius).toBeCloseTo(5, 6);
  });

  test("cutting INSIDE a bulged span splits its curvature correctly", () => {
    // Cut the semicircle at its apex. Each half must be a QUARTER circle on the
    // same centre and radius — not two semicircles, which is what copying the
    // bulge would produce.
    const p = pl([v(0, 0, 1), v(10, 0)]);
    // A cutter through the apex (5, −5): a horizontal line at y = −5 touches the
    // arc there tangentially, so use a vertical line at x = 5 which crosses it.
    const cutter = makeLine(nextId(), pt(5, -20), pt(5, 20), L) as Entity;
    // Click on the left half to remove it, keeping the right.
    const out = trimPolyline(p, [cutter], pt(1, -1.5), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;

    const e = out.entity as PolylineEntity;
    const seg = polylineSegments(e)[0];
    expect(seg.arc).toBeTruthy();
    // Same circle as the original.
    expect(dist(seg.arc!.center, pt(5, 0))).toBeLessThan(1e-6);
    expect(seg.arc!.radius).toBeCloseTo(5, 6);
    // A quarter of the original semicircle's sweep, so half its arc length.
    expect(polylineLength(e)).toBeCloseTo((Math.PI * 5) / 2, 5);
    // And it still runs through the apex and the right end.
    expect(pointOnArc(seg.arc!, pt(5, -5), 1e-6)).toBe(true);
    expect(pointOnArc(seg.arc!, pt(10, 0), 1e-6)).toBe(true);
  });
});

describe("cutter variety", () => {
  test("a circle cuts a polyline", () => {
    const p = pl([v(-10, 0), v(10, 0)]);
    const circle = makeCircle(nextId(), pt(0, 0), 4, L) as Entity;
    const out = trimPolyline(p, [circle], pt(0, 0), nextId);
    expect(out.kind).toBe("split");
    if (out.kind !== "split") return;
    const [head, tail] = out.pieces as [PolylineEntity, PolylineEntity];
    expect(head.vertices[head.vertices.length - 1].x).toBeCloseTo(-4, 6);
    expect(tail.vertices[0].x).toBeCloseTo(4, 6);
  });

  test("another polyline cuts a polyline", () => {
    const p = pl([v(0, 0), v(20, 0)]);
    const cutter = makePolyline(nextId(), [v(8, -5), v(8, 5)], false, L) as Entity;
    const out = trimPolyline(p, [cutter], pt(15, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as PolylineEntity;
    expect(e.vertices[e.vertices.length - 1].x).toBeCloseTo(8, 6);
  });

  test("duplicate coincident cutters do not double-cut", () => {
    const p = pl([v(0, 0), v(20, 0)]);
    const out = trimPolyline(p, [cutterAt(8), cutterAt(8)], pt(15, 0), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    expect((out.entity as PolylineEntity).vertices.length).toBe(2);
  });
});
