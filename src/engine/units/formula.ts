import { INCHES_PER_FOOT } from "./units";

/**
 * A CALCULATOR IN A LENGTH FIELD — `=1200/3` (`MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) §11.1).
 *
 * A drafter dividing a 1200-unit wall into three bays should be able to type the
 * division rather than the answer. That is the whole feature, and it is useful
 * on its own — `docs/internal/RELEASE.md` lists it as one of two `.amsys` pieces *"worth
 * building for Draft's own sake"*, the other being a determinism guard.
 *
 * ## ⚠⚠⚠ THE LEADING `=` IS NOT A CONVENIENCE, IT IS THE WHOLE SAFETY ARGUMENT
 *
 * `parseLength` reads `14-1/2` as **fourteen and a half** — the hyphen is the
 * separator a drafter writes between a whole number and its fraction, not a
 * minus sign, and `units.ts` says so in as many words. Arithmetic reads the
 * same eight characters as **13.5**.
 *
 * Both readings are correct in their own language, and no heuristic can tell
 * which one was meant. So the two languages do not overlap: **arithmetic
 * happens only after `=`, and never before it.** A drafter who has never typed
 * `=` cannot be surprised by this module, and one who types it has asked for
 * the other reading explicitly.
 *
 *     14-1/2   -> 14.5    (parseLength, unchanged, and this file never sees it)
 *     =14-1/2  -> 13.5    (this file — MINUS, because you asked for arithmetic)
 *
 * `formula.test.ts` pins that exact pair, because it is the one place where
 * being right in both languages looks like a contradiction.
 *
 * ## ⚠⚠ NO COMMAS, AND THAT IS A CONSEQUENCE OF A DECISION MADE ELSEWHERE
 *
 * Draft's numbers are deliberately NOT localised: a decimal comma is the
 * COORDINATE separator, so `12,5` is a point and not a number
 * (`numbersAndDates.test.ts` carries the whole argument). `MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history)
 * flagged the consequence for any formula language — *"the separator in
 * `max(a, b)` and the decimal mark cannot both be a comma"* — and this grammar
 * settles it by containing no comma at all.
 *
 * That is not only a style choice. `parseInput` splits on commas BEFORE it ever
 * reaches this module, so a comma inside a formula would already have been torn
 * in half by the time it arrived. A function call taking two arguments cannot
 * be added here without answering that first, which is why there are no
 * functions and no variables yet — not because they were forgotten.
 *
 * ## What the grammar is
 *
 *     expr    := term (('+' | '-') term)*
 *     term    := unary (('*' | '/') unary)*
 *     unary   := ('+' | '-') unary | primary
 *     primary := (NUMBER | '(' expr ')') ['\'' | '"']
 *     NUMBER  := digits ['.' digits] [('e'|'E') ['+'|'-'] digits]
 *
 * The foot and inch marks are POSTFIX on a primary, so `=10'/3` is forty and
 * `=(10+2)'` is 144. There is no implicit addition: `10'6"` is a `parseLength`
 * form and stays one — inside a formula write `=10'+6"`, because a grammar
 * where juxtaposition means "add" and a space means nothing is a grammar that
 * reads `=2 3` as five.
 *
 * ⚠ Feet only mean 12 when one drawing unit is one inch, which is exactly the
 * assumption `units.ts` documents at the top of the file for the architectural
 * and engineering formats. This module inherits that assumption by importing
 * `INCHES_PER_FOOT` from there rather than restating 12, so the two cannot
 * drift apart.
 *
 * ## ⚠ Angles are NOT wired to this, on purpose
 *
 * `parseAngle` takes `45d30'15"`, where `'` is MINUTES and `"` is SECONDS. In
 * this grammar the same two marks are feet and inches. Sharing one evaluator
 * between them would need the caller to say which language the marks are in,
 * and nothing at the call site does. So `@=10*2<45` computes its distance and
 * not its angle. **Recorded so the asymmetry is a decision rather than a gap** —
 * closing it means giving the evaluator a mark dialect, not a new file.
 *
 * ## ⚠⚠⚠ EVALUATED AT INPUT, NEVER STORED — and that is what keeps spec.md §17.1
 *
 * `=1200/3` becomes the number 400 at the moment it is typed. The expression is
 * discarded; nothing persists it, nothing recomputes it, and reopening the
 * drawing finds a coordinate and no trace of the arithmetic.
 *
 * **This is the whole reason it does not contradict a rule Draft already has.**
 * spec.md §17.1 refuses formulas in TABLE CELLS — *"arithmetic in a cell is a
 * second way for geometry to depend on a number, and §17.1's founding decision
 * is that there is not a second dependency graph"*. That refusal is about a
 * LIVING dependency. This is a calculator: it has no referent to depend on, so
 * there is nothing for a second graph to hold.
 *
 * ⚠ The distinction is worth stating because it is the one a reader skims past.
 * "Draft has a formula evaluator now" reads as though §17.1 is clearable, and
 * it is not — a cell formula needs the symbol table and the dependency edges
 * this file deliberately does not have. **The day a formula can name something,
 * it stops being input and §17.1's argument applies to it in full.**
 *
 * ## ⚠⚠ That day came — for a component's PARAMETERS, and only there
 *
 * `.amsys` §3.1 gives a parameter a `formula` naming OTHER parameters of the
 * same definition (`width = opening + 2*frame`), and §3.2 says it is *"Draft's
 * existing expression evaluator"*. So this file now has a SECOND door,
 * `parseExpression` / `evaluateExpression`, which takes names — and the first
 * door, `evaluateFormula`, still refuses every letter, so nothing typed at a
 * prompt changed. **One parser, two doors**: both build the same tree through
 * the same functions below, and the only difference is whether the tokenizer
 * is allowed to produce a name.
 *
 * ⚠ **Why that is not §17.1's second dependency graph.** A parameter formula
 * names only parameters of its OWN definition, is stored in that definition,
 * and is re-evaluated WHOLE every time the definition's values are read
 * (`effectiveParams`) — the way `evaluateGraph` orders a graph's nodes on every
 * run. Nothing is persisted as an edge, nothing is invalidated, and nothing in
 * the drawing can depend on it except through the component's graph, which is
 * §17's own. A TABLE CELL naming another cell would be a living dependency
 * between drawing objects, and that is still refused, for the reason above.
 *
 * ⚠ **And still no comma**: names, not function calls. `[Door width]` brackets
 * a name with a space in it; a bare name is a letter or `_` and then letters,
 * digits, `_` and `.` — so a parameter's id, `n4.value`, is a name as written.
 *
 * ⚠ Table and TEXT entry cannot reach here in any case: they resolve through
 * `session.submitTextEdit`, which never calls `parseInput`. So a cell holding
 * the literal text `=1+1` still holds `=1+1`.
 *
 * ## Never throws, never guesses
 *
 * Every failure — a stray character, an unclosed bracket, a division by zero, a
 * result that overflows to Infinity — returns `null`, which is the contract the
 * rest of the input layer already runs on. `parseLength`'s own header puts it
 * as *"returns null — never a guess — when the string is not a length"*, and a
 * calculator that answered `Infinity` to `=1/0` would put a point at a place no
 * drawing can hold.
 */


/**
 * ⚠ Bounds the recursion, and it is the only reason this cannot blow the stack.
 *
 * The parser is recursive descent, so `=((((((...` recurses once per bracket
 * and a chain of unary minuses recurses once per sign. Both come straight from
 * a text field, so both are attacker-length in the only sense that matters
 * here: a drafter can paste anything. Everything else in the parser is a loop,
 * so this cap is the whole defence.
 *
 * ⚠ The TREE the parser builds is no deeper than this either: a run of `+`
 * and `*` is one flat `chain` node, walked by a loop in `evaluate`, so
 * `=1+1+1+…` pasted ten thousand terms long is a wide node, not a deep one.
 *
 * 24 is far past any expression a person types and far short of any stack.
 */
const MAX_DEPTH = 24;

type Kind = "num" | "name" | "+" | "-" | "*" | "/" | "(" | ")" | "'" | '"';

interface Token {
  readonly kind: Kind;
  /** Present only on `num`. */
  readonly value?: number;
  /** Present only on `name`: the name as written, brackets removed. */
  readonly text?: string;
  /** Where the token sits in the text tokenized — a name's span is rewritten. */
  readonly start: number;
  readonly end: number;
}

/**
 * Anchored, so it reads a number off the FRONT of what is left rather than
 * finding one anywhere. Exponent form is accepted for the same reason
 * `units.ts`'s `DECIMAL` accepts it — survey-scale numbers get typed that way.
 *
 * ⚠ A partial match is deliberate and load-bearing: `=2e` matches `2` and
 * leaves a bare `e`, which the tokenizer then rejects as an unknown character.
 * Reading it as 2 would be the guess this module does not make. (Through the
 * NAMED door `e` is a name, and `2e` is then a number beside a name with no
 * operator between them — refused by the parser instead, for the same reason.)
 */
const NUMBER_AT = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

/**
 * A bare name: a letter or `_`, then letters, digits, `_` and `.`. Unicode
 * letters, because a French author names a parameter `Épaisseur`.
 *
 * ⚠ It cannot start with a digit or a dot, so it never competes with
 * `NUMBER_AT` for the same character — `.5` is a number and `n4.value` a name.
 */
const NAME_AT = /^[\p{L}_][\p{L}\p{N}_.]*/u;

/** Is `text` a name as it stands, with no brackets needed? */
export const isBareName = (text: string): boolean => {
  const m = NAME_AT.exec(text);
  return !!m && m[0].length === text.length;
};

const PUNCTUATION = "+-*/()'\"";

function tokenize(body: string, names: boolean): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === " " || c === "\t") {
      i++;
      continue;
    }
    if ((c >= "0" && c <= "9") || c === ".") {
      const m = NUMBER_AT.exec(body.slice(i));
      if (!m) return null;
      const value = Number(m[0]);
      if (!Number.isFinite(value)) return null;
      out.push({ kind: "num", value, start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (PUNCTUATION.includes(c)) {
      out.push({ kind: c as Kind, start: i, end: i + 1 });
      i++;
      continue;
    }
    // ⚠⚠ Names only through the door that asked for them. `evaluateFormula`
    // passes false, so `=width*2` at a prompt is still refused, exactly as it
    // was before names existed.
    if (names && c === "[") {
      const close = body.indexOf("]", i + 1);
      if (close < 0) return null;
      const text = body.slice(i + 1, close).trim();
      if (!text) return null;
      out.push({ kind: "name", text, start: i, end: close + 1 });
      i = close + 1;
      continue;
    }
    if (names) {
      const m = NAME_AT.exec(body.slice(i));
      if (m) {
        out.push({ kind: "name", text: m[0], start: i, end: i + m[0].length });
        i += m[0].length;
        continue;
      }
    }
    return null;
  }
  return out;
}

/**
 * The parsed expression. A run of same-precedence operators is ONE `chain`
 * node, evaluated by a loop — see `MAX_DEPTH`.
 */
type Ast =
  | { readonly k: "num"; readonly v: number }
  | { readonly k: "name"; readonly text: string }
  | { readonly k: "neg"; readonly e: Ast }
  | { readonly k: "feet"; readonly e: Ast }
  | {
      readonly k: "chain";
      readonly first: Ast;
      readonly rest: readonly { readonly op: "+" | "-" | "*" | "/"; readonly e: Ast }[];
    };

/**
 * ⚠ `bad` rather than a thrown error, because the contract above is that this
 * module never throws and the call site is `parseInput`, which never throws
 * either. A flag keeps that provable by reading the code instead of by trusting
 * that every `try` was placed correctly.
 *
 * Once `bad` is set the returned trees are meaningless; every caller checks it
 * before using one, and `parse` checks it last of all.
 */
interface Cursor {
  readonly toks: readonly Token[];
  i: number;
  bad: boolean;
}

const at = (c: Cursor): Kind | undefined => c.toks[c.i]?.kind;

const NOTHING: Ast = { k: "num", v: 0 };

function fail(c: Cursor): Ast {
  c.bad = true;
  return NOTHING;
}

function expr(c: Cursor, depth: number): Ast {
  const first = term(c, depth);
  const rest: { op: "+" | "-"; e: Ast }[] = [];
  for (;;) {
    const k = at(c);
    if (c.bad || (k !== "+" && k !== "-")) break;
    c.i++;
    const e = term(c, depth);
    if (c.bad) break;
    rest.push({ op: k, e });
  }
  return rest.length ? { k: "chain", first, rest } : first;
}

function term(c: Cursor, depth: number): Ast {
  const first = unary(c, depth);
  const rest: { op: "*" | "/"; e: Ast }[] = [];
  for (;;) {
    const k = at(c);
    if (c.bad || (k !== "*" && k !== "/")) break;
    c.i++;
    const e = unary(c, depth);
    if (c.bad) break;
    rest.push({ op: k, e });
  }
  return rest.length ? { k: "chain", first, rest } : first;
}

function unary(c: Cursor, depth: number): Ast {
  if (depth > MAX_DEPTH) return fail(c);
  const k = at(c);
  if (k === "+" || k === "-") {
    c.i++;
    const e = unary(c, depth + 1);
    return k === "-" ? { k: "neg", e } : e;
  }
  return primary(c, depth);
}

function primary(c: Cursor, depth: number): Ast {
  if (depth > MAX_DEPTH) return fail(c);
  const tok = c.toks[c.i];
  if (!tok) return fail(c);

  let e: Ast;
  if (tok.kind === "num") {
    c.i++;
    e = { k: "num", v: tok.value as number };
  } else if (tok.kind === "name") {
    // ⚠ A name takes NO mark: `opening'` is not "opening, in feet" — its value
    // is already in drawing units. The `'` is left unconsumed, and the
    // whole-string check in `parse` refuses it.
    c.i++;
    return { k: "name", text: tok.text as string };
  } else if (tok.kind === "(") {
    c.i++;
    e = expr(c, depth + 1);
    if (c.bad) return NOTHING;
    if (at(c) !== ")") return fail(c);
    c.i++;
  } else {
    return fail(c);
  }

  const mark = at(c);
  if (mark === "'") {
    c.i++;
    return { k: "feet", e };
  }
  if (mark === '"') {
    // Named for symmetry and because leaving it off would read as an oversight:
    // one drawing unit IS one inch under the assumption this module inherits.
    c.i++;
  }
  return e;
}

/** The same mark normalisation `parseLength` does — see `evaluateFormula`. */
const normaliseMarks = (s: string): string => s.replace(/′/g, "'").replace(/″|''/g, '"');

function parse(body: string, names: boolean): { ast: Ast; toks: Token[] } | null {
  const toks = tokenize(body, names);
  if (!toks || toks.length === 0) return null;
  const c: Cursor = { toks, i: 0, bad: false };
  const ast = expr(c, 0);
  // ⚠ `c.i !== toks.length` is what rejects `=1 2` and `=(1+2))`. Without it a
  // prefix that happens to parse would answer for the whole string.
  if (c.bad || c.i !== toks.length) return null;
  return { ast, toks };
}

/**
 * ⚠⚠⚠ **EVERY INTERMEDIATE IS CHECKED, NOT JUST THE ANSWER — and the first
 * two versions of this file checked only the answer.**
 *
 * `Number.isFinite` on the way out looks sufficient, because Infinity and NaN
 * propagate through `+`, `-` and `*`. **They do not propagate through division
 * BY them.** `1 / Infinity` is 0: finite, unremarkable, and a coordinate at the
 * origin, from an expression that has no answer.
 *
 *     =1/(1/0)        would answer 0
 *     =5/(1e308*10)   would answer 0
 *
 * The first attempt at this refused a ZERO divisor, which fixes the first line
 * and not the second — the divisor there is Infinity, not zero. Refusing a
 * non-finite RESULT at the step that produces it fixes both, and needs no
 * special case for zero at all: `1/0` is Infinity and gets refused where it is
 * made, before anything can divide by it and turn it back into a number.
 *
 * ⚠ Found by deleting the original guard and watching all 17 tests stay green.
 * A numeric literal cannot be Infinity — `tokenize` rejects one that overflows
 * — so computing one is the only route in, and this is where that route ends.
 * (A NAME's value is checked the same way on the way in: a lookup answering
 * Infinity is refused, not divided by.)
 *
 * ⚠ The tree is evaluated after parsing rather than during it — it has to be,
 * since a parameter formula is parsed once and evaluated per instance — and
 * `evaluateFormula` goes through here too, so the rule above has one home.
 */
function evaluate(a: Ast, lookup: (name: string) => number | undefined): number | null {
  switch (a.k) {
    case "num":
      return a.v;
    case "name": {
      const v = lookup(a.text);
      return v !== undefined && Number.isFinite(v) ? v : null;
    }
    case "neg": {
      const v = evaluate(a.e, lookup);
      return v === null ? null : -v;
    }
    case "feet": {
      const v = evaluate(a.e, lookup);
      if (v === null) return null;
      const out = v * INCHES_PER_FOOT;
      return Number.isFinite(out) ? out : null;
    }
    case "chain": {
      let v = evaluate(a.first, lookup);
      if (v === null) return null;
      for (const { op, e } of a.rest) {
        const r = evaluate(e, lookup);
        if (r === null) return null;
        v = op === "+" ? v + r : op === "-" ? v - r : op === "*" ? v * r : v / r;
        if (!Number.isFinite(v)) return null;
      }
      return v;
    }
  }
}

/**
 * The first door takes no names, so nothing is ever looked up.
 *
 * ⚠ **Two guards, either of which is enough — MEASURED by mutation.** The
 * tokenizer's `names` flag refuses a letter before parsing, and this lookup
 * answers nothing after it; opening the tokenizer (both of its name branches)
 * left every test green, because a name then evaluates to null here. Kept
 * both on purpose: the flag is what keeps `=width` a SYNTAX failure rather
 * than a lookup that happens to fail, and this is what would still hold if
 * someone widened the flag.
 */
const NO_NAMES = (): undefined => undefined;

/**
 * Evaluate a formula, INCLUDING its leading `=`.
 *
 * Returns null for anything that is not a formula — a string with no `=`, or one
 * with an `=` that does not parse. The two are deliberately not distinguished:
 * every caller's next move for both is to try the string as something else.
 *
 * ⚠ The `=` is checked HERE rather than by the caller so that the rule has one
 * home. A caller that stripped its own `=` and handed over the body would make
 * this an evaluator that runs on unmarked text, which is the thing the header
 * argues must never exist.
 *
 * ⚠ NO NAMES through this door — `=width*2` is null, as it always was.
 */
export function evaluateFormula(raw: string): number | null {
  // The same mark normalisation `parseLength` does, for the same reason: a
  // drafter pasting from a word processor gets typographic marks and should not
  // have to know it. Idempotent, so it costs nothing when the caller has
  // already done it.
  const s = normaliseMarks(raw.trim());
  if (s[0] !== "=") return null;
  const parsed = parse(s.slice(1), false);
  if (!parsed) return null;
  return evaluate(parsed.ast, NO_NAMES);
}

/**
 * Does this string ASK for arithmetic?
 *
 * Exported so a caller can branch before parsing — `coords.ts` uses it to keep
 * the two languages visibly separate at the seam rather than relying on a null
 * from one parser falling through to the other, which would read as an
 * accident. It does NOT promise the formula is valid.
 */
export const isFormula = (raw: string): boolean => raw.trim().startsWith("=");

/* ── The second door: an expression that NAMES things ─────────────────── */

/** One name in an expression, and where it was written. */
export interface ExpressionName {
  /** As written, brackets removed and trimmed. */
  readonly text: string;
  /** Its span in `ParsedExpression.source`, brackets included. */
  readonly start: number;
  readonly end: number;
}

/**
 * An expression parsed once, to be evaluated as often as its names change.
 *
 * ⚠ The tree is opaque on purpose: what a caller may do with one is read its
 * names and evaluate it. The tree is this file's, so there is one evaluator.
 */
export interface ParsedExpression {
  /** The text the spans index — the input with typographic marks normalised. */
  readonly source: string;
  /** Every name, in the order written, repeats included. */
  readonly names: readonly ExpressionName[];
  /** Does it use a foot or inch mark? Only a LENGTH's formula may. */
  readonly marks: boolean;
  readonly tree: unknown;
}

/**
 * Parse an expression that may NAME things — a component parameter's
 * `formula` (`.amsys` §3.1). No leading `=`: the caller has already said this
 * text is a formula by where it stored it.
 *
 * Null when it does not parse. What a name MEANS is the caller's: this file
 * knows no parameters.
 */
export function parseExpression(body: string): ParsedExpression | null {
  const source = normaliseMarks(body);
  const parsed = parse(source, true);
  if (!parsed) return null;
  return {
    source,
    names: parsed.toks
      .filter((t) => t.kind === "name")
      .map((t) => ({ text: t.text as string, start: t.start, end: t.end })),
    marks: parsed.toks.some((t) => t.kind === "'" || t.kind === '"'),
    tree: parsed.ast,
  };
}

/**
 * Evaluate a parsed expression, asking `lookup` for each name's value.
 *
 * Null — never a guess — when a name has no value (`lookup` answers
 * undefined), or any step is not a finite number.
 */
export function evaluateExpression(
  p: ParsedExpression,
  lookup: (name: string) => number | undefined,
): number | null {
  return evaluate(p.tree as Ast, lookup);
}
