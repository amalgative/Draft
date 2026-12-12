import { patternByName } from "../engine/hatch/pattern";
import type { Entity } from "../engine/scene/entity";
import type { BlockDefinition } from "../engine/scene/block";

/**
 * ⚠⚠ **A HATCH WHOSE PATTERN DRAFT DOES NOT HAVE PRINTS AS A SOLID BLACK BLOB,
 * and 219 of 329 hatches in the five real drawings do exactly that.**
 *
 * Draft knows six patterns — `SOLID ANSI31 ANSI32 ANSI37 NET DOTS`. The
 * drawings use `STEEL`, `PLASTI` and `CMU_SOLIDER_STACKED_C`, which are stock
 * patterns of the reference application rather than exotica, and an unknown
 * name falls through to a solid fill in both `hatchRenderer.ts` and
 * `plotGeometry.ts`:
 *
 * > *"An unknown pattern name fills solid rather than drawing nothing: a blank
 * > region reads as 'no hatch here', which is a different drawing."*
 *
 * ⚠ **That reasoning is right and stays.** Filling solid is the better of the
 * two wrong answers. What was missing is that nobody is TOLD — measured across
 * both readers:
 *
 * ```
 * basement.dwg / basement_v1.dxf      9 of  21     STEEL 9
 * 6200-004 GUEST ROOM  .dwg / .dxf   96 of 136     STEEL 87, PLASTI 8, CMU… 1
 * Amalagtive_template.dxf             9 of  13     ⚠⚠ the TEMPLATE, worst of all
 *                                   219 of 329  =  66.6%
 * ```
 *
 * ## ⚠⚠ THE TABLE ABOVE IS HISTORY. RE-MEASURED 2026-09-11: **0 of 331.**
 *
 * The defect it records is **closed on this corpus** — every pattern in the
 * five drawings now resolves. ⛔ **So the reporter is silent because there is
 * nothing to report, not because it is broken**, and a future reader finding it
 * quiet should check this line before assuming otherwise. Raised by
 * `amalgative-draft-bb`, who noticed the rows do not sum to the total.
 *
 * **They do not, and here is why.** The rows are PER-DXF; the total covers all
 * five files. Rows 1 and 2 each name two files — a `.dwg` AND a `.dxf` — and
 * carry one number, so `9+9 + 96+96 + 9 = 219` reproduces the total's numerator
 * exactly. **The labelling was wrong, not the arithmetic.**
 *
 * ⚠ **And the two readers do NOT disagree**, which was the worrying reading and
 * is refuted: measured through both importers, `basement` gives 21 from the DWG
 * and 21 from the DXF, `6200-004 GUEST ROOM` 138 and 138. A hatch present in one
 * and absent in the other would have been a data-loss question rather than a
 * documentation one. There is no such hatch.
 *
 * ## ⚠ Why a raw record count is LOWER than this counter's, and by how much
 *
 * `bb` counted `HATCH` records and got 19 / 135 / 11 where this reports 21 / 138
 * / 13. **Both are right and they answer different questions**, because Draft
 * represents three other DXF records as hatch entities:
 *
 * ```
 *                            HATCH  SOLID  TRACE  WIPEOUT   =  imported
 * basement_v1.dxf               19      2      0        0        21
 * 6200-004 GUEST ROOM.dxf      135      1      0        2       138
 * Amalagtive_template.dxf       11      2      0        0        13
 * ```
 *
 * `SOLID`/`TRACE` become solid-filled hatches (`dxfImport.ts:1158`) and a
 * `WIPEOUT` becomes a masking one (`:1307`). **Exact on all three files**, so the
 * accounting is complete and nothing is unaccounted for.
 *
 * ⚠ The row denominator `136` is `HATCH + SOLID` and predates wipeouts becoming
 * masking hatches, which is the whole of the 2 it differs from today's 138.
 *
 * ⚠⚠ **A count of this is meaningless without saying which question it answers.**
 * `bb`'s counter and this one each agreed with themselves across two independent
 * implementations and still differed — internal consistency is not correctness,
 * and the disagreement was the definition, not the data.
 *
 * ⚠⚠ **`patternByName` is CALLED 12 times across 8 non-test files, and not one
 * of them is an importer** — the commands that let a drafter TYPE a name refuse
 * an unknown one with `hatch.refuse.noSuchPattern`, and the import path never
 * asks. So a name a drafter cannot type is accepted in silence and discovered on
 * a printed sheet.
 *
 * ⚠ **This said "six callers" and named no unit.** Re-counted 2026-09-11: 12
 * invocations in 8 files; `amalgative-draft-bb` counted 11 excluding the one
 * inside this file, and Draft's PM counted 24 mentions in 10 files including
 * comments and imports. **All three are right about different questions**, which
 * is the trap this fleet has paid for repeatedly — so the unit is named here and
 * the command that produced it is `grep -rn "patternByName(" src/ | grep -v
 * "\.test\."`.
 *
 * ⛔ **The load-bearing half is "not one is an importer", and it is about to stop
 * being true.** `dxfHatchPattern.ts` reads each hatch's own definition groups,
 * and once that is wired an imported pattern arrives with its geometry rather
 * than only its name. **Delete the second half of this sentence when it lands**;
 * the count is the decoration and the absence is the finding.
 *
 * ## ⚠ Why this counts the ENTITIES and not the records
 *
 * One walk over what was actually built, shared by both readers, rather than a
 * check at each of the two creation sites. Two detections drift; this one
 * cannot disagree with itself about what a hatch is. It is also the only shape
 * that reaches **block contents**, where most of the hatches live — 87 of the
 * 96 in `6200-004 GUEST ROOM` are inside blocks, and a walk over top-level
 * entities alone would have reported 9.
 */

/** A hatch entity, as much of one as this needs to know. */
interface HatchLike {
  readonly type: string;
  readonly patternName?: string;
}

/**
 * The pattern names Draft cannot draw, and how many hatches carry each.
 *
 * ⚠ **A `Map<name, count>` rather than a number, on `unsupported`'s model.**
 * *"STEEL"* tells a drafter which hatch to look at and that the pattern is a
 * real one Draft is missing; *"3 hatches"* tells them neither.
 *
 * ⚠⚠ **`SOLID` is not a loss and must never be counted as one.** It is IN the
 * table, with `lines: []` on purpose, and the renderer's test is
 * `!pattern || !pattern.lines.length` — so a deliberate solid fill takes the
 * same branch as a missing pattern. Counting by that branch instead of by the
 * lookup would have reported 231 of 329 here, inflated by every solid hatch a
 * drafter meant.
 */
// ⚠⚠ NOT `unknownHatchPatterns`, which is one character from the catalogue key
// `fileImport.echo.unknownHatchPattern` that this feeds. A key is a string
// literal and a function is an identifier; naming them alike makes ONE QUERY
// ANSWER FOR BOTH. A correctly-performed orphan-key check greped for the key,
// found three hits, and every one of them was this function.
export function hatchPatternsDraftLacks(
  entities: readonly Entity[],
  blocks: readonly BlockDefinition[],
  layouts: readonly { readonly entities: readonly Entity[] }[] = [],
  /**
   * ⛔⛔ **The patterns the DRAWING defines, which Draft now has as surely as the
   * shipped ones.** Omitting these reports a hatch as unpatterned while the
   * renderer draws it correctly — measured in the built app, where `GEOKPAT`
   * drew as 45° strokes (6 runs per row, 2.1% coverage) and was named in the
   * same breath as *"filled solid rather than left blank"*.
   */
  own: readonly { readonly name: string }[] = [],
): Map<string, number> {
  const ownNames = new Set(own.map((p) => p.name.trim().toLowerCase()));
  const found = new Map<string, number>();
  const take = (es: readonly Entity[]): void => {
    for (const e of es) {
      const h = e as unknown as HatchLike;
      if (h.type !== "hatch") continue;
      const name = h.patternName ?? "";
      // ⚠ The LOOKUP decides, not the render branch — but it must be the WHOLE
      // lookup. This read *"`patternByName` is the same function the renderer,
      // the plot and the DXF writer ask, so this cannot disagree with them"*,
      // which was true when written and stopped being true the day the renderer
      // moved to `resolvePattern` and started consulting the drawing's own
      // patterns first. **The invariant was about a shared function, and the
      // other side changed which function it shared.** Both halves are asked
      // here now, in the renderer's order.
      if (ownNames.has(name.trim().toLowerCase()) || patternByName(name)) continue;
      found.set(name, (found.get(name) ?? 0) + 1);
    }
  };
  take(entities);
  for (const b of blocks) take(b.entities as readonly Entity[]);
  // ⚠ Sheets too. No hatch sits on a sheet in any of the five drawings measured
  // — the two layouts in `basement_v1` hold four entities each, all blockref and
  // viewport — but that is a property of those files and not of the format.
  for (const l of layouts) take(l.entities);
  return found;
}

/** How many hatches are affected, across every name. */
export function hatchesLackingPattern(found: ReadonlyMap<string, number>): number {
  let n = 0;
  for (const c of found.values()) n += c;
  return n;
}
