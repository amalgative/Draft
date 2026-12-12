import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { entityBounds, makeCircle, makeLine, DEFAULT_APPEARANCE } from "./entity";
import { fitBounds } from "../viewport/camera";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ **ZOOM EXTENTS EMPTIED A REAL DRAWING AND THE VIEW COULD NOT BE
 * RECOVERED.** Found by opening the real `basement_v1.dxf` and pressing the first
 * key any drafter presses after opening a file.
 *
 * ```
 * block "Basement"   9 XLINE, referenced 3 times
 * extents()          { minX: -914.56, minY: NaN, maxX: NaN, maxY: NaN }
 * fitBounds          { scale: 1e-6 shown as "0x", offsetX: NaN, offsetY: NaN }
 * ```
 *
 * ⚠⚠ **§5.9's exclusion of construction lines was already there and already
 * right** — `extents()` skips `e.type === "xline"`. **It is keyed to the
 * TOP-LEVEL type, and a block reference launders an infinite child straight
 * past it**: the entity in the loop is a `blockref`, whose bounds already
 * include its expanded children.
 */

const xline = (id: string) => ({
  id,
  type: "xline" as const,
  layerId: "0",
  at: pt(0, 0),
  dir: pt(1, 0),
  ...DEFAULT_APPEARANCE,
});

/** A drawing holding one circle and one reference to a block full of xlines. */
function drawingWithBlockedXline(): Drawing {
  const d = new Drawing("d", "t");
  d.setBlocks([
    {
      id: "B",
      name: "Basement",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(4, 0), "0"), xline("hidden-infinite")],
    },
  ] as never);
  d.add(makeCircle("c", pt(10, 10), 5, "0"));
  d.add({
    id: "ref",
    type: "blockref",
    layerId: "0",
    definitionId: "B",
    at: pt(0, 0),
    rotation: 0,
    scale: 1,
    ...DEFAULT_APPEARANCE,
  } as never);
  return d;
}

describe("⚠⚠ an infinite entity inside a BLOCK cannot poison the extents", () => {
  test("the fixture really does carry an infinite bound — non-vacuity first", () => {
    /**
     * ⚠⚠ Without this the whole file could pass against a fixture that never
     * produces an infinity, which is exactly how the original guard came to be
     * trusted. Asserted through `entityBounds` on the REFERENCE, which is what
     * `extents()` actually calls.
     */
    const d = drawingWithBlockedXline();
    const b = entityBounds(d.get("ref") as never);
    const anyInfinite = [b.minX, b.minY, b.maxX, b.maxY].some((v) => !Number.isFinite(v));
    expect(anyInfinite, "the block reference no longer reports an infinite bound").toBe(true);
  });

  test("⛔ extents() stays finite, and frames the real geometry", () => {
    const b = drawingWithBlockedXline().extents();
    expect(b).not.toBeNull();
    for (const v of [b!.minX, b!.minY, b!.maxX, b!.maxY]) expect(Number.isFinite(v)).toBe(true);
    // The circle at (10,10) r=5 is the only bounded thing outside the block.
    expect(b!.maxX).toBeGreaterThanOrEqual(15);
  });

  test("⚠ a top-level construction line is still excluded — §5.9 unchanged", () => {
    const d = new Drawing("d", "t");
    d.add(makeCircle("c", pt(0, 0), 1, "0"));
    d.add(xline("top") as never);
    const b = d.extents()!;
    for (const v of [b.minX, b.minY, b.maxX, b.maxY]) expect(Number.isFinite(v)).toBe(true);
  });

  test("⚠ a drawing of NOTHING BUT infinite entities reports no extents", () => {
    // Rather than a degenerate box. `view.zoomExtents` already returns early on
    // a null, so the camera is left where the drafter had it.
    const d = new Drawing("d", "t");
    d.add(xline("only") as never);
    expect(d.extents()).toBeNull();
  });
});

describe("⚠ the SEATBELT: fitBounds cannot return a NaN camera", () => {
  test("non-finite bounds leave the camera usable", () => {
    /**
     * ⚠⚠ **This is not the fix** — `extents()` is. It is here because a NaN
     * camera should not be reachable from ANY bounds, and the next entity to
     * report something exotic will not be a construction line. A camera with a
     * sane scale and a NaN offset renders nothing and cannot be recovered by
     * zooming, because every later camera derives from it.
     */
    const cam = { scale: 40, offsetX: 100, offsetY: 200 };
    for (const b of [
      { minX: -914, minY: NaN, maxX: NaN, maxY: NaN },
      { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity },
    ]) {
      const out = fitBounds(cam, b, 800, 600);
      expect(Number.isFinite(out.offsetX), `offsetX from ${JSON.stringify(b)}`).toBe(true);
      expect(Number.isFinite(out.offsetY)).toBe(true);
      expect(Number.isFinite(out.scale)).toBe(true);
    }
  });

  test("⚠ and ordinary bounds are untouched — the control", () => {
    const out = fitBounds({ scale: 1, offsetX: 0, offsetY: 0 }, { minX: 0, minY: 0, maxX: 100, maxY: 50 }, 800, 600);
    expect(out.scale).toBeGreaterThan(1);
    expect(Number.isFinite(out.offsetX)).toBe(true);
  });
});
