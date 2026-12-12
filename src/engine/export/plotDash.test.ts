import { describe, expect, it } from "vitest";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "./plotSheet";
import { Drawing } from "../scene/drawing";
import { makeLine, DEFAULT_APPEARANCE, type ViewportEntity } from "../scene/entity";
import { PAPER_SIZES, makeViewportFields } from "../scene/layout";
import { pt } from "../geometry/vec";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * A plotted linetype reads as one (`spec.md` §7.2).
 *
 * ⚠⚠ **`Dashed`, `Hidden` and `Dot` PLOTTED SOLID and nothing failed**, because
 * `dashArrayFor`'s degenerate guard compared against the literal 1 — one screen
 * PIXEL on the monitor, one DRAWING UNIT on paper, since the plot passes
 * `pixelsPerUnit: 1` and scales to the sheet further down. Those three patterns
 * total 0.75, 0.375 and 0.26, so every one of them fell through it.
 *
 * ⚠ **This is `PLOT_CURVE_TOLERANCE_POINTS`'s bug on the other argument of the
 * same call**, which is why these tests are written to mirror
 * `plotCurveTolerance.test.ts`: a threshold about what an eye can see must be a
 * physical length, and the unit somebody chose months ago must not decide it.
 */

/** A sink that keeps the strokes, so their dashes can be read. */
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

/** One dashed line on a sheet, in whatever units the caller means. */
function dashedLine(paper: { width: number; height: number }, length: number, linetype: string) {
  const d = new Drawing("d1", "D");
  d.updateLayer(d.activeLayer, { linetype });
  d.add(makeLine(d.nextId(), pt(0, 0), pt(length, 0), d.activeLayer));
  const layout = d.addLayout("Sheet 1", paper);
  d.setActiveSpace(layout.id);
  const vp: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(paper.width / 2, paper.height / 2), paper.width * 0.8, paper.height * 0.8, {
      target: pt(length / 2, 0),
      scale: 1 / 8,
    }),
  };
  d.add(vp);
  return { d, layout };
}

/** The dash array of the longest stroke — the line, on a sheet holding nothing else. */
const dashesOfLine = (strokes: Extract<PlotPrimitive, { kind: "stroke" }>[]): number[] =>
  strokes.reduce(
    (a, b) => (b.points.length >= a.points.length ? b : a),
    strokes[0] ?? { points: [], dashes: [] as number[] },
  ).dashes ?? [];

describe("a dashed layer plots dashed", () => {
  it("⚠⚠ Hidden does not plot SOLID at LTSCALE 1", () => {
    // The defect exactly: `Hidden` is [0.25, -0.125], totalling 0.375, and the
    // guard read that as "under one, so invisible" while it is 0.375 INCHES.
    const { d, layout } = dashedLine(PAPER_SIZES["ARCH-D"].size, 200, "Hidden");
    const r = collecting();
    plotSheet(d, layout, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(dashesOfLine(r.strokes).length, "Hidden plotted as a solid line").toBeGreaterThan(0);
  });

  it("⚠ and neither do Dashed or Dot", () => {
    for (const lt of ["Dashed", "Dot"]) {
      const { d, layout } = dashedLine(PAPER_SIZES["ARCH-D"].size, 200, lt);
      const r = collecting();
      plotSheet(d, layout, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
      expect(dashesOfLine(r.strokes).length, `${lt} plotted as a solid line`).toBeGreaterThan(0);
    }
  });

  it("⚠⚠ the THRESHOLD is physical — an inch sheet and a mm sheet judge alike", () => {
    /**
     * `plotCurveTolerance`'s property, for the other threshold — but stated
     * correctly, and the first attempt at it was wrong in a way worth keeping.
     *
     * ⚠ **A pattern is defined in DRAWING units, so it is not the same physical
     * size in the two systems**: `Hidden` totals 0.375, which is 0.375 INCHES in
     * an inch drawing and 0.375 MILLIMETRES in a metric one — a 25.4× difference
     * that is real, and is the whole reason LTSCALE exists. Asserting the two
     * plot identically at LTSCALE 1 asserts something false.
     *
     * What must hold is that the GUARD does not care which unit was chosen. So
     * the metric drawing is given the LTSCALE that makes its pattern the same
     * PHYSICAL size, and then the two must agree exactly.
     */
    const inches = dashedLine(PAPER_SIZES["ARCH-D"].size, 200, "Hidden");
    const mm = dashedLine({ width: 36 * 25.4, height: 24 * 25.4 }, 200 * 25.4, "Hidden");
    mm.d.ltscale = 25.4;

    const a = collecting();
    const b = collecting();
    plotSheet(inches.d, inches.layout, a.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    plotSheet(mm.d, mm.layout, b.sink, { pointsPerPaperUnit: POINTS_PER_INCH / 25.4 });

    const inchDashes = dashesOfLine(a.strokes);
    const mmDashes = dashesOfLine(b.strokes);
    expect(inchDashes.length, "the inch sheet plotted solid").toBeGreaterThan(0);
    expect(mmDashes.length, "the millimetre sheet plotted solid").toBeGreaterThan(0);
    expect(mmDashes.length).toBe(inchDashes.length);
    // Paper lengths, so the mm numbers are 25.4× the inch ones.
    for (let i = 0; i < inchDashes.length; i++) {
      expect(mmDashes[i]! / 25.4).toBeCloseTo(inchDashes[i]!, 6);
    }
  });

  it("⚠ still falls back to solid when the pattern really is too small to read", () => {
    // The guard must not simply be deleted — a pattern under a point on the
    // paper is a smudge, and §7.2 prefers an honest solid line to a blank one.
    // A 1:8 viewport with a pattern scaled down a thousandfold gets there.
    const { d, layout } = dashedLine(PAPER_SIZES["ARCH-D"].size, 200, "Hidden");
    d.ltscale = 0.001;
    const r = collecting();
    plotSheet(d, layout, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(dashesOfLine(r.strokes)).toEqual([]);
  });
});

describe("a viewport is only plotted if it would be SEEN", () => {
  it("⚠⚠ a window on a layer that is off does not plot its model", () => {
    // The screen never reaches it; this loop asked only `e.on`. A drafter who
    // turns off the layer holding a draft window sees a clean sheet and plotted
    // one with the whole model view on it.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer));
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.addLayer({ ...d.layer(d.activeLayer)!, id: "VPORTS", name: "VPORTS" });
    const vp: ViewportEntity = {
      id: d.nextId(),
      layerId: "VPORTS",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(18, 12), 20, 10, { target: pt(50, 0), scale: 1 / 8 }),
    };
    d.add(vp);

    const on = collecting();
    plotSheet(d, layout, on.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(on.strokes.length, "nothing plotted with the layer ON").toBeGreaterThan(0);

    d.updateLayer("VPORTS", { on: false });
    const off = collecting();
    plotSheet(d, layout, off.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(off.strokes.length, "the hidden window still plotted its model").toBe(0);
  });
});

/**
 * §7.2's PLINEGEN, on paper.
 *
 * ⚠⚠ **It was screen-only, and the two SINKS then contradicted each other**: the
 * PDF issued one `drawLine` per segment, restarting the dash phase at every
 * vertex, while the preview canvas stroked the whole run as one path and never
 * restarted. One of them disagreed with the monitor whatever the drawing said,
 * and **the preview and the PDF could never both be right** — the one thing
 * `plotSheet`'s own header says a preview must not do.
 *
 * The WALK decides it now, exactly as the screen does: with PLINEGEN off a
 * dashed polyline is handed down one stroke per span, so every renderer restarts
 * because each span is a separate path by construction.
 */
describe("PLINEGEN reaches the paper", () => {
  const dashedPolyline = () => {
    const d = new Drawing("d1", "D");
    d.updateLayer(d.activeLayer, { linetype: "Dashed" });
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.addManyTo(layout.id, [
      {
        id: d.nextId(),
        layerId: d.activeLayer,
        ...DEFAULT_APPEARANCE,
        type: "polyline",
        vertices: [
          { x: 2, y: 2, bulge: 0 },
          { x: 20, y: 2, bulge: 0 },
          { x: 20, y: 16, bulge: 0 },
        ],
        closed: false,
      } as never,
    ]);
    return { d, layout };
  };

  const strokeCount = (continuous: boolean) => {
    const { d, layout } = dashedPolyline();
    const r = collecting();
    plotSheet(d, d.layout(layout.id)!, r.sink, {
      pointsPerPaperUnit: POINTS_PER_INCH,
      continuousPolylinePattern: continuous,
    });
    return r.strokes.length;
  };

  it("⚠⚠ OFF hands down one stroke per span, so every renderer restarts", () => {
    // Two spans, so two strokes — and the pattern begins afresh in each.
    expect(strokeCount(false)).toBe(2);
  });

  it("⚠ ON hands down one stroke, so the pattern runs across the vertex", () => {
    expect(strokeCount(true)).toBe(1);
  });

  it("⚠ and the default is OFF, matching what an untouched drafter sees", () => {
    const { d, layout } = dashedPolyline();
    const r = collecting();
    plotSheet(d, d.layout(layout.id)!, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(r.strokes.length).toBe(2);
  });
});
