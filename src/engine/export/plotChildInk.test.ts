import { describe, expect, it } from "vitest";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "./plotSheet";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { PAPER_SIZES } from "../scene/layout";
import { newLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * What reaches the paper from INSIDE a block, and where a construction line
 * ends (`spec.md` §5.9, §7.4, §13.1b).
 *
 * ⚠⚠ **Both defects are the same shape as every other in this seam**: the screen
 * resolves each part of a block and clips an XLINE to what is in view, the plot
 * did neither, and both halves were internally correct. Nothing compared them,
 * so nothing failed — `plotReport` did not even count the missing lines.
 */

function collecting(): { sink: PlotSink; strokes: Extract<PlotPrimitive, { kind: "stroke" }>[] } {
  const strokes: Extract<PlotPrimitive, { kind: "stroke" }>[] = [];
  return {
    strokes,
    sink: {
      draw: (p) => {
        if (p.kind === "stroke") strokes.push(p);
      },
      pushClip: () => {},
      popClip: () => {},
    },
  };
}

/** A sheet holding one block reference whose two parts differ. */
function sheetWithBlock() {
  const d = new Drawing("d1", "D");
  d.addLayer({ ...newLayer("HEAVY"), color: "#ff0000", lineweight: 0.7 });
  d.addLayer({ ...newLayer("THIN"), color: "#00ff00", lineweight: 0.09 });
  d.setBlock({
    id: "DOOR",
    name: "DOOR",
    basePoint: pt(0, 0),
    entities: [
      makeLine("leaf", pt(0, 0), pt(3, 0), "HEAVY"),
      makeLine("swing", pt(0, 0), pt(0, 3), "THIN"),
    ],
  });
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  const ref: Entity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("DOOR", pt(10, 10)),
  };
  d.addManyTo(layout.id, [ref]);
  return { d, layout };
}

const plot = (d: Drawing, layout: { id: string }) => {
  const r = collecting();
  plotSheet(d, d.layout(layout.id)!, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
  return r.strokes;
};

describe("a block's contents keep their own ink on paper (§7.4)", () => {
  it("⚠⚠ two parts on different layers plot in two colours, not one", () => {
    // The defect: `plotPrimitives` recursed with the PARENT's context, so every
    // leaf took the reference's colour. A door block plotted flat.
    const { d, layout } = sheetWithBlock();
    const colors = new Set(plot(d, layout).map((s) => s.color));
    expect(colors.has("#ff0000"), "the heavy part lost its colour").toBe(true);
    expect(colors.has("#00ff00"), "the thin part lost its colour").toBe(true);
  });

  it("⚠ and in two lineweights", () => {
    // Colour alone could pass through a plot-style path; the weight proves the
    // whole appearance was resolved per part.
    const { d, layout } = sheetWithBlock();
    const weights = new Set(plot(d, layout).map((s) => s.lineweight));
    expect(weights.has(0.7), "the heavy part lost its weight").toBe(true);
    expect(weights.has(0.09), "the thin part lost its weight").toBe(true);
  });

  it("⚠⚠ a part on a NON-PLOTTABLE layer is left off the sheet", () => {
    // `forPlot` had never reached inside a block, so a construction layer marked
    // "do not plot" plotted anyway whenever it was used in one.
    const { d, layout } = sheetWithBlock();
    d.updateLayer("THIN", { plot: false });
    const strokes = plot(d, layout);
    expect(strokes.map((s) => s.color)).toContain("#ff0000");
    expect(strokes.map((s) => s.color), "a non-plotting layer plotted").not.toContain("#00ff00");
  });
});

describe("a construction line reaches the paper (§5.9)", () => {
  it("⚠⚠ an XLINE on the sheet plots, clipped to the sheet", () => {
    // It plotted NOTHING: `plotGeometry` refuses to invent a length for an
    // infinite line, and `plotSheet` never supplied the region — while already
    // computing it twice for the page rectangle and the viewport cull.
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    const xline: Entity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      type: "xline",
      at: pt(18, 12),
      dir: pt(1, 0),
    };
    d.addManyTo(layout.id, [xline]);

    const strokes = plot(d, { id: layout.id });
    expect(strokes.length, "the construction line plotted nothing").toBe(1);
    // Clipped to the 36 × 24 sheet rather than running to infinity.
    const [a, b] = strokes[0]!.points;
    expect(Math.abs(b!.x - a!.x)).toBeCloseTo(36, 6);
    for (const p of strokes[0]!.points) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6);
      expect(p.x).toBeLessThanOrEqual(36 + 1e-6);
    }
  });
});
