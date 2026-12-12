import { normaliseRuns, type TextRun } from "../engine/scene/textRuns";

/**
 * MTEXT's inline formatting, PARSED rather than stripped.
 *
 * ⚠⚠ **`content` must come out byte-identical to `plainFromMText`'s**, which has
 * been reducing these strings since before §8.2 — the runs are new information
 * beside the text, never a change to it. That is checked against it directly
 * (`mtextParse.test.ts`) over all 356 real MTEXTs plus the cases the real
 * drawings do not happen to contain.
 *
 * ⚠ **Only two codes become runs**, and that is measured rather than chosen:
 * across those 356 the codes that vary within a string are `\f` (15), `\H` (5)
 * and `\F` (1). Everything else is consumed and dropped exactly as before.
 *
 * ⚠⚠ **`\A` is consumed and produces NO run**, which preserves the finding it
 * would otherwise quietly undo: 84 of the 97 MTEXTs counted as "losing their
 * formatting" carry only `\A1;`, which aligns content within a line and is a
 * no-op when nothing on the line differs in vertical extent. **If `\A` became a
 * run, those 84 would acquire formatting they never had** and the census in
 * `mtextFormattingCount.test.ts` would be describing something else.
 */

export interface ParsedMText {
  readonly content: string;
  readonly runs: TextRun[];
}

interface Fmt {
  font?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  heightFactor?: number;
}

const empty = (f: Fmt): boolean =>
  f.font === undefined &&
  f.bold === undefined &&
  f.italic === undefined &&
  f.underline === undefined &&
  f.heightFactor === undefined;

/**
 * `\fCentury Gothic|b1|i0|c0|p34;` — family, then flag fields.
 *
 * ⚠ The family is everything up to the first `|`, so a font whose NAME contains
 * a space survives: *Metrostyle Extended* and *Century Gothic* are both real in
 * the corpus's title blocks, and splitting on whitespace would have cut them in half.
 */
function readFontSpec(spec: string): Fmt {
  const parts = spec.split("|");
  const out: Fmt = {};
  const family = parts[0];
  if (family) out.font = family;
  for (const p of parts.slice(1)) {
    if (p.startsWith("b")) out.bold = p.slice(1) !== "0";
    else if (p.startsWith("i")) out.italic = p.slice(1) !== "0";
  }
  return out;
}

export function parseMText(raw: string): ParsedMText {
  let out = "";
  const runs: TextRun[] = [];
  const stack: Fmt[] = [];
  let cur: Fmt = {};
  let runStart = 0;

  /** Close the stretch that ends here, then begin a new one. */
  const cut = (next: Fmt): void => {
    if (!empty(cur) && out.length > runStart) {
      runs.push({ from: runStart, to: out.length, ...cur });
    }
    runStart = out.length;
    cur = next;
  };

  for (let i = 0; i < raw.length; ) {
    const c = raw[i];
    if (c === "\\") {
      const n = raw[i + 1];
      /**
       * ⚠⚠ The three ESCAPES come first, and in this order, for the reason
       * `plainFromMText` gives at length: `\{`, `\}` and `\\` are how MTEXT
       * writes those characters literally, and anything that treated a brace as
       * a group before undoing them would eat a character the drafter typed.
       */
      if (n === "\\" || n === "{" || n === "}") {
        out += n;
        i += 2;
        continue;
      }
      // ⚠ `\P` has no terminator, and is handled before the general code below
      // because `\\[A-Za-z][^;]*;` would otherwise swallow it plus whatever
      // followed up to the next semicolon.
      if (n === "P") {
        out += "\n";
        i += 2;
        continue;
      }
      /**
       * ⚠⚠⚠ **THE TOGGLES HAVE NO TERMINATOR EITHER, AND UNTIL 2026-09-11 THAT
       * LOST TEXT.** `\P` is handled above for exactly this reason — the general
       * `\\[A-Za-z][^;]*;` below swallows an unterminated code *plus everything
       * up to the next semicolon* — and the same argument was never applied to
       * `\L`, `\O` and `\K`. Measured before the fix:
       *
       *     "\LNOTE\l: see drawing 12; revision B"   ->   " revision B"
       *
       * **Two thirds of that line was a drafter's text.** It is a silent content
       * loss, not a dropped format, and `unmodelledCodes` could not report it
       * because its regex requires the semicolon these codes do not have.
       *
       * ⚠ `\L`/`\l` now become runs. `\O`/`\o` (overline) and `\K`/`\k`
       * (strikethrough) are CONSUMED without a run, because Draft has nowhere to
       * put them — but consumed *safely*, which is the whole point. They stay in
       * `unmodelledCodes` so §13.2 still reports them as a loss.
       *
       * ⚠ Zero of the 356 real MTEXTs carry any of the six, so this fixes nothing
       * visible today and prevents something no census would have caught.
       */
      if (n === "L" || n === "l") {
        cut({ ...cur, underline: n === "L" });
        i += 2;
        continue;
      }
      if (n === "O" || n === "o" || n === "K" || n === "k") {
        i += 2;
        continue;
      }
      const m = /^\\([A-Za-z])([^;]*);/.exec(raw.slice(i));
      if (n !== undefined && m) {
        const [whole, code, arg] = m;
        if (code === "f" || code === "F") {
          cut({ ...cur, ...readFontSpec(arg) });
        } else if (code === "H") {
          /**
           * ⚠⚠ **`x` means RELATIVE and its absence means absolute.** Draft
           * stores a factor, so only the relative form becomes a run; an
           * absolute height has no per-run field and is dropped exactly as it
           * was before. All five in the real drawings are the `x` form.
           *
           * ⚠ Nested factors MULTIPLY, because each is relative to the height in
           * force where it appears — `{\H0.5x;{\H0.5x;a}}` is a quarter, not a
           * half twice.
           */
          const rel = /^([0-9.]+)x$/.exec(arg);
          const v = rel ? Number(rel[1]) : NaN;
          if (Number.isFinite(v) && v > 0) cut({ ...cur, heightFactor: (cur.heightFactor ?? 1) * v });
        }
        // ⚠ Every other code — `\A` above all — is CONSUMED and changes nothing.
        i += whole.length;
        continue;
      }
      // ⚠ A code with no terminating `;` is not a code. `plainFromMText`'s regex
      // requires the semicolon too, so the backslash and the letter stay as text.
      out += c;
      i += 1;
      continue;
    }
    if (c === "{") {
      stack.push({ ...cur });
      i += 1;
      continue;
    }
    if (c === "}") {
      // ⚠ An unbalanced close is ignored rather than refused, because the strip
      // it replaces ignored it too and a drawing that opens elsewhere must open.
      const back = stack.pop();
      if (back) cut(back);
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  cut({});

  return { content: out, runs: normaliseRuns(runs, out.length) };
}

/**
 * The inline codes in `raw` that this parser does NOT model, so a §13.2 report
 * can say what a drafter actually loses.
 *
 * ⚠⚠ **It lives HERE, beside the parser, because it is the parser's own
 * knowledge.** A second list of "codes Draft handles" kept next to the counter
 * would be a second answer to the same question, and the two would drift the
 * first time a code was added — the counter would keep reporting a loss that had
 * stopped happening, which is a mistake this repo has already made once with
 * `step.lost.exactSurfaces`.
 *
 * ⚠ `\A` and `\P` are absent because neither is a loss, and both are measured
 * rather than assumed: `\P` becomes a real newline and Draft carries multi-line
 * content, and `\A` aligns content within a line, which is a no-op unless
 * something on that line differs in vertical extent.
 *
 * ⚠⚠ **`\H` is conditional, which is why this is a function and not a set.** The
 * relative form becomes a `heightFactor`; an ABSOLUTE height has no per-run
 * field and is still dropped.
 */
export function unmodelledCodes(raw: string): string[] {
  const bare = raw.replace(/\\\\/g, "").replace(/\\\{/g, "").replace(/\\\}/g, "");
  const out: string[] = [];
  /**
   * ⚠⚠ **The TOGGLES first, because the loop below cannot see them at all.**
   * Its regex requires a terminating `;` and `\L`, `\O` and `\K` have none —
   * so this function, whose whole job is to tell a drafter what they lose,
   * reported nothing for three whole code families. A loss report that is
   * structurally incapable of naming a loss is worse than one that is merely
   * out of date.
   *
   * ⚠ `\L`/`\l` are absent from this list because they are MODELLED now — they
   * become `underline` runs. `\O` and `\K` are real losses and say so.
   */
  for (const [, code] of bare.matchAll(/\\([OoKk])/g)) out.push(code);
  for (const [, code, arg] of bare.replace(/\\P/g, "").matchAll(/\\([A-Za-z])([^;]*);/g)) {
    if (code === "f" || code === "F" || code === "A") continue;
    if (code === "H" && /^[0-9.]+x$/.test(arg)) continue;
    out.push(code);
  }
  return out;
}
