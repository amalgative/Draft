import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { COORD_LIMIT, usableBounds } from "./drawing";
import { makeLine } from "./entity";
import type { EntityId } from "./entity";

/**
 * §3's EXTENTS against a coordinate that is not a position.
 *
 * ⛔⛔ **2026-09-09, a drive of the built app: a DWG opened to a blank
 * canvas.** 602 entities imported, all of them with sane bounds — and
 * `drawing.extents()` returned a box **5.2e173 tall**, because three
 * `blockref`s carried a misread insertion Y of `-5.212298559175138e+173`.
 * `fitBounds` on that puts every real object below a pixel.
 *
 * ⚠⚠ **The value is FINITE**, so the guard `extents()` already carried — added
 * after nine XLINEs inside a block did the same thing with infinities — let it
 * straight through. That guard's own note says it tests finiteness rather than a
 * list of types *"because an entity claiming to occupy an unbounded region
 * cannot contribute to a box"*. **An entity claiming an ASTRONOMICAL region
 * cannot either, for exactly that reason.** The rule was right and its test was
 * one case too narrow.
 *
 * ⚠ The number below is the real one out of `6200-004 GUEST ROOM.dwg` rather
 * than a round `1e200`. A fixture that used a tidy number would still pass if
 * somebody "fixed" this with a check keyed to that magnitude, and the point is
 * that nobody predicted this one.
 *
 * ## ⛔ WHAT THIS FILE DOES NOT REACH, stated rather than implied
 *
 * **The MESSAGE.** `DrawingView`'s `view:command` handler calls
 * `drawing.implausible()` after the zoom and echoes the count, and there is no
 * component-render harness in this repository — no jsdom, no testing-library —
 * so that call site is not executable here. What is asserted below is the
 * decision it is built on: which entities are excluded, and that the list is
 * non-empty exactly when it should be.
 *
 * ⚠ This is the `OPEN_DOORS` shape and it gets the same treatment: the residual
 * is **written down** rather than left to look covered. What stands behind the
 * unreached line is that it takes a value and hands it to `tPlural` — there is
 * no branch in it to get wrong — plus the catalogue pair being asserted by
 * `i18n.test.ts` like every other key.
 */

/** The exact Y three blockrefs in the real drawing came back with. */
const REAL_GARBAGE = -5.212298559175138e173;

let n = 0;
const id = () => `e${++n}` as EntityId;

function drawingWith(...ys: number[]): Drawing {
  const d = new Drawing("d", "D");
  // ⚠ A real, small drawing first, so the box has something correct to be
  // wrong about — without it "the extents are absurd" and "there is nothing to
  // frame" are the same reading.
  d.add(makeLine(id(), { x: 0, y: 0 }, { x: 100, y: 50 }, d.activeLayer));
  for (const y of ys) d.add(makeLine(id(), { x: 10, y }, { x: 20, y }, d.activeLayer));
  return d;
}

describe("⛔ a coordinate too large to be a position cannot set the extents", () => {
  it("⛔⛔ the real value blanks the drawing without this guard", () => {
    const b = drawingWith(REAL_GARBAGE).extents()!;
    expect(b).not.toBeNull();
    // The honest assertion: the box is the SMALL drawing's, not the outlier's.
    expect(b.minY).toBe(0);
    expect(b.maxY).toBe(50);
    // ⚠ And stated as the thing a drafter would have seen: a box this tall
    // makes a 50-unit line 1e-171 of the view.
    expect(b.maxY - b.minY).toBeLessThan(1e3);
  });

  it("⚠ and the entity is REPORTED, not silently dropped", () => {
    const d = drawingWith(REAL_GARBAGE, REAL_GARBAGE);
    expect(d.implausible()).toHaveLength(2);
  });

  it("⚠⚠ THE CONTROL: an ordinary drawing reports nothing and frames normally", () => {
    /**
     * Without this, a predicate that called EVERYTHING implausible would satisfy
     * both assertions above while emptying every drawing in the program — and
     * the message would fire on every ZOOM, which is how a warning stops being
     * read.
     */
    const d = drawingWith();
    expect(d.implausible()).toEqual([]);
    const b = d.extents()!;
    expect(b.maxX).toBe(100);
  });

  it("⚠⚠ a LARGE but real drawing is untouched — 1e12 is exercised elsewhere", () => {
    /**
     * ⚠ The bar that matters. `vec.ts` holds `lineLine` to one ulp at 1e3
     * through **1e12**, so a drawing that big is one this project treats as
     * legitimate. **A threshold that refused it would be a worse defect than the
     * one this file is about**, because it would silently shrink real drawings.
     */
    const d = drawingWith(1e12);
    expect(d.implausible()).toEqual([]);
    expect(d.extents()!.maxY).toBe(1e12);
  });

  it("⚠ the boundary is the stated limit, from both sides", () => {
    expect(usableBounds({ minX: 0, minY: 0, maxX: COORD_LIMIT, maxY: 0 })).toBe(true);
    expect(usableBounds({ minX: 0, minY: 0, maxX: COORD_LIMIT * 10, maxY: 0 })).toBe(false);
    // ⚠ Negative too: the value that caused this was NEGATIVE, and a limit
    // tested on one side only would have missed the drawing it is named for.
    expect(usableBounds({ minX: -COORD_LIMIT * 10, minY: 0, maxX: 0, maxY: 0 })).toBe(false);
  });

  it("⚠ infinities still fail it, so the older guard is not lost", () => {
    // The case this replaces: nine XLINEs inside a referenced block.
    expect(usableBounds({ minX: 0, minY: -Infinity, maxX: 1, maxY: 1 })).toBe(false);
    expect(usableBounds({ minX: 0, minY: NaN, maxX: 1, maxY: 1 })).toBe(false);
  });
});
