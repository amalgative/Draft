import { describe, expect, test } from "vitest";
import { importDxf } from "./dxfImport";
import type { TextEntity } from "../engine/scene/entity";

/**
 * ⚠⚠ **THE IMPORTER ACTUALLY WIRES THE PARSER — the check the unit tests cannot
 * make.**
 *
 * `mtextParse.test.ts` proves the parser reads `\f` and `\H`. It says nothing
 * about whether anything CALLS it. This repo has shipped an entity type whose
 * renderer the compiler never asked for, and a Rust command with no caller;
 * **a correct component nobody invokes is indistinguishable from a missing
 * feature, and both suites stay green.**
 *
 * ⚠ So this drives `importDxf` end to end and reads the ENTITY.
 */

const ids = (() => {
  let n = 0;
  return () => `e${++n}`;
})();

const withMText = (value: string): string =>
  [
    "0", "SECTION", "2", "ENTITIES",
    "0", "MTEXT", "8", "0",
    "10", "0", "20", "0", "30", "0",
    "40", "2.5",
    "1", value,
    "0", "ENDSEC", "0", "EOF",
  ].join("\r\n") + "\r\n";

const textFrom = (value: string): TextEntity => {
  const res = importDxf(withMText(value), ids);
  const t = res.entities.find((e) => e.type === "text");
  expect(t, "no text entity was imported, so this measures nothing").toBeDefined();
  return t as TextEntity;
};

describe("⚠⚠ a formatted MTEXT arrives as a text entity WITH runs", () => {
  test("the title block's stamp keeps its font", () => {
    const t = textFrom("{\\fHaettenschweiler|b0|i0|c0|p34;NOT FOR CONSTRUCTION}");
    expect(t.content).toBe("NOT FOR CONSTRUCTION");
    expect(t.runs, "the importer parsed but did not carry the runs").toEqual([
      { from: 0, to: 20, font: "Haettenschweiler", bold: false, italic: false },
    ]);
  });

  test("⚠ a bold run survives the whole journey", () => {
    const t = textFrom("{\\fCentury Gothic|b1|i0|c0|p34;AMALGATIVE}");
    expect(t.runs?.[0]).toMatchObject({ bold: true, font: "Century Gothic" });
  });

  test("⚠⚠ and an UNFORMATTED one carries no runs at all", () => {
    /**
     * ⚠ The control, and it is the property every other consumer depends on:
     * **absent `runs` is exactly the behaviour they all had before §8.2.** An
     * importer that attached an empty array would satisfy the tests above and
     * change what 259 of the 356 real MTEXTs look like to every reader of the
     * field.
     */
    const t = textFrom("ROOM 204");
    expect(t.content).toBe("ROOM 204");
    expect(t.runs, "an unformatted text was given a runs field").toBeUndefined();
  });

  test("⚠⚠ an `\\A1;` MTEXT carries no runs either — the 84", () => {
    // The census finding, asserted through the importer rather than the parser:
    // these must arrive exactly as they did before any of this existed.
    const t = textFrom("\\A1;2'-0\"");
    expect(t.content).toBe("2'-0\"");
    expect(t.runs).toBeUndefined();
  });

  test("⚠ the CONTENT is never disturbed by the formatting around it", () => {
    // The invariant that outranks the runs entirely, checked at the seam where
    // a parser change would break it.
    expect(textFrom("{\\fArial|b1|i0|c0|p34;one}\\Ptwo").content).toBe("one\ntwo");
    expect(textFrom("escaped \\\\ and \\{braces\\}").content).toBe("escaped \\ and {braces}");
  });
});
