import { describe, expect, it } from "vitest";
import { codeWithoutComments } from "./sourceScan";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **THE VALIDATE INVENTORY — a FOURTH reach, and nothing was counting it.**
 *
 * A `validate:` callback returns the sentence a drafter reads when what they
 * typed is refused. `session.ts` hands it straight to `onEcho(err, "error")`:
 *
 * ```ts
 * const err = p.req.validate?.(text);
 * if (err) { this.cb.onEcho(err, "error"); return; }
 * ```
 *
 * So it is drafter-facing, it is a refusal — the position a drafter is MOST
 * likely to be reading carefully — and **no inventory could see it**. All 67
 * were English until 2026-08-26.
 *
 * ## ⚠⚠ Why the echo inventory is blind to it, which is the lesson
 *
 * `echoInventory` matches the CALL SITE — `ctx.echo(` / `this.cb.onEcho(`. A
 * validate message is not echoed where it is written: it is *returned* in a
 * command file and echoed later from inside `session.ts`. The literal and the
 * echo are in different files, so a call-site detector cannot connect them.
 *
 * **This is the same blind spot as the `ctx.echo` detector that could not see
 * `session.ts` itself** — a detector cannot see a call form it does not name.
 * One list is not coverage; the position matters, not just the verb.
 *
 * ⚠ Found 2026-08-26 while costing `commands/xref`, and it had survived FOUR
 * completed slices: `commands/modify`, `commands/block`, `commands/annotate`
 * and `commands/file` were all declared done with unkeyed validate messages
 * still in them. `arrayCommand.ts` held `"A whole number, at least one."` on
 * the line BELOW a sibling that already resolved `array.validate.wholeAtLeastOne`
 * — the key existed, and the string beside it was never migrated.
 *
 * ## What this detector judges
 *
 * The SHAPE of the returned value, never the string: a string or template
 * literal in a RETURN position inside a `validate:` callback. `t(…)` and
 * `tPlural(…)` return positions do not match, because the character after the
 * `?` / `:` / `return` is `t`, not a quote.
 *
 * The span is walked with a depth counter rather than a fixed window.
 *
 * ⚠⚠ **FOUR COUNTS BEFORE THIS ONE WAS RIGHT, and they were wrong in BOTH
 * directions — which is the only reason any of them got caught.**
 *
 * | count | method | why it was wrong |
 * |---|---|---|
 * | 90 in 46 | 400-character window | spilled past the callback into whatever followed |
 * | 58 in 31 | depth walk, no string skipping | cut spans at commas INSIDE the message |
 * | 70 in 36 | + strings skipped, `t(`/`tPlural(` stripped by NAME | counted a `t()` call's own params as returns |
 * | **67 in 35** | frame-aware, no call names at all | what this file is built on |
 *
 * The 58 was reported as the cost of the slice and under-read it. The 70
 * over-read it: stripping calls **by name** left `dimOverrideCommand.ts` listed
 * while it was completely keyed, because `noShadowedT` forces it to import
 * `{ t as tr }` and the detector had never heard of `tr`. ⚠⚠ **A guard keyed to
 * one spelling of a call is a guard a rename defeats** — so this one names no
 * calls: a literal counts only when nothing enclosing it is an argument list or
 * an object literal, whatever the callee happens to be called.
 *
 * **A count produced by a detector is a claim about the detector.** Every one of
 * these was caught by two instruments disagreeing, never by one looking right.
 *
 * ## ⚠⚠ It is a TOTAL check, not a floor — the class was CLOSED in one pass
 *
 * It was written as an inventory of 35 files because that is what the other
 * three are. But all 67 strings were migrated in the same slice, so a list
 * would have been an empty list — and an empty list makes every assertion over
 * it vacuous. It asserts the whole tree instead: **no file may return an
 * unkeyed refusal from a `validate:` callback.**
 *
 * ⚠ A total check needs a different vacuity guard from a list. "Nobody holds
 * one" is also true when the detector has stopped finding `validate:` at all,
 * so the floor here is the number of callbacks SEEN — over 100 — rather than
 * the number of faults found.
 *
 * ## ⚠ What it cannot see
 *
 * - **A message from a helper TWO OR MORE hops away.** ⚠⚠ This limit was
 *   revisited on 2026-09-05, exactly as the sentence that stood here said it
 *   should be: *"the one thing here worth revisiting if a delegating callback
 *   ever turns out to hold English."* One did — `renameCommand.ts` wrote
 *   `validate: (v) => renameRefusal(...)` and `renameRefusal` returned the bare
 *   English `"A name cannot be empty."`, which a French drafter was shown from
 *   the Layers panel. **The note was right and nobody had read it.**
 *   The guard now follows ONE hop into a named function and no further; the
 *   planted test pins that reach in both directions, so two hops is a stated
 *   limit rather than an accident.
 * - **A message from a VARIABLE**, or from a helper reached through a property
 *   (`x.why(v)`) or an alias. Still invisible.
 * - **Nothing about the STRING.** A keyed call with a bad key passes here;
 *   `i18n.test.ts` owns that.
 * - **Comparisons.** `=== "world"` is not a return position and is not listed,
 *   so a file is not pinned here by a string it merely tests against.
 */
/** A token that means "this is the value coming back". */
const RETURN_TOKEN = /(?:\breturn|\?|:|=>|\|\||\?\?)\s*$/;

/**
 * Does this callback body return a bare literal?
 *
 * ⚠⚠ **Frame-aware, and NOT by stripping `t(…)` by NAME — that was wrong twice.**
 *
 * The first version tested the raw span, so a `t()` call's own params —
 * `t("style.refuse.hint", { command: "LINETYPE" })` — read as return values,
 * because an object VALUE sits behind a `:` exactly like a ternary's else
 * branch. Ten fully-keyed files were listed on that alone.
 *
 * The second version stripped calls named `t` / `tPlural` first. That listed
 * `dimOverrideCommand.ts`, which is **completely keyed** — it imports
 * `{ t as tr }` because `noShadowedT` forbids binding `t`, so the sanctioned
 * alias made the detector blind. A guard keyed to one spelling of a call is a
 * guard that a rename defeats.
 *
 * So: no names at all. A literal counts only when nothing enclosing it is a
 * CALL's argument list or an OBJECT literal — whatever that call is called.
 */
function returnsLiteral(span: string): boolean {
  const stack: string[] = [];
  for (let i = 0; i < span.length; i++) {
    const c = span[i];
    if (c === '"' || c === "'" || c === "`") {
      const enclosed = stack.some((f) => f !== "group" && f !== "block");
      if (!enclosed && RETURN_TOKEN.test(span.slice(0, i))) return true;
      for (i++; i < span.length; i++) {
        if (span[i] === "\\") i++;
        else if (span[i] === c) break;
      }
      continue;
    }
    if (c === "(") {
      // A `(` right after a name or a closing bracket opens an ARGUMENT LIST;
      // anything else is a grouping paren, and a grouped ternary is a return.
      stack.push(/[\w$)\]]\s*$/.test(span.slice(0, i)) ? "call" : "group");
    } else if (c === "[") stack.push("index");
    else if (c === "{") {
      // `=> {` opens a FUNCTION BODY, where a `return` really does return.
      stack.push(/=>\s*$/.test(span.slice(0, i)) ? "block" : "object");
    } else if (c === ")" || c === "]" || c === "}") stack.pop();
  }
  return false;
}

/**
 * The body of one `validate:` callback, walked by depth so a nested call cannot
 * end it early.
 *
 * ⚠⚠ **String contents are skipped, and that is not a detail.** The first
 * version treated every `,` as structure, so `validate: () => "Answer Yes, No,
 * or Always."` was cut after `"Answer Yes` — the span ended inside its own
 * message. Four files were missed that way, all of them holding real English,
 * and they only surfaced because a second detector disagreed with the first.
 */
function validateSpans(src: string): string[] {
  const out: string[] = [];
  const re = /\bvalidate:\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const from = m.index + m[0].length;
    let depth = 0;
    let j = from;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '"' || c === "'" || c === "`") {
        // Skip to the closing quote, honouring backslash escapes.
        const quote = c;
        for (j++; j < src.length; j++) {
          if (src[j] === "\\") j++;
          else if (src[j] === quote) break;
        }
        continue;
      }
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (depth === 0) break;
        depth--;
      } else if (c === "," && depth === 0) break;
    }
    out.push(src.slice(from, j));
  }
  return out;
}

const holdsUnkeyedValidate = (src: string): boolean =>
  validateSpans(src).some(returnsLiteral);

/**
 * Every top-level named function body in the tree, keyed by name — the lookup
 * the ONE HOP below needs.
 *
 * ⚠ Names are not scoped or import-resolved. Two files defining the same name
 * would merge, which can only ever make this over-inclusive — and an
 * over-inclusive guard fails loudly and gets looked at, where an under-inclusive
 * one passes quietly. That is the direction to be wrong in here.
 */
function functionBodies(sources: readonly { path: string; code: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const re = /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  for (const { path, code: src } of sources) {
    /**
     * ⚠⚠ **`src/i18n/` is skipped, and by POSITION rather than by name.**
     * `t` is a function whose own body returns bare string literals — it is the
     * thing that RESOLVES them — so following a hop into it flags every keyed
     * callback in the product. Excluding it by the name `t` is the defect this
     * file already records twice: `noShadowedT` forces `{ t as tr }` in places,
     * and a guard keyed to one spelling is a guard a rename defeats. The
     * resolver is identified by where it lives.
     */
    if (/(^|\/)i18n\//.test(path)) continue;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      // From the name, find the body's opening brace, then walk to its match.
      const open = src.indexOf("{", m.index + m[0].length);
      if (open < 0) continue;
      /**
       * ⚠⚠ **Only helpers that DECLARE they return a `string`.**
       *
       * `libraryRenameRefusal` returns `"empty" | "taken" | null` — TOKENS the
       * caller maps to keyed sentences, not messages. The first run of this pass
       * flagged it, and it was right to fail loudly rather than quietly: a
       * literal union in the signature is the caller saying "these are not
       * words a drafter reads".
       *
       * ⚠ This judges the SIGNATURE, never the string — the distinction the
       * whole file is built on. A helper with no return annotation is therefore
       * NOT followed, which is a stated limit and the planted test pins it.
       */
      /**
       * ⚠ Read the RETURN annotation only — the text between the parameter
       * list's closing `)` and the body's `{`. My first attempt sliced from the
       * function name and matched `v: string`, the PARAMETER type, so every
       * helper taking a string looked like one returning a message and
       * `libraryRenameRefusal` stayed flagged.
       */
      let parens = 0;
      let close = -1;
      for (let k = m.index + m[0].length - 1; k < open; k++) {
        if (src[k] === "(") parens++;
        else if (src[k] === ")") {
          parens--;
          if (parens === 0) {
            close = k;
            break;
          }
        }
      }
      if (close < 0) continue;
      const returns = src.slice(close + 1, open);
      if (!/\bstring\b/.test(returns)) continue;
      let depth = 0;
      let j = open;
      for (; j < src.length; j++) {
        const c = src[j];
        if (c === '"' || c === "'" || c === "`") {
          const quote = c;
          for (j++; j < src.length; j++) {
            if (src[j] === "\\") j++;
            else if (src[j] === quote) break;
          }
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) break;
        }
      }
      out.set(m[1], src.slice(open, j + 1));
    }
  }
  return out;
}

/** Names called inside a span, ignoring property access (`x.foo(`). */
function calledNames(span: string): string[] {
  const out: string[] = [];
  const re = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(span)) !== null) out.push(m[1]);
  return out;
}

/**
 * ⚠⚠ **ONE HOP, and this is the revisit the note above asked for.**
 *
 * The limits section already named this case — *"a message from a helper or a
 * variable … the one thing here worth revisiting if a delegating callback ever
 * turns out to hold English"* — and on 2026-09-05 one did.
 * `renameCommand.ts` wrote `validate: (v) => renameRefusal(ctx.drawing, kind,
 * from, v)`, and `renameRefusal` returned the bare English `"A name cannot be
 * empty."` while its own sibling twelve lines below resolved the very same key.
 * **Driven in `fr-FR` it answered a French drafter in English**, and this
 * TOTAL check passed over it — because the literal is one call away from the
 * callback, and a detector cannot see its own call form.
 *
 * ⚠ **ONE hop and no further, deliberately.** Arbitrary depth would drag in
 * every string any transitively-called function returns, and the false
 * positives would get the guard disabled — which is the failure mode this file
 * already records for a guard that fires on rewording. The planted test below
 * pins the reach at exactly one: two hops is NOT caught, and that is a stated
 * limit rather than an accident.
 */
function holdsUnkeyedViaHelper(src: string, bodies: Map<string, string>): boolean {
  return validateSpans(src).some((span) =>
    calledNames(span).some((name) => {
      const body = bodies.get(name);
      // `=> ` so the body's brace registers as a FUNCTION BLOCK rather than an
      // object literal — `returnsLiteral` distinguishes the two by what precedes
      // the `{`, and a bare body would read as an object and hide every return.
      return body !== undefined && returnsLiteral(`=> ${body}`);
    }),
  );
}

/**
 * ⚠⚠ The local regex stripper this replaced only removed a `//` comment that
 * STARTS a line, so a trailing `// … Draft's …` leaked an apostrophe and
 * inverted the quote parity for the rest of the file. It was found in
 * `parenthesisedPlural`, which shared it and WAS hiding a defect.
 *
 * ⚠ Re-measured here when the flaw came to light: this guard's answer was
 * unaffected — still zero files, 194 callbacks seen. A shared bug is not a
 * shared wrong result, and it is worth saying which it was.
 */
const stripComments = codeWithoutComments;

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ validate: refusals resolve through the catalogue — TOTAL", () => {
  const holdingOne = () =>
    walk(new URL("../", import.meta.url))
      .filter((f) => holdsUnkeyedValidate(stripComments(f.text)))
      .map((f) => f.path)
      .sort();

  /**
   * ⚠⚠ **A total check needs a DIFFERENT vacuity guard from a list.**
   *
   * "No file holds an unkeyed validate message" is also true when the detector
   * has stopped finding `validate:` at all — a rename of the option, a change to
   * the walk, and this file goes green over the whole class. So the floor here
   * is the number of callbacks SEEN, not the number of faults found.
   */
  /**
   * ⚠⚠ **The reach of the one-hop pass, PLANTED — because a detector's reach is
   * a claim like any other and this one is deliberately bounded.**
   *
   * Two hops must NOT be caught. That is not a defect to fix later: it is the
   * stated limit, and a test that pins it is what stops the next reader assuming
   * the guard is transitive.
   */
  it("⚠ follows a helper ONE hop, and demonstrably not two", () => {
    const oneHop = `
      function why(v: string): string | null {
        if (!v) return "A name cannot be empty.";
        return null;
      }
      const x = { validate: (v: string) => why(v) };
    `;
    const twoHops = `
      function deeper(v: string): string | null {
        if (!v) return "A name cannot be empty.";
        return null;
      }
      function why(v: string): string | null {
        return deeper(v);
      }
      const x = { validate: (v: string) => why(v) };
    `;
    const keyed = `
      function why(v: string): string | null {
        if (!v) return t("rename.refuse.empty");
        return null;
      }
      const x = { validate: (v: string) => why(v) };
    `;
    // ⚠ A helper returning TOKENS, not messages — the false positive the first
    // run of this pass produced, from `libraryRenameRefusal`.
    const tokens = `
      function why(v: string): "empty" | "taken" | null {
        if (!v) return "empty";
        return null;
      }
      const x = { validate: (v: string) => why(v) };
    `;
    const bodiesOf = (src: string) => functionBodies([{ path: "x/y.ts", code: src }]);
    expect(holdsUnkeyedViaHelper(oneHop, bodiesOf(oneHop)), "one hop missed").toBe(true);
    expect(
      holdsUnkeyedViaHelper(tokens, bodiesOf(tokens)),
      "a token-returning helper is not a message",
    ).toBe(false);
    expect(holdsUnkeyedViaHelper(keyed, bodiesOf(keyed)), "a keyed helper was flagged").toBe(
      false,
    );
    // ⚠ The stated limit, asserted rather than described.
    expect(holdsUnkeyedViaHelper(twoHops, bodiesOf(twoHops)), "two hops is NOT the reach").toBe(
      false,
    );
    // ⚠ And the direct case still belongs to the original detector, not this one:
    // a literal written INSIDE the callback has no helper to follow.
    expect(
      holdsUnkeyedViaHelper('validate: (v) => (v ? null : "No."),', new Map()),
      "the one-hop pass must not claim the direct case",
    ).toBe(false);
  });

  it("⚠⚠ no validate callback reaches an unkeyed refusal through a HELPER either", () => {
    const files = walk(new URL("../", import.meta.url));
    const bodies = functionBodies(
      files.map((f) => ({ path: f.path, code: stripComments(f.text) })),
    );
    // ⚠ Anti-vacuity: an empty body map would make the whole assertion pass.
    expect(bodies.size, "no function bodies were read at all").toBeGreaterThan(200);
    const offenders = files
      .filter((f) => holdsUnkeyedViaHelper(stripComments(f.text), bodies))
      .map((f) => f.path)
      .sort();
    expect(
      offenders,
      "these hand a validate callback a helper that returns an unkeyed English refusal",
    ).toEqual([]);
  });

  it("still reads real callbacks, so the check below cannot pass vacuously", () => {
    const spans = walk(new URL("../", import.meta.url)).flatMap((f) =>
      validateSpans(stripComments(f.text)),
    );
    expect(spans.length).toBeGreaterThan(100);
  });

  it("covers something, so neither case below is vacuous", () => {
    // ⚠ And the matcher really does discriminate — a guard whose regex is wrong
    // reads exactly like a clean codebase.
    expect(holdsUnkeyedValidate('validate: (v) => (v > 0 ? null : "Must be positive."),')).toBe(
      true,
    );
    expect(holdsUnkeyedValidate('validate: (v) => (v > 0 ? null : t("x.y")),')).toBe(false);
    // ⚠ The multi-line form, which is how most of them are actually written.
    expect(
      holdsUnkeyedValidate('validate: (v) =>\n  ok(v)\n    ? null\n    : t("x.y", { n: 1 }),'),
    ).toBe(false);
    // ⚠ A block body with an early return, which the ternary-only first draft missed.
    expect(
      holdsUnkeyedValidate('validate: (v) => {\n  if (!v) return "A name cannot be empty.";\n  return null;\n},'),
    ).toBe(true);
    expect(
      holdsUnkeyedValidate('validate: (v) => {\n  if (!v) return t("x.y");\n  return null;\n},'),
    ).toBe(false);
    // ⚠⚠ A comparison is NOT a return position — otherwise a fully keyed file
    // could never leave the list because of a string it merely tests against.
    expect(
      holdsUnkeyedValidate('validate: (v) => (v.toLowerCase() === "world" ? t("x.y") : null),'),
    ).toBe(false);
    // ⚠ A separator inside a call is an argument, not a return.
    expect(
      holdsUnkeyedValidate('validate: (v) => (ok(v) ? null : t("x.y", { list: a.join(", ") })),'),
    ).toBe(false);
    // ⚠⚠ The depth walk: a nested object must not end the span early, or a
    // literal after it reads as being outside the callback.
    expect(
      holdsUnkeyedValidate('validate: (v) => (check(v, { a: 1 }) ? null : "No."),\nprompt: "Enter a name",'),
    ).toBe(true);
    // ⚠⚠ A COMMA INSIDE THE MESSAGE must not end the span — the bug that hid
    // four files.
    expect(
      holdsUnkeyedValidate('validate: (v) => (ok(v, "a, b, c") ? null : "One of: Left, Top, Right."),'),
    ).toBe(true);
    // ⚠ The span must not run past the end of the callback into a later literal.
    expect(
      holdsUnkeyedValidate('validate: (v) => (ok(v) ? null : t("x.y")),\n  prompt: "Enter a name",\n  defaultValue: "none",'),
    ).toBe(false);
    // ⚠⚠ THE ALIAS CASE, which the name-stripping version got wrong:
    // `noShadowedT` forces `import { t as tr }`, and a canonical keyword passed
    // as a PARAM of that call is not a returned message.
    expect(
      holdsUnkeyedValidate('validate: (v) => (ok(v) ? null : tr("dimo.validate.override", { clear: "Clear", exit: "eXit" })),'),
    ).toBe(false);
    // ⚠ And a literal returned beside such a call is still caught, so the
    // allowance above cannot hide a real one.
    expect(
      holdsUnkeyedValidate('validate: (v) => (ok(v) ? tr("x.y", { a: "A" }) : "Say yes or no."),'),
    ).toBe(true);
  });

  it("⚠⚠ NO file refuses a drafter in English from a validate callback", () => {
    expect(
      holdingOne(),
      "these return an unkeyed refusal that session.ts echoes as an error — key them",
    ).toEqual([]);
  });
});
