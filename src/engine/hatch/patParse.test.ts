import { describe, expect, it } from "vitest";
import { parsePat } from "./patParse";
import { STANDARD_PATTERNS } from "./pattern";

/**
 * §11.6's `.pat` import (spec.md: patterns ship *"in `.pat` form so that
 * importing more is a parser rather than a translation"*).
 *
 * ⚠ This was chosen by ruling over a hand-transcribed pattern list, on the argument
 * that the spec had already chosen the route. A transcribed pattern has no
 * oracle; a parsed one is checkable against the file it came from.
 *
 * ⚠⚠ **`description` is `{ kind: "text", text }` and not a bare string**, because
 * `HatchPattern.description` is a discriminated union: a catalogue key for the
 * nine shipped patterns, the author's prose for anything out of a file. The tag
 * is what makes "describes itself with nothing" unrepresentable.
 */
const P = (s: string) => parsePat(s);

describe("⛔ parsePat reads what a .pat file actually looks like", () => {
  const FILE = [
    ";; acad.pat-style header comment",
    ";",
    "*ANSI31, ANSI Iron, Brick, Stone masonry",
    "45, 0, 0, 0, 3.175",
    "",
    "*NET, Horizontal / vertical grid",
    "  0, 0, 0, 0, 3.175",
    " 90, 0, 0, 0, 3.175",
    "*DOTS, Dotted fill",
    "0, 0, 0, 0, 3.175, 0, -3.175",
  ].join("\n");

  it("⛔ reads every pattern, its families and its dashes", () => {
    const { patterns, issues } = P(FILE);
    expect(issues, "a well-formed file produced complaints").toEqual([]);
    expect(patterns.map((p) => p.name)).toEqual(["ANSI31", "NET", "DOTS"]);
    expect(patterns.map((p) => p.lines.length)).toEqual([1, 2, 1]);
    expect(patterns[2]!.lines[0]!.dashes).toEqual([0, -3.175]);
  });

  /**
   * ⛔ **THE DESCRIPTION KEEPS ITS OWN COMMAS, and this is the one field a naive
   * split destroys.** `ANSI31`'s real description is *"ANSI Iron, Brick, Stone
   * masonry"* — three commas. Splitting the header on every comma yields the
   * name plus three fragments and silently drops two of them.
   */
  it("⛔ the description is everything after the FIRST comma, commas and all", () => {
    expect(P(FILE).patterns[0]!.description).toEqual({
      kind: "text",
      text: "ANSI Iron, Brick, Stone masonry",
    });
  });

  it("⚠ a header with no comma has an empty description rather than a missing one", () => {
    const { patterns, issues } = P("*PLAIN\n0,0,0,0,1");
    expect(issues).toEqual([]);
    expect(patterns[0]).toMatchObject({
      name: "PLAIN",
      description: { kind: "text", text: "" },
    });
  });

  it("⚠ angles, origins and negative dashes pass through verbatim", () => {
    const { patterns } = P("*X, d\n135, 1.5, -2.5, 3, -4, 5, -6");
    expect(patterns[0]!.lines[0]).toEqual({
      angle: 135,
      origin: { x: 1.5, y: -2.5 },
      deltaX: 3,
      deltaY: -4,
      dashes: [5, -6],
    });
  });

  it("⚠ CRLF, tabs around fields, and a trailing comma are all tolerated", () => {
    const { patterns, issues } = P("*X, d\r\n\t45 ,\t0 , 0 , 0 , 3.175 ,\r\n");
    expect(issues, "ordinary hand-editing was rejected").toEqual([]);
    expect(patterns[0]!.lines[0]!.deltaY).toBe(3.175);
  });

  /**
   * ⛔ A leading U+FEFF must not turn every line of an otherwise perfect file
   * into "family before header" — a whole-file failure from one invisible byte.
   *
   * ⚠⚠ **This passes because `trim()` removes U+FEFF, not because anything
   * strips it.** There WAS an explicit strip in `parsePat`, whose comment
   * claimed to prevent exactly this; a mutation showed deleting it changed
   * nothing, because U+FEFF is WhiteSpace in ECMAScript and every line is
   * trimmed. The strip is gone and this test is what keeps the behaviour — so
   * if a future `trim()`-free fast path arrives, this is what catches it.
   */
  it("⛔ a UTF-8 BOM does not take the whole file down", () => {
    const { patterns, issues } = P("﻿*X, d\n45,0,0,0,1");
    expect(issues).toEqual([]);
    expect(patterns.map((p) => p.name)).toEqual(["X"]);
  });
});

describe("⛔⛔ one bad line costs one pattern, never the file", () => {
  it("⛔ keeps the good patterns and reports the bad line by NUMBER and TEXT", () => {
    const { patterns, issues } = P(
      [
        "*GOOD, fine",
        "45,0,0,0,1",
        "*BAD, broken",
        "45,0,0,0,zero",
        "*ALSOGOOD, fine",
        "0,0,0,0,2",
      ].join("\n"),
    );
    expect(
      patterns.map((p) => p.name),
      "a malformed family in the middle cost the patterns around it",
    ).toEqual(["GOOD", "ALSOGOOD"]);
    expect(issues).toEqual([
      { line: 4, text: "45,0,0,0,zero", reason: "not-a-number", pattern: "BAD" },
      { line: 3, text: "*BAD", reason: "no-families", pattern: "BAD" },
    ]);
  });

  it("⛔ every malformation has its own reason", () => {
    const cases: [string, string][] = [
      ["45,0,0,0,1", "family-before-header"],
      ["*X, d\n45,0,0", "too-few-fields"],
      ["*X, d\n45,0,0,0,nope", "not-a-number"],
      ["*X, d\n45,0,0,0,0", "zero-spacing"],
      ["*X, d", "no-families"],
      ["*, d\n45,0,0,0,1", "unnamed-pattern"],
      ["*X, d\n45,0,0,0,1\n*X, again\n0,0,0,0,1", "duplicate-name"],
    ];
    for (const [src, reason] of cases) {
      expect(
        P(src).issues.map((i) => i.reason),
        `"${src.replace(/\n/g, " / ")}" was expected to report ${reason}`,
      ).toContain(reason);
    }
  });

  /**
   * ⛔ **ZERO SPACING IS THE HOSTILE-INPUT CASE**, and it is refused here rather
   * than downstream. `generateLines` survives a zero step by drawing one line,
   * so nothing hangs — but a definition asking for it is malformed, and drawing
   * a single stripe and calling it a pattern is the wrong answer given quietly.
   *
   * ⚠ This is the check that CANNOT be made on raw DXF groups — at 90 degrees
   * the DXF spacing lives in group 45 and group 46 is ~1e-15, so the same test
   * there would refuse the real drawings. A `.pat` file states the
   * perpendicular spacing directly, so here it is exactly the right check.
   */
  it("⛔ a zero-spacing family is refused, and a negative one is not", () => {
    expect(P("*X, d\n45,0,0,0,0").patterns, "a family with no spacing was accepted").toEqual([]);
    const neg = P("*X, d\n45,0,0,0,-3.175");
    expect(neg.issues, "a NEGATIVE spacing is a direction, not a malformation").toEqual([]);
    expect(neg.patterns[0]!.lines[0]!.deltaY).toBe(-3.175);
  });

  it("⚠ the FIRST definition of a duplicated name wins, and says so", () => {
    const { patterns, issues } = P("*X, first\n45,0,0,0,1\n*X, second\n0,0,0,0,2");
    expect(patterns).toHaveLength(1);
    expect(
      patterns[0]!.description,
      "the later definition silently replaced the first",
    ).toEqual({ kind: "text", text: "first" });
    expect(issues.map((i) => i.reason)).toEqual(["duplicate-name"]);
  });
});

/**
 * ⛔⛔ **THE TRAP -56 MEASURED: 216 `*.pat` FILES ON THIS MACHINE AND NOT ONE IS
 * A CAD HATCH PATTERN.** They are GIMP/Krita raster patterns — binary, magic
 * `GPAT`. A fixture or a file chooser that globs `*.pat` finds those, and a
 * grammar handed binary rubbish fails in ways that read as grammar bugs.
 */
describe("⛔⛔ hostile input produces issues, never an exception", () => {
  const HOSTILE: [string, string][] = [
    // The real magic, as ESCAPES: `noNulBytes.test.ts` forbids a literal NUL in
    // source, and an escaped one is the same bytes at run time while staying
    // visible to a reader. The spaces a literal NUL renders as are a lie.
    ["a GIMP GPAT binary header", "\u0000\u0000\u0000\u0004GPAT\u0000\u0001"],
    ["empty", ""],
    ["only comments", ";; nothing here\n; or here"],
    ["only whitespace", "   \n\t\n  "],
    ["a lone asterisk", "*"],
    ["numbers with no header", "1,2,3,4,5\n6,7,8,9,10"],
    ["NaN and Infinity spelled out", "*X, d\nNaN,0,0,0,Infinity"],
    [
      "a huge field count",
      "*X, d\n45,0,0,0,1," + Array.from({ length: 5000 }, () => "1").join(","),
    ],
    ["no trailing newline", "*X, d\n45,0,0,0,1"],
    ["CR only", "*X, d\r45,0,0,0,1"],
  ];

  it("⛔ never throws, whatever it is handed", () => {
    for (const [what, src] of HOSTILE) {
      expect(() => parsePat(src), `parsePat threw on ${what}`).not.toThrow();
    }
  });

  it("⛔ a GPAT binary yields NO patterns — it must not look half-read", () => {
    const { patterns, issues } = P(HOSTILE[0]![1]);
    expect(patterns, "a raster pattern file parsed as hatch geometry").toEqual([]);
    expect(issues.length, "binary rubbish was accepted in silence").toBeGreaterThan(0);
  });

  it("⚠ `Infinity` and `NaN` are refused, though Number() accepts one of them", () => {
    expect(Number("Infinity"), "the fixture no longer exercises what it claims").toBe(Infinity);
    expect(P("*X, d\n45,0,0,0,Infinity").patterns).toEqual([]);
  });
});

/**
 * ⛔ **AN ORACLE, with its limit stated.** Draft's own nine patterns are written
 * out as `.pat` text by the small formatter below and read back. The formatter
 * is independent of the parser — it is not `parsePat` run backwards — so this is
 * a check against the FORMAT, not a round trip of one implementation against
 * itself.
 *
 * ⚠ What it cannot tell us is whether Draft's numbers match `acad.pat`. That
 * needs the file, which is not on this machine; `DOTS` is already known to
 * disagree with the definition in a real DXF by exactly a factor of two.
 */
describe("⛔ Draft's own patterns survive a trip through the format", () => {
  const format = (): string =>
    STANDARD_PATTERNS.filter((p) => p.lines.length)
      .map(
        (p) =>
          `*${p.name}, description for ${p.name}\n` +
          p.lines
            .map((f) =>
              [f.angle, f.origin.x, f.origin.y, f.deltaX, f.deltaY, ...f.dashes].join(", "),
            )
            .join("\n"),
      )
      .join("\n");

  it("⛔ every family of every pattern comes back identical", () => {
    const { patterns, issues } = P(format());
    expect(issues, "Draft's own table does not survive its own stated format").toEqual([]);
    const want = STANDARD_PATTERNS.filter((p) => p.lines.length);
    expect(patterns.map((p) => p.name)).toEqual(want.map((p) => p.name));
    for (const [i, p] of patterns.entries()) {
      expect(p.lines, `${p.name} changed shape`).toEqual(want[i]!.lines);
    }
  });

  /** ⚠ Vacuity: SOLID has no families, so it is absent by design, not by loss. */
  it("⚠ SOLID is the one that does not round-trip, because it is not lines", () => {
    expect(P(format()).patterns.map((p) => p.name)).not.toContain("SOLID");
    expect(
      STANDARD_PATTERNS.find((p) => p.name === "SOLID")!.lines,
      "SOLID has grown families, so its absence above is now a loss",
    ).toEqual([]);
  });
});
