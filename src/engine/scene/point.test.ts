import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { entityBounds, gripPoints, hitTest, flatten, intersectsBox, makeLine, makePoint } from "./entity";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { findSnap } from "../snap/snap";
import { DEFAULT_SNAPS } from "../snap/snap";
import { editableFields } from "./properties";
import { canBeAnnotative } from "./annotative";
import { profileRefusal } from "./profile";
import { pathRefusal } from "./sweep";
import { offsetEntity } from "../geometry/offset";
import { ucsFromObject } from "./ucs";
import { pt } from "../geometry/vec";
import { cssHeight, pointRadiusPx, DEFAULT_POINT_SIZE } from "../render/entityRenderer";
import { serialize, deserialize } from "../../io/amdr";

/**
 * §5.7's POINT: "a single coordinate plus standard properties. Targeted by the
 * Node object snap."
 *
 * The section was fully specified and entirely unbuilt, which §15's alias table
 * found: `PO` reached POLARANG by prefix. The consequence that mattered was not
 * the missing command — it was that §2.5's **Node snap had no candidate
 * generator at all**, so a snap type in the table, the tier list and the tooltip
 * labels could never fire.
 */

const point = () => makePoint("p1", pt(10, 5), "0");

describe("the entity", () => {
  it("bounds as a DEGENERATE box, not as its symbol", () => {
    // §5.7 gives a point no dimension, and the symbol's size is a drawing-wide
    // setting this module cannot see. Bounding the symbol would make ZOOM
    // EXTENTS move when PDSIZE changed.
    expect(entityBounds(point())).toEqual({ minX: 10, minY: 5, maxX: 10, maxY: 5 });
  });

  it("picks by the APERTURE, not by how big the symbol is drawn", () => {
    expect(hitTest(point(), pt(10.4, 5), 0.5)).toBe(true);
    expect(hitTest(point(), pt(11, 5), 0.5)).toBe(false);
  });

  it("draws no PATH, so trim and hatch see nothing", () => {
    // `flatten` answers "what path does this draw". A point draws a symbol,
    // which is a rendering of a setting rather than geometry — and the hatch
    // boundary walker, trim and fillet all read this.
    expect(flatten(point(), 0.1)).toEqual([]);
  });

  it("is caught by a marquee that contains it", () => {
    expect(intersectsBox(point(), { minX: 0, minY: 0, maxX: 20, maxY: 20 })).toBe(true);
    expect(intersectsBox(point(), { minX: 0, minY: 0, maxX: 5, maxY: 20 })).toBe(false);
  });

  it("has ONE grip, at itself", () => {
    expect(gripPoints(point())).toEqual([pt(10, 5)]);
  });
});

describe("transforms", () => {
  it("moves, and mirrors", () => {
    expect((translateEntity(point(), 3, -2) as ReturnType<typeof point>).at).toEqual(pt(13, 3));
    expect(
      (mirrorEntity(point(), pt(0, 0), pt(0, 1)) as ReturnType<typeof point>).at.x,
    ).toBeCloseTo(-10, 9);
  });

  it("ROTATES its position and gains no orientation", () => {
    // The symbol comes from a drawing-wide setting, so there is nowhere on the
    // entity for a rotation to be stored — and a rotated cross is the same cross.
    const r = rotateEntity(point(), pt(0, 0), Math.PI / 2) as ReturnType<typeof point>;
    expect(r.at.x).toBeCloseTo(-5, 9);
    expect(r.at.y).toBeCloseTo(10, 9);
    expect(Object.keys(r).sort()).toEqual(Object.keys(point()).sort());
  });

  it("SCALES its position and not its size, because it has none", () => {
    const s = scaleEntity(point(), pt(0, 0), 3) as ReturnType<typeof point>;
    expect(s.at).toEqual(pt(30, 15));
  });
});

describe("what a point is refused for, each with a reason", () => {
  it("cannot be offset, extruded, or swept along", () => {
    const o = offsetEntity(point(), 5, pt(0, 0));
    expect("reason" in o ? o.reason : "").toMatch(/not a curve/);
    expect(profileRefusal(point())).toMatch(/encloses no area/);
    expect(pathRefusal(point())).toMatch(/no length/);
  });

  it("cannot orient a UCS, and the refusal names UCS Origin instead", () => {
    const r = ucsFromObject(point());
    expect("refusal" in r ? r.refusal : "").toMatch(/UCS Origin/);
  });

  it("is NOT annotative — it is model geometry whose symbol is already screen-sized", () => {
    expect(canBeAnnotative(point())).toBe(false);
  });

  it("edits its position and nothing else", () => {
    expect(editableFields(point()).map((f) => f.label)).toEqual(["X", "Y"]);
  });
});

describe("§2.5's NODE snap, which could never fire before", () => {
  const drawing = () => {
    const d = new Drawing("d", "D");
    d.add(makePoint(d.nextId(), pt(10, 5), d.activeLayer));
    d.add(makeLine(d.nextId(), pt(0, 0), pt(20, 0), d.activeLayer));
    return d;
  };

  const snaps = { ...DEFAULT_SNAPS };

  it("returns the point EXACTLY, from a cursor near it", () => {
    const s = findSnap(drawing(), { cursor: pt(10.2, 5.1), aperture: 1, enabled: snaps });
    expect(s?.kind).toBe("node");
    expect(s?.point).toEqual(pt(10, 5));
  });

  it("is off when its own toggle is off, and the master is not consulted here", () => {
    const s = findSnap(drawing(), {
      cursor: pt(10.2, 5.1),
      aperture: 1,
      enabled: { ...snaps, node: false },
    });
    expect(s?.kind).not.toBe("node");
  });

  it("outranks NEAREST on a line running through it — §2.5's tiers", () => {
    // Node is tier 2 and Nearest is tier 4, and this is exactly the case §2.5's
    // tier rule exists for: the line's nearest point is closer to the cursor
    // than the point is, and must still lose.
    //
    // The point sits at 7 rather than at 10, which is NOT arbitrary: 10 is the
    // line's midpoint, and Midpoint is tier 2 as well — the first fixture put a
    // second tier-2 candidate nearer the cursor and the test proved nothing
    // about Nearest at all.
    const d = new Drawing("d", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(20, 0), d.activeLayer));
    d.add(makePoint(d.nextId(), pt(7, 0), d.activeLayer));
    const s = findSnap(d, {
      cursor: pt(7.3, 0.2),
      aperture: 1,
      enabled: { ...snaps, nearest: true },
    });
    expect(s?.kind).toBe("node");
  });
});

describe("§5.7's symbol size", () => {
  it("RELATIVE is a share of the viewport, so zoom does not change it", () => {
    const cam = { scale: 1, offsetX: 0, offsetY: 0 } as never;
    const zoomed = { scale: 100, offsetX: 0, offsetY: 0 } as never;
    expect(pointRadiusPx({ mode: "relative", value: 10 }, cam, 800)).toBe(40);
    expect(pointRadiusPx({ mode: "relative", value: 10 }, zoomed, 800)).toBe(40);
  });

  it("ABSOLUTE is world units, so it grows with the drawing", () => {
    const cam = { scale: 2, offsetX: 0, offsetY: 0 } as never;
    const zoomed = { scale: 8, offsetX: 0, offsetY: 0 } as never;
    expect(pointRadiusPx({ mode: "absolute", value: 4 }, cam, 800)).toBe(4);
    expect(pointRadiusPx({ mode: "absolute", value: 4 }, zoomed, 800)).toBe(16);
  });

  it("never rounds to nothing", () => {
    // A symbol of zero pixels would make a point selectable, snappable and
    // invisible.
    const cam = { scale: 0.0001, offsetX: 0, offsetY: 0 } as never;
    expect(pointRadiusPx({ mode: "absolute", value: 1 }, cam, 800)).toBe(1);
  });

  it("defaults to RELATIVE, which §5.7 marks as the default", () => {
    expect(DEFAULT_POINT_SIZE.mode).toBe("relative");
  });

  it("measures the viewport in the units the context DRAWS in", () => {
    // ⚠ Found by driving: `CanvasStack` scales the context by the device pixel
    // ratio, so every coordinate is a CSS pixel while `canvas.height` is the
    // BACKING STORE height — `dpr` times larger. Reading the height straight off
    // the canvas made "5% of the viewport" mean 10% on any retina screen.
    const fake = (dpr: number, backingHeight: number) =>
      ({
        canvas: { height: backingHeight },
        getTransform: () => ({ d: dpr }),
      }) as unknown as CanvasRenderingContext2D;
    expect(cssHeight(fake(2, 1600))).toBe(800);
    expect(cssHeight(fake(1, 800))).toBe(800);
    // A context nobody scaled must not divide by zero into Infinity.
    expect(cssHeight({ canvas: { height: 900 }, getTransform: () => ({ d: 0 }) } as unknown as CanvasRenderingContext2D)).toBe(900);
  });
});

describe("the file", () => {
  it("round-trips", () => {
    const d = new Drawing("d", "D");
    d.add(makePoint(d.nextId(), pt(3, 4), d.activeLayer));
    const { drawing: back, skipped } = deserialize(serialize(d), "d2");
    expect(skipped).toBe(0);
    const p = [...back.all()][0];
    expect(p.type).toBe("point");
    expect(p.type === "point" && p.at).toEqual(pt(3, 4));
  });
});
