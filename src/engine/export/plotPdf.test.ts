import { describe, expect, test } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf, pageSizePoints } from "./plotPdf";
import { deviceInk } from "./pdfDeviceInk";

/**
 * The BYTES, for the assertions that are about the file rather than about what
 * the sheet could not carry. `plotLayoutToPdf` reports its degradations the way
 * `exportDxf` does, and most of this suite predates there being any.
 */
const plotBytes = async (...args: Parameters<typeof plotLayoutToPdf>): Promise<Uint8Array> =>
  (await plotLayoutToPdf(...args)).bytes;

/**
 * The page's CONTENT STREAM — what was actually DRAWN, decompressed.
 *
 * ⚠⚠ **Never compare two plots by their FILE BYTES.** `PDFDocument.create()`
 * stamps `CreationDate` and `ModDate` with `new Date()`, and those live in the
 * Info dict inside a Flate-compressed object stream — so they are invisible to a
 * grep for `D:` and they change whenever two saves straddle a second boundary.
 * Two plots of one unchanged sheet are therefore identical about 5 times in 6
 * and different the rest of the time.
 *
 * That broke a pair of tests in opposite directions, and the second is the one
 * worth remembering:
 *
 * - "the DEFAULT layer needs no table to plot black" asserted the bytes were
 *   the SAME, and failed roughly one run in six. A *varying* failure, which
 *   `NEXT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) already warns reads as a regression.
 * - "attaching a table changes the plotted bytes" asserted they DIFFER — and
 *   **that passes whether or not plot style tables do anything at all**, because
 *   the clock supplies the difference. A test that cannot fail is worse than no
 *   test, and this one guarded §13.1b.
 *
 * The content stream carries the drawing and no clock, so it answers the
 * question both tests were actually asking.
 */
async function pageContent(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const contents = page.node.Contents() as unknown as {
    size(): number;
    get(i: number): unknown;
  };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const stream = doc.context.lookup(contents.get(i) as never);
    // Content is written compressed, so it has to be decoded rather than read.
    const raw =
      stream instanceof PDFRawStream
        ? decodePDFRawStream(stream).decode()
        : (stream as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}
import { plotPrimitives } from "./plotGeometry";
import { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makeText,
  type ViewportEntity,
} from "../scene/entity";
import { PAPER_SIZES, makeViewportFields, viewportRect } from "../scene/layout";
import { makeHatchFields } from "../scene/hatch";
import { defaultDimStyles } from "../scene/dimStyle";
import { defaultTextStyles } from "../scene/textStyle";
import { defaultTableStyles } from "../scene/tableStyle";
import { pt } from "../geometry/vec";

/** A drawing with a 480×300 model plan and an ARCH-D sheet viewing it at 1:48. */
function plotted() {
  const d = new Drawing("d1", "D");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(480, 0), d.activeLayer));
  d.add(makeLine(d.nextId(), pt(0, 0), pt(0, 300), d.activeLayer));
  d.add(makeCircle(d.nextId(), pt(240, 150), 60, d.activeLayer));

  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  // A border on the sheet itself, at 1:1 in paper units.
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 1), d.activeLayer));

  const vp: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(18, 12), 12, 8, { target: pt(240, 150), scale: 1 / 48 }),
  };
  d.add(vp);
  return { d, layout, vp };
}

const ctx = () => ({
  color: "#000000",
  lineweight: 0.25,
  dashes: [],
  blocks: () => undefined,
  dimStyle: () => defaultDimStyles()[0],
  textStyle: () => defaultTextStyles()[0],
  tableStyle: () => defaultTableStyles()[0],
  formatMeasurement: (v: number) => String(v),
  tolerance: 0.25,
});

describe("the unit chain (plan.md Phase 3.2)", () => {
  test("the page is the sheet size in POINTS, at 72 to the inch", () => {
    // The only thing a plot is for is measuring correctly against a scale rule,
    // and that starts with the page being physically the right size.
    const { layout } = plotted();
    expect(pageSizePoints(layout)).toEqual({ width: 36 * 72, height: 24 * 72 });
  });

  test("a metric sheet plots at the metric points-per-unit", () => {
    const { layout } = plotted();
    const mm = 72 / 25.4;
    expect(pageSizePoints(layout, mm).width).toBeCloseTo(36 * mm);
  });

  test("the produced bytes are a real PDF of the right page size", async () => {
    const { d, layout } = plotted();
    const bytes = await plotBytes(d, layout);
    expect(bytes.length).toBeGreaterThan(0);

    // Re-opened rather than merely non-empty: a plot that produces bytes no
    // reader accepts is worse than one that fails outright.
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBeCloseTo(36 * 72, 3);
    expect(page.getHeight()).toBeCloseTo(24 * 72, 3);
  });

  test("plotting an EMPTY layout still produces a valid sheet", async () => {
    // A blank sheet is a legitimate thing to plot — a title block being added
    // later, say — and failing on it would be a surprise at the worst moment.
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Empty", PAPER_SIZES["ANSI-A"].size);
    const doc = await PDFDocument.load(await plotBytes(d, layout));
    expect(doc.getPageCount()).toBe(1);
  });
});

describe("what reaches the page", () => {
  test("model geometry AND sheet geometry both plot", async () => {
    // Two coordinate systems on one page: the border at 1:1 and the plan at
    // 1:48. A plot that drops either is silently missing half the sheet.
    const { d, layout } = plotted();
    const withBoth = (await plotBytes(d, layout)).length;

    const bare = new Drawing("d2", "D");
    const empty = bare.addLayout("Empty", PAPER_SIZES["ARCH-D"].size);
    const blank = (await plotBytes(bare, empty)).length;

    expect(withBoth).toBeGreaterThan(blank);
  });

  test("a viewport that is OFF contributes nothing", async () => {
    const { d, layout, vp } = plotted();
    const on = (await plotBytes(d, layout)).length;

    d.replace({ ...vp, on: false });
    const off = (await plotBytes(d, layout)).length;
    expect(off).toBeLessThan(on);
  });

  test("a frozen layer is not plotted", async () => {
    const { d, layout } = plotted();
    const before = (await plotBytes(d, layout)).length;
    d.updateLayer("0", { frozen: true });
    const after = (await plotBytes(d, layout)).length;
    expect(after).toBeLessThan(before);
  });

  test("a NON-PLOTTABLE layer is not plotted", async () => {
    // spec.md §7.1 has had a `plot` flag since layers landed, and the layers
    // panel has shown a printer toggle for it — but nothing in the plot path
    // ever read it, so switching it off changed nothing. Caught while
    // specifying §13.1b, which turns on the interaction being real.
    const { d, layout } = plotted();
    const before = (await plotBytes(d, layout)).length;
    d.updateLayer("0", { plot: false });
    const after = (await plotBytes(d, layout)).length;
    expect(after).toBeLessThan(before);
  });

  test("a non-plottable layer stays VISIBLE on screen", async () => {
    // The distinction the flag exists for: unlike Off and Frozen, a
    // non-plottable layer still draws. If this ever fails, `plot` has been
    // conflated with visibility and construction geometry has vanished.
    const { d } = plotted();
    d.updateLayer("0", { plot: false });
    const layer = d.layer("0")!;
    expect(layer.on).toBe(true);
    expect(d.visible([...d.all()][0])).toBe(true);
  });
});

describe("plot styles (spec.md §13.1b)", () => {
  test("a layout with no table plots exactly as the drawing looks", async () => {
    const { d, layout } = plotted();
    expect(layout.plotStyleTable).toBeUndefined();
    const bytes = await plotBytes(d, layout);
    expect(bytes.length).toBeGreaterThan(0);
  });

  test("Monochrome is seeded, so the feature is reachable without a table editor", () => {
    const { d } = plotted();
    expect(d.plotStyleTableNames()).toContain("Monochrome");
  });

  test("attaching a table changes the plotted bytes", async () => {
    const { d, layout } = plotted();
    // ⚠⚠ **A COLOURED layer, and the reason is the defect §7.1 just fixed.**
    // This was written against the default layer, whose colour was the literal
    // `#d8dce3` — so "Monochrome turns it black" was a real change to the
    // stream. **The default layer now resolves to BLACK on paper already**, so
    // through Monochrome it is black either way and the bytes are identical.
    //
    // The old assertion was not wrong; its FIXTURE was standing on the bug. A
    // plot-style table converts colours, so testing one needs a colour — and
    // relying on the default layer being slightly-off-black is what let this
    // pass while the drawing plotted nearly invisible.
    d.addLayer({ ...d.layer(d.activeLayer)!, id: "Red", name: "Red", color: "#cc0000" });
    d.add(makeLine(d.nextId(), pt(2, 2), pt(30, 2), "Red"));

    // ⚠⚠ The CONTENT, not the file. Comparing file bytes made this assertion
    // unfailable — the Info dict's timestamp differs between two saves a second
    // apart, so "the bytes changed" was true no matter what the table did. See
    // `pageContent`.
    const asDrawn = await pageContent(await plotBytes(d, layout));
    layout.plotStyleTable = "Monochrome";
    const mono = await pageContent(await plotBytes(d, layout));
    expect(mono).not.toBe(asDrawn);
    // And it changed for the RIGHT reason: the red is gone from the ink.
    expect(asDrawn).toMatch(/0\.8 0 0 RG/);
    expect(mono).not.toMatch(/0\.8 0 0 RG/);
  });

  test("⚠ the DEFAULT layer needs no table to plot black", async () => {
    // The other half, stated so the change above is not read as a workaround.
    // §7.1's `BY_BACKGROUND` is what a drafter who never opened the colour
    // picker meant: legible on the dark canvas, and BLACK on the paper. Before
    // it, the default layer plotted `#d8dce3` — pale grey on white, in the PDF.
    const { d, layout } = plotted();
    const asDrawn = await pageContent(await plotBytes(d, layout));
    layout.plotStyleTable = "Monochrome";
    const mono = await pageContent(await plotBytes(d, layout));
    expect(mono, "Monochrome should be a no-op on a drawing that is already black").toBe(asDrawn);
  });

  test("a table naming a style that suppresses plotting drops that layer", async () => {
    const { d, layout } = plotted();
    d.addPlotStyleTable({
      name: "Suppress",
      styles: [{ name: "Off", plot: false }],
    });
    d.updateLayer("0", { plotStyle: "Off" });
    const before = (await plotBytes(d, layout)).length;
    layout.plotStyleTable = "Suppress";
    const after = (await plotBytes(d, layout)).length;
    expect(after).toBeLessThan(before);
  });

  test("a layer's non-plottability beats a style that would plot it", async () => {
    // Structure beats presentation (§13.1b). A style cannot resurrect a layer
    // the user marked non-plottable.
    const { d, layout } = plotted();
    d.addPlotStyleTable({ name: "All", default: { name: "Plot", plot: true }, styles: [] });
    layout.plotStyleTable = "All";
    const plotting = (await plotBytes(d, layout)).length;
    d.updateLayer("0", { plot: false });
    const suppressed = (await plotBytes(d, layout)).length;
    expect(suppressed).toBeLessThan(plotting);
  });

  /**
   * §13.1b's PER-ENTITY assignment, on the PLOT — the only surface it exists for.
   *
   * ⚠ Everything else about this feature was already true before the field
   * existed: `effectivePlotStyle` took an entity style name and a test asserted
   * it won over the layer's. What was missing was the ONE CALL SITE that passes
   * it. So the assertions that matter are these — that the sheet comes out
   * different, and that the two older rules still beat it.
   */
  test("an ENTITY's style overrides its layer's, on the sheet", async () => {
    const { d, layout } = plotted();
    d.addPlotStyleTable({
      name: "Issue",
      default: { name: "Default" },
      styles: [{ name: "Off", plot: false }],
    });
    layout.plotStyleTable = "Issue";
    const before = (await plotBytes(d, layout)).length;

    // Sever ONE object from its layer's (absent) assignment.
    const first = [...d.all()][0];
    d.replace({ ...first, plotStyle: "Off" });
    const after = (await plotBytes(d, layout)).length;
    expect(after).toBeLessThan(before);
  });

  test("an entity naming a style the table LACKS falls back, rather than vanishing", async () => {
    // The same drawing legitimately issues through more than one table, so a
    // name one table has and another does not must defer to the layer — which is
    // how `findPlotStyle` already treats a LAYER's unknown name.
    const { d, layout } = plotted();
    d.addPlotStyleTable({ name: "Issue", default: { name: "Default" }, styles: [] });
    layout.plotStyleTable = "Issue";
    // ⚠⚠ The CONTENT STREAM, not the file bytes — this test asserts the two
    // plots are the SAME, and that is the one comparison this file's header
    // forbids on bytes: `CreationDate` lives Flate-compressed in the Info dict,
    // so the file LENGTH changes whenever two saves straddle a second boundary.
    // It failed roughly one full-suite run in six, exactly as that header
    // predicts. Two sibling tests were converted when the trap was found and
    // this one, written the same way, was missed.
    const plain = await pageContent(await plotBytes(d, layout));

    const first = [...d.all()][0];
    d.replace({ ...first, plotStyle: "NoSuchStyle" });
    expect(await pageContent(await plotBytes(d, layout))).toBe(plain);
  });

  test("a NON-PLOTTABLE layer still beats an entity's own style", async () => {
    // Structure beats presentation (§13.1b), asserted from the entity side now
    // that an entity can carry one: a style must not resurrect geometry a
    // drafter marked non-plottable.
    const { d, layout } = plotted();
    d.addPlotStyleTable({
      name: "All",
      default: { name: "Plot", plot: true },
      styles: [{ name: "Loud", lineweight: 2 }],
    });
    layout.plotStyleTable = "All";
    const first = [...d.all()][0];
    d.replace({ ...first, plotStyle: "Loud" });
    const plotting = (await plotBytes(d, layout)).length;
    d.updateLayer("0", { plot: false });
    expect((await plotBytes(d, layout)).length).toBeLessThan(plotting);
  });

  test("a layout naming a table that does not exist plots as the drawing looks", async () => {
    // Deliberately NOT a StyleTable fallback: substituting some other table
    // would silently change every colour on the sheet.
    const { d, layout } = plotted();
    // ⚠ The CONTENT stream, not the file length: this compared file bytes and
    // failed a gate on 2026-09-24 (1610 vs 1609) when the two plots' creation
    // dates straddled a second — the hazard this file's header warns about.
    const asDrawn = await pageContent(await plotBytes(d, layout));
    layout.plotStyleTable = "NoSuchTable";
    const missing = await pageContent(await plotBytes(d, layout));
    expect(missing).toBe(asDrawn);
  });
});

describe("primitives are derived from the SAME geometry the canvas uses", () => {
  test("a circle becomes a tessellated stroke, not a special case", () => {
    // Reusing `flatten` is what stops the plot and the screen disagreeing about
    // how round a circle is.
    const c = makeCircle("c", pt(0, 0), 10, "0");
    const out = plotPrimitives(c, ctx());
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("stroke");
    if (out[0].kind === "stroke") expect(out[0].points.length).toBeGreaterThan(8);
  });

  test("finer tolerance means more facets", () => {
    const c = makeCircle("c", pt(0, 0), 10, "0");
    const coarse = plotPrimitives(c, { ...ctx(), tolerance: 2 })[0];
    const fine = plotPrimitives(c, { ...ctx(), tolerance: 0.01 })[0];
    if (coarse.kind === "stroke" && fine.kind === "stroke") {
      expect(fine.points.length).toBeGreaterThan(coarse.points.length);
    }
  });

  test("text carries its own alignment, not a pre-resolved position", () => {
    // The PDF layer measures the string with the embedded font, which the
    // engine cannot do — so alignment has to survive as intent, not as maths
    // already done with the wrong metrics.
    const t = makeText("t", pt(5, 5), "HELLO", 2, "0", { hAlign: "center" });
    const out = plotPrimitives(t, ctx());
    expect(out[0].kind).toBe("text");
    if (out[0].kind === "text") {
      expect(out[0].hAlign).toBe("center");
      expect(out[0].at).toEqual(pt(5, 5));
    }
  });

  test("⚠ a viewport contributes its FRAME, closed, and its layer decides upstream", () => {
    // ⚠⚠ **This test asserted the opposite until 2026-08-12**, under the same
    // comment the switch carried: "its frame is a screen aid. A plotted sheet
    // shows the drawing, not the window it was framed in." The decision was the
    // conventional behaviour instead — a viewport is an object on a layer, and its
    // border plots when that layer plots, which is how an office suppresses it.
    //
    // ⚠ **Nothing about plottability is decided HERE.** `plotPrimitives` has no
    // layer table; `forPlot` in `plotSheet` has already refused a non-plottable
    // layer before this is reached, and the ink in `ctx` is the layer's own.
    // `plotViewportBorder.test.ts` is where the layer half is proven.
    const vp: ViewportEntity = {
      id: "v",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(0, 0), 10, 10),
    };
    const out = plotPrimitives(vp, ctx());
    expect(out.length).toBe(1);
    expect(out[0].kind).toBe("stroke");
    if (out[0].kind === "stroke") {
      // Five points, not four: a closed ring. An open one drops a whole side.
      expect(out[0].points.length).toBe(5);
      expect(out[0].points[0]).toEqual(out[0].points[4]);
    }
  });
});

describe("monochrome plotting", () => {
  test("produces a document just as valid as a colour one", async () => {
    // Most plotting is to a black-and-white printer, and the colour a layer
    // uses on screen is rarely the ink it should use on paper.
    const { d, layout } = plotted();
    const doc = await PDFDocument.load(await plotBytes(d, layout, { ink: "mono" }));
    expect(doc.getPageCount()).toBe(1);
  });
});

describe("the model lands where the scale says it should", () => {
  /**
   * Reads the page's CONTENT STREAM, because every other assertion here can
   * pass with the geometry in the wrong place. This is the test the whole unit
   * chain exists for: a plotted sheet has to measure correctly with a scale rule.
   */
  const contentStream = pageContent;

  /**
   * §9's VPOVERRIDES, on PAPER.
   *
   * ⚠ The reason this belongs here and not only in the renderer's test: a sheet
   * that plotted the drawing's layer table while the monitor showed the
   * viewport's patched one would be wrong in the one way a plot must never be —
   * wrong on paper and right on screen, which nobody discovers until it is
   * printed. Both go through `lookupInViewport` for exactly that reason.
   */
  test("a layer frozen in the VIEWPORT does not reach the paper", async () => {
    const { d, layout, vp } = plotted();
    // A layer the drawing shows, on a line inside the window.
    d.setLayers([
      ...d.layers(),
      { ...d.layers()[0], id: "A-GRID", name: "A-GRID", color: "#0000ff" },
    ]);
    d.setActiveSpace("model");
    d.add(makeLine(d.nextId(), pt(100, 140), pt(380, 140), "A-GRID"));
    d.setActiveSpace(layout.id);

    // Plotted while nothing is overridden — or the assertion below is vacuous.
    const before = await contentStream(await plotBytes(d, layout));
    expect(before).toContain("0 0 1 RG");

    d.replace({ ...vp, layerOverrides: { "A-GRID": { frozen: true } } });
    const after = await contentStream(await plotBytes(d, layout));
    expect(after).not.toContain("0 0 1 RG");
    // The rest of the sheet still plots, so the override removed a layer rather
    // than the viewport.
    expect(after).toContain(" m\n");
  });

  test("§9's NON-RECTANGULAR boundary clips the PAPER too", async () => {
    // The clip is pushed as content-stream operators, so it is readable: a
    // rectangular window emits four points before `W n`, and a six-point
    // boundary emits six. Asserted because a sheet clipped to the rectangle
    // while the monitor clipped to the shape is wrong in the way nobody sees
    // until it is printed.
    const { d, layout, vp } = plotted();
    const rectangular = await contentStream(await plotBytes(d, layout));
    // `h W n` — close the path, clip, discard. Each operator on its own line.
    expect(rectangular).toContain("h\nW\nn");

    const r = viewportRect(vp);
    const L = [
      pt(r.minX, r.minY), pt(r.maxX, r.minY), pt(r.maxX, (r.minY + r.maxY) / 2),
      pt((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2),
      pt((r.minX + r.maxX) / 2, r.maxY), pt(r.minX, r.maxY),
    ];
    d.replace({ ...vp, boundary: L });
    const clipped = await contentStream(await plotBytes(d, layout));

    // The path immediately before the clip operator, as points.
    const path = /((?:-?[\d.]+ -?[\d.]+ [ml]\n)+)h\nW\nn/.exec(clipped);
    expect(path, "no clip path found in the content stream").not.toBeNull();
    expect(path![1].trim().split("\n")).toHaveLength(6);
  });

  test("a COLOUR override reaches the paper", async () => {
    const { d, layout, vp } = plotted();
    const black = await contentStream(await plotBytes(d, layout));
    expect(black).not.toContain("1 0 0 RG");

    d.replace({ ...vp, layerOverrides: { "0": { color: "#ff0000" } } });
    const red = await contentStream(await plotBytes(d, layout));
    expect(red).toContain("1 0 0 RG");
    // ⚠ And NOT everything is red. The sheet's own border is on the same layer
    // "0", so a patch applied to the paper pass as well would repaint the title
    // block — asserted as "some stroke colour is not the override" rather than
    // against the layer's exact colour, which is a fact about `defaultLayers`
    // that this test has no business restating.
    const all = (red.match(/RG/g) ?? []).length;
    const reds = (red.match(/1 0 0 RG/g) ?? []).length;
    expect(reds).toBeGreaterThan(0);
    expect(all).toBeGreaterThan(reds);
  });

  test("a model point plots at paper × 72, through the viewport transform", async () => {
    const { d, layout } = plotted();
    const stream = await contentStream(await plotBytes(d, layout));

    // The model line runs (0,0) → (480,0). The viewport targets (240,150) at
    // 1:48 and is centred at paper (18,12), so:
    //   x: (0 - 240)/48 + 18 = 13 paper in → 936 pt
    //   y: (0 - 150)/48 + 12 = 8.875 paper in → 639 pt
    // and its far end at (480,0):
    //   x: (480 - 240)/48 + 18 = 23 paper in → 1656 pt
    // ⚠ ON THE PAGE, not in the file. These numbers were always the right
    // answer; reading the stream's raw coordinates is what made a mirrored sink
    // agree with them. See `pdfDeviceInk.ts`.
    const numbers = deviceInk(stream);
    const near = (x: number, y: number) =>
      numbers.some((p) => Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1);

    expect(near(936, 639), "model origin at 1:48").toBe(true);
    expect(near(1656, 639), "model far end at 1:48").toBe(true);
  });

  test("a sheet point plots at 1:1, unaffected by any viewport", async () => {
    const { d, layout } = plotted();
    const stream = await contentStream(await plotBytes(d, layout));
    // The border runs paper (1,1) → (35,1), so 72 pt → 2520 pt at y = 72 —
    // ⚠ 72 pt UP FROM THE BOTTOM of the page, which is the whole point: the
    // border is along the sheet's bottom edge and must plot along the paper's.
    const numbers = deviceInk(stream);
    const near = (x: number, y: number) =>
      numbers.some((p) => Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1);

    expect(near(72, 72), "border start at 1:1").toBe(true);
    expect(near(2520, 72), "border end at 1:1").toBe(true);
  });

  test("the viewport's window is pushed as a CLIP, not merely culled", async () => {
    // Culling to the window's bounds leaves an entity straddling the frame
    // plotting whole, spilling across the sheet — wrong in the way that looks
    // almost right.
    const { d, layout } = plotted();
    const stream = await contentStream(await plotBytes(d, layout));
    expect(stream).toMatch(/\bW\b/); // the clip operator
    expect(stream).toMatch(/\bq\b/); // pushed graphics state
    expect(stream).toMatch(/\bQ\b/); // and popped again
  });
});

describe("a solid hatch's islands are HOLES, not painted over", () => {
  /**
   * A hatched wall with an opening in it must plot with the opening open.
   * Filling each loop as its own path paints the island solid, and the result
   * reads as a completely different drawing — one solid block where there was a
   * door.
   */
  async function fillPath(): Promise<string> {
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
    d.setActiveSpace(layout.id);
    const hatch = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [
        [pt(1, 1), pt(9, 1), pt(9, 7), pt(1, 7)],
        [pt(3, 3), pt(5, 3), pt(5, 5), pt(3, 5)],
      ], { patternName: "SOLID" }),
    };
    d.add(hatch);

    return pageContent(await plotBytes(d, layout));
  }

  test("both loops are ONE path, so nonzero winding can cut the hole", async () => {
    const stream = await fillPath();
    // Two subpaths (two closepath operators) inside a single fill.
    const fills = (stream.match(/\bf\b/g) ?? []).length;
    const closes = (stream.match(/\bh\b/g) ?? []).length;
    expect(fills).toBeGreaterThanOrEqual(1);
    expect(closes).toBeGreaterThanOrEqual(2);
    // One fill for two loops — not one fill each.
    expect(closes).toBeGreaterThan(fills);
  });
});

describe("a sheet is never refused over a character it cannot carry", () => {
  /** A one-line note on an ANSI-A sheet, which is all this needs. */
  function noted(label: string) {
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ANSI-A"].size);
    d.setActiveSpace(layout.id);
    d.add(makeText(d.nextId(), pt(1, 3), label, 0.25, d.activeLayer));
    return { d, layout };
  }

  test("the ISO diameter sign plots, as the Ø a diameter dimension already uses", async () => {
    // ⚠⚠ This threw. `WinAnsi cannot encode "⌀" (0x2300)` came back from the font,
    // `PLOT` reported "Plot failed" with a code point in it, and the drafter got
    // no sheet at all — over one character in one note.
    const { d, layout } = noted("⌀ 12 THRU");
    const { bytes, degraded } = await plotLayoutToPdf(d, layout);
    expect(bytes.length).toBeGreaterThan(0);
    expect(degraded.join(" ")).toContain("⌀ → Ø");
  });

  test("a tick, a CJK label and an emoji plot as placeholders and are reported", async () => {
    const { d, layout } = noted("防火扉 ✓");
    const { bytes, degraded } = await plotLayoutToPdf(d, layout);
    expect(bytes.length).toBeGreaterThan(0);
    expect(degraded).toHaveLength(1);
    expect(degraded[0]).toContain("no equivalent");
  });

  test("a sheet that plots as drawn reports NOTHING", async () => {
    // The vacuity guard, and §13.2's rule about a warning that fires every time:
    // a plot whose report is never empty is a report nobody reads.
    const { d, layout } = noted("ROOM 204 — 45° ±0.5");
    const { degraded } = await plotLayoutToPdf(d, layout);
    expect(degraded).toEqual([]);
  });

  test("the character is substituted BEFORE it is measured", async () => {
    // ⚠ `widthOfTextAtSize` encodes too, so a text whose mask is measured from the
    // original string throws in the measurement rather than in the drawing —
    // which is where this defect actually surfaced. A masked text is the case
    // that measures, so it is the case asserted.
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ANSI-A"].size);
    d.setActiveSpace(layout.id);
    d.add(makeText(d.nextId(), pt(1, 3), "⌀ 12", 0.25, d.activeLayer, { background: true }));
    const { bytes } = await plotLayoutToPdf(d, layout);
    expect(bytes.length).toBeGreaterThan(0);
  });
});
