import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
// ⚠ `…WithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDwg, importDwgWithEveryBlock, dwgTextEntity } from "./dwgImport";
import { importDxf, importDxfWithEveryBlock } from "./dxfImport";
import { parseMText } from "./mtextParse";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **EVERY MTEXT IMPORTED FROM A DWG REACHED THE SCREEN — AND PAPER — AS ITS
 * OWN MARKUP.**
 *
 * `basement.dwg`'s 24x36 sheet plotted with
 * `\pxqd;{\fHaettenschweiler|b0|i0|c0|p34;NOT FOR CONSTRUCTION}` stamped across
 * it, and the drawing's instrument-of-service notice printed with its font spec inline.
 * Found by the Drive session on 2026-09-10 in the built app, and confirmed out
 * of the plotted PDF as text rather than as a screenshot.
 *
 * ⚠⚠ **THE CAUSE WAS A COMMENT THAT DESCRIBED AN INTENTION.** `dwgTextEntity`
 * carried: *"The content is MTEXT's own markup, kept verbatim. Draft's
 * `plainFromMText` strips it at the point of display."* **Nothing strips it at
 * the point of display** — neither reducer has a caller in `src/engine/` or
 * `src/ui/`. The renderer's `plotGlyphs.ts` says the opposite in the same
 * repository and *depends* on it: *"the breaks arrive from MTEXT's `\P`, which
 * `plainFromMText` converts on import."* Two comments pointing at each other,
 * and the stage one of them named never existed.
 *
 * ⚠ It named a real function and a real reduction and was wrong only about
 * WHERE, which is why it read as a description of the code and survived.
 *
 * ## ⚠⚠ Why the reader could not report it
 *
 * §13.2 says a loss is reported where it is observable, and the DWG import
 * echoed **nothing** about text. From the reader's point of view nothing had
 * been lost — it kept every byte. **It was not a loss, it was a corruption**,
 * and `unmodelledCodes` is the wrong instrument for one: it answers *"which
 * codes does the parser not model"*, and on this path the parser never ran.
 *
 * ## The measurement, and the twins are the control
 *
 * Asking whether `parseMText` would change the stored string, over model space
 * + blocks + layouts:
 *
 * | file | texts | carrying markup, before |
 * |---|---|---|
 * | `basement.dwg` | 461 (421 since 2026-09-23 — see `FILES`) | **97** |
 * | `6200-004 GUEST ROOM.dwg` | 349 (321) | **86** |
 * | `Amalagtive_template.dwt` | 376 (336) | **17** |
 * | `basement_v1.dxf` | 421 | 0 |
 * | `6200-004 GUEST ROOM.dxf` | 321 | 0 |
 * | `Amalagtive_template.dxf` | 336 | 0 |
 *
 * **The DXF twins are why this was the reader and not the renderer** — same
 * glyph pipeline, same session, opposite result.
 */

const CORPUS = corpusPath();
/**
 * ⚠⚠ **`texts` EQUALS `twinTexts` SINCE 2026-09-23, AND THE GAP WAS A READER
 * DEFECT.** The counts were 461, 349 and 376 — 40, 28 and 40 more than each
 * twin — because `dwgAttributeEntity` gave an ATTDEF its PROMPT as content
 * where the DXF reader gives it the DEFAULT, and exactly those ATTDEFs have an
 * empty default (40, 28 and 40 — `dxfImport` measures the same ATTDEFs). A count naming the
 * difference between two readers of one drawing pinned the defect as a fact.
 * With the default read, the two doors produce the same number of texts.
 */
const FILES = [
  { dwg: `${CORPUS}basement.dwg`, dxf: `${CORPUS}basement_v1.dxf`, texts: 421, twinTexts: 421 },
  { dwg: realName(`${CORPUS}6200-004 GUEST ROOM.dwg`), dxf: realName(`${CORPUS}6200-004 GUEST ROOM.dxf`), texts: 321, twinTexts: 321 },
  { dwg: `${CORPUS}Amalagtive_template.dwt`, dxf: `${CORPUS}Amalagtive_template.dxf`, texts: 336, twinTexts: 336 },
];

/**
 * ⚠⚠ **THE NEVER-SKIPPING SEAL.** A corpus DIRECTORY present with a drawing
 * missing its twin is a RENAME, not an absence — so it fails here rather than
 * skipping quietly, which is `dwgMLeaderOracle`'s rule and this repository's.
 */
it("⚠⚠ the corpus is a PAIR — half of it present is a rename, not an absence", () => {
  if (!existsSync(CORPUS)) return;
  for (const f of FILES) expect(existsSync(f.dwg), f.dwg).toBe(existsSync(f.dxf));
});

/**
 * ⚠⚠ **THE SYNTHETIC HALF, which does NOT skip.** It covers `dwgTextEntity`'s
 * own reduction, so the logic never drops out of a run where the corpus is
 * absent.
 *
 * ⚠ And it is explicitly NOT the wiring. A test calling `dwgTextEntity`
 * directly passes with the importer's call to it deleted — *testing the
 * ingredients is not testing the wiring*, which this file's neighbour learned
 * three times in one day. The corpus block below goes through `importDwg`.
 */
describe("⛔ dwgTextEntity reduces MTEXT markup — synthetic, never skips", () => {
  const mtextOf = (text: string) => ({
    insertion: [0, 0, 0] as [number, number, number],
    extrusion: [0, 0, 1] as [number, number, number],
    xAxis: [1, 0, 0] as [number, number, number],
    rectWidth: 0,
    rectHeight: 0,
    height: 1,
    attachment: 1,
    drawingDirection: 1,
    text,
  });
  const contentOf = (raw: string) => {
    let k = 0;
    return dwgTextEntity(mtextOf(raw), "0", () => `s${++k}` as EntityId) as { content: string; runs?: unknown[] };
  };

  it("⛔⛔ the stamp that reached paper comes back as its words", () => {
    const e = contentOf("\\pxqd;{\\fHaettenschweiler|b0|i0|c0|p34;NOT FOR CONSTRUCTION}");
    expect(e.content).toBe("NOT FOR CONSTRUCTION");
  });

  it("⛔ the font code becomes a RUN rather than being thrown away", () => {
    const e = contentOf("{\\fCentury Gothic|b1|i0|c0|p34;AMALGATIVE}");
    expect(e.content).toBe("AMALGATIVE");
    expect(e.runs, "§8.2's per-run formatting was dropped, not kept").toEqual([
      { from: 0, to: 10, font: "Century Gothic", bold: true, italic: false },
    ]);
  });

  /**
   * ⚠ `runs` is absent rather than empty on plain text — the rule `dxfImport`
   * follows at the same field, and what every consumer saw before §8.2.
   */
  it("⚠ plain text carries no runs at all", () => {
    expect(contentOf("PLAIN").runs).toBeUndefined();
  });
});

withPrivate([CORPUS]).describe("⛔⛔ no DWG text reaches the drawing carrying markup", { timeout: 180_000 }, () => {
  let n = 0;
  /** ⚠ Model space is not the drawing — a title block lives in a BLOCK and on a LAYOUT. */
  const textsOf = (r: { entities?: unknown[]; blocks?: { entities?: unknown[] }[]; layouts?: { entities?: unknown[] }[] } | null) =>
    [
      ...(r?.entities ?? []),
      ...((r?.blocks ?? []) as { entities?: unknown[] }[]).flatMap((b) => b.entities ?? []),
      ...((r?.layouts ?? []) as { entities?: unknown[] }[]).flatMap((l) => l.entities ?? []),
    ].filter((e) => typeof (e as { content?: unknown }).content === "string" && (e as { content: string }).content.length > 0) as {
      content: string;
      runs?: unknown[];
    }[];

  for (const F of FILES) {
    const name = F.dwg.split("/").pop()!;
    withPrivate([F.dwg, F.dxf]).describe(name, () => {
      const dwg = () => importDwgWithEveryBlock(readFileSync(F.dwg) as Uint8Array, () => `m${++n}` as EntityId);
      const dxf = () => importDxfWithEveryBlock(readFileSync(F.dxf, "utf8") as string, () => `t${++n}` as EntityId);

      /**
       * ⛔⛔ **THE CONTROL, and without it a reader returning empty strings
       * passes everything below.** The count is NAMED so a reader that quietly
       * stops producing text fails HERE, saying what it lost.
       */
      it("⚠⚠ the drawing really does contain this many texts", () => {
        expect(textsOf(dwg() as never), "the DWG stopped producing text").toHaveLength(F.texts);
        expect(textsOf(dxf() as never), "the DXF twin stopped producing text").toHaveLength(F.twinTexts);
      });

      it("⛔⛔ every text is reduced — none carries MTEXT markup", () => {
        const dirty = textsOf(dwg() as never).filter((e) => parseMText(e.content).content !== e.content);
        expect(
          dirty.slice(0, 5).map((e) => e.content.slice(0, 80)),
          "a DWG text reached the drawing as its own markup",
        ).toEqual([]);
      });

      /**
       * ⛔⛔ **THE TEETH, and the reason this case is not circular.** The two
       * above would both pass on a reader that emitted only plain text and
       * never met a control code at all. `mtextFormatting` counts, on the RAW
       * string before reduction, the texts carrying codes Draft cannot model —
       * so a non-zero value proves markup WAS present and WAS handled.
       */
      it("⛔ markup was actually present — the reduction is not vacuous", () => {
        const r = dwg() as unknown as { mtextFormatting: number };
        expect(r.mtextFormatting, "no DWG text carried unmodelled codes — this file cannot prove a reduction").toBeGreaterThan(0);
      });
    });
  }

  /**
   * ⛔⛔ **THE CROSS-FORMAT ORACLE.** The two importers share no MTEXT code path
   * into the drawing, so agreeing on the words is a result about the file rather
   * than Draft agreeing with itself.
   */
  withPrivate([FILES[0]!.dwg, FILES[0]!.dxf]).describe("basement.dwg against its DXF twin", () => {
    const dwg = () => textsOf(importDwg(readFileSync(FILES[0]!.dwg) as Uint8Array, () => `a${++n}` as EntityId) as never);
    const dxf = () => textsOf(importDxf(readFileSync(FILES[0]!.dxf, "utf8") as string, () => `b${++n}` as EntityId) as never);

    it("⛔⛔ the NOT FOR CONSTRUCTION stamp reads the same from both formats", () => {
      const count = (t: { content: string }[]) => t.filter((e) => e.content.includes("NOT FOR CONSTRUCTION")).length;
      expect(count(dwg()), "the stamp did not survive the DWG path").toBe(6);
      expect(count(dwg())).toBe(count(dxf()));
      // ⚠ The whole string, not a substring — a stamp with the markup still on
      // it CONTAINS these words too, which is how it plotted for weeks.
      expect(dwg().filter((e) => e.content.includes("NOT FOR CONSTRUCTION")).map((e) => e.content)).toEqual(
        Array(6).fill("NOT FOR CONSTRUCTION"),
      );
    });

    it("⛔ the same texts carry §8.2 runs in both formats", () => {
      expect(dwg().filter((e) => (e.runs?.length ?? 0) > 0)).toHaveLength(13);
      expect(dwg().filter((e) => (e.runs?.length ?? 0) > 0).length).toBe(dxf().filter((e) => (e.runs?.length ?? 0) > 0).length);
    });

    /**
     * ⚠⚠ **AND THE TWO COUNTERS DIFFER — 11 from the DWG, 1 from the DXF —
     * which is a fact about the FILES, not a defect.** `basement_v1.dxf` is a
     * v1 DXF of the same drawing rather than a byte-for-byte export: it
     * contains **one** `\p` paragraph code in 356 MTEXTs (`\pi4.00796;`), while
     * the DWG carries `\pxqd;` on the stamps. The reference application's DXF
     * export normalises them away, so the DWG genuinely holds more that Draft
     * cannot model and honestly reports more.
     *
     * ⚠ Pinned rather than smoothed: if these ever converge, the reason is
     * worth knowing.
     */
    it("⚠ the loss counters differ, because the two files do", () => {
      const d = importDwg(readFileSync(FILES[0]!.dwg) as Uint8Array, () => `c${++n}` as EntityId) as unknown as { mtextFormatting: number };
      const x = importDxf(readFileSync(FILES[0]!.dxf, "utf8") as string, () => `e${++n}` as EntityId) as unknown as { mtextFormatting: number };
      expect(d.mtextFormatting).toBe(11);
      expect(x.mtextFormatting).toBe(1);
    });
  });
});
