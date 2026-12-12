import { expect, it } from "vitest";
import { dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgIsR2018Plus, readDwgAttribute, readDwgInsert, readDwgStringStream } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-blocks-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-blocks-real.json")];

/**
 * ⚠⚠ **BLOCKS — AND WITH THEM THE 6,046 RECORDS THAT WERE BEHIND A DOOR.**
 *
 * 451 of this drawing's 6,497 records sit in model and paper space; the other
 * **6,046 are inside block definitions**, and until an INSERT can be resolved to
 * the block it places, none of them is reachable.
 *
 * ## ⚠⚠ THE CHAIN, WHICH IS THE POINT
 *
 * ```
 *   INSERT -> its HANDLE STREAM -> a BLOCK HEADER handle
 *          -> that object's STRING STREAM -> the block's name
 * ```
 *
 * **Three streams and two objects to produce one string**, and the DXF records
 * that same string in group 2. ⚠ A handle read one position early lands on
 * another real object, so the failure is not an error — **it is a different
 * block, drawn correctly, in the right place, and wrong.**
 *
 * ## ⚠ THE THIRD STREAM
 *
 * §20.4.2's list of handles before an entity's own is almost entirely
 * conditional, and **every condition is a flag from the DATA stream** — entmode,
 * the reactor count, whether an xdictionary or a colour book or a linetype or a
 * plotstyle or a material or a visual style handle is stored. `readDwgCommonEntity`
 * carries them out for exactly this reason.
 */

const F = fixture as unknown as {
  version: string;
  insertObjects: string;
  inserts: {
    handle: number;
    at: number;
    length: number;
    blockName: string;
    insertion: number[];
    scale: number[];
    rotationDegrees: number;
    hasAttributes: boolean;
  }[];
  headerObjects: string;
  headers: Record<string, { at: number; length: number }>;
  attributeObjects: string;
  attributes: {
    handle: number;
    at: number;
    length: number;
    kind: string;
    value: string;
    tag: string;
    prompt: string;
    insertion: number[];
    height: number;
    rotationDegrees: number;
    flags: number;
  }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const INSERTS = fixture ? bytesOf(F.insertObjects) : new Uint8Array(0);
const HEADERS = fixture ? bytesOf(F.headerObjects) : new Uint8Array(0);
const ATTRS = fixture ? bytesOf(F.attributeObjects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
/** ⚠ §20.4.4's attribute type is R2018+, a THIRD question — see `dwgIsR2018Plus`. */
const R2018 = fixture ? dwgIsR2018Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));
const readInsert = (i: (typeof F.inserts)[number]) => readDwgInsert(INSERTS.subarray(i.at, i.at + i.length), R2010, R2013);

/** The block's name: its BLOCK HEADER's first string. */
const nameOf = (blockHeader: number): string | null => {
  const row = F.headers[String(blockHeader)];
  if (!row) return null;
  const strings = readDwgStringStream(HEADERS.subarray(row.at, row.at + row.length), R2010);
  return strings ? strings.tu() : null;
};

describePrivate("⚠⚠ INSERT — the transform", PRIVATE, () => {
  it("the fixture holds all 230 the census found, and every block header", () => {
    expect(F.inserts).toHaveLength(230);
    expect(Object.keys(F.headers)).toHaveLength(127);
  });

  it("⚠⚠ insertion point, scale and rotation agree on all 230", () => {
    /**
     * ⚠⚠ **A wrong transform draws.** §20.4.9 stores the scale in four shapes
     * behind a two-bit code — `11` stores nothing at all and means (1,1,1);
     * `00` stores X raw and takes Y and Z as `DD`s **defaulting to X, not to
     * 1**. Every one of those produces a scale.
     *
     * ⚠ Rotation is radians here and degrees in the DXF, as it is for ARC.
     */
    const wrong: string[] = [];
    for (const i of F.inserts) {
      const got = readInsert(i);
      if (!got || got.common.handle !== i.handle) {
        wrong.push(`${i.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      if (!got.insert.insertion.every((v, k) => agrees(v, i.insertion[k]!))) {
        wrong.push(`${i.handle.toString(16)}: insertion ${got.insert.insertion.join()} not ${i.insertion.join()}`);
      } else if (!got.insert.scale.every((v, k) => agrees(v, i.scale[k]!))) {
        wrong.push(`${i.handle.toString(16)}: scale ${got.insert.scale.join()} not ${i.scale.join()}`);
      } else if (Math.abs(got.insert.rotation - (i.rotationDegrees * Math.PI) / 180) > 1e-10) {
        wrong.push(`${i.handle.toString(16)}: rotation ${got.insert.rotation} not ${i.rotationDegrees}°`);
      } else if (got.insert.hasAttributes !== i.hasAttributes) {
        wrong.push(`${i.handle.toString(16)}: attribute flag ${got.insert.hasAttributes}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ an unscaled, unrotated INSERT is exactly its insertion point", () => {
    /**
     * ⚠ The PM's predictable case, kept because it is the one a reader can get
     * wrong in a way that still looks right: **scale (1,1,1) is the encoding
     * that stores NOTHING**, so it is the one that would silently pick up
     * whatever the next field happened to be.
     */
    const plain = F.inserts.filter((i) => i.scale.every((v) => v === 1) && i.rotationDegrees === 0);
    expect(plain.length, "no unscaled unrotated INSERT to check").toBeGreaterThan(20);
    for (const i of plain) {
      const got = readInsert(i)!;
      expect(got.insert.scale).toEqual([1, 1, 1]);
      expect(got.insert.rotation).toBe(0);
      expect(got.insert.insertion.every((v, k) => agrees(v, i.insertion[k]!))).toBe(true);
    }
  });

  it("⚠ and the drawing exercises more than the trivial scale", () => {
    // Without this, the four scale encodings would be one encoding tested 230
    // times. This drawing has blocks at 3, 3.75, 4, 4.5 and 24.
    const scales = new Set(F.inserts.map((i) => i.scale.join()));
    expect(scales.size, "every INSERT is at the same scale").toBeGreaterThan(4);
    expect(F.inserts.some((i) => i.rotationDegrees !== 0), "no INSERT is rotated").toBe(true);
  });
});

describePrivate("⚠⚠ INSERT — the referent, through the handle stream", PRIVATE, () => {
  it("⚠⚠ all 230 resolve to a block, and to the RIGHT block", () => {
    /**
     * ⚠⚠ 210 match the DXF's name exactly. The other 20 are ANONYMOUS blocks,
     * which the DWG names `*U` or `*D` and **the reference application numbers
     * on DXF export** —
     * `*U` becomes `*U18`, `*U20`, `*U21`. Eight of this drawing's 127 block
     * headers are literally named `*U`, so the numbering cannot be in the DWG.
     *
     * ⚠ **That is a naming convention in the DXF writer, not a truncated read**
     * — checked by confirming the DWG name is a complete `*` + one letter, and
     * that the DXF's name starts with it.
     */
    let exact = 0;
    let anonymous = 0;
    const wrong: string[] = [];
    for (const i of F.inserts) {
      const got = readInsert(i)!;
      const name = nameOf(got.insert.blockHeader);
      if (name === i.blockName) exact++;
      else if (name !== null && /^\*[A-Z]$/.test(name) && i.blockName.startsWith(name)) anonymous++;
      else wrong.push(`${i.handle.toString(16)}: ${JSON.stringify(name)} not ${JSON.stringify(i.blockName)}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(exact + anonymous).toBe(230);
    expect([exact, anonymous]).toEqual([210, 20]);
  });

  it("⚠ the names are real, and the fixture holds every header a handle could hit", () => {
    /**
     * ⚠ Every BLOCK HEADER in the drawing is in the fixture, not only the ones
     * that are referenced — **so a handle read one position early lands on a
     * real object and returns a WRONG name rather than `null`.** A miss that
     * came back empty would be far easier to pass by accident.
     */
    const names = Object.keys(F.headers).map((h) => nameOf(Number(h)));
    expect(names.filter((n) => n === null)).toEqual([]);
    expect(names).toContain("*Model_Space");
    expect(names.some((n) => n === "*U"), "the anonymous blocks are not there").toBe(true);
    expect(names.some((n) => (n?.length ?? 0) > 15), "no block name is long enough to be evidence").toBe(true);
  });

  it("⚠ an INSERT that owns ATTRIBs names them, and the count matches its own flag", () => {
    const owners = F.inserts.filter((i) => i.hasAttributes);
    expect(owners.length, "no INSERT in this drawing owns attributes").toBeGreaterThan(0);
    for (const i of owners) {
      const got = readInsert(i)!;
      expect(got.insert.attributes).toHaveLength(got.insert.ownedCount);
      expect(got.insert.ownedCount).toBeGreaterThan(0);
    }
  });
});

describePrivate("⚠⚠ ATTRIB and ATTDEF — 224 of them", PRIVATE, () => {
  const read = (a: (typeof F.attributes)[number]) => readDwgAttribute(ATTRS.subarray(a.at, a.at + a.length), R2010, R2013, R2018);

  it("the fixture holds all 119 ATTRIBs and 105 ATTDEFs", () => {
    expect(F.attributes.filter((a) => a.kind === "ATTRIB")).toHaveLength(119);
    expect(F.attributes.filter((a) => a.kind === "ATTDEF")).toHaveLength(105);
  });

  it("⚠⚠ tag, value and prompt all agree — and they are three strings in one stream", () => {
    /**
     * ⚠⚠ **The tag and the value are both text, and swapping them produces two
     * plausible strings.** They come out of the string stream in prescription
     * order — TEXT's value, then ATTRIB's tag, then ATTDEF's prompt — which is
     * NOT the order they appear in a DXF record.
     */
    const wrong: string[] = [];
    for (const a of F.attributes) {
      const got = read(a);
      if (!got || got.common.handle !== a.handle) {
        wrong.push(`${a.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      if (got.attribute.tag !== a.tag) wrong.push(`${a.handle.toString(16)}: tag ${JSON.stringify(got.attribute.tag)} not ${JSON.stringify(a.tag)}`);
      else if (got.attribute.value !== a.value) wrong.push(`${a.handle.toString(16)}: value ${JSON.stringify(got.attribute.value)} not ${JSON.stringify(a.value)}`);
      else if (got.attribute.prompt !== a.prompt) wrong.push(`${a.handle.toString(16)}: prompt ${JSON.stringify(got.attribute.prompt)} not ${JSON.stringify(a.prompt)}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ and so do position, height, rotation and flags — all 224", () => {
    /**
     * ⚠ §20.4.3's `DataFlags` is a byte in which every set bit REMOVES a
     * field, so most of these are not stored at all in the common case. **A
     * reader ignoring the byte would consume two hundred bits that are not
     * there and still return a position, a height and an angle.**
     */
    const wrong: string[] = [];
    for (const a of F.attributes) {
      const got = read(a)!.attribute;
      if (!got.insertion.every((v, k) => agrees(v, a.insertion[k]!))) wrong.push(`${a.handle.toString(16)}: insertion`);
      else if (!agrees(got.height, a.height)) wrong.push(`${a.handle.toString(16)}: height ${got.height} not ${a.height}`);
      else if (Math.abs(got.rotation - (a.rotationDegrees * Math.PI) / 180) > 1e-10) wrong.push(`${a.handle.toString(16)}: rotation`);
      else if (got.flags !== a.flags) wrong.push(`${a.handle.toString(16)}: flags ${got.flags} not ${a.flags}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ every attribute here is single-line, which is why the reader can refuse the rest", () => {
    /**
     * ⚠⚠ §20.4.4's multi-line form **embeds an entire MTEXT object inside the
     * ATTRIB**. `readDwgAttribute` returns `null` for one rather than reading
     * the fields after it from the wrong place. **This asserts that the refusal
     * is currently unreachable in the real drawing** — so the day a file needs it,
     * a `null` will be the signal rather than a plausible tag.
     */
    expect(F.attributes.every((a) => read(a)!.attribute.attributeType === 1)).toBe(true);
    // Not vacuous: the tags and values are real content, not empty strings.
    expect(F.attributes.some((a) => read(a)!.attribute.value.length > 5)).toBe(true);
    expect(new Set(F.attributes.map((a) => read(a)!.attribute.tag)).size).toBeGreaterThan(3);
  });
});
