import { describe, expect, it } from "vitest";
import { clearOf, placeTooltip } from "./tooltipPlace";

/**
 * Where a hover hint goes (spec.md §11.6).
 *
 * ⚠⚠ **NOTHING IN THE APPLICATION SHOWED A TOOLTIP, and no tooltip was missing.**
 * Every control carries a `title` — the house rule is that a button's accessible
 * name IS its `title` — but native `title` tooltips do not render in Tauri's
 * WKWebView, which is where Draft runs. The fix had already been WRITTEN:
 * `Tooltip.tsx`, styled in `tokens.css`, its own comment naming the WKWebView
 * problem. **It had one consumer.** So this rule was reached by one control, and
 * making it reachable by all of them is what found the ordering defect below.
 */

const VIEW = { width: 1280, height: 900 };
/** A control 24×24, placed by its top-left. */
const at = (left: number, top: number, w = 24, h = 24) => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

describe("an explicit side always wins", () => {
  it("places on the side asked for, whatever the geometry says", () => {
    // The rail asks for `right` explicitly in places; an auto rule that
    // overrode it would move hints the caller had already decided about.
    const r = at(4, 4);
    expect(placeTooltip(r, VIEW, "left").placement).toBe("left");
    expect(placeTooltip(r, VIEW, "right").placement).toBe("right");
    expect(placeTooltip(r, VIEW, "top").placement).toBe("top");
    expect(placeTooltip(r, VIEW, "bottom").placement).toBe("bottom");
  });
});

describe("auto-placing away from the nearest edge", () => {
  it("⚠ near the TOP goes BELOW, even when also near the left edge", () => {
    // The defect, as a claim. A ribbon button is near the left edge AND near the
    // top; the side test used to run first, which put the leftmost buttons' hints
    // on top of their neighbours. Anything in a horizontal strip along the top
    // wants its hint below it.
    const box = placeTooltip(at(48, 62), VIEW);
    expect(box.placement).toBe("bottom");
  });

  it("a docked RAIL still points inward, which is what the rule was written for", () => {
    // Far enough down not to be in the top strip, hard against the left edge.
    const box = placeTooltip(at(4, 250), VIEW);
    expect(box.placement).toBe("right");
  });

  it("hard against the RIGHT edge points left", () => {
    const box = placeTooltip(at(VIEW.width - 28, 250), VIEW);
    expect(box.placement).toBe("left");
  });

  it("out in the middle goes ABOVE", () => {
    // The status bar's own buttons, and the default for anything with room.
    const box = placeTooltip(at(600, 870), VIEW);
    expect(box.placement).toBe("top");
  });

  it("⚠ and the four cases are genuinely different answers", () => {
    // The vacuity guard: a rule that returned one placement would satisfy several
    // of the tests above on its own.
    const answers = new Set([
      placeTooltip(at(48, 62), VIEW).placement,
      placeTooltip(at(4, 250), VIEW).placement,
      placeTooltip(at(VIEW.width - 28, 250), VIEW).placement,
      placeTooltip(at(600, 870), VIEW).placement,
    ]);
    expect(answers.size).toBe(4);
  });
});

describe("the anchor point", () => {
  it("sits OUTSIDE the control, by a gap, on the side it points", () => {
    const r = at(600, 400);
    expect(placeTooltip(r, VIEW, "top").y).toBe(r.top - 6);
    expect(placeTooltip(r, VIEW, "bottom").y).toBe(r.bottom + 6);
    expect(placeTooltip(r, VIEW, "left").x).toBe(r.left - 6);
    expect(placeTooltip(r, VIEW, "right").x).toBe(r.right + 6);
  });

  it("centres on the control's middle when there is room", () => {
    const r = at(600, 400);
    const box = placeTooltip(r, VIEW, "top");
    expect(box.x).toBe(612);
    expect(box.align).toBe("center");
    // A side placement centres VERTICALLY instead.
    expect(placeTooltip(r, VIEW, "left").y).toBe(412);
  });

  it("⚠ anchors to the near EDGE near a side, so it cannot hang off the window", () => {
    // The far-left and far-right status-bar buttons: centring a wide hint on a
    // button 20 px from the edge puts half of it outside.
    const left = placeTooltip(at(8, 870), VIEW, "top");
    expect(left.align).toBe("start");
    expect(left.x).toBe(8);

    const right = placeTooltip(at(VIEW.width - 32, 870), VIEW, "top");
    expect(right.align).toBe("end");
    expect(right.x).toBe(VIEW.width - 8);

    // And a control with room keeps the centre, or this asserts nothing.
    expect(placeTooltip(at(600, 870), VIEW, "top").align).toBe("center");
  });

  it("follows the VIEWPORT rather than a fixed width", () => {
    // The same control is "near the right edge" in a narrow window and not in a
    // wide one, which is what makes the argument a parameter.
    const r = at(700, 400);
    expect(placeTooltip(r, { width: 800, height: 600 }).placement).toBe("left");
    expect(placeTooltip(r, { width: 1600, height: 600 }).placement).toBe("top");
  });
});

describe("⛔ a hint a SURFACE asked for clears the whole surface", () => {
  /**
   * ⚠⚠ The ribbon docked left can be three columns wide (2026-10-07). A hint
   * placed off the BUTTON's right edge from the first column lands on the two
   * buttons beside it; off the STRIP's right edge it lands on the drawing,
   * level with the button it names.
   */
  const strip = { left: 40, right: 220, top: 60, bottom: 860 };
  const button = { left: 46, right: 104, top: 300, bottom: 350 };

  it("⛔ beside a side dock: the strip's edge, the button's height", () => {
    expect(clearOf(button, strip, "right")).toEqual({ left: 40, right: 220, top: 300, bottom: 350 });
    const box = placeTooltip(clearOf(button, strip, "right"), VIEW, "right");
    expect(box.x, "the hint starts inside the strip, over the next column").toBeGreaterThan(strip.right);
    expect(box.y).toBe((button.top + button.bottom) / 2);
  });

  it("⛔ under a top dock: the strip's bottom, the button's span", () => {
    const top = { left: 0, right: 1280, top: 24, bottom: 160 };
    const b = { left: 300, right: 358, top: 50, bottom: 100 };
    expect(clearOf(b, top, "bottom")).toEqual({ left: 300, right: 358, top: 24, bottom: 160 });
    expect(placeTooltip(clearOf(b, top, "bottom"), VIEW, "bottom").y).toBeGreaterThan(top.bottom);
  });

  it("⚠ the other two sides the same way round", () => {
    expect(clearOf(button, strip, "left")).toEqual({ left: 40, right: 220, top: 300, bottom: 350 });
    expect(clearOf(button, strip, "top")).toEqual({ left: 46, right: 104, top: 60, bottom: 860 });
  });
});
