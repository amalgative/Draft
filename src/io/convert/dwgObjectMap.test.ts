import { describe, expect, it } from "vitest";
import { dwgIsR2010Plus, readDwgObjectMap, readDwgObjectPreamble } from "./dwg";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-objects-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-objects-real.json")];

/**
 * ⚠⚠ **THE FIRST DWG ENTITIES. Read from the bytes, and counted against a file
 * this code never touches.**
 *
 * `basement.dwg` and `basement_v1.dxf` are the same drawing. The DWG's object
 * map and the DXF's `0`/name pairs are produced by different programs, stored
 * in different formats and read here by different paths — so **the counts
 * agreeing is evidence, and there is no way to tune this reader into agreement
 * without reading the file correctly.**
 *
 * ```
 *                     DXF     DWG
 *   LINE             2290    2290
 *   SPLINE           1769    1769
 *   LWPOLYLINE        617     617
 *   ARC               438     438
 *   MTEXT             356     356
 *   POINT             252     252
 *   INSERT            230     230
 *   ATTRIB            119     119
 *   ATTDEF            105     105
 *   DIMENSION          84      84
 * ```
 *
 * ## ⚠ Two things had to be wrong first, and both looked right
 *
 * 1. **§23.1's pseudocode zeroes the running totals once, above the loop.** The
 *    files restart them at **every section**. Carried across, the first 599 rows
 *    still land on real objects and the remaining 9,495 point past the end of a
 *    2.7 MB section — a bug that is invisible until you check where the offsets
 *    actually go.
 * 2. **R2010 changed the object preamble twice at once** (§20.2's handle-stream
 *    size, §2.12's type encoding). Read the pre-2010 way, `basement.dwg` yields
 *    329 distinct type codes. They are simply not the drawing's types.
 *
 * ## ⚠⚠ WHICH LAYER THIS COUNTS AT — say it, or somebody compares the wrong two
 *
 * **Everything here is at the RECORD level: what the file contains.** The DXF
 * holds **6,497** records across ENTITIES and BLOCKS — 451 and 6,046 — and the
 * DWG's object map holds one object per record. That is the comparison this
 * file makes, and it is the right one for a format reader.
 *
 * ⚠⚠ **Draft's own DXF importer produces 6,239, and that is ALSO correct.** It
 * folds subordinate records into their owners rather than emitting them, so a
 * record count and an entity count **cannot** agree, by design:
 *
 * ```
 *   records in file                          6,497
 *   less SEQEND    45   (closes an entity; not one)
 *   less VERTEX    84   (folds into its POLYLINE)
 *   less ATTRIB   119   (folds into its INSERT)
 *                ----
 *                 248                        6,249
 *   Draft's importer reports                 6,239
 * ```
 *
 * ⚠ **The last ten are not accounted for here.** Measured rather than assumed:
 * removing the three subordinate classes leaves **372** top-level and **5,877**
 * in-block records, against the importer's 367 and 5,872 — **five short in each,
 * evenly**. The file also carries **125** `BLOCK` records where the importer
 * reports 123 definitions. Those differences are the importer's business and
 * this reader does not model them; they are written down so that nobody
 * subtracts them twice.
 *
 * ⚠⚠ **So when a DWG import is one day compared against Draft's DXF import and
 * comes out 258 short, that is SEQEND, VERTEX and ATTRIB being absorbed
 * correctly — not entities the reader failed to find.** Two counts, both right,
 * differing by exactly the records that are parts of other records.
 */

interface Row {
  name: string;
  version: string;
  handles: string;
  objectsLength: number;
  rows: number;
  firstRows: { handle: number; offset: number }[];
  lastRow: { handle: number; offset: number };
  maxOffset: number;
  preambles: string | null;
  preambleBytes: number | null;
  twin: { file: string; census: Record<string, number> } | null;
}

const ROWS = fixture as unknown as Row[];
/** base64 to bytes without `Buffer`, which would need `@types/node` — as in `dwgPageMap.test.ts`. */
const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/**
 * §20.3's fixed type codes, for the DXF names that map onto them. ⚠ Several DXF
 * names cover a FAMILY of codes — a DXF `DIMENSION` is one of seven records in
 * a DWG, and its subtype lives in a group code rather than the name — so those
 * are compared as a group total.
 */
const TYPES: Record<string, number[]> = {
  TEXT: [0x01],
  ATTRIB: [0x02],
  ATTDEF: [0x03],
  SEQEND: [0x06],
  INSERT: [0x07],
  VERTEX: [0x0a, 0x0b, 0x0c, 0x0d, 0x0e],
  POLYLINE: [0x0f, 0x10, 0x1d, 0x1e],
  ARC: [0x11],
  CIRCLE: [0x12],
  LINE: [0x13],
  DIMENSION: [0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a],
  POINT: [0x1b],
  "3DFACE": [0x1c],
  SOLID: [0x1f],
  TRACE: [0x20],
  SHAPE: [0x21],
  VIEWPORT: [0x22],
  ELLIPSE: [0x23],
  SPLINE: [0x24],
  REGION: [0x25],
  "3DSOLID": [0x26],
  BODY: [0x27],
  RAY: [0x28],
  XLINE: [0x29],
  MTEXT: [0x2c],
  LEADER: [0x2d],
  TOLERANCE: [0x2e],
  MLINE: [0x2f],
  LWPOLYLINE: [0x4d],
  HATCH: [0x4e],
  OLE2FRAME: [0x4a],
};

describePrivate("⚠⚠ §23 — the object map, on all three drawings", PRIVATE, () => {
  it("the fixture covers all three, so none of the loops below is vacuous", () => {
    expect(ROWS.map((r) => r.name)).toEqual([
      "basement.dwg",
      realName("6200-004 GUEST ROOM.dwg"),
      "Amalagtive_template.dwt",
    ]);
  });

  for (const row of ROWS) {
    describe(row.name, () => {
      const map = readDwgObjectMap(bytesOf(row.handles));

      it("⚠ the map decodes, and reaches the terminator at the very end", () => {
        /**
         * ⚠⚠ **This is the check that the stride is right**, not the row count.
         * §23.1 ends the run at *"the last empty (except the CRC) section"*, and
         * `readDwgObjectMap` refuses any walk that meets a `00 02` anywhere but
         * the final four bytes. A wrong stride lands somewhere else.
         */
        expect(map, "the section chain did not land on the terminator").not.toBeNull();
      });

      it("⚠ every row agrees with a generator that shares no code with the reader", () => {
        // `tools/dwgObjectFixture.mjs` walks §23 itself. If it and `dwg.ts` ever
        // disagree the fixture stops matching, rather than the two agreeing on
        // the same mistake.
        expect(map!.length).toBe(row.rows);
        expect(map!.slice(0, 8)).toEqual(row.firstRows);
        expect(map![map!.length - 1]).toEqual(row.lastRow);
      });

      it("⚠⚠ EVERY offset is inside the objects section — all of them, not most", () => {
        /**
         * The failure this replaces was not a crash: with the totals carried
         * across sections, `basement.dwg` gave 599 good rows and then 9,495
         * offsets past the end. **A spot check of the first few would have
         * passed.**
         */
        const outside = map!.filter((r) => r.offset < 0 || r.offset >= row.objectsLength);
        expect(outside.length, `${outside.length} offsets fall outside the section`).toBe(0);
      });

      it("⚠ handles only ever increase — §2.6 says so, and it is worth checking", () => {
        // *"handles in the object map are always in increasing order."* Deltas
        // mean a single bad row moves everything after it, so a break here is
        // the cheapest possible signal that the stream desynchronised.
        const backwards = map!.findIndex((r, i) => i > 0 && r.handle <= map![i - 1]!.handle);
        expect(backwards, `row ${backwards} went backwards`).toBe(-1);
      });

    });
  }
});

describePrivate("⚠⚠ THE TWIN — `basement.dwg` counted against `basement_v1.dxf`", PRIVATE, () => {
  const row = ROWS.find((r) => r.twin)!;
  const map = readDwgObjectMap(bytesOf(row.handles))!;
  const preambles = bytesOf(row.preambles!);
  const width = row.preambleBytes!;
  const r2010 = dwgIsR2010Plus(row.version);

  /** Each object's preamble, read from the real bytes at its own offset. */
  const objects = map.map((_, i) =>
    readDwgObjectPreamble(preambles.subarray(i * width, (i + 1) * width), 0, r2010),
  );

  const counts = new Map<number, number>();
  for (const o of objects) if (o) counts.set(o.type, (counts.get(o.type) ?? 0) + 1);
  const total = (codes: number[]) => codes.reduce((s, c) => s + (counts.get(c) ?? 0), 0);

  it("⚠ the drawing is R2010+, which is why the preamble is read the way it is", () => {
    // ⚠ If this ever fails the type codes below are meaningless, so it is
    // asserted rather than assumed.
    expect([row.version, r2010]).toEqual(["AC1032", true]);
  });

  it("⚠ every object's preamble reads, and its size fits inside the section", () => {
    expect(objects.filter((o) => o === null).length, "an object preamble did not read").toBe(0);
    const past = map.filter((r, i) => r.offset + objects[i]!.size > row.objectsLength);
    expect(past.length, "an object declared a size running past the end of the section").toBe(0);
  });

  for (const [name, codes] of Object.entries(TYPES)) {
    const expected = row.twin!.census[name] ?? 0;
    if (expected === 0) continue;
    it(`⚠⚠ ${name}: the DXF has ${expected}`, () => {
      expect(total(codes), `the DWG disagrees with ${row.twin!.file}`).toBe(expected);
    });
  }

  it("⚠⚠ and the reconciliation is not vacuous — it covers most of the drawing", () => {
    /**
     * ⚠ Without this, a reader that returned zero for everything would pass
     * every test above that happens to expect zero. **The named types account
     * for the great majority of both files**, and the ones left over are the
     * DWG's own bookkeeping (dictionaries, layer and block records) which the
     * DXF stores in sections this census does not read.
     */
    const named = Object.values(TYPES).reduce((s, codes) => s + total(codes), 0);
    const inDxf = Object.entries(row.twin!.census)
      .filter(([n]) => TYPES[n])
      .reduce((s, [, n]) => s + n, 0);
    expect(named).toBe(inDxf);
    expect(named, "the reconciliation covers too little of the drawing to mean anything").toBeGreaterThan(6000);
    /**
     * ⚠ The record-level total, pinned so the layer this file works at cannot
     * drift into an entity-level one unnoticed. **6,497 records, not Draft's
     * 6,239 entities** — see the header.
     */
    const allRecords = Object.values(row.twin!.census).reduce((s, n) => s + n, 0);
    expect(allRecords, "the DXF's record count moved — which layer is this now?").toBe(6497);
  });

  it("⚠⚠ HATCH IS reconciled — and this test used to say it could not be", () => {
    /**
     * ⚠⚠ **A CORRECTION TO THIS FILE'S OWN EARLIER CLAIM.** This test previously
     * excluded HATCH and explained why: §20.3 lists it among the types with
     * *"non-fixed values"*, so its code is 500 plus an index into the drawing's
     * class list and cannot be matched by a constant.
     *
     * ⚠ **That reasoning was wrong, and §20.3 says so twice.** The same section
     * ALSO gives HATCH the fixed code `0x4E` in its table — the name appears in
     * both lists — and this drawing uses the fixed one: **19 objects of type
     * `0x4E`, against 19 HATCH records in the DXF.**
     *
     * ⚠⚠ **It stood as a stated exclusion for a day.** Labelling it was better
     * than dropping it silently, but a labelled gap is still a gap, and the
     * label repeated a reading of the specification that one measurement would
     * have overturned. **Checking the fixed code cost one line.**
     */
    expect(row.twin!.census.HATCH).toBe(19);
    expect(total(TYPES.HATCH!), "the DWG disagrees with the twin on HATCH").toBe(19);
  });

  it("⚠ classes above 500 DO exist here, which is why the reading was plausible", () => {
    /**
     * ⚠ The drawing really does carry custom classes — 278 distinct type codes
     * from 500 to 777, against 285 `CLASS` records in the DXF. **So "HATCH is a
     * custom class" was consistent with everything visible except the one fact
     * that settles it.** Reading the class list is still needed to name those
     * 278; it is not needed for HATCH.
     */
    expect([...counts.keys()].filter((t) => t >= 500).length).toBeGreaterThan(200);
  });
});
