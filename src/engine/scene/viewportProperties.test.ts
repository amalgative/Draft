import { describe, expect, it } from "vitest";
import { editableFields, fieldNamed } from "./properties";
import { DEFAULT_APPEARANCE, type Entity, type ViewportEntity } from "./entity";
import { makeViewportFields, viewportLoop } from "./layout";
import { pt } from "../geometry/vec";

/**
 * A viewport's Properties rows (decided 2026-10-06: the panel and Properties
 * should agree). Until the Sheet panel a viewport offered NONE; it now offers
 * the four the panel lists — scale, lock, on — and where its frame sits.
 *
 * ⚠ The fixture is off the origin and not square, so a centre move that
 * forgot an axis, or a stretch about the wrong point, reads differently.
 */
const vp = (over: Partial<ViewportEntity> = {}): ViewportEntity => ({
  id: "V",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  ...makeViewportFields(pt(20, 10), 8, 4, { target: pt(100, 50), scale: 1 / 48 }),
  ...over,
});
const CLIPPED = [pt(16, 8), pt(24, 8), pt(24, 12), pt(20, 12)];

describe("⛔ a viewport's rows", () => {
  it("are scale, locked, on, centre and size — in that order", () => {
    expect(editableFields(vp()).map((f) => f.label)).toEqual([
      "Scale",
      "Locked",
      "On",
      "Center X",
      "Center Y",
      "Width",
      "Height",
    ]);
  });

  it("⛔ SCALE reads and writes through VPSCALE's own parser — every notation it takes", () => {
    const scale = fieldNamed(vp(), "Scale", "text");
    expect(scale.get(vp())).toBe("1:48");
    expect((scale.set(vp(), "1:50") as ViewportEntity).scale).toBe(1 / 50);
    expect((scale.set(vp(), `1/8"=1'-0"`) as ViewportEntity).scale).toBe(1 / 96);
    expect(scale.set(vp(), "large"), "a scale the parser refuses puts the box back").toBeNull();
  });

  it("LOCKED and ON are switches on the stored flags", () => {
    expect((fieldNamed(vp(), "Locked", "toggle").set(vp(), true) as ViewportEntity).locked).toBe(true);
    expect((fieldNamed(vp(), "On", "toggle").set(vp(), false) as ViewportEntity).on).toBe(false);
    expect(fieldNamed(vp({ on: false }), "On", "toggle").get(vp({ on: false }))).toBe(false);
  });

  it("moving the CENTRE moves the frame and leaves where it looks alone", () => {
    const moved = fieldNamed(vp(), "Center X", "number").set(vp(), 30) as ViewportEntity;
    expect(moved.center).toEqual({ x: 30, y: 10 });
    expect(moved.target).toEqual({ x: 100, y: 50 });
  });

  it("⛔⛔ a CLIPPED window's loop moves WITH its centre — the frame and the shape stay one object", () => {
    const e = vp({ boundary: CLIPPED });
    const moved = fieldNamed(e, "Center Y", "number").set(e, 13) as ViewportEntity;
    expect(viewportLoop(moved)).toEqual(CLIPPED.map((p) => ({ x: p.x, y: p.y + 3 })));
  });

  it("⛔⛔ and a new WIDTH stretches the loop about the centre, on that axis only", () => {
    const e = vp({ boundary: CLIPPED });
    const wide = fieldNamed(e, "Width", "number").set(e, 16) as ViewportEntity;
    expect(wide.width).toBe(16);
    expect(viewportLoop(wide)).toEqual([pt(12, 8), pt(28, 8), pt(28, 12), pt(20, 12)]);
    const tall = fieldNamed(e, "Height", "number").set(e, 8) as ViewportEntity;
    expect(viewportLoop(tall)).toEqual([pt(16, 6), pt(24, 6), pt(24, 14), pt(20, 14)]);
  });

  it("a size that is not positive is refused", () => {
    expect(fieldNamed(vp(), "Width", "number").set(vp(), 0)).toBeNull();
    expect(fieldNamed(vp(), "Height", "number").set(vp(), -2)).toBeNull();
  });

  it("a rectangular window gains no boundary from a resize", () => {
    const r = fieldNamed(vp(), "Width", "number").set(vp(), 12) as Entity;
    expect("boundary" in r).toBe(false);
  });
});
