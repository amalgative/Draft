import { describe, expect, test } from "vitest";
import {
  CanvasSink,
  deviceToPaper,
  fitCamera,
  fontAtSize,
  paintPlotPreview,
  paperToDevice,
  sheetRect,
  zoomAt,
  type PreviewCamera,
} from "./plotCanvas";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine, makeText } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";
import { placedCorners } from "../scene/underlay";
import type { PlotRaster } from "./plotGeometry";

/**
 * §14 gap 4's VISUAL plot preview (spec.md §13.1a).
 *
 * The claim under test is not "something is drawn" — it is that what the canvas
 * draws is the PLOT rather than the screen, at the plot's own physical sizes.
 * A preview that disagrees with the PDF is worse than none, so most of what is
 * asserted here is agreement.
 */

interface Op {
  op: string;
  args: unknown[];
}

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  /**
   * Every op carries a SNAPSHOT of the style fields as they were when it ran.
   *
   * Reading them at the end would report only what the last primitive happened
   * to leave behind, which for a sheet with a hundred strokes on it is a claim
   * about the hundredth.
   */
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push({
        op,
        args: [
          ...args,
          {
            stroke: fake.strokeStyle,
            fill: fake.fillStyle,
            width: fake.lineWidth,
            font: fake.font,
            alpha: fake.globalAlpha,
          },
        ],
      });
    };
  const fake = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "",
    textBaseline: "",
    globalAlpha: 1,
    // §7.5b's raster page. `setTransform` rather than translate/rotate/scale,
    // because a reflection is not expressible as those three.
    setTransform: record("setTransform"),
    drawImage: record("drawImage"),
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    rotate: record("rotate"),
    beginPath: record("beginPath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    closePath: record("closePath"),
    rect: record("rect"),
    stroke: record("stroke"),
    fill: record("fill"),
    clip: record("clip"),
    setLineDash: record("setLineDash"),
    fillText: record("fillText"),
    fillRect: record("fillRect"),
    strokeRect: record("strokeRect"),
    clearRect: record("clearRect"),
    // A width proportional to the string, so alignment offsets are non-zero and
    // a mutation dropping one is visible.
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  return { ctx: fake as unknown as CanvasRenderingContext2D, ops };
}

/** The style snapshot the recorder appends to every op. */
function styleOf(op: Op): {
  stroke: string;
  fill: string;
  width: number;
  font: string;
  alpha: number;
} {
  return op.args[op.args.length - 1] as {
    stroke: string;
    fill: string;
    width: number;
    font: string;
    alpha: number;
  };
}

const CAM: PreviewCamera = { scale: 10, center: pt(5, 4), width: 200, height: 160 };

describe("the preview camera", () => {
  test("a FITTED camera shows the whole rect, and the limiting axis is whichever it is", () => {
    // ⚠ Both orientations, because one shape can only exercise one axis: a wide
    // sheet in a square window is limited by width and a tall one by height, and
    // a test with only the first cannot tell `min` from "always the width".
    const wide = fitCamera({ min: pt(0, 0), max: pt(40, 10) }, 400, 400);
    const tall = fitCamera({ min: pt(0, 0), max: pt(10, 40) }, 400, 400);

    // 400 px across 40 units, less two 6% margins.
    expect(wide.scale).toBeCloseTo((400 * 0.88) / 40, 6);
    expect(tall.scale).toBeCloseTo((400 * 0.88) / 40, 6);
    // And the whole rect is inside the canvas in BOTH directions.
    for (const [cam, rect] of [
      [wide, { min: pt(0, 0), max: pt(40, 10) }],
      [tall, { min: pt(0, 0), max: pt(10, 40) }],
    ] as const) {
      const a = paperToDevice(cam, rect.min);
      const b = paperToDevice(cam, rect.max);
      expect(Math.min(a.x, b.x)).toBeGreaterThan(0);
      expect(Math.max(a.x, b.x)).toBeLessThan(400);
      expect(Math.min(a.y, b.y)).toBeGreaterThan(0);
      expect(Math.max(a.y, b.y)).toBeLessThan(400);
    }
  });

  test("the camera is centred on the rect, which need not start at the origin", () => {
    // ⚠ A rect at the origin cannot tell "the centre of the rect" from "half its
    // size" — the two are the same number there.
    const cam = fitCamera({ min: pt(100, 50), max: pt(140, 90) }, 400, 400);
    expect(cam.center).toEqual({ x: 120, y: 70 });
  });

  test("the Y axis FLIPS: paper up is canvas down", () => {
    const above = paperToDevice(CAM, pt(5, 6));
    const below = paperToDevice(CAM, pt(5, 2));
    expect(above.y).toBeLessThan(below.y);
    // And x does not flip, which is what makes it a flip rather than a rotation.
    expect(paperToDevice(CAM, pt(7, 4)).x).toBeGreaterThan(paperToDevice(CAM, pt(3, 4)).x);
  });

  test("device and paper round-trip", () => {
    const p = pt(7.25, 1.5);
    const back = deviceToPaper(CAM, paperToDevice(CAM, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  test("zooming keeps the paper under the cursor UNDER the cursor", () => {
    // ⚠ Off-centre on both axes. Zooming about the canvas centre keeps the
    // centre fixed whatever the arithmetic does, so a centred fixture asserts
    // nothing at all.
    const at = pt(30, 140);
    const before = deviceToPaper(CAM, at);
    const zoomed = zoomAt(CAM, at, 2.5);
    const after = deviceToPaper(zoomed, at);
    expect(zoomed.scale).toBeCloseTo(25, 9);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
});

describe("a text style's font survives being re-sized", () => {
  test("the size is replaced and nothing else is", () => {
    expect(fontAtSize("italic 700 12px Helvetica Neue", 40)).toBe("italic 700 40px Helvetica Neue");
  });

  test("a string with no size gets one rather than being drawn at the last one", () => {
    expect(fontAtSize("Helvetica", 18)).toBe("18px sans-serif");
  });
});

describe("the sink draws PHYSICAL sizes, not zoomed ones", () => {
  /**
   * A camera whose pixels-per-paper-unit is deliberately NOT the sheet's
   * points-per-paper-unit. Equal, every px↔pt conversion is the identity and a
   * mutation dropping it survives.
   */
  /**
   * ⚠ And zoomed far enough in that the hairline is comfortably WIDER than the
   * one-pixel floor below. Fitted, every weight bottoms out at 1 px and this
   * whole group would assert the floor instead of the conversion.
   */
  const cam: PreviewCamera = { scale: 720, center: pt(0, 0), width: 400, height: 400 };
  const options = { pointsPerPaperUnit: 72 };

  test("a 0.00 mm lineweight plots as the HAIRLINE, not as nothing", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, options).draw({
      kind: "stroke",
      points: [pt(-1, 0), pt(1, 0)],
      dashes: [],
      lineweight: 0,
      color: "#123456",
    });
    const stroke = ops.find((o) => o.op === "stroke")!;
    // 0.25 pt — the plot's own hairline — at ten pixels per point.
    expect(styleOf(stroke).width).toBeCloseTo(2.5, 9);
    expect(styleOf(stroke).stroke).toBe("#123456");
  });

  test("a heavy lineweight is its millimetres, converted through points", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, options).draw({
      kind: "stroke",
      points: [pt(-1, 0), pt(1, 0)],
      dashes: [],
      lineweight: 2.54,
      color: "#000000",
    });
    // 2.54 mm = 0.1 in = 7.2 pt, at ten pixels per point.
    expect(styleOf(ops.find((o) => o.op === "stroke")!).width).toBeCloseTo(72, 6);
  });

  test("a hairline never falls below one pixel, however small the sheet is drawn", () => {
    const tiny: PreviewCamera = { scale: 0.5, center: pt(0, 0), width: 400, height: 400 };
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, tiny, options).draw({
      kind: "stroke",
      points: [pt(-1, 0), pt(1, 0)],
      dashes: [],
      lineweight: 0,
      color: "#000000",
    });
    expect(styleOf(ops.find((o) => o.op === "stroke")!).width).toBe(1);
  });
});

describe("plotted text", () => {
  const cam: PreviewCamera = { scale: 20, center: pt(0, 0), width: 400, height: 400 };

  test("the mask is painted in the PAPER's colour, and BEFORE the glyphs", () => {
    // Order is the whole feature: a mask painted after the text is a rectangle
    // over the words it exists to make readable.
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, { paperColor: "#fffdf7" }).draw({
      kind: "text",
      at: pt(0, 0),
      content: "SECTION A",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "baseline",
      color: "#202020",
      font: "400 1px Helvetica",
      background: true,
    });
    const maskAt = ops.findIndex((o) => o.op === "fillRect");
    const textAt = ops.findIndex((o) => o.op === "fillText");
    expect(maskAt).toBeGreaterThanOrEqual(0);
    expect(textAt).toBeGreaterThan(maskAt);
    expect(styleOf(ops[maskAt]).fill).toBe("#fffdf7");
    expect(styleOf(ops[textAt]).fill).toBe("#202020");
  });

  test("the mask box is FLIPPED into the canvas frame", () => {
    // ⚠ Two lines, because a one-line mask is symmetric about its own baseline —
    // its top and bottom edges are ±0.375 of the size — so the flipped and the
    // unflipped box are the same rectangle and neither the test above nor any
    // single-line fixture can tell them apart.
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, { paperColor: "#ffffff" }).draw({
      kind: "text",
      at: pt(0, 0),
      content: "FIRST\nSECOND",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "middle",
      color: "#000000",
      font: "400 1px Helvetica",
      background: true,
    });
    /**
     * size 20; the widest line measures 6 px per character, so 36; pad 2.5.
     *
     * ⚠⚠ **The box was 43 tall and covered the DESCENDERS rather than the
     * glyphs** — its top sat a quarter of a size above the baseline, so a
     * masked note plotted with whatever was behind it running through the
     * letters. It now reaches a full em of ascent, as the screen's does:
     * middle shift +4, top = 4 + 20 = 24, bottom = 4 − 28 − 5 = −29, so
     * 24 − (−29) + 5 = 58.
     */
    const [x, y, w, h] = ops.find((o) => o.op === "fillRect")!.args as number[];
    expect(x).toBeCloseTo(-2.5, 6);
    expect(w).toBeCloseTo(41, 6);
    expect(h).toBeCloseTo(58, 6);
    // The box's TOP edge in canvas coordinates: −(−31.5 + 58).
    expect(y).toBeCloseTo(-26.5, 6);
    // And it covers both baselines, which is what a mask is for.
    const baselines = ops.filter((o) => o.op === "fillText").map((o) => o.args[2] as number);
    for (const b of baselines) {
      expect(b).toBeGreaterThan(y);
      expect(b).toBeLessThan(y + h);
    }
  });

  test("no mask is painted when the text carries none", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, {}).draw({
      kind: "text",
      at: pt(0, 0),
      content: "PLAIN",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "baseline",
      color: "#000000",
      font: "400 1px Helvetica",
    });
    expect(ops.some((o) => o.op === "fillRect")).toBe(false);
    expect(ops.some((o) => o.op === "fillText")).toBe(true);
  });

  test("later lines are drawn BELOW earlier ones, which is the Y flip again", () => {
    // ⚠ Every other text fixture here is one line at the BASELINE, where the
    // vertical offset is exactly zero — so "flipped" and "not flipped" are the
    // same number and a mutation dropping the negation survives all of them.
    // Two lines and a middle anchor are what tell them apart.
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, {}).draw({
      kind: "text",
      at: pt(0, 0),
      content: "FIRST\nSECOND",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "middle",
      color: "#000000",
      font: "400 1px Helvetica",
    });
    const [first, second] = ops.filter((o) => o.op === "fillText");
    expect(first.args[0]).toBe("FIRST");
    expect(second.args[0]).toBe("SECOND");
    // A canvas grows downwards, so the second line has the LARGER y.
    expect(second.args[2] as number).toBeGreaterThan(first.args[2] as number);
    // And by exactly one line's advance at this size: 1 unit × 20 px × 1.4.
    expect((second.args[2] as number) - (first.args[2] as number)).toBeCloseTo(28, 6);
    // The middle anchor lifts BOTH lines, which is the shift being applied at
    // all rather than only the line advance.
    // ⚠ Was `20 × 0.35`. Two lines at size 20 shift by +4 in the plot frame,
    // so −4 on a canvas — the screen's own number, which the constant was not.
    expect(first.args[2] as number).toBeCloseTo(-4, 6);
  });

  test("rotation is NEGATED, because the canvas Y axis is the other way up", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, {}).draw({
      kind: "text",
      at: pt(0, 0),
      content: "N",
      height: 1,
      rotation: Math.PI / 6,
      hAlign: "left",
      vAlign: "baseline",
      color: "#000000",
      font: "400 1px Helvetica",
    });
    const rotate = ops.find((o) => o.op === "rotate")!;
    expect(rotate.args[0]).toBeCloseTo(-Math.PI / 6, 9);
  });

  test("the font is re-sized to the CAMERA, keeping the style's family", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, {}).draw({
      kind: "text",
      at: pt(0, 0),
      content: "T",
      height: 3,
      rotation: 0,
      hAlign: "left",
      vAlign: "baseline",
      color: "#000000",
      font: "italic 700 3px Courier",
    });
    // 3 paper units at 20 px per unit.
    expect(styleOf(ops.find((o) => o.op === "fillText")!).font).toBe("italic 700 60px Courier");
  });

  /**
   * §8.2's per-run formatting, ON THE PREVIEW.
   *
   * ⚠⚠ **`plotTextRuns.test.ts` asserts the LAYOUT and could not have caught
   * this.** It proves the segments come back with the right formats and
   * advances; a sink that walked them and drew every one in the base font would
   * satisfy every line of it. **Testing the ingredients is not testing the
   * wiring** — so the connecting line is asserted here, where the recorder can
   * see which font each `fillText` actually went out in.
   */
  test("⛔ each run is painted in its OWN face, not the style's", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, { paperColor: "#ffffff" }).draw({
      kind: "text",
      at: pt(0, 0),
      content: "ABCD",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "baseline",
      color: "#000000",
      font: "400 1px Helvetica",
      fontFamily: "Helvetica",
      // "AB" in the style's own face, "CD" bold.
      runs: [{ from: 2, to: 4, bold: true }],
    });
    const drawn = ops.filter((o) => o.op === "fillText");
    // TWO calls, because the line is two segments — one `fillText` of "ABCD"
    // is the defect this closes.
    expect(drawn.map((o) => o.args[0])).toEqual(["AB", "CD"]);
    // ⚠ 1 paper unit at 20 px per unit; the weight is the half that matters.
    expect(styleOf(drawn[0]).font).toBe("400 20px Helvetica");
    expect(styleOf(drawn[1]).font).toBe("normal 700 20px Helvetica");
  });

  test("⚠ a text with NO runs still makes exactly one call", () => {
    /**
     * The control. Without it, a sink that split every string into characters
     * would pass the test above, and the common case — every plain note on
     * every sheet — would cost one `fillText` per glyph.
     */
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, cam, { paperColor: "#ffffff" }).draw({
      kind: "text",
      at: pt(0, 0),
      content: "ABCD",
      height: 1,
      rotation: 0,
      hAlign: "left",
      vAlign: "baseline",
      color: "#000000",
      font: "400 1px Helvetica",
    });
    expect(ops.filter((o) => o.op === "fillText").map((o) => o.args[0])).toEqual(["ABCD"]);
  });
});

describe("a fill's islands are HOLES", () => {
  test("the fill rule is even-odd, so a boundary's winding does not matter", () => {
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, CAM, {}).draw({
      kind: "fill",
      loops: [
        [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)],
        [pt(3, 3), pt(6, 3), pt(6, 6), pt(3, 6)],
      ],
      color: "#884444",
    });
    const fill = ops.find((o) => o.op === "fill")!;
    expect(fill.args[0]).toBe("evenodd");
    // Both loops reached the path — an island silently dropped would fill solid.
    expect(ops.filter((o) => o.op === "closePath")).toHaveLength(2);
  });
});

describe("clips are balanced even when a loop is degenerate", () => {
  test("a two-point loop still saves, so the matching pop restores ITS state", () => {
    const { ctx, ops } = recordingContext();
    const sink = new CanvasSink(ctx, CAM, {});
    sink.pushClip([pt(0, 0), pt(1, 1)]);
    sink.popClip();
    expect(ops.filter((o) => o.op === "save")).toHaveLength(1);
    expect(ops.filter((o) => o.op === "restore")).toHaveLength(1);
    // And nothing was clipped to a line.
    expect(ops.some((o) => o.op === "clip")).toBe(false);
  });

  test("a real loop clips", () => {
    const { ctx, ops } = recordingContext();
    const sink = new CanvasSink(ctx, CAM, {});
    sink.pushClip([pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 4)]);
    sink.popClip();
    expect(ops.some((o) => o.op === "clip")).toBe(true);
  });
});

/** A drawing with a sheet, a border on it and a viewport onto a plan. */
function previewed() {
  const d = new Drawing("d1", "D");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(480, 0), d.activeLayer));
  d.add(makeCircle(d.nextId(), pt(240, 150), 60, d.activeLayer));
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 1), d.activeLayer));
  return { d, layout };
}

describe("the preview is the PLOT, not the screen", () => {
  test("a NON-PLOTTABLE layer is absent from the preview, as it is from the PDF", () => {
    // §7.1's plot flag is the sharpest test of which walk the canvas is using:
    // the layer is still VISIBLE, so a preview painted by the screen renderer
    // would show it.
    const { d, layout } = previewed();
    const cam = fitCamera(sheetRect(layout), 800, 600);

    const before = recordingContext();
    paintPlotPreview(before.ctx, d, layout, cam);
    const drawn = before.ops.filter((o) => o.op === "stroke").length;

    d.updateLayer("0", { plot: false });
    const after = recordingContext();
    paintPlotPreview(after.ctx, d, layout, cam);

    expect(drawn).toBeGreaterThan(0);
    expect(after.ops.filter((o) => o.op === "stroke")).toHaveLength(0);
    // Still visible on screen — the distinction the flag exists for.
    expect(d.layer("0")!.on).toBe(true);
  });

  test("MONOCHROME reaches the canvas, and it comes from the walk", () => {
    const { d, layout } = previewed();
    d.updateLayer("0", { color: "#c02020" });
    const cam = fitCamera(sheetRect(layout), 800, 600);

    const colour = recordingContext();
    paintPlotPreview(colour.ctx, d, layout, cam);
    const mono = recordingContext();
    paintPlotPreview(mono.ctx, d, layout, cam, { ink: "mono" });

    const strokes = (r: typeof colour) =>
      r.ops.filter((o) => o.op === "stroke").map((o) => styleOf(o).stroke);
    expect(strokes(colour)).toContain("#c02020");
    expect(strokes(mono).length).toBeGreaterThan(0);
    expect(strokes(mono).every((c) => c === "#000000")).toBe(true);
  });

  test("text too small to PLOT stays absent however far the preview is zoomed", () => {
    // ⚠ The rule that stops the preview lying. The threshold is a point on the
    // PAPER, so a 0.005-unit note is a smudge the PDF will not contain — and a
    // preview at 100× that rendered it would show a sheet nobody can print.
    const { d, layout } = previewed();
    d.add(makeText(d.nextId(), pt(4, 4), "tiny", 0.005, d.activeLayer));
    d.add(makeText(d.nextId(), pt(4, 8), "readable", 0.25, d.activeLayer));

    const fitted = fitCamera(sheetRect(layout), 800, 600);
    const close = { ...fitted, scale: fitted.scale * 100 };

    const shown = (cam: PreviewCamera) => {
      const r = recordingContext();
      paintPlotPreview(r.ctx, d, layout, cam, { pointsPerPaperUnit: 72 });
      return r.ops.filter((o) => o.op === "fillText").map((o) => o.args[0]);
    };

    expect(shown(fitted)).toEqual(["readable"]);
    expect(shown(close)).toEqual(["readable"]);
  });

  test("the sheet is painted, and the drawing is clipped to it", () => {
    const { d, layout } = previewed();
    const r = recordingContext();
    paintPlotPreview(r.ctx, d, layout, fitCamera(sheetRect(layout), 800, 600), {
      paperColor: "#ffffff",
      surfaceColor: "#1c1c1c",
    });
    const paper = r.ops.filter((o) => o.op === "fillRect");
    expect(styleOf(paper[0]).fill).toBe("#1c1c1c");
    expect(styleOf(paper[1]).fill).toBe("#ffffff");
    // The clip is pushed before any stroke and is a RECT, not a viewport loop.
    const clipAt = r.ops.findIndex((o) => o.op === "clip");
    const firstStroke = r.ops.findIndex((o) => o.op === "stroke");
    expect(clipAt).toBeGreaterThanOrEqual(0);
    expect(firstStroke).toBeGreaterThan(clipAt);
    expect(r.ops.some((o) => o.op === "rect")).toBe(true);
  });
});

/**
 * §7.5b's raster page: WHERE THE INK LANDS, not merely that something was drawn.
 *
 * ⚠⚠ **`mirrored` first, deliberately.** A placement that cannot say "reflected"
 * has shipped twice in this codebase in one day — §7.4's block references, and
 * `PlotRaster`'s own first draft, which carried `width`/`height` and was caught
 * only by going to reuse `placedCorners`. **It is the defect this project
 * produces most reliably, so it is the one a probe must check first.**
 *
 * ⚠ The expectation comes FROM `placedCorners` rather than from a second
 * computation of where the page should be. A property test that recomputes the
 * expected side with the code's own maths agrees with itself.
 */
const IMG = { width: 400, height: 200 } as unknown as CanvasImageSource & {
  width: number;
  height: number;
};

function raster(over: Partial<PlotRaster> = {}): PlotRaster {
  return {
    kind: "raster",
    at: pt(1, 2),
    rotation: 0,
    scale: 2,
    size: { width: 4, height: 3 },
    fade: 0.5,
    bytes: new Uint8Array([1]),
    mime: "image/jpeg",
    ...over,
  };
}

/** The matrix the sink handed the canvas, as [a,b,c,d,e,f]. */
function transformFor(r: PlotRaster): number[] {
  const { ctx, ops } = recordingContext();
  new CanvasSink(ctx, CAM, { image: () => IMG }).draw(r);
  const t = ops.find((o) => o.op === "setTransform");
  expect(t, "the sink drew no raster at all").toBeDefined();
  return (t as Op).args.slice(0, 6) as number[];
}

/** Where image pixel (px, py) lands on the device, under that matrix. */
const through = (m: number[], px: number, py: number) => ({
  x: m[0] * px + m[2] * py + m[4],
  y: m[1] * px + m[3] * py + m[5],
});

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("a raster page lands where its placement says", () => {
  test("⚠⚠ the image's THREE distinguishable corners land on the placed page", () => {
    // Image space runs y DOWN from the top-left; the page runs y UP from the
    // bottom-left. So the image's top-left is the page's (0, h) — corner 3 —
    // and getting that sign wrong plots the page upside down with every other
    // test still green.
    const r = raster();
    const m = transformFor(r);
    const page = placedCorners(r).map((p) => paperToDevice(CAM, p));
    near(through(m, 0, 0), page[3]);
    near(through(m, IMG.width, 0), page[2]);
    near(through(m, 0, IMG.height), page[0]);
  });

  test("⚠⚠ MIRRORED flips the handedness, and unmirrored does not", () => {
    // The determinant's SIGN is what a reflection is. A placement built from
    // translate/rotate/scale could not express this at all, which is why the
    // sink concatenates a matrix instead.
    const det = (m: number[]) => m[0] * m[3] - m[1] * m[2];
    expect(Math.sign(det(transformFor(raster({ mirrored: true }))))).toBe(
      -Math.sign(det(transformFor(raster()))),
    );
  });

  test("⚠ and a mirrored page still lands on ITS OWN placed corners", () => {
    // Flipping the handedness is not enough — it has to flip about the right
    // axis. Checked against `placedCorners`, which already knows.
    const r = raster({ mirrored: true });
    const m = transformFor(r);
    const page = placedCorners(r).map((p) => paperToDevice(CAM, p));
    near(through(m, 0, 0), page[3]);
    near(through(m, IMG.width, 0), page[2]);
    // ⚠ The third corner is not decoration. The two above both have py = 0, so
    // they never touch the matrix's y column — a mutant that dropped the
    // negation there was killed by ONE test out of four until this line existed.
    near(through(m, 0, IMG.height), page[0]);
  });

  test("⚠ ROTATION reaches the paper", () => {
    const r = raster({ rotation: 0.7 });
    const m = transformFor(r);
    const page = placedCorners(r).map((p) => paperToDevice(CAM, p));
    near(through(m, 0, 0), page[3]);
    near(through(m, IMG.width, 0), page[2]);
    near(through(m, 0, IMG.height), page[0]);
  });

  test("⚠ the FADE reaches the paper as alpha", () => {
    // §7.5b is what-you-see-is-what-you-get: a background printed at full
    // strength over a drawing faded on screen is a different sheet.
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, CAM, { image: () => IMG }).draw(raster({ fade: 0.25 }));
    const drawn = ops.find((o) => o.op === "drawImage");
    expect(drawn).toBeDefined();
    expect(styleOf(drawn as Op).alpha).toBe(0.25);
  });

  test("⚠⚠ with NO image lookup the sink draws nothing — and does not throw", () => {
    // The honest absence. A sink that threw here would turn a caller that had
    // not prepared pages into a failed plot rather than a plot without a
    // background.
    const { ctx, ops } = recordingContext();
    new CanvasSink(ctx, CAM, {}).draw(raster());
    expect(ops.some((o) => o.op === "drawImage")).toBe(false);
  });
});
