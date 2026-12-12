import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgDimension } from "./dwg";
import { DwgBits } from "./dwgBits";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-dimensions-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-dimensions-real.json")];

/**
 * ⚠⚠ **DIMENSION — AND THE STREAM-END CHECK EARNING ITS KEEP IMMEDIATELY.**
 *
 * All 84 linear dimensions agree with the twin on **every value**: the
 * definition point, both measured points, the measurement, the text midpoint,
 * the attachment, the user text and the rotation.
 *
 * ⚠⚠ **AND THE READ WAS STILL INCOMPLETE.** §20.4.24 ends a LINEAR dimension at
 * `Dim rot` and goes straight to the handle data. This `AC1032` file has **18
 * further bits before the handle stream, identical in all 84**:
 * `100000001000000000`.
 *
 * ⚠ **No comparison against the DXF could have found that**, because every DXF
 * field those bits could have displaced is held at a constant value across the
 * whole drawing — groups 72, 41, 51, 52, 53 and 54 are absent from all 84
 * records, and group 71 is 5 in every one. **The twin is blind to exactly the
 * fields the drawing never varies**, which is the lesson the zero bulge taught
 * one commit ago and the reason the check exists.
 *
 * ⚠⚠ **The reader does not guess at the tail.** It reports how many bits it
 * could not account for, so "read completely" is distinguishable from "read the
 * documented part" — and a file whose tail differs announces itself.
 */

const F = fixture as unknown as {
  version: string;
  objects: string;
  dimensions: {
    handle: number;
    at: number;
    length: number;
    definition: number[];
    first: number[];
    second: number[];
    textMidpoint: number[];
    measurement: number;
    attachment: number;
    userText: string;
    rotationDegrees: number;
  }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const OBJECTS = fixture ? bytesOf(F.objects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));
const dataOf = (d: (typeof F.dimensions)[number]) => OBJECTS.subarray(d.at, d.at + d.length);
const read = (d: (typeof F.dimensions)[number]) => readDwgDimension(dataOf(d), R2010, R2013);

describePrivate("⚠⚠ DIMENSION — 84 linear dimensions", PRIVATE, () => {
  it("the fixture holds every one the census found", () => {
    expect(F.dimensions).toHaveLength(84);
  });

  it("⚠⚠ every documented value agrees with the twin — all 84", () => {
    /**
     * ⚠ §20.4.22's common dimension data is shared by SEVEN record types the
     * way the common entity data is shared by everything, so this buys the
     * other six when they arrive.
     */
    const wrong: string[] = [];
    for (const d of F.dimensions) {
      const got = read(d);
      if (!got || got.common.handle !== d.handle) {
        wrong.push(`${d.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      const dim = got.dimension;
      if (!dim.definition.every((v, i) => agrees(v, d.definition[i]!))) wrong.push(`${d.handle.toString(16)}: definition point`);
      else if (!dim.first.every((v, i) => agrees(v, d.first[i]!))) wrong.push(`${d.handle.toString(16)}: first measured point`);
      else if (!dim.second.every((v, i) => agrees(v, d.second[i]!))) wrong.push(`${d.handle.toString(16)}: second measured point`);
      else if (!agrees(dim.measurement, d.measurement)) wrong.push(`${d.handle.toString(16)}: measurement ${dim.measurement} not ${d.measurement}`);
      else if (!dim.textMidpoint.every((v, i) => agrees(v, d.textMidpoint[i]!))) wrong.push(`${d.handle.toString(16)}: text midpoint`);
      else if (dim.attachment !== d.attachment) wrong.push(`${d.handle.toString(16)}: attachment ${dim.attachment} not ${d.attachment}`);
      else if (dim.userText !== d.userText) wrong.push(`${d.handle.toString(16)}: user text ${JSON.stringify(dim.userText)} not ${JSON.stringify(d.userText)}`);
      else if (Math.abs(dim.rotation - (d.rotationDegrees * Math.PI) / 180) > 1e-10) wrong.push(`${d.handle.toString(16)}: rotation`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ the measurements are real, and the dimensions measure different things", () => {
    // Not vacuous: a reader returning zeros would satisfy nothing here.
    const measurements = F.dimensions.map((d) => read(d)!.dimension.measurement);
    expect(measurements.every((m) => m > 0)).toBe(true);
    expect(new Set(measurements).size, "every dimension measures the same length").toBeGreaterThan(20);
  });

  it("⚠⚠ 18 BITS AFTER THE LAST DOCUMENTED FIELD, IDENTICAL IN ALL 84", () => {
    /**
     * ⚠⚠ **The test the twin could not have written.** §20.4.24 ends at
     * `Dim rot`; the file does not. The bits are pinned exactly, so if a future
     * drawing carries something else here, this fails and the tail becomes a
     * field with a meaning rather than a constant nobody looked at.
     */
    const patterns = new Set<string>();
    for (const d of F.dimensions) {
      const got = read(d)!;
      expect(got.stringStreamBits, `${d.handle.toString(16)}`).toBe(18);
      const bits = new DwgBits(dataOf(d));
      bits.position = got.dataEnd;
      let pattern = "";
      for (let k = 0; k < 18; k++) pattern += bits.b().toString();
      patterns.add(pattern);
    }
    expect([...patterns]).toEqual(["100000001000000000"]);

    /**
     * ⚠⚠ **THE TAIL HAS STRUCTURE, decomposed 2026-09-09 — and it had been
     * carried as 18 opaque bits since the day it was found.**
     *
     * **Only two bits are set, at index 0 and index 8.** Under an MSB-first
     * byte reading that is `0x80 0x80` followed by two zero bits; under DWG's
     * own primitives (&#167;2.1) it reads naturally as **`B=1, RC=1, RC=0, B=0`** —
     * a flag, two bytes, a flag.
     *
     * ⚠ This is recorded rather than acted on. **It does not say which fields
     * these are**, and the pinning above is what makes any future drawing that
     * disagrees announce itself. What it buys is that the next attempt starts
     * from a shape with four fields in it instead of from a bit count.
     *
     * ⛔⛔ **AND THE ATTRIBUTION CANNOT BE DONE FROM THIS CORPUS AT ALL.** The
     * assertion above is the reason: *identical in all 84 records.* A constant
     * cannot be matched to a varying field, so **every candidate proposed for
     * these bits will be confirmed by this drawing** — the same trap that made
     * twelve different bits of a LAYER's `Values` score 100% for `on` and
     * `plotting`. What settles it is a drawing whose dimensions differ in text
     * height, arrow size or text gap, with its DXF twin. *Two open items in this
     * reader are now blocked on the same missing kind of file rather than on
     * two separate mysteries.*
     */
    const set = [...[...patterns][0]!].map((c, i) => (c === "1" ? i : -1)).filter((i) => i >= 0);
    expect(set, "the tail's structure changed — re-read the note above before repinning").toEqual([
      0, 8,
    ]);
  });

  it("⚠⚠ and with the tail counted, the read is complete — the stream-end oracle holds", () => {
    /**
     * ⚠ `dataEnd + stringStreamBits` is the whole data stream. **This is
     * what makes the tail a declared gap rather than a silent one**: the reader
     * knows exactly how much it did not understand.
     */
    for (const d of F.dimensions) {
      const got = read(d)!;
      expect(got.dataEnd + got.stringStreamBits, `${d.handle.toString(16)}`).toBe(dwgDataStreamEnd(dataOf(d), R2010));
    }
  });

  it("⚠ six of the seven DIMENSION records are not implemented, and none occurs here", () => {
    /**
     * ⚠ Ordinate, both angular forms, radius and diameter return `null` rather
     * than reading a linear dimension's fields out of them. This drawing holds
     * 84 of type `0x15` and none of the others — asserted, so "untested" cannot
     * become "works".
     */
    expect(F.dimensions.every((d) => read(d)!.common.type === 0x15)).toBe(true);
  });
});
