import { describe, expect, test } from "vitest";
import { offsetForCentre, viewCentre } from "./chooserZoom";

/**
 * The preview's zoom arithmetic, back-ported with `ChooserThumbnail`.
 *
 * ⚠ **Written fresh rather than copied.** The Editor's `chooserZoom.test.ts`
 * uses `node:test`; this repo uses vitest, so the SOURCE ports and the test does
 * not. `chooserDrift.test.ts` pins the source and deliberately does not pin
 * tests.
 *
 * ⚠⚠ **The bug this arithmetic exists to prevent is an IDENTITY.** The first
 * version measured the centre and restored it in one effect keyed on the zoom,
 * which React runs after the new width is laid out — so it divided by the NEW
 * `scrollWidth` and multiplied the same number straight back, moving the scroll
 * offsets not one pixel. Splitting it means the centre is taken while the OLD
 * size is on screen, which is why these are two functions and not one.
 */

/** A scroll box looking at the middle of content twice its size. */
const centred = {
  scrollLeft: 100,
  scrollTop: 50,
  clientWidth: 200,
  clientHeight: 100,
  scrollWidth: 400,
  scrollHeight: 200,
};

describe("where the preview is looking", () => {
  test("the centre of the box, as a fraction of the content", () => {
    // (100 + 100) / 400 = 0.5, (50 + 50) / 200 = 0.5
    expect(viewCentre(centred)).toEqual({ cx: 0.5, cy: 0.5 });
  });

  test("a box scrolled to the start is looking near the beginning", () => {
    const c = viewCentre({ ...centred, scrollLeft: 0, scrollTop: 0 });
    expect(c.cx).toBeCloseTo(0.25, 10);
    expect(c.cy).toBeCloseTo(0.25, 10);
  });

  test("⚠ content smaller than the box does not divide by zero", () => {
    // At Fit the content can be smaller than the box, and `scrollWidth` can be
    // 0 before layout. The guard is a max of 1, not a special case.
    const c = viewCentre({ ...centred, scrollWidth: 0, scrollHeight: 0 });
    expect(Number.isFinite(c.cx)).toBe(true);
    expect(Number.isFinite(c.cy)).toBe(true);
  });
});

describe("putting that centre back after a resize", () => {
  test("⚠⚠ zooming in keeps the SAME point under the middle", () => {
    // The whole promise. Content doubles; the offsets must double too, not stay.
    const centre = viewCentre(centred);
    const after = offsetForCentre(centre, {
      clientWidth: 200,
      clientHeight: 100,
      scrollWidth: 800,
      scrollHeight: 400,
    });
    // 0.5 × 800 − 100 = 300, 0.5 × 400 − 50 = 150
    expect(after).toEqual({ left: 300, top: 150 });
  });

  test("⚠ and it is NOT the identity — the defect it replaced", () => {
    // Measuring after the resize and restoring in the same breath gives back
    // the offsets you already had. If these ever match, the split has been
    // undone and the view will walk to the top-left corner on every zoom.
    const sameSize = { clientWidth: 200, clientHeight: 100, scrollWidth: 400, scrollHeight: 200 };
    const grown = { clientWidth: 200, clientHeight: 100, scrollWidth: 800, scrollHeight: 400 };
    const held = viewCentre(centred);
    expect(offsetForCentre(held, grown)).not.toEqual(offsetForCentre(held, sameSize));
  });

  test("⚠ clamped at zero, because a negative offset is not one", () => {
    // At Fit the honest answer is negative and the browser would take 0 anyway;
    // saying so here keeps the arithmetic testable without a DOM.
    const at = offsetForCentre(
      { cx: 0.5, cy: 0.5 },
      { clientWidth: 400, clientHeight: 300, scrollWidth: 100, scrollHeight: 80 },
    );
    expect(at).toEqual({ left: 0, top: 0 });
  });

  test("a round trip at unchanged size returns where it started", () => {
    const back = offsetForCentre(viewCentre(centred), centred);
    expect(back).toEqual({ left: centred.scrollLeft, top: centred.scrollTop });
  });
});
