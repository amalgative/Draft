import { describe, expect, it } from "vitest";
import { readDwgAcDs } from "./dwgAcDs";
import { acdsSection } from "../__fixtures__/acisSab";

/**
 * ⛔ The R2013+ data storage section — where an AC1032 drawing keeps its solids.
 *
 * ⚠ The layout is the one MEASURED on the library model (`dwgAcDs.ts`); the
 * fixture writes that layout, so these tests pin the reader to it and to its
 * refusals. That the layout is the reference application's is held by the
 * witness block in `dwgSolids.test.ts`, which reads the real file when it is
 * present, and by the
 * 23 AcDs sections in the corpus and fixtures that this reader parsed on
 * 2026-09-24 without a refusal.
 */
describe("⛔ readDwgAcDs — the data storage section", () => {
  const a = new Uint8Array([1, 2, 3, 4, 5]);
  const b = new Uint8Array(300).map((_, i) => (i * 7) & 0xff);

  it("reads every INDEXED record, by handle, with its schema and bytes", () => {
    const recs = readDwgAcDs(acdsSection([{ handle: 0x10de0, schema: 1, data: a }, { handle: 0x10dee, schema: 1, data: b }]));
    expect(recs).not.toBeNull();
    expect(recs!.map((r) => [r.handle, r.schema, [...r.data]])).toEqual([
      [0x10de0, 1, [...a]],
      [0x10dee, 1, [...b]],
    ]);
  });

  it("⚠⚠ a stale record in a data segment that the INDEX does not name is NOT returned", () => {
    // The library model's file has one: a second copy of the thumbnail under handle 0x22,
    // left by a previous save. The fixture always writes one.
    const recs = readDwgAcDs(acdsSection([{ handle: 0x500, schema: 1, data: a }]))!;
    expect(recs.map((r) => r.handle)).toEqual([0x500]);
  });

  it("⚠⚠ a record too large for its segment is gathered from its blob01 page", () => {
    // Two of the library model's surfaces, 427,149 bytes each, take this route.
    const big = new Uint8Array(5000).map((_, i) => (i * 13 + 5) & 0xff);
    const recs = readDwgAcDs(acdsSection([
      { handle: 0x11f84, schema: 1, data: big, blob: true },
      { handle: 0x11f85, schema: 1, data: a },
    ]))!;
    expect(recs).toHaveLength(2);
    expect(recs[0]!.handle).toBe(0x11f84);
    expect([...recs[0]!.data]).toEqual([...big]);
    expect([...recs[1]!.data]).toEqual([...a]);
  });

  it("⚠ refuses a section without the signature, rather than reading someone else's bytes", () => {
    const s = acdsSection([{ handle: 1, schema: 1, data: a }]);
    s[0] = 0;
    expect(readDwgAcDs(s)).toBeNull();
    expect(readDwgAcDs(new Uint8Array(16))).toBeNull();
  });

  it("⚠ refuses a segment whose name is not the one the index says", () => {
    const s = acdsSection([{ handle: 1, schema: 1, data: a }]);
    // Rename the `_data_` segment. Every record points into it.
    const at = new TextDecoder("latin1").decode(s).indexOf("_data_");
    s[at] = 0x78;
    expect(readDwgAcDs(s)).toBeNull();
  });

  it("⚠ refuses an item that runs past the end of the section", () => {
    const s = acdsSection([{ handle: 1, schema: 1, data: a }]);
    expect(readDwgAcDs(s.subarray(0, s.length - 20))).toBeNull();
  });
});
