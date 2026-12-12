import { describe, expect, it } from "vitest";
import { parseInput, resolvePoint } from "./coords";
import { pt } from "../engine/geometry/vec";

/**
 * Three-dimensional coordinate input (spec.md §16.2).
 *
 * The forms all extend §1.1's, and the rule that makes them worth having is the
 * one about what is NOT typed: "an omitted Z is the current elevation, not zero.
 * That distinction is the whole point of an elevation setting — typing `10,20`
 * while drafting on a roof puts the point on the roof."
 */

const BASE = pt(100, 50);
/** The construction plane the relative forms measure their rise from. */
const PLANE = 20;

const resolved = (text: string) => resolvePoint(parseInput(text), BASE, null, PLANE);

describe("what the parser accepts", () => {
  it("reads an absolute 3D coordinate", () => {
    expect(parseInput("10,20,30")).toEqual({ kind: "absolute", point: { x: 10, y: 20 }, z: 30 });
  });

  it("reads a relative 3D delta", () => {
    expect(parseInput("@5,5,2")).toEqual({ kind: "relative", dx: 5, dy: 5, dz: 2 });
  });

  it("reads the CYLINDRICAL form — a polar step, then a rise", () => {
    const p = parseInput("@10<45,3");
    expect(p.kind).toBe("polar");
    if (p.kind !== "polar") throw new Error("kind");
    expect(p.distance).toBe(10);
    expect(p.angleRad).toBeCloseTo(Math.PI / 4, 9);
    expect(p.dz).toBe(3);
  });

  it("reads the SPHERICAL form — a bearing, then an angle off the plane", () => {
    const p = parseInput("@10<45<30");
    expect(p.kind).toBe("spherical");
    if (p.kind !== "spherical") throw new Error("kind");
    expect(p.distance).toBe(10);
    expect(p.angleRad).toBeCloseTo(Math.PI / 4, 9);
    expect(p.elevationRad).toBeCloseTo(Math.PI / 6, 9);
  });

  it("leaves every 2D form meaning exactly what it meant", () => {
    // §16.2: "the 2D forms keep their exact meaning". A parser that started
    // returning a Z of zero for them would silently drop every drawing off its
    // construction plane.
    expect(parseInput("10,20")).toEqual({ kind: "absolute", point: { x: 10, y: 20 } });
    expect(parseInput("@5,5")).toEqual({ kind: "relative", dx: 5, dy: 5 });
    expect(parseInput("24")).toEqual({ kind: "distance", value: 24 });
    const polar = parseInput("@10<45");
    expect(polar.kind === "polar" && polar.dz).toBeUndefined();
  });

  it("refuses a malformed third ordinate rather than guessing at one", () => {
    // An unparseable string is `none`, never a coordinate at some absurd place.
    expect(parseInput("10,20,abc").kind).toBe("none");
    expect(parseInput("@5,5,abc").kind).toBe("none");
    expect(parseInput("@10<45,abc").kind).toBe("none");
    expect(parseInput("@10<45<abc").kind).toBe("none");
    expect(parseInput("1,2,3,4").kind).toBe("none");
  });

  it("still takes the full unit syntax in every ordinate", () => {
    // §8.1's input syntax works at every prompt, and the third ordinate is not
    // an exception — a height in feet and inches is a height.
    const p = parseInput(`0,0,1'6"`);
    expect(p.kind === "absolute" && p.z).toBeCloseTo(18, 9);
  });
});

describe("what a resolved point is off the plane", () => {
  it("leaves Z ABSENT when the input did not say", () => {
    // Absent is not zero: the caller applies §16.2's rule and puts the point on
    // the construction plane. Returning 0 here would drop it to the ground.
    expect(resolved("10,20")?.z).toBeUndefined();
    expect(resolved("@5,5")?.z).toBeUndefined();
    expect(resolved("@10<45")?.z).toBeUndefined();
  });

  it("takes an absolute Z as given", () => {
    expect(resolved("10,20,30")).toEqual({ point: { x: 10, y: 20 }, z: 30 });
  });

  it("measures a RELATIVE rise from the construction plane", () => {
    expect(resolved("@5,5,2")).toEqual({ point: { x: 105, y: 55 }, z: 22 });
    expect(resolved("@10<0,3")).toEqual({ point: { x: 110, y: 50 }, z: 23 });
  });

  it("reads the spherical distance as a SLANT, not as a plan step", () => {
    // `@10<45<30` reaches 8.66 across and 5 up, not 10 and 5. Reading it as a
    // plan distance would put the point somewhere the drafter did not ask for
    // and make the form useless for exactly what it is for — a slope.
    const r = resolved("@10<0<30")!;
    expect(r.point.x - BASE.x).toBeCloseTo(10 * Math.cos(Math.PI / 6), 9);
    expect(r.z! - PLANE).toBeCloseTo(5, 9);
    // The slant length is what was typed.
    expect(Math.hypot(r.point.x - BASE.x, r.point.y - BASE.y, r.z! - PLANE)).toBeCloseTo(10, 9);
  });

  it("needs a base point for every relative form", () => {
    expect(resolvePoint(parseInput("@5,5,2"), null, null, PLANE)).toBeNull();
    expect(resolvePoint(parseInput("@10<45<30"), null, null, PLANE)).toBeNull();
  });
});
