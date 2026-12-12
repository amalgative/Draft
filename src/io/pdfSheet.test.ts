import { beforeAll, describe, expect, it } from "vitest";
import { openPdfSheet, DEFAULT_EXTRACT_CAP, type PdfSheet, type PdfjsLike } from "./pdfImport";
import type { Entity } from "../engine/scene/entity";
import {
  PDFDocument,
  PDFOperator,
  StandardFonts,
  degrees,
  lineTo,
  moveTo,
  stroke,
} from "pdf-lib";

/**
 * ⚠⚠ **§7.5b's CAP IS ONLY HONEST IF `countIn` AND `extractIn` DECIDE THE SAME
 * THINGS**, and that is what most of this file is for.
 *
 * A cap that refuses is worth nothing if the number it refuses on came from a
 * different rule than the one that would have built the entities: it either
 * refuses an area that would have extracted fine, or admits one that would not.
 * The two share `walkPage` for exactly that reason, and the agreement is
 * asserted here over many rectangles rather than assumed from the sharing.
 *
 * ## ⚠ What CANNOT be tested here, and is structural instead
 *
 * "`countIn` does not materialise entities" is not something this file can
 * observe — it would need an allocation counter. **It is guaranteed by the
 * signature instead: `countIn` is not given `nextId` or a layer, so there is
 * nothing it could build an entity out of.** That is a stronger guarantee than a
 * test, and it is the reason the two calls take different arguments.
 */

async function loadPdfjs(): Promise<PdfjsLike> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    import.meta.url,
  ).href;
  return pdfjs as unknown as PdfjsLike;
}

let pdfjs: PdfjsLike;
beforeAll(async () => {
  pdfjs = await loadPdfjs();
});

let counter = 0;
const nextId = () => `x${++counter}` as never;

/** A grid of `n` x `n` short strokes, one entity each, at a known pitch. */
function grid(n: number, pitch: number, origin = 20): PDFOperator[] {
  const ops: PDFOperator[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = origin + i * pitch;
      const y = origin + j * pitch;
      ops.push(moveTo(x, y), lineTo(x + 1, y + 1), stroke());
    }
  }
  return ops;
}

async function sheetOf(ops: PDFOperator[], rotation = 0, size: [number, number] = [600, 400]): Promise<PdfSheet> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(size);
  if (rotation) page.setRotation(degrees(rotation));
  page.pushOperators(...ops);
  return openPdfSheet(await doc.save(), pdfjs, 1);
}

describe("⚠⚠ the underlay's feed — §7.5b", () => {
  it("reports the sheet's size in drawing units, after /Rotate", async () => {
    const upright = await sheetOf([moveTo(0, 0), lineTo(1, 1), stroke()], 0, [600, 400]);
    expect([upright.width, upright.height]).toEqual([600, 400]);
    const turned = await sheetOf([moveTo(0, 0), lineTo(1, 1), stroke()], 270, [600, 400]);
    // ⚠ Swapped, because a quarter turn swaps them. A sheet reported upright
    // would size every underlay's canvas wrongly and blit it stretched.
    expect([turned.width, turned.height]).toEqual([400, 600]);
  });

  describe("⚠⚠ countIn and extractIn agree — the property the cap rests on", () => {
    const RECTS = [
      { minX: 0, minY: 0, maxX: 600, maxY: 400 },
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      { minX: 50, minY: 50, maxX: 250, maxY: 250 },
      { minX: 19, minY: 19, maxX: 41, maxY: 41 },
      { minX: 300, minY: 300, maxX: 400, maxY: 400 },
      { minX: -50, minY: -50, maxX: 0, maxY: 0 },
    ];

    for (const rotation of [0, 90, 270]) {
      it(`⚠ over six rectangles at /Rotate ${rotation}`, async () => {
        const sheet = await sheetOf(grid(12, 20), rotation);
        for (const rect of RECTS) {
          const counted = await sheet.countIn(rect);
          const got = await sheet.extractIn(rect, nextId, "0", { cap: 1e9 });
          expect(got.refused).toBe(false);
          expect(
            (got.entities as Entity[]).length,
            `countIn said ${counted} and extractIn built a different number for ${JSON.stringify(rect)}`,
          ).toBe(counted);
        }
      });
    }

    it("⚠ and the rectangles are not all the same answer — otherwise the agreement is vacuous", async () => {
      const sheet = await sheetOf(grid(12, 20));
      const counts = await Promise.all(RECTS.map((r) => sheet.countIn(r)));
      expect(new Set(counts).size, `every rectangle returned the same count: ${counts.join(",")}`).toBeGreaterThan(2);
      expect(Math.max(...counts)).toBe(144);
      expect(Math.min(...counts)).toBe(0);
    });
  });

  it("⚠⚠ refuses past the cap and NAMES the count", async () => {
    const sheet = await sheetOf(grid(12, 20)); // 144 entities
    const refused = await sheet.extractIn({ minX: 0, minY: 0, maxX: 600, maxY: 400 }, nextId, "0", { cap: 100 });
    expect(refused.refused).toBe(true);
    expect(refused.count, "§7.5b: the refusal names what it would have produced").toBe(144);
    expect(refused.cap).toBe(100);
    expect(refused.entities, "a refusal that returns entities has not refused").toBeUndefined();
  });

  it("⚠ a rectangle just under the cap still extracts", async () => {
    const sheet = await sheetOf(grid(12, 20));
    const ok = await sheet.extractIn({ minX: 0, minY: 0, maxX: 600, maxY: 400 }, nextId, "0", { cap: 144 });
    expect(ok.refused).toBe(false);
    expect(ok.entities).toHaveLength(144);
  });

  it("⚠⚠ the count is exact past the cap — the refusal cannot report the cap back", async () => {
    /**
     * The failure this catches is a plausible one: stop walking once the cap is
     * exceeded and report `cap + 1`. It bounds the work, and it makes the
     * refusal say "more than 100" while claiming to say "144". §7.5b asks for
     * the number, and a drafter deciding how much smaller to draw the rectangle
     * needs the real one.
     */
    const sheet = await sheetOf(grid(12, 20));
    for (const cap of [1, 10, 143]) {
      const r = await sheet.extractIn({ minX: 0, minY: 0, maxX: 600, maxY: 400 }, nextId, "0", { cap });
      expect(r.count, `cap ${cap} reported a truncated count`).toBe(144);
    }
  });

  it("⚠ ENCLOSED, not crossing — §3.1's window rule", async () => {
    const sheet = await sheetOf([moveTo(10, 10), lineTo(200, 10), stroke()]);
    // The rectangle covers the start of the line and not its end.
    expect(await sheet.countIn({ minX: 0, minY: 0, maxX: 100, maxY: 100 })).toBe(0);
    expect(await sheet.countIn({ minX: 0, minY: 0, maxX: 300, maxY: 100 })).toBe(1);
  });

  it("⚠ extracted entities land on the layer they are given, with the coordinates the sheet has", async () => {
    const sheet = await sheetOf([moveTo(10, 20), lineTo(30, 40), stroke()]);
    const got = await sheet.extractIn({ minX: 0, minY: 0, maxX: 600, maxY: 400 }, nextId, "Traced");
    expect(got.refused).toBe(false);
    const e = got.entities![0] as Entity & { vertices: { x: number; y: number }[] };
    expect(e.layerId).toBe("Traced");
    expect(e.vertices.map((v) => [v.x, v.y])).toEqual([
      [10, 20],
      [30, 40],
    ]);
  });

  it("⚠ text inside the rectangle comes out as text", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([600, 400]);
    page.pushOperators(moveTo(10, 10), lineTo(20, 20), stroke());
    page.drawText("A-101", { x: 300, y: 300, size: 12, font });
    const sheet = await openPdfSheet(await doc.save(), pdfjs, 1);

    const near = await sheet.extractIn({ minX: 250, minY: 250, maxX: 400, maxY: 350 }, nextId, "0");
    if (near.refused) throw new Error("the rectangle holding one string was refused");
    expect(near.textEntities, "the string was not taken").toBe(1);
    expect(near.entities).toHaveLength(1);

    const far = await sheet.extractIn({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, nextId, "0");
    if (far.refused) throw new Error("the rectangle holding one line was refused");
    expect(far.textEntities, "a string outside the rectangle was taken").toBe(0);
    expect(far.entities, "the line inside it was not").toHaveLength(1);
  });

  it("⚠⚠ render asks pdf.js for a viewport at the SCALE it was given", async () => {
    /**
     * §7.5b's cache is keyed on scale, so the one thing this call must not do is
     * ignore it — a sheet rendered at scale 1 and blitted at scale 8 is the
     * frozen-resolution failure the underlay exists to avoid, and it looks fine
     * until someone zooms.
     */
    const doc = await PDFDocument.create();
    doc.addPage([600, 400]).pushOperators(moveTo(0, 0), lineTo(10, 10), stroke());
    const bytes = await doc.save();

    const asked: number[] = [];
    const spy: PdfjsLike = {
      ...pdfjs,
      getDocument: (src) => {
        const inner = pdfjs.getDocument(src);
        return {
          promise: inner.promise.then((d) => ({
            numPages: d.numPages,
            getPage: async (n: number) => {
              const p = await d.getPage(n);
              return {
                ...p,
                view: p.view,
                rotate: p.rotate,
                getOperatorList: () => p.getOperatorList(),
                getTextContent: () => p.getTextContent(),
                getViewport: (o: { scale: number }) => {
                  asked.push(o.scale);
                  return p.getViewport(o);
                },
                render: () => ({ promise: Promise.resolve() }),
              };
            },
          })),
        };
      },
    };

    const sheet = await openPdfSheet(bytes, spy, 1);
    asked.length = 0; // the size probe at open is not what this asserts
    await sheet.render({}, 4);
    expect(asked, "render did not pass its scale through").toContain(4);
  });

  it("the default cap is the measured one", () => {
    // ⚠ Pinned so a change is a decision. §7.5b: ~7,000 entities is 30 fps.
    expect(DEFAULT_EXTRACT_CAP).toBe(5_000);
  });
});
