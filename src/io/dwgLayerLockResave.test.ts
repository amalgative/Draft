import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";

/**
 * ⛔ **`WALLS` ARRIVES LOCKED IN THE REFERENCE APPLICATION — settled from its
 * own re-saves** (review list 3.13; `docs/formats/DWG_ACCEPTANCE.md` "UNRESOLVED — did WALLS
 * arrive LOCKED?", 2026-10-02).
 *
 * Two observations disagreed, and the question was left open until a fresh
 * copy could be re-opened. It did not need that: four re-saves of Draft's
 * sample from the reference application's 2027 release are committed, and a
 * re-save is the reference application re-encoding what it READ. Three of the
 * four carry `WALLS` locked, so it read the lock bit Draft wrote and wrote it
 * back. The fourth, the BLOCKS re-save, has it unlocked — the session in which
 * the grips of `MARK-2`, which sits on `WALLS`, were examined; a locked layer's
 * grips do not show, and the reported unlocking belongs there. The later `All (5)`
 * reading is that same unlocked state.
 *
 * ⚠ The fixture's `WALLS` is locked (`__fixtures__/dwgSample.ts`), and the
 * reader is the one `dwgLayerFlagSweep.test.ts` checks against DXF twins.
 */
const locked = (path: string): boolean | undefined => {
  let n = 0;
  const r = importDwg(new Uint8Array(readFileSync(path)), () => `l${n++}`);
  return r?.layers.find((l) => l.name === "WALLS")?.locked;
};

describe("⛔ the reference application read the lock Draft wrote on WALLS, and wrote it back", () => {
  for (const f of ["curves", "draft-sample", "draft-sample-dimensions"]) {
    it(`the ${f} re-save keeps WALLS locked`, () => {
      expect(locked(`fixtures/dwg/refapp-resaved-${f}-AC1032.dwg`)).toBe(true);
    });
  }

  it("⚠ the BLOCKS re-save has it unlocked — the session it was unlocked in", () => {
    // Pinned so the record stays honest: this file is the one observation of
    // an unlocked WALLS, and it is a file, not a reader fault — the reader
    // reads the other three as locked.
    expect(locked("fixtures/dwg/refapp-resaved-blocks-AC1032.dwg")).toBe(false);
  });

  it("and Draft's own sample, the input to all four, has it locked", () => {
    expect(locked("samples/draft-written-AC1032.dwg")).toBe(true);
  });
});
