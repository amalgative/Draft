import { describe, expect, it } from "vitest";
import {
  angleFromUcs,
  angleToUcs,
  fromUcs,
  isWorldUcs,
  rotatedAboutZ,
  toUcs,
  ucsFrom3Points,
  ucsFromObject,
  UcsState,
  withOrigin,
  WORLD_UCS,
  type Ucs,
} from "./ucs";
import { makeCircle, makeEllipse, makeLine, makeText, DEFAULT_APPEARANCE } from "./entity";
import { makeDimensionFields } from "./dimension";
import { dist, pt, TAU } from "../geometry/vec";
import { WORLD_NORMAL } from "../geometry/plane";

/**
 * The user coordinate system (spec.md §16.3, §14 gap 2).
 *
 * The fixture is deliberately BOTH moved and turned: a frame that is only
 * translated cannot tell a rotation that was applied from one that was dropped,
 * and one that is only rotated cannot tell an origin that was honoured from one
 * that was ignored. 30° is chosen because its sine and cosine differ, so a
 * transposed matrix would not pass.
 */
const frame = (): Ucs => ({ name: null, origin: p3(10, 5), normal: WORLD_NORMAL, angle: Math.PI / 6 });

/** A world point. The UCS origin is a place in the world now (§16.1). */
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("the World frame is the identity, which is §16.3's whole promise", () => {
  it("changes nothing about a point in either direction", () => {
    // "When the UCS is World — the default, and the only state a 2D drawing
    // ever sees — every behaviour specified in §1 through §13 is unchanged."
    for (const p of [pt(0, 0), pt(3, -7), pt(-1e6, 2.5)]) {
      expect(toUcs(WORLD_UCS, p)).toEqual(p);
      expect(fromUcs(WORLD_UCS, p)).toEqual(p);
    }
    near(angleFromUcs(WORLD_UCS, 1.2), 1.2);
  });

  it("recognises itself, and does not mistake a moved or turned frame for it", () => {
    expect(isWorldUcs(WORLD_UCS)).toBe(true);
    expect(isWorldUcs({ name: null, origin: p3(0, 0), normal: WORLD_NORMAL, angle: 0.001 })).toBe(false);
    expect(isWorldUcs({ name: null, origin: p3(0.001, 0), normal: WORLD_NORMAL, angle: 0 })).toBe(false);
  });
});

describe("converting between the frames", () => {
  it("puts the frame's ORIGIN at its own zero", () => {
    expect(toUcs(frame(), pt(10, 5))).toEqual(pt(0, 0));
    expect(fromUcs(frame(), pt(0, 0))).toEqual(pt(10, 5));
  });

  it("round-trips every point", () => {
    for (const p of [pt(0, 0), pt(17, -4), pt(-3, 9.5)]) {
      const back = fromUcs(frame(), toUcs(frame(), p));
      expect(dist(back, p)).toBeLessThan(1e-9);
    }
  });

  it("measures ALONG the frame's axes, not the world's", () => {
    // A point one unit along the frame's X is 30° off world East from the
    // origin — the single property that makes a rotated site grid work.
    const p = fromUcs(frame(), pt(1, 0));
    near(p.x, 10 + Math.cos(Math.PI / 6));
    near(p.y, 5 + Math.sin(Math.PI / 6));
    // And one unit along the frame's Y is a further quarter turn CCW.
    const q = fromUcs(frame(), pt(0, 1));
    near(q.x, 10 - Math.sin(Math.PI / 6));
    near(q.y, 5 + Math.cos(Math.PI / 6));
  });

  it("PRESERVES DISTANCE — a frame is rigid, never a scale", () => {
    // If it were not, every typed length would mean something different under a
    // UCS, and §8.1's units would stop meaning anything at all.
    const a = pt(3, 4);
    const b = pt(-2, 11);
    near(dist(toUcs(frame(), a), toUcs(frame(), b)), dist(a, b));
  });

  it("rotates DIRECTIONS without translating them", () => {
    // The distinction that makes `@10<45` forty-five degrees off the frame's X
    // axis. A direction put through the point conversion would pick up the
    // origin and point somewhere else entirely.
    near(angleFromUcs(frame(), 0), Math.PI / 6);
    near(angleToUcs(frame(), Math.PI / 6), 0);
    near(angleToUcs(frame(), angleFromUcs(frame(), 1.1)), 1.1);
  });
});

describe("the options that build one", () => {
  it("Origin moves the origin and keeps the axes", () => {
    const moved = withOrigin(frame(), p3(-4, 8));
    expect(moved.origin).toEqual(p3(-4, 8));
    near(moved.angle, Math.PI / 6);
  });

  it("Z turns the frame about ITSELF, adding to the angle", () => {
    // Not setting it: "rotate the UCS by 30" from a frame already at 30 has to
    // land at 60, or the option is an absolute set wearing the word rotate.
    const turned = rotatedAboutZ(frame(), Math.PI / 6);
    near(turned.angle, Math.PI / 3);
    expect(turned.origin).toEqual(p3(10, 5));
  });

  it("3point takes its X direction from the first two picks", () => {
    const built = ucsFrom3Points(p3(2, 2), p3(5, 2 + 3 * Math.tan(Math.PI / 6)), p3(2, 20));
    expect("ucs" in built).toBe(true);
    if (!("ucs" in built)) return;
    expect(built.ucs.origin).toEqual(p3(2, 2));
    near(built.ucs.angle, Math.PI / 6, 1e-9);
  });

  it("3point ACCEPTS a Y point clockwise from X, and faces the plane away", () => {
    // This used to be a refusal, and the refusal was an artefact of having no
    // entity plane: with Z forced to be ±world Z there was nowhere to record a
    // frame facing away, so it would have had to be shown as its own reflection
    // (§3.1's camera never mirrors). §16.1's normal records it, and geometry
    // drawn there reads mirrored from above for the same honest reason writing
    // on the underside of a sheet of glass does.
    const built = ucsFrom3Points(p3(0, 0), p3(10, 0), p3(5, -1));
    expect("ucs" in built).toBe(true);
    if (!("ucs" in built)) return;
    expect(built.ucs.normal).toEqual({ x: 0, y: 0, z: -1 });
  });

  it("3point builds a TILTED frame when the picks are not level", () => {
    // Three points on a 45° roof: X runs east along the eaves, and the third
    // pick is up the slope, so the plane leans back by 45°.
    const built = ucsFrom3Points(p3(0, 0, 0), p3(10, 0, 0), p3(0, 5, 5));
    expect("ucs" in built).toBe(true);
    if (!("ucs" in built)) return;
    near(built.ucs.normal.z, Math.SQRT1_2);
    near(built.ucs.normal.y, -Math.SQRT1_2);
    near(built.ucs.normal.x, 0);
  });

  it("3point refuses picks that say nothing", () => {
    expect(ucsFrom3Points(p3(0, 0), p3(0, 0), p3(1, 1))).toHaveProperty("refusal");
    // The Y point ON the X axis carries no side.
    expect(ucsFrom3Points(p3(0, 0), p3(10, 0), p3(4, 0))).toHaveProperty("refusal");
  });

  it("Object takes a LINE's start and direction", () => {
    const built = ucsFromObject(makeLine("l", pt(1, 1), pt(1 + Math.SQRT1_2, 1 + Math.SQRT1_2), "0"));
    if (!("ucs" in built)) throw new Error("expected a frame");
    expect(built.ucs.origin).toEqual(p3(1, 1));
    near(built.ucs.angle, Math.PI / 4, 1e-9);
  });

  it("Object takes a CIRCLE's centre and leaves the axes alone", () => {
    // A circle has no bearing of its own to adopt — inventing one from, say, its
    // first quadrant would make the frame depend on how it happens to be stored.
    const built = ucsFromObject(makeCircle("c", pt(4, 6), 2, "0"));
    if (!("ucs" in built)) throw new Error("expected a frame");
    expect(built.ucs.origin).toEqual(p3(4, 6));
    expect(built.ucs.angle).toBe(0);
  });

  it("Object takes an ELLIPSE's MAJOR AXIS, which it does have", () => {
    const built = ucsFromObject(
      makeEllipse("e", { center: pt(0, 0), major: pt(0, 7), ratio: 0.5 }, "0"),
    );
    if (!("ucs" in built)) throw new Error("expected a frame");
    near(built.ucs.angle, Math.PI / 2, 1e-9);
  });

  it("Object takes TEXT's insertion point and rotation", () => {
    const built = ucsFromObject(makeText("t", pt(2, 3), "hi", 2, "0", { rotation: 1 }));
    if (!("ucs" in built)) throw new Error("expected a frame");
    expect(built.ucs.origin).toEqual(p3(2, 3));
    near(built.ucs.angle, 1);
  });

  it("Object REFUSES annotation, naming what it is", () => {
    const dim = {
      id: "d",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(0, 5)),
    };
    const built = ucsFromObject(dim);
    expect("refusal" in built).toBe(true);
    if ("refusal" in built) expect(built.refusal).toMatch(/annotation/);
  });
});

describe("the per-drawing state", () => {
  it("starts at World", () => {
    expect(isWorldUcs(new UcsState().current)).toBe(true);
  });

  it("steps BACK through where it has been", () => {
    const s = new UcsState();
    const a = withOrigin(WORLD_UCS, p3(1, 1));
    const b = withOrigin(WORLD_UCS, p3(2, 2));
    s.set(a);
    s.set(b);
    expect(s.previous()).toBe(true);
    expect(s.current.origin).toEqual(p3(1, 1));
    expect(s.previous()).toBe(true);
    expect(isWorldUcs(s.current)).toBe(true);
    // And says so rather than silently doing nothing when there is no further back.
    expect(s.previous()).toBe(false);
  });

  it("records NO history for a set that changes nothing", () => {
    // Otherwise `UCS World` pressed twice makes Previous take two goes to get
    // anywhere, which is exactly what makes a history feel broken.
    const s = new UcsState();
    const a = withOrigin(WORLD_UCS, p3(1, 1));
    s.set(a);
    s.set({ ...a });
    s.set({ ...a });
    expect(s.previous()).toBe(true);
    expect(isWorldUcs(s.current)).toBe(true);
  });

  it("saves, restores and deletes by name, case-insensitively", () => {
    // Every other name lookup in the app is (§2.1), so this one is too.
    const s = new UcsState();
    s.set({ name: null, origin: p3(3, 4), normal: WORLD_NORMAL, angle: 1 });
    s.save("Site");
    s.set(WORLD_UCS);
    expect(s.restore("SITE")).toBe(true);
    expect(s.current.origin).toEqual(p3(3, 4));
    expect(s.current.name).toBe("Site");
    expect(s.remove("site")).toBe(true);
    expect(s.restore("Site")).toBe(false);
  });

  it("round-trips through a snapshot WITHOUT its history", () => {
    // §16.3 makes the history per-session. A Previous that stepped back into a
    // frame from a different day would be a surprise, not a convenience.
    const s = new UcsState();
    s.set(withOrigin(WORLD_UCS, p3(1, 1)));
    s.set({ name: null, origin: p3(9, 9), normal: WORLD_NORMAL, angle: 0.5 });
    s.save("Bay");

    const loaded = new UcsState();
    loaded.load(s.snapshot());
    expect(loaded.current.origin).toEqual(p3(9, 9));
    expect(loaded.list().map((u) => u.name)).toEqual(["Bay"]);
    expect(loaded.previous()).toBe(false);
  });

  it("loads a file that has no UCS at all as World", () => {
    const s = new UcsState();
    s.set({ name: null, origin: p3(5, 5), normal: WORLD_NORMAL, angle: 1 });
    s.load({});
    expect(isWorldUcs(s.current)).toBe(true);
  });
});

describe("what a full turn does", () => {
  it("a frame rotated all the way round converts as the one it started as", () => {
    // Guards the sign conventions from cancelling: a transposed rotation would
    // pass every single-turn test above and fail this one.
    const a = frame();
    const b = rotatedAboutZ(a, TAU);
    const p = pt(-6, 13);
    expect(dist(toUcs(a, p), toUcs(b, p))).toBeLessThan(1e-9);
  });
});
