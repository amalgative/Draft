/**
 * §10.5's syntax highlighting, as a pure function over one line.
 *
 * "Syntax highlighting by token class: root commands, keywords in brackets,
 * coordinates and numbers, errors and warnings — all themed (§11.2)." That is
 * four classes and a fallback, and this file is the whole of the rule: the
 * component maps a class to a CSS variable and does no parsing of its own.
 *
 * **It takes a PREDICATE for "is this a command" rather than importing the
 * registry**, which keeps it testable without one and keeps `registry.ts` out of
 * the render path's dependency graph. It is also the honest shape: whether `L`
 * is a command depends on §11.1's alias overrides, which the caller already
 * knows about and this file should not.
 */

import type { LogLine } from "./CommandLine";

export type TokenClass = "command" | "keyword" | "number" | "error" | "plain";

export interface Token {
  text: string;
  cls: TokenClass;
}

/**
 * Keywords and defaults, and NUMBERS, in one pass.
 *
 * ⚠ **A default in ANGLE brackets is a keyword too**, which §10.5 does not say
 * in as many words. `<Rectangular>` and `[Rectangular/Polygonal]` are the same
 * kind of thing — an answer the drafter can give — and §10.2 renders them as one
 * sentence. Colouring the list and not the default would read as an oversight
 * rather than as a distinction, and there is no third colour that would mean
 * anything.
 *
 * The number pattern deliberately swallows what a COORDINATE is made of rather
 * than trying to recognise coordinates as a unit: §1.1 accepts `10`, `10,5`,
 * `@10<45` and `3,4,5`, and the separators between the numbers are punctuation
 * that means nothing on its own. Highlighting the numbers gets every form right
 * without this file having to learn §1.1's grammar.
 *
 * ⚠⚠ **A number is a STANDALONE token, never digits inside a word.** STYLE's
 * `?` lists the installed fonts, and the font names `C059`, `D050000L`, `P052`
 * and `Z003` came out with their digits coloured as numbers, which reads as a
 * value in the middle of a name. So a number may not touch a letter, digit or
 * underscore on either side: the lookbehind refuses `C059`'s `059`, the
 * lookahead refuses `3D` and `2nd`. Punctuation still separates, which is what
 * keeps `10,5`, `@10<45` and `(3)` coloured.
 *
 * ⚠ The `\.\d` and `x.` arms stop a refused decimal being cut in two: without
 * them, `1.5a` would back off to a coloured `1`, and `v1.5` would colour `5`.
 *
 * ⛔ **STATED LIMIT: a number that is a WORD of a name is still a number.**
 * The `2` in `Noto Sans Symbols 2` stands alone, exactly as the `2` in
 * `2 layers` does, and nothing in one line tells them apart. A unit glued on
 * (`14px`) now reads as a word too; that is the same rule, applied.
 */
const PATTERN =
  /(\[[^\]]*\]|<[^>]*>)|((?<![\p{L}\p{N}_]|[\p{L}\p{N}_]\.)-?\d+(?:\.\d+)?(?![\p{L}\p{N}_]|\.\d))/gu;

/**
 * The line, split into coloured runs.
 *
 * An ERROR is one run, whole. §10.5 lists errors as a token class of their own,
 * and a line that IS an error is an error throughout — picking out the numbers
 * inside "no file at site.amdr" would say the numbers were the interesting part.
 */
export function tokenize(
  line: Pick<LogLine, "text" | "kind">,
  isCommand: (word: string) => boolean,
): Token[] {
  // ⚠ NO empty-string guard, and a mutation is why: removing one made no
  // difference to any input. An empty line matches nothing, so the loop below
  // emits nothing and the tail slice is empty — the guard was unreachable
  // behaviour. Deleted rather than kept as belt-and-braces, the same call the
  // dead clamp inside `CMDLINES` got.
  if (line.kind === "error") return [{ text: line.text, cls: "error" }];

  const out: Token[] = [];
  let rest = line.text;

  /**
   * What the drafter TYPED leads with the thing they typed it for.
   *
   * Only on an `input` line, and only the first word: `LINE` at an idle prompt
   * is a command, and `Rectangular` answering a prompt is a keyword the command
   * offered rather than a command of its own. The caller's predicate decides,
   * so an alias override moves the colour with the alias.
   */
  if (line.kind === "input") {
    const m = /^(\S+)/.exec(rest);
    if (m && isCommand(m[1])) {
      out.push({ text: m[1], cls: "command" });
      rest = rest.slice(m[1].length);
    }
  }

  let last = 0;
  PATTERN.lastIndex = 0;
  for (let m = PATTERN.exec(rest); m !== null; m = PATTERN.exec(rest)) {
    if (m.index > last) out.push({ text: rest.slice(last, m.index), cls: "plain" });
    out.push({ text: m[0], cls: m[1] !== undefined ? "keyword" : "number" });
    last = m.index + m[0].length;
  }
  if (last < rest.length) out.push({ text: rest.slice(last), cls: "plain" });
  return out;
}

/**
 * The CSS variable each class resolves to (§11.2).
 *
 * Variables rather than literals because §11.2 makes colour user-definable
 * across four surfaces, and a hex code here would be the one part of the command
 * line a theme could not reach.
 */
export const TOKEN_VAR: Record<TokenClass, string> = {
  command: "var(--cmd-command)",
  keyword: "var(--cmd-keyword)",
  number: "var(--cmd-number)",
  error: "var(--danger)",
  plain: "inherit",
};
