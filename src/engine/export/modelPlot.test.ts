import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { pageStream } from "./pdfDeviceInk";
import { POINTS_PER_INCH } from "./plotSheet";
import {
  TILE_GUTTER,
  buildModelSheet,
  modelPlotExtents,
  paneRegion,
  windowRegion,
  type ModelRegion,
  type ModelSheetRequest,
} from "./modelPlot";
import { Drawing } from "../scene/drawing";
import { makeLine, makeText, type Entity } from "../scene/entity";
import { makeLayer, type Layer } from "../scene/layer";
import { PRESET_VIEWS } from "../render3d/views";
import { monochromeColorTable } from "../scene/plotStyle";
import { pt, type Point } from "../geometry/vec";
import type { PlotSettings } from "../../ui/common/plotDialogModel";

/**
 * PLOT FROM MODEL SPACE, MEASURED IN THE PDF (added 2026-10-06).
 *
 * ⚠⚠ Every claim is read back out of the written page — where the ink lands
 * in POINTS, and which rectangles clip it — never out of the request that was
 * built, because a request the writer ignores agrees with a test that reads
 * the request.
 */

/** One painted or clipping path, in page points, Y-up. */
interface Path {
  readonly points: Point[];
  readonly kind: "ink" | "clip";
}

/**
 * The page's paths, each classified by how it ENDS — painted (`S`, `f`, `B`)
 * or a clip (`W n`). ⚠ `deviceInk` alone cannot tell them apart, and a
 * viewport's clip rectangle read as ink would put "ink" exactly where a crop
 * frame is — which is the very thing a model plot must not draw.
 */
function paths(stream: string): Path[] {
  type M = [number, number, number, number, number, number];
  const out: Path[] = [];
  const stack: M[] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  let current: Point[] = [];
  const NUM = String.raw`(-?\d+\.?\d*(?:e-?\d+)?)`;
  const CM = new RegExp(`^${NUM} ${NUM} ${NUM} ${NUM} ${NUM} ${NUM} cm$`);
  const ML = new RegExp(`^${NUM} ${NUM} ([ml])$`);
  const apply = (m: M, x: number, y: number): Point => ({
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  });
  for (const raw of stream.split("\n")) {
    const line = raw.trim();
    if (line === "q") stack.push(ctm);
    else if (line === "Q") ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (CM.test(line)) {
      const [a2, b2, c2, d2, e2, f2] = CM.exec(line)!.slice(1).map(Number) as M;
      const [a1, b1, c1, d1, e1, f1] = ctm;
      ctm = [
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * e2 + c1 * f2 + e1,
        b1 * e2 + d1 * f2 + f1,
      ];
    } else if (ML.test(line)) {
      const m = ML.exec(line)!;
      current.push(apply(ctm, Number(m[1]), Number(m[2])));
    } else if (line === "W" || line.startsWith("W ")) {
      out.push({ points: current, kind: "clip" });
      current = [];
    } else if (/^(S|s|f|f\*|B|B\*|b|b\*)$/.test(line)) {
      if (current.length) out.push({ points: current, kind: "ink" });
      current = [];
    } else if (line === "n") current = [];
  }
  return out;
}

const ink = (ps: readonly Path[]): Point[] => ps.filter((p) => p.kind === "ink").flatMap((p) => p.points);
const clips = (ps: readonly Path[]) => ps.filter((p) => p.kind === "clip");
const box = (pts: readonly Point[]) => ({
  minX: Math.min(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxX: Math.max(...pts.map((p) => p.x)),
  maxY: Math.max(...pts.map((p) => p.y)),
});
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const has = (pts: readonly Point[], x: number, y: number, tol = 1e-4) =>
  pts.some((p) => near(p.x, x, tol) && near(p.y, y, tol));

/** Letter paper, landscape, in inches. */
const LETTER = { width: 11, height: 8.5 };

const NO_MARGINS: PlotSettings = { paperIs: "plot", scaleMode: { kind: "fit" }, areaId: "sheet", monochrome: false };

function request(d: Drawing, region: ModelRegion, over: Partial<ModelSheetRequest> = {}): ModelSheetRequest {
  return {
    name: "Model",
    paper: LETTER,
    tiles: [{ region, row: 0, col: 0 }],
    scale: { kind: "fit" },
    settings: NO_MARGINS,
    annotationScale: d.annotationScale,
    ...over,
  };
}

function sheetOf(_d: Drawing, req: ModelSheetRequest) {
  const built = buildModelSheet(req);
  if ("problem" in built) throw new Error(`no sheet: ${built.problem.kind}`);
  return built;
}

async function plotted(d: Drawing, req: ModelSheetRequest) {
  const built = sheetOf(d, req);
  const { bytes } = await plotLayoutToPdf(d, built.sheet);
  const page = (await PDFDocument.load(bytes)).getPage(0);
  return { built, page, paths: paths(await pageStream(bytes)) };
}

const line = (id: string, a: Point, b: Point, layer = "0", color = "#ff0000"): Entity => ({
  ...makeLine(id, a, b, layer),
  color,
});

describe("Window — the picked rectangle, and nothing outside it", () => {
  /** A building with one line inside the window, one straddling it, one far outside. */
  function building() {
    const d = new Drawing("d", "D");
    d.add(line("in", pt(1000, 1000), pt(1100, 1000)));
    d.add(line("cross", pt(1050, 950), pt(1050, 2000)));
    d.add(line("out", pt(5000, 5000), pt(5100, 5000)));
    return d;
  }
  /** 200 × 150 model units — the same aspect as nothing on letter, on purpose. */
  const win = { minX: 950, minY: 950, maxX: 1150, maxY: 1100 };

  it("the page is the PAPER, and the window's content lands where the fitted scale puts it", async () => {
    const d = building();
    const { built, page, paths: ps } = await plotted(d, request(d, windowRegion(win)));
    expect(page.getWidth()).toBeCloseTo(11 * POINTS_PER_INCH, 6);
    expect(page.getHeight()).toBeCloseTo(8.5 * POINTS_PER_INCH, 6);

    // Fit: min(11/200, 8.5/150) = 0.055 paper inches per model unit.
    const s = Math.min(11 / 200, 8.5 / 150);
    expect(built.scales).toEqual([s]);
    // The window is centred on the paper: model (1050, 1025) is paper (5.5, 4.25).
    const at = (x: number, y: number) => ({
      x: (5.5 + (x - 1050) * s) * POINTS_PER_INCH,
      y: (4.25 + (y - 1025) * s) * POINTS_PER_INCH,
    });
    const a = at(1000, 1000);
    const b = at(1100, 1000);
    expect(has(ink(ps), a.x, a.y), "the inside line's start is not where the scale puts it").toBe(true);
    expect(has(ink(ps), b.x, b.y), "the inside line's end is not where the scale puts it").toBe(true);
  });

  it("⚠ the far line is not on the page at all, and the straddling one is CLIPPED to the window", async () => {
    const d = building();
    const { built, paths: ps } = await plotted(d, request(d, windowRegion(win)));
    const s = built.scales[0]!;
    const far = { x: (5.5 + (5000 - 1050) * s) * POINTS_PER_INCH, y: (4.25 + (5000 - 1025) * s) * POINTS_PER_INCH };
    expect(has(ink(ps), far.x, far.y, 1e-2), "the line outside the window was plotted").toBe(false);

    // The ONE clip is the window's rectangle on the paper — 200 × 150 at s.
    const c = clips(ps);
    expect(c).toHaveLength(1);
    const r = box(c[0]!.points);
    expect(r.maxX - r.minX).toBeCloseTo(200 * s * POINTS_PER_INCH, 4);
    expect(r.maxY - r.minY).toBeCloseTo(150 * s * POINTS_PER_INCH, 4);
    // The straddler runs past it in the stream, and only the clip keeps it in.
    const cross = ps.filter((p) => p.kind === "ink" && p.points.some((q) => q.y > r.maxY + 1));
    expect(cross.length, "nothing reaches past the window to need the clip — the fixture proves nothing").toBe(1);
  });

  it("⚠ draws NO frame round the plot — the window is the edge, not an object", async () => {
    const d = new Drawing("d", "D");
    d.add(line("only", pt(0, 0), pt(10, 0)));
    const { paths: ps } = await plotted(d, request(d, windowRegion({ minX: -5, minY: -5, maxX: 15, maxY: 5 })));
    // One line, one painted path. A frame would be a second, closed one.
    expect(ps.filter((p) => p.kind === "ink")).toHaveLength(1);
  });

  it("a stated SCALE is honoured to the point — 1:48 puts 96 model inches 2 inches apart", async () => {
    const d = new Drawing("d", "D");
    d.add(line("ruler", pt(0, 0), pt(96, 0)));
    const { built, paths: ps } = await plotted(
      d,
      request(d, windowRegion({ minX: -12, minY: -12, maxX: 108, maxY: 12 }), { scale: { kind: "ratio", ratio: 1 / 48 } }),
    );
    expect(built.scales).toEqual([1 / 48]);
    const pts = ink(ps);
    const b = box(pts);
    expect(b.maxX - b.minX).toBeCloseTo(2 * POINTS_PER_INCH, 6);
  });

  it("⚠ a scale too big for the paper is REFUSED, saying both sizes — not cropped, not shrunk", () => {
    const d = new Drawing("d", "D");
    const built = buildModelSheet(
      request(d, windowRegion({ minX: 0, minY: 0, maxX: 1200, maxY: 100 }), { scale: { kind: "ratio", ratio: 1 / 48 } }),
    );
    if (!("problem" in built) || built.problem.kind !== "tooBig") throw new Error("not refused as too big");
    expect(built.problem.need.width).toBeCloseTo(25, 9);
    expect(built.problem.need.height).toBeCloseTo(100 / 48, 9);
    expect(built.problem.room).toEqual({ width: 11, height: 8.5 });
  });

  it("a window with no area is refused", () => {
    const d = new Drawing("d", "D");
    const built = buildModelSheet(request(d, windowRegion({ minX: 0, minY: 0, maxX: 10, maxY: 0 })));
    expect(built).toEqual({ problem: { kind: "noArea" } });
  });
});

describe("⚠ annotation is seen at the drawing's CURRENT annotation scale, as model space shows it", () => {
  it("a label set up for 1:1 plots in a fitted model plot whose scale is not 1:1", async () => {
    const d = new Drawing("d", "D");
    d.annotationScale = 1;
    // ANNOALLVISIBLE off: an annotative object shows only at scales it supports.
    d.annoAllVisible = false;
    d.add(line("l", pt(0, 0), pt(100, 0)));
    d.add({ ...makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer), annotative: true, scales: [1] });
    const { built } = await plotted(d, request(d, windowRegion({ minX: -5, minY: -5, maxX: 105, maxY: 20 })));
    // The control: the fit is NOT 1:1, so a walk asking at the plot's own
    // scale would hide the label.
    expect(built.scales[0]).not.toBeCloseTo(1, 3);
    const stream = await pageStream((await plotLayoutToPdf(d, built.sheet)).bytes);
    expect(stream, "the 1:1 label was hidden at the plot's fit scale").toMatch(/Tj|TJ/);
  });
});

describe("⚠⚠ the CURRENT LAYER STATE decides what plots (as requested: focus on the current layer settings)", () => {
  function layered() {
    const d = new Drawing("d", "D");
    const [on, off, frozen, noPlot] = ["On", "Off", "Frozen", "NoPlot"].map((n) => {
      const l = makeLayer(n);
      d.addLayer(l);
      return l;
    }) as [Layer, Layer, Layer, Layer];
    d.updateLayer(off.id, { on: false });
    d.updateLayer(frozen.id, { frozen: true });
    d.updateLayer(noPlot.id, { plot: false });
    d.add(line("a", pt(0, 0), pt(10, 0), on.id));
    d.add(line("b", pt(0, 2), pt(10, 2), off.id));
    d.add(line("c", pt(0, 4), pt(10, 4), frozen.id));
    d.add(line("e", pt(0, 6), pt(10, 6), noPlot.id));
    return d;
  }

  it("only the line on the layer that is on, thawed and plottable reaches the paper", async () => {
    const d = layered();
    const { paths: ps } = await plotted(d, request(d, windowRegion({ minX: -1, minY: -1, maxX: 11, maxY: 7 })));
    const painted = ps.filter((p) => p.kind === "ink");
    expect(painted).toHaveLength(1);
    // And it is the y = 0 one: the lowest of the four.
    const all = layered();
    for (const l of all.layers()) all.updateLayer(l.id, { on: true, frozen: false, plot: true });
    const { paths: control } = await plotted(all, request(all, windowRegion({ minX: -1, minY: -1, maxX: 11, maxY: 7 })));
    expect(control.filter((p) => p.kind === "ink"), "the control does not plot all four").toHaveLength(4);
    const lowest = Math.min(...ink(control).map((p) => p.y));
    expect(ink(ps).every((p) => near(p.y, lowest, 1e-4))).toBe(true);
  });

  it("⚠ the plot's own window is on NO layer — freezing layer 0 does not blank it", async () => {
    const d = layered();
    d.updateLayer("0", { frozen: true });
    const { paths: ps } = await plotted(d, request(d, windowRegion({ minX: -1, minY: -1, maxX: 11, maxY: 7 })));
    expect(ps.filter((p) => p.kind === "ink"), "freezing layer 0 blanked the model plot").toHaveLength(1);
  });

  it("EXTENTS are what will plot — the excluded layers do not widen them", () => {
    const d = layered();
    d.add(line("far", pt(500, 500), pt(600, 500), d.layers().find((l) => l.name === "Off")!.id));
    expect(modelPlotExtents(d)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 0 });
  });
});

describe("ALL FOUR — one page, four tiles, as on screen (by ruling)", () => {
  it("each pane's content lands in ITS quarter, and the gutter between them is empty", async () => {
    const d = new Drawing("d", "D");
    // Four separate things, one per pane's region — of four DIFFERENT lengths,
    // so each can be told from the others on the page. ⚠ Four equal lines let
    // a swap of the top and bottom rows pass: "one per quarter" still held.
    d.add(line("tl", pt(0, 0), pt(10, 0)));
    d.add(line("tr", pt(100, 0), pt(108, 0)));
    d.add(line("bl", pt(200, 0), pt(206, 0)));
    d.add(line("br", pt(300, 0), pt(304, 0)));
    const r = (x: number): ModelRegion => ({ centre: { x: x + 5, y: 0 }, width: 16, height: 12 });
    const { paths: ps, built } = await plotted(
      d,
      request(d, r(0), {
        tiles: [
          { region: r(0), row: 0, col: 0 },
          { region: r(100), row: 0, col: 1 },
          { region: r(200), row: 1, col: 0 },
          { region: r(300), row: 1, col: 1 },
        ],
      }),
    );
    expect(built.scales).toHaveLength(4);
    expect(clips(ps), "four tiles, four windows").toHaveLength(4);
    const painted = ps.filter((p) => p.kind === "ink");
    expect(painted).toHaveLength(4);
    const W = 11 * POINTS_PER_INCH;
    const H = 8.5 * POINTS_PER_INCH;
    const quarter = (p: Path) => {
      const b = box(p.points);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      return `${cy > H / 2 ? "top" : "bottom"}${cx < W / 2 ? "Left" : "Right"}`;
    };
    // ⚠ Tied to WHICH line, not just "one per quarter": each line, known by
    // its length (10, 8, 6, 4 model units), is in its own pane's quarter.
    const byLength = [...painted].sort((a, b) => {
      const w = (p: Path) => box(p.points).maxX - box(p.points).minX;
      return w(b) - w(a);
    });
    expect(byLength.map(quarter)).toEqual(["topLeft", "topRight", "bottomLeft", "bottomRight"]);
    const tl = byLength[0]!;
    const g = TILE_GUTTER * 8.5 * POINTS_PER_INCH;
    // No clip crosses the gutter's centre lines.
    for (const c of clips(ps)) {
      const b = box(c.points);
      expect(b.maxX <= W / 2 - g / 2 + 1e-6 || b.minX >= W / 2 + g / 2 - 1e-6).toBe(true);
      expect(b.maxY <= H / 2 - g / 2 + 1e-6 || b.minY >= H / 2 + g / 2 - 1e-6).toBe(true);
    }
    expect(box(tl.points).minX).toBeLessThan(W / 2);
  });
});

describe("⚠⚠ ALL FOUR follows the ON-SCREEN split, not equal quarters (decided 2026-10-06)", () => {
  it("each tile's window on the page is its pane's fraction of the screen — measured as the PDF's clips", async () => {
    const d = new Drawing("d", "D");
    d.add(line("x", pt(0, 0), pt(10, 0)));
    // Big regions at 1:1, so each window is cropped to exactly its CELL (a tile
    // at a stated scale shows what fits its cell) — the clip then IS the cell.
    const big: ModelRegion = { centre: { x: 0, y: 0 }, width: 1000, height: 1000 };
    // The screen: a WIDE left column (70 %) and a SHORT top row (40 %).
    const cells = {
      tl: { x0: 0, y0: 0, x1: 0.7, y1: 0.4 },
      tr: { x0: 0.7, y0: 0, x1: 1, y1: 0.4 },
      bl: { x0: 0, y0: 0.4, x1: 0.7, y1: 1 },
      br: { x0: 0.7, y0: 0.4, x1: 1, y1: 1 },
    };
    const { paths: ps } = await plotted(
      d,
      request(d, big, {
        scale: { kind: "ratio", ratio: 1 },
        tiles: [
          { region: big, row: 0, col: 0, cell: cells.tl },
          { region: big, row: 0, col: 1, cell: cells.tr },
          { region: big, row: 1, col: 0, cell: cells.bl },
          { region: big, row: 1, col: 1, cell: cells.br },
        ],
      }),
    );
    const g = TILE_GUTTER * 8.5; // inches; the gutter is a share of the short side
    const P = POINTS_PER_INCH;
    const want = [
      // [minX, minY, maxX, maxY] in inches — the top of the screen is the TOP of the paper.
      [0, 0.6 * 8.5 + g / 2, 0.7 * 11 - g / 2, 8.5],
      [0.7 * 11 + g / 2, 0.6 * 8.5 + g / 2, 11, 8.5],
      [0, 0, 0.7 * 11 - g / 2, 0.6 * 8.5 - g / 2],
      [0.7 * 11 + g / 2, 0, 11, 0.6 * 8.5 - g / 2],
    ];
    const got = clips(ps).map((c) => box(c.points));
    expect(got).toHaveLength(4);
    for (const [i, [x0, y0, x1, y1]] of want.entries()) {
      const b = got[i]!;
      expect(b.minX, `tile ${i} left`).toBeCloseTo(x0! * P, 4);
      expect(b.minY, `tile ${i} bottom`).toBeCloseTo(y0! * P, 4);
      expect(b.maxX, `tile ${i} right`).toBeCloseTo(x1! * P, 4);
      expect(b.maxY, `tile ${i} top`).toBeCloseTo(y1! * P, 4);
    }
    // ⚠ The control: equal quarters would make the top-left tile HALF the
    // width, not 70 % — so this is a claim about the split, not the grid.
    expect(got[0]!.maxX - got[0]!.minX).toBeGreaterThan(0.6 * 11 * P);
  });

  it("⚠ a missing cell on ANY tile falls back to equal quarters, never a mixture", async () => {
    const d = new Drawing("d", "D");
    const big: ModelRegion = { centre: { x: 0, y: 0 }, width: 1000, height: 1000 };
    const { paths: ps } = await plotted(
      d,
      request(d, big, {
        scale: { kind: "ratio", ratio: 1 },
        tiles: [
          { region: big, row: 0, col: 0, cell: { x0: 0, y0: 0, x1: 0.9, y1: 0.9 } },
          { region: big, row: 0, col: 1 },
          { region: big, row: 1, col: 0 },
          { region: big, row: 1, col: 1 },
        ],
      }),
    );
    const w = box(clips(ps)[0]!.points);
    const g = TILE_GUTTER * 8.5;
    expect(w.maxX - w.minX).toBeCloseTo(((11 - g) / 2) * POINTS_PER_INCH, 4);
  });
});

describe("a 3D pane is plotted through its own projection", () => {
  it("⚠ the Top pane is a PLAN region (text and hatches survive), not a projection", () => {
    const top = PRESET_VIEWS.top;
    const r = paneRegion({ ...top, roll: 0, halfHeight: 50, target: { x: 7, y: 9, z: 3 } }, 2);
    expect(r.view).toBeUndefined();
    expect(r).toEqual({ centre: { x: 7, y: 9 }, width: 200, height: 100 });
  });

  it("the Front pane is a projection, centred on its target's HEIGHT as well as its x", async () => {
    const front = PRESET_VIEWS.front;
    const r = paneRegion({ ...front, roll: 0, halfHeight: 10, target: { x: 50, y: 0, z: 30 } }, 1.5);
    expect(r.view).toBeDefined();
    // Looking north: across is world x, up is world z.
    expect(r.centre.x).toBeCloseTo(50, 9);
    expect(r.centre.y).toBeCloseTo(30, 9);

    // A line from x = 45 to 55 at ELEVATION 30, plotted: seen from the front it
    // is a level line at the target's height, so it must sit on the page's
    // centre. ⚠ Centring on the PLAN target (z = 0) would put it far above.
    const d = new Drawing("d", "D");
    d.add({ ...line("h", pt(45, 0), pt(55, 0)), elevation: 30 });
    const { paths: ps } = await plotted(d, request(d, r));
    const b = box(ink(ps));
    expect((b.minX + b.maxX) / 2).toBeCloseTo(5.5 * POINTS_PER_INCH, 3);
    expect((b.minY + b.maxY) / 2).toBeCloseTo(4.25 * POINTS_PER_INCH, 3);
    expect(b.maxX - b.minX, "the line projected to nothing").toBeGreaterThan(1);
  });
});

describe("the PRESETS reach a model plot — its margins, its pen table", () => {
  it("a preset's MARGINS shrink the room a fit has, and clip", async () => {
    const d = new Drawing("d", "D");
    d.add(line("x", pt(0, 0), pt(100, 0)));
    const margins = { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 };
    const { built, paths: ps } = await plotted(
      d,
      request(d, windowRegion({ minX: 0, minY: -1, maxX: 100, maxY: 1 }), {
        settings: { ...NO_MARGINS, margins },
      }),
    );
    // Fitted across the 10 inches left inside the margins, not the paper's 11.
    expect(built.scales[0]).toBeCloseTo(10 / 100, 12);
    const b = box(ink(ps));
    expect(b.minX).toBeCloseTo(0.5 * POINTS_PER_INCH, 4);
    expect(b.maxX).toBeCloseTo(10.5 * POINTS_PER_INCH, 4);
  });

  it("the preset's PEN TABLE turns a red line black", async () => {
    const d = new Drawing("d", "D");
    d.addPlotStyleTable(monochromeColorTable("Mono"));
    d.add(line("x", pt(0, 0), pt(100, 0)));
    const settings: PlotSettings = { ...NO_MARGINS, penTable: "Mono" };
    const built = sheetOf(d, request(d, windowRegion({ minX: 0, minY: -1, maxX: 100, maxY: 1 }), { settings }));
    const stream = await pageStream((await plotLayoutToPdf(d, built.sheet)).bytes);
    expect(stream).toMatch(/\b0 0 0 RG\b/);
    expect(stream).not.toMatch(/\b1 0 0 RG\b/);
    // The control: without the table it is red.
    const plain = sheetOf(d, request(d, windowRegion({ minX: 0, minY: -1, maxX: 100, maxY: 1 })));
    expect(await pageStream((await plotLayoutToPdf(d, plain.sheet)).bytes)).toMatch(/\b1 0 0 RG\b/);
  });
});
