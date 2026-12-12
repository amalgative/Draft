import type { HatchPattern, PatternLine } from "./pattern";

/**
 * A pattern as a `.pat` file defines it.
 *
 * ⚠⚠ **IT IS A `HatchPattern`, and it was not when this was first written.**
 * `description` was then `descriptionKey: StringKey`, which a file-supplied
 * description can never be — the author's prose has no key and never can, since
 * there is nothing to translate it into and nobody to translate it. So this
 * started as a separate type with `description: string`.
 *
 * ⛔ `HatchPattern.description` is a discriminated union now, so a parsed
 * pattern IS one, carrying `{ kind: "text" }`. The alias stays because the name
 * says something the type does not: that these came out of a file and are
 * therefore unvalidated by anything but this parser.
 */
export type ParsedPattern = HatchPattern;

/** Why one line of a `.pat` file could not be used. */
export type PatIssueReason =
  /** A family line appeared before any `*NAME` header. */
  | "family-before-header"
  /** A family needs at least angle, x, y, delta-x, delta-y. */
  | "too-few-fields"
  /** A field is not a finite number. */
  | "not-a-number"
  /** `delta-y` is the perpendicular spacing; zero or negative-zero is no family. */
  | "zero-spacing"
  /** A `*NAME` header with no usable family lines under it. */
  | "no-families"
  /** A second `*NAME` for a name already defined in this file. */
  | "duplicate-name"
  /** A `*` header with nothing after the asterisk. */
  | "unnamed-pattern";

export interface PatIssue {
  /** 1-based, so it matches what an editor shows. */
  readonly line: number;
  /** The offending text, trimmed — a drafter has to find it in their own file. */
  readonly text: string;
  readonly reason: PatIssueReason;
  /** The pattern being read when this happened, if a header had been seen. */
  readonly pattern?: string;
}

export interface PatParseResult {
  readonly patterns: ParsedPattern[];
  readonly issues: PatIssue[];
}

/**
 * Parse a conventional `.pat` hatch pattern definition file.
 *
 * ```
 * ;; a comment
 * *ANSI31, ANSI Iron, Brick, Stone masonry
 * 45, 0, 0, 0, 3.175
 * *NET, Horizontal / vertical grid
 * 0, 0, 0, 0, 3.175
 * 90, 0, 0, 0, 3.175
 * ```
 *
 * ⛔⛔ **IT NEVER THROWS, AND THAT IS THE MAIN DESIGN DECISION.** `acad.pat` is
 * some seventy patterns; an office file is whatever a firm has accumulated. One
 * malformed line must not cost the other sixty-nine — so every problem becomes
 * an `issue` naming the line number and the text, and parsing continues. A
 * parser that throws on the first bad byte turns "your file has a typo on line
 * 412" into "your file cannot be read".
 *
 * ⚠⚠ **UNITS PASS THROUGH UNTOUCHED, because the file does not carry them.**
 * `acad.pat` is authored in inches and `acadiso.pat` in millimetres, and
 * **nothing inside either file says which** — the reference application decides from
 * which file it loaded. Converting here would mean guessing. The caller knows the
 * drawing's units and the file it opened; this returns the author's numbers.
 *
 * ⚠ Angles and origins pass through as the file states them: a `.pat` file is a
 * LIBRARY definition, so unlike a DXF HATCH's group-53 angles there is no
 * instance rotation baked in and nothing to subtract. That asymmetry is why this
 * is a different front end from the DXF reader rather than the same one.
 *
 * ⚠ A hostile file cannot make this loop: every line is consumed once and each
 * field count is bounded by that line's own length.
 */
export function parsePat(text: string): PatParseResult {
  const patterns: ParsedPattern[] = [];
  const issues: PatIssue[] = [];
  /** By lower-cased name, for the duplicate check — `patternByName` matches that way. */
  const byName = new Map<string, ParsedPattern>();

  let name: string | null = null;
  let description = "";
  let lines: PatternLine[] = [];
  let headerLine = 0;

  const issue = (line: number, text: string, reason: PatIssueReason): void => {
    issues.push({ line, text, reason, ...(name === null ? {} : { pattern: name }) });
  };

  /** Close the pattern being read, if it earned closing. */
  const flush = (): void => {
    if (name === null) return;
    if (lines.length === 0) {
      issue(headerLine, `*${name}`, "no-families");
    } else if (byName.has(name.toLowerCase())) {
      // ⚠ FIRST definition wins. A file that redefines a name is reporting a
      // problem, and silently taking the last one hides which was used.
      issue(headerLine, `*${name}`, "duplicate-name");
    } else {
      const p: ParsedPattern = { name, description: { kind: "text", text: description }, lines };
      patterns.push(p);
      byName.set(name.toLowerCase(), p);
    }
    name = null;
    description = "";
    lines = [];
  };

  /*
   * ⛔ **THERE WAS A BOM STRIP HERE AND IT WAS DEAD CODE.** Its comment claimed
   * a leading U+FEFF makes `*ANSI31` fail to start with `*` and takes the whole
   * file down. **`String.prototype.trim()` removes U+FEFF** — it is WhiteSpace
   * in ECMAScript — and every line below is trimmed before anything looks at
   * it, so the strip never did anything.
   *
   * ⚠⚠ The test for it passed either way, and a MUTATION found that: deleting
   * the strip changed no result. A defensive line with a confident comment
   * about a failure it does not prevent is worse than no line, because the next
   * reader trusts it. The BOM test stays — it pins the BEHAVIOUR, which is real
   * and which nothing here now implements on purpose.
   */
  const raw = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < raw.length; i++) {
    const lineNo = i + 1;
    const line = raw[i]!.trim();
    // Blank, and `;` comments — the reference application's own files open with
    // a block of them.
    if (line === "" || line.startsWith(";")) continue;

    if (line.startsWith("*")) {
      flush();
      const rest = line.slice(1);
      const comma = rest.indexOf(",");
      const n = (comma < 0 ? rest : rest.slice(0, comma)).trim();
      if (n === "") {
        issue(lineNo, line, "unnamed-pattern");
        continue;
      }
      name = n;
      description = comma < 0 ? "" : rest.slice(comma + 1).trim();
      headerLine = lineNo;
      continue;
    }

    if (name === null) {
      issue(lineNo, line, "family-before-header");
      continue;
    }

    // ⚠ A trailing comma is common in hand-edited files and means no extra
    // field, so empty trailing pieces are dropped rather than read as NaN.
    const parts = line.split(",").map((s) => s.trim());
    while (parts.length > 0 && parts[parts.length - 1] === "") parts.pop();
    if (parts.length < 5) {
      issue(lineNo, line, "too-few-fields");
      continue;
    }
    const nums = parts.map((s) => (s === "" ? NaN : Number(s)));
    if (nums.some((v) => !Number.isFinite(v))) {
      issue(lineNo, line, "not-a-number");
      continue;
    }
    const [angle, ox, oy, deltaX, deltaY] = nums as [number, number, number, number, number];
    // ⛔ The spacing is what makes a family a family. `generateLines` survives a
    // zero step by drawing one line, but a definition that asks for it is
    // malformed and saying so beats rendering a single stripe and calling it a
    // pattern. See the shared-validation boundary agreed with the DXF reader:
    // this is the check that cannot be made on raw DXF groups, and can be made
    // here, because a `.pat` file states the perpendicular spacing directly.
    if (!(Math.abs(deltaY) > 0)) {
      issue(lineNo, line, "zero-spacing");
      continue;
    }
    lines.push({
      angle,
      origin: { x: ox, y: oy },
      deltaX,
      deltaY,
      dashes: nums.slice(5),
    });
  }
  flush();

  return { patterns, issues };
}
