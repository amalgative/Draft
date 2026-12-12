/**
 * Reading Draft's own source the way a lexer would — for the guards that have
 * to know whether a match is inside a string.
 *
 * ## ⚠⚠ Why this exists, which is a defect story
 *
 * Two guards were written with the same shortcut: regex-strip the comments
 * first, then walk the result looking for quotes. The stripper was
 * `/^[ \t]*\/\/.*$/gm` — copied from `echoInventory`, where it has always been
 * fine — and it only removes a `//` comment that **starts a line**.
 *
 * `engine/export/dxf.ts` has this, at the end of a line of code:
 *
 * ```ts
 * w.push(3, e.tag) // The prompt. Draft's tag IS its prompt (§7.4).
 * ```
 *
 * The apostrophe in *Draft's* survived, opened a string that never closed, and
 * **every quote after it was read with inverted parity** — real strings became
 * code and code became strings. `parenthesisedPlural` reported that file clean
 * while it held `${n} layout(s) were not exported`, four hundred lines further
 * down.
 *
 * ⚠ It was found by reading the file for an unrelated reason. Nothing failed.
 * A scanner that is out of phase does not crash; it reports exactly what a
 * clean file reports, which is why **a guard built on a shortcut needs a case
 * that proves the shortcut** — see the tests beside the guards that use this.
 *
 * ⚠ The `validate:` inventory shared the flaw and its ANSWER was unaffected
 * (re-measured: still zero, 194 callbacks seen). A shared bug is not a shared
 * wrong result, and saying so is part of reporting it honestly.
 *
 * ## What this does instead
 *
 * ONE pass, in which comments, regexes and strings are all lexical states. A
 * comment cannot leak a quote because a comment is never entered from inside a
 * string, and a string is never entered from inside a comment.
 *
 * ⚠ It is not a TypeScript parser and does not need to be. The one genuinely
 * ambiguous case in JavaScript is `/`, which begins a regex or divides; it is
 * read as a regex only where a value cannot already have ended (after an
 * operator, an opening bracket, or `return`). A misread there costs a skipped
 * regex, never a desynchronised string.
 */

/** One string or template literal, with the 1-based line its quote opened on. */
export interface SourceLiteral {
  readonly text: string;
  readonly line: number;
}

/** True where a `/` starts a regex rather than dividing. */
const REGEX_POSITION = /[=(,:[!&|?{};+\-*%]$|return$/;

/**
 * Every string and template literal in a source file, comments excluded.
 *
 * ⚠ Template literals are returned RAW, `${…}` and all: a caller looking for
 * prose wants to see the holes, and one looking for a dodge wants the text
 * around them.
 */
export function sourceLiterals(src: string): SourceLiteral[] {
  const out: SourceLiteral[] = [];
  // The last few non-space characters, for the `/` decision above.
  let prev = "";
  let line = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") {
      line++;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      line++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i++;
      continue;
    }
    if (c === "/" && REGEX_POSITION.test(prev)) {
      for (i++; i < src.length; i++) {
        if (src[i] === "\\") {
          i++;
          continue;
        }
        // A character class may hold an unescaped `/`.
        if (src[i] === "[") {
          for (i++; i < src.length && src[i] !== "]"; i++) if (src[i] === "\\") i++;
          continue;
        }
        if (src[i] === "/" || src[i] === "\n") break;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const opened = line;
      let text = "";
      let j = i;
      /**
       * ⚠⚠ **A `'` or `"` ENDS AT THE NEWLINE, and this file's own header was
       * wrong about why that matters.** It said a misread `/` *"costs a skipped
       * regex, never a desynchronised string"* — true only because of the stop
       * added here. Without it, `/don't/` in a position the regex heuristic
       * reads as DIVISION opens a string that runs to END OF FILE, and every
       * literal after it is swallowed into one span and never scanned.
       *
       * ⚠ Flagged 2026-09-06 by the Redline session, who met the same silence
       * from a different mechanism: their stripper deleted the rest of any line
       * after a `//` INSIDE a string, and a URL was enough. **An absence
       * assertion over a lossy stripper cannot fail for the right reason.**
       *
       * ⚠ A template literal legitimately spans lines, so only the two quote
       * forms stop. An unterminated one is not a literal and is NOT emitted —
       * scanning resumes at the newline.
       */
      let terminated = false;
      for (j++; j < src.length; j++) {
        if (src[j] === "\\") {
          text += src[j + 1] ?? "";
          j++;
          continue;
        }
        if (src[j] === c) {
          terminated = true;
          break;
        }
        if (src[j] === "\n") {
          if (c !== "`") break;
          line++;
        }
        text += src[j];
      }
      if (terminated || c === "`") out.push({ text, line: opened });
      i = j;
      continue;
    }
    if (!/\s/.test(c)) prev = (prev + c).slice(-8);
  }
  return out;
}

/**
 * The file with comments and regex literals removed and strings left in place.
 *
 * For guards that walk STRUCTURE — brackets, `validate:` callbacks — rather
 * than prose. Newlines are preserved so reported line numbers stay honest.
 */
export function codeWithoutComments(src: string): string {
  let out = "";
  let prev = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") out += "\n";
        i++;
      }
      i++;
      continue;
    }
    if (c === "/" && REGEX_POSITION.test(prev)) {
      // ⚠ Replaced by a token rather than deleted, so a caller counting
      // brackets does not see the two sides of a regex become adjacent.
      out += "RE";
      for (i++; i < src.length; i++) {
        if (src[i] === "\\") {
          i++;
          continue;
        }
        if (src[i] === "[") {
          for (i++; i < src.length && src[i] !== "]"; i++) if (src[i] === "\\") i++;
          continue;
        }
        if (src[i] === "/" || src[i] === "\n") break;
      }
      continue;
    }
    // Strings pass through whole — a guard walking structure still needs them,
    // and stepping over them here is what stops a quote inside one being read
    // as an opening quote later.
    if (c === '"' || c === "'" || c === "`") {
      const start = i;
      let j = i;
      for (j++; j < src.length; j++) {
        if (src[j] === "\\") {
          j++;
          continue;
        }
        if (src[j] === c) break;
      }
      out += src.slice(start, j + 1);
      i = j;
      continue;
    }
    out += c;
    if (!/\s/.test(c)) prev = (prev + c).slice(-8);
  }
  return out;
}
