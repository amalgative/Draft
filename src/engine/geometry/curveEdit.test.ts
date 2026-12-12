import { describe, expect, it } from "vitest";
import {
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  type Entity,
  type PolyVertex,
} from "../scene/entity";
import { curveLength, isClosedCurve } from "./along";
import { bulgeToArc } from "./arc";
import { dist } from "./vec";
import { breakCurve, joinCurves, lengthenCurve } from "./curveEdit";

/**
 * §6.13's BREAK, JOIN and LENGTHEN — three more of §15's refusals, specified
 * before being built.
 *
 * The tests worth having are the ones about the CASES §6.13 had to decide,
 * because those are the ones a second implementation would get differently: what
 * a closed curve breaks into, whether JOIN bridges a gap, and which end
 * LENGTHEN moves.
 */
const ids = () => {
  let n = 0;
  return () => `new${n++}`;
};

const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });
const line = (id = "l") => makeLine(id, { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
const len = (e: Entity) => curveLength(e) ?? 0;

describe("BREAK on an open curve", () => {
  it("leaves the two outer pieces", () => {
    const out = breakCurve(line(), 3, 7, ids());
    expect(out.kind).toBe("broken");
    if (out.kind !== "broken") return;
    expect(out.pieces).toHaveLength(2);
    expect(len(out.pieces[0])).toBeCloseTo(3, 9);
    expect(len(out.pieces[1])).toBeCloseTo(3, 9);
  });

  it("takes the points in EITHER order — a right-to-left pick means the same gap", () => {
    const forward = breakCurve(line(), 3, 7, ids());
    const backward = breakCurve(line(), 7, 3, ids());
    expect(forward.kind).toBe("broken");
    if (forward.kind !== "broken" || backward.kind !== "broken") return;
    expect(backward.pieces.map(len)).toEqual(forward.pieces.map(len));
  });

  it("leaves ONE piece when the break runs off an end", () => {
    const out = breakCurve(line(), 7, 20, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(1);
    expect(len(out.pieces[0])).toBeCloseTo(7, 9);
  });

  it("breaks at a SINGLE point into two pieces that still meet", () => {
    // §6.13: the same command with the second point equal to the first, not a
    // second command.
    const out = breakCurve(line(), 4, 4, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(2);
    expect(len(out.pieces[0]) + len(out.pieces[1])).toBeCloseTo(10, 9);
  });

  it("refuses to remove the whole thing, and names ERASE", () => {
    const out = breakCurve(line(), 0, 10, ids());
    expect(out.kind).toBe("none");
    if (out.kind === "none") expect(out.reason).toMatch(/ERASE/);
  });
});

describe("BREAK on a CLOSED curve", () => {
  it("leaves ONE open piece, running the other way round", () => {
    // §6.13's most surprising case, and the surprise is unavoidable: the
    // alternatives are refusing to break a circle and guessing which arc was
    // wanted. A quarter removed from a circumference of 2π·10 leaves 3/4 of it.
    const c = makeCircle("c", { x: 0, y: 0 }, 10, "0");
    const quarter = (Math.PI * 2 * 10) / 4;
    const out = breakCurve(c, 0, quarter, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(1);
    expect(out.pieces[0].type).toBe("arc");
    expect(len(out.pieces[0])).toBeCloseTo(quarter * 3, 6);
    expect(isClosedCurve(out.pieces[0])).toBe(false);
  });

  it("breaks a circle at ONE point into a full-turn arc", () => {
    // Not into nothing, which a zero-sweep arc would be — and not into two.
    const c = makeCircle("c", { x: 0, y: 0 }, 10, "0");
    const out = breakCurve(c, 3, 3, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(1);
    expect(len(out.pieces[0])).toBeCloseTo(Math.PI * 2 * 10, 3);
  });
});

describe("BREAK on a polyline", () => {
  it("keeps the vertices on either side and cuts the two end segments", () => {
    const pl = makePolyline("p", [v(0, 0), v(10, 0), v(10, 10)], false, "0");
    const out = breakCurve(pl, 4, 12, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(2);
    expect(len(out.pieces[0])).toBeCloseTo(4, 6);
    expect(len(out.pieces[1])).toBeCloseTo(8, 6);
  });

  it("RECOMPUTES the bulge of a cut arc segment, rather than carrying it over", () => {
    // ⚠ Half of a bulged segment is a different arc from the one it came out of.
    // Carrying the bulge across would leave a piece whose ends are right and
    // whose curvature is wrong — visible, and wrong in a way that looks
    // deliberate.
    const half = makePolyline("p", [v(0, 0, 1), v(10, 0)], false, "0");
    const semicircle = Math.PI * 5;
    expect(len(half)).toBeCloseTo(semicircle, 6);
    const out = breakCurve(half, semicircle / 2, semicircle, ids());
    if (out.kind !== "broken") throw new Error(out.reason);
    expect(out.pieces).toHaveLength(1);
    // A quarter turn of radius 5, not a half turn.
    expect(len(out.pieces[0])).toBeCloseTo(semicircle / 2, 4);
  });
});

describe("BREAK refuses what has no length", () => {
  it("names ERASE for a point", () => {
    const p = { id: "p", type: "point", at: { x: 0, y: 0 }, layerId: "0" } as unknown as Entity;
    const out = breakCurve(p, 0, 1, ids());
    expect(out.kind).toBe("none");
    if (out.kind === "none") expect(out.reason).toMatch(/ERASE removes it whole/);
  });
});

describe("JOIN", () => {
  it("makes ONE LINE from two collinear halves", () => {
    // §6.13, and it is what a drafter who joined two halves of a wall expects to
    // select afterwards.
    const a = makeLine("a", { x: 0, y: 0 }, { x: 5, y: 0 }, "0");
    const b = makeLine("b", { x: 5, y: 0 }, { x: 10, y: 0 }, "0");
    const out = joinCurves([a, b], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.entity.type).toBe("line");
    expect(len(out.entity)).toBeCloseTo(10, 9);
    expect(out.consumed.sort()).toEqual(["a", "b"]);
  });

  it("makes a POLYLINE from a chain that turns", () => {
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 10, y: 0 }, { x: 10, y: 10 }, "0");
    const out = joinCurves([a, b], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.entity.type).toBe("polyline");
    expect(len(out.entity)).toBeCloseTo(20, 9);
  });

  it("does not care what ORDER they were selected in", () => {
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 10, y: 0 }, { x: 10, y: 10 }, "0");
    const forward = joinCurves([a, b], ids());
    const backward = joinCurves([b, a], ids());
    if (forward.kind !== "joined" || backward.kind !== "joined") throw new Error("not joined");
    expect(len(backward.entity)).toBeCloseTo(len(forward.entity), 9);
  });

  it("links a curve whose direction is REVERSED relative to the chain", () => {
    // A drafter drew one wall left-to-right and the next right-to-left. Nothing
    // on screen says so, and refusing would be inexplicable.
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 20, y: 0 }, { x: 10, y: 0 }, "0");
    const out = joinCurves([a, b], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(20, 9);
  });

  it("CLOSES the polyline when the chain comes back to its start", () => {
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 10, y: 0 }, { x: 10, y: 10 }, "0");
    const c = makeLine("c", { x: 10, y: 10 }, { x: 0, y: 0 }, "0");
    const out = joinCurves([a, b, c], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(isClosedCurve(out.entity)).toBe(true);
  });

  it("REFUSES a gap, and names how far apart they were", () => {
    // ⚠ Deliberately stricter than other CAD programs, which bridge gaps for polylines. A
    // bridged gap is invisible afterwards, and the useful half of the refusal is
    // the distance — which is the number a drafter needs to decide what to do.
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 10.5, y: 0 }, { x: 20, y: 0 }, "0");
    const out = joinCurves([a, b], ids());
    expect(out.kind).toBe("none");
    if (out.kind === "none") {
      expect(out.reason).toMatch(/0\.5000 apart/);
      expect(out.reason).toMatch(/will not bridge a gap/);
    }
  });

  it("refuses a single curve, because one thing is already whole", () => {
    const out = joinCurves([line()], ids());
    expect(out.kind).toBe("none");
  });
});

/**
 * ⚠ **JOIN and CURVATURE — the case that was missing rather than failing.**
 *
 * Every test above is made of straight lines, and for as long as that was the
 * whole suite JOIN was silently replacing arcs with their chords and dropping a
 * polyline's bulges. The tests here are the ones that had to exist for that to
 * be visible, and the shape to carry away is that a suite can be green, thorough
 * about its refusals, and blind to a whole KIND of input.
 *
 * A QUARTER arc throughout, never a semicircle: a semicircle's bulge is exactly
 * ±1, where a magnitude error and a correct answer are the same number.
 */
describe("JOIN keeps the curvature it was given", () => {
  /** A quarter circle, radius 5, from (10,0) round to (15,5). Bulge tan(π/8). */
  const quarter = (id = "a") =>
    makeArc(
      id,
      { center: { x: 10, y: 5 }, radius: 5, startAngle: -Math.PI / 2, endAngle: 0 },
      "0",
    );
  const QUARTER_LEN = (Math.PI * 5) / 2;
  const QUARTER_BULGE = Math.tan(Math.PI / 8);

  /**
   * The one curved span of a joined polyline, read back as an arc.
   *
   * Reconstructing it is what makes the SIGN checkable: a bulge and its negative
   * give the same endpoints and the same length, and differ only in which side
   * of the chord the centre falls on. Asserting exactly one span curves is the
   * vacuity guard — without it a result with no curvature at all would make
   * every assertion about `arc` unreachable rather than failing.
   */
  const onlyCurvedSpan = (e: Entity) => {
    if (e.type !== "polyline") throw new Error(`expected a polyline, got a ${e.type}`);
    const at = e.vertices.findIndex((q) => q.bulge !== 0);
    expect(e.vertices.filter((q) => q.bulge !== 0)).toHaveLength(1);
    const next = e.vertices[(at + 1) % e.vertices.length];
    const arc = bulgeToArc(e.vertices[at], next, e.vertices[at].bulge);
    if (!arc) throw new Error("that span is straight");
    return arc;
  };

  /**
   * The joined curve's one curved span is the quarter circle centred (10,5).
   *
   * ⚠ The CENTRE is the assertion, because it is the only thing that moves when
   * a bulge's sign is wrong: the same magnitude with the opposite sign is an arc
   * of identical length between identical endpoints, on the other side of the
   * chord. A length check and a vertex check are both blind to it.
   */
  const expectOnTheQuarterCircle = (e: Entity) => {
    const arc = onlyCurvedSpan(e);
    expect(arc.center.x).toBeCloseTo(10, 9);
    expect(arc.center.y).toBeCloseTo(5, 9);
    expect(arc.radius).toBeCloseTo(5, 9);
  };

  it("carries an ARC across as a BULGED span, not as its chord", () => {
    // The defect this gates: the joined curve came back 17.07 long — the chord —
    // where the true figure is 17.85. A LENGTH assertion is the one that says
    // the arc is still an arc, because a chord is always shorter.
    const l = makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const out = joinCurves([l, quarter()], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.entity.type).toBe("polyline");
    expect(len(out.entity)).toBeCloseTo(10 + QUARTER_LEN, 9);
    if (out.entity.type !== "polyline") return;
    // ⚠ The bulge belongs to the span that LEAVES the joint, so it sits on the
    // middle vertex — not on the one the arc entity called its start in the
    // array, and not on the chain's own first vertex.
    expect(out.entity.vertices.map((p) => p.bulge)).toEqual([
      0,
      expect.closeTo(QUARTER_BULGE, 9),
      0,
    ]);
  });

  it("puts the arc on the same circle whichever END of the chain it links to", () => {
    // Walking from the LINE appends the arc; walking from the ARC prepends the
    // line. Different branches, one answer — and the answer is the circle the
    // arc was always on.
    const forward = joinCurves(
      [makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"), quarter()],
      ids(),
    );
    const fromTheArc = joinCurves(
      [quarter(), makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, "0")],
      ids(),
    );
    if (forward.kind !== "joined" || fromTheArc.kind !== "joined") throw new Error("not joined");
    expect(len(fromTheArc.entity)).toBeCloseTo(len(forward.entity), 9);
    for (const out of [forward, fromTheArc]) expectOnTheQuarterCircle(out.entity);
  });

  /**
   * ⚠ **The two branches that REVERSE the incoming curve, and they took a
   * deliberate fixture to reach.**
   *
   * Four mutations survived the tests above — every one of them in
   * `reversedSpan` — because linking an arc "from the other end of the chain"
   * is not the same as linking a REVERSED arc, and neither fixture above did the
   * second. A chain is only walked backwards when the incoming curve's own
   * direction runs INTO the joint rather than out of it, which is a property of
   * how the two were drawn, not of which one was picked first.
   *
   * Both use an arc stored CCW from (15,5) to (10,10), so a line meeting it at
   * (10,10) meets its END and a line meeting it at (15,5) meets its START.
   */
  const cornerArc = (id = "a") =>
    makeArc(id, { center: { x: 10, y: 5 }, radius: 5, startAngle: 0, endAngle: Math.PI / 2 }, "0");

  it("reverses an arc APPENDED end-first, negating and re-indexing its bulge", () => {
    // The chain's tail (10,10) is the arc's END, so the arc is walked backwards.
    const l = makeLine("l", { x: 0, y: 10 }, { x: 10, y: 10 }, "0");
    const out = joinCurves([l, cornerArc()], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(10 + QUARTER_LEN, 9);
    expectOnTheQuarterCircle(out.entity);
  });

  it("reverses an arc PREPENDED start-first, negating and re-indexing its bulge", () => {
    // The chain's head (15,5) is the arc's START, so again it is walked
    // backwards — and this branch has to drop the joint from the reversed copy
    // rather than from the chain.
    const l = makeLine("l", { x: 15, y: 5 }, { x: 25, y: 5 }, "0");
    const out = joinCurves([l, cornerArc()], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(10 + QUARTER_LEN, 9);
    expectOnTheQuarterCircle(out.entity);
  });

  it("does NOT flatten a BULGED POLYLINE into a line just because its ends line up", () => {
    // ⚠ The worst of the two defects, and the one no length check would have
    // caught either, because the answer was a different ENTITY. A semicircle
    // from (0,0) to (10,0) and a line from (10,0) to (20,0) have three collinear
    // POINTS, so the collinearity test said "one straight line" and 15.7 units
    // of curve were deleted, reported as a success with the new length printed.
    const p = makePolyline("p", [v(0, 0, 1), v(10, 0)], false, "0");
    const l = makeLine("l", { x: 10, y: 0 }, { x: 20, y: 0 }, "0");
    const out = joinCurves([p, l], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.entity.type).toBe("polyline");
    expect(len(out.entity)).toBeCloseTo(Math.PI * 5 + 10, 9);
  });

  it("still makes ONE LINE of two collinear straight halves", () => {
    // The vacuity guard for the test above: the collinear-to-a-line rule §6.13
    // asks for is still in force, so the new bulge condition narrowed it rather
    // than switching it off.
    const a = makeLine("a", { x: 0, y: 0 }, { x: 5, y: 0 }, "0");
    const b = makeLine("b", { x: 5, y: 0 }, { x: 10, y: 0 }, "0");
    const out = joinCurves([a, b], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.entity.type).toBe("line");
  });

  it("keeps the bulges of a polyline PREPENDED to the chain", () => {
    // The fourth link branch — the incoming piece goes on the FRONT, reversed —
    // is the one whose re-indexing is easiest to get right for positions and
    // wrong for bulges. Two quarter turns of opposite sense, so a lost sign
    // shows up as a length that is right and a shape that is not.
    const p = makePolyline("p", [v(10, 0, QUARTER_BULGE), v(15, 5)], false, "0");
    const l = makeLine("l", { x: 15, y: 5 }, { x: 25, y: 5 }, "0");
    const out = joinCurves([l, p], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(10 + QUARTER_LEN, 9);
    if (out.entity.type !== "polyline") throw new Error("expected a polyline");
    // Whichever end the chain came out at, exactly one span curves and it is the
    // one between (10,0) and (15,5).
    const curved = out.entity.vertices.filter((q) => q.bulge !== 0);
    expect(curved).toHaveLength(1);
    expect(Math.abs(curved[0].bulge)).toBeCloseTo(QUARTER_BULGE, 9);
  });

  it("carries a bulge on the CLOSING span when the chain comes back round", () => {
    // ⚠ Closing drops the repeated final vertex, and the span returning to the
    // start begins at the last vertex KEPT — so this is the one place a bulge
    // could be dropped by the tidying rather than by the linking.
    const a = makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const b = makeLine("b", { x: 10, y: 0 }, { x: 10, y: 10 }, "0");
    const back = makePolyline("c", [v(10, 10, 1), v(0, 0)], false, "0");
    const straightBack = dist({ x: 10, y: 10 }, { x: 0, y: 0 });
    const out = joinCurves([a, b, back], ids());
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(isClosedCurve(out.entity)).toBe(true);
    // A semicircle on that diagonal is π/2 times its diameter, and the point of
    // the assertion is that it is NOT the straight 14.14 the flattening gave.
    expect(len(out.entity)).toBeCloseTo(10 + 10 + (Math.PI / 2) * straightBack, 9);
  });
});

describe("LENGTHEN", () => {
  it("grows a line from the END when the pick is nearer the end", () => {
    const out = lengthenCurve(line(), 15, false, ids());
    if (out.kind !== "lengthened") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(15, 9);
    // The START stayed put — which end moved is the whole difference between
    // two results.
    expect((out.entity as Extract<Entity, { type: "line" }>).a).toEqual({ x: 0, y: 0 });
  });

  it("grows it from the START when the pick is nearer the start", () => {
    const out = lengthenCurve(line(), 15, true, ids());
    if (out.kind !== "lengthened") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(15, 9);
    expect((out.entity as Extract<Entity, { type: "line" }>).b).toEqual({ x: 10, y: 0 });
  });

  it("SHORTENS by keeping the far piece", () => {
    const out = lengthenCurve(line(), 4, false, ids());
    if (out.kind !== "lengthened") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(4, 9);
  });

  it("keeps the entity's own id, so it is an edit rather than a replacement", () => {
    // An undo step that swapped the id would break every reference to it — a
    // dimension measuring it, a hatch bounded by it.
    const out = lengthenCurve(line("keepme"), 4, false, ids());
    if (out.kind !== "lengthened") throw new Error(out.reason);
    expect(out.entity.id).toBe("keepme");
  });

  it("grows an ARC along its own radius", () => {
    const a = makeArc("a", { center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    const out = lengthenCurve(a, Math.PI * 10, false, ids());
    if (out.kind !== "lengthened") throw new Error(out.reason);
    expect(len(out.entity)).toBeCloseTo(Math.PI * 10, 6);
  });

  it("REFUSES a closed curve, because it has no end", () => {
    const out = lengthenCurve(makeCircle("c", { x: 0, y: 0 }, 5, "0"), 40, false, ids());
    expect(out.kind).toBe("none");
    if (out.kind === "none") expect(out.reason).toMatch(/no end to lengthen from/);
  });

  it("refuses a length of zero or less", () => {
    expect(lengthenCurve(line(), 0, false, ids()).kind).toBe("none");
  });

  it("refuses to extend an ARC-ended polyline rather than guessing", () => {
    // Extending it could mean a longer arc or a tangent line, and §6.13 does not
    // say which — so it says so instead of picking one.
    // ⚠ The bulge lives on the segment's START vertex, so an ARC-ENDED polyline
    // needs three: the last SEGMENT is 1→2, and its bulge is on vertex 1. My
    // first fixture put the bulge on the final vertex, where no segment reads
    // it — a fixture that could not exercise the thing it was named for.
    const pl = makePolyline("p", [v(0, 0), v(5, 0, 1), v(10, 0)], false, "0");
    const out = lengthenCurve(pl, 100, false, ids());
    expect(out.kind).toBe("none");
    if (out.kind === "none") expect(out.reason).toMatch(/longer arc or a tangent line/);
  });
});

/**
 * §6.13's BREAK at survey coordinates.
 *
 * ⚠⚠ **A break spanning a corner DUPLICATED the shared vertex past 4.5e6.** The
 * vertex between two spans is reached twice — as the previous span's `at(1)` and
 * as the next span's `at(0)` — by different arithmetic, so past that scale they
 * differ by more than a flat `1e-9` and the merge stopped firing. Measured over
 * 120 rotations of a closed square: the pieces carried **480 vertices at every
 * scale up to 1e6, then 515 at 1e7 and 607 at 1e7.5**, with 35 zero-length spans
 * at 1e7. `RegionEntity`'s own note says the cost — "a zero-length segment that
 * grips can select and OFFSET divides by".
 *
 * ⚠ **The vertex COUNT is the instrument, not a distance.** A duplicate is a
 * zero-length span, which is invisible to anything measuring the shape: the
 * piece runs through the same points and encloses the same area either way.
 */
describe("§6.13 BREAK does not duplicate a vertex on a large drawing", () => {
  const SWEEP = 120;

  /** A closed square of side `s`, rotated by `theta`, centred on the origin. */
  const square = (s: number, theta: number): PolyVertex[] => {
    const c = Math.cos(theta);
    const sn = Math.sin(theta);
    const h = s / 2;
    return [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ].map(([x, y]) => ({ x: x! * c - y! * sn, y: x! * sn + y! * c, bulge: 0 }));
  };

  it.each([1, 1e3, 1e6, 1e7, 10 ** 7.5, 1e8, 1e9])(
    "at a side of %p every piece has exactly the vertices it needs",
    (s) => {
      let vertices = 0;
      let zeroLength = 0;
      let pieces = 0;
      for (let i = 0; i < SWEEP; i++) {
        let n = 0;
        const pl = makePolyline("p", square(s, (i * Math.PI) / (2 * SWEEP)), true, "0");
        // A window from half a side to one and a half, so it SPANS the corner at
        // the end of edge 0 — the merge branch only runs where two spans meet.
        const out = breakCurve(pl, s * 0.5, s * 1.5, () => `n${n++}`);
        expect(out.kind, "the break did not happen").toBe("broken");
        if (out.kind !== "broken") return;
        for (const piece of out.pieces) {
          if (piece.type !== "polyline") continue;
          pieces++;
          vertices += piece.vertices.length;
          for (let k = 1; k < piece.vertices.length; k++) {
            if (dist(piece.vertices[k - 1]!, piece.vertices[k]!) < s * 1e-9) zeroLength++;
          }
        }
      }
      // ⚠ Four vertices per piece is what the shape needs: the cut, the corner,
      // the next corner, the far cut. 480 = 120 sweeps x 4.
      expect({ pieces, vertices, zeroLength }).toEqual({
        pieces: SWEEP,
        vertices: SWEEP * 4,
        zeroLength: 0,
      });
    },
  );
});
