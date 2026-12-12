import { describe, expect, test } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream } from "pdf-lib";
import { plotTextTransform } from "./plotText";
import { facesNeeded, fontSubstitutionNote, standardFaceFor } from "./plotFont";
import { plotPrimitives, type PlotText } from "./plotGeometry";
import { CanvasSink } from "./plotCanvas";
import { plotLayoutToPdf } from "./plotPdf";
import { Drawing } from "../scene/drawing";
import { makeText } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { defaultDimStyles } from "../scene/dimStyle";
import { defaultTableStyles } from "../scene/tableStyle";
import { defaultTextStyles as textStyles } from "../scene/textStyle";
import { pt } from "../geometry/vec";

/**
 * §8.2's WIDTH FACTOR and OBLIQUE ANGLE, on paper — the last per-sink pair from
 * the screen-vs-plot audit.
 *
 * ⚠⚠ **The failure this closes.** `cssFont` cannot express either (CSS has no
 * width factor), so the screen applies them as a transform around the glyphs and
 * the plot applied nothing at all: a condensed style — the reason a drafter
 * chooses one — fitted long room names into a column on screen and plotted 25%
 * wider, over the next column. Nothing failed, because both renderers were
 * internally consistent and nothing compared them.
 *
 * ⚠ **The numbers are SHARED and the application is per sink.** So the tests
 * come in pairs: one that the shared transform is right, and one per sink that
 * it actually reaches the device.
 */

const CONDENSED = 0.8;
const OBLIQUE = 15;

function styled(over: Partial<ReturnType<typeof textStyles>[0]>) {
  return { ...textStyles()[0], ...over };
}

const context = (style: ReturnType<typeof textStyles>[0]) => ({
  color: "#000000",
  lineweight: 0.25,
  dashes: [],
  blocks: () => undefined,
  dimStyle: () => defaultDimStyles()[0],
  textStyle: () => style,
  tableStyle: () => defaultTableStyles()[0],
  formatMeasurement: (v: number) => String(v),
  tolerance: 0.25,
});

describe("the shared transform", () => {
  test("⚠ a plain style asks the sinks for nothing", () => {
    // The guard against pushing a matrix around every string on a sheet: an
    // ordinary drawing has neither field, and must cost neither.
    const flat = plotTextTransform({ widthFactor: 1, obliqueAngle: 0 } as PlotText);
    expect(flat).toEqual({ scaleX: 1, shear: 0, active: false });
    expect(plotTextTransform({} as PlotText).active, "an absent pair still asked").toBe(false);
  });

  test("⚠ a width factor scales X and leaves Y alone", () => {
    const t = plotTextTransform({ widthFactor: CONDENSED } as PlotText);
    expect(t).toEqual({ scaleX: CONDENSED, shear: 0, active: true });
  });

  test("⚠⚠ the shear is NEGATIVE tan, which is the screen's own sign", () => {
    // `textRenderer.ts:101` shears by `-tan(oblique)`. Getting this backwards
    // mirrors the slant rather than removing it, which reads as a font fault
    // and not a transform one — so the sign is asserted rather than the
    // magnitude alone.
    const t = plotTextTransform({ obliqueAngle: OBLIQUE } as PlotText);
    expect(t.shear).toBeCloseTo(-Math.tan((OBLIQUE * Math.PI) / 180), 12);
    expect(t.shear, "the slant leans the wrong way").toBeLessThan(0);
    expect(t.scaleX).toBe(1);
  });

  test("⚠ both together, because a style may set both", () => {
    const t = plotTextTransform({ widthFactor: CONDENSED, obliqueAngle: OBLIQUE } as PlotText);
    expect(t.scaleX).toBe(CONDENSED);
    expect(t.shear).toBeLessThan(0);
    expect(t.active).toBe(true);
  });
});

describe("the walk carries what the font string cannot", () => {
  const textEntity = (d: Drawing) => makeText(d.nextId(), pt(0, 0), "ROOM 101", 1, d.activeLayer);

  test("⚠⚠ a condensed style reaches the primitive", () => {
    const d = new Drawing("d", "D");
    const e = textEntity(d);
    const style = styled({ widthFactor: CONDENSED, obliqueAngle: OBLIQUE });
    const [prim] = plotPrimitives(e, context(style) as never) as PlotText[];
    expect(prim.kind).toBe("text");
    expect(prim.widthFactor, "the width factor never left the style").toBe(CONDENSED);
    expect(prim.obliqueAngle).toBe(OBLIQUE);
  });

  test("⚠ and a plain style adds no fields at all", () => {
    // Every existing expectation of a `PlotText` still has to hold, so the
    // identity case must be indistinguishable from before the fields existed.
    const d = new Drawing("d", "D");
    const [prim] = plotPrimitives(textEntity(d), context(styled({})) as never) as PlotText[];
    expect(prim.widthFactor).toBeUndefined();
    expect(prim.obliqueAngle).toBeUndefined();
  });
});

/**
 * The CANVAS sink — §14 gap 4's preview.
 *
 * ⚠ The recorder needs `transform`, which the older rig in `plotCanvas.test.ts`
 * does not stub: nothing called it until now. That is itself the finding in
 * miniature — a sink cannot be shown to apply a transform by a fake that has no
 * way to receive one.
 */
function recorder() {
  const ops: { op: string; args: number[] }[] = [];
  const rec =
    (op: string) =>
    (...args: unknown[]) =>
      void ops.push({ op, args: args as number[] });
  const fake = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "",
    textBaseline: "",
    save: rec("save"),
    restore: rec("restore"),
    translate: rec("translate"),
    rotate: rec("rotate"),
    transform: rec("transform"),
    scale: rec("scale"),
    beginPath: rec("beginPath"),
    moveTo: rec("moveTo"),
    lineTo: rec("lineTo"),
    closePath: rec("closePath"),
    rect: rec("rect"),
    stroke: rec("stroke"),
    fill: rec("fill"),
    clip: rec("clip"),
    setLineDash: rec("setLineDash"),
    fillText: rec("fillText"),
    fillRect: rec("fillRect"),
    clearRect: rec("clearRect"),
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  return { ctx: fake as unknown as CanvasRenderingContext2D, ops };
}

function paintOne(prim: PlotText) {
  const { ctx, ops } = recorder();
  new CanvasSink(ctx, { scale: 10, center: pt(0, 0), width: 200, height: 200 }, {
    paperColor: "#ffffff",
  }).draw(prim);
  return ops;
}

const TEXT: PlotText = {
  kind: "text",
  at: pt(0, 0),
  content: "ROOM 101",
  height: 1,
  rotation: 0,
  hAlign: "left",
  vAlign: "baseline",
  color: "#000000",
  font: "400 10px sans-serif",
};

describe("the preview canvas applies it", () => {
  test("⚠⚠ a condensed style is a horizontal scale around the glyphs", () => {
    const ops = paintOne({ ...TEXT, widthFactor: CONDENSED });
    const t = ops.find((o) => o.op === "transform");
    expect(t, "the canvas never received the width factor").toBeDefined();
    expect(t!.args.slice(0, 4)).toEqual([CONDENSED, 0, 0, 1]);
  });

  test("⚠ an oblique style shears, with the screen's sign", () => {
    const ops = paintOne({ ...TEXT, obliqueAngle: OBLIQUE });
    const t = ops.find((o) => o.op === "transform")!;
    expect(t.args[2]).toBeCloseTo(-Math.tan((OBLIQUE * Math.PI) / 180), 12);
  });

  test("⚠⚠ the transform comes BEFORE the glyphs, or it shapes nothing", () => {
    // Ordering is the whole of it. A transform pushed after `fillText` is a
    // transform that ran and did nothing, which no assertion on its arguments
    // would catch.
    const ops = paintOne({ ...TEXT, widthFactor: CONDENSED });
    const at = (op: string) => ops.findIndex((o) => o.op === op);
    expect(at("transform")).toBeGreaterThanOrEqual(0);
    expect(at("transform"), "the glyphs were drawn before the frame was shaped").toBeLessThan(
      at("fillText"),
    );
    // …and inside the save/restore, or it leaks onto the next primitive.
    expect(at("save")).toBeLessThan(at("transform"));
  });

  test("⚠ a plain style pushes no transform", () => {
    expect(paintOne(TEXT).some((o) => o.op === "transform")).toBe(false);
  });
});

/**
 * The PDF sink — the file that actually gets issued.
 *
 * Asserted on the CONTENT STREAM, because every other check passes with the
 * glyphs the wrong shape. `cm` is PDF's concatenate-matrix operator.
 */
async function streamOf(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents() as unknown as {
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

/** A sheet with one note on it, and the full plot result. */
async function plotted(style: ReturnType<typeof textStyles>[0]) {
  const d = new Drawing("d", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
  d.setActiveSpace(layout.id);
  d.add(makeText(d.nextId(), pt(4, 4), "ROOM 101", 0.5, d.activeLayer));
  d.setTextStyles([style]);
  return plotLayoutToPdf(d, layout);
}

/**
 * The same sheet, with §8.2's runs on the note.
 *
 * ⚠ A separate fixture rather than a parameter on `plotted`, so every existing
 * case above keeps calling exactly what it called before — an entity that
 * carries no `runs` key at all, which is the shape the whole file was written
 * against.
 */
async function plottedWithRuns(
  style: ReturnType<typeof textStyles>[0],
  runs?: { from: number; to: number; bold?: boolean }[],
  content = "ROOM 101",
) {
  const d = new Drawing("d", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
  d.setActiveSpace(layout.id);
  const t = makeText(d.nextId(), pt(4, 4), content, 0.5, d.activeLayer);
  d.add(runs ? { ...t, runs } : t);
  d.setTextStyles([style]);
  return plotLayoutToPdf(d, layout);
}

/** A sheet with one note on it, in the given style. */
async function sheetWith(style: ReturnType<typeof textStyles>[0]): Promise<string> {
  const d = new Drawing("d", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
  d.setActiveSpace(layout.id);
  d.add(makeText(d.nextId(), pt(4, 4), "ROOM 101", 0.5, d.activeLayer));
  d.setTextStyles([style]);
  const { bytes } = await plotLayoutToPdf(d, layout);
  return streamOf(bytes);
}

describe("the issued PDF applies it", () => {
  test("⚠⚠ a condensed style writes its scale into the page matrix", async () => {
    const stream = await sheetWith(styled({ widthFactor: CONDENSED }));
    // The shape matrix is `0.8 0 0 1 0 0 cm` — the one place the factor can be.
    expect(stream, "the PDF carried no width factor").toMatch(
      new RegExp(`${CONDENSED}\\s+0\\s+0\\s+1\\s+0\\s+0\\s+cm`),
    );
  });

  test("⚠ an oblique style writes a shear into it", async () => {
    const stream = await sheetWith(styled({ obliqueAngle: OBLIQUE }));
    const shear = -Math.tan((OBLIQUE * Math.PI) / 180);
    // Rounded as pdf-lib writes it; the sign is the part worth pinning.
    expect(stream).toMatch(/1\s+0\s+-0\.\d+\s+1\s+0\s+0\s+cm/);
    expect(shear).toBeLessThan(0);
  });

  test("⚠ a plain style writes no shape matrix", async () => {
    // The guard against asserting on a matrix that is always emitted: the
    // identity case must not produce one, or the two tests above prove only
    // that SOME `cm` exists.
    const stream = await sheetWith(styled({}));
    expect(stream).not.toMatch(/0\.8\s+0\s+0\s+1\s+0\s+0\s+cm/);
  });
});

/**
 * §8.2's FONT, on paper.
 *
 * ⚠⚠ **The PDF embedded `Helvetica` once and drew every string with it**, so a
 * bold title-block heading was bold on screen, bold in the PREVIEW, and regular
 * in the issued file. The preview agreeing with the screen while disagreeing
 * with the PDF is precisely what `plotPdf.ts`'s header says must not happen.
 *
 * ⚠ **Weight and slant are never approximated; the FAMILY may be.** A PDF
 * carries the standard 14 and a webview will not hand out a font binary, so the
 * ceiling is a look-alike — and the rule is that the sheet SAYS so.
 */
describe("choosing a PDF face", () => {
  const ask = (family: string, bold = false, italic = false) =>
    standardFaceFor({ family, bold, italic });

  test("⚠⚠ a sans stack does NOT become Times", () => {
    // The trap this function exists for: "sans-serif" contains "serif", so a
    // naive check plots every default style in the application as a serif.
    const c = ask('"Helvetica Neue", Helvetica, Arial, sans-serif');
    expect(c.familyName).toBe("Helvetica");
    expect(c.exact, "a Helvetica stack reported as a substitution").toBe(true);
  });

  test("⚠ bold and italic each pick their own face, and both together pick a third", () => {
    expect(ask("Arial").face).not.toBe(ask("Arial", true).face);
    expect(ask("Arial", true).face).not.toBe(ask("Arial", true, true).face);
    expect(ask("Arial", false, true).face).not.toBe(ask("Arial", true, true).face);
  });

  test("⚠ a serif and a monospace stack reach their own families", () => {
    expect(ask('"Times New Roman", serif').familyName).toBe("Times");
    expect(ask('"Courier New", monospace').familyName).toBe("Courier");
    expect(ask("Consolas, monospace").familyName).toBe("Courier");
  });

  test("⚠⚠ a family the standard set does not have is reported, not hidden", () => {
    // The honesty requirement. A silent substitution is how a drafter finds out
    // their title block changed after the sheet was issued.
    const c = ask("Futura, sans-serif");
    expect(c.familyName).toBe("Helvetica");
    expect(c.exact, "a look-alike passed itself off as the real family").toBe(false);
    expect(fontSubstitutionNote(["Futura, sans-serif"])).toContain("Futura");
  });

  test("⚠ the note names each family once, not each string", () => {
    // A sheet with four hundred notes on it must not report four hundred times.
    const note = fontSubstitutionNote(["Futura", "Futura", "Futura"])!;
    expect(note.match(/Futura/g)).toHaveLength(1);
    expect(fontSubstitutionNote([])).toBeNull();
  });

  test("⚠ the fallback face is always embedded, whatever the styles ask for", () => {
    // A style deleted between the pre-pass and the walk must not throw
    // mid-sheet: a missing note is worse than one in the wrong face.
    expect(facesNeeded([])).toContain(StandardFonts.Helvetica);
    expect(facesNeeded([{ family: "Courier", bold: true, italic: false }])).toContain(
      StandardFonts.Helvetica,
    );
  });
});

/**
 * The faces the page's text actually SELECTS, not the faces the file contains.
 *
 * ⚠⚠ **Embedding is not using, and the first version of this test could not
 * tell them apart.** The faces are embedded from the drawing's style TABLE
 * before the walk, so `Helvetica-Bold` is in the file whenever a bold style
 * exists — whether or not one glyph is drawn with it. Reverting the resolver so
 * every string drew in the fallback left all of it green.
 *
 * ⚠ So this reads the `Tf` operators out of the content stream and maps their
 * resource keys back through the page's font dictionary. That is the only place
 * the question "what did this text plot in" is actually answered.
 *
 * ⚠ And `JSON.stringify` on pdf-lib's objects yields nothing — an assertion
 * built on it passes whatever the file contains. They serialise through
 * `String`, which is what the PDF is written with.
 */
async function facesUsed(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  // key → BaseFont, e.g. "Helvetica-Bold-7098480789" → "Helvetica-Bold".
  const byKey = new Map<string, string>();
  const fonts = page.node.Resources()?.get(PDFName.of("Font")) as unknown;
  const dict = doc.context.lookup(fonts as never) as unknown as {
    entries(): [{ asString(): string }, unknown][];
  };
  for (const [k, ref] of dict.entries()) {
    const base = /\/BaseFont \/([A-Za-z-]+)/.exec(String(doc.context.lookup(ref as never)));
    if (base) byKey.set(k.asString().replace(/^\//, ""), base[1]);
  }

  const stream = await streamOf(bytes);
  const used = new Set<string>();
  for (const m of stream.matchAll(/\/([A-Za-z0-9-]+)\s+[\d.]+\s+Tf/g)) {
    const face = byKey.get(m[1]);
    if (face) used.add(face);
  }
  return [...used];
}

describe("the issued PDF uses the style's face", () => {
  test("⚠⚠ a bold style embeds and references a BOLD face", async () => {
    const { bytes } = await plotted(styled({ bold: true }));
    expect(await facesUsed(bytes), "the heading plotted regular").toEqual(["Helvetica-Bold"]);
  });

  test("⚠ and a plain style does not", async () => {
    // The half that makes the test above mean something: a file that embedded
    // every face would satisfy it while drawing with none of them.
    expect(await facesUsed((await plotted(styled({}))).bytes)).toEqual(["Helvetica"]);
  });

  /**
   * §8.2's per-run formatting, in the file.
   *
   * ⛔⛔ **These two exist because a mutant SURVIVED.** With the layout tests,
   * the entity-to-primitive test and the canvas wiring test all in place,
   * changing the PDF sink to draw every segment in the BASE face — restoring
   * the exact defect, for the one surface that reaches paper — failed nothing.
   * The preview showed bold and the sheet did not.
   *
   * ⚠⚠ And they belong HERE rather than in `plotPdf.test.ts`, where they were
   * first written and where they measured the wrong thing: counting DISTINCT
   * `Tf` resource keys says how many faces were selected and not WHICH, so it
   * could not tell a bold run from a second Helvetica. `facesUsed` above
   * already maps the keys back through the font dictionary, and its own note —
   * *"embedding is not using"* — is the same trap one level down. **The
   * instrument was already installed.**
   */
  test("⛔⛔ a BOLD RUN inside a plain style reaches a bold face", async () => {
    const { bytes } = await plottedWithRuns(styled({}), [{ from: 0, to: 4, bold: true }]);
    // Both, and in this order: "ROOM" is bold, " 101" is the style's own face.
    expect(await facesUsed(bytes), "the run plotted regular").toEqual([
      "Helvetica-Bold",
      "Helvetica",
    ]);
  });

  test("⚠⚠ THE CONTROL: the same text with no runs reaches ONE face", async () => {
    /**
     * Without it, a sink that drew every segment in a bold face — or that
     * selected a fresh resource per glyph — would satisfy the assertion above
     * while making every plain note on every sheet wrong.
     */
    expect(await facesUsed((await plottedWithRuns(styled({}))).bytes)).toEqual(["Helvetica"]);
  });

  /**
   * ⛔⛔ **The MEASURING half, and it survived a mutant that the face test
   * above could not see.** Drawing each segment in its own face while MEASURING
   * every one in the base face is `plotPdf`'s own documented trap — *"measuring
   * with Helvetica and drawing in Helvetica-Bold would centre every heading off
   * its own centre"* — one level down, per run instead of per style. The faces
   * would still come back correct; only the POSITIONS would be wrong.
   *
   * ⚠ So this asserts the ADVANCE between two segments, which is the one number
   * that depends on what the first was measured in. Bold is wider than regular,
   * so the same four characters must push the next segment further right when
   * they are bold — and under the mutant both are measured regular and the two
   * advances are equal.
   *
   * ⛔⛔ **"PLAN" rather than this file's usual "ROOM", and the reason is a
   * fixture that could not distinguish.** Written with "ROOM 101" this test
   * failed as `expected 111.276 to be greater than 111.276` — **"ROOM" is
   * exactly the same width in Helvetica and Helvetica-Bold**, and so are NOTE,
   * ISSUED, GRID, WWWW and SECTION. Measured across a dozen drafting words,
   * most UPPERCASE ones coincide; PLAN, AREA, DRAWN and SCALE differ. So a
   * bold-versus-regular assertion built on the obvious fixture proves nothing,
   * and it fails LOUDLY rather than passing — which is the only reason this was
   * found rather than shipped as coverage.
   */
  test("⛔⛔ a BOLD run advances the next segment by its BOLD width", async () => {
    const advance = async (bold: boolean): Promise<number> => {
      const { bytes } = await plottedWithRuns(styled({}), [{ from: 0, to: 4, bold }], "PLAN 101");
      const xs = [...(await streamOf(bytes)).matchAll(/1 0 0 1 (-?[\d.]+) -?[\d.]+ Tm/g)].map(
        (m) => Number(m[1]),
      );
      // Two segments: "ROOM" then " 101". The gap IS the first one's width.
      expect(xs.length, "the run did not split into two segments").toBe(2);
      return xs[1] - xs[0];
    };
    expect(await advance(true)).toBeGreaterThan(await advance(false));
  });

  test("⚠ a serif style reaches Times, not a bolded sans", async () => {
    const used = await facesUsed((await plotted(styled({ font: "Times, serif" }))).bytes);
    expect(used).toEqual(["Times-Roman"]);
  });

  test("⚠⚠ a substituted family is reported through `degraded`", async () => {
    const { degraded } = await plotted(styled({ font: "Futura, sans-serif" }));
    expect(degraded.join(" "), "the sheet substituted silently").toContain("Futura");
  });

  test("⚠ a family the set HAS is not reported", async () => {
    const { degraded } = await plotted(styled({ font: "Helvetica, Arial, sans-serif" }));
    expect(degraded.join(" ")).not.toContain("Helvetica, Arial");
  });
});
