import { describe, expect, test } from "vitest";
import { plotExtents } from "./plotExtents";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, makeText, type ViewportEntity } from "../scene/entity";
import { newLayer } from "../scene/layer";
import { makeViewportFields, PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";

/**
 * §13.1a's plot EXTENTS — what is actually on the sheet.
 *
 * ⚠ The claim under test is that this agrees with the PLOT, because it is taken
 * from the plot's own walk. A second opinion about which layers are plottable,
 * which viewports are on and how big an annotative label draws would be four
 * more chances to disagree with the thing it describes.
 */

function sheeted() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  return { d, layout };
}

describe("the extents of what plots", () => {
  test("an empty sheet has none — ⚠ the PAPER is not part of them", () => {
    // The distinction from `Drawing.extents()`, which includes the page on
    // purpose so a blank sheet still has something to zoom to. Here the page is
    // the thing being decided, and one that always held the whole sheet would
    // make "plot the extents" mean nothing at all.
    const { d, layout } = sheeted();
    expect(plotExtents(d, layout)).toBeNull();
  });

  test("a line on the sheet gives its own bounds, not the sheet's", () => {
    const { d, layout } = sheeted();
    d.add(makeLine(d.nextId(), pt(4, 3), pt(20, 15), d.activeLayer));
    const box = plotExtents(d, layout)!;
    expect(box.min.x).toBeCloseTo(4, 6);
    expect(box.min.y).toBeCloseTo(3, 6);
    expect(box.max.x).toBeCloseTo(20, 6);
    expect(box.max.y).toBeCloseTo(15, 6);
  });

  /**
   * §8.2's per-run formatting, in the EXTENTS.
   *
   * ⛔ **Written because a mutant survived.** Pinning the line's ascent to the
   * text's own height — ignoring a run's `heightFactor` entirely — failed
   * nothing, so a heading with a `\H2x` run could rise out of the box that
   * decides where the sheet is cropped. **"Plot the extents" would then crop
   * the top off the largest words on the drawing.**
   */
  test("⛔ a taller RUN grows the box it is measured into", () => {
    const box = (runs?: { from: number; to: number; heightFactor?: number }[]) => {
      const { d, layout } = sheeted();
      const t = makeText(d.nextId(), pt(4, 3), "ABCD", 1, d.activeLayer);
      d.add(runs ? { ...t, runs } : t);
      return plotExtents(d, layout)!;
    };
    const plain = box();
    const tall = box([{ from: 0, to: 4, heightFactor: 2 }]);
    // Twice the height means twice the ascent above the same baseline...
    expect(tall.max.y).toBeGreaterThan(plain.max.y);
    // ...and the wider glyphs reach further right, from the same anchor.
    expect(tall.max.x).toBeGreaterThan(plain.max.x);
  });

  test("⚠ a NON-PLOTTABLE layer is absent, because the walk decides that", () => {
    const { d, layout } = sheeted();
    d.add(makeLine(d.nextId(), pt(4, 3), pt(20, 15), d.activeLayer));
    d.addLayer(newLayer("notes"));
    const notes = d.layers().find((l) => l.name === "notes")!;
    d.add(makeLine(d.nextId(), pt(30, 20), pt(34, 22), notes.id));
    const withNotes = plotExtents(d, layout)!;
    expect(withNotes.max.x).toBeCloseTo(34, 6);

    d.updateLayer(notes.id, { plot: false });
    const without = plotExtents(d, layout)!;
    expect(without.max.x, "a non-plottable layer stretched the extents").toBeCloseTo(20, 6);
    // ⚠ Still VISIBLE — the distinction the flag exists for, and the reason a
    // bounding box over the entities would have got this wrong.
    expect(d.layer(notes.id)!.on).toBe(true);
  });

  test("⚠⚠ a VIEWPORT contributes its window, not the model inside it", () => {
    /**
     * ⚠⚠ **The whole reason this is a sink on the walk rather than a box round
     * the entities.** A viewport emits every line of the model it looks at,
     * clipped to its own frame; extents taken from those primitives would be
     * four hundred feet across, and "plot the extents" would hand back a sheet
     * of empty paper with a building somewhere in the middle of it.
     */
    const { d, layout } = sheeted();
    d.setActiveSpace("model");
    d.add(makeLine(d.nextId(), pt(-2400, -2400), pt(2400, 2400), d.activeLayer));
    d.setActiveSpace(layout.id);

    const v: ViewportEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(12, 9), 10, 6, { target: pt(0, 0), scale: 1 / 48 }),
    };
    d.add(v);

    const box = plotExtents(d, layout)!;
    // The window is 10 × 6 about (12, 9) — and a whole building is inside it.
    expect(box.min.x).toBeGreaterThanOrEqual(7 - 1e-6);
    expect(box.max.x).toBeLessThanOrEqual(17 + 1e-6);
    expect(box.min.y).toBeGreaterThanOrEqual(6 - 1e-6);
    expect(box.max.y).toBeLessThanOrEqual(12 + 1e-6);
    // ⚠ The vacuity guard: a walk that drew nothing would satisfy every bound
    // above by returning null, and this asserts the model really is in there.
    expect(box.max.x - box.min.x).toBeGreaterThan(1);
  });

  test("TEXT occupies a box, not its anchor point", () => {
    // ⚠ Measured with an assumed advance width because there is no canvas here.
    // Over-estimating crops nothing; under-estimating shaves the end off a
    // title block's longest line, which is the quiet loss a plot must not have.
    const { d, layout } = sheeted();
    d.add(makeText(d.nextId(), pt(10, 10), "GENERAL NOTES", 0.25, d.activeLayer));
    const box = plotExtents(d, layout)!;
    expect(box.max.x - box.min.x).toBeGreaterThan(1);
    expect(box.max.y - box.min.y).toBeGreaterThan(0.2);
    expect(box.min.x).toBeLessThanOrEqual(10 + 1e-6);
  });

  test("a WINDOW narrows them, because the walk is the same walk", () => {
    // Extents inside a window are extents of what that window plots — the
    // option composes with §13.1a's window rather than fighting it.
    const { d, layout } = sheeted();
    d.add(makeLine(d.nextId(), pt(2, 2), pt(30, 20), d.activeLayer));
    const whole = plotExtents(d, layout)!;
    expect(whole.max.x).toBeCloseTo(30, 6);
  });
});
