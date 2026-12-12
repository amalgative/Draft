import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeViewportFields, PAPER_SIZES } from "../scene/layout";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import { plotReport } from "./plotReport";

/**
 * The plot report (spec.md §13.1a, §16.7, §16.18; §14's gap 4).
 *
 * ⚠ **§16.7 AND §16.18 BOTH SAID THIS EXISTED AND IT DID NOT.** §16.7: "the plot
 * report names the viewport and says the style plotted as linework". §16.18:
 * "plots as a raster, and the difference is reported". `VPVIEW` said it when a
 * style was ASSIGNED — that half was built — while PLOT echoed only the filename
 * and the paper size. **A requirement met on one of its two surfaces is half
 * met**, and the half that was missing is the one at the moment of issue.
 *
 * Tested as a pure function over a `Drawing`, which is why it lives outside the
 * plotter: the PDF path cannot be exercised headlessly and this must be.
 */

function sheet(paperKey = "ARCH-D") {
  const drawing = new Drawing("d1", "Drawing1");
  const layout = drawing.addLayout("Sheet1", PAPER_SIZES[paperKey].size);
  return { drawing, layout };
}

function viewport(
  id: string,
  at: { x: number; y: number },
  extra: Partial<ViewportEntity> = {},
): ViewportEntity {
  return {
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(at, 8, 6, { target: pt(0, 0), scale: 1 }),
    ...extra,
  };
}

const all = (r: { warnings: string[]; notes: string[] }) =>
  [...r.warnings, ...r.notes].join("\n");

describe("§16.7's requirement, at the moment of issue", () => {
  it("NAMES a viewport whose shaded style will plot as linework", () => {
    // The clause that was stated in two sections and built in neither. Named
    // rather than counted, because §16.7 says "names the viewport" and a drafter
    // with six windows needs to know which one.
    const { drawing, layout } = sheet();
    layout.space.put(
      viewport("v", pt(10, 8), { view: { azimuth: 0.5, elevation: 0.5, visualStyle: "shaded" } }),
    );
    const r = plotReport(drawing, layout);
    expect(r.warnings.join("\n")).toMatch(/10\.00, 8\.00/);
    expect(r.warnings.join("\n")).toMatch(/linework/i);
  });

  it("says NOTHING about a wireframe viewport, which plots as it looks", () => {
    // The vacuity guard: without it the warning could be unconditional, and a
    // report that always warns is one nobody reads.
    const { drawing, layout } = sheet();
    layout.space.put(viewport("v", pt(10, 8)));
    expect(plotReport(drawing, layout).warnings).toEqual([]);
  });

  it("says nothing about HIDDEN either — §16.7 groups it with wireframe", () => {
    // ⚠ Not an arbitrary third case: §16.7 puts Hidden with Wireframe rather than
    // with the shaded styles BECAUSE its faces only write depth, so it is vector
    // work. A report that warned about it would contradict the section it cites.
    const { drawing, layout } = sheet();
    layout.space.put(
      viewport("v", pt(10, 8), { view: { azimuth: 0.5, elevation: 0.5, visualStyle: "hidden" } }),
    );
    expect(plotReport(drawing, layout).warnings).toEqual([]);
  });
});

describe("what else will not reach the paper", () => {
  it("warns that a viewport off the sheet will plot BLANK", () => {
    const { drawing, layout } = sheet("ANSI-A"); // 11 × 8.5
    layout.space.put(viewport("v", pt(30, 20)));
    expect(plotReport(drawing, layout).warnings.join("\n")).toMatch(/outside the paper/);
  });

  it("warns about one off the LOWER-LEFT, not only one past the width", () => {
    // ⚠ A sheet's origin is its lower-left corner, so a negative coordinate is
    // off the page just as surely as one past the width — and the fixture above
    // spills in BOTH axes at once, so either half of the check alone gives the
    // same answer. **Fifth instance of "only one of two similar axes tested" in
    // this project, and the second in two features**: PAGESETUP's spill test had
    // exactly this gap, found by exactly this mutation.
    const { drawing, layout } = sheet();
    layout.space.put(viewport("v", pt(-20, -20)));
    expect(plotReport(drawing, layout).warnings.join("\n")).toMatch(/outside the paper/);
  });

  it("warns about a viewport that is switched OFF, and names the way back", () => {
    // §9: an off viewport draws its border and no model. Deliberate when it is
    // deliberate, and an empty frame on the paper when it is not.
    const { drawing, layout } = sheet();
    layout.space.put(viewport("v", pt(10, 8), { on: false }));
    const said = plotReport(drawing, layout).warnings.join("\n");
    expect(said).toMatch(/switched off/);
    // ⚠ **This assertion has been inverted once, deliberately.** It first said the
    // message must NOT name a way back, because `on` was a field nothing could
    // change and DRIVING caught the message claiming otherwise. `MVIEW On/Off`
    // now exists, so the remedy is true and is asserted — and the gate is what
    // forced the question to be asked when the world changed under it. A remedy
    // named in a warning is a claim about the command set, and this is the claim.
    expect(said).toMatch(/MVIEW On turns them back on/);
  });

  it("NOTES a non-plottable layer rather than warning about it", () => {
    // ⚠ §7.1's flag exists precisely so a layer is drawn and not plotted, so this
    // is not a fault — but a silent one costs a reprint, because the sheet on
    // screen and the sheet on paper differ and nothing else says so.
    const { drawing, layout } = sheet();
    const layers = drawing.layers().map((l) => (l.name === "0" ? { ...l, plot: false } : l));
    drawing.setLayers(layers);
    /**
     * ⛔ **The sheet is given geometry ON A PLOTTING LAYER, and it was not
     * before.** This fixture was an EMPTY sheet, so it could not tell "no
     * warning about the layer" from "no warnings at all" — and when the blank
     * sheet warning was added on 2026-09-09 this case failed, correctly, for a
     * reason that had nothing to do with what it tests. *A fixture that cannot
     * distinguish passes for the wrong reason until something else moves.*
     */
    drawing.addLayer({ ...drawing.layers()[0]!, id: "ink", name: "Ink", plot: true });
    layout.space.put(makeLine("t", pt(0, 0), pt(10, 0), "ink"));
    const r = plotReport(drawing, layout);
    expect(r.warnings, "the non-plottable layer must not WARN").toEqual([]);
    expect(r.notes.join("\n")).toMatch(/not plottable/);
  });

  it("does not mention a layer that is BOTH frozen and non-plottable", () => {
    // ⚠ It contributes nothing either way, so naming it is noise in a list whose
    // value is that everything in it matters. The two flags are separate branches
    // and a fixture setting only one could not tell them apart.
    const { drawing, layout } = sheet();
    drawing.setLayers(
      drawing.layers().map((l) => (l.name === "0" ? { ...l, plot: false, frozen: true } : l)),
    );
    expect(plotReport(drawing, layout).notes.join("\n")).not.toMatch(/not plottable/);
  });
});

describe("the report always says which plot style table applies", () => {
  it("says so when none does", () => {
    const { drawing, layout } = sheet();
    expect(plotReport(drawing, layout).notes.join("\n")).toMatch(/plots as the drawing looks/);
  });

  it("NAMES the table when one does", () => {
    const { drawing, layout } = sheet();
    layout.plotStyleTable = "Monochrome";
    expect(plotReport(drawing, layout).notes.join("\n")).toMatch(/"Monochrome"/);
  });
});

describe("a clean sheet reports no warnings at all", () => {
  it("is silent about problems when there are none", () => {
    // ⚠ The guard that keeps the whole thing worth reading. Every warning above
    // is absent here, and the notes still say what table applies — so "no
    // warnings" is a real state rather than one nothing can reach.
    const { drawing, layout } = sheet();
    layout.space.put(viewport("v", pt(10, 8)));
    layout.space.put(makeLine("border", pt(1, 1), pt(35, 23), "0"));
    const r = plotReport(drawing, layout);
    expect(r.warnings).toEqual([]);
    expect(r.notes.length).toBeGreaterThan(0);
    expect(all(r)).toMatch(/plots as the drawing looks/);
  });
});

/**
 * ⛔⛔ **A SHEET THAT WILL COME OUT BLANK SAID NOTHING** — measured 2026-09-09
 * while sweeping the PLOT door. A layout with no entities produced zero warnings
 * and a report identical to one holding a title block.
 *
 * ⚠ Making the layout and making the viewport are two separate steps, so a sheet
 * with neither is an ordinary slip. The report already warns about the adjacent
 * cases — a window off the paper, a window switched off — and this was the one
 * that produced a blank page in silence.
 */
describe("⛔ a sheet that will plot nothing says so", () => {
  it("⛔⛔ an empty layout is warned about", () => {
    const { drawing, layout } = sheet();
    expect([...layout.space.all()].length, "the fixture is not empty").toBe(0);
    const said = plotReport(drawing, layout).warnings.join(" | ");
    expect(said, `a blank page was issued in silence: "${said}"`).toContain("blank");
  });

  /**
   * ⚠⚠ **The control that stops this firing on real sheets.** A title block and
   * nothing else is a legitimate cover sheet — warning about it would teach the
   * drafter to skip the line that matters.
   */
  it("⚠ a sheet with geometry is NOT warned about", () => {
    const { drawing, layout } = sheet();
    layout.space.put(makeLine("t", pt(0, 0), pt(10, 0), "0"));
    expect(plotReport(drawing, layout).warnings.join(" | ")).not.toContain("blank");
  });

  /** ⚠ A viewport is content even when OFF — §9 says it still draws its border. */
  it("⚠ a sheet whose only viewport is OFF is not called blank", () => {
    const { drawing, layout } = sheet();
    layout.space.put(viewport("v1", { x: 12, y: 9 }, { on: false }));
    const said = plotReport(drawing, layout).warnings.join(" | ");
    expect(said).not.toContain("blank");
    // ⚠ ...and the warning that DOES belong to that sheet still fires, so the
    // two do not trade places.
    expect(said.toLowerCase()).toContain("mview");
  });

  /**
   * ⛔ **It asks what will MARK THE PAPER, not whether the space is empty.**
   * Entities on a non-plottable layer plot nothing, and that sheet is blank for
   * a reason the unplottable-layers NOTE explains but never adds up to.
   */
  it("⛔ a sheet whose only geometry is on a non-plotting layer is blank", () => {
    const { drawing, layout } = sheet();
    drawing.addLayer({ ...drawing.layers()[0]!, id: "np", name: "NoPlot", plot: false });
    layout.space.put(makeLine("t", pt(0, 0), pt(10, 0), "np"));
    const said = plotReport(drawing, layout).warnings.join(" | ");
    expect(said, `nothing will mark the paper and only a NOTE said why: "${said}"`).toContain("blank");
  });
});
