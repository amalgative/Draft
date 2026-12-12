import { describe, expect, it } from "vitest";
import { tokenize, TOKEN_VAR, type Token } from "./commandTokens";

/**
 * §10.5's token classes.
 *
 * The rule is one sentence — "root commands, keywords in brackets, coordinates
 * and numbers, errors and warnings" — and the tests worth having are the ones
 * about what is NOT a token: a keyword answering a prompt is not a command, and
 * a number inside an error is not a number.
 */

const CMDS = new Set(["line", "xref", "zoom"]);
const isCommand = (w: string): boolean => CMDS.has(w.toLowerCase());

const runs = (ts: Token[]): string[] => ts.map((t) => `${t.cls}:${t.text}`);

describe("what leads an input line", () => {
  it("is a COMMAND when the drafter typed one", () => {
    expect(runs(tokenize({ text: "LINE", kind: "input" }, isCommand))).toEqual([
      "command:LINE",
    ]);
  });

  it("is NOT a command when it is a keyword answering a prompt", () => {
    // `Rectangular` is something XCLIP offered, not something a drafter can run.
    // Colouring it as a command would say the opposite.
    expect(runs(tokenize({ text: "Rectangular", kind: "input" }, isCommand))).toEqual([
      "plain:Rectangular",
    ]);
  });

  it("colours ONLY the first word, so its arguments stay arguments", () => {
    // `ZOOM` is a command; the `2` after it is a scale factor. A rule that
    // matched anywhere would colour the ZOOM inside "ZOOM ZOOM" twice.
    expect(runs(tokenize({ text: "ZOOM 2", kind: "input" }, isCommand))).toEqual([
      "command:ZOOM",
      "plain: ",
      "number:2",
    ]);
  });

  it("is ANCHORED, so a line that opens with a space is not silently re-cut", () => {
    // ⚠ A mutation found this. Without the `^`, `exec` still finds the first
    // word in almost every line — but it finds it at a non-zero index, and the
    // slice that follows assumes index 0. A leading space therefore deletes as
    // many characters as it is wide, which is the one failure mode a syntax
    // highlighter must not have.
    expect(runs(tokenize({ text: "  LINE", kind: "input" }, isCommand))).toEqual([
      "plain:  LINE",
    ]);
  });

  it("takes the predicate's word for it, so an alias override moves the colour", () => {
    expect(runs(tokenize({ text: "LINE", kind: "input" }, () => false))).toEqual([
      "plain:LINE",
    ]);
  });

  it("does not treat a PROMPT's first word as a command", () => {
    // A prompt is what the app said, not what the drafter typed. "Zoom to what?"
    // would otherwise open with a command-coloured word nobody ran.
    expect(runs(tokenize({ text: "zoom scale factor", kind: "prompt" }, isCommand))).toEqual([
      "plain:zoom scale factor",
    ]);
  });
});

describe("keywords and defaults", () => {
  it("colours a bracketed list", () => {
    expect(
      runs(tokenize({ text: "Specify a point, or [Close/Undo]:", kind: "prompt" }, isCommand)),
    ).toEqual(["plain:Specify a point, or ", "keyword:[Close/Undo]", "plain::"]);
  });

  it("colours an ANGLE-bracketed default the same, which §10.5 does not say", () => {
    // Both are answers the drafter can give, and §10.2 renders them as one
    // sentence. A third colour would have to mean something, and there is
    // nothing for it to mean.
    expect(
      runs(tokenize({ text: "Enter a name <Standard>, or [New]:", kind: "prompt" }, isCommand)),
    ).toEqual([
      "plain:Enter a name ",
      "keyword:<Standard>",
      "plain:, or ",
      "keyword:[New]",
      "plain::",
    ]);
  });

  it("does not colour a NUMBER inside a keyword list twice", () => {
    // The alternation must reach the bracket first, or `[1/0]` comes back as
    // three runs with the brackets stranded as plain text.
    expect(runs(tokenize({ text: "Enter [1/0]", kind: "prompt" }, isCommand))).toEqual([
      "plain:Enter ",
      "keyword:[1/0]",
    ]);
  });

  it("leaves an unclosed bracket alone rather than swallowing the rest", () => {
    // A prompt is built by string concatenation and can be malformed. Greedily
    // colouring to the end of the line would make one missing `]` recolour
    // everything after it.
    expect(runs(tokenize({ text: "Enter [Close", kind: "prompt" }, isCommand))).toEqual([
      "plain:Enter [Close",
    ]);
  });
});

describe("coordinates and numbers", () => {
  it("picks out the numbers a coordinate is made of, whatever its form", () => {
    // §1.1 accepts all of these. The separators mean nothing on their own, so
    // this file never has to learn §1.1's grammar.
    expect(runs(tokenize({ text: "10,5", kind: "input" }, isCommand))).toEqual([
      "number:10",
      "plain:,",
      "number:5",
    ]);
    expect(runs(tokenize({ text: "@10<45", kind: "input" }, isCommand))).toEqual([
      "plain:@",
      "number:10",
      "plain:<",
      "number:45",
    ]);
  });

  it("keeps a decimal together, and a negative sign with its number", () => {
    expect(runs(tokenize({ text: "-2.5", kind: "input" }, isCommand))).toEqual([
      "number:-2.5",
    ]);
  });

  it("finds numbers inside a sentence the app wrote", () => {
    expect(
      runs(tokenize({ text: "Reloaded site — 3 objects, 2 layers.", kind: "info" }, isCommand)),
    ).toEqual([
      "plain:Reloaded site — ",
      "number:3",
      "plain: objects, ",
      "number:2",
      "plain: layers.",
    ]);
  });
});

describe("⚠⚠ a number is a STANDALONE token, never digits inside a word", () => {
  it("leaves the digits in a font NAME alone", () => {
    // STYLE's `?` output, measured: these four came out with their digits
    // coloured as numbers, mid-name.
    const text = "4 fonts installed: C059, D050000L, P052, Z003.";
    expect(runs(tokenize({ text, kind: "info" }, isCommand))).toEqual([
      "number:4",
      "plain: fonts installed: C059, D050000L, P052, Z003.",
    ]);
  });

  it("leaves a word that STARTS with digits alone too", () => {
    // The other side of the word: `3D` and `2nd` are words, not a 3 and a 2.
    expect(runs(tokenize({ text: "a 3D view, the 2nd time", kind: "info" }, isCommand))).toEqual([
      "plain:a 3D view, the 2nd time",
    ]);
  });

  it("does not cut a refused decimal in two", () => {
    // Without the `\.\d` and `x.` guards, `1.5a` backs off to a coloured `1`
    // and `v1.5` colours its `5`.
    expect(runs(tokenize({ text: "1.5a v1.5", kind: "info" }, isCommand))).toEqual([
      "plain:1.5a v1.5",
    ]);
  });

  it("⚠ the control: punctuation still separates, so every coordinate form colours", () => {
    // Without this, a rule that coloured NO number would pass the tests above.
    expect(runs(tokenize({ text: "(3) 10,5;-2.5 x", kind: "info" }, isCommand))).toEqual([
      "plain:(",
      "number:3",
      "plain:) ",
      "number:10",
      "plain:,",
      "number:5",
      "plain:;",
      "number:-2.5",
      "plain: x",
    ]);
  });

  it("⛔ stated limit: a number that is a word OF a name still colours", () => {
    // `Noto Sans Symbols 2` — the 2 stands alone, as the 2 in `2 layers` does,
    // and one line cannot tell them apart. Pinned so a fix announces itself.
    expect(runs(tokenize({ text: "Noto Sans Symbols 2", kind: "info" }, isCommand))).toEqual([
      "plain:Noto Sans Symbols ",
      "number:2",
    ]);
  });
});

describe("errors", () => {
  it("are ONE run, whole", () => {
    // §10.5 lists errors as a class of their own. Picking the numbers out of
    // "no file at site.amdr" would say the numbers were the interesting part.
    expect(
      runs(tokenize({ text: "Could not read 2 of 3 rows", kind: "error" }, isCommand)),
    ).toEqual(["error:Could not read 2 of 3 rows"]);
  });

  it("beat the command rule too, so a failed command name is not both", () => {
    expect(runs(tokenize({ text: "LINE failed", kind: "error" }, isCommand))).toEqual([
      "error:LINE failed",
    ]);
  });
});

describe("the whole line is always accounted for", () => {
  it("reassembles exactly, for every kind", () => {
    // The one invariant that makes highlighting safe: a tokenizer that dropped a
    // character would silently delete text from the log.
    const lines = [
      "LINE 10,5 @3<90",
      "Specify a point <0,0>, or [Close/Undo]:",
      "Reloaded site — 3 objects.",
      "",
      "[",
      "<>",
      "----",
      // Leading and trailing whitespace: the anchored-match slice above is only
      // safe because the match starts at 0, and this is what proves it.
      "  LINE 5",
      "LINE  ",
    ];
    for (const kind of ["input", "prompt", "info", "error"] as const) {
      for (const text of lines) {
        const joined = tokenize({ text, kind }, isCommand)
          .map((t) => t.text)
          .join("");
        expect(joined, `${kind}: ${JSON.stringify(text)}`).toBe(text);
      }
    }
  });

  it("gives an empty line no tokens rather than one empty one", () => {
    expect(tokenize({ text: "", kind: "info" }, isCommand)).toEqual([]);
  });
});

describe("the theme seam", () => {
  it("resolves every class to a variable, so §11.2 can reach all of them", () => {
    // A hex code here would be the one part of the command line a theme could
    // not touch.
    for (const [cls, v] of Object.entries(TOKEN_VAR)) {
      if (cls === "plain") continue;
      expect(v, cls).toMatch(/^var\(--/);
    }
  });
});
