import { describe, expect, test } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";
import type { PlotStamp, PlotStampValues } from "../../ui/common/plotStamp";

/**
 * ⚠⚠ **A PLOT STAMP MAY NOT MOVE THE PLOT.**
 *
 * `plotStamp.ts` states the rule and this measures it. The constraint that
 * outranks every feature on this surface is that actual size is dimensionally
 * exact — and a stamp is the most plausible way to break it by accident, because
 * "make room for the stamp" is a reasonable-sounding thing for a composer to do
 * and the resulting print **still looks right**. Every line is in proportion,
 * the title block is in its corner, and a takeoff off it is wrong by a
 * percentage nobody can see.
 *
 * ⚠ **Measured as a PAIRED comparison**, the same sheet plotted twice, rather
 * than against remembered constants: what must hold is that the stamp changed
 * nothing, and only the pair can say that. `plotActualSize.test.ts` is what pins
 * the absolute numbers.
 */

/** The page's content stream, decoded — the same reader `plotActualSize` uses. */
async function streamOf(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents() as unknown as {
    size(): number;
    get(i: number): unknown;
  };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const s = doc.context.lookup(contents.get(i) as never);
    const raw =
      s instanceof PDFRawStream
        ? decodePDFRawStream(s).decode()
        : (s as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}

/** Every `x y m  x y l` in the stream — the stroked geometry, as drawn. */
function segments(stream: string): string[] {
  return [...stream.matchAll(/([\d.-]+)\s+([\d.-]+)\s+m\s+([\d.-]+)\s+([\d.-]+)\s+l/g)].map(
    (m) => `${m[1]},${m[2]}→${m[3]},${m[4]}`,
  );
}

async function pageOf(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  const doc = await PDFDocument.load(bytes);
  const p = doc.getPage(0);
  return { w: p.getWidth(), h: p.getHeight() };
}

const VALUES: PlotStampValues = {
  drawingName: "Ruler check",
  layoutName: "Sheet 1",
  date: "2026-08-14 09:30",
  login: "alice",
};
const STAMP: PlotStamp = {
  enabled: true,
  drawingName: true,
  layoutName: true,
  date: true,
  login: true,
};

/** An ARCH-D sheet carrying two lines of known length, plotted with or without. */
async function plotted(stamp?: PlotStamp) {
  const d = new Drawing("d", "Ruler check");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  // ⚠ TWO lengths, not one. A pipeline scaled by a constant passes any single
  // length check — `plotActualSize.test.ts`'s own lesson, and it applies to a
  // paired comparison exactly as much.
  d.add(makeLine(d.nextId(), pt(2, 2), pt(12, 2), d.activeLayer));
  d.add(makeLine(d.nextId(), pt(2, 5), pt(3, 5), d.activeLayer));
  const { bytes } = await plotLayoutToPdf(d, layout, {
    ...(stamp ? { stamp, stampValues: VALUES } : {}),
  });
  return bytes;
}

describe("⚠⚠ a stamp is ink on the paper and nothing else", () => {
  test("the PAGE is exactly the same size, stamped or not", async () => {
    const [plain, stamped] = await Promise.all([plotted(), plotted(STAMP)]);
    // 36 × 24 inches at 72 points to the inch, both times.
    expect(await pageOf(stamped)).toEqual(await pageOf(plain));
    expect((await pageOf(stamped)).w).toBe(36 * 72);
  });

  test("⚠⚠ EVERY DRAWN SEGMENT LANDS ON THE SAME POINT", async () => {
    const [plain, stamped] = await Promise.all([plotted(), plotted(STAMP)]);
    const before = segments(await streamOf(plain));
    const after = segments(await streamOf(stamped));
    // The vacuity guard: an empty list is equal to an empty list, and would
    // "prove" this over a sheet that drew nothing at all.
    expect(before.length, "the fixture drew no geometry").toBeGreaterThanOrEqual(2);
    expect(after).toEqual(before);
  });

  test("⚠ and the stamp DID reach the page — otherwise the two above are trivial", async () => {
    // The control. Everything here passes just as well for a stamp option that
    // is quietly ignored, which is the other way this could be wrong.
    const [plain, stamped] = await Promise.all([plotted(), plotted(STAMP)]);
    const plainText = await streamOf(plain);
    const stampedText = await streamOf(stamped);
    expect(stampedText.length).toBeGreaterThan(plainText.length);
    // pdf-lib writes a text-showing operator; the plain sheet has no text at all.
    expect(/\bTj\b/.test(stampedText)).toBe(true);
    expect(/\bTj\b/.test(plainText)).toBe(false);
  });

  test("⚠ a stamp switched on with nothing ticked writes NO text at all", async () => {
    // The empty-anchor case, end to end rather than only in the pure model.
    const stamped = await plotted({ enabled: true });
    expect(/\bTj\b/.test(await streamOf(stamped))).toBe(false);
  });

  test("⚠ the four corners put it in four different places", async () => {
    // Teeth against a corner that is read but not used — which would look
    // completely correct on the sheet a session happened to test.
    const where = async (corner: PlotStamp["corner"]) => {
      const s = await streamOf(await plotted({ ...STAMP, corner }));
      const m = /1\s+0\s+0\s+1\s+([\d.-]+)\s+([\d.-]+)\s+Tm/.exec(s);
      if (!m) throw new Error("no text matrix — the stamp was not drawn");
      return `${Number(m[1]).toFixed(1)},${Number(m[2]).toFixed(1)}`;
    };
    const seen = await Promise.all([
      where("bottom-left"),
      where("bottom-right"),
      where("top-left"),
      where("top-right"),
    ]);
    expect(new Set(seen).size, `corners collided: ${seen.join(" ")}`).toBe(4);
  });
});
