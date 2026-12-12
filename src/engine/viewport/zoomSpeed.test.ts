import { describe, expect, it } from "vitest";
import {
  DEFAULT_ZOOM_SPEED,
  ZOOM_SPEED_MAX,
  ZOOM_SPEED_MIN,
  wheelNotches,
  wheelZoomFactor,
  zoomFactorFor,
} from "./zoomSpeed";

/** Notches needed to double the view at a given speed — the number a drafter feels. */
const notchesToDouble = (speed: number) => Math.log(2) / Math.log(zoomFactorFor(speed));

describe("the speed dial", () => {
  it("puts the shipped default in the middle", () => {
    expect(DEFAULT_ZOOM_SPEED).toBe(5);
    expect(DEFAULT_ZOOM_SPEED).toBeGreaterThanOrEqual(ZOOM_SPEED_MIN);
    expect(DEFAULT_ZOOM_SPEED).toBeLessThanOrEqual(ZOOM_SPEED_MAX);
  });

  it("is a real improvement on the 1.1 that was reported as too slow", () => {
    // The whole point of the change: 1.1 took 7.3 notches to double the view.
    expect(notchesToDouble(DEFAULT_ZOOM_SPEED)).toBeLessThan(3);
    expect(zoomFactorFor(DEFAULT_ZOOM_SPEED)).toBeCloseTo(1.3, 5);
  });

  it("still offers something FINER than the old speed, so nobody loses control", () => {
    // 1.1 sits between speeds 1 and 2, so a drafter who liked it is not stranded.
    expect(zoomFactorFor(1)).toBeLessThan(1.1);
    expect(zoomFactorFor(2)).toBeGreaterThan(1.1);
  });

  it("rises with the dial and never inverts", () => {
    for (let s = ZOOM_SPEED_MIN; s < ZOOM_SPEED_MAX; s++) {
      expect(zoomFactorFor(s + 1)).toBeGreaterThan(zoomFactorFor(s));
    }
    // A factor of 1 or less would mean a notch that does nothing or reverses.
    expect(zoomFactorFor(ZOOM_SPEED_MIN)).toBeGreaterThan(1);
  });

  it("clamps a speed from outside the dial rather than producing nonsense", () => {
    // A hand-edited settings.json is the case: §11.1 says a bad file must never
    // crash, and a factor <= 1 from a zero or negative speed would freeze zoom.
    expect(zoomFactorFor(0)).toBe(zoomFactorFor(ZOOM_SPEED_MIN));
    expect(zoomFactorFor(-5)).toBe(zoomFactorFor(ZOOM_SPEED_MIN));
    expect(zoomFactorFor(999)).toBe(zoomFactorFor(ZOOM_SPEED_MAX));
  });
});

describe("a wheel event is worth what it actually scrolled", () => {
  it("counts a detented mouse notch as exactly one", () => {
    expect(wheelNotches(120, 0)).toBeCloseTo(1, 6);
    expect(wheelNotches(-120, 0)).toBeCloseTo(-1, 6);
  });

  it("reads LINE and PAGE modes rather than assuming pixels", () => {
    // ⚠ Firefox on Linux has reported DOM_DELTA_LINE with ±3. Divided by 120
    // that is 2.5% of a notch — a zoom that visibly does nothing, which is the
    // reported defect made worse rather than fixed.
    expect(wheelNotches(3, 1)).toBeCloseTo(1, 6);
    expect(wheelNotches(1, 2)).toBeCloseTo(1, 6);
  });

  it("gives a small trackpad nudge proportionally less than a full notch", () => {
    // This is what the old code could not express: every event was one full
    // step, so a 4px nudge zoomed as far as a whole detent.
    expect(wheelNotches(12, 0)).toBeCloseTo(0.1, 6);
    expect(Math.abs(wheelNotches(4, 0))).toBeLessThan(0.05);
  });

  it("adds up: ten high-resolution events equal the one notch they came from", () => {
    // A wheel reporting 12px ten times must zoom the same as one reporting 120.
    const speed = DEFAULT_ZOOM_SPEED;
    let fine = 1;
    for (let i = 0; i < 10; i++) fine *= wheelZoomFactor(-12, 0, speed);
    expect(fine).toBeCloseTo(wheelZoomFactor(-120, 0, speed), 6);
  });

  it("clamps a kinetic fling instead of teleporting the view", () => {
    // Unclamped, one burst lands at a scale the drafter cannot find their way
    // back from.
    expect(wheelNotches(100000, 0)).toBe(4);
    expect(wheelNotches(-100000, 0)).toBe(-4);
  });

  it("treats a zero or broken delta as no zoom at all", () => {
    expect(wheelNotches(0, 0)).toBe(0);
    expect(wheelNotches(Number.NaN, 0)).toBe(0);
    expect(wheelZoomFactor(0, 0, DEFAULT_ZOOM_SPEED)).toBe(1);
  });
});

describe("which way the wheel turns", () => {
  it("scrolls UP to zoom IN, as every CAD tool and every map does", () => {
    expect(wheelZoomFactor(-120, 0, DEFAULT_ZOOM_SPEED)).toBeGreaterThan(1);
    expect(wheelZoomFactor(120, 0, DEFAULT_ZOOM_SPEED)).toBeLessThan(1);
  });

  it("a notch out exactly undoes a notch in", () => {
    // Or a drafter who overshoots and corrects drifts away from where they were.
    const inF = wheelZoomFactor(-120, 0, DEFAULT_ZOOM_SPEED);
    const outF = wheelZoomFactor(120, 0, DEFAULT_ZOOM_SPEED);
    expect(inF * outF).toBeCloseTo(1, 10);
  });

  it("one notch at the default moves the view by the factor the dial promises", () => {
    expect(wheelZoomFactor(-120, 0, 5)).toBeCloseTo(1.3, 6);
    expect(wheelZoomFactor(-120, 0, 10)).toBeCloseTo(1.6, 6);
  });
});
