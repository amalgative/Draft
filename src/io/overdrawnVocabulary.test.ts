import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { readFileSync } from "node:fs";
import { PDF_OVERDRAWN_CAUSES } from "./pdfImport";
import { SVG_CLIP_UNSUPPORTED } from "./svgClip";
import { SVG_LENGTH_UNRESOLVED, SVG_OVERDRAWN } from "./svgImport";

/**
 * ⛔⛔ **§13.2's FOURTH CHANNEL, IN ONE PLACE — because the claim that it was
 * already shared was FALSE.**
 *
 * `pdfImport.ts` said *"the vocabulary is shared with `svgImport.ts` and
 * renaming one silently would split it again."* **The two sets shared no word.**
 * PDF says `clip`; the SVG side says `clip-path (…)`; and `mask` was a bare
 * string literal in no constant, pinned by nothing.
 *
 * ⚠⚠ **Both readers' tests passed the whole time, because each pinned its own
 * vocabulary.** The split the note guarded against had already happened and the
 * guard was on the wrong side of it — a stated purpose that was built and then
 * diverged, which is harder to see than one that was never built.
 *
 * ## What this file does and does not claim
 *
 * ⛔ It does **not** force the readers to use the same words. `clip` and
 * `clip-path (shape)` are different causes at different granularity, and
 * flattening them would make a drafter's message worse. **What it forces is
 * MEMBERSHIP**: every cause any reader reports is listed here, and none may be
 * written as a bare literal.
 *
 * ⚠ DXF and DWG report the same underlying cause — an XCLIP they do not apply,
 * so a clipped reference arrives whole — through `clippedReferences` and a
 * plural echo instead of this map. **That is stated rather than merged**: it
 * reaches a drafter through a better message than this channel would give it,
 * and forcing the merge would lose that.
 */
const VOCABULARY: readonly string[] = [
  ...PDF_OVERDRAWN_CAUSES,
  ...Object.values(SVG_CLIP_UNSUPPORTED),
  ...Object.values(SVG_LENGTH_UNRESOLVED),
  ...Object.values(SVG_OVERDRAWN),
];

describe("⛔ the overdrawn vocabulary", () => {
  it("⚠⚠ is pinned whole — a word added or renamed shows up HERE", () => {
    expect([...VOCABULARY].sort()).toEqual(
      [
        "clip",
        "not painted",
        "clip-path (unresolved)",
        "clip-path (objectBoundingBox)",
        "clip-path (shape)",
        "clip-path (clip-rule)",
        "length (%)",
        "length (em)",
        "length (ex)",
        "length (unit)",
        "mask",
      ].sort(),
    );
  });

  it("⚠ holds no duplicates — two readers meaning different things by one word", () => {
    expect(new Set(VOCABULARY).size, `duplicated: ${VOCABULARY.join(", ")}`).toBe(VOCABULARY.length);
  });

  /**
   * ⛔⛔ **THE GUARD THAT WOULD HAVE CAUGHT `mask`.**
   *
   * A cause written as a bare string at the call site is invisible to every
   * pinning test, because those pin CONSTANTS. This reads the source instead and
   * refuses the literal form outright.
   *
   * ⚠ Comments are blanked rather than deleted, so the line numbers it reports
   * are the file's own — a table of confident wrong line numbers is worse than
   * none, because a reader checks one row and stops trusting the rest.
   */
  it("⛔⛔ no reader writes a cause as a bare string literal", () => {
    const FILES = ["pdfImport.ts", "svgImport.ts", "svgClip.ts"];
    const offenders: string[] = [];
    let calls = 0;
    for (const f of FILES) {
      const raw = readFileSync(`src/io/${f}`, "utf8") as string;
      const code = raw
        .replace(/\/\*[\s\S]*?\*\//g, (m) => "\n".repeat((m.match(/\n/g) ?? []).length))
        .replace(/\/\/[^\n]*/g, "");
      code.split("\n").forEach((line, i) => {
        // `over(ctx, …)` and anything writing into an `overdrawn` map.
        const writes = /\bover\(\s*\w+\s*,\s*(.+?)\)\s*;/.exec(line) ?? /overdrawn\s*,\s*(.+?)\)/.exec(line);
        if (!writes) return;
        calls++;
        if (/^["'`]/.test(writes[1]!.trim())) offenders.push(`${f}:${i + 1}  ${line.trim()}`);
      });
    }
    expect(offenders, "a cause in no constant is one typo from never being seen again").toEqual([]);
    // ⚠ The vacuity guard: a regex that matched nothing would pass the line above.
    expect(calls, "the scan matched no overdrawn write at all — it is broken").toBeGreaterThanOrEqual(6);
  });
});
