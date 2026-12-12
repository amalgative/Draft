import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAMP_HEIGHT,
  DEFAULT_STAMP_MARGIN,
  stampPlacement,
  stampText,
  stampWillPrint,
  type PlotStamp,
  type PlotStampValues,
} from "./plotStamp";

const VALUES: PlotStampValues = {
  drawingName: "Ruler check",
  layoutName: "Sheet 1",
  date: "2026-08-14 09:30",
  login: "drafter",
  paperSize: "ARCH D",
  plotScale: "1:1",
};

const ALL: PlotStamp = {
  enabled: true,
  drawingName: true,
  layoutName: true,
  date: true,
  login: true,
  paperSize: true,
  plotScale: true,
};

describe("what a plot stamp says", () => {
  it("⚠ says NOTHING at all until it is switched on", () => {
    // The default that matters: every drawing on disk has no stamp field, so
    // absent has to mean a sheet that issues exactly as it did.
    expect(stampText({}, VALUES)).toBe("");
    expect(stampText({ drawingName: true, date: true }, VALUES)).toBe("");
    expect(stampWillPrint({}, VALUES)).toBe(false);
  });

  it("joins only the ticked fields, in its own fixed order", () => {
    expect(stampText({ enabled: true, layoutName: true, date: true }, VALUES)).toBe(
      "Sheet 1 — 2026-08-14 09:30",
    );
    // The order is the function's, not the caller's: ticking the same two the
    // other way round reads the same, because a stamp is read at a glance.
    expect(stampText({ enabled: true, date: true, layoutName: true }, VALUES)).toBe(
      "Sheet 1 — 2026-08-14 09:30",
    );
  });

  it("⚠ drops a field the host could not answer rather than printing a blank", () => {
    // `Plotted by:` with nothing after it says less than not mentioning it.
    expect(stampText(ALL, { drawingName: "Plan", login: "" })).toBe("Plan");
    expect(stampText(ALL, { drawingName: "Plan", login: "   " })).toBe("Plan");
    expect(stampText(ALL, {})).toBe("");
  });

  it("⚠⚠ ON with every field unticked prints NOTHING, which is not the same as OFF", () => {
    // The case a drafter reaches by switching it on and then changing their
    // mind field by field. An empty anchor on the paper would be a defect that
    // only shows up on the print.
    const on: PlotStamp = { enabled: true };
    expect(stampText(on, VALUES)).toBe("");
    expect(stampWillPrint(on, VALUES)).toBe(false);
    // And the control, so the assertion above is not vacuous.
    expect(stampWillPrint({ enabled: true, date: true }, VALUES)).toBe(true);
  });

  it("separates with an en dash, because sheet names contain hyphens", () => {
    const t = stampText({ enabled: true, drawingName: true, layoutName: true }, {
      drawingName: "6200-004",
      layoutName: "A-101",
    });
    expect(t).toBe("6200-004 — A-101");
    // Split on the separator and the two names survive whole — a plain hyphen
    // would have made four fields out of two.
    expect(t.split(" — ")).toEqual(["6200-004", "A-101"]);
  });
});

describe("where a plot stamp sits", () => {
  const W = 36;
  const H = 24;

  it("hangs off the corner it names, in all four", () => {
    const m = DEFAULT_STAMP_MARGIN;
    expect(stampPlacement({ corner: "bottom-left" }, W, H)).toMatchObject({
      x: m,
      y: m,
      hAlign: "left",
      vAlign: "bottom",
    });
    expect(stampPlacement({ corner: "bottom-right" }, W, H)).toMatchObject({
      x: W - m,
      y: m,
      hAlign: "right",
      vAlign: "bottom",
    });
    expect(stampPlacement({ corner: "top-left" }, W, H)).toMatchObject({
      x: m,
      y: H - m,
      hAlign: "left",
      vAlign: "top",
    });
    expect(stampPlacement({ corner: "top-right" }, W, H)).toMatchObject({
      x: W - m,
      y: H - m,
      hAlign: "right",
      vAlign: "top",
    });
  });

  it("⚠⚠ never asks how WIDE the text is, so two sinks cannot place it twice", () => {
    // pdf-lib measures a real embedded face and a canvas measures whatever the
    // webview resolved. A position derived from a width would differ between
    // the picture and the file — this surface's oldest defect shape. The anchor
    // is the corner and the alignment is what runs the text inward.
    //
    // Read as a signature check: the function takes a page and nothing else.
    expect(stampPlacement.length).toBe(3);
  });

  it("⚠ the anchor stays INSIDE the page at every corner", () => {
    for (const corner of ["bottom-left", "bottom-right", "top-left", "top-right"] as const) {
      const p = stampPlacement({ corner }, W, H);
      expect(p.x, corner).toBeGreaterThan(0);
      expect(p.x, corner).toBeLessThan(W);
      expect(p.y, corner).toBeGreaterThan(0);
      expect(p.y, corner).toBeLessThan(H);
    }
  });

  it("defaults to the bottom left, and to a physical height", () => {
    const p = stampPlacement({}, W, H);
    expect(p).toMatchObject({ hAlign: "left", vAlign: "bottom" });
    // ⚠ PAPER units, so the stamp is the same physical size on ARCH-A as on
    // ARCH-E. A fraction of the page would be a smudge on one and a headline on
    // the other.
    expect(p.height).toBe(DEFAULT_STAMP_HEIGHT);
    expect(stampPlacement({}, 8.5, 11).height).toBe(p.height);
  });

  it("⚠ a margin of zero is honoured rather than replaced by the default", () => {
    // `?? ` and `||` differ exactly here, and the wrong one silently moves a
    // stamp a quarter inch onto a drafter's border.
    expect(stampPlacement({ margin: 0 }, W, H).x).toBe(0);
    expect(stampPlacement({ height: 0 }, W, H).height).toBe(0);
  });
});
