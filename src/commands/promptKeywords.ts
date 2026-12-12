/**
 * The words a drafter TYPES at a prompt, read out of the source.
 *
 * ## ⚠⚠ Why this exists: the census could not see them
 *
 * `tools/surface.census.test.ts` records "what a drafter's hands and files
 * depend on" and `release.mjs` refuses a patch release that moves it. It
 * recorded command ids, aliases, panel ids, settings keys and the `.amdr`
 * version — **not prompt keywords.**
 *
 * On 2026-08-21 five keywords changed spelling in one commit — `Colour` →
 * `Color` at `QSELECT`, `PLOT`, `LAYOUT` and `PROPERTIES`, `Centre` → `Center`
 * at `RIBBONALIGN` — and the census passed **clean**. A macro holding `Colour`
 * breaks; nothing would have warned, and `release.mjs` would have allowed it as
 * a patch. A keyword is typed input in exactly the way an alias is.
 *
 * ## ⚠ Read from SOURCE, and that is a real limitation
 *
 * A keyword list lives inside a command's `run()` body, so there is nothing to
 * enumerate at runtime short of driving every command to every prompt it can
 * reach. `promptKeywordSweep.test.ts` made the same call for the same reason and
 * says so at length.
 *
 * ⚠⚠ **So this sees LITERAL arrays only.** `keywords: ["Left", "Center"]` is
 * found; `keywords: PROPERTIES` and `keywords: OFFERED_LANGUAGES.map(…)` are
 * not. **A computed list can change without the census noticing** — which is
 * exactly the hole this module narrows rather than closes, and the reason
 * `countLiteralLists` is exported so a test can assert the sweep still sees
 * something.
 *
 * ## ⚠ And it is a FLAT SET, which hides one case
 *
 * The census records the words, not which prompt offers them. So a keyword
 * **removed from one command while another still offers it** shows as no change
 * at all — and changing `RIBBONALIGN`'s `Center` back to `Centre` reports
 * *added: Centre* rather than a swap, because dimensioning still offers
 * `Center`.
 *
 * ⚠ **Deliberate.** Qualifying each entry by file would catch that, and would
 * also churn the census on every file move and grow it by half — noise in a
 * record a human reads at release time. **The case it does catch is the one
 * that happened**: a spelling changed everywhere at once and the census was
 * silent.
 */

/** Every command source file, read at test time. ⚠ Tests excluded by callers. */
export const COMMAND_SOURCES = import.meta.glob("./**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/**
 * One `ctx.getX({...})` request literal, as source text.
 *
 * ⚠ Brace-balanced from the opening `{` rather than regex-matched, because a
 * request spans many lines and contains nested objects — a regex would stop at
 * the first `}`. Lifted verbatim from `promptKeywordSweep.test.ts`, which now
 * imports it: **two copies of a parser is how the snap-name lists drifted.**
 */
export function requestLiterals(src: string): string[] {
  const out: string[] = [];
  // ⚠ `getHeight(ctx, {…})` too — `draw3d/prompts.ts`'s shared HEIGHT prompt,
  // which is `ctx.getDistance` one call down. Without it, moving EXTRUDE's and
  // the primitives' height prompts onto the shared helper (2026-09-29) dropped
  // `Taper`, `Direction`, `Axis endpoint` and `Top radius` from the census while
  // every one of them was still typable — the census lying the other way.
  const call =
    /\b(?:ctx\.(?:getPoint|getString|getValue|getAngle|getDistance|getSelection)\s*\(|getHeight\s*\(\s*ctx\s*,)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = call.exec(src))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
    }
    out.push(src.slice(m.index, i));
  }
  return out;
}

/** The literal strings of a request's `keywords:` array, or `[]`. */
export function keywordsIn(literal: string): string[] {
  const m = /\bkeywords:\s*\[([^\]]*)\]/.exec(literal);
  if (!m) return [];
  return [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((k) => k[1] ?? k[2]).filter(Boolean);
}

/** How many LITERAL keyword lists were found — the anti-vacuity number. */
export function countLiteralLists(): number {
  let n = 0;
  for (const [file, src] of Object.entries(COMMAND_SOURCES)) {
    if (file.endsWith(".test.ts")) continue;
    for (const lit of requestLiterals(src)) if (keywordsIn(lit).length) n++;
  }
  return n;
}

/**
 * Every keyword a drafter can type at a prompt, sorted and de-duplicated.
 *
 * ⚠ Case is PRESERVED. `OFf` and `LOck` carry their shorthand in the
 * capitalisation, and flattening it would hide a change to the very letters a
 * drafter is meant to be able to type on their own.
 */
export function promptKeywordCensus(): string[] {
  const out = new Set<string>();
  for (const [file, src] of Object.entries(COMMAND_SOURCES)) {
    if (file.endsWith(".test.ts")) continue;
    for (const lit of requestLiterals(src)) for (const k of keywordsIn(lit)) out.add(k);
  }
  return [...out].sort();
}
