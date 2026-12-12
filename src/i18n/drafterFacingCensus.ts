/**
 * Every sentence a drafter can read, classified by HOW IT REACHES THEM.
 *
 * ## ⚠⚠ Why this exists: both inventories are scoped to a call form
 *
 * `echoInventory` counts `ctx.echo(...)` arguments. `promptKeywordSweep` counts
 * `keywords:` and `prompt:` inside a `ctx.getX({...})` literal. Between them
 * they list 135 files, and on 2026-08-21 a census of the whole language found
 * **598 drafter-facing strings that neither can see, 402 of them in 85 files on
 * NEITHER list.** Whole subsystems — `src/engine/geometry/`, `src/io/convert/`
 * — appear in no inventory at all:
 *
 * | | |
 * |---|---|
 * | `trim.ts` | *"An ellipse needs two intersections to be trimmed."* — a `reason` field on a result |
 * | `LayersPanel.tsx` | *"Frozen — click to thaw"* — a tooltip |
 * | `StatusBar.tsx` | *"X, Y in the current UCS — type UCS World to go back to world coordinates"* |
 * | `panels.ts` | *"The layer table — color, linetype, lineweight, freeze, lock, plot"* |
 *
 * That is the same fault, in the same week, as the §-citation guard: it swept
 * all of `src/` but only inside `echo(...)`, and thirteen citations reached
 * drafters by RETURN VALUE instead. **A migration measured by one call form
 * reports a finish line that is roughly half the distance.**
 *
 * ## ⚠ Parsed, not grepped
 *
 * It walks the TypeScript AST and classifies each literal by its ancestor
 * chain, because the question — *where does this string GO?* — is a question
 * about structure. A line-based version cannot tell `return "…"` from a
 * variable that is later echoed, and cannot see a literal three lines above the
 * call that consumes it.
 *
 * ⚠ Categories are the ANSWER, not a filter. `echo` and `prompt`/`request` are
 * the two existing ratchets' territory; `field`, `assigned`, `returned` and
 * `collected` are the gap; `keyed` is already done.
 */
import ts from "typescript";

export type Reach =
  | "translated"
  | "keyed"
  | "echo"
  | "prompt"
  | "request"
  | "field"
  | "assigned"
  | "returned"
  | "collected"
  | "jsx"
  | "internal"
  | "other";

/** The reaches no inventory in this repo counts. */
export const UNCOUNTED: readonly Reach[] = ["field", "assigned", "returned", "collected", "jsx"];

export interface Sentence {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly reach: Reach;
}

/**
 * Prose a drafter could read: three words, opening with a capital or a
 * substitution.
 *
 * ⚠⚠ The three-runs-of-letters clause is not tidying. Without it every SVG
 * path is a sentence — `"M5 3v15l4-4 2.5 6 2-0.8"` opens with a capital and has
 * three whitespace-separated tokens — and `icons.tsx` alone contributed 58
 * phantom strings, making the gap look a fifth larger than it is. **A census is
 * a number somebody will act on; its false positives are its real cost.**
 *
 * ⛔⛔ **AND THE PRICE OF THAT, WHICH WAS NOT WRITTEN DOWN UNTIL 2026-09-11: a
 * one- or two-word drafter-facing string is INVISIBLE HERE, and UI labels are
 * overwhelmingly one or two words.** Measured over `src/engine/commands/`, whose
 * `label` literals are the undo names `HistoryPanel.tsx` renders raw: **24
 * distinct labels, 5 visible to this census, 19 invisible** — `"Erase"`,
 * `"Add sheet"`, `"Change layer"`, `"Edit block"`.
 *
 * ⚠⚠ **So `UNCOUNTED_CEILING` is a floor over PROSE, not over the drafter-facing
 * surface**, and the difference is not small in the direction people assume. A
 * reader who takes the number as "how much is left to translate" will
 * under-estimate it, and — the sharper trap — **will over-estimate how far the
 * number should FALL when a job lands.** Translating every undo label in Draft
 * would move this ceiling by about five, not by about thirty, and a ratchet that
 * barely moves after real work reads as work that was not done.
 *
 * ⚠ Not a defect to fix by lowering the word count: the SVG false positives are
 * why the clause exists, and 58 phantoms is worse than 19 silences. It is a
 * limit to STATE, so the number is read as what it measures. **A second
 * instrument scoped to short labels is the way to see them** — this one is the
 * wrong shape for it, and pretending otherwise is how a stated limit goes stale.
 */
export const isSentence = (s: string): boolean =>
  /^(?:\$\{|[A-Z])/.test(s) &&
  s.trim().split(/\s+/).length >= 3 &&
  (s.match(/[A-Za-z]{3,}/g) ?? []).length >= 3 &&
  !isSql(s);

/**
 * ⚠ **SQL is not prose** — the SVG clause's reason, for a second false shape.
 * W2 put the first SQL in TypeScript (`io/amdrSqlite.ts`, the browser's `.amdr`
 * writer) and nine `SELECT … FROM …` statements landed here as `assigned`
 * drafter-facing strings, moving the ceiling by nine over text no drafter sees
 * and no translator could touch. NARROW on purpose: a statement keyword FIRST,
 * in capitals, and its clause word after — so *"Select the objects to move"*
 * is still a sentence.
 */
const isSql = (s: string): boolean =>
  /^\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|PRAGMA)\s[\s\S]*\b(?:FROM|INTO|SET|TABLE|WHERE)\b/.test(s);

/** Where a literal ends up, from the first ancestor that explains it. */
function reachOf(node: ts.Node, src: ts.SourceFile): Reach {
  let n: ts.Node | undefined = node;
  let child: ts.Node = node;
  while ((n = n.parent)) {
    if (ts.isCallExpression(n)) {
      const fn = n.expression.getText(src);
      const base = fn.split(".").pop() ?? "";
      if (base === "t" || base === "tPlural") return "translated";
      if (base === "echo") return "echo";
      if (/^(getPoint|getString|getValue|getAngle|getDistance|getSelection)$/.test(base)) return "request";
      if (fn === "Error" || /^(warn|error|log|info|debug)$/.test(base)) return "internal";
      if (base === "push") return "collected";
    }
    if (ts.isNewExpression(n) && n.expression.getText(src) === "Error") return "internal";
    if (ts.isPropertyAssignment(n) && child === n.initializer) {
      const key = n.name.getText(src);
      if (key === "prompt") return "prompt";
      /**
       * ⚠ A field whose object also carries `<name>Key` is ALREADY migrated —
       * every settings row is like this. Counting them put ~80 finished strings
       * in the gap, which would have been read as work left to do.
       */
      const obj = n.parent;
      if (
        ts.isObjectLiteralExpression(obj) &&
        obj.properties.some((q) => q.name?.getText(src) === `${key}Key`)
      ) {
        return "keyed";
      }
      /**
       * ⚠⚠ **A `title` on a COMMAND DEFINITION is keyed by DERIVATION**, and
       * counting it made ~a dozen finished strings look like work.
       *
       * `commandTitle()` resolves `cmd.<id>.title` from the catalogue; the
       * literal here is a fallback that cannot be reached, because
       * `commandTitle.test.ts` asserts every registered command carries that key
       * "from the day it lands". So this is the same case as `<name>Key` above —
       * migrated, with the key derived from the id rather than declared beside
       * the field.
       *
       * ⚠ **The signal is `aliases`, and the coupling is deliberate.** A
       * `CommandDef` is the only object in the tree carrying both `title` and
       * `aliases`, and the exemption is only sound while that OTHER guard holds
       * the invariant. If `commandTitle.test.ts` is ever relaxed, this goes back
       * to counting.
       */
      if (
        key === "title" &&
        ts.isObjectLiteralExpression(obj) &&
        obj.properties.some((q) => q.name?.getText(src) === "aliases")
      ) {
        return "keyed";
      }
      if (/^(message|reason|note|title|label|hint|detail|description|text|summary)$/.test(key)) {
        return "field";
      }
    }
    if (ts.isReturnStatement(n)) return "returned";
    if (ts.isVariableDeclaration(n) && child === n.initializer) return "assigned";
    if (ts.isJsxExpression(n) || ts.isJsxAttribute(n) || ts.isJsxText(n)) return "jsx";
    child = n;
  }
  return "other";
}

/** Every drafter-readable sentence in one file, with where it goes. */
export function censusOf(path: string, source: string): Sentence[] {
  const src = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Sentence[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      const inner = node.getText(src).slice(1, -1);
      if (isSentence(inner)) {
        out.push({
          file: path,
          line: src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1,
          text: inner,
          reach: reachOf(node, src),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return out;
}
