import { describe, expect, it, beforeAll } from "vitest";
import {
  importPdf,
  openPdfSheetOrReason,
  PDF_OVERDRAWN_CAUSES,
  type PdfjsLike,
  type PdfImportResult,
} from "./pdfImport";
import type { PolylineEntity, TextEntity } from "../engine/scene/entity";
import {
  PDFDocument,
  PDFOperator,
  moveTo,
  lineTo,
  closePath,
  stroke,
  endPath,
  clip,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  appendBezierCurve,
  degrees,
  StandardFonts,
} from "pdf-lib";

/**
 * ⚠⚠ **THE PDF READER'S ORACLE IS A PDF WHOSE CONTENT STREAM WE WROTE.**
 *
 * Every other importer test in this directory reads a file someone else made and
 * asserts the result looks reasonable. That cannot catch the failure this reader
 * is actually exposed to: pdf.js hands back a **packed path encoding that is
 * internal and unexported** (`DrawOPS` — see `pdfImport.ts`), so a renumbering in
 * any release turns `moveTo` into `lineTo` **with no type error and no crash**.
 * The import would succeed and produce a drawing joined to itself.
 *
 * So the fixtures here are built operator by operator with `pdf-lib` — already a
 * dependency, MIT, and a **different implementation by different authors** — with
 * literal coordinates written in this file. The assertion is not "the shape looks
 * right", it is **these exact numbers went in and these exact numbers came out**.
 *
 * ⚠ That is what makes this an oracle rather than a snapshot: pdf-lib does not
 * consult pdf.js and pdf.js does not consult pdf-lib. If the encoding shifts
 * under us, the coordinates stop matching and this file says so.
 *
 * ## ⛔⛔ AND HERE IS THE LIMIT OF THAT STRENGTH — read it in the same breath
 *
 * **An oracle proves two implementations agree about documents IT can
 * construct.** It says nothing about documents neither of them would write.
 *
 * ⛔ Three real exports from a PDF markup application crashed this reader while
 * every case below passed. `constructPath` arrived carrying `[null]`, the
 * unwrapping asked `typeof packed[0] === "object"`, and `typeof null === "object"`
 * — so `decodePath` was handed a null and the whole document was lost. **pdf-lib
 * never emits a null run, because nothing would write one on purpose.**
 *
 * ⚠⚠ **So this is not a coverage failure and must not be answered as one.**
 * Adding synthetic cases here — however many — cannot reach that class, because
 * every one of them is a document this file chose to build. Only a file somebody
 * else wrote varies the parameter nobody thinks to vary. `pdfRealFiles.test.ts`
 * is the other instrument, and the two answer different questions.
 *
 * ## ⚠ Read in raw PDF user space, deliberately
 *
 * No viewport, no page rotation, no y-flip (see the module header). A `cm` in the
 * stream is honoured and nothing else is applied, so the numbers below are the
 * numbers in the file.
 */

/**
 * ⚠ pdf.js is ESM with a worker, and vitest needs both told to it.
 * The legacy build is the one that runs outside a browser.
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

/** Build a one-page PDF from operators written here, verbatim. */
async function pdfOf(ops: PDFOperator[], size: [number, number] = [600, 400]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(size);
  page.pushOperators(...ops);
  return doc.save();
}

let counter = 0;
const nextId = () => `e${++counter}` as never;

async function importOps(ops: PDFOperator[]): Promise<PdfImportResult> {
  return importPdf(await pdfOf(ops), nextId, "0", pdfjs);
}

/**
 * ⚠ FILTERED BY TYPE, and it was not until text landed. A cast over the whole
 * entity list read a `TEXT` entity as a polyline and reported one more line than
 * the page drew — in the one test comparing geometry with text on against
 * geometry with text off, which is the test that existed to prove text costs no
 * geometry.
 */
const polys = (r: PdfImportResult) => r.entities.filter((e) => e.type === "polyline") as PolylineEntity[];
const xy = (p: PolylineEntity) => p.vertices.map((v) => [v.x, v.y]);

describe("⚠⚠ coordinates written into the stream are the coordinates that arrive", () => {
  it("a closed triangle keeps all three corners and its closure", async () => {
    const r = await importOps([moveTo(100, 100), lineTo(200, 100), lineTo(150, 180), closePath(), stroke()]);
    expect(polys(r)).toHaveLength(1);
    expect(xy(polys(r)[0]!)).toEqual([
      [100, 100],
      [200, 100],
      [150, 180],
    ]);
    expect(polys(r)[0]!.closed, "`h` did not survive the decode").toBe(true);
  });

  it("⚠ an OPEN path stays open — the closure flag is not decoration", async () => {
    // If `closed` were hardcoded true, the triangle above would still pass.
    const r = await importOps([moveTo(300, 100), lineTo(340, 140), lineTo(380, 100), stroke()]);
    expect(xy(polys(r)[0]!)).toEqual([
      [300, 100],
      [340, 140],
      [380, 100],
    ]);
    expect(polys(r)[0]!.closed).toBe(false);
  });

  it("⚠ two `m`s in one path are TWO polylines, not one joined run", async () => {
    /**
     * The exact failure a `DrawOPS` renumbering produces: a `moveTo` read as a
     * `lineTo` gives one entity spanning both, which still imports cleanly.
     */
    const r = await importOps([
      moveTo(10, 10),
      lineTo(20, 10),
      moveTo(50, 50),
      lineTo(60, 50),
      stroke(),
    ]);
    expect(polys(r), "the two subpaths were joined into one").toHaveLength(2);
    expect(xy(polys(r)[0]!)).toEqual([
      [10, 10],
      [20, 10],
    ]);
    expect(xy(polys(r)[1]!)).toEqual([
      [50, 50],
      [60, 50],
    ]);
  });

  it("⚠⚠ `cm` is applied, and `q`/`Q` puts it back", async () => {
    /**
     * 162k of these in the sample bid set. A reader that ignored `cm` would place this
     * first line at (0,0)–(50,0) and be wrong by the width of a sheet.
     */
    const r = await importOps([
      pushGraphicsState(),
      concatTransformationMatrix(2, 0, 0, 2, 10, 20), // scale 2, then translate
      moveTo(0, 0),
      lineTo(50, 0),
      stroke(),
      popGraphicsState(),
      moveTo(0, 0), // same coordinates, now OUTSIDE the transform
      lineTo(50, 0),
      stroke(),
    ]);
    expect(xy(polys(r)[0]!), "the cm was not applied").toEqual([
      [10, 20],
      [110, 20],
    ]);
    expect(xy(polys(r)[1]!), "the Q did not restore the CTM").toEqual([
      [0, 0],
      [50, 0],
    ]);
  });

  it("⚠⚠ a clip path is COUNTED and does not arrive as geometry", async () => {
    /**
     * The inverted risk from the module header: this is the one case where
     * ignoring an operator imports MORE than the drawing shows.
     */
    const r = await importOps([
      pushGraphicsState(),
      moveTo(0, 0),
      lineTo(100, 0),
      lineTo(100, 100),
      closePath(),
      clip(),
      endPath(),
      moveTo(10, 10),
      lineTo(20, 20),
      stroke(),
      popGraphicsState(),
    ]);
    expect(r.overdrawn.get("clip"), "the clip path was not noticed").toBe(1);
    expect(polys(r), "the clip boundary arrived as drawn linework").toHaveLength(1);
    expect(xy(polys(r)[0]!)).toEqual([
      [10, 10],
      [20, 20],
    ]);
    expect(r.overdrawn.get("not painted"), "the boundary was counted twice, under both causes").toBeUndefined();
  });

  it("⚠ a path painted with `n` and NO clip is invisible, and counted as its own thing", async () => {
    /**
     * ⚠ The control for the case above. pdf.js gives a clip boundary the paint
     * code `endPath`, so a reader that dropped every `endPath` path would pass
     * the clip test while silently discarding construction geometry under the
     * wrong name. These two tests only pass together if the cause is read, not
     * just the symptom.
     */
    const r = await importOps([moveTo(0, 0), lineTo(100, 100), endPath()]);
    expect(polys(r), "an unpainted path arrived as linework").toHaveLength(0);
    expect(r.overdrawn.get("not painted")).toBe(1);
    expect(r.overdrawn.get("clip"), "an unpainted path was reported as clipping").toBeUndefined();
  });

  it("⚠ a bézier is flattened, counted as approximated, and keeps its endpoints", async () => {
    const r = await importOps([moveTo(0, 0), appendBezierCurve(0, 100, 100, 100, 100, 0), stroke()]);
    expect(r.approximated, "a flattened curve was not reported").toBe(1);
    const pts = xy(polys(r)[0]!);
    expect(pts[0], "the curve did not start where it was told to").toEqual([0, 0]);
    expect(pts[pts.length - 1], "the endpoint moved").toEqual([100, 0]);
    expect(pts.length, "the curve was not actually flattened").toBeGreaterThan(2);
    // Every interior point sits inside the control hull, which a wrong
    // parameterisation would leave.
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(x).toBeLessThanOrEqual(100 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(75 + 1e-9); // a cubic reaches 3/4 of its control height
    }
  });

  it("⚠⚠ does not empty the caller's bytes — pdf.js detaches what it is given", async () => {
    /**
     * Measured on the real 26MB set before this was fixed: 26,256,838 bytes in,
     * **0 after**, with nothing thrown and nothing reported. A caller that kept
     * the source beside the drawing would have stored an empty file.
     */
    const bytes = await pdfOf([moveTo(0, 0), lineTo(1, 1), stroke()]);
    const before = bytes.byteLength;
    expect(before).toBeGreaterThan(0);
    await importPdf(bytes, nextId, "0", pdfjs);
    expect(bytes.byteLength, "the caller's array was detached").toBe(before);
    // And it is still readable, not merely still the right length.
    const again = await importPdf(bytes, nextId, "0", pdfjs);
    expect(again.entities).toHaveLength(1);
  });

  /**
   * ⚠⚠ **`/Rotate` — checked against pdf.js's own viewport transform.**
   *
   * All 21 pages of the real architectural set are `/Rotate 270` over a PORTRAIT
   * MediaBox, so a reader that skipped rotation would import every sheet on its
   * side at the right size, with nothing obviously wrong.
   *
   * ⚠ The oracle here is `getViewport().transform`, which pdf.js derives for its
   * own renderer without reference to this module. It lands in DEVICE space —
   * y down, origin top left — so the comparison flips one side rather than
   * trusting either convention. Both a rotation error and a translation error
   * show up; only a mistake made identically in both places would not, and the
   * two are written from different descriptions.
   */
  describe("pdfPageRotation", () => {
    const PROBES: Array<[number, number]> = [
      [0, 0],
      [100, 0],
      [0, 200],
      [173, 291],
    ];

    for (const rotation of [0, 90, 180, 270]) {
      it(`⚠ /Rotate ${rotation} lands where pdf.js's viewport says it does`, async () => {
        const [W, H] = [400, 700]; // portrait, like the real sheets
        const doc = await PDFDocument.create();
        const page = doc.addPage([W, H]);
        page.setRotation(degrees(rotation));
        for (const [x, y] of PROBES) page.pushOperators(moveTo(x, y), lineTo(x + 1, y), stroke());
        const bytes = await doc.save();

        // pdf.js's answer, in device space.
        const pdfDoc = await (
          pdfjs as unknown as {
            getDocument(s: { data: Uint8Array; isEvalSupported: boolean; useSystemFonts: boolean }): {
              promise: Promise<{ getPage(n: number): Promise<{ getViewport(o: { scale: number }): { width: number; height: number; transform: number[] } }> }>;
            };
          }
        ).getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false }).promise;
        const vp = (await (await pdfDoc.getPage(1)).getViewport({ scale: 1 }));
        const t = vp.transform;
        const theirs = PROBES.map(([x, y]) => {
          const dx = t[0]! * x + t[2]! * y + t[4]!;
          const dy = t[1]! * x + t[3]! * y + t[5]!;
          return [dx, vp.height - dy]; // device y-down → §1.1 y-up
        });

        const r = await importPdf(bytes, nextId, "0", pdfjs);
        const mine = polys(r).map((e) => [e.vertices[0]!.x, e.vertices[0]!.y]);
        expect(mine, "one probe per subpath did not survive").toHaveLength(PROBES.length);
        for (let i = 0; i < PROBES.length; i++) {
          expect(mine[i]![0], `x of probe ${i} at /Rotate ${rotation}`).toBeCloseTo(theirs[i]![0]!, 9);
          expect(mine[i]![1], `y of probe ${i} at /Rotate ${rotation}`).toBeCloseTo(theirs[i]![1]!, 9);
        }
      });
    }

    it("⚠ and the rotations are not all the same answer — the oracle discriminates", async () => {
      // Without this, four tests that all compared identity to identity would
      // pass and prove nothing.
      const seen = new Set<string>();
      for (const rotation of [0, 90, 180, 270]) {
        const doc = await PDFDocument.create();
        const page = doc.addPage([400, 700]);
        page.setRotation(degrees(rotation));
        page.pushOperators(moveTo(173, 291), lineTo(174, 291), stroke());
        const r = await importPdf(await doc.save(), nextId, "0", pdfjs);
        const v = polys(r)[0]!.vertices[0]!;
        seen.add(`${v.x.toFixed(3)},${v.y.toFixed(3)}`);
      }
      expect(seen.size, "the four rotations produced fewer than four positions").toBe(4);
    });
  });

  /**
   * ⚠⚠ **TEXT ARRIVES AS TEXT, AND FOUR OF SIX REAL PDFs HAVE NONE.**
   *
   * The oracle is the same as everywhere else here — pdf-lib writes a string at
   * a position written literally below, and the assertion is that the same
   * string comes back at the same place. ⚠ What it CANNOT test is the majority
   * case: a sheet whose lettering was outlined before the file was written
   * leaves nothing to recover, so `outlinedPages` is checked instead, and its
   * limit is that it counts pages rather than strings because that is all there
   * is to count.
   */
  describe("text", () => {
    async function withText(
      draw: (page: Awaited<ReturnType<typeof PDFDocument.create>> extends never ? never : any, font: unknown) => void,
      rotation = 0,
      size: [number, number] = [400, 600],
    ): Promise<Uint8Array> {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const page = doc.addPage(size);
      if (rotation) page.setRotation(degrees(rotation));
      draw(page, font);
      return doc.save();
    }

    const texts = (r: PdfImportResult) => r.entities.filter((e) => e.type === "text") as TextEntity[];

    it("⚠⚠ a string arrives as ONE entity at its baseline origin, not as glyph outlines", async () => {
      const bytes = await withText((page, font) => {
        page.drawText("A-101", { x: 120, y: 250, size: 18, font: font as never });
      });
      const r = await importPdf(bytes, nextId, "0", pdfjs);
      const t = texts(r);
      expect(t, "the string did not arrive as text").toHaveLength(1);
      expect(t[0]!.content).toBe("A-101");
      expect(t[0]!.at.x, "x moved").toBeCloseTo(120, 1);
      expect(t[0]!.at.y, "y moved — PDF's text origin is the baseline").toBeCloseTo(250, 1);
      expect(t[0]!.height, "the font size did not survive").toBeCloseTo(18, 1);
      expect(t[0]!.rotation).toBeCloseTo(0, 6);
      expect(r.textEntities).toBe(1);
      // ⚠ The point of the whole exercise: five characters, ONE entity.
      expect(r.entities, "glyph outlines came through as well").toHaveLength(1);
    });

    it("⚠ a rotated page puts text where it puts geometry — the same frame, not a second one", async () => {
      /**
       * Text and geometry are transformed by different code paths in this
       * module, so a page frame applied to one and not the other would place a
       * title block's lettering off its own sheet. Both are drawn at the SAME
       * point and asserted to land at the same point.
       */
      const bytes = await withText((page, font) => {
        page.pushOperators(moveTo(120, 250), lineTo(121, 250), stroke());
        page.drawText("A-101", { x: 120, y: 250, size: 18, font: font as never });
      }, 270);
      const r = await importPdf(bytes, nextId, "0", pdfjs);
      const t = texts(r)[0]!;
      const line = polys(r)[0]!;
      expect(t.at.x, "text and geometry landed in different frames").toBeCloseTo(line.vertices[0]!.x, 6);
      expect(t.at.y, "text and geometry landed in different frames").toBeCloseTo(line.vertices[0]!.y, 6);
      // And the page rotation reached the string's angle, not just its position.
      expect(Math.abs(t.rotation), "the string is still horizontal on a turned sheet").toBeCloseTo(Math.PI / 2, 3);
    });

    it("⚠ blank runs become nothing — a third of the sample bid set's items are whitespace", async () => {
      const bytes = await withText((page, font) => {
        page.drawText("   ", { x: 10, y: 10, size: 12, font: font as never });
        page.drawText("real", { x: 10, y: 40, size: 12, font: font as never });
      });
      const r = await importPdf(bytes, nextId, "0", pdfjs);
      expect(texts(r).map((t) => t.content), "an empty text entity is selectable and invisible").toEqual(["real"]);
    });

    it("⚠⚠ `outlinedPages` counts a page that drew and said nothing", async () => {
      const r = await importOps([moveTo(0, 0), lineTo(50, 50), stroke()]);
      expect(r.outlinedPages, "a drawn page with no text is where the lettering was lost").toBe(1);
      expect(r.textEntities).toBe(0);
    });

    it("⚠ and an EMPTY page is not outlined — both halves of the test matter", async () => {
      /**
       * Without the geometry half, every blank separator sheet in a bid set
       * would be reported as lost lettering, and the count would be noise.
       */
      const doc = await PDFDocument.create();
      doc.addPage([400, 600]);
      const r = await importPdf(await doc.save(), nextId, "0", pdfjs);
      expect(r.outlinedPages).toBe(0);
    });

    it("⚠ a page WITH text is not counted as outlined", async () => {
      const bytes = await withText((page, font) => {
        page.pushOperators(moveTo(0, 0), lineTo(50, 50), stroke());
        page.drawText("here", { x: 10, y: 10, size: 12, font: font as never });
      });
      const r = await importPdf(bytes, nextId, "0", pdfjs);
      expect(r.outlinedPages).toBe(0);
    });

    it("⚠⚠ text is not ALSO reported as unsupported — the report must not contradict the import", async () => {
      /**
       * Sample bid set page 1 reported `unsupported: {text: 91}` beside 88 `TEXT`
       * entities read from that same page. The count came from SHOW operators,
       * which are not strings, so it was never the number of anything lost.
       */
      const bytes = await withText((page, font) => {
        page.drawText("A-101", { x: 10, y: 10, size: 12, font: font as never });
      });
      const r = await importPdf(bytes, nextId, "0", pdfjs);
      expect(r.textEntities).toBe(1);
      expect(r.unsupported.get("text"), "the same string is imported and reported lost").toBeUndefined();
    });

    it("⚠ `text: false` drops the strings and keeps every line", async () => {
      const bytes = await withText((page, font) => {
        page.pushOperators(moveTo(0, 0), lineTo(50, 50), stroke());
        page.drawText("dropped", { x: 10, y: 10, size: 12, font: font as never });
      });
      const off = await importPdf(bytes, nextId, "0", pdfjs, { text: false });
      expect(texts(off)).toHaveLength(0);
      expect(polys(off), "turning text off cost geometry").toHaveLength(1);
      const on = await importPdf(bytes, nextId, "0", pdfjs);
      expect(texts(on)).toHaveLength(1);
      expect(polys(on).length, "the geometry differs with text on").toBe(polys(off).length);
    });
  });

  it("⚠⚠ the channel's KEYS are pinned — a rename is a decision, not a typo", () => {
    /**
     * §13.2's vocabulary is drafter-facing and shared with `svgImport.ts`. The
     * keys name the cause so a report can say "3 clips ignored" rather than "3
     * overdrawn", which a drafter can do nothing with. ⚠ Renaming one silently
     * would split the vocabulary again, which is the thing the channel was
     * created to stop.
     */
    expect([...PDF_OVERDRAWN_CAUSES]).toEqual(["clip", "not painted"]);
  });

  describe("⚠⚠ a refusal names its cause", () => {
    /**
     * ⚠ `null` for two causes is a message that names neither. A drafter asking
     * for page 50 of a twelve-page set was told the file could not be read —
     * which sends them to check a file that is fine. **The two need different
     * sentences because the drafter does different things with them.**
     */
    it("a page past the end says how many there are", async () => {
      const doc = await PDFDocument.create();
      for (let i = 0; i < 3; i++) doc.addPage([200, 200]);
      const r = await openPdfSheetOrReason(await doc.save(), pdfjs, 50);
      expect(r.ok).toBe(false);
      if (r.ok) throw new Error("unreachable");
      expect(r.reason).toBe("no-such-page");
      if (r.reason !== "no-such-page") throw new Error("unreachable");
      expect(r.pages, "the count a drafter needs to fix their input").toBe(3);
    });

    it("⚠ page 0, a negative and a fraction are all out of range, not unreadable", () => {
      // pdf.js answers every one of these with `Error("Invalid page request.")`
      // — no code, no field, just the sentence. The range is checked here so a
      // reworded message cannot turn a bad number into a broken file.
      return Promise.all(
        [0, -1, 1.5].map(async (n) => {
          const doc = await PDFDocument.create();
          doc.addPage([200, 200]);
          const r = await openPdfSheetOrReason(await doc.save(), pdfjs, n);
          expect(r.ok, `page ${n} opened`).toBe(false);
          if (r.ok) return;
          expect(r.reason, `page ${n} was called unreadable`).toBe("no-such-page");
        }),
      );
    });

    it("bytes that are not a PDF are unreadable, not a missing page", async () => {
      const r = await openPdfSheetOrReason(new Uint8Array([1, 2, 3, 4, 5]), pdfjs, 1);
      expect(r.ok).toBe(false);
      if (r.ok) throw new Error("unreachable");
      expect(r.reason).toBe("unreadable");
    });

    it("⚠ CONTROL — a page that IS there still opens", async () => {
      // Without this the three tests above pass on a reader that refuses
      // everything, which is the failure mode they are least able to see.
      const doc = await PDFDocument.create();
      doc.addPage([200, 300]);
      const r = await openPdfSheetOrReason(await doc.save(), pdfjs, 1);
      expect(r.ok).toBe(true);
      if (!r.ok) throw new Error("unreachable");
      expect([r.sheet.width, r.sheet.height]).toEqual([200, 300]);
    });
  });

  it("reports the page count it read", async () => {
    const r = await importOps([moveTo(0, 0), lineTo(1, 1), stroke()]);
    expect(r.pages).toBe(1);
  });
});
