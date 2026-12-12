import { describe, expect, test } from "vitest";
import { extendEntity, trimEntity } from "./trim";
import { offsetDistanceThrough, offsetEntity } from "./offset";
import { arcSweep, bulgeToArc, pointOnArc } from "./arc";
import { dist, pt, type Point } from "./vec";
import { ellipseOf } from "../scene/entity";
import { ellipseAt, ellipsePointAt } from "./ellipse";
import {
  arcOf,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeSpline,
  makeText,
  type EllipseEntity,
  type SplineEntity,
  type PolylineEntity,
  type ArcEntity,
  type CircleEntity,
  type Entity,
  type LineEntity,
} from "../scene/entity";

const L = "0";
let idc = 1000;
const nextId = () => String(++idc);

/** The offset entity, failing loudly with the reason if it was refused. */
function offsetOk<T extends Entity>(e: Entity, d: number, through: Point): T {
  const r = offsetEntity(e, d, through);
  if (!r.ok) throw new Error(`offset refused: ${r.reason}`);
  return r.entity as T;
}

/** The refusal reason, failing if the offset unexpectedly succeeded. */
function offsetRefused(e: Entity, d: number, through: Point): string {
  const r = offsetEntity(e, d, through);
  if (r.ok) throw new Error("expected the offset to be refused");
  return r.reason;
}

describe("OFFSET", () => {
  test("a line offsets perpendicular, to the side clicked", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    const above = offsetOk<LineEntity>(line, 2, pt(5, 5));
    expect(above.a).toEqual(pt(0, 2));
    expect(above.b).toEqual(pt(10, 2));

    const below = offsetOk<LineEntity>(line, 2, pt(5, -5));
    expect(below.a).toEqual(pt(0, -2));
    expect(below.b).toEqual(pt(10, -2));
  });

  test("a pick exactly on the line has no side and is refused", () => {
    // Guessing a side here would be a coin flip the user cannot predict.
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(offsetRefused(line, 2, pt(5, 0))).toMatch(/one side/);
  });

  test("a circle grows outward and shrinks inward", () => {
    const c = makeCircle("1", pt(0, 0), 5, L);
    expect(offsetOk<CircleEntity>(c, 2, pt(20, 0)).radius).toBe(7);
    expect(offsetOk<CircleEntity>(c, 2, pt(1, 0)).radius).toBe(3);
  });

  test("a circle offset inward past its own radius collapses and is refused", () => {
    // spec.md §6.7: collapsing geometry must be handled, not emitted inverted.
    const c = makeCircle("1", pt(0, 0), 5, L);
    expect(offsetRefused(c, 5, pt(0.1, 0))).toMatch(/collapse/);
    expect(offsetRefused(c, 9, pt(0.1, 0))).toMatch(/collapse/);
  });

  test("an arc keeps its sweep and only changes radius", () => {
    const a = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: 1 }, L);
    const r = offsetOk<ArcEntity>(a, 3, pt(30, 0));
    expect(r.radius).toBe(13);
    expect(r.startAngle).toBe(0);
    expect(r.endAngle).toBe(1);
  });

  test("zero or negative distance is refused", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(offsetRefused(line, 0, pt(5, 5))).toMatch(/greater than zero/);
    expect(offsetRefused(line, -3, pt(5, 5))).toMatch(/greater than zero/);
  });

  test("polyline offset delegates to the mitred implementation", () => {
    // Was previously refused as unsupported; offsetPolyline now handles it, with
    // its own test file covering mitre joins and curved spans.
    const pl = makePolyline("1", [{ x: 0, y: 0, bulge: 0 }, { x: 10, y: 0, bulge: 0 }], false, L);
    expect(offsetOk(pl, 1, pt(5, 5)).type).toBe("polyline");
  });

  test("each refusal says WHICH refusal it is", () => {
    // The whole point of carrying a reason: a text entity is not a collapse, and
    // reporting one message for every failure told the drafter the wrong thing.
    const txt = makeText("1", pt(0, 0), "hello", 2.5, L);
    expect(offsetRefused(txt, 1, pt(0, 5))).toMatch(/Text cannot be offset/);
  });

  test("Through mode derives the distance from the pick", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), L);
    expect(offsetDistanceThrough(line, pt(3, 4))).toBeCloseTo(4, 9);
    const c = makeCircle("2", pt(0, 0), 5, L);
    expect(offsetDistanceThrough(c, pt(8, 0))).toBeCloseTo(3, 9);
  });

  test("Through mode works on an ellipse and a spline too", () => {
    // Both used to return null, because there was nothing to offset TO. There
    // is now, so a live distance in the prompt is no longer a promise the
    // command then breaks.
    const el = makeEllipse("1", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, L);
    // Out along the minor axis, where the curve's own normal runs.
    expect(offsetDistanceThrough(el, pt(0, 8))).toBeCloseTo(3, 6);
    const sp = makeSpline("2", { points: [pt(0, 0), pt(10, 0), pt(20, 0)], closed: false }, L);
    // Three collinear points are a straight spline, so this is exact.
    expect(offsetDistanceThrough(sp, pt(10, 2.5))).toBeCloseTo(2.5, 6);
  });

  test("an ellipse ARC offsets to an OPEN curve that ends where the arc does", () => {
    // The closed/open answer comes from the source, not from the entity type: a
    // full ellipse offsets to a ring and an arc to a run. Getting this wrong
    // joins the two ends with a span that crosses the drawing.
    const arc: EllipseEntity = makeEllipse(
      "1",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0.2, endParam: 2.0 },
      L,
    );
    const out = offsetOk<SplineEntity>(arc, 1, pt(0, 30));
    expect(out.closed).toBe(false);
    // The ends are the offsets of the arc's own ends: 1 out along the normal.
    const el = ellipseOf(arc);
    expect(dist(out.points[0], ellipsePointAt(el, 0.2))).toBeCloseTo(1, 6);
    expect(dist(out.points[out.points.length - 1], ellipsePointAt(el, 2.0))).toBeCloseTo(1, 6);
  });

  test("the offset copy INHERITS appearance and carries none of the source's geometry", () => {
    // §6.8's rule for a trim split, for the same reason: an offset is the same
    // drafting object somewhere else. And because the result is of a different
    // TYPE from its source, the fields are copied one at a time — spreading the
    // source would put a centre and a ratio into a spline's file.
    const src: EllipseEntity = {
      ...makeEllipse("1", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "walls"),
      color: "#ff0000",
      linetype: "Dashed",
      lineweight: 0.5,
      elevation: 12,
    };
    const out = offsetOk<SplineEntity>(src, 2, pt(0, 30));
    expect(out.layerId).toBe("walls");
    expect(out.color).toBe("#ff0000");
    expect(out.linetype).toBe("Dashed");
    expect(out.lineweight).toBe(0.5);
    expect(out.elevation).toBe(12);
    expect("center" in out).toBe(false);
    expect("ratio" in out).toBe(false);
  });
});

describe("TRIM — line targets", () => {
  /** A horizontal line crossed by two verticals at x=3 and x=7. */
  const setup = () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters: Entity[] = [
      makeLine("2", pt(3, -5), pt(3, 5), L),
      makeLine("3", pt(7, -5), pt(7, 5), L),
    ];
    return { target, cutters };
  };

  test("clicking between two cutters splits the line into the outer pieces", () => {
    const { target, cutters } = setup();
    const r = trimEntity(target, cutters, pt(5, 0), nextId);
    expect(r.kind).toBe("split");
    if (r.kind !== "split") return;
    const [left, right] = r.pieces as [LineEntity, LineEntity];
    expect(left.a).toEqual(pt(0, 0));
    expect(left.b.x).toBeCloseTo(3, 9);
    expect(right.a.x).toBeCloseTo(7, 9);
    expect(right.b).toEqual(pt(10, 0));
    // The new piece must be a DIFFERENT entity, and both keep the layer.
    expect(right.id).not.toBe(left.id);
    expect(right.layerId).toBe(L);
  });

  test("clicking past the last cutter pulls that end back", () => {
    const { target, cutters } = setup();
    const r = trimEntity(target, cutters, pt(9, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const e = r.entity as LineEntity;
    expect(e.a).toEqual(pt(0, 0));
    expect(e.b.x).toBeCloseTo(7, 9);
  });

  test("clicking before the first cutter pulls the start forward", () => {
    const { target, cutters } = setup();
    const r = trimEntity(target, cutters, pt(1, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const e = r.entity as LineEntity;
    expect(e.a.x).toBeCloseTo(3, 9);
    expect(e.b).toEqual(pt(10, 0));
  });

  test("with no intersections the click is ignored, not destructive", () => {
    // spec.md §6.8 left this open; deleting the whole object on a stray click is
    // hostile, so the choice is to ignore.
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const r = trimEntity(target, [makeLine("2", pt(0, 5), pt(10, 5), L)], pt(5, 0), nextId);
    expect(r.kind).toBe("none");
  });

  test("a single cutter trims the clicked side only", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [makeLine("2", pt(5, -5), pt(5, 5), L)];
    const rightClick = trimEntity(target, cutters, pt(8, 0), nextId);
    expect(rightClick.kind).toBe("modified");
    if (rightClick.kind !== "modified") return;
    expect((rightClick.entity as LineEntity).b.x).toBeCloseTo(5, 9);

    const leftClick = trimEntity(target, cutters, pt(2, 0), nextId);
    if (leftClick.kind !== "modified") throw new Error("expected modified");
    expect((leftClick.entity as LineEntity).a.x).toBeCloseTo(5, 9);
  });

  test("the target never cuts itself", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    // Passing the target in as its own cutter must not produce a bogus cut.
    expect(trimEntity(target, [target], pt(5, 0), nextId).kind).toBe("none");
  });

  test("a circle can act as a cutter", () => {
    const target = makeLine("1", pt(-10, 0), pt(10, 0), L);
    const cutters = [makeCircle("2", pt(0, 0), 4, L)];
    // Click inside the circle: the span between the two crossings goes.
    const r = trimEntity(target, cutters, pt(0, 0), nextId);
    expect(r.kind).toBe("split");
    if (r.kind !== "split") return;
    const [a, b] = r.pieces as [LineEntity, LineEntity];
    expect(a.b.x).toBeCloseTo(-4, 6);
    expect(b.a.x).toBeCloseTo(4, 6);
  });

  test("a polyline can act as a cutter", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [
      makePolyline(
        "2",
        [
          { x: 4, y: -5, bulge: 0 },
          { x: 4, y: 5, bulge: 0 },
        ],
        false,
        L,
      ),
    ];
    const r = trimEntity(target, cutters, pt(8, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as LineEntity).b.x).toBeCloseTo(4, 9);
  });
});

describe("TRIM — circle and arc targets", () => {
  test("trimming a circle turns it into an arc", () => {
    // The defining behaviour: a closed curve minus one span is exactly one arc.
    const circle = makeCircle("1", pt(0, 0), 10, L);
    const cutters = [makeLine("2", pt(-20, 0), pt(20, 0), L)]; // crosses at 0° and 180°
    // Click on the upper half — it should be removed, leaving the lower arc.
    const r = trimEntity(circle, cutters, pt(0, 10), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const arc = r.entity as ArcEntity;
    expect(arc.type).toBe("arc");
    expect(arc.radius).toBe(10);
    // The survivor contains the BOTTOM of the circle and not the top.
    expect(pointOnArc(arcOf(arc), pt(0, -10), 1e-6)).toBe(true);
    expect(pointOnArc(arcOf(arc), pt(0, 10), 1e-6)).toBe(false);
    expect(arcSweep(arcOf(arc))).toBeCloseTo(Math.PI, 6);
  });

  test("clicking the other half of the circle keeps the opposite arc", () => {
    const circle = makeCircle("1", pt(0, 0), 10, L);
    const cutters = [makeLine("2", pt(-20, 0), pt(20, 0), L)];
    const r = trimEntity(circle, cutters, pt(0, -10), nextId);
    if (r.kind !== "modified") throw new Error("expected modified");
    const arc = r.entity as ArcEntity;
    expect(pointOnArc(arcOf(arc), pt(0, 10), 1e-6)).toBe(true);
    expect(pointOnArc(arcOf(arc), pt(0, -10), 1e-6)).toBe(false);
  });

  test("a circle with fewer than two intersections is not trimmed", () => {
    const circle = makeCircle("1", pt(0, 0), 10, L);
    expect(trimEntity(circle, [], pt(0, 10), nextId).kind).toBe("none");
  });

  test("trimming an arc's end pulls that end back", () => {
    // Half arc across the top, cut by a vertical at x = 5.
    const arc = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI }, L);
    const cutters = [makeLine("2", pt(5, 0), pt(5, 20), L)];
    // The cutter meets the arc at 60°. Clicking near 0° removes 0°→60°.
    const r = trimEntity(arc, cutters, pt(10, 0.5), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const out = r.entity as ArcEntity;
    expect(out.startAngle).toBeCloseTo(Math.PI / 3, 6);
    expect(out.endAngle).toBeCloseTo(Math.PI, 6);
  });

  test("trimming an arc's middle splits it in two", () => {
    const arc = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI }, L);
    const cutters = [
      makeLine("2", pt(5, 0), pt(5, 20), L), // 60°
      makeLine("3", pt(-5, 0), pt(-5, 20), L), // 120°
    ];
    const r = trimEntity(arc, cutters, pt(0, 10), nextId); // click the 90° middle
    expect(r.kind).toBe("split");
    if (r.kind !== "split") return;
    const [first, second] = r.pieces as [ArcEntity, ArcEntity];
    expect(first.endAngle).toBeCloseTo(Math.PI / 3, 6);
    expect(second.startAngle).toBeCloseTo((2 * Math.PI) / 3, 6);
    expect(second.id).not.toBe(first.id);
  });
});

describe("EXTEND", () => {
  test("reaches the nearest boundary past the clicked end", () => {
    const target = makeLine("1", pt(0, 0), pt(5, 0), L);
    const cutters = [
      makeLine("2", pt(8, -5), pt(8, 5), L),
      makeLine("3", pt(12, -5), pt(12, 5), L),
    ];
    // Click near the right end: it must reach x=8, the NEARER boundary.
    const r = extendEntity(target, cutters, pt(5, 0));
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as LineEntity).b.x).toBeCloseTo(8, 9);
  });

  test("extends backwards from the start when clicked there", () => {
    const target = makeLine("1", pt(0, 0), pt(5, 0), L);
    const cutters = [makeLine("2", pt(-4, -5), pt(-4, 5), L)];
    const r = extendEntity(target, cutters, pt(0, 0));
    if (r.kind !== "modified") throw new Error("expected modified");
    expect((r.entity as LineEntity).a.x).toBeCloseTo(-4, 9);
    expect((r.entity as LineEntity).b).toEqual(pt(5, 0));
  });

  test("a boundary behind the extension direction is ignored", () => {
    // The cutter is on the far side of the line's other end, so extending the
    // clicked end cannot reach it.
    const target = makeLine("1", pt(0, 0), pt(5, 0), L);
    const cutters = [makeLine("2", pt(-4, -5), pt(-4, 5), L)];
    expect(extendEntity(target, cutters, pt(5, 0)).kind).toBe("none");
  });

  test("no boundary at all reports none", () => {
    const target = makeLine("1", pt(0, 0), pt(5, 0), L);
    expect(extendEntity(target, [], pt(5, 0)).kind).toBe("none");
  });

  test("an arc extends its sweep to the boundary", () => {
    // Quarter arc 0°→90°, with a vertical cutter meeting its circle at 120°.
    const arc = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, L);
    const cutters = [makeLine("2", pt(-5, 0), pt(-5, 20), L)];
    const r = extendEntity(arc, cutters, pt(0, 10)); // click the 90° end
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as ArcEntity).endAngle).toBeCloseTo((2 * Math.PI) / 3, 6);
  });

  test("a circle cannot be extended", () => {
    expect(extendEntity(makeCircle("1", pt(0, 0), 5, L), [], pt(5, 0)).kind).toBe("none");
  });

  test("extension uses the UNBOUNDED target, which trim does not", () => {
    // The distinguishing property between the two commands: this cutter does not
    // touch the line at all, so trim finds nothing while extend reaches it.
    const target = makeLine("1", pt(0, 0), pt(5, 0), L);
    const cutters = [makeLine("2", pt(9, -5), pt(9, 5), L)];
    expect(trimEntity(target, cutters, pt(2, 0), nextId).kind).toBe("none");
    expect(extendEntity(target, cutters, pt(5, 0)).kind).toBe("modified");
  });
});

describe("EXTEND — polylines (spec.md §1.7)", () => {
  const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

  test("reaches a boundary past the clicked END", () => {
    // Only the last span moves; every other vertex is untouched, which is what
    // separates extending a polyline from stretching it.
    const pl = makePolyline("1", [v(0, 0), v(5, 0), v(5, 5)], false, L);
    const wall = makeLine("2", pt(-5, 9), pt(15, 9), L);
    const r = extendEntity(pl, [wall], pt(5, 5));
    if (r.kind !== "modified") throw new Error(`expected modified, got ${r.kind}`);
    const out = r.entity as PolylineEntity;
    expect(out.vertices[2].y).toBeCloseTo(9, 9);
    expect(out.vertices[0]).toMatchObject({ x: 0, y: 0 });
    expect(out.vertices[1]).toMatchObject({ x: 5, y: 0 });
  });

  test("extends from the FIRST end when clicked there", () => {
    const pl = makePolyline("1", [v(0, 0), v(5, 0), v(5, 5)], false, L);
    const wall = makeLine("2", pt(-4, -5), pt(-4, 5), L);
    const r = extendEntity(pl, [wall], pt(0, 0));
    if (r.kind !== "modified") throw new Error("expected modified");
    const out = r.entity as PolylineEntity;
    expect(out.vertices[0].x).toBeCloseTo(-4, 9);
    // And the far end stayed where it was.
    expect(out.vertices[2]).toMatchObject({ x: 5, y: 5 });
  });

  test("extends a CURVED end span and recomputes its bulge", () => {
    // The part that cannot be carried across: bulge is the tangent of a quarter
    // of the SWEEP, and extending the span changes the sweep. Left alone, the
    // extended span would keep its old curvature and miss the boundary it was
    // just extended to — so the test checks the new endpoint is genuinely ON the
    // arc the new bulge describes.
    // The bulge belongs to the span LEAVING its vertex, so it goes on v1 to make
    // the LAST span curved. On the final vertex it would govern no span at all —
    // which is how the first version of this fixture managed to test nothing.
    const pl = makePolyline("1", [v(0, 0), v(10, 0, 0.5), v(20, 0)], false, L);
    // Centre (15, 3.75), radius 6.25 — the span dips below its chord.
    // The boundary has to be somewhere the extended arc actually GOES. This span
    // bulges up over a circle centred (15, -3.75) of radius 6.25, so its
    // rightmost reach is x = 21.25 — a wall at x = 24 is unreachable however far
    // it is extended, which is what the first version of this fixture asked for
    // and correctly got a refusal to. A wall at y = 2 the circle does cross.
    const wall = makeLine("2", pt(0, 2), pt(30, 2), L);
    const r = extendEntity(pl, [wall], pt(20, 0));
    if (r.kind !== "modified") throw new Error(`expected modified, got ${r.kind}`);
    const out = r.entity as PolylineEntity;
    const last = out.vertices[out.vertices.length - 1];
    expect(last.y).toBeCloseTo(2, 6);
    // Checked as the CIRCLE being preserved, not as the endpoint lying on the
    // arc: `bulgeToArc` builds an arc THROUGH both points by construction, so
    // that assertion is true whatever the bulge is and tests nothing. Extending
    // must keep the same circle — centre (15, 3.75), radius 6.25 — and only
    // lengthen the sweep. (A positive bulge is counter-clockwise, which puts the
    // centre to the LEFT of the chord: above it for a chord running +X.)
    const arc = bulgeToArc(out.vertices[1], last, out.vertices[1].bulge);
    expect(arc).not.toBeNull();
    expect(arc!.radius).toBeCloseTo(6.25, 6);
    expect(arc!.center.x).toBeCloseTo(15, 6);
    expect(arc!.center.y).toBeCloseTo(3.75, 6);
  });

  test("refuses a CLOSED polyline", () => {
    // It has no ends. Extending one would have to mean something else entirely.
    const pl = makePolyline("1", [v(0, 0), v(5, 0), v(5, 5)], true, L);
    const wall = makeLine("2", pt(-5, 9), pt(15, 9), L);
    expect(extendEntity(pl, [wall], pt(5, 5)).kind).toBe("none");
  });

  test("reports when nothing lies in that direction", () => {
    const pl = makePolyline("1", [v(0, 0), v(5, 0)], false, L);
    const behind = makeLine("2", pt(-9, -5), pt(-9, 5), L);
    expect(extendEntity(pl, [behind], pt(5, 0)).kind).toBe("none");
  });
});

describe("degenerate and boundary conditions", () => {
  test("a cut exactly at an endpoint is not treated as an interior cut", () => {
    // Otherwise trimming would produce a zero-length sliver.
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [makeLine("2", pt(0, -5), pt(0, 5), L)]; // exactly at t = 0
    expect(trimEntity(target, cutters, pt(5, 0), nextId).kind).toBe("none");
  });

  test("duplicate cutters at the same place do not double-cut", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [
      makeLine("2", pt(5, -5), pt(5, 5), L),
      makeLine("3", pt(5, -5), pt(5, 5), L), // coincident duplicate
    ];
    const r = trimEntity(target, cutters, pt(8, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as LineEntity).b.x).toBeCloseTo(5, 9);
  });

  test("a polyline with no cutters is left alone; extend still reports unsupported", () => {
    // TRIM now delegates polylines to trimPolyline, so this "none" is because
    // there are no cutters — see trimPolyline.test.ts for the real coverage.
    // EXTEND on polylines genuinely remains unimplemented.
    const pl = makePolyline("1", [{ x: 0, y: 0, bulge: 0 }, { x: 10, y: 0, bulge: 0 }], false, L);
    expect(trimEntity(pl, [], pt(5, 0), nextId).kind).toBe("none");
    expect(extendEntity(pl, [], pt(5, 0)).kind).toBe("none");
  });

  test("trimming preserves layer and appearance on every piece", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [
      makeLine("2", pt(3, -5), pt(3, 5), L),
      makeLine("3", pt(7, -5), pt(7, 5), L),
    ];
    const r = trimEntity(target, cutters, pt(5, 0), nextId);
    if (r.kind !== "split") throw new Error("expected split");
    for (const piece of r.pieces) {
      expect(piece.layerId).toBe(target.layerId);
      expect(piece.color).toBe(target.color);
      expect(piece.linetype).toBe(target.linetype);
      expect(piece.lineweight).toBe(target.lineweight);
    }
  });

  test("a trimmed line keeps its total geometry on the surviving side", () => {
    const target = makeLine("1", pt(0, 0), pt(10, 0), L);
    const cutters = [makeLine("2", pt(4, -5), pt(4, 5), L)];
    const r = trimEntity(target, cutters, pt(9, 0), nextId);
    if (r.kind !== "modified") throw new Error("expected modified");
    const e = r.entity as LineEntity;
    expect(dist(e.a, e.b)).toBeCloseTo(4, 9);
  });
});

/**
 * TRIM and EXTEND on an ELLIPSE (spec.md §5.6, §6.8).
 *
 * These were refused until the curve-intersection family existed. They are
 * expressible where a SPLINE's are not, and the difference is the point: a
 * sub-range of an ellipse IS an ellipse — an elliptical arc with new parameters
 * — so trimming changes two numbers rather than producing a different kind of
 * thing.
 */
describe("TRIM an ellipse", () => {
  /** 10 × 5 at the origin, and a pair of vertical lines cutting it. */
  const oval = () =>
    makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, L);
  const cutAt = (x: number) => makeLine(`c${x}`, pt(x, -20), pt(x, 20), L);

  test("a CLOSED ellipse becomes an arc, keeping the far side", () => {
    // Removing one span from a closed curve always leaves exactly one arc,
    // however many other cuts there are — the same rule a circle follows.
    const out = trimEntity(oval(), [cutAt(-5), cutAt(5)], pt(0, 5), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as EllipseEntity;
    expect(e.startParam).toBeDefined();
    // The survivor runs the LONG way round — through the bottom, away from the
    // click at the top.
    // Through `ellipseAt`, which walks the SWEEP — averaging the two
    // parameters is wrong the moment the survivor wraps past 2π, which is
    // exactly what "the long way round" means.
    const mid = ellipseAt(ellipseOf(e), 0.5);
    expect(mid.y).toBeLessThan(0);
  });

  test("refuses a closed ellipse with only ONE crossing", () => {
    // A HALF line, so it cuts the top of the oval and not the bottom: a full
    // vertical line crosses twice, and a fixture that cannot produce a single
    // crossing proves nothing about what happens when there is one.
    const out = trimEntity(oval(), [makeLine("c", pt(5, 0.1), pt(5, 20), L)], pt(0, 5), nextId);
    expect(out.kind).toBe("none");
    expect(out.kind === "none" && out.reason).toMatch(/two intersections/);
  });

  test("an ARC loses the end that was clicked", () => {
    // The upper half, cut at x = 5: clicking to the right of the cut removes
    // that end and shortens the arc.
    const half = makeEllipse(
      "e",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI },
      L,
    );
    const out = trimEntity(half, [cutAt(5)], pt(8, 3), nextId);
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as EllipseEntity;
    // It now STARTS at the cut rather than at parameter 0.
    expect(e.startParam).toBeGreaterThan(0.01);
    expect(ellipsePointAt(ellipseOf(e), e.startParam!).x).toBeCloseTo(5, 6);
  });

  test("a cut out of the MIDDLE splits it into two arcs", () => {
    const half = makeEllipse(
      "e",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI },
      L,
    );
    const out = trimEntity(half, [cutAt(5), cutAt(-5)], pt(0, 5), nextId);
    expect(out.kind).toBe("split");
    if (out.kind !== "split") return;
    const [a, b] = out.pieces as [EllipseEntity, EllipseEntity];
    // Two DISTINCT entities — sharing an id would put one of them in the
    // drawing twice.
    expect(a.id).not.toBe(b.id);
    expect(ellipsePointAt(ellipseOf(a), a.endParam!).x).toBeCloseTo(5, 6);
    expect(ellipsePointAt(ellipseOf(b), b.startParam!).x).toBeCloseTo(-5, 6);
  });

  test("does not cut itself when Quick TRIM passes every visible entity", () => {
    // Quick mode hands the target in among the cutters (spec.md §6.8), so the
    // exclusion by id is what stops an ellipse crossing itself at every sampled
    // vertex and reporting a cut wherever it looks.
    const e = oval();
    const withSelf = trimEntity(e, [e, cutAt(-5), cutAt(5)], pt(0, 5), nextId);
    const without = trimEntity(e, [cutAt(-5), cutAt(5)], pt(0, 5), nextId);
    expect(withSelf.kind).toBe("modified");
    if (withSelf.kind !== "modified" || without.kind !== "modified") return;
    const a = withSelf.entity as EllipseEntity;
    const b = without.entity as EllipseEntity;
    expect(a.startParam).toBeCloseTo(b.startParam!, 9);
    expect(a.endParam).toBeCloseTo(b.endParam!, 9);
  });

  test("cuts against a CIRCLE, which the exact solvers cannot express", () => {
    // A conic against a circle is a quartic — the case the general path exists
    // for, reached through TRIM rather than through the snap.
    const out = trimEntity(oval(), [makeCircle("c", pt(0, 0), 7, L)], pt(0, 5), nextId);
    expect(out.kind).toBe("modified");
  });
});

describe("EXTEND an elliptical arc", () => {
  const quarter = () =>
    makeEllipse(
      "e",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI / 2 },
      L,
    );

  test("reaches the boundary past the END that was clicked", () => {
    // A vertical line at x = −5 is past the arc's end (at the top), round the
    // ellipse. Clicking near that end extends to it.
    const out = extendEntity(quarter(), [makeLine("c", pt(-5, -20), pt(-5, 20), L)], pt(0.5, 5));
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as EllipseEntity;
    expect(ellipsePointAt(ellipseOf(e), e.endParam!).x).toBeCloseTo(-5, 6);
    // And its start is untouched — extending moves one end.
    expect(e.startParam).toBe(0);
  });

  test("reaches past the START end when that is the one clicked", () => {
    const out = extendEntity(quarter(), [makeLine("c", pt(5, -20), pt(5, 20), L)], pt(9.8, 0.5));
    expect(out.kind).toBe("modified");
    if (out.kind !== "modified") return;
    const e = out.entity as EllipseEntity;
    // The start went BACKWARDS round the ellipse, below the axis.
    expect(ellipsePointAt(ellipseOf(e), e.startParam!).y).toBeLessThan(0);
    expect(e.endParam).toBeCloseTo(Math.PI / 2, 9);
  });

  test("refuses to wrap all the way round onto the arc ITSELF", () => {
    // The cutter crosses the ellipse only WITHIN the quarter-arc's own sweep,
    // so the nearest crossing going forward from its end is that same crossing
    // one full turn later. Extending to it would swing the arc round past its
    // own start and swallow itself — a longer arc that draws over the geometry
    // it started as.
    const inside = makeLine("c", pt(7, 1), pt(7, 4), L);
    const out = extendEntity(quarter(), [inside], pt(0.5, 5));
    expect(out.kind).toBe("none");
    expect(out.kind === "none" && out.reason).toMatch(/No boundary/);
  });

  test("says so when nothing is in that direction", () => {
    const out = extendEntity(quarter(), [makeLine("c", pt(50, -20), pt(50, 20), L)], pt(0.5, 5));
    expect(out.kind).toBe("none");
    expect(out.kind === "none" && out.reason).toMatch(/No boundary/);
  });

  test("refuses a CLOSED ellipse, which is already all the way round", () => {
    const full = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, L);
    const out = extendEntity(full, [makeLine("c", pt(5, -20), pt(5, 20), L)], pt(10, 0));
    expect(out.kind).toBe("none");
    expect(out.kind === "none" && out.reason).toMatch(/already closed/);
  });
});

describe("⚠⚠ a CONTROL-VERTEX spline TRIMS — 10,178 of the corpus's 10,194", () => {
  /** A shallow arch from (0,0) to (20,0), peaking near y = 5. */
  const arch = () =>
    ({
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(10, 10), pt(20, 0)],
        knots: [0, 0, 0, 1, 1, 1],
      },
    }) as never;

  const nurbsOf = (e: unknown) => (e as { nurbs: { controls: { x: number; y: number }[] } }).nurbs;

  test("cut between two cutters, it becomes TWO pieces", () => {
    const out = trimEntity(
      arch(),
      [makeLine("c1", pt(5, -20), pt(5, 20), L), makeLine("c2", pt(15, -20), pt(15, 20), L)],
      pt(10, 5),
      nextId,
    );
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("split");
    if (out.kind !== "split") return;
    // ⚠ Both pieces are still SPLINES and still control-vertex ones — a trim that
    // returned a polyline would be the "convert" option nobody chose.
    for (const p of out.pieces) {
      expect(p.type).toBe("spline");
      expect(nurbsOf(p).controls.length).toBeGreaterThan(1);
    }
    // ⚠⚠ WHERE it cut, not merely that it did. The first piece must end at the
    // left cutter and the second begin at the right one — the whole point of
    // mapping the intersector's normalised `u` onto the knot domain.
    const first = nurbsOf(out.pieces[0]).controls;
    const second = nurbsOf(out.pieces[1]).controls;
    expect(first[0].x).toBeCloseTo(0, 9);
    expect(first[first.length - 1].x).toBeCloseTo(5, 6);
    expect(second[0].x).toBeCloseTo(15, 6);
    expect(second[second.length - 1].x).toBeCloseTo(20, 9);
  });

  test("⚠ clicked beyond the only cutter, it is SHORTENED rather than split", () => {
    const out = trimEntity(arch(), [makeLine("c", pt(5, -20), pt(5, 20), L)], pt(1, 1), nextId);
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("modified");
    if (out.kind !== "modified") return;
    const controls = nurbsOf(out.entity).controls;
    // The piece kept is the one the click was NOT in: from the cutter to the far
    // end, so it starts at x = 5 and still reaches 20.
    expect(controls[0].x).toBeCloseTo(5, 6);
    expect(controls[controls.length - 1].x).toBeCloseTo(20, 9);
  });

  test("⚠⚠ the same cut on a curve whose KNOT DOMAIN is not [0,1]", () => {
    /**
     * ⚠⚠ **The fixture above cannot see the mapping at all.** `nurbsCurve`
     * normalises the intersector's `u` onto [0,1] while `splitBSpline` works in
     * the KNOT domain, so `trimSpline` maps `lo + (hi−lo)·u`. **On a curve whose
     * knots already run [0,1] that map is the identity, and dropping it entirely
     * still passes.**
     *
     * ⚠ This curve is the same arch on knots `[0,0,0,4,4,4]` — same geometry,
     * domain [0,4]. A missing or wrong map puts the cut at a quarter of where it
     * was asked for. *Vary where you stand, not only what you stand on.*
     */
    const wide = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(10, 10), pt(20, 0)],
        knots: [0, 0, 0, 4, 4, 4],
      },
    } as never;
    const out = trimEntity(
      wide,
      [makeLine("c1", pt(5, -20), pt(5, 20), L), makeLine("c2", pt(15, -20), pt(15, 20), L)],
      pt(10, 5),
      nextId,
    );
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("split");
    if (out.kind !== "split") return;
    const first = nurbsOf(out.pieces[0]).controls;
    const second = nurbsOf(out.pieces[1]).controls;
    expect(first[first.length - 1].x, "left piece does not end at the cutter").toBeCloseTo(5, 6);
    expect(second[0].x, "right piece does not start at the cutter").toBeCloseTo(15, 6);
  });

  test("⚠ with nothing crossing it, it refuses rather than guessing", () => {
    const out = trimEntity(arch(), [makeLine("c", pt(50, -20), pt(50, 20), L)], pt(10, 5), nextId);
    expect(out.kind).toBe("none");
  });
});

describe("⚠⚠ a FIT-POINT spline still refuses, and it is now the only one that does", () => {
  /**
   * ⚠ **§5.8's sentence is right about this curve and about 0.16% of the corpus's.**
   * *"A sub-range of a curve through its points is not a curve through any
   * subset of them"* — measured, 16 of 10,194 splines carry fit points, all
   * sixteen in `basement_v1`. The other 10,178 are control-vertex NURBS, which
   * knot insertion splits exactly, and they no longer take this branch.
   */
  test("TRIM names the representation, not the intersections", () => {
    // The crossings ARE computable and always were. What a trimmed FIT-POINT
    // spline is not is a spline: cutting one means re-fitting a different curve
    // wearing the same points.
    const s = makeSpline("s", { points: [pt(0, 0), pt(10, 8), pt(20, 0)], closed: false }, L);
    const t = trimEntity(s, [makeLine("c", pt(5, -20), pt(5, 20), L)], pt(0, 0), nextId);
    expect(t.kind === "none" && t.reason).toMatch(/not a spline through the same points/);
  });

  test("⚠⚠ a FIT-POINT spline still refuses EXTEND, and now it is the ONLY kind that does", () => {
    /**
     * ⚠ §5.8's sentence is true of this curve: a longer curve through the same
     * fit points is a DIFFERENT curve fitted to them. **It stays, and it is now
     * aimed only where it is true** — 16 of the corpus's 10,194 splines.
     */
    const s = makeSpline("s", { points: [pt(0, 0), pt(10, 8), pt(20, 0)], closed: false }, L);
    const x = extendEntity(s, [makeLine("c", pt(50, -20), pt(50, 20), L)], pt(20, 0));
    expect(x.kind).toBe("none");
    expect(x.kind === "none" && x.reason).toMatch(/not a spline through the same points/);
  });

  test("⚠ and it extends the NEAR end too, as line and arc both do", () => {
    // ⚠ `line` reads `nearA`, `arc` reads `nearStart`; a spline that only grew
    // one way would be the quiet sibling. Clicking near the START must move the
    // start and leave the far end alone.
    const arch = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: { degree: 2, controls: [pt(0, 0), pt(10, 10), pt(20, 0)], knots: [0, 0, 0, 1, 1, 1] },
    } as never;
    const out = extendEntity(arch, [makeLine("c", pt(-4, -40), pt(-4, 40), L)], pt(0, 0));
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("modified");
    if (out.kind !== "modified") return;
    const n = (out.entity as { nurbs: { controls: { x: number }[] } }).nurbs;
    expect(n.controls[0].x, "the start did not reach the cutter").toBeCloseTo(-4, 6);
    expect(n.controls[n.controls.length - 1].x, "the far end moved").toBeCloseTo(20, 9);
  });

  test("⚠⚠ a boundary past the curve's own INFINITY is refused, and named as that", () => {
    /**
     * ⚠⚠ **The case no real drawing can produce** — all 10,194 of the corpus's
     * splines are polynomial, so their denominator is identically 1 and they have
     * no pole. This constructs one deliberately, because a branch with no
     * coverage is a branch somebody deletes.
     *
     * A rational quadratic with `w = 2` has a pole at `t ≈ 1.366`: the
     * continuation runs to infinity there and returns on its far branch, around
     * `x ∈ [−14, 0.5], y ∈ [4, 37]`. **A cutter there is reachable in the algebra
     * and is not a shape that can be drawn**, so it is refused — and refused with
     * its own sentence rather than "no boundary", which would be false.
     */
    const conic = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(1, 2), pt(2, 0)],
        knots: [0, 0, 0, 1, 1, 1],
        weights: [1, 2, 1],
      },
    } as never;
    const onFarBranch = extendEntity(conic, [makeLine("c", pt(-6, 12), pt(0, 12), L)], pt(2, 0));
    expect(onFarBranch.kind).toBe("none");
    expect(onFarBranch.kind === "none" && onFarBranch.reason).toMatch(/through infinity/i);
  });

  test("⚠⚠ and a boundary that is on NEITHER branch says 'no boundary', not that", () => {
    /**
     * ⚠ **The first version of this code got this wrong**, and it is the same
     * two-facts-one-sentence defect the rest of the file is about: it answered
     * "through infinity" whenever the curve HAD a pole, so a boundary that was
     * simply not there got a confident sentence about a branch it was never on.
     * **The far branch is now searched before that claim is made.**
     */
    const conic = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(1, 2), pt(2, 0)],
        knots: [0, 0, 0, 1, 1, 1],
        weights: [1, 2, 1],
      },
    } as never;
    const nowhere = extendEntity(conic, [makeLine("c", pt(30, 30), pt(40, 30), L)], pt(2, 0));
    expect(nowhere.kind).toBe("none");
    expect(nowhere.kind === "none" && nowhere.reason).toMatch(/No boundary/i);
    expect(nowhere.kind === "none" && nowhere.reason).not.toMatch(/infinity/i);
  });

  test("⚠ a rational curve still reaches what IS before its pole", () => {
    // ⚠⚠ The regression this file exists for: searching the whole extension in one
    // shot MISSED this. Near a pole the curve sweeps thousands of units, the
    // sampler spends its budget on the excursion, and a crossing early in the
    // extension falls between samples. It passes x = 10 at t ≈ 1.31.
    const conic = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(1, 2), pt(2, 0)],
        knots: [0, 0, 0, 1, 1, 1],
        weights: [1, 2, 1],
      },
    } as never;
    const out = extendEntity(conic, [makeLine("c", pt(10, -1e5), pt(10, 1e5), L)], pt(2, 0));
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("modified");
    if (out.kind !== "modified") return;
    const n = (out.entity as { nurbs: { controls: { x: number }[] } }).nurbs;
    expect(n.controls[n.controls.length - 1].x).toBeCloseTo(10, 4);
  });

  test("⚠⚠ a CONTROL-VERTEX spline EXTENDS, along its own continuation", () => {
    /**
     * ⚠⚠ **The key that used to answer here — "a spline has no shape beyond its
     * ends" — was deleted in the commit that made this pass.** It was written
     * three hours earlier, was correct when written, and was refuted by the
     * thing that replaced it: a clamped B-spline's end span is a polynomial
     * defined everywhere, so its continuation is recovered rather than invented.
     *
     * ⚠ The arch spans x ∈ [0,20]; the cutter is a vertical line at x = 24, which
     * the continuation reaches on its way down. Nothing before x = 20 crosses it,
     * so this can only pass by extending.
     */
    const arch = {
      ...makeSpline("s", { points: [], closed: false }, L),
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(10, 10), pt(20, 0)],
        knots: [0, 0, 0, 1, 1, 1],
      },
    } as never;
    const out = extendEntity(arch, [makeLine("c", pt(24, -40), pt(24, 40), L)], pt(20, 0));
    expect(out.kind, out.kind === "none" ? out.reason : "").toBe("modified");
    if (out.kind !== "modified") return;
    const n = (out.entity as { nurbs: { controls: { x: number }[] } }).nurbs;
    // ⚠ It reaches the cutter and stops there — asserting WHERE, not merely that
    // the entity changed. The last control point of a clamped curve is its end.
    expect(n.controls[n.controls.length - 1].x).toBeCloseTo(24, 6);
    // ⚠ And it grew rather than being replaced: the start is still the start.
    expect(n.controls[0].x).toBeCloseTo(0, 9);
  });

});
