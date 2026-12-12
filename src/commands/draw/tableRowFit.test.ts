import { describe, expect, it } from "vitest";
import { runUnless } from "../../testing/privateFixtures";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { execFileSync } from "node:child_process";
// @ts-expect-error same
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-expect-error same
import { tmpdir } from "node:os";
// @ts-expect-error same
import { join } from "node:path";
import { fitColumns, makeTable, withCellText } from "./tableCommands";
import { Drawing } from "../../engine/scene/drawing";
import type { TableEntity } from "../../engine/scene/entity";
import { tableParts } from "../../engine/scene/tableGeometry";
import { drawEntities } from "../../engine/render/entityRenderer";
import { withCellOverride } from "../../engine/scene/tableEntity";
import { textAdvance } from "../../engine/scene/textExtent";
import { applyGripStretch } from "../../engine/geometry/gripEdit";
import { rotateEntity, translateEntity } from "../../engine/geometry/transform";
import { editableFields } from "../../engine/scene/properties";
import { deserialize, serialize } from "../../io/amdr";
import { plotLayoutToPdf } from "../../engine/export/plotPdf";
import { buildModelSheet, windowRegion } from "../../engine/export/modelPlot";
import { deviceInk, pageStream } from "../../engine/export/pdfDeviceInk";
import { LINE_SPACING } from "../../engine/scene/textStyle";
import { pt } from "../../engine/geometry/vec";
import type { Bounds } from "../../engine/viewport/camera";
import type { PlotSettings } from "../../ui/common/plotDialogModel";

/**
 * §8.12's ROW HEIGHTS by the real glyphs, for new and edited tables only
 * (decided 2026-10-07).
 *
 * A row is as tall as its wrapped text needs. That used to be ESTIMATED — 0.62
 * em a character, `ceil(widest ÷ column)` lines — and the estimate is short
 * exactly where a schedule hurts: word breaks waste the end of a line, so five
 * words that each fill a column draw FIVE lines and were sized for four, and
 * the last hung out of the bottom of its row onto the next.
 *
 * ⚠⚠ The ruling has two halves and both are tested: a NEW table (and one the
 * drafter EDITS) measures the glyphs; a table SAVED before keeps the rows it
 * was saved with when opened, so nothing in an existing drawing moves.
 */

/** The data tier's numbers, from the shipped Standard table style. */
const H = 0.18;
const MARGIN = 0.06;
const LINE = H * LINE_SPACING;

/**
 * Five words, each of which fills the column on its own: `MMMM` is 4 × 0.833 em
 * = 0.60 at 0.18, two with a space are 1.25, and the column's inside is 0.80.
 * The glyphs draw FIVE lines; the estimate (24 chars × 0.62 em = 2.68, ÷ 0.80)
 * says four.
 */
const FIVE = "MMMM MMMM MMMM MMMM MMMM";
const COL = 0.8 + 2 * MARGIN;
const GLYPH_ROW = 5 * LINE + 2 * MARGIN;
const ESTIMATE_ROW = 4 * LINE + 2 * MARGIN;

/** One data cell, no title and no header, in a fresh drawing. */
function newTable(_d: Drawing): TableEntity {
  const t = makeTable("tb", pt(0, 0), 1, 1, "0", { hasTitle: false, hasHeader: false, colWidth: COL, rowHeight: 0.4 });
  return { ...t, cells: [[FIVE]] };
}

/** The same table as a build from before 2026-10-07 wrote it: no `rowFit`. */
function savedTable(d: Drawing): TableEntity {
  const { rowFit: _rowFit, ...old } = newTable(d);
  return old as TableEntity;
}

const drawnRow = (d: Drawing, id = "tb"): number => {
  const e = d.get(id) as TableEntity;
  return tableParts(e, d.tableStyleFor(e), d.textStyleOf).rowHeights[0];
};

describe("a NEW table's row holds the lines its text draws", () => {
  it("⛔ five words that each fill the column: five lines, not the estimate's four", () => {
    const d = new Drawing("d", "D");
    d.add(newTable(d));
    expect((d.get("tb") as TableEntity).rowFit).toBe("glyphs");
    expect(drawnRow(d)).toBeCloseTo(GLYPH_ROW, 9);
    // The cache the headless consumers read agrees with the walk.
    expect((d.get("tb") as TableEntity).drawnHeights).toEqual([drawnRow(d)]);
  });

  it("the TABLE command makes a table that measures its glyphs", () => {
    const t = makeTable("x", pt(0, 0), 2, 2, "0");
    expect(t.rowFit).toBe("glyphs");
  });

  it("a cell's own TEXT STYLE is what is measured — a wide style wraps sooner", () => {
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...d.textStyle("Standard"), id: "WIDE", name: "WIDE", widthFactor: 2 });
    // One `MMMM` at width factor 2 is 1.20, past the 0.80 column, so each word
    // still sits alone — but `MM MM` (0.84 at 1, 1.68 at 2) wraps only when wide.
    const t = { ...makeTable("tb", pt(0, 0), 1, 1, "0", { hasTitle: false, hasHeader: false, colWidth: 1.0, rowHeight: 0.1 }), cells: [["MM MM"]] };
    d.add(t);
    const plain = drawnRow(d);
    d.add({ ...(withCellOverride(t, 0, 0, { textStyleId: "WIDE" }) as TableEntity), id: "w" });
    expect(plain).toBeCloseTo(1 * LINE + 2 * MARGIN, 9);
    expect(drawnRow(d, "w")).toBeCloseTo(2 * LINE + 2 * MARGIN, 9);
    // ⚠ And the CACHE the headless readers use (bounds, picking, grips) was
    // measured in that style too — not only the walk the screen and paper use.
    expect((d.get("w") as TableEntity).drawnHeights).toEqual([drawnRow(d, "w")]);
  });

  it("the SCREEN draws the row in the cell's own style — its grid's bottom line is where the walk puts it", () => {
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...d.textStyle("Standard"), id: "WIDE", name: "WIDE", widthFactor: 2 });
    const t = { ...makeTable("tb", pt(0, 0), 1, 1, "0", { hasTitle: false, hasHeader: false, colWidth: 1.0, rowHeight: 0.1 }), cells: [["MM MM"]] };
    d.add(withCellOverride(t, 0, 0, { textStyleId: "WIDE" }) as TableEntity);
    const ys: number[] = [];
    const noop = () => {};
    const at = (_x: number, y: number) => void ys.push(y);
    const ctx = new Proxy(
      { moveTo: at, lineTo: at, measureText: (s: string) => ({ width: s.length }), canvas: { width: 800, height: 600 } },
      {
        get: (o, k) =>
          k in o
            ? (o as Record<string | symbol, unknown>)[k]
            : k === "getTransform"
              ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
              : noop,
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const cam = { scale: 100, offsetX: 0, offsetY: 0 };
    drawEntities(ctx, cam, d, { minX: -1e3, minY: -1e3, maxX: 1e3, maxY: 1e3 }, {
      defaultStroke: "#000", canvasBackground: "#fff", sheet: "#fff", sheetEdge: "#000",
      sheetShadow: "#000", sheetMargin: "#000", sheetInk: "#000", grip: "#fff", gripHot: "#f00",
    } as never);
    // Screen y grows DOWN: the lowest grid line is the largest y, at row × scale.
    expect(Math.max(...ys) / cam.scale).toBeCloseTo(2 * LINE + 2 * MARGIN, 9);
  });

  it("TABLEDIT Fit sizes a column by the glyphs — a line of capitals then fits on one line", () => {
    const d = new Drawing("d", "D");
    const t = { ...makeTable("tb", pt(0, 0), 1, 1, "0", { hasTitle: false, hasHeader: false, colWidth: 0.3, rowHeight: 0.1 }), cells: [["WWWWWW"]] };
    const fitted = fitColumns(t, d.tableStyleFor(t), (text, height, id) => textAdvance(text, height, d.textStyle(id)));
    // W is 944/1000 em: six of them at 0.18, plus both margins.
    expect(fitted.colWidths[0]).toBeCloseTo(6 * 0.944 * H + 2 * MARGIN, 9);
    d.add(fitted);
    expect(drawnRow(d)).toBeCloseTo(1 * LINE + 2 * MARGIN, 9);

    // In a WIDE style the column is twice as wide — the width factor is measured.
    d.addTextStyle({ ...d.textStyle("Standard"), id: "WIDE", name: "WIDE", widthFactor: 2 });
    const wide = withCellOverride(t, 0, 0, { textStyleId: "WIDE" }) as TableEntity;
    const fittedWide = fitColumns(wide, d.tableStyleFor(wide), (text, height, id) => textAdvance(text, height, d.textStyle(id)));
    expect(fittedWide.colWidths[0]).toBeCloseTo(2 * 6 * 0.944 * H + 2 * MARGIN, 9);
  });
});

describe("a SAVED table keeps the rows it was saved with", () => {
  it("⛔ opened from a file written before the change: the estimate's four lines, unchanged", () => {
    const before = new Drawing("d", "D");
    before.add(savedTable(before));
    const rowBefore = drawnRow(before);
    expect(rowBefore).toBeCloseTo(ESTIMATE_ROW, 9);

    const { drawing: after } = deserialize(JSON.parse(JSON.stringify(serialize(before))), "reopened");
    const reopened = after.get("tb") as TableEntity;
    expect(reopened.rowFit).toBeUndefined();
    expect(drawnRow(after)).toBe(rowBefore);
    expect(reopened.drawnHeights).toEqual(before.get("tb")!.type === "table" ? (before.get("tb") as TableEntity).drawnHeights : undefined);
  });

  it("a NEW table survives the same round trip still measuring its glyphs", () => {
    const before = new Drawing("d", "D");
    before.add(newTable(before));
    const { drawing: after } = deserialize(JSON.parse(JSON.stringify(serialize(before))), "reopened");
    expect((after.get("tb") as TableEntity).rowFit).toBe("glyphs");
    expect(drawnRow(after)).toBeCloseTo(GLYPH_ROW, 9);
  });

  it("a TABLE STYLE edit, a move and a rotation are not edits of the table: its measure is kept", () => {
    const d = new Drawing("d", "D");
    d.add(savedTable(d));
    d.updateTableStyle("Standard", { name: "Standard " });
    d.replace(translateEntity(d.get("tb")!, 5, 5));
    d.replace(rotateEntity(d.get("tb")!, pt(0, 0), 0.3));
    expect((d.get("tb") as TableEntity).rowFit).toBeUndefined();
    expect(drawnRow(d)).toBeCloseTo(ESTIMATE_ROW, 9);
  });
});

describe("a table the drafter EDITS is re-measured by its glyphs", () => {
  const edits: [string, (t: TableEntity, d: Drawing) => TableEntity][] = [
    ["a cell's text (TABLEDIT / double-click)", (t) => withCellText(t, 0, 0, FIVE)],
    ["a cell override", (t) => withCellOverride(t, 0, 0, { hAlign: "right" }) as TableEntity],
    ["a column-width grip", (t) => applyGripStretch(t, 1, pt(COL, 0)) as TableEntity],
    [
      "the Properties panel's Header toggle, back and forth",
      (t) => {
        const f = editableFields(t).find((x) => x.label === "Header row")!;
        if (f.kind !== "toggle") throw new Error("not a toggle");
        return f.set(f.set(t, true)!, false) as TableEntity;
      },
    ],
  ];
  for (const [what, edit] of edits) {
    it(`⛔ ${what}`, () => {
      const d = new Drawing("d", "D");
      d.add(savedTable(d));
      expect(drawnRow(d)).toBeCloseTo(ESTIMATE_ROW, 9);
      d.replace(edit(d.get("tb") as TableEntity, d));
      expect((d.get("tb") as TableEntity).rowFit).toBe("glyphs");
      expect(drawnRow(d)).toBeCloseTo(GLYPH_ROW, 9);
    });
  }

  it("and putting the saved entity back — what Undo does — puts the saved rows back", () => {
    const d = new Drawing("d", "D");
    const old = savedTable(d);
    d.add(old);
    d.replace(withCellText(old, 0, 0, FIVE));
    d.replace(old);
    expect(drawnRow(d)).toBeCloseTo(ESTIMATE_ROW, 9);
  });
});

// ── measured in the PDF ────────────────────────────────────────────────────

const tools = ((): string | null => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return null;
  } catch {
    return "no poppler (pdftotext)";
  }
})();

const LETTER = { width: 11, height: 8.5 };
const FIT: PlotSettings = { paperIs: "plot", scaleMode: { kind: "fit" }, areaId: "sheet", monochrome: false };

/** Poppler's word boxes on page 1, in points from the TOP. */
function words(bytes: Uint8Array): { text: string; yMin: number; yMax: number }[] {
  const dir = mkdtempSync(join(tmpdir(), "amdr-rowfit-")) as string;
  try {
    const file = join(dir, "plot.pdf") as string;
    writeFileSync(file, bytes);
    execFileSync("pdftotext", ["-bbox", file, join(dir, "out.html")]);
    const html = readFileSync(join(dir, "out.html"), "utf8") as string;
    return [...html.matchAll(/<word xMin="[-\d.]+" yMin="([-\d.]+)" xMax="[-\d.]+" yMax="([-\d.]+)">([^<]*)<\/word>/g)].map(
      (m) => ({ text: m[3], yMin: +m[1], yMax: +m[2] }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The table plotted with room round it, and where poppler finds its words
 * against where its GRID's lowest line is drawn — both read out of the page.
 */
async function plotted(d: Drawing): Promise<{ words: { text: string; yMax: number }[]; gridBottom: number }> {
  const e = d.get("tb") as TableEntity;
  const height = drawnRow(d);
  const width = e.colWidths.reduce((a, b) => a + b, 0);
  const region: Bounds = { minX: -0.5, maxX: width + 0.5, minY: -height - 1, maxY: 0.5 };
  const built = buildModelSheet({
    name: "Model",
    paper: LETTER,
    tiles: [{ region: windowRegion(region), row: 0, col: 0 }],
    scale: { kind: "fit" },
    settings: FIT,
    annotationScale: d.annotationScale,
  });
  if ("problem" in built) throw new Error(built.problem.kind);
  const { bytes } = await plotLayoutToPdf(d, built.sheet);
  // `deviceInk` reads move and line operators — the grid, not the glyphs — in
  // page points Y-UP; poppler's words are Y-DOWN from the top of a 612 pt page.
  // ⚠ The model sheet's viewport CLIP is a path too, along the page's edges;
  // it is not ink, so points on the page's border are left out.
  const onBorder = (p: { x: number; y: number }) => p.x < 0.5 || p.x > 791.5 || p.y < 0.5 || p.y > 611.5;
  const ink = deviceInk(await pageStream(bytes)).filter((p) => !onBorder(p));
  const gridBottom = 612 - Math.min(...ink.map((p) => p.y));
  return { words: words(bytes), gridBottom };
}

runUnless(tools).describe("measured in the PDF: the row's bottom line is below its last line of text", () => {
  it("⚠ the instrument first: a SAVED table's fifth line hangs below its row — the defect, seen", async () => {
    const d = new Drawing("d", "D");
    d.add(savedTable(d));
    const { words: w, gridBottom } = await plotted(d);
    expect(w.map((x) => x.text)).toEqual(["MMMM", "MMMM", "MMMM", "MMMM", "MMMM"]);
    expect(Math.max(...w.map((x) => x.yMax))).toBeGreaterThan(gridBottom);
  });

  it("⛔ a cell in a WIDE text style: the PAPER sizes its row in that style too", async () => {
    // `MM MM` wraps to two lines only at width factor 2; a plot that measured
    // the row in the Standard style would draw one line's room and two lines.
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...d.textStyle("Standard"), id: "WIDE", name: "WIDE", widthFactor: 2 });
    const t = { ...makeTable("tb", pt(0, 0), 1, 1, "0", { hasTitle: false, hasHeader: false, colWidth: 1.0, rowHeight: 0.1 }), cells: [["MM MM"]] };
    d.add(withCellOverride(t, 0, 0, { textStyleId: "WIDE" }) as TableEntity);
    const { words: w, gridBottom } = await plotted(d);
    expect(w.map((x) => x.text)).toEqual(["MM", "MM"]);
    for (const x of w) expect(x.yMax).toBeLessThanOrEqual(gridBottom);
  });

  it("⛔ a NEW table's every word is inside its row", async () => {
    const d = new Drawing("d", "D");
    d.add(newTable(d));
    const { words: w, gridBottom } = await plotted(d);
    expect(w.map((x) => x.text)).toEqual(["MMMM", "MMMM", "MMMM", "MMMM", "MMMM"]);
    for (const x of w) expect(x.yMax).toBeLessThanOrEqual(gridBottom);
  });
});

