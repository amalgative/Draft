import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importPdf, openPdfSheet, type PdfjsLike, type PdfPageLike } from "./pdfImport";
import type { EntityId } from "../engine/scene/entity";
import { privatePath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **ONE UNREADABLE PATH LOST THE WHOLE DOCUMENT, AND THREE REAL PDFs HIT IT.**
 *
 * `constructPath` carries its run either bare or inside a single-element
 * wrapper, and the reader unwrapped by asking `typeof packed[0] === "object"`.
 * **`typeof null === "object"`**, so a payload of `[null]` unwrapped to `null`
 * and `decodePath` threw `Cannot read properties of null`. Nothing caught it:
 * `importPdf` rejected and the drafter got no drawing at all.
 *
 * ⚠⚠ **It is ONE path in 91, on page 2 of four.** `sample.pdf` has 28 and never
 * meets it. That is why every fixture in `pdfImport.test.ts` — built operator by
 * operator with `pdf-lib` — passes with the defect present: **pdf-lib does not
 * emit a null run, because nothing would ever write one on purpose.**
 *
 * ## ⚠ WHY THIS FILE EXISTS BESIDE AN ORACLE THAT IS ALREADY GOOD
 *
 * `pdfImport.test.ts` is a genuine oracle — `pdf-lib` writes, `pdf.js` reads,
 * different authors. It is still **the wrong instrument for this class**: an
 * oracle proves the two agree about documents *it* can construct. **Seven real
 * PDFs sat in `~/Dev/Test files/PDF/` and no test had ever read one**, so the
 * only paths ever decoded were paths a test wrote.
 */
const CORPUS = privatePath("PDF/");
const MARKUP_PDFS = ["BB_test.pdf", "BB_dashes.pdf", "BB_tools.pdf"] as const;
const ALL = ["sample.pdf", ...MARKUP_PDFS] as const;

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `e${++n}` as EntityId;
};

/**
 * ⛔⛔ **THE GUARD THAT DOES NOT NEED THE CORPUS.**
 *
 * `PdfjsLike` is injectable precisely so the walker can be driven without a
 * file. This hands it the operator list an export from a PDF markup application
 * produces — a `constructPath` whose payload is `[null]` — and asserts the two
 * things that were both wrong: **it must not throw, and the unreadable record must
 * be COUNTED** rather than passed over in silence.
 *
 * ⚠ Without this, the fix would live only in a corpus-gated case and would stop
 * being tested on any machine without `~/Dev/Test files/PDF/`.
 */
const OPS = {
  constructPath: 91,
  endPath: 92,
  clip: 93,
  eoClip: 94,
  save: 95,
  restore: 96,
  transform: 97,
  showText: 98,
  showSpacedText: 99,
  paintImageXObject: 100,
  paintInlineImageXObject: 101,
} as const;

const stubPdfjs = (fnArray: number[], argsArray: unknown[]): PdfjsLike => {
  const page: PdfPageLike = {
    view: [0, 0, 612, 792],
    rotate: 0,
    getOperatorList: () => Promise.resolve({ fnArray, argsArray }),
    getTextContent: () => Promise.resolve({ items: [] }),
    getViewport: () => ({ width: 612, height: 792 }),
    render: () => ({ promise: Promise.resolve() }),
  };
  return {
    getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page) }) }),
    OPS: OPS as unknown as Record<string, number>,
  };
};

describe("⛔⛔ a constructPath payload of [null]", () => {
  it("does not throw, and the unreadable path is counted", async () => {
    const pdfjs = stubPdfjs([OPS.constructPath], [[OPS.endPath, [null], null]]);
    const r = await importPdf(new Uint8Array([1]), ids(), "0", pdfjs);
    expect(r.entities).toEqual([]);
    expect([...r.skipped], "a record that could not be read is §13.2's second channel").toEqual([
      ["path", 1],
    ]);
  });

  /**
   * ⚠ CONTROL — the wrapper form this heuristic exists FOR still unwraps. A fix
   * that simply stopped unwrapping would pass the case above and silently break
   * every ordinary path, so the two are asserted together.
   */
  it("⚠ CONTROL — a genuine wrapped run still decodes to geometry", async () => {
    // moveTo(0,0) lineTo(100,0) lineTo(100,50), using the reader's own packed
    // opcodes: DRAW_MOVE_TO = 0, DRAW_LINE_TO = 1.
    const run = [0, 0, 0, 1, 100, 0, 1, 100, 50];
    const pdfjs = stubPdfjs([OPS.constructPath], [[/* paint */ 0, [run], null]]);
    const r = await importPdf(new Uint8Array([1]), ids(), "0", pdfjs);
    expect(r.entities.length, "the wrapped run must still produce geometry").toBeGreaterThan(0);
    expect([...r.skipped]).toEqual([]);
  });
});

/**
 * ⚠⚠ **The skip is made to prove the absence** — a PDF directory present but
 * missing one of the four is a rename, and fails here rather than shrinking the
 * run.
 */
it("⚠⚠ the PDF corpus is all four or none", () => {
  if (!existsSync(CORPUS)) return;
  const missing = ALL.filter((f) => !existsSync(CORPUS + f));
  expect(missing, `${CORPUS} exists but is missing ${missing.join(", ")}`).toEqual([]);
});

withPrivate([CORPUS]).describe("⛔ real PDFs, through the real reader", () => {
  const loadPdfjs = async (): Promise<PdfjsLike> => {
    const m = await import("pdfjs-dist/legacy/build/pdf.mjs");
    (m as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc =
      new URL("../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
    return m as unknown as PdfjsLike;
  };

  it.each(MARKUP_PDFS)(
    "⛔ %s imports instead of throwing, and names the one path it could not read",
    async (name) => {
      const pdfjs = await loadPdfjs();
      const r = await importPdf(new Uint8Array(readFileSync(CORPUS + name)), ids(), "0", pdfjs);
      expect(r.pages).toBe(4);
      /**
       * ⚠ Before the fix this file produced NOTHING — `importPdf` rejected. The
       * assertion is deliberately a floor rather than an exact count: the point
       * is that a document arrives, and pinning 88 would break on any harmless
       * change to curve flattening. See `a-floor-under-remaining-work`.
       */
      expect(r.entities.length, "the whole document was lost to one null path").toBeGreaterThan(50);
      expect([...r.skipped], "exactly one unreadable path, counted not fatal").toEqual([["path", 1]]);
    },
    120_000,
  );

  /**
   * ⚠ CONTROL — `sample.pdf` has no null run, so it must report NOTHING skipped.
   * A reader that counted every path as skipped would satisfy the cases above.
   */
  it("⚠ CONTROL — a PDF without a null run skips nothing", async () => {
    const pdfjs = await loadPdfjs();
    const r = await importPdf(new Uint8Array(readFileSync(CORPUS + "sample.pdf")), ids(), "0", pdfjs);
    expect(r.pages).toBe(10);
    expect(r.entities.length).toBeGreaterThan(0);
    expect([...r.skipped]).toEqual([]);
  }, 120_000);
});

/**
 * ⛔⛔ **THE DOOR A DRAFTER WALKS THROUGH FOR A `.pdf` IS THE UNDERLAY, NOT
 * IMPORT.**
 *
 * `importPdf` is where this defect was found. What ships for a PDF is
 * `underlayCommands.ts` → `openPdfSheet` → `countIn` / `extractIn`, which reach
 * the SAME `walkPage` and the same `decodePath`.
 *
 * ## ⚠⚠ A CORRECTION, 2026-09-19: `importPdf` IS CALLED NOW
 *
 * This block said **"no command calls it — `IMPORT_FORMATS` offers DXF, DWG,
 * 3DM, SVG and STEP, and PDF is not among them"**, and concluded that the cases
 * above *"guard a function with no caller"*. That was measured and correct on
 * 2026-09-10. **It stopped being true when `.ai` import landed**: a modern
 * AI file is a PDF, and `aiImport.ts` routes `IMPORT`'s `.ai` row
 * straight into `importPdf`.
 *
 * ⚠ So the cases above now guard a reachable door — for `.ai`. **The reason
 * this block still exists is unchanged and is about `.pdf`**: the underlay is
 * the only way a PDF's geometry reaches a drawing, it shares `walkPage`, and a
 * fix proved only through `importPdf` would still be leaving that path
 * unguarded. This drives the shipped door on the real file.
 *
 * ⚠⚠ **A CORRECTION TO WHAT THIS FILE FIRST CLAIMED.** It said `countIn` was
 * asserted because *"merely asking how much geometry a page holds threw, before
 * the drafter had decided to extract anything"*. **No drafter ever asks:
 * `PdfSheet.countIn` has no production caller either** — a declaration, an
 * implementation and tests. `underlayCommands.ts` goes straight to `extractIn`,
 * and its docblock claimed otherwise until it was corrected alongside this.
 *
 * ⛔ **`extractIn` is the only reachable entry, and it is the one that matters
 * here.** `countIn` is still asserted, for a smaller and true reason: it is the
 * OTHER caller of `walkPage`, and `pdfSheet.test.ts` rests the cap on the two
 * agreeing — so a fix that repaired one and not the other would break that
 * property rather than this case.
 */
withPrivate([CORPUS]).describe("⛔⛔ the underlay path, which is the one that ships", () => {
  it("page 2 of BB_test.pdf counts and extracts instead of throwing", async () => {
    const m = await import("pdfjs-dist/legacy/build/pdf.mjs");
    (m as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc =
      new URL("../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
    const pdfjs = m as unknown as PdfjsLike;
    const bytes = new Uint8Array(readFileSync(CORPUS + "BB_test.pdf"));
    const whole = { minX: -1e9, minY: -1e9, maxX: 1e9, maxY: 1e9 } as never;

    // ⚠ Page 2 is where the null run is. Page 1 is the CONTROL: it always
    // worked, so a harness that broke everything would not look like a pass.
    const one = await openPdfSheet(bytes, pdfjs, 1);
    expect(await one.countIn(whole)).toBe(23);

    const two = await openPdfSheet(bytes, pdfjs, 2);
    expect(await two.countIn(whole), "counting alone threw before the fix").toBe(26);
    let id = 0;
    const got = await two.extractIn(whole, () => `u${++id}` as EntityId, "0");
    expect(got.refused).toBe(false);
    expect(got.count).toBe(26);
  }, 120_000);
});
