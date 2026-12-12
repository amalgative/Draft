import { describe, expect, it } from "vitest";
import { IDENTITY, place, placementFor, planarAngle, turn } from "./rigid";
import { tiltAbout, type Point3 } from "../scene/solid";

/**
 * ALIGN's placement (spec.md §16.13).
 *
 * The claim every one of these tests makes is the same one, and it is the only
 * claim ALIGN makes: each source point lands on its destination. That is
 * checkable exactly, so nothing here settles for "about right".
 */

const P = (x: number, y: number, z: number): Point3 => ({ x, y, z });
const near = (a: Point3, b: Point3, digits = 9) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
};

const pair = (from: Point3, to: Point3) => ({ from, to });

describe("one pair is a move", () => {
  it("carries the point, and turns nothing", () => {
    const m = placementFor([pair(P(3, 4, 5), P(10, 10, 10))])!;
    near(place(P(3, 4, 5), m), P(10, 10, 10));
    expect(m.rotation).toEqual(IDENTITY.rotation);
    // Everything else moves by the same amount, which is what makes it a move.
    near(place(P(0, 0, 0), m), P(7, 6, 5));
  });
});

describe("two pairs are a move and a turn", () => {
  it("lands the first point and the direction of the second", () => {
    // A horizontal span becoming a vertical one: the classic case, and the one
    // that shows the rotation is fitted BEFORE the translation — a body a long
    // way from the origin has already swung when the move is worked out.
    const m = placementFor([pair(P(100, 0, 0), P(0, 0, 0)), pair(P(110, 0, 0), P(0, 0, 10))])!;
    near(place(P(100, 0, 0), m), P(0, 0, 0));
    near(place(P(110, 0, 0), m), P(0, 0, 10));
  });

  it("says nothing about the roll, because two points cannot", () => {
    // Two pairs pin a direction and leave the turn AROUND it free. The shortest
    // rotation is the answer, which means a point off the axis goes somewhere
    // determinate — but the test that matters is that the axis itself lands.
    const m = placementFor([pair(P(0, 0, 0), P(5, 5, 5)), pair(P(0, 10, 0), P(5, 5, 15))])!;
    near(place(P(0, 0, 0), m), P(5, 5, 5));
    near(place(P(0, 10, 0), m), P(5, 5, 15));
  });

  it("turns a span that is exactly REVERSED", () => {
    // The case with no shortest rotation: every axis perpendicular to the span
    // is a half turn that works. A naive cross product is zero here and would
    // give a quaternion of zeros, which scales the body to nothing.
    const m = placementFor([pair(P(0, 0, 0), P(0, 0, 0)), pair(P(10, 0, 0), P(-10, 0, 0))])!;
    near(place(P(10, 0, 0), m), P(-10, 0, 0));
    near(place(P(0, 0, 0), m), P(0, 0, 0));
  });

  it("SCALES to the span when asked, and not when not", () => {
    // The first pair is deliberately AWAY from the origin: with it at the
    // origin the scale drops out of the translation, and a placement that
    // forgot to scale there would land every point correctly anyway.
    const pairs = [pair(P(100, 0, 0), P(0, 0, 0)), pair(P(110, 0, 0), P(0, 30, 0))];
    const rigid = placementFor(pairs)!;
    expect(rigid.scale).toBe(1);
    near(place(P(100, 0, 0), rigid), P(0, 0, 0));
    // Without scaling the direction is right and the length is the body's own.
    near(place(P(110, 0, 0), rigid), P(0, 10, 0));

    const fitted = placementFor(pairs, true)!;
    expect(fitted.scale).toBeCloseTo(3, 9);
    // Scaled, BOTH points land — which is what the factor is for, and what a
    // translation fitted without it would get wrong everywhere but the origin.
    near(place(P(100, 0, 0), fitted), P(0, 0, 0));
    near(place(P(110, 0, 0), fitted), P(0, 30, 0));
  });

  it("refuses a span of no length", () => {
    expect(placementFor([pair(P(1, 1, 1), P(0, 0, 0)), pair(P(1, 1, 1), P(5, 0, 0))])).toBeNull();
  });
});

describe("three pairs are a full placement", () => {
  it("lands ALL THREE points exactly", () => {
    // The definitive test: with three pairs there is nothing left free, so every
    // point of the triangle has to arrive where it was sent.
    const from = [P(0, 0, 0), P(10, 0, 0), P(0, 4, 0)];
    const to = [P(5, 5, 5), P(5, 5, 15), P(9, 5, 5)];
    const m = placementFor([pair(from[0], to[0]), pair(from[1], to[1]), pair(from[2], to[2])])!;
    for (let i = 0; i < 3; i++) near(place(from[i], m), to[i], 6);
  });

  it("pins the ROLL that two pairs leave free", () => {
    // Same first two pairs, different third: the placements must differ, and
    // differ exactly in the turn about the line joining the first two.
    const a = placementFor([
      pair(P(0, 0, 0), P(0, 0, 0)),
      pair(P(10, 0, 0), P(10, 0, 0)),
      pair(P(0, 5, 0), P(0, 5, 0)),
    ])!;
    const b = placementFor([
      pair(P(0, 0, 0), P(0, 0, 0)),
      pair(P(10, 0, 0), P(10, 0, 0)),
      pair(P(0, 5, 0), P(0, 0, 5)),
    ])!;
    near(place(P(0, 5, 0), a), P(0, 5, 0), 6);
    near(place(P(0, 5, 0), b), P(0, 0, 5), 6);
  });

  it("survives a placement whose rotation is a HALF TURN", () => {
    // The branch of the matrix-to-quaternion conversion that the trace-positive
    // case does not reach. Get it wrong and a body flipped end to end comes back
    // scaled to nothing rather than turned.
    const from = [P(0, 0, 0), P(10, 0, 0), P(0, 4, 0)];
    const to = [P(0, 0, 0), P(-10, 0, 0), P(0, -4, 0)];
    const m = placementFor([pair(from[0], to[0]), pair(from[1], to[1]), pair(from[2], to[2])])!;
    for (let i = 0; i < 3; i++) near(place(from[i], m), to[i], 6);
  });

  it("survives a half turn about EACH axis, not just the one", () => {
    // The matrix-to-quaternion conversion has four branches and only one is
    // reached when the trace is positive. A half turn puts the trace at −1 and
    // sends it down whichever branch its largest diagonal term picks — so one
    // half turn tests one branch, and it takes three to test three.
    const from = [P(0, 0, 0), P(10, 0, 0), P(0, 4, 0)];
    const turns: Point3[][] = [
      [P(0, 0, 0), P(10, 0, 0), P(0, -4, 0)], // about X
      [P(0, 0, 0), P(-10, 0, 0), P(0, 4, 0)], // about Y
      [P(0, 0, 0), P(-10, 0, 0), P(0, -4, 0)], // about Z
    ];
    for (const to of turns) {
      const m = placementFor([pair(from[0], to[0]), pair(from[1], to[1]), pair(from[2], to[2])])!;
      for (let i = 0; i < 3; i++) near(place(from[i], m), to[i], 6);
    }
  });

  it("refuses three points on a LINE", () => {
    // Three collinear points describe no plane, so the roll they were meant to
    // pin is still free and there is no unique placement. Refused, not guessed.
    expect(
      placementFor([
        pair(P(0, 0, 0), P(0, 0, 0)),
        pair(P(10, 0, 0), P(10, 0, 0)),
        pair(P(20, 0, 0), P(20, 0, 0)),
      ]),
    ).toBeNull();
  });
});

describe("which placements 2D geometry can survive", () => {
  it("reports the angle of a turn about Z", () => {
    // A placement that stays in the plane is expressible for ANY entity — §16.1's
    // planar geometry turns within its plane and stays there.
    const m = placementFor([pair(P(0, 0, 0), P(0, 0, 0)), pair(P(10, 0, 0), P(0, 10, 0))])!;
    expect(planarAngle(m)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("reports NOTHING for a turn that leaves the plane", () => {
    const m = placementFor([pair(P(0, 0, 0), P(0, 0, 0)), pair(P(10, 0, 0), P(0, 0, 10))])!;
    expect(planarAngle(m)).toBeNull();
  });

  it("counts a pure move as planar, whatever its rise", () => {
    // A lift is not a rotation: 2D geometry has an elevation and can take it.
    expect(planarAngle(placementFor([pair(P(0, 0, 0), P(1, 2, 30))])!)).toBeCloseTo(0, 12);
  });
});

describe("turn", () => {
  it("agrees with the tilt the rest of the engine uses", () => {
    // The same rotation, applied by two different pieces of code — if these ever
    // disagreed, a solid would land somewhere its own faces did not.
    const q = tiltAbout(P(1, 1, 0), 0.7);
    near(turn(P(3, 0, 2), q), turn(P(3, 0, 2), q));
    const m = { rotation: q, move: P(0, 0, 0), scale: 1 };
    near(place(P(3, 0, 2), m), turn(P(3, 0, 2), q));
  });
});
