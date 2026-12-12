import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **§9's PER-VIEWPORT LAYER FREEZE — counted, reported, and NOT carried.**
 *
 * Draft models per-viewport visibility (`engine/scene/vpOverride.ts`,
 * `frozenInViewport`) and **neither reader fills it**, so a sheet's hidden
 * layers arrive visible in that viewport. The loss is reported rather than
 * fixed: building it is a feature under a freeze, and the corpus supports it
 * with one layer.
 *
 * ⚠⚠ **THE COUNT IS DISTINCT LAYERS, NOT (viewport, layer) PAIRS — and the
 * corpus CANNOT tell those apart.** Each of `8800`'s six is frozen in exactly
 * one viewport, so both rules give 6 there. **A layer frozen in three viewports
 * is ONE layer**, and the sentence says *layers*; under the pair rule a drafter
 * would be told their drawing has three layers in this state when it has one,
 * and the reassurance clause — explicitly about *layers* — would refer to a
 * count that is not a layer count. *A fixture that cannot distinguish confirms
 * whichever rule you propose*, so the distinction is asserted synthetically
 * below.
 *
 * ## ⚠ Why the two formats report DIFFERENT numbers for one drawing
 *
 * `6200-004 GUEST ROOM` reports **6 from the DWG and 1 from the DXF**, and both
 * are true of the drawing Draft actually built. The DWG's viewport freezes six
 * layers; **five of them carry `@` in the name and are absent from the DXF
 * twin's layer table entirely** — 558 layers from the DWG against 553 from the
 * DXF, a difference of exactly those five:
 *
 * `-XTBLK @ 16`, `-XTBLK @ 4`, `A-ANNO-NOTE-DARK @ 4`, `A-ANNO-SYMB @ 16`,
 * `TBLK-TEXT-252 @ 4` — and the sixth, `X-4000-001 MASONRY|-SLAB ON GRADE`, is
 * the one the DXF keeps and marks frozen with its single group 331.
 *
 * ⛔ **This is the THIRD place these two files legitimately differ**, after the
 * `\\pxqd;` MTEXT codes (11 against 1) and the leader landing (1.56 against
 * 1.02). *The reference application's DXF export does not reproduce every stored
 * value verbatim.* **A drafter has a DWG or a DXF, not both** — the discrepancy is
 * a property of our oracle, not of anybody's day, and reporting the count of the
 * drawing in front of them is the only version that is not a lie about something.
 */

const CORPUS = corpusPath();
let n = 0;
const id = () => `v${++n}` as EntityId;

const dxfOf = (...pairs: (string | number)[]) => pairs.join("\r\n") + "\r\n";

/**
 * ⚠⚠ **THE SYNTHETIC HALF, which does NOT skip — and it is the only thing that
 * can tell LAYERS from PAIRS.**
 */
describe("⛔⛔ distinct LAYERS, not (viewport, layer) pairs", () => {
  /**
   * ⚠ `paperSpaceOwnView` skips a VIEWPORT whose view centre equals its centre
   * and whose view height equals its height — that record is a scroll position,
   * not a window. Both viewports here differ on both, so neither is skipped;
   * otherwise this fixture would exercise the skip instead of the count.
   */
  const viewport = (frozen: string[]) => [
    "0", "VIEWPORT", "8", "0", "67", "1",
    "10", "0", "20", "0", "30", "0",
    "12", "5", "22", "5",
    "41", "10", "45", "20",
    ...frozen.flatMap((h) => ["331", h]),
  ];

  const drawing = (a: string[], b: string[]) =>
    dxfOf(
      "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "LAYER",
      "0", "LAYER", "5", "AA", "2", "L-ALPHA", "70", "0", "62", "7",
      "0", "LAYER", "5", "BB", "2", "L-BETA", "70", "0", "62", "7",
      "0", "ENDTAB", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      ...viewport(a),
      ...viewport(b),
      "0", "ENDSEC", "0", "EOF",
    );

  const count = (text: string) => {
    let k = 0;
    return (importDxf(text, () => `s${++k}` as EntityId) as unknown as { viewportFrozenLayers: number })
      .viewportFrozenLayers;
  };

  it("⛔⛔ ONE layer frozen in TWO viewports counts as ONE", () => {
    // ⚠ The pair rule gives 2 here and the layer rule gives 1. This is the only
    // case in the suite where they disagree.
    expect(count(drawing(["AA"], ["AA"]))).toBe(1);
  });

  it("⛔ TWO different layers across two viewports count as TWO", () => {
    // ⚠ The control: without this, `viewportFrozenLayers` could be a count of
    // VIEWPORTS-with-freezes, or hardcoded 1, and the case above would pass.
    expect(count(drawing(["AA"], ["BB"]))).toBe(2);
  });

  it("⚠ a 331 naming something that is not a layer is skipped", () => {
    // ⚠ The same rule the DWG path applies to its null handles: a count of
    // handles is not a count of layers.
    expect(count(drawing(["AA"], ["NOSUCHHANDLE"]))).toBe(1);
  });

  /**
   * ⛔⛔ **THE PSEUDO-VIEWPORT MUST NOT COUNT, and a mutant proved this arm was
   * unexercised.** Removing the `paperSpaceOwnView` skip changed nothing against
   * the corpus, because `8800`'s pseudo-viewport happens to carry no 331 at all.
   *
   * ⚠ That record is where a tab was SCROLLED TO, not a window a drafter made.
   * Counting its layers would report a freeze nobody set — and it is written by
   * every DXF the reference application writes, so it would fire on ordinary
   * drawings.
   */
  it("⛔⛔ the paper-space pseudo-viewport is not a window and does not count", () => {
    // ⚠ view centre == centre and view height == height: `paperSpaceOwnView`'s
    // exact geometric test, which is how that record is recognised.
    const pseudo = [
      "0", "VIEWPORT", "8", "0", "67", "1",
      "10", "0", "20", "0", "30", "0",
      "12", "0", "22", "0",
      "41", "10", "45", "10",
      "331", "AA",
    ];
    const text = dxfOf(
      "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "LAYER",
      "0", "LAYER", "5", "AA", "2", "L-ALPHA", "70", "0", "62", "7",
      "0", "ENDTAB", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES", ...pseudo, "0", "ENDSEC", "0", "EOF",
    );
    expect(count(text), "a scroll position was counted as a frozen layer").toBe(0);
  });

  it("⚠ a drawing whose viewports freeze nothing counts zero", () => {
    expect(count(drawing([], []))).toBe(0);
  });
});

it("⚠⚠ the corpus is a PAIR — half of it present is a rename, not an absence", () => {
  if (!existsSync(CORPUS)) return;
  for (const [d, x] of [
    ["basement.dwg", "basement_v1.dxf"],
    [realName("6200-004 GUEST ROOM.dwg"), realName("6200-004 GUEST ROOM.dxf")],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
  ] as [string, string][]) {
    expect(existsSync(CORPUS + d), d).toBe(existsSync(CORPUS + x));
  }
});

withPrivate([CORPUS]).describe("⛔ against the real drawings", { timeout: 300_000 }, () => {
  const CASES = [
    { dwg: "basement.dwg", dxf: "basement_v1.dxf", fromDwg: 0, fromDxf: 0 },
    { dwg: realName("6200-004 GUEST ROOM.dwg"), dxf: realName("6200-004 GUEST ROOM.dxf"), fromDwg: 6, fromDxf: 1 },
    { dwg: "Amalagtive_template.dwt", dxf: "Amalagtive_template.dxf", fromDwg: 0, fromDxf: 0 },
  ];
  for (const C of CASES) {
    withPrivate([CORPUS + C.dwg, CORPUS + C.dxf]).describe(C.dwg, () => {
      /**
       * ⚠⚠ The counts are NAMED. A reader that stopped reading viewports would
       * take them all to zero and look like a clean drawing; one that counted
       * SLOTS would report 11 where `8800` has 6. Both fail here saying which.
       */
      it("⛔⛔ both readers count what their own file holds", () => {
        const a = importDwg(readFileSync(CORPUS + C.dwg) as Uint8Array, id) as unknown as {
          viewportFrozenLayers: number;
        };
        const b = importDxf(readFileSync(CORPUS + C.dxf, "utf8") as string, id) as unknown as {
          viewportFrozenLayers: number;
        };
        expect({ dwg: a.viewportFrozenLayers, dxf: b.viewportFrozenLayers }).toEqual({
          dwg: C.fromDwg,
          dxf: C.fromDxf,
        });
      });
    });
  }

  /**
   * ⛔⛔ **THE ANTI-VACUITY CASE.** Two of the three drawings report zero on both
   * sides, so a counter wired to a constant `0` passes two thirds of this file.
   */
  it("⚠⚠ some drawing in the corpus actually freezes a layer", () => {
    expect(CASES.some((c) => c.fromDwg > 0), "no DWG in the corpus freezes a layer").toBe(true);
    expect(CASES.some((c) => c.fromDxf > 0), "no DXF in the corpus freezes a layer").toBe(true);
  });
});
