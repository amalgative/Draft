import { describe, expect, it } from "vitest";
import { filletPolylineVertices } from "./filletPolyline";
import { bulgeToArc } from "./arc";
import type { PolyVertex } from "../scene/entity";

/**
 * FILLET's Polyline option (spec.md §6.9).
 *
 * The claims worth testing are geometric, not structural: that each rounded
 * corner is a real arc of the requested RADIUS, tangent to both of its spans,
 * and turning the right way. Counting vertices would pass on geometry that is
 * subtly wrong in every one of those.
 */

const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });

/** A 40 x 20 rectangle, counter-clockwise from the origin. */
const rect = (): PolyVertex[] => [v(0, 0), v(40, 0), v(40, 20), v(0, 20)];

/** The arc a bulged span describes, so its radius can be checked. */
const spanArc = (vs: readonly PolyVertex[], i: number) =>
  bulgeToArc(vs[i], vs[(i + 1) % vs.length], vs[i].bulge);

describe("rounding every corner of a closed polyline", () => {
  it("rounds all four corners of a rectangle", () => {
    const got = filletPolylineVertices(rect(), true, 5);
    expect(got.rounded).toBe(4);
    expect(got.skipped).toBe(0);
    // Each corner became two vertices, so four corners make eight.
    expect(got.vertices).toHaveLength(8);
  });

  it("makes each corner a true arc of the RADIUS asked for", () => {
    // The claim that matters. A setback computed from the wrong trigonometry
    // still produces a plausible rounded rectangle — with the wrong radius.
    const got = filletPolylineVertices(rect(), true, 5);
    for (let i = 0; i < got.vertices.length; i++) {
      if (Math.abs(got.vertices[i].bulge) < 1e-9) continue;
      const arc = spanArc(got.vertices, i);
      expect(arc).not.toBeNull();
      expect(arc!.radius).toBeCloseTo(5, 6);
    }
  });

  it("sets each corner back by the radius on a RIGHT angle", () => {
    // At 90 degrees the setback is r / tan(45) = r exactly, so the first new
    // vertex sits 5 along from the corner. An easy number, chosen so a wrong
    // half-angle is visible rather than plausible.
    const got = filletPolylineVertices(rect(), true, 5);
    const xs = got.vertices.map((q) => Math.round(q.x * 1e6) / 1e6);
    const ys = got.vertices.map((q) => Math.round(q.y * 1e6) / 1e6);
    expect(xs).toContain(5);
    expect(xs).toContain(35);
    expect(ys).toContain(5);
    expect(ys).toContain(15);
    // And nothing is left AT a corner.
    for (let i = 0; i < xs.length; i++) {
      expect(`${xs[i]},${ys[i]}`).not.toBe("0,0");
      expect(`${xs[i]},${ys[i]}`).not.toBe("40,0");
    }
  });

  it("turns the arcs the way the polyline turns", () => {
    // A counter-clockwise rectangle turns LEFT at every corner, so every fillet
    // bulges the same way. Reversed, they all flip — which is the check that the
    // sign comes from the geometry and is not a constant that happens to suit
    // one winding.
    const ccw = filletPolylineVertices(rect(), true, 5).vertices.filter((q) => q.bulge);
    expect(ccw.every((q) => q.bulge > 0)).toBe(true);
    const cw = filletPolylineVertices([...rect()].reverse(), true, 5).vertices.filter((q) => q.bulge);
    expect(cw.every((q) => q.bulge < 0)).toBe(true);
  });

  it("rounds a 45 degree corner with the right setback", () => {
    // Not a right angle, so the half-angle trigonometry is actually exercised:
    // an interior angle of 45 degrees sets back r / tan(22.5) = 2.414 r.
    const spike: PolyVertex[] = [v(0, 0), v(100, 0), v(100 - 70.7107, 70.7107)];
    const got = filletPolylineVertices(spike, true, 10);
    const arc = got.vertices.map((_, i) => spanArc(got.vertices, i)).find((a) => a);
    expect(arc!.radius).toBeCloseTo(10, 5);
  });
});

describe("what is left alone", () => {
  it("keeps the ENDS of an open polyline", () => {
    // They are ends, not corners: there is nothing on the far side to round
    // against, and rounding them would shorten the polyline for no reason.
    const open = [v(0, 0), v(40, 0), v(40, 20)];
    const got = filletPolylineVertices(open, false, 5);
    expect(got.rounded).toBe(1);
    expect(got.vertices[0]).toMatchObject({ x: 0, y: 0 });
    expect(got.vertices[got.vertices.length - 1]).toMatchObject({ x: 40, y: 20 });
  });

  it("SKIPS a corner too tight for the radius, and rounds the rest", () => {
    // The behaviour that makes the option usable on a real outline: three
    // generous corners and one tight one should give three fillets, not a
    // refusal. The short span here is 4 long, so a radius-5 fillet needs 5 of
    // the 2 available either side of it.
    const tight = [v(0, 0), v(40, 0), v(40, 4), v(0, 4)];
    const got = filletPolylineVertices(tight, true, 5);
    expect(got.rounded).toBe(0);
    expect(got.skipped).toBe(4);
    // Skipped means UNCHANGED, not dropped.
    expect(got.vertices).toHaveLength(4);
  });

  it("uses only HALF of each span, so neighbouring fillets cannot overlap", () => {
    // A square of side 20 with radius 9: the setback is 9 and there is 10 of
    // half-span either side, so it fits. At radius 11 it does not — even though
    // the full 20-long span would have room for one fillet, the corner at its
    // other end needs its share.
    const square = [v(0, 0), v(20, 0), v(20, 20), v(0, 20)];
    expect(filletPolylineVertices(square, true, 9).rounded).toBe(4);
    expect(filletPolylineVertices(square, true, 11).rounded).toBe(0);
  });

  it("skips a corner whose spans are already CURVED", () => {
    // Filleting into an existing arc means solving for tangency against a curve
    // whose own tangent points then move — the pick-driven solver's problem, and
    // doing it here would change spans this pass has already rounded.
    const withArc = [v(0, 0), v(40, 0, 0.5), v(40, 20), v(0, 20)];
    const got = filletPolylineVertices(withArc, true, 5);
    // The two corners either side of the bulged span are left alone.
    expect(got.skipped).toBe(2);
    expect(got.rounded).toBe(2);
  });

  it("leaves a straight-through vertex alone, and does not DOUBLE it", () => {
    // No corner to round. Worth checking the count and not just that the point
    // survives: a straight-through vertex has a setback of essentially zero, so
    // a version that rounded it anyway would replace one vertex with two
    // coincident ones — invisible on screen, invisible to a "is it still there"
    // test, and a duplicate that every downstream walk then has to tolerate.
    const straight = [v(0, 0), v(20, 0), v(40, 0), v(40, 20)];
    const got = filletPolylineVertices(straight, false, 5);
    expect(got.vertices.some((q) => q.x === 20 && q.y === 0)).toBe(true);
    expect(got.rounded).toBe(1);
    expect(got.vertices).toHaveLength(5);
  });

  it("does nothing at all for a radius of zero", () => {
    const got = filletPolylineVertices(rect(), true, 0);
    expect(got.rounded).toBe(0);
    expect(got.vertices).toHaveLength(4);
  });

  it("does nothing to a polyline with fewer than three vertices", () => {
    expect(filletPolylineVertices([v(0, 0), v(10, 0)], false, 5).rounded).toBe(0);
  });
});
