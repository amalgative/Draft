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
import { plotLayoutToPdf } from "./plotPdf";
import { plotExtents } from "./plotExtents";
import { plotReport } from "./plotReport";
import { tPlural } from "../../i18n/t";
import { buildModelSheet, modelPlotExtents, windowRegion } from "./modelPlot";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, hitTest, makeLine, makeText, type Entity, type TextEntity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { makeBlockRefFields } from "../scene/block";
import { defaultTextStyles } from "../scene/textStyle";
import { pt } from "../geometry/vec";
import type { Bounds } from "../viewport/camera";
import type { PlotSettings } from "../../ui/common/plotDialogModel";

/**
 * EXTENTS INCLUDE THE TEXT AS DRAWN (found by the PM driving the built app,
 * 2026-10-07, on bb8ab063).
 *
 * `NEW`, `TEXT`, a box about 160 px wide, `ABC`, then a `LINE`. One word cannot
 * wrap, so it draws far wider than its box — and `ZOOM E` and PLOT ▸ *Extents,
 * Fit* both framed the BOX. The saved PDF had `AB` cut at the paper's right edge
 * and `C` off the page. The live preview was faithful; the extents were wrong.
 *
 * ⚠⚠ **Measured in the WRITTEN PDF, by poppler** — never by the function that
 * computed the extents. Two instruments, both independent of `textExtent.ts`:
 *
 * - **`pdftotext -bbox`** — where poppler says each WORD is, from its own font
 *   metrics. A Fit plot of the extents must hold every word inside the page:
 *   this is the PM's own check, and a word clipped by the frame still reports
 *   its whole box, so a cut shows as a box past the paper's edge.
 * - **`pdftoppm`'s raster of an UNCLIPPED plot** — the same drawing plotted
 *   through a window three times its extents, so nothing is clipped, then every
 *   inked pixel mapped back to model space: all of it must lie inside the
 *   extents. This is the one that sees rotation, oblique and the arrowheads,
 *   which a word box cannot.
 *
 * ⚠ The raster's mapping is itself proved first, on a drawing of lines alone.
 */

const LETTER = { width: 11, height: 8.5 };
const ASPECT = LETTER.width / LETTER.height;
const FIT: PlotSettings = { paperIs: "plot", scaleMode: { kind: "fit" }, areaId: "sheet", monochrome: false };
const DPI = 72;

/** Helvetica's AFM advances, per 1000 em — the published numbers, not the library's. */
const HELVETICA = { A: 667, B: 667, C: 722 };
const ABC = (HELVETICA.A + HELVETICA.B + HELVETICA.C) / 1000; // 2.056 em

const tools = ((): string | null => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    return null;
  } catch {
    return "no poppler (pdftotext / pdftoppm)";
  }
})();

interface Word {
  text: string;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

/** Run poppler over the bytes in a scratch directory. */
function withPdf<T>(bytes: Uint8Array, f: (file: string, dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "amdr-textext-")) as string;
  try {
    const file = join(dir, "plot.pdf") as string;
    writeFileSync(file, bytes);
    return f(file, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Poppler's word boxes, in points from the TOP-left, and the page size. */
function popplerWords(bytes: Uint8Array): { width: number; height: number; words: Word[] } {
  return withPdf(bytes, (file, dir) => {
    execFileSync("pdftotext", ["-bbox", file, join(dir, "out.html")]);
    const html = readFileSync(join(dir, "out.html"), "utf8") as string;
    const page = /<page width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    const words: Word[] = [];
    for (const m of html.matchAll(
      /<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([^<]*)<\/word>/g,
    )) {
      words.push({ text: m[5], xMin: +m[1], yMin: +m[2], xMax: +m[3], yMax: +m[4] });
    }
    return { width: +page[1], height: +page[2], words };
  });
}

/** Poppler's grey raster, as the inked pixels' box — or null for a blank page. */
function popplerInk(bytes: Uint8Array): { box: Bounds | null; width: number; height: number } {
  return withPdf(bytes, (file, dir) => {
    execFileSync("pdftoppm", ["-r", String(DPI), "-gray", "-singlefile", file, join(dir, "out")]);
    const buf = readFileSync(join(dir, "out.pgm")) as Uint8Array;
    // P5 header: magic, width, height, maxval, each separated by whitespace.
    let at = 0;
    const field = (): string => {
      while (/\s/.test(String.fromCharCode(buf[at]))) at++;
      let s = "";
      while (!/\s/.test(String.fromCharCode(buf[at]))) s += String.fromCharCode(buf[at++]);
      return s;
    };
    expect(field()).toBe("P5");
    const w = Number(field());
    const h = Number(field());
    field();
    at++;
    let box: Bounds | null = null;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (buf[at + y * w + x] >= 200) continue;
        box = box
          ? {
              minX: Math.min(box.minX, x),
              minY: Math.min(box.minY, y),
              maxX: Math.max(box.maxX, x + 1),
              maxY: Math.max(box.maxY, y + 1),
            }
          : { minX: x, minY: y, maxX: x + 1, maxY: y + 1 };
      }
    }
    return { box, width: w, height: h };
  });
}

/** Plot `region` (model units) to fill the letter page, with no margins. */
async function plot(d: Drawing, region: Bounds): Promise<Uint8Array> {
  const built = buildModelSheet({
    name: "Model",
    paper: LETTER,
    tiles: [{ region: windowRegion(region), row: 0, col: 0 }],
    scale: { kind: "fit" },
    settings: FIT,
    annotationScale: d.annotationScale,
  });
  if ("problem" in built) throw new Error(built.problem.kind);
  return (await plotLayoutToPdf(d, built.sheet)).bytes;
}

/** PLOT ▸ Extents, Fit — the PM's path. Every word poppler finds must be on the page. */
async function fitWordsOnPage(d: Drawing, words: string[]): Promise<void> {
  const ext = modelPlotExtents(d)!;
  const page = popplerWords(await plot(d, ext));
  // ⚠ The words are asserted PRESENT first: a word wholly off the page may not
  // be reported at all, and "every reported word is inside" would then pass on
  // a sheet that lost it.
  expect(page.words.map((w) => w.text).sort()).toEqual([...words].sort());
  const slack = 0.01; // poppler prints six decimals
  for (const w of page.words) {
    expect(w.xMin, `"${w.text}" starts left of the page`).toBeGreaterThanOrEqual(-slack);
    expect(w.yMin, `"${w.text}" rises above the page`).toBeGreaterThanOrEqual(-slack);
    expect(w.xMax, `"${w.text}" runs past the page's right edge`).toBeLessThanOrEqual(page.width + slack);
    expect(w.yMax, `"${w.text}" hangs below the page`).toBeLessThanOrEqual(page.height + slack);
  }
}

/** The window three times `ext`, at the paper's own aspect, about the same centre. */
function unclipped(ext: Bounds): Bounds {
  const cx = (ext.minX + ext.maxX) / 2;
  const cy = (ext.minY + ext.maxY) / 2;
  const W = 3 * Math.max(ext.maxX - ext.minX, (ext.maxY - ext.minY) * ASPECT);
  const H = W / ASPECT;
  return { minX: cx - W / 2, minY: cy - H / 2, maxX: cx + W / 2, maxY: cy + H / 2 };
}

/**
 * The drawing plotted UNCLIPPED — through `unclipped(ext)`, which lands exactly
 * on the page because it has the page's aspect — and its ink mapped back to
 * model space.
 */
async function inkInModel(d: Drawing, ext: Bounds): Promise<Bounds> {
  const window = unclipped(ext);
  const { box, width, height } = popplerInk(await plot(d, window));
  expect(box, "the unclipped plot is blank").not.toBeNull();
  const ux = (window.maxX - window.minX) / width;
  const uy = (window.maxY - window.minY) / height;
  return {
    minX: window.minX + box!.minX * ux,
    maxX: window.minX + box!.maxX * ux,
    minY: window.maxY - box!.maxY * uy,
    maxY: window.maxY - box!.minY * uy,
  };
}

/** Every inked pixel of the unclipped plot lies inside `ext`, to `px` pixels. */
async function inkInside(d: Drawing, ext: Bounds, px = 1.5): Promise<Bounds> {
  const ink = await inkInModel(d, ext);
  const w = unclipped(ext);
  const tol = (px * (w.maxX - w.minX)) / (LETTER.width * DPI);
  expect(ink.minX, "ink left of the extents").toBeGreaterThanOrEqual(ext.minX - tol);
  expect(ink.minY, "ink below the extents").toBeGreaterThanOrEqual(ext.minY - tol);
  expect(ink.maxX, "ink right of the extents").toBeLessThanOrEqual(ext.maxX + tol);
  expect(ink.maxY, "ink above the extents").toBeLessThanOrEqual(ext.maxY + tol);
  return ink;
}

const text = (id: string, content: string, h: number, opts: Parameters<typeof makeText>[5] = {}): Entity =>
  makeText(id, pt(0, 0), content, h, "0", opts) as Entity;

const dim = (id: string, f: ReturnType<typeof makeDimensionFields>): Entity =>
  ({ id, layerId: "0", ...DEFAULT_APPEARANCE, ...f }) as Entity;

const table = (cells: string[][], colWidths: number[]): Entity =>
  ({
    id: "tb",
    type: "table",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    styleId: "Standard",
    colWidths,
    rowHeights: cells.map(() => 0.4),
    cells,
    hasTitle: false,
    hasHeader: true,
  }) as unknown as Entity;

/** The PM's repro: `ABC` at 10 high in a 19-wide box, and a line under the box. */
function repro(): Drawing {
  const d = new Drawing("d", "D");
  d.add(text("t", "ABC", 10, { wrapWidth: 19 }));
  d.add(makeLine("l", pt(0, -2), pt(19, -2), "0"));
  return d;
}

describe("the extents of a box text are its glyphs, not its box", () => {
  it("⛔ the PM's repro: `ABC` overflowing its box is inside ZOOM Extents and the plot's extents", () => {
    const d = repro();
    const ext = d.extents()!;
    // 2.056 em of Helvetica capitals at 10 high, against a 19-wide box.
    expect(ext.maxX).toBeGreaterThanOrEqual(ABC * 10 - 1e-9);
    expect(ext.maxX).toBeLessThan(ABC * 10 + 0.5);
    // ZOOM E and PLOT ▸ Extents agree — one walks the drawing, one the model
    // space's own index, and both now ask `drawnBounds`.
    expect(modelPlotExtents(d)).toEqual(ext);
  });

  it("⛔ no phantom lines: a word that cannot wrap is ONE line, not three", () => {
    // `ceil(widest ÷ column)` called this three lines tall, so the text picked
    // and framed an empty band below itself.
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10, { wrapWidth: 8 }));
    expect(d.extents()!.minY).toBeGreaterThan(-10 * 0.3);
    expect(hitTest(d.get("t")!, pt(4, -10), 0.01)).toBe(false);
  });

  it("advances are summed UNKERNED, because the PDF's `Tj` is drawn unkerned", () => {
    // Helvetica kerns A·V by −70/1000; the page does not, so `AVAVAV` is six
    // full 667s wide on paper — and a kerned measure would shave its end.
    const d = new Drawing("d", "D");
    d.add(text("t", "AVAVAV", 10));
    expect(d.extents()!.maxX).toBeCloseTo(6 * 6.67, 9);
  });

  it("a character the standard face cannot encode measures a full em (a CJK label)", () => {
    // The PDF draws a substitute; the screen draws the real glyph, which for a
    // CJK character is a full-width em. Neither is wider than that.
    const d = new Drawing("d", "D");
    d.add(text("t", "漢字", 10));
    expect(d.extents()!.maxX).toBeCloseTo(20, 9);
  });

  it("right and centre justification overflow to the LEFT of the anchor", () => {
    for (const [hAlign, minX] of [
      ["right", -ABC * 10],
      ["center", (-ABC * 10) / 2],
    ] as const) {
      const d = new Drawing("d", "D");
      d.add(text("t", "ABC", 10, { wrapWidth: 4, hAlign }));
      expect(d.extents()!.minX, hAlign).toBeLessThanOrEqual(minX + 1e-9);
    }
  });

  it("a rotated text's extent turns with it", () => {
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10, { wrapWidth: 4, rotation: Math.PI / 2 }));
    const ext = d.extents()!;
    expect(ext.maxY).toBeGreaterThanOrEqual(ABC * 10 - 1e-9);
    expect(ext.maxX - ext.minX).toBeLessThan(15);
  });

  it("the STYLE's width factor and oblique, and a bold face, are measured — not the Standard style", () => {
    const base = defaultTextStyles()[0];

    const w = new Drawing("w", "W");
    w.addTextStyle({ ...base, id: "WIDE", name: "WIDE", widthFactor: 2 });
    w.add(text("t", "ABC", 10, { wrapWidth: 4, styleId: "WIDE" }));
    expect(w.extents()!.maxX).toBeGreaterThanOrEqual(2 * ABC * 10 - 1e-9);

    const b = new Drawing("b", "B");
    b.addTextStyle({ ...base, id: "BOLD", name: "BOLD", bold: true });
    b.add(text("t", "ABC", 10, { styleId: "BOLD" }));
    // Helvetica-Bold's A, B and C: 722 + 722 + 722.
    expect(b.extents()!.maxX).toBeCloseTo(21.66, 9);

    const o = new Drawing("o", "O");
    o.addTextStyle({ ...base, id: "LEAN", name: "LEAN", obliqueAngle: -30 });
    o.add(text("t", "ABC", 10, { styleId: "LEAN" }));
    // A negative oblique leans the tops RIGHT (`plotTextTransform`'s shear is
    // −tan): the top-right corner moves out by the ascent × tan 30°.
    expect(o.extents()!.maxX).toBeCloseTo(ABC * 10 + 10 * Math.tan(Math.PI / 6), 9);
  });

  it("⚠ editing the STYLE moves the text's extent — and the index hears about it", () => {
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10));
    const probe = { minX: 30, minY: 0, maxX: 31, maxY: 5 };
    expect(d.pickCrossing(probe)).toEqual([]);
    d.updateTextStyle("Standard", { widthFactor: 2 });
    expect(d.extents()!.maxX).toBeGreaterThanOrEqual(2 * ABC * 10 - 1e-9);
    // The R-tree's broad phase, not only the extents walk.
    expect(d.pickCrossing(probe).map((e) => e.id)).toEqual(["t"]);
  });

  it("an annotative text is framed at the size it is SEEN", () => {
    const d = new Drawing("d", "D");
    d.add({ ...text("t", "ABC", 2.5), annotative: true } as Entity);
    const before = d.extents()!.maxX;
    d.annotationScale = 0.1;
    expect(d.extents()!.maxX / before).toBeCloseTo(10, 6);
  });

  it("a text whose content grew — a refreshed field writes its value into `content` — grows its extent", () => {
    // §8.2's fields keep their last value in `content`, so the extent follows a
    // refresh by following `content`; nothing else has to know a field exists.
    const d = new Drawing("d", "D");
    d.add(text("t", "AB", 10, { wrapWidth: 4 }));
    const before = d.extents()!.maxX;
    d.replace({ ...(d.get("t") as TextEntity), content: "ABC" });
    expect(d.extents()!.maxX - before).toBeCloseTo(HELVETICA.C / 100, 9);
  });

  it("a text inside a BLOCK is framed by its glyphs, in its own style", () => {
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...defaultTextStyles()[0], id: "WIDE", name: "WIDE", widthFactor: 2 });
    d.setBlocks([
      { id: "B", name: "B", basePoint: pt(0, 0), entities: [text("bt", "ABC", 10, { wrapWidth: 4, styleId: "WIDE" })] },
    ]);
    d.add({ id: "ref", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(100, 0)) } as Entity);
    expect(d.extents()!.maxX).toBeGreaterThanOrEqual(100 + 2 * ABC * 10 - 1e-9);
  });

  it("a SHEET's own text: PLOT ▸ Extents on a layout includes the overflow", () => {
    const d = new Drawing("d", "D");
    const sheet = d.addLayout("A1", { width: 100, height: 80 });
    d.setActiveSpace(sheet.id);
    d.add(text("t", "ABC", 10, { wrapWidth: 4 }));
    d.add(makeLine("l", pt(0, -2), pt(4, -2), "0"));
    const drawn = plotExtents(d, d.layout(sheet.id)!)!;
    expect(drawn.max.x).toBeGreaterThanOrEqual(ABC * 10 - 1e-9);
    // A sheet's index too: a crossing over the overflow finds it.
    expect(d.pickCrossing({ minX: 17, minY: 2, maxX: 19, maxY: 4 }).map((e) => e.id)).toEqual(["t"]);
  });

  it("the plot report counts a note whose OVERFLOW crosses the margin — the margins clip ink, not columns", () => {
    const d = new Drawing("d", "D");
    const sheet = d.addLayout("A1", { width: 100, height: 80 });
    sheet.settings = { ...FIT, margins: { top: 5, right: 5, bottom: 5, left: 5 } };
    d.addTextStyle({ ...defaultTextStyles()[0], id: "WIDE", name: "WIDE", widthFactor: 2 });
    d.setActiveSpace(sheet.id);
    // The column ends at 84, inside the margin at 95, and so would `ABC` in the
    // Standard style (88.2); in its own style, twice as wide, it ends at 96.4.
    // ⚠ The style is the point: `entityBounds` already includes Standard-style
    // glyphs, so only a style it cannot see tells the two readers apart.
    d.add({ ...text("t", "ABC", 4, { wrapWidth: 4, styleId: "WIDE" }), at: pt(80, 40) } as Entity);
    expect(plotReport(d, sheet).warnings).toContain(tPlural("plot.warn.pastMargins", 1));
  });
});

describe("picking: clicking any DRAWN letter selects the text, overflow included", () => {
  /**
   * ⚠⚠ Decided 2026-10-07: clicking any drawn letter selects the text, overflow
   * included, matching the extents. This pinned the opposite until then — a
   * text picked by its column only, so the `C` of `ABC` overflowing a 4-wide
   * box could not be clicked.
   */
  it("⛔ a click on an OVERFLOWING letter selects the text — and a click past the last letter does not", () => {
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10, { wrapWidth: 4 }));
    expect(d.pick(pt(2, 3), 0.01)?.id).toBe("t");
    // The C runs from 13.34 to 20.56.
    expect(d.pick(pt(18, 3), 0.01)?.id).toBe("t");
    expect(d.pick(pt(ABC * 10 + 1, 3), 0.01)).toBeNull();
    expect(d.pickCrossing({ minX: 17, minY: 2, maxX: 19, maxY: 4 }).map((e) => e.id)).toEqual(["t"]);
  });

  it("⛔ the empty PHANTOM space below a word that never wrapped still misses", () => {
    // The estimate called `ABC` in an 8-wide box three lines tall; it draws one.
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10, { wrapWidth: 8 }));
    for (const at of [pt(4, -15), pt(4, -25), pt(18, -15)]) {
      expect(d.pick(at, 0.01), `${at.x}, ${at.y}`).toBeNull();
    }
    expect(d.pick(pt(4, -1), 0.01)?.id).toBe("t");
  });

  it("each LINE is its own box: past the end of a short line, outside the column, misses", () => {
    // `ABCDEFGH` overflows a 4-wide box to 59.4; the second line is only `A`.
    // A box round ALL the glyphs would take a click at (40, −11), under the
    // first line's overflow and level with the second; no letter is there.
    const d = new Drawing("d", "D");
    d.add(text("t", "ABCDEFGH A", 10, { wrapWidth: 4 }));
    expect(d.pick(pt(40, 3), 0.01)?.id).toBe("t");
    expect(d.pick(pt(40, -11), 0.01)).toBeNull();
    expect(d.pick(pt(3, -11), 0.01)?.id).toBe("t");
  });

  it("the letters are measured in the text's OWN style — a wide style's overflow picks", () => {
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...defaultTextStyles()[0], id: "WIDE", name: "WIDE", widthFactor: 2 });
    d.add(text("t", "ABC", 10, { styleId: "WIDE" }));
    // Past the Standard style's C (20.56) and inside the wide one's (41.12).
    expect(d.pick(pt(35, 3), 0.01)?.id).toBe("t");
    expect(d.pick(pt(43, 3), 0.01)).toBeNull();
  });

  it("a ROTATED text's overflow picks where it draws", () => {
    const d = new Drawing("d", "D");
    d.add(text("t", "ABC", 10, { wrapWidth: 4, rotation: Math.PI / 2 }));
    // Local (18, 3) turned a quarter: (−3, 18).
    expect(d.pick(pt(-3, 18), 0.01)?.id).toBe("t");
    expect(d.pick(pt(3, 18), 0.01)).toBeNull();
  });

  it("an overflowing letter of a text inside a BLOCK picks the reference, in the text's own style", () => {
    const d = new Drawing("d", "D");
    d.addTextStyle({ ...defaultTextStyles()[0], id: "WIDE", name: "WIDE", widthFactor: 2 });
    d.setBlocks([
      { id: "B", name: "B", basePoint: pt(0, 0), entities: [text("bt", "ABC", 10, { wrapWidth: 4, styleId: "WIDE" })] },
    ]);
    d.add({ id: "ref", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(100, 0)) } as Entity);
    expect(d.pick(pt(135, 3), 0.01)?.id).toBe("ref");
  });

  it("⚠ an EMPTY line draws nothing and picks nothing — not the whole line through the anchor", () => {
    // Its glyph box has no width, so every cross product against a point ON the
    // line x = 0 is zero; without a guard that read as "inside".
    const e = makeText("t", pt(0, 0), "A\n\nB", 10, "0") as TextEntity;
    expect(hitTest(e, pt(0, 500), 0.01)).toBe(false);
    expect(hitTest(e, pt(0, -500), 0.01)).toBe(false);
    expect(hitTest(e, pt(3, 3), 0.01)).toBe(true);
  });
});

describe("the other things whose drawn extent can exceed their stored geometry", () => {
  it("⛔ a VERTICAL dimension's number runs along Y, and the extent follows it", () => {
    const d = new Drawing("d", "D");
    d.add(
      dim(
        "dm",
        makeDimensionFields("linear", pt(0, 0), pt(0, 2), pt(3, 1), {
          axis: "vertical",
          textOverride: "VERY LONG DIMENSION TEXT",
        }),
      ),
    );
    const ext = d.extents()!;
    // The old box was the text's length along X and ±1.5 heights along Y.
    expect(ext.maxY - ext.minY).toBeGreaterThan(20);
    expect(ext.maxX - ext.minX).toBeLessThan(10);
  });

  it("a dimension inside a BLOCK is framed by what it draws, not by the points it measures", () => {
    const d = new Drawing("d", "D");
    d.setBlocks([
      {
        id: "B",
        name: "B",
        basePoint: pt(0, 0),
        entities: [
          dim(
            "bd",
            makeDimensionFields("linear", pt(0, 0), pt(2, 0), pt(1, 3), {
              axis: "horizontal",
              textOverride: "VERY LONG DIMENSION TEXT",
            }),
          ),
        ],
      },
    ]);
    d.add({ id: "ref", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(0, 0)) } as Entity);
    expect(d.extents()!.maxX - d.extents()!.minX).toBeGreaterThan(30);
  });

  it("an arrowhead that points IN from outside is in the extent — its body, not only its tip", () => {
    // A radius dimension on a circle of 5: the arrow's tip is ON the circle and
    // its body lies outside it, one `arrowSize` (1.5) long. The tip alone left
    // the body out (a mutation dropping the outline survived every other test).
    const d = new Drawing("d", "D");
    d.add(dim("r", makeDimensionFields("radial", pt(5, 0), pt(5, 0), pt(5, 0), { vertex: pt(0, 0) })));
    expect(d.extents()!.maxX).toBeCloseTo(5 + 1.5, 9);
  });

  it("a hatch with a far-off pattern origin is framed by its boundary — the pattern is clipped to it", () => {
    const d = new Drawing("d", "D");
    d.add({
      id: "h",
      type: "hatch",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      boundaryIds: [],
      loops: [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]],
      patternName: "ANSI31",
      patternScale: 1,
      patternAngle: 0,
      patternOrigin: pt(1000, -500),
    } as unknown as Entity);
    expect(d.extents()).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });

  it("a heavy lineweight is NOT in the extents (the conventional rule)", () => {
    const d = new Drawing("d", "D");
    d.add({ ...makeLine("l", pt(0, 0), pt(10, 0), "0"), lineweight: 2.11 } as Entity);
    expect(d.extents()).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 0 });
  });
});

runUnless(tools).describe("measured in the PDF: Fit plots every word on the page", () => {
  it("⛔ the PM's repro — `ABC` overflowing its box", async () => {
    await fitWordsOnPage(repro(), ["ABC"]);
  });

  it("rotated overflowing text", async () => {
    const d = repro();
    d.replace({ ...(d.get("t") as TextEntity), rotation: Math.PI / 6 });
    // Rotated, poppler reports each glyph as its own word.
    await fitWordsOnPage(d, ["A", "B", "C"]);
  });

  it("a dimension with its text OUTSIDE the extension lines — horizontal and vertical", async () => {
    for (const axis of ["horizontal", "vertical"] as const) {
      const d = new Drawing("d", "D");
      const f =
        axis === "horizontal"
          ? makeDimensionFields("linear", pt(0, 0), pt(2, 0), pt(1, 3), { axis, textOverride: "VERY LONG DIMENSION TEXT" })
          : makeDimensionFields("linear", pt(0, 0), pt(0, 2), pt(3, 1), { axis, textOverride: "VERY LONG DIMENSION TEXT" });
      d.add(dim("dm", f));
      await fitWordsOnPage(d, ["VERY", "LONG", "DIMENSION", "TEXT"]);
    }
  });

  it("a leader's multi-line note", async () => {
    const d = new Drawing("d", "D");
    d.add(
      dim(
        "ld",
        makeDimensionFields("leader", pt(0, 0), pt(5, 5), pt(5, 5), {
          textOverride: "A\nNOTE\nOF\nSIX\nSHORT\nLINES",
        }),
      ),
    );
    await fitWordsOnPage(d, ["A", "NOTE", "OF", "SIX", "SHORT", "LINES"]);
  });

  it("a table whose cell holds a word longer than its column", async () => {
    const d = new Drawing("d", "D");
    d.add(table([["PART", "QTY"], ["BEAM", "SUPERCALIFRAGILISTIC"]], [1, 1]));
    await fitWordsOnPage(d, ["PART", "QTY", "BEAM", "SUPERCALIFRAGILISTIC"]);
  });

  it("a block holding an overflowing text and a dimension", async () => {
    const d = new Drawing("d", "D");
    d.setBlocks([
      {
        id: "B",
        name: "B",
        basePoint: pt(0, 0),
        entities: [
          dim("bd", makeDimensionFields("linear", pt(0, 0), pt(2, 0), pt(1, 3), { axis: "horizontal", textOverride: "LONG DIM" })),
          makeText("bt", pt(0, -10), "ABC", 10, "0", { wrapWidth: 4 }) as Entity,
        ],
      },
    ]);
    d.add({ id: "ref", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(0, 0)) } as Entity);
    await fitWordsOnPage(d, ["LONG", "DIM", "ABC"]);
  });
});

runUnless(tools).describe("measured in the PDF: all the ink of an unclipped plot is inside the extents", () => {
  it("⚠ the instrument first: lines alone land where their own extents say", async () => {
    // A rectangle of lines; its ink must FILL its extents, not just sit in them —
    // otherwise the mapping back to model space is wrong and every test below
    // proves nothing.
    const d = new Drawing("d", "D");
    d.add(makeLine("a", pt(0, 0), pt(40, 0), "0"));
    d.add(makeLine("b", pt(40, 0), pt(40, 20), "0"));
    d.add(makeLine("c", pt(40, 20), pt(0, 20), "0"));
    d.add(makeLine("e", pt(0, 20), pt(0, 0), "0"));
    const ext = d.extents()!;
    const ink = await inkInside(d, ext, 2);
    const w = unclipped(ext);
    const px = (w.maxX - w.minX) / (LETTER.width * DPI);
    for (const k of ["minX", "minY", "maxX", "maxY"] as const) {
      expect(Math.abs(ink[k] - ext[k]), k).toBeLessThan(2 * px);
    }
  });

  it("⛔ overflowing text — and its ink reaches past the box, so the extent is not merely bigger", async () => {
    const d = repro();
    const ink = await inkInside(d, d.extents()!);
    expect(ink.maxX).toBeGreaterThan(19 + 1);
  });

  it("rotated, wide, oblique and bold text", async () => {
    const d = new Drawing("d", "D");
    const base = defaultTextStyles()[0];
    d.addTextStyle({ ...base, id: "WIDE", name: "WIDE", widthFactor: 1.8, obliqueAngle: 20 });
    d.addTextStyle({ ...base, id: "BOLD", name: "BOLD", bold: true });
    d.add(makeText("r", pt(0, 0), "WWW MMM", 10, "0", { wrapWidth: 4, rotation: 0.7, styleId: "WIDE" }) as Entity);
    d.add(makeText("b", pt(-60, 0), "WMW", 10, "0", { wrapWidth: 4, styleId: "BOLD", hAlign: "right" }) as Entity);
    await inkInside(d, d.extents()!);
  });

  it("dimensions with outside text, a leader, a table and a block", async () => {
    const d = new Drawing("d", "D");
    d.add(dim("h", makeDimensionFields("linear", pt(0, 0), pt(2, 0), pt(1, 3), { axis: "horizontal", textOverride: "OUTSIDE TEXT" })));
    d.add(dim("v", makeDimensionFields("linear", pt(50, 0), pt(50, 2), pt(53, 1), { axis: "vertical", textOverride: "OUTSIDE TEXT" })));
    d.add(dim("ld", makeDimensionFields("leader", pt(0, -20), pt(-5, -15), pt(-5, -15), { textOverride: "LEFT\nNOTE" })));
    d.add({ ...table([["PART", "QTY"], ["BEAM", "SUPERCALIFRAGILISTIC"]], [1, 1]), at: pt(20, -30) } as Entity);
    await inkInside(d, d.extents()!);
  });

  it("a radius dimension's arrowhead, outside the circle, is inside the extents", async () => {
    const d = new Drawing("d", "D");
    d.add(dim("r", makeDimensionFields("radial", pt(5, 0), pt(5, 0), pt(5, 0), { vertex: pt(0, 0) })));
    const ink = await inkInside(d, d.extents()!);
    // And the ink does reach past the circle, so the test is about the body.
    expect(ink.maxX).toBeGreaterThan(6);
  });
});
