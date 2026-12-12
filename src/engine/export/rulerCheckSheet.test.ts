import { describe, expect, test } from "vitest";
// ⚠ `@ts-expect-error` rather than `@ts-ignore`, the same escape hatch and for
// the same reason as `plotDrift.test.ts`: this repo has NO `@types/node`, and
// `tsconfig.json` is a DOM config over `include: ["src"]`. The day somebody adds
// the types this becomes an unused-directive ERROR and gets removed.
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { deviceInk, pageStream } from "./pdfDeviceInk";
import { Drawing } from "../scene/drawing";
import { deserialize } from "../../io/amdr";

/**
 * `fixtures/ruler-check.dto.json` — the sheet §H3.3 is measured on.
 *
 * ⚠⚠ **THE FIXTURE IS TWO FILES, and it took driving the real app to find out
 * why.** `fixtures/ruler-check.amdr` was this JSON DocumentDto under an `.amdr`
 * name, and an `.amdr` is the **SQLite** file `amdr_write` produces. So the
 * shipped app could not open the sheet at all — `OPEN` answered *"file is not a
 * database"* on 2026-08-13, the first time anyone tried it.
 *
 * ⚠⚠ **And this test was green throughout, under a comment claiming "the
 * committed file is opened the way the app opens it".** It was not: it called
 * `JSON.parse(readFileSync(...))`, a path the application does not have. **The
 * sheet the whole §H3.3 ruler check rests on had never been opened by anything
 * except the test written to protect it** — the same shape as `plotPdf.ts`'s
 * byte comparison and `dxfCurves.test.ts`'s SKIPPED names: a name that reads
 * right over a mechanism that is not.
 *
 * So the two halves are now honest about which is which:
 *
 * - **this file** measures the DTO's GEOMETRY on the page, which is what it was
 *   always really doing, and
 * - **`ruler_fixture_tests` in `src-tauri/src/commands/mod.rs`** opens the
 *   committed `.amdr` through `amdr_read` — the reader `OPEN` actually calls —
 *   and asserts the database and this DTO describe the same sheet.
 *
 * ⚠ Neither gate subsumes the other, and that was teeth-checked rather than
 * assumed: putting the JSON back under the `.amdr` name fails the Rust pair with
 * the app's own error and leaves this file green, while shortening reference A
 * by 5% in the DTO fails the agreement test and leaves the "it opens" test
 * green.
 *
 * ⚠ **Regenerate the database after editing this DTO**, or they drift apart with
 * both suites green:
 * `cargo test --lib commands::ruler_fixture_tests::regenerate_the_ruler_fixture -- --ignored --exact`
 *
 * ⚠⚠ **This is the one gate in the repo that ends on PAPER, and the half that
 * software can reach stops here.** The sheet carries three reference lengths,
 * two horizontal and one vertical, whose exact size is printed beside them; a
 * steel rule on the print answers the only question nothing here can, which is
 * whether the last step rescaled the plot.
 *
 * ⚠ **What this test protects is the fixture, not the printer.** Handing
 * somebody a sheet whose "7.000 in" line is 6.9 in would have them measure our
 * arithmetic and report it as a printer fault — which is the exact opposite of
 * what a one-variable test is for. So the committed sheet is plotted the way the
 * app plots it and measured on the page; that the app can OPEN it is the Rust
 * pair's job, above.
 *
 * ⚠ **THREE lengths, and one of them VERTICAL.** A pipeline scaled by a
 * constant satisfies any single length check, and a printer fitting to its
 * printable area scales X and Y by different factors whenever the margins are
 * not square — which no horizontal check can see.
 *
 * ⚠ It is also the fixture that found the mirrored sink: rendering it to a PNG
 * before handing it over is what showed every line at the opposite end of the
 * paper from its own label. See `plotOrientation.test.ts`.
 */

const FIXTURE = new URL("../../../fixtures/ruler-check.dto.json", import.meta.url);

/** Letter PORTRAIT at 72 points to the inch. */
const PAGE = { width: 8.5 * 72, height: 11 * 72 };

/**
 * The three references, in POINTS, as they must appear on the page.
 *
 * ⚠ The labels printed on the sheet say these same numbers in inches and
 * millimetres. If one moves, the other has to — a sheet that measures correctly
 * against a label claiming something else is worse than one that is simply
 * wrong, because the reader will trust the label.
 */
const A_ACROSS = 7 * 72; // 504 — "A - 7.000 in / 177.80 mm"
const B_ACROSS = 1 * 72; // 72  — "B - 1.000 in / 25.40 mm"
const C_UP = 9 * 72; //     648 — "C - 9.000 in / 228.60 mm"

/**
 * The sheet, brought up the way the app brings it up ONCE the bytes are in hand.
 *
 * ⚠ `deserialize` + `adoptFrom` is genuinely what `OPEN` does with the JSON the
 * reader returns — the part this suite can reach. What it does NOT cover is
 * getting that JSON out of the file, which is exactly where the defect was.
 */
function opened() {
  const dto = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const drawing = new Drawing("ruler", "ruler");
  // ⚠ Through `adoptFrom`, not straight off `deserialize`. That seam is where
  // load defects hide in this repo, and a fixture verified only in the writer's
  // own process proves nothing about the file the app will read.
  drawing.adoptFrom(deserialize(dto, "ruler").drawing);
  const layout = drawing.layouts()[0];
  return { drawing, layout };
}

describe("§H3.3's ruler sheet is exact before it is printed", () => {
  test("the page is Letter PORTRAIT, so nothing has to rotate it", async () => {
    // ⚠ Portrait on purpose. The queue's media is portrait Letter and CUPS
    // auto-rotates a landscape page onto it — probably harmlessly, but this
    // sheet exists to isolate ONE step and a rotation is a second thing that
    // could have gone wrong.
    const { drawing, layout } = opened();
    const page = (await PDFDocument.load((await plotLayoutToPdf(drawing, layout)).bytes)).getPage(0);
    expect(page.getWidth()).toBeCloseTo(PAGE.width, 6);
    expect(page.getHeight()).toBeCloseTo(PAGE.height, 6);
  });

  test("A, B and C measure exactly what the sheet says they do", async () => {
    const { drawing, layout } = opened();
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(drawing, layout)).bytes));
    expect(ink.length, "nothing was drawn at all").toBeGreaterThan(6);

    /** Every straight run in the page's ink, as a length in points. */
    const runs: { dx: number; dy: number }[] = [];
    for (let i = 1; i < ink.length; i++) {
      runs.push({ dx: Math.abs(ink[i].x - ink[i - 1].x), dy: Math.abs(ink[i].y - ink[i - 1].y) });
    }
    const has = (dx: number, dy: number) =>
      runs.some((r) => Math.abs(r.dx - dx) < 1e-6 && Math.abs(r.dy - dy) < 1e-6);

    expect(has(A_ACROSS, 0), "A must be exactly 7.000 in across").toBe(true);
    expect(has(B_ACROSS, 0), "B must be exactly 1.000 in across").toBe(true);
    expect(has(0, C_UP), "C must be exactly 9.000 in up").toBe(true);
  });

  test("⚠⚠ no two marks a rule could confuse stand within 1/4 in of each other", async () => {
    // ⚠⚠ **The sheet was drawn with C's 9-inch vertical 0.050 in from A's and
    // B's left END TICKS**, running alongside both for their whole height, and
    // A's left tick actually terminated ON C's top tick. Every length in the
    // file was exact — this is not an arithmetic fault, it is a fault in what
    // the person holding the rule can tell apart.
    //
    // ⚠⚠ **And it forges the exact reading this sheet exists to detect.** A
    // rule that lands on C's long line instead of the short tick beside it
    // reports A 0.7% long and **B 5% long** — the magnitude of the silent
    // rescale being hunted, in a sheet whose own table then reads that as
    // "A off, B right -> not a scale factor. Report both." A fixture that can
    // manufacture its own diagnosis is worse than no fixture.
    //
    // ⚠ Marks only compete when they OVERLAP across their own direction. C's
    // ticks sit 0.20 in under A's line and are fine, because they share no x
    // with it — a rule laid along C meets nothing of A's.
    const { drawing, layout } = opened();
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(drawing, layout)).bytes));

    /** Every vertical mark, as the span it covers. */
    const verticals: { x: number; lo: number; hi: number }[] = [];
    for (let i = 1; i < ink.length; i++) {
      const [p, q] = [ink[i - 1], ink[i]];
      if (Math.abs(p.x - q.x) > 1e-6 || Math.abs(p.y - q.y) < 1e-6) continue;
      verticals.push({ x: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) });
    }
    expect(verticals.length, "no vertical marks at all").toBeGreaterThan(2);

    const CLEAR = 0.25 * 72; // 18 pt — a gap nobody mistakes for a line width.
    for (const a of verticals) {
      for (const b of verticals) {
        const gap = Math.abs(a.x - b.x);
        if (gap === 0 || a.lo >= b.hi || b.lo >= a.hi) continue; // same line, or no overlap
        expect(
          gap,
          `two vertical marks ${(gap / 72).toFixed(3)} in apart at x=${a.x} and x=${b.x}, ` +
            `overlapping in y — a rule cannot tell which one it is on`,
        ).toBeGreaterThanOrEqual(CLEAR);
      }
    }
  });

  test("⚠ and it is the right way up — the labels are above their marks", async () => {
    // The fixture that found the mirror keeps the guard against it, in the form
    // a reader of the printed sheet would notice first: a label that has walked
    // to the other end of the paper from the line it names.
    const { drawing, layout } = opened();
    const stream = await pageStream((await plotLayoutToPdf(drawing, layout)).bytes);
    const ink = deviceInk(stream);

    // A runs the full 7 in across at one height; its label sits just above it.
    // ⚠ x = 72 and 576 are A's ends, 1.000 in and 8.000 in across the sheet.
    const aHeights = ink.filter((p) => Math.abs(p.x - 72) < 1 || Math.abs(p.x - 576) < 1);
    expect(aHeights.length, "A is missing").toBeGreaterThan(0);
    // Sheet y = 10.0 in of an 11 in sheet → 720 pt up, NOT 72.
    expect(Math.max(...aHeights.map((p) => p.y))).toBeCloseTo(720, 6);
  });
});
