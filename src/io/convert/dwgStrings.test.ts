import { expect, it } from "vitest";
import { dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgMText, readDwgStringStream } from "./dwg";
import { plainFromMText } from "../dxfImport";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-strings-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-strings-real.json")];

/**
 * ⚠⚠ **TEXT OUT OF A DWG — AND THE STRING STREAM IS A SECOND STRUCTURAL
 * MECHANISM, NOT ANOTHER FIELD LIST.**
 *
 * §20.1: *"All unicode strings in this object are located in the 'string
 * stream', ... even though the location of the TV type fields in the object
 * descriptions list these fields in among the normal object data."* Every string
 * in an R2007+ object lives at the far end of the object, and the object says
 * where only by a size and a flag read backwards from the handle stream.
 *
 * ## ⚠⚠ THE LAYER NAMES ARE HERE BECAUSE THEY LOCATED THE STREAM
 *
 * The PM's caution: *"a string read from the wrong offset will produce text, and
 * text that looks like text is the hardest wrong answer to notice. Check a
 * string you can predict."* **This drawing's DXF names all 96 layers, and a
 * layer's name is the first string in its object** — so the locator was settled
 * against 96 values known in advance before any MTEXT was read.
 *
 * **Two things were wrong and both produced plausible output:**
 *
 * 1. §20.1 describes reading the string-stream size at *"endbit – 128 (bits)"*
 *    after decrementing by *"16 bytes"*. **It is 17 bits before the end of the
 *    pre-handles section.**
 * 2. ⚠⚠ **The object's `MS` size is measured from AFTER the R2010+
 *    handle-stream-size field.** §20.4.1 calls it *"not counting itself or
 *    CRC"* and does not mention the `MC` that follows. **One byte**, and the
 *    stream landed 8 bits out: most objects reported no string stream at all
 *    and the rest returned garbled unicode.
 */

const F = fixture as unknown as {
  version: string;
  layerObjects: string;
  layers: { handle: number; at: number; length: number; name: string }[];
  mtextObjects: string;
  mtexts: {
    handle: number;
    at: number;
    length: number;
    text: string;
    insertion: number[];
    height: number;
    attachment: number;
    drawingDirection: number;
  }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const LAYERS = fixture ? bytesOf(F.layerObjects) : new Uint8Array(0);
const MTEXTS = fixture ? bytesOf(F.mtextObjects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));

describePrivate("⚠⚠ the string stream, located against 96 names known in advance", PRIVATE, () => {
  it("the fixture holds every layer the twin names", () => {
    expect(F.layers).toHaveLength(96);
  });

  it("⚠⚠ all 96 layer names read out of the stream, exactly", () => {
    /**
     * ⚠ A layer's `Entry name` is a `TV`, so on R2007+ it is the first string
     * in the string stream rather than a field in the object data. **The names
     * are things like `A-ANNO-NOTE-DARK` and `TBLK-TEXT-NOT FOR CONSTRUCTION`
     * — long, structured, and impossible to produce by accident.**
     */
    const wrong: string[] = [];
    for (const l of F.layers) {
      const strings = readDwgStringStream(LAYERS.subarray(l.at, l.at + l.length), R2010);
      if (!strings) {
        wrong.push(`${l.handle.toString(16)}: no string stream, wanted ${JSON.stringify(l.name)}`);
        continue;
      }
      const got = strings.tu();
      if (got !== l.name) wrong.push(`${l.handle.toString(16)}: ${JSON.stringify(got)} not ${JSON.stringify(l.name)}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ and the names are not trivial — this is not 96 empty strings", () => {
    const names = F.layers.map((l) => l.name);
    expect(names).toContain("0");
    expect(names.some((n) => n.length > 20), "no layer name is long enough to be evidence").toBe(true);
    expect(new Set(names).size).toBe(96);
  });
});

describePrivate("⚠⚠ MTEXT — 356 of them, against the twin", PRIVATE, () => {
  const read = (m: (typeof F.mtexts)[number]) => readDwgMText(MTEXTS.subarray(m.at, m.at + m.length), R2010, R2013);

  it("the fixture holds all 356 the census found", () => {
    expect(F.mtexts).toHaveLength(356);
  });

  it("⚠⚠ every insertion point, height and attachment agrees — all 356", () => {
    /**
     * ⚠ The numeric fields come from the DATA stream and the text from the
     * STRING stream, out of the same object bytes. **This half proves the data
     * stream is walked correctly all the way to the text field**, which is what
     * makes the text half mean anything.
     */
    const wrong: string[] = [];
    for (const m of F.mtexts) {
      const got = read(m);
      if (!got || got.common.handle !== m.handle) {
        wrong.push(`${m.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      if (!got.mtext.insertion.every((v, i) => agrees(v, m.insertion[i]!))) {
        wrong.push(`${m.handle.toString(16)}: insertion ${got.mtext.insertion.join()} not ${m.insertion.join()}`);
      } else if (!agrees(got.mtext.height, m.height)) {
        wrong.push(`${m.handle.toString(16)}: height ${got.mtext.height} not ${m.height}`);
      } else if (got.mtext.attachment !== m.attachment) {
        wrong.push(`${m.handle.toString(16)}: attachment ${got.mtext.attachment} not ${m.attachment}`);
      } else if (got.mtext.drawingDirection !== m.drawingDirection) {
        wrong.push(`${m.handle.toString(16)}: direction ${got.mtext.drawingDirection} not ${m.drawingDirection}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠ DXF cannot hold a literal control character in a string, so it writes
   * caret notation: a real TAB becomes `^I`. One of this drawing's notes has a
   * tab between "email" and the address. **Decoding it is the DXF's convention
   * being undone, not the DWG's text being adjusted.**
   */
  const fromCaret = (text: string) => text.replace(/\^([@-_])/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) ^ 64));

  it("⚠⚠ and the READABLE TEXT of all 356 agrees, to the character", () => {
    /**
     * ⚠⚠ **This is the claim that matters and it is exact: 356 of 356.**
     * Compared after MTEXT's formatting codes are removed from BOTH sides by
     * the same function Draft's DXF importer uses, and after the DXF's caret
     * notation is decoded.
     */
    const wrong: string[] = [];
    for (const m of F.mtexts) {
      const got = plainFromMText(read(m)!.mtext.text);
      const want = plainFromMText(fromCaret(m.text));
      if (got !== want) wrong.push(`${m.handle.toString(16)}: ${JSON.stringify(got.slice(0, 60))} not ${JSON.stringify(want.slice(0, 60))}`);
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ the text is real, and long — a reader returning empty strings fails here", () => {
    const texts = F.mtexts.map((m) => read(m)!.mtext.text);
    expect(texts.every((t) => t.length > 0)).toBe(true);
    expect(Math.max(...texts.map((t) => t.length)), "no note is long enough to be evidence").toBeGreaterThan(200);
    expect(texts.some((t) => /NOT FOR CONSTRUCTION/.test(t)), "a note this drawing certainly has is missing").toBe(true);
  });

  it("⚠⚠ 11 notes differ in MARKUP, and the difference is paragraph codes", () => {
    /**
     * ⚠ Stated rather than smoothed over. The raw strings match exactly on 345
     * of 356. The other eleven differ only in MTEXT paragraph codes: ten carry
     * a `\\pxqd;` the DXF does not, and one has `\\pxqd;` where the DXF has
     * `\\pi4.00796;`.
     *
     * ⚠⚠ **That is the reference application rewriting paragraph properties on
     * DXF export, not
     * the reader losing or inventing anything** — the readable content of all
     * 356 is identical, which the test above asserts. **If this count ever
     * changes, the assumption deserves re-examining rather than the number
     * updating.**
     */
    const exact = F.mtexts.filter((m) => read(m)!.mtext.text === fromCaret(m.text)).length;
    expect(exact).toBe(345);
    // ⚠ Only the ones that are NOT already exact — the split is a no-op on those.
    const afterCode = F.mtexts.filter((m) => {
      const raw = read(m)!.mtext.text;
      const want = fromCaret(m.text);
      return raw !== want && raw.split("\\pxqd;").join("") === want;
    }).length;
    expect(afterCode).toBe(10);
    expect(exact + afterCode, "the eleventh is the one with a different paragraph code").toBe(355);
  });
});
