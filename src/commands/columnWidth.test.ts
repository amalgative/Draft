import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { columnWidth, gridRow, gridWidths } from "./format";

/**
 * ⚠⚠ **The sweep that followed LAYER's table, 2026-08-20.**
 *
 * `LAYER` was misaligned in English on every drawing since it shipped — a
 * hand-spaced header against `padEnd(15/15/9)`, with layer `0`'s default colour
 * `ByBackground` running twelve characters into nine. The obvious next question
 * was whether it was the only one. **It was not.**
 *
 * | listing | width | verdict |
 * |---|---|---|
 * | `LAYER` | 15/15/9 vs a hand-spaced header | ⛔ was broken; measured now |
 * | text styles | `padEnd(14)` on a USER-SUPPLIED name | ⛔ reachable; measured now |
 * | dimension styles | `padEnd(12)` on a USER-SUPPLIED name | ⛔ reachable; measured now |
 * | linetypes | `padEnd(12)`, shipped set, longest is 10 | ⚠ not reachable today, and the set is fixed |
 * | `HISTORY` | `padStart(3)` on a line number | ⚠ shifts past 999 inputs; no cap found. Cosmetic — every row past it shifts together |
 *
 * ⚠ The remaining `padEnd`/`padStart` in `src/` are hex and zero-padding, where
 * overflow is impossible or meaningless.
 */
describe("columnWidth", () => {
  it("measures the longest value", () => {
    expect(columnWidth(["a", "bbb", "cc"])).toBe(3);
  });

  it("⚠ is 0 for nothing, rather than throwing on an empty spread", () => {
    // `Math.max(...[])` is -Infinity, which pads to nothing and reads as a
    // rendering bug. An empty listing is ordinary.
    expect(columnWidth([])).toBe(0);
  });
});

describe("gridRow", () => {
  it("pads every cell but the last", () => {
    expect(gridRow(["a", "b", "c"], [3, 3, 3])).toBe("a   b   c");
  });

  it("⚠⚠ never leaves trailing whitespace — invisible until something diffs it", () => {
    const row = gridRow(["a", "b", "c"], [5, 5, 5]);
    expect(row).toBe(row.replace(/\s+$/, ""));
  });

  it("⚠ a cell longer than its width still separates from the next", () => {
    // This is the LAYER defect in miniature: padEnd does nothing past its width.
    // Measuring is what prevents it; this asserts the row is at least readable
    // if a width is ever passed in too small.
    expect(gridRow(["toolong", "b"], [3, 3])).toBe("toolong b");
  });
});

describe("gridWidths", () => {
  it("takes the header into account, not just the rows", () => {
    // A translated header longer than every value in its column still has to fit.
    expect(gridWidths([["Objects", "x"], ["1", "yy"]])).toEqual([7, 2]);
  });
});

describe("⚠ no command listing goes back to a hand-typed column width", () => {
  it.each([
    "layer/layerCommands.ts",
    "draw/textCommands.ts",
    "annotate/dimCommands.ts",
  ])("%s pads by a measured width", (rel) => {
    const raw = readFileSync(new URL(`./${rel}`, import.meta.url), "utf8") as string;
    /**
     * ⚠⚠ **Comments are stripped first, and the first version did not do that.**
     * It failed on `layerCommands.ts` for `padEnd(15)`, `padEnd(15)`,
     * `padEnd(9)` — every one of them inside the doc comment EXPLAINING the
     * defect that had just been fixed.
     *
     * ⚠ A guard anchored on a literal string reads prose as if it were code.
     * Writing the old code down, which this codebase asks for, is precisely what
     * tripped it.
     */
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    // Anchored on the CALL: a numeric literal inside padEnd is the defect.
    const literal = src.match(/padEnd\(\s*\d+\s*\)/g) ?? [];
    expect(literal, `${rel} pads to a hand-typed width`).toEqual([]);
  });
});
