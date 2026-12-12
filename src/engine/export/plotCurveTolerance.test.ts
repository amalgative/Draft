import { describe, expect, test } from "vitest";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "./plotSheet";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeCircle, type ViewportEntity } from "../scene/entity";
import { PAPER_SIZES, makeViewportFields } from "../scene/layout";
import { viewportViewOf } from "../render/viewportProjection";
import { pt, type Point } from "../geometry/vec";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * How smooth a plotted curve is (spec.md §13.1a).
 *
 * ⚠ **This was a DEFECT, found by looking at §14 gap 4's preview.** The
 * tolerance was a quarter of a PAPER UNIT of sagitta, so a circle plotted from
 * an inch drawing came out a visible dodecagon and the same circle from a
 * millimetre drawing came out smooth. **A plot must not be finer or coarser
 * because of the unit somebody set months ago**, and nothing in the suite could
 * have noticed: every assertion about a plot was about which entities reached
 * the page, never about the shape of one.
 */

/** A sink that keeps the strokes, so a curve can be counted. */
function collecting(): { sink: PlotSink; strokes: Point[][] } {
  const strokes: Point[][] = [];
  return {
    strokes,
    sink: {
      draw: (p: PlotPrimitive) => {
        if (p.kind === "stroke") strokes.push(p.points);
      },
      pushClip: () => {},
      popClip: () => {},
    },
  };
}

/**
 * A sheet with one circle in one viewport, in whatever units the caller means.
 *
 * ⚠ The PAPER and the MODEL are both given in those units, because that is what
 * changing the base unit actually means — a 36-inch sheet is a 914-mm one, and
 * a plot of the same building differs only in the numbers.
 */
function circleOnASheet(paper: { width: number; height: number }, radius: number) {
  const d = new Drawing("d1", "D");
  d.add(makeCircle(d.nextId(), pt(0, 0), radius, d.activeLayer));
  const layout = d.addLayout("Sheet 1", paper);
  d.setActiveSpace(layout.id);
  const vp: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(
      pt(paper.width / 2, paper.height / 2),
      paper.width * 0.8,
      paper.height * 0.8,
      // 1:8, so the circle is drawn well inside the window in both systems.
      { target: pt(0, 0), scale: 1 / 8 },
    ),
  };
  d.add(vp);
  return { d, layout };
}

/** How many segments the circle came back as. */
function circleSegments(strokes: Point[][]): number {
  // The longest stroke is the circle; the sheet has nothing else on it.
  const longest = strokes.reduce((a, b) => (b.length > a.length ? b : a), [] as Point[]);
  return longest.length - 1;
}

describe("a plotted curve is smooth by a PHYSICAL measure", () => {
  test("an inch sheet and a millimetre sheet facet the same drawing equally", () => {
    // The same building on the same physical paper, described in two unit
    // systems: 36 × 24 inches is 914.4 × 609.6 mm, and a 50-inch radius is a
    // 1270-mm one.
    const inches = circleOnASheet(PAPER_SIZES["ARCH-D"].size, 50);
    const mm = circleOnASheet({ width: 36 * 25.4, height: 24 * 25.4 }, 50 * 25.4);

    const a = collecting();
    plotSheet(inches.d, inches.layout, a.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    const b = collecting();
    plotSheet(mm.d, mm.layout, b.sink, { pointsPerPaperUnit: POINTS_PER_INCH / 25.4 });

    const segmentsInches = circleSegments(a.strokes);
    const segmentsMm = circleSegments(b.strokes);

    // ⚠ The vacuity guard, and it is the assertion that would have failed
    // before the fix: an inch sheet used to come back with about a dozen
    // segments, which is a polygon a drafter can count the sides of.
    expect(segmentsInches).toBeGreaterThan(40);
    expect(segmentsInches).toBe(segmentsMm);
  });

  test("a curve plotted LARGER gets more segments", () => {
    // The property the old formula did have and this must keep: tolerance is a
    // distance on the paper, so the same circle at 1:1 is finer than at 1:8.
    const { d, layout } = circleOnASheet(PAPER_SIZES["ARCH-D"].size, 50);
    const vp = [...layout.space.all()].find((e): e is ViewportEntity => e.type === "viewport")!;

    const coarse = collecting();
    plotSheet(d, layout, coarse.sink, { pointsPerPaperUnit: POINTS_PER_INCH });

    d.replace({ ...vp, scale: 1 / 4 });
    const fine = collecting();
    plotSheet(d, layout, fine.sink, { pointsPerPaperUnit: POINTS_PER_INCH });

    expect(circleSegments(fine.strokes)).toBeGreaterThan(circleSegments(coarse.strokes));
  });

  test("a DIRECTED window's projected linework is as smooth as the plan's", () => {
    // ⚠ §9's directed viewport plots through `viewportLinework`, which is a
    // SECOND call with its own tolerance argument — so a fix applied to the flat
    // path alone would leave an elevation faceted beside a smooth plan on the
    // same sheet, which is exactly the sort of difference nobody attributes to
    // a tolerance.
    const { d, layout } = circleOnASheet(PAPER_SIZES["ARCH-D"].size, 50);
    const vp = [...layout.space.all()].find((e): e is ViewportEntity => e.type === "viewport")!;
    // A front elevation: the circle is edge-on to it, so it projects to a line —
    // an OBLIQUE direction keeps it a curve, which is what is being measured.
    d.replace({
      ...vp,
      view: viewportViewOf((30 * Math.PI) / 180, (20 * Math.PI) / 180),
    });

    const r = collecting();
    plotSheet(d, layout, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(circleSegments(r.strokes)).toBeGreaterThan(40);

    // ⚠ And the tolerance CONVERTS through the window, which "it is smooth"
    // cannot see: an unconverted paper tolerance is smaller than the right one,
    // so it comes out smooth as well — and emits several times the segments to
    // do it. Plotting the same window larger is what tells the two apart.
    const directed = [...layout.space.all()].find(
      (e): e is ViewportEntity => e.type === "viewport",
    )!;
    d.replace({ ...directed, scale: 1 / 2 });
    const larger = collecting();
    plotSheet(d, layout, larger.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(circleSegments(larger.strokes)).toBeGreaterThan(circleSegments(r.strokes));
  });

  test("the sheet's own geometry is tessellated too, at 1:1", () => {
    // Paper-space curves go through a different call with a different length
    // scale, and a fix applied to one path only would leave a title block's
    // radiused corners faceted while the plan through the window was smooth.
    const d = new Drawing("d2", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeCircle(d.nextId(), pt(18, 12), 6, d.activeLayer));

    const r = collecting();
    plotSheet(d, layout, r.sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    expect(circleSegments(r.strokes)).toBeGreaterThan(40);
  });
});
