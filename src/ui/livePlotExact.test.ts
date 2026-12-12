import { describe, expect, it, vi } from "vitest";

/** What `writePlot` handed the disk — the PDF button's bytes. */
const written: Uint8Array[] = [];
vi.mock("../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../ipc/commands")>("../ipc/commands");
  return {
    ...actual,
    writeFileBytes: vi.fn(async (_path: string, bytes: Uint8Array) => {
      written.push(bytes);
    }),
  };
});
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { execFileSync } from "node:child_process";
// @ts-expect-error same
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-expect-error same
import { join } from "node:path";
// @ts-expect-error same
import { tmpdir } from "node:os";
import { pdfPicture } from "./livePlotPicture";
import { plotPaperRect } from "../engine/export/plotCanvas";
import { openPlotPdf, type MakeCanvas, type PdfjsForPlot } from "./plotPdfRaster";
import { composePlot, type PlotJob } from "../commands/layout/plotJob";
import { writePlot } from "../commands/layout/writePlot";
import { printPlot, usePrintInBrowser } from "../commands/layout/printPlot";
import { Drawing } from "../engine/scene/drawing";
import { PAPER_SIZES, type Layout } from "../engine/scene/layout";
import { makeCircle, makeLine, type Entity } from "../engine/scene/entity";
import { monochromeColorTable } from "../engine/scene/plotStyle";
import { pt } from "../engine/geometry/vec";
import { useSettingsStore } from "../state/settingsStore";
import type { PaperArea } from "./common/plotCamera";

/**
 * ⚠⚠ **THE PREVIEW IS THE PRINT — measured against somebody else's renderer.**
 *
 * Decided 2026-10-07: the plot preview must be *EXACTLY what will print: the
 * real output, not an approximation*. The live preview draws the PDF that
 * `composePlot` writes — the function the PDF and Print buttons write through —
 * so it is exact BY CONSTRUCTION; these tests hold the two halves of that claim:
 *
 * 1. **Same bytes.** What the preview composes for a job is byte-for-byte what
 *    `composePlot` produces for that job — and so what `writePlot` saves and
 *    `printPlot` spools (`plotJob.ts`: both call it and nothing else).
 * 2. **Same pixels.** The preview's raster of those bytes (pdf.js, through
 *    `pdfPicture`'s own paper→points mapping) is compared pixel by pixel with
 *    POPPLER's raster of the same file — an independent implementation, the
 *    one `tools/pdfOracle.mjs` already trusts — for the cases the request named: grey
 *    and mono ink, lineweights off, the margin clip, a pen table.
 *
 * ⚠ The two renderers anti-alias differently, so "the same" is a stated
 * tolerance on EDGE pixels, measured below, plus exact agreement on the facts a
 * drafter checks: where ink is, and whether any of it is coloured.
 *
 * ⚠ **A skip is not a pass.** Without poppler or a Node canvas the comparison
 * cannot run, and the block's NAME says so.
 */

const DPI = 50;

/** ARCH-A, 12 × 9: whole pixels at 50 dpi (600 × 450), so neither renderer rounds the page. */
function sheet(build: (d: Drawing, l: Layout) => void): { d: Drawing; l: Layout } {
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
  const d = new Drawing("d", "Exact");
  const l = d.addLayout("Check", PAPER_SIZES["ARCH-A"].size, "layout:check");
  d.setActiveSpace(l.id);
  build(d, l);
  return { d, l };
}

const coloured = (e: Entity, color: string, lineweight: number): Entity => ({ ...e, color, lineweight });

/** Red, blue and green work with real weights — and two diagonals running through every margin. */
function drawn(d: Drawing): void {
  const L = d.activeLayer;
  d.add(coloured(makeLine(d.nextId(), pt(1, 1), pt(11, 1), L), "#ff0000", 0.7));
  d.add(coloured(makeLine(d.nextId(), pt(1, 1), pt(1, 8), L), "#0000ff", 0.35));
  d.add(coloured(makeCircle(d.nextId(), pt(6, 4.5), 2.5, L), "#00a000", 1.0));
  d.add(coloured(makeLine(d.nextId(), pt(0, 0), pt(12, 9), L), "#ff0000", 0.5));
  d.add(coloured(makeLine(d.nextId(), pt(0.05, 8.95), pt(11.95, 0.05), L), "#202020", 0.25));
}

interface Raster {
  readonly width: number;
  readonly height: number;
  /** RGB, three bytes a pixel. */
  readonly rgb: Uint8Array;
}

/** What the two renderers need, or why they are not here. */
const tools = await (async (): Promise<{ makeCanvas: MakeCanvas; pdfjs: PdfjsForPlot } | string> => {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
  } catch {
    return "no pdftoppm (poppler)";
  }
  try {
    const canvas = await import("@napi-rs/canvas");
    const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // ⚠ The base fourteen from pdf.js's own files: Node has no system fonts to
    // stand in, and the app's `useSystemFonts` reaches the OS instead.
    const fonts = `${decodeURIComponent(new URL("../../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).pathname)}`;
    const pdfjs: PdfjsForPlot = {
      getDocument: (src) =>
        (lib.getDocument as unknown as PdfjsForPlot["getDocument"])({ ...src, standardFontDataUrl: fonts } as typeof src),
    };
    return { makeCanvas: (w, h) => canvas.createCanvas(w, h) as unknown as HTMLCanvasElement, pdfjs };
  } catch (err) {
    return `no Node canvas for pdf.js (${String(err)})`;
  }
})();

/** Poppler's raster of the bytes at `DPI` — the independent opinion. */
function poppler(bytes: Uint8Array): Raster {
  const dir = mkdtempSync(join(tmpdir(), "amdr-exact-")) as string;
  try {
    const file = join(dir, "plot.pdf") as string;
    writeFileSync(file, bytes);
    execFileSync("pdftoppm", ["-r", String(DPI), "-singlefile", file, join(dir, "out")]);
    return readPpm(readFileSync(join(dir, "out.ppm")) as Uint8Array);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A binary PPM (P6), as `pdftoppm` writes it. */
function readPpm(buf: Uint8Array): Raster {
  let at = 0;
  const token = (): string => {
    while (buf[at] === 0x20 || buf[at] === 0x0a || buf[at] === 0x0d || buf[at] === 0x09) at++;
    let s = "";
    while (at < buf.length && ![0x20, 0x0a, 0x0d, 0x09].includes(buf[at]!)) s += String.fromCharCode(buf[at++]!);
    return s;
  };
  expect(token()).toBe("P6");
  const width = Number(token());
  const height = Number(token());
  expect(token()).toBe("255");
  at++;
  return { width, height, rgb: buf.slice(at, at + width * height * 3) };
}

/** The PREVIEW's raster of the whole paper — through `pdfPicture`, as the dialog draws it. */
async function preview(
  d: Drawing,
  l: Layout,
  job: PlotJob,
  page: PaperArea,
  px: { width: number; height: number },
  area: PaperArea = page,
): Promise<Raster> {
  if (typeof tools === "string") throw new Error(tools);
  const t = tools;
  const picture = await pdfPicture(d, l, job, page, 72, (bytes) => openPlotPdf(bytes, t));
  if (picture.kind !== "ready") throw new Error(`no picture: ${picture.kind}`);
  const canvas = (await picture.draw(area, px.width, px.height, new AbortController().signal)) as HTMLCanvasElement;
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  const rgb = new Uint8Array(canvas.width * canvas.height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = data[i]!;
    rgb[j + 1] = data[i + 1]!;
    rgb[j + 2] = data[i + 2]!;
  }
  picture.close?.();
  return { width: canvas.width, height: canvas.height, rgb };
}

/** Pixels whose ink is meaningfully dark, as a set of indices. */
const inked = (r: Raster, below = 160): number => {
  let n = 0;
  for (let i = 0; i < r.rgb.length; i += 3) if (Math.min(r.rgb[i]!, r.rgb[i + 1]!, r.rgb[i + 2]!) < below) n++;
  return n;
};
/** The most colourful pixel — 0 for a page of greys. */
const chroma = (r: Raster): number => {
  let m = 0;
  for (let i = 0; i < r.rgb.length; i += 3) {
    const c = Math.max(r.rgb[i]!, r.rgb[i + 1]!, r.rgb[i + 2]!) - Math.min(r.rgb[i]!, r.rgb[i + 1]!, r.rgb[i + 2]!);
    if (c > m) m = c;
  }
  return m;
};
/** How the two rasters differ: the share of pixels off by more than `by` in any channel. */
function differ(a: Raster, b: Raster, by = 96): { share: number; worst: number } {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let off = 0;
  let worst = 0;
  for (let i = 0; i < a.rgb.length; i += 3) {
    const d = Math.max(
      Math.abs(a.rgb[i]! - b.rgb[i]!),
      Math.abs(a.rgb[i + 1]! - b.rgb[i + 1]!),
      Math.abs(a.rgb[i + 2]! - b.rgb[i + 2]!),
    );
    if (d > by) off++;
    if (d > worst) worst = d;
  }
  return { share: off / (a.width * a.height), worst };
}
/**
 * Ink one picture has where the other has NONE within a pixel — "where the ink
 * is", which anti-aliasing and a hairline's minimum width cannot move.
 */
function nearMiss(a: Raster, b: Raster, dark = 200, faint = 250): number {
  let n = 0;
  const lum = (r: Raster, x: number, y: number): number => {
    const i = (y * r.width + x) * 3;
    return Math.min(r.rgb[i]!, r.rgb[i + 1]!, r.rgb[i + 2]!);
  };
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (lum(a, x, y) >= dark) continue;
      let found = false;
      for (let dy = -1; dy <= 1 && !found; dy++) {
        for (let dx = -1; dx <= 1 && !found; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < b.width && yy < b.height && lum(b, xx, yy) < faint) found = true;
        }
      }
      if (!found) n++;
    }
  }
  return n;
}

/** Ink inside a band of the paper, in paper inches from the edge. */
function inkInBand(r: Raster, inches: { left: number; right: number; top: number; bottom: number }): number {
  let n = 0;
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      const inMargin =
        x < inches.left * DPI - 1 ||
        x >= r.width - inches.right * DPI + 1 ||
        y < inches.top * DPI - 1 ||
        y >= r.height - inches.bottom * DPI + 1;
      if (!inMargin) continue;
      const i = (y * r.width + x) * 3;
      if (Math.min(r.rgb[i]!, r.rgb[i + 1]!, r.rgb[i + 2]!) < 200) n++;
    }
  }
  return n;
}

const PAGE: PaperArea = { min: { x: 0, y: 0 }, max: { x: 12, y: 9 } };
const FULL = { width: 12 * DPI, height: 9 * DPI };

/**
 * The tolerance, MEASURED rather than chosen (2026-10-07, these seven cases at
 * 50 dpi): pdf.js and poppler disagree by more than 96 levels on 0.26% of the
 * page for weighted work, 0% under a margin clip, and **0.96% with lineweights
 * OFF** — the worst, because a hairline is a quarter of a pixel here and pdf.js
 * draws a stroke no thinner than one device pixel where poppler draws it as a
 * faint grey. Both are faithful rasters of a line a screen cannot resolve; the
 * PRINTER draws it at its own resolution. The cap is above the worst with room,
 * while a wrong colour, a missing line or an unclipped margin moves thousands.
 *
 * ⚠ The STRONG claim is `nearMiss`, not this: every dark pixel in either picture
 * has ink within one pixel in the other — measured 0 both ways in every case.
 */
const EDGE_SHARE = 0.015;

const BLOCK =
  typeof tools === "string" ? `the preview against poppler — NOT COMPARED: ${tools}` : "the preview against poppler";

describe.skipIf(typeof tools === "string")(BLOCK, () => {
  const cases: [string, PlotJob, (d: Drawing, l: Layout) => void][] = [
    ["colour, with weights", { ink: "color" }, () => {}],
    ["GREY ink", { ink: "gray" }, () => {}],
    ["MONO ink", { ink: "mono" }, () => {}],
    ["lineweights OFF", { ink: "color", lineweights: false }, () => {}],
    ["MARGINS clip", { ink: "color", margins: { top: 1, right: 0.5, bottom: 1.5, left: 2 } }, () => {}],
    [
      "a PEN TABLE",
      { ink: "color" },
      (d, l) => {
        d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
        l.plotStyleTable = "mono.ctb";
      },
    ],
    [
      "ARCH-A paper, fitted, offset, scaled weights",
      {
        ink: "color",
        paper: { width: 12, height: 9 },
        outputScale: 0.5,
        placement: { centered: false, offsetX: 1, offsetY: 2 },
        scaleLineweights: true,
      },
      () => {},
    ],
  ];

  it.each(cases)("%s — the preview's pixels are poppler's", async (_name, job, extra) => {
    const { d, l } = sheet((d, l) => {
      drawn(d);
      extra(d, l);
    });
    const composed = await composePlot(d, l, job);
    if (!composed.ok) throw new Error(composed.message);
    const theirs = poppler(composed.bytes);
    const ours = await preview(d, l, job, PAGE, FULL);
    expect([ours.width, ours.height]).toEqual([theirs.width, theirs.height]);
    // ⚠⚠ WHERE THE INK IS: every dark pixel in either picture has ink within
    // one pixel in the other. Measured 0 and 0 in every case.
    expect(nearMiss(ours, theirs), "ink in the preview that poppler does not draw").toBe(0);
    expect(nearMiss(theirs, ours), "ink poppler draws that the preview does not").toBe(0);
    const { share } = differ(ours, theirs);
    expect(share, `${(share * 100).toFixed(3)}% of pixels disagree`).toBeLessThan(EDGE_SHARE);
    expect(inked(ours)).toBeGreaterThan(500);
    if (job.ink === "color" && !l.plotStyleTable) {
      expect(chroma(ours)).toBeGreaterThan(200);
      expect(chroma(theirs)).toBeGreaterThan(200);
    } else {
      // ⚠ Grey, mono and a monochrome table put NO colour on the paper — in
      // either renderer's picture.
      expect(chroma(ours)).toBeLessThan(16);
      expect(chroma(theirs)).toBeLessThan(16);
    }
    if (job.margins) {
      // ⚠ The clip: nothing in the margin band, in either picture, while the
      // diagonal line was drawn straight through it.
      expect(inkInBand(ours, job.margins)).toBe(0);
      expect(inkInBand(theirs, job.margins)).toBe(0);
    }
  });

  it("⚠ a WINDOW — the paper's corner is not the origin, and the preview still lands on poppler's pixels", async () => {
    // `pdfPicture` maps paper → points from the PAGE's own minimum corner; with
    // a window that corner is (2, 1), so a mapping that assumed zero would draw
    // the wrong part of the file. 8 × 6 inches → 400 × 300 at 50 dpi.
    const { d, l } = sheet((d) => drawn(d));
    const job: PlotJob = { ink: "color", window: { min: { x: 2, y: 1 }, max: { x: 10, y: 7 } } };
    const page = plotPaperRect(l, job);
    expect(page).toEqual({ min: { x: 2, y: 1 }, max: { x: 10, y: 7 } });
    const composed = await composePlot(d, l, job);
    if (!composed.ok) throw new Error(composed.message);
    const theirs = poppler(composed.bytes);
    const ours = await preview(d, l, job, page, { width: 8 * DPI, height: 6 * DPI });
    expect([ours.width, ours.height]).toEqual([theirs.width, theirs.height]);
    expect(inked(ours)).toBeGreaterThan(300);
    expect(nearMiss(ours, theirs)).toBe(0);
    expect(nearMiss(theirs, ours)).toBe(0);
    expect(differ(ours, theirs).share).toBeLessThan(EDGE_SHARE);
  });

  it("⚠ lineweights OFF really is thinner — the case is not vacuous", async () => {
    // ⚠ At 200 dpi: at 50 every weight here is within a pixel or two, and the
    // one-device-pixel minimum makes ON and OFF the same picture.
    const { d, l } = sheet((d) => drawn(d));
    const big = { width: FULL.width * 4, height: FULL.height * 4 };
    const on = await preview(d, l, { ink: "color" }, PAGE, big);
    const off = await preview(d, l, { ink: "color", lineweights: false }, PAGE, big);
    expect(inked(off)).toBeLessThan(inked(on) * 0.6);
  });

  it("⚠⚠ a ZOOMED region is the same pixels as that part of a full page drawn at the same scale", async () => {
    // The paper→points mapping and pdf.js's viewport offsets, held: the region
    // [2,4]–[5,8] inches at 4× the page's pixels, against the same rectangle
    // cut out of a whole page drawn at 4×.
    const { d, l } = sheet((d) => drawn(d));
    const job: PlotJob = { ink: "color" };
    const k = 4;
    const whole = await preview(d, l, job, PAGE, { width: FULL.width * k, height: FULL.height * k });
    const area: PaperArea = { min: { x: 2, y: 4 }, max: { x: 5, y: 8 } };
    const w = 3 * DPI * k;
    const h = 4 * DPI * k;
    const part = await preview(d, l, job, PAGE, { width: w, height: h }, area);
    // The rectangle in the whole page: x from 2in, y from the TOP (9 − 8 = 1in).
    const x0 = 2 * DPI * k;
    const y0 = (9 - 8) * DPI * k;
    const cut = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      const from = ((y0 + y) * whole.width + x0) * 3;
      cut.set(whole.rgb.subarray(from, from + w * 3), y * w * 3);
    }
    // Measured: 0.055% of pixels differ by more than 24 levels (worst 39) —
    // anti-aliasing at tile seams, never a displaced line.
    const { share, worst } = differ(part, { width: w, height: h, rgb: cut }, 48);
    expect(share, `worst ${worst}`).toBeLessThan(0.0005);
    expect(nearMiss(part, { width: w, height: h, rgb: cut })).toBe(0);
    expect(inked(part)).toBeGreaterThan(1000);
  });
});

describe("⚠⚠ the preview composes the bytes the PDF button writes and Print spools", () => {
  it("the same job is the same file, byte for byte, through all three doors", async () => {
    // ⚠ pdf-lib stamps a creation date, so the clock is held for all three.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 7, 9)));
    try {
      const { d, l } = sheet((d) => drawn(d));
      const job: PlotJob = {
        ink: "gray",
        margins: { top: 1, right: 1, bottom: 1, left: 1 },
        stamp: { enabled: true, layoutName: true },
        stampValues: { layoutName: "Check" },
      };
      let previewed: Uint8Array | null = null;
      await pdfPicture(d, l, job, PAGE, 72, async (bytes) => {
        previewed = bytes;
        return { widthPt: 0, heightPt: 0, draw: async () => null as unknown as HTMLCanvasElement, close: () => {} };
      });
      written.length = 0;
      const pdf = await writePlot(d, l, { ...job, outPath: "/nowhere/check.pdf" });
      expect(pdf.ok, pdf.message).toBe(true);
      let spooled: Uint8Array | null = null;
      usePrintInBrowser(async (bytes) => {
        spooled = bytes;
        return "dialog";
      });
      try {
        const printed = await printPlot(d, l, "any", { ...job, copies: 2 });
        expect(printed.ok, printed.message).toBe(true);
      } finally {
        usePrintInBrowser(null);
      }
      const same = (x: Uint8Array | null, y: Uint8Array | null): boolean =>
        !!x && !!y && x.length === y.length && x.every((b, i) => b === y[i]);
      expect(previewed).not.toBeNull();
      expect(written).toHaveLength(1);
      expect(same(previewed, written[0]!), "the preview and the PDF button wrote different files").toBe(true);
      expect(same(previewed, spooled), "the preview and Print spooled different files").toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
