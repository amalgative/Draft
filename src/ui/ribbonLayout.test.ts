import { describe, expect, it } from "vitest";
import {
  FLYOUT_PAD_PX,
  ICON_PX,
  OVERFLOW_WIDTH,
  RIBBON_ALIGNMENTS,
  RIBBON_DOCKS,
  RIBBON_ICON_SIZES,
  fitPanels,
  horizontalFlyoutPlace,
  isVertical,
} from "./ribbonLayout";

/**
 * §11.3's overflow rule, without a browser.
 *
 * Everything else about the ribbon's overflow is measurement; this is the part
 * that decides, and every case worth having is a boundary.
 */
describe("how many panels fit", () => {
  const four = [100, 100, 100, 100];

  it("shows them all when they fit, with no room reserved for a '»'", () => {
    // The classic bug is reserving unconditionally: the last panel then vanishes
    // at a width where everything fitted, and the drafter gets a flyout holding
    // one item for no reason.
    expect(fitPanels(four, 400)).toBe(4);
    expect(fitPanels(four, 400 + OVERFLOW_WIDTH - 1)).toBe(4);
  });

  it("reserves for the '»' as soon as anything overflows", () => {
    // 310 is the width that can SEE the reservation, and a mutation pass is why
    // this fixture is not 399: at 399 three panels fit whether or not the button
    // is charged for, so the obvious number proves nothing. At 310 the button's
    // 30px is exactly what pushes the third panel out — 280 of room for
    // 100 + 100 + 100.
    expect(fitPanels(four, 310)).toBe(2);
    expect(fitPanels(four, 399)).toBe(3);
  });

  it("drops from the RIGHT", () => {
    // `groups.ts` is ordered by how much a drafter reaches for them: the first
    // panel of Draw is Lines, and the last is the one worth a flyout.
    expect(fitPanels([100, 100, 100, 100], 240)).toBe(2);
  });

  it("keeps ONE panel even when it does not fit", () => {
    // A ribbon rendered as a single '»' is indistinguishable from a broken one:
    // full height, no tool. A drafter with a window that narrow has §11.3's
    // collapse-to-tabs, which is the honest way to get the height back.
    expect(fitPanels(four, 40)).toBe(1);
    expect(fitPanels(four, 0)).toBe(1);
  });

  it("has nothing to show for no panels, rather than inventing one", () => {
    expect(fitPanels([], 400)).toBe(0);
  });

  it("counts each panel's own width, not an average", () => {
    // A ribbon's panels differ by an order of magnitude — Draw's Lines group is
    // six buttons and Model's Booleans is three — so a fit computed from a mean
    // would be wrong in both directions at once.
    expect(fitPanels([300, 40, 40], 320)).toBe(1);
    expect(fitPanels([40, 40, 300], 320)).toBe(2);
  });
});

describe("where the ribbon can sit", () => {
  it("knows which docks stack panels down the screen", () => {
    // The scarce axis changes with the dock, and the fit is measured against
    // whichever one it is — which is why `fitPanels` takes plain numbers and
    // knows nothing about width.
    expect(isVertical("left")).toBe(true);
    expect(isVertical("right")).toBe(true);
    expect(isVertical("top")).toBe(false);
    expect(isVertical("bottom")).toBe(false);
  });

  it("offers four positions and NOT floating", () => {
    // §11.3 lists floating; §11.6 settled the same argument the other way — "a
    // floating palette of buttons is a window to manage". Draft ships none, and
    // one exception would be the whole feature. Asserted so that adding it is a
    // decision rather than a drift.
    expect([...RIBBON_DOCKS]).toEqual(["top", "bottom", "left", "right"]);
  });

  it("fits the same way in either direction", () => {
    // The arithmetic is identical, which is the point: a second
    // `fitPanelsVertically` would have been two places for the reservation rule
    // to drift.
    const heights = [60, 60, 60, 60];
    expect(fitPanels(heights, 240)).toBe(4);
    expect(fitPanels(heights, 200)).toBe(2);
  });
});

describe("§11.3's appearance settings", () => {
  it("names three icon sizes, with MEDIUM as what the ribbon already was", () => {
    // The only acceptable default for a preference added to a surface people are
    // using: a setting that changes something the day it appears is
    // indistinguishable from a regression.
    expect([...RIBBON_ICON_SIZES]).toEqual(["small", "medium", "large"]);
    expect(ICON_PX.medium).toBe(20);
    expect(ICON_PX.small).toBeLessThan(ICON_PX.medium);
    expect(ICON_PX.large).toBeGreaterThan(ICON_PX.medium);
  });

  it("names three alignments, with LEFT as the default reading order", () => {
    expect([...RIBBON_ALIGNMENTS]).toEqual(["left", "centre", "right"]);
  });

  it("gives every named size a pixel value, so a new name cannot render nothing", () => {
    for (const s of RIBBON_ICON_SIZES) {
      expect(ICON_PX[s], s).toBeGreaterThan(0);
    }
  });
});

describe("horizontal flyout placement", () => {
  it("spans the full viewport width for top and bottom >> overflow flyouts", () => {
    const topPlace = horizontalFlyoutPlace(
      "top",
      { left: 760, right: 790 },
      { top: 28, bottom: 112 },
      { width: 1400, height: 220 },
      { width: 800, height: 600 },
      true,
    );
    expect(topPlace.left).toBe(0);
    expect(topPlace.width).toBe(800);
    expect(topPlace.maxWidth).toBe(800);
    expect(topPlace.top).toBe(112);
    expect(topPlace.bottom).toBeNull();
    expect(topPlace.maxHeight).toBe(600 - 112 - FLYOUT_PAD_PX);

    const bottomPlace = horizontalFlyoutPlace(
      "bottom",
      { left: 760, right: 790 },
      { top: 488, bottom: 572 },
      { width: 1400, height: 220 },
      { width: 800, height: 600 },
      true,
    );
    expect(bottomPlace.left).toBe(0);
    expect(bottomPlace.width).toBe(800);
    expect(bottomPlace.top).toBeNull();
    expect(bottomPlace.bottom).toBe(600 - 488);
    expect(bottomPlace.maxHeight).toBe(488 - FLYOUT_PAD_PX);
  });

  it("clamps a collapsed single-panel flyout within the viewport", () => {
    const clamped = horizontalFlyoutPlace(
      "top",
      { left: 700, right: 760 },
      { top: 28, bottom: 112 },
      { width: 320, height: 100 },
      { width: 800, height: 600 },
      false,
    );
    expect(clamped.width).toBeNull();
    expect(clamped.maxWidth).toBe(800 - 2 * FLYOUT_PAD_PX);
    expect(clamped.left).toBe(800 - FLYOUT_PAD_PX - 320);

    const wide = horizontalFlyoutPlace(
      "top",
      { left: 400, right: 460 },
      { top: 28, bottom: 112 },
      { width: 1200, height: 100 },
      { width: 800, height: 600 },
      false,
    );
    expect(wide.left).toBe(FLYOUT_PAD_PX);
    expect(wide.maxWidth).toBe(800 - 2 * FLYOUT_PAD_PX);
  });
});
