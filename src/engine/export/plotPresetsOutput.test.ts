import { describe, expect, it } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { plotSheet, strokeWidthPoints, type PlotSink } from "./plotSheet";
import { plotReport } from "./plotReport";
import { Drawing } from "../scene/drawing";
import { makeLine, type Entity } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { monochromeColorTable } from "../scene/plotStyle";
import { NO_PEN_TABLE } from "../scene/plotPresets";
import { pt } from "../geometry/vec";
import { deserialize, serialize } from "../../io/amdr";
import { RestoreCommand } from "../commands/restoreCommand";
import { SavePageSetupCommand, SetDefaultPageSetupCommand } from "../commands/layoutCommands";
import { PLOT_HAIRLINE_POINTS, markDefault, type PlotSetup } from "../../ui/common/plotDialogModel";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * PLOT PRESETS and PEN TABLES, MEASURED IN THE OUTPUT (added 2026-10-06).
 *
 * ⚠⚠ **Every claim here is read back out of a PDF content stream or a walk's
 * primitives**, never out of the options that were passed in — an option the
 * writer ignores agrees perfectly with a test that reads the option.
 */

/** The page's content stream, decompressed — see `plotPdf.test.ts`'s note. */
async function content(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents() as unknown as { size(): number; get(i: number): unknown };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const stream = doc.context.lookup(contents.get(i) as never);
    const raw =
      stream instanceof PDFRawStream
        ? decodePDFRawStream(stream).decode()
        : (stream as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}

/** Every stroke colour in a content stream, as [r, g, b] in 0–1. */
const strokeColors = (s: string): number[][] =>
  [...s.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) RG/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);

/** Every line width set in a content stream, in points. */
const widths = (s: string): number[] => [...s.matchAll(/(?:^|\s)([\d.]+) w(?=\s)/g)].map((m) => Number(m[1]));

/** A 36 × 24 sheet carrying a red, a green and a blue line at three weights. */
function sheet() {
  const d = new Drawing("d", "D");
  const layout = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(layout.id);
  const line = (id: string, y: number, color: string, lineweight: number): Entity => ({
    ...makeLine(id, pt(2, y), pt(30, y), "0"),
    color,
    lineweight,
  });
  d.add(line("r", 4, "#ff0000", 0.35));
  d.add(line("g", 8, "#00ff00", 0.7));
  d.add(line("b", 12, "#0000ff", 0.18));
  return { d, layout };
}

const plot = async (d: Drawing, layout: ReturnType<typeof sheet>["layout"], o = {}) =>
  content((await plotLayoutToPdf(d, layout, o)).bytes);

describe("GREY ink — measured in the PDF", () => {
  it("every stroke is a grey (r = g = b), and the three colours stay three DIFFERENT greys", async () => {
    const { d, layout } = sheet();
    const colour = strokeColors(await plot(d, layout));
    const grey = strokeColors(await plot(d, layout, { ink: "gray" }));
    // ⚠ The control: in colour the strokes are NOT grey, so the assertion below
    // is about the ink and not about a fixture that was grey already.
    expect(colour.some(([r, g, b]) => r !== g || g !== b)).toBe(true);
    expect(grey.length).toBe(colour.length);
    for (const [r, g, b] of grey) {
      expect(r).toBeCloseTo(g!, 6);
      expect(g).toBeCloseTo(b!, 6);
    }
    // Rec. 601 luma: red 76, green 150, blue 29 (of 255).
    const levels = [...new Set(grey.map(([r]) => Math.round(r! * 255)))].sort((a, b) => a - b);
    expect(levels).toEqual([29, 76, 150]);
  });

  it("MONO plots every stroke black — the third ink, against the same fixture", async () => {
    const { d, layout } = sheet();
    const mono = strokeColors(await plot(d, layout, { ink: "mono" }));
    expect(mono.length).toBe(3);
    for (const c of mono) expect(c).toEqual([0, 0, 0]);
  });
});

describe("lineweights OFF — measured in the PDF", () => {
  it("every stroke is the hairline, whatever its weight; ON keeps the three weights", async () => {
    const { d, layout } = sheet();
    const on = widths(await plot(d, layout));
    expect(on.map((w) => Math.round(w * 1000) / 1000).sort()).toEqual(
      [0.18, 0.35, 0.7].map((mm) => Math.round(strokeWidthPoints(mm) * 1000) / 1000).sort(),
    );
    const off = widths(await plot(d, layout, { lineweights: false }));
    expect(off.length).toBe(3);
    for (const w of off) expect(w).toBeCloseTo(PLOT_HAIRLINE_POINTS, 6);
  });

  it("⚠ and a hairline is NEVER scaled, even with scale-lineweights on at half size", async () => {
    const { d, layout } = sheet();
    const off = widths(
      await plot(d, layout, {
        lineweights: false,
        scaleLineweights: true,
        outputScale: 0.5,
        paper: { width: 18, height: 12 },
      }),
    );
    for (const w of off) expect(w).toBeCloseTo(PLOT_HAIRLINE_POINTS, 6);
    // The control: ON at the same scale DOES halve.
    const on = widths(
      await plot(d, layout, { scaleLineweights: true, outputScale: 0.5, paper: { width: 18, height: 12 } }),
    );
    expect(Math.min(...on)).toBeCloseTo(strokeWidthPoints(0.18) * 0.5, 6);
  });
});

describe("a COLOUR pen table plots through the walk", () => {
  it("a red object takes ACI 1's pen; the named style it is assigned is ignored", async () => {
    const { d, layout } = sheet();
    d.addPlotStyleTable({
      kind: "color",
      name: "office.ctb",
      pens: [{ aci: 1, color: "#000000", lineweight: 1.0 }],
    });
    d.addPlotStyleTable({ name: "Named", styles: [{ name: "Faint", color: "#cccccc" }] });
    d.updateLayer("0", { plotStyle: "Faint" });
    layout.plotStyleTable = "office.ctb";
    const s = await plot(d, layout);
    const colors = strokeColors(s);
    // Red became black at 1.0 mm; green and blue untouched (no pen for them).
    expect(colors).toContainEqual([0, 0, 0]);
    expect(colors).toContainEqual([0, 1, 0]);
    expect(colors).toContainEqual([0, 0, 1]);
    expect(colors).not.toContainEqual([0.8, 0.8, 0.8]);
    expect(widths(s).map((w) => Math.round(w * 1000))).toContain(Math.round(strokeWidthPoints(1.0) * 1000));
  });

  it("the DRAWING's default table applies to a sheet that names none — and NONE on purpose stops it", async () => {
    const { d, layout } = sheet();
    d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
    d.setDefaultPlotStyleTable("mono.ctb");
    for (const c of strokeColors(await plot(d, layout))) expect(c).toEqual([0, 0, 0]);
    layout.plotStyleTable = NO_PEN_TABLE;
    expect(strokeColors(await plot(d, layout))).toContainEqual([1, 0, 0]);
  });
});

describe("MARGINS clip the plot, and the report says what was cut", () => {
  /** A recording sink: the clips, in order, and which draws happened inside them. */
  function record(d: Drawing, layout: ReturnType<typeof sheet>["layout"]) {
    const events: string[] = [];
    const clips: { x: number; y: number }[][] = [];
    const sink: PlotSink = {
      draw: (p: PlotPrimitive) => events.push(`draw:${p.kind}`),
      pushClip: (loop) => {
        clips.push(loop.map((q) => ({ x: q.x, y: q.y })));
        events.push("push");
      },
      popClip: () => events.push("pop"),
    };
    plotSheet(d, layout, sink, {});
    return { events, clips };
  }

  it("the printable rectangle is pushed FIRST and popped LAST, around every draw", () => {
    const { d, layout } = sheet();
    d.savePageSetup({
      name: "Bordered",
      paperIs: "sheet",
      scaleMode: { kind: "actual" },
      areaId: "sheet",
      monochrome: false,
      margins: { top: 1, right: 2, bottom: 0.5, left: 0.25 },
      default: true,
    });
    const { events, clips } = record(d, layout);
    expect(events[0]).toBe("push");
    expect(events[events.length - 1]).toBe("pop");
    expect(clips[0]).toEqual([
      { x: 0.25, y: 0.5 },
      { x: 34, y: 0.5 },
      { x: 34, y: 23 },
      { x: 0.25, y: 23 },
    ]);
    // ⚠ The control: no margins, no clip at all.
    d.setPageSetups([]);
    expect(record(d, layout).events.includes("push")).toBe(false);
  });

  it("the PDF carries the clip path — a rectangle at the border, in points", async () => {
    const { d, layout } = sheet();
    const s = await plot(d, layout, { margins: { top: 1, right: 1, bottom: 1, left: 1 } });
    // 1 in = 72 pt: the clip runs from (72, 72) to (35 × 72, 23 × 72).
    expect(s).toMatch(/72 72 m/);
    expect(s).toMatch(/2520 1656 l/);
    expect(s).toMatch(/W\s+n/);
  });

  it("the report COUNTS what crosses the border, and says nothing when nothing does", () => {
    const { d, layout } = sheet();
    const base: PlotSetup = {
      name: "Bordered",
      paperIs: "sheet",
      scaleMode: { kind: "actual" },
      areaId: "sheet",
      monochrome: false,
      default: true,
    };
    d.savePageSetup({ ...base, margins: { top: 1, right: 1, bottom: 1, left: 1 } });
    expect(plotReport(d, layout).warnings.join(" ")).not.toMatch(/margins/);
    // Lines run x 2..30: a left margin of 3 cuts all three.
    d.savePageSetup({ ...base, margins: { top: 1, right: 1, bottom: 1, left: 3 } });
    expect(plotReport(d, layout).warnings.join(" ")).toMatch(/3 objects reach past this sheet's margins/);
  });
});

describe("presets survive SAVE → OPEN and the version log", () => {
  const FULL: PlotSetup = {
    name: "Issue",
    paperIs: "plot",
    paperName: "ARCH-C",
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    monochrome: true,
    ink: "gray",
    lineweights: false,
    printer: "Studio",
    copies: 2,
    tray: "Tray2",
    margins: { top: 0.5, right: 0.5, bottom: 0.75, left: 1 },
    penTable: "office.ctb",
    default: true,
  };

  it("every new field, the default flag, the colour table and the default pen table round-trip", () => {
    const { d } = sheet();
    d.addPlotStyleTable({ kind: "color", name: "office.ctb", description: "x", pens: [{ aci: 3, lineweight: 0.5 }] });
    d.setDefaultPlotStyleTable("office.ctb");
    d.savePageSetup(FULL);
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2").drawing;
    expect(back.pageSetups()).toEqual([FULL]);
    expect(back.defaultPageSetup()?.name).toBe("Issue");
    expect(back.plotStyleTable("office.ctb")).toEqual({
      kind: "color",
      name: "office.ctb",
      description: "x",
      pens: [{ aci: 3, lineweight: 0.5 }],
    });
    expect(back.defaultPlotStyleTable).toBe("office.ctb");
  });

  it("⚠ the file writes `monochrome` from the INK, whatever the record held", () => {
    const { d } = sheet();
    d.savePageSetup({ ...FULL, monochrome: false });
    const dto = JSON.parse(JSON.stringify(serialize(d))) as { pageSetups: { monochrome: boolean }[] };
    expect(dto.pageSetups[0]!.monochrome).toBe(true);
  });

  it("a restore through the log carries every new field and puts the DEFAULT back where it was", () => {
    const d = new Drawing("d", "D");
    const save = new SavePageSetupCommand(d, FULL);
    save.do();
    const { after } = save.versionDelta().tables!;
    const fresh = new Drawing("e", "E");
    new RestoreCommand(fresh, { before: [], after: [] }, { before: [], after }, "x").do();
    expect(fresh.pageSetups()).toEqual([FULL]);

    // Moving the default logs both rows; restoring BEFORE puts it back.
    d.setPageSetups(markDefault([FULL, { ...FULL, name: "Check", default: undefined }], "Issue"));
    const move = new SetDefaultPageSetupCommand(d, "Check");
    move.do();
    expect(d.defaultPageSetup()?.name).toBe("Check");
    new RestoreCommand(d, { before: [], after: [] }, { before: [], after: move.versionDelta().tables!.before }, "back").do();
    expect(d.defaultPageSetup()?.name).toBe("Issue");
    expect(d.pageSetups().filter((s) => s.default)).toHaveLength(1);
  });
});
