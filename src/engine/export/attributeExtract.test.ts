import { describe, expect, test } from "vitest";
import { csvField, extractAttributes } from "./attributeExtract";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
  type Entity,
} from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §7.4's ATTRIBUTE EXTRACTION.
 *
 * The claim the whole feature rests on is §7.4's own: "the geometry is shared
 * but a room-tag block's number differs at every insertion". A schedule is what
 * makes that worth doing at scale, so every test here is about VALUES BEING PER
 * REFERENCE — and about the two ways a CSV silently lies, which are a missing
 * column and an unquoted comma.
 */
const L = "0";

/** A door tag: two attributes and an ordinary label that is not one. */
function door(over: Partial<{ width: string; mode: "constant" | "preset" }> = {}): BlockDefinition {
  return {
    id: "DOOR",
    name: "DOOR",
    basePoint: pt(0, 0),
    entities: [
      makeLine("l", pt(0, 0), pt(4, 0), L),
      makeText("w", pt(1, 1), over.width ?? "36in", 2.5, L, {
        tag: "WIDTH",
        ...(over.mode ? { attMode: over.mode } : {}),
      }),
      makeText("t", pt(1, 3), "TIMBER", 2.5, L, { tag: "MATERIAL" }),
      // ⚠ An ordinary label as well: without it "every text is a column" and
      // "every TAGGED text is a column" are the same claim.
      makeText("label", pt(1, -2), "DOOR", 2.5, L),
    ],
  };
}

/** A definition with no attributes at all — the skipped case. */
const plain: BlockDefinition = {
  id: "GRID",
  name: "GRID",
  basePoint: pt(0, 0),
  entities: [makeLine("g", pt(0, 0), pt(10, 0), L)],
};

const ref = (id: string, definitionId: string, attributes?: Record<string, string>): Entity =>
  ({
    id,
    layerId: L,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(definitionId, pt(0, 0), attributes ? { attributes } : {}),
  }) as BlockRefEntity;

const table = (defs: Record<string, BlockDefinition>) => (id: string) => defs[id];

describe("a row per reference, a column per tag", () => {
  test("two references of ONE definition say different things", () => {
    // §7.4's sentence, as a table. This is the whole point of the feature.
    const got = extractAttributes(
      [ref("a", "DOOR", { WIDTH: "42in" }), ref("b", "DOOR", { MATERIAL: "STEEL" })],
      table({ DOOR: door() }),
    );

    expect(got.columns).toEqual(["Block", "Handle", "WIDTH", "MATERIAL"]);
    expect(got.rows).toHaveLength(2);
    expect(got.rows[0].values).toEqual({ WIDTH: "42in", MATERIAL: "TIMBER" });
    expect(got.rows[1].values).toEqual({ WIDTH: "36in", MATERIAL: "STEEL" });
  });

  test("an unanswered tag falls back to the definition's DEFAULT", () => {
    // A reference that took every default stores no map at all (§7.4's
    // sparseness), so a schedule reading only the map would come out empty.
    const got = extractAttributes([ref("a", "DOOR")], table({ DOOR: door() }));
    expect(got.rows[0].values).toEqual({ WIDTH: "36in", MATERIAL: "TIMBER" });
  });

  test("columns are in the order the DEFINITION declares them", () => {
    // Not alphabetical: a drafter reading a door schedule expects the tags in
    // the order the symbol asks for them. WIDTH precedes MATERIAL by position,
    // and would follow it by name.
    const got = extractAttributes([ref("a", "DOOR")], table({ DOOR: door() }));
    expect(got.columns.slice(2)).toEqual(["WIDTH", "MATERIAL"]);
  });

  test("a mixed selection unions the tags and leaves the gaps BLANK", () => {
    // ⚠ The failure this guards: a row that simply omitted a column it has no
    // value for would shift every later field of that row, and a spreadsheet
    // opens it without complaining.
    const window: BlockDefinition = {
      id: "WIN",
      name: "WIN",
      basePoint: pt(0, 0),
      entities: [makeText("h", pt(0, 0), "1200", 2.5, L, { tag: "HEAD" })],
    };
    const got = extractAttributes(
      [ref("a", "DOOR"), ref("b", "WIN")],
      table({ DOOR: door(), WIN: window }),
    );

    expect(got.columns).toEqual(["Block", "Handle", "WIDTH", "MATERIAL", "HEAD"]);
    const lines = got.text.trim().split("\r\n");
    expect(lines[1]).toBe("DOOR,a,36in,TIMBER,");
    expect(lines[2]).toBe("WIN,b,,,1200");
    // Every row has the same number of fields as the header, which is the only
    // property a CSV consumer actually depends on.
    for (const line of lines) expect(line.split(",")).toHaveLength(got.columns.length);
  });
});

describe("§7.4's modes are data, not ink", () => {
  test("a CONSTANT tag extracts the DEFINITION's value, not the reference's", () => {
    // Constant means constant in the drawing (§7.4), so a hand-edited value on
    // the reference must not reach the schedule either.
    const got = extractAttributes(
      [ref("a", "DOOR", { WIDTH: "999in" })],
      table({ DOOR: door({ mode: "constant" }) }),
    );
    expect(got.rows[0].values.WIDTH).toBe("36in");
  });

  test("a PRESET tag extracts whatever the reference says", () => {
    // The pair that makes the test above about CONSTANT rather than about
    // modes in general: preset is editable, so its stored value wins.
    const got = extractAttributes(
      [ref("a", "DOOR", { WIDTH: "999in" })],
      table({ DOOR: door({ mode: "preset" }) }),
    );
    expect(got.rows[0].values.WIDTH).toBe("999in");
  });

  test("an INVISIBLE tag is extracted — a schedule is about the data", () => {
    const hidden: BlockDefinition = {
      ...door(),
      entities: [makeText("s", pt(0, 0), "SN-0001", 2.5, L, { tag: "SERIAL", attInvisible: true })],
    };
    const got = extractAttributes([ref("a", "DOOR", { SERIAL: "SN-4471" })], table({ DOOR: hidden }));
    expect(got.rows[0].values).toEqual({ SERIAL: "SN-4471" });
  });
});

describe("what it declines to extract", () => {
  test("a reference whose block declares no attributes is SKIPPED and counted", () => {
    const got = extractAttributes(
      [ref("a", "DOOR"), ref("b", "GRID"), ref("c", "GRID")],
      table({ DOOR: door(), GRID: plain }),
    );
    expect(got.rows).toHaveLength(1);
    expect(got.skipped).toBe(2);
  });

  test("anything that is not a reference contributes nothing", () => {
    const got = extractAttributes(
      [makeLine("x", pt(0, 0), pt(1, 0), L), makeText("t", pt(0, 0), "hi", 2.5, L)],
      table({}),
    );
    expect(got.rows).toEqual([]);
    expect(got.text).toBe("");
    // A missing definition is not a SKIP either: nothing is known about it, so
    // counting it among the attribute-less would be a claim.
    expect(got.skipped).toBe(0);
  });

  test("a reference to a definition that has gone contributes nothing", () => {
    const got = extractAttributes([ref("a", "NOSUCH")], table({}));
    expect(got.rows).toEqual([]);
    expect(got.skipped).toBe(0);
  });
});

describe("the CSV itself, which is where a schedule silently lies", () => {
  test("quotes a comma, a quote and a newline, and nothing else", () => {
    expect(csvField("plain")).toBe("plain");
    expect(csvField("Smith, J.")).toBe('"Smith, J."');
    expect(csvField('6" reveal')).toBe('"6"" reveal"');
    expect(csvField("two\nlines")).toBe('"two\nlines"');
    // A space, a slash and a hyphen are not special and must not be quoted —
    // quoting everything would be safe and would make the file unreadable.
    expect(csvField("1/2 in - A")).toBe("1/2 in - A");
  });

  test("a value with a COMMA survives the round trip through a row", () => {
    // ⚠ The end-to-end version, because `csvField` being right proves nothing
    // about the row builder calling it.
    const got = extractAttributes(
      [ref("a", "DOOR", { MATERIAL: "OAK, STAINED" })],
      table({ DOOR: door() }),
    );
    const row = got.text.trim().split("\r\n")[1];
    expect(row).toBe('DOOR,a,36in,"OAK, STAINED"');
  });

  test("ends with a record separator, so a file appended to stays a CSV", () => {
    const got = extractAttributes([ref("a", "DOOR")], table({ DOOR: door() }));
    expect(got.text.endsWith("\r\n")).toBe(true);
  });
});

describe("the FILE, as a consumer receives it", () => {
  /**
   * ⚠ **The layer nobody had read.** `csvField` and the row builder were both
   * tested, and both are right — what was never looked at is the byte stream the
   * two produce together, which is the only thing a spreadsheet ever sees. Every
   * assertion here was written against a real RFC 4180 parser's reading of the
   * output rather than against my own idea of it.
   */
  const nasty = () =>
    extractAttributes(
      [ref("a", "DOOR", { MATERIAL: "OAK, 6\" — caf\u00e9\nsecond line" })],
      table({ DOOR: door() }),
    ).text;

  test("records are separated by CRLF, which is what RFC 4180 says", () => {
    // The type on `ExtractResult` claimed the standard while the writer emitted a
    // bare LF — one fact in two places, each half written by someone who was right
    // about their half.
    const text = extractAttributes([ref("a", "DOOR")], table({ DOOR: door() })).text;
    expect(text.split("\r\n")).toHaveLength(3); // header, one row, trailing
    expect(/[^\r]\n/.test(text)).toBe(false);
  });

  test("a newline INSIDE a value stays a bare LF inside its quotes", () => {
    // The separator and a data character must not become the same thing: a
    // quoted LF is one field, and turning it into CRLF would silently edit a
    // drafter's note on its way out.
    const text = nasty();
    expect(text).toContain("caf\u00e9\nsecond line");
    // Exactly one record separator per record, and the embedded newline is not one.
    expect(text.trimEnd().split("\r\n")).toHaveLength(2);
  });

  test("the file is UTF-8 WITH a byte-order mark, as its first three bytes", () => {
    // ⚠ The file was correct UTF-8 and still arrived wrong: a spreadsheet on
    // Windows meeting a BOM-less file assumes a single-byte code page, and a
    // schedule full of Ø and é becomes mojibake on someone's desk. Asserted as
    // BYTES rather than as a leading character, because the mark is a fact about
    // the encoded file and `startsWith` would pass on a string nobody encodes.
    const bytes = new TextEncoder().encode(nasty());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    // And the header starts immediately after it — a mark is a prefix, not a
    // field. Decoded two ways on purpose: a reader that HONOURS the mark gets
    // `Block` and a reader that does not gets it with the mark attached, and
    // those two readings being the whole trade is exactly why this is pinned.
    expect(new TextDecoder("utf-8").decode(bytes)).toMatch(/^Block,/);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toMatch(/^﻿Block,/);
  });

  test("an EMPTY extract is empty, with no mark", () => {
    // The vacuity guard for the test above: a zero-row result is not a document
    // with an encoding, and a file containing nothing but a BOM opens as one
    // mysterious blank cell rather than as nothing.
    const got = extractAttributes([], table({ DOOR: door() }));
    expect(got.text).toBe("");
  });
});
