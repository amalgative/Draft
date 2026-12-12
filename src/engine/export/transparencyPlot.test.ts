import { describe, expect, test } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { fitCamera, paintPlotPreview, sheetRect } from "./plotCanvas";
import { plotLayoutToPdf } from "./plotPdf";
import { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type EntityId,
} from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";

/**
 * §7.1's TRANSPARENCY on the PAPER — the preview canvas and the PDF.
 *
 * ⚠⚠ **A drawing that dims on screen and plots solid is the failure this whole
 * area keeps producing**, and it is worse than plotting nothing: a check print
 * of a half-transparent `NOT FOR CONSTRUCTION` stamp comes out as an opaque bar
 * over the drawing it is stamped on, and nothing says so.
 *
 * ⚠ Both sinks in one file on purpose. They reach the same answer by different
 * routes — a canvas alpha COMPOSES with what is set, a PDF `ExtGState` REPLACES
 * it — so a fix written for one is not a fix for the other, and testing only the
 * preview would be testing the half a drafter does not sign.
 */

/** A sheet with one paper-space line on a layer at half transparency. */
function sheetWithTransparentLayer(transparency: number | undefined) {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  if (transparency !== undefined) d.updateLayer("0", { transparency });
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 1), d.activeLayer));
  return { d, layout };
}

interface Op {
  op: string;
  alpha: number;
}

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const stack: number[] = [];
  const record = (op: string) => () => void ops.push({ op, alpha: fake.globalAlpha });
  const noop = () => {};
  const fake = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "",
    textBaseline: "",
    globalAlpha: 1,
    save: () => void stack.push(fake.globalAlpha),
    restore: () => void (fake.globalAlpha = stack.pop() ?? 1),
    stroke: record("stroke"),
    fill: record("fill"),
    fillText: record("fillText"),
    fillRect: record("fillRect"),
    drawImage: record("drawImage"),
    setTransform: noop,
    translate: noop,
    rotate: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    setLineDash: noop,
    strokeRect: noop,
    clearRect: noop,
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  return { ctx: fake as unknown as CanvasRenderingContext2D, ops };
}

/**
 * A sheet carrying one block reference on a half-transparent layer, with one
 * entity inside the definition.
 */
function sheetWithBlockContent(inner: Entity) {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.updateLayer("0", { transparency: 0.5 });
  d.setBlocks([{ id: "DOOR", name: "DOOR", basePoint: pt(0, 0), entities: [inner] }]);
  d.add({
    id: d.nextId(),
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("DOOR", pt(4, 4)),
  } as Entity);
  return { d, layout };
}

/** The alpha in force at every ink stroke — the sheet's own frame is a fill. */
function strokeAlphas(transparency: number | undefined): number[] {
  const { d, layout } = sheetWithTransparentLayer(transparency);
  const { ctx, ops } = recordingContext();
  paintPlotPreview(ctx, d, layout, fitCamera(sheetRect(layout), 800, 600));
  return ops.filter((o) => o.op === "stroke").map((o) => o.alpha);
}

describe("a block reference on the paper", () => {
  const inner = (over: Partial<Entity> = {}): Entity =>
    ({ ...makeLine("inner" as EntityId, pt(0, 0), pt(10, 0), "0"), ...over }) as Entity;

  const alphasOf = (e: Entity): number[] => {
    const { d, layout } = sheetWithBlockContent(e);
    const { ctx, ops } = recordingContext();
    paintPlotPreview(ctx, d, layout, fitCamera(sheetRect(layout), 800, 600));
    return ops.filter((o) => o.op === "stroke").map((o) => o.alpha);
  };

  test("⚠ a ByBlock part takes the reference's, exactly once", () => {
    // Non-vacuity for the override below, and the case the corpus is made of.
    expect(alphasOf(inner())).toEqual([0.5]);
  });

  test("⚠⚠ a part that OVERRIDES the reference keeps its own on the paper", () => {
    /**
     * ⚠⚠ **`plotPrimitives` stamps the context's transparency onto whatever it
     * produced, and the stamp must not overwrite a value already there.**
     * `plotChild` recurses through that same function with the CHILD's ink, so
     * the child's primitives arrive stamped — an assignment instead of the
     * `??` gives every part of every reference the reference's transparency
     * and silently deletes §7.4's override, on paper only.
     */
    expect(alphasOf(inner({ transparency: 0 }))).toEqual([1]);
  });
});

describe("the plot preview", () => {
  test("⚠⚠ a transparent layer's ink is drawn at the matching alpha", () => {
    const alphas = strokeAlphas(0.5);
    expect(alphas.length, "the fixture must draw something to measure").toBeGreaterThan(0);
    expect(alphas.every((a) => a === 0.5)).toBe(true);
  });

  test("⚠ an OPAQUE layer still draws at full alpha", () => {
    // Non-vacuity: a preview that dimmed everything would satisfy the test
    // above and be obviously wrong here.
    const alphas = strokeAlphas(undefined);
    expect(alphas.length).toBeGreaterThan(0);
    expect(alphas.every((a) => a === 1)).toBe(true);
  });

  test("⚠⚠ the alpha does not leak past the primitive that set it", () => {
    /**
     * ⚠⚠ **`CanvasSink.draw` has five early returns**, three of which `save()`
     * and two of which do not, so an alpha set inside the dispatch leaks on
     * some shapes and not others — which reads as *the sheet goes faint after
     * one particular object*. The restore is a `finally` around the whole
     * dispatch for that reason.
     */
    const { d, layout } = sheetWithTransparentLayer(0.5);
    // A second layer, opaque, drawn after the transparent one.
    d.addLayer({ ...d.layer("0")!, id: "OPAQUE", name: "OPAQUE", transparency: undefined });
    d.add(makeLine(d.nextId(), pt(1, 5), pt(35, 5), "OPAQUE"));
    const { ctx, ops } = recordingContext();
    paintPlotPreview(ctx, d, layout, fitCamera(sheetRect(layout), 800, 600));
    const alphas = ops.filter((o) => o.op === "stroke").map((o) => o.alpha);
    expect(alphas).toContain(0.5);
    expect(alphas).toContain(1);
  });
});

/**
 * Every alpha constant the finished page's `/ExtGState` resources declare.
 *
 * ⚠⚠ **`/ca` AND `/CA`, and the first draft of this looked only for `/ca` —
 * so it reported an EMPTY list for a file that carried the alpha correctly.**
 * pdf-lib maps `opacity` to `ca` (fills) and `borderOpacity` to `CA` (strokes),
 * and the sheet under test is made of strokes. *A measured absence is a claim
 * about the instrument until the instrument has been shown to be able to see
 * the thing.* The opaque case below is what shows it.
 *
 * ⚠ Read through the page's Resources rather than by grepping the bytes: the
 * document is saved with object streams, so the dictionary is compressed and a
 * text search finds nothing whatever the file says.
 */
async function alphaConstants(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  const resources = doc.getPage(0).node.Resources();
  const states = resources?.lookup(PDFName.of("ExtGState"));
  if (!(states instanceof PDFDict)) return [];
  const out: number[] = [];
  for (const [, value] of states.entries()) {
    const gs = doc.context.lookup(value);
    if (!(gs instanceof PDFDict)) continue;
    for (const key of ["ca", "CA"]) {
      const n = gs.lookup(PDFName.of(key));
      if (n instanceof PDFNumber) out.push(n.asNumber());
    }
  }
  return out;
}

/** The page's decompressed content stream — see `plotPdf.test.ts`. */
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
    const raw =
      stream instanceof PDFRawStream
        ? decodePDFRawStream(stream).decode()
        : (stream as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}

describe("the PDF", () => {
  test("⚠⚠ a transparent layer reaches the file as an alpha constant", async () => {
    const { d, layout } = sheetWithTransparentLayer(0.5);
    const { bytes } = await plotLayoutToPdf(d, layout);
    expect(await alphaConstants(bytes)).toContain(0.5);
    // ⚠ And it is actually SELECTED — a resource nothing references changes no
    // pixel, which is the shape of a fix that looks applied and is not.
    expect(await pageContent(bytes)).toMatch(/\/GS[-\w]*\s+gs/);
  });

  test("⚠ an OPAQUE sheet declares no alpha constant at all", async () => {
    /**
     * ⚠ Non-vacuity AND a bytes guarantee: a plot of a drawing that uses no
     * transparency must be the file it always was, so the opacity is passed
     * only where there is one rather than as a constant 1 on every call.
     */
    const { d, layout } = sheetWithTransparentLayer(undefined);
    const { bytes } = await plotLayoutToPdf(d, layout);
    expect(await alphaConstants(bytes)).toEqual([]);
  });
});
