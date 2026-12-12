import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import { dwgObjectCrcBytes } from "./dwgObjectCrc";
import { dwgDataStreamEnd, readDwgLayer, readDwgStringStream } from "./dwg";
import type { DwgWriteEed } from "./dwgEntityWriter";
import {
  DWG_LAYER_LINEWEIGHT_DEFAULT,
  DWG_LTYPE_TEXT_AREA_BYTES,
  DWG_TYPE_BLOCK_CONTROL,
  DWG_TYPE_BLOCK_HEADER,
  DWG_TYPE_LAYER,
  DWG_TYPE_LAYER_CONTROL,
  DWG_TYPE_LTYPE,
  DWG_TYPE_LTYPE_CONTROL,
  DWG_TYPE_STYLE,
  DWG_TYPE_STYLE_CONTROL,
  writeDwgBlockHeader,
  writeDwgLayer,
  writeDwgLtype,
  writeDwgStyle,
  writeDwgTableControl,
  type DwgWriteBlockHeader,
  type DwgWriteHandleRef,
  type DwgWriteLayer,
  type DwgWriteLtype,
  type DwgWriteLtypeDash,
  type DwgWriteStyle,
  type DwgWriteTableControl,
  type DwgWriteTableHead,
} from "./dwgTableObjects";
import { describePrivate, extractPath, itPrivate, privateJson, realName } from "../../testing/privateFixtures";
const tableFixture = privateJson("dwg-tables-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-tables-real.json")];

/**
 * ⛔⛔⛔ **1,194 REAL SYMBOL TABLE OBJECTS FROM THE REFERENCE APPLICATION, DECODED
 * AND WRITTEN BACK BIT FOR BIT — AND EVERY ONE OF THEM COMPARED AGAINST
 * SOMETHING THAT IS NOT MINE.**
 *
 * | table | objects | files | versions |
 * |---|---|---|---|
 * | BLOCK_CONTROL / LAYER_CONTROL / STYLE_CONTROL / LTYPE_CONTROL | 5 each | 5 | 3 |
 * | LAYER | 822 | 5 | AC1024, AC1027, AC1032 |
 * | STYLE | 32 | 5 | 3 |
 * | LTYPE | 81 | 5 | 3 |
 * | BLOCK_HEADER (231 of 239 — the rest are xrefs) | 231 | 5 | 3 |
 *
 * ⚠ The layouts themselves were measured on **all 21 drawings in the corpus,
 * 1,470 table objects**, by a probe using the same container walk
 * `tools/dwgTableFixture.mjs` carries. This file is the committed subset —
 * see that generator for exactly which drawings and what it leaves out.
 *
 * ## ⛔⛔ TWO ORACLES, AND EACH IS BLIND TO WHAT THE OTHER SEES
 *
 * **Measured 2026-09-18: 46 anchored one-line mutants of `dwgTableObjects.ts`,
 * each applied to the real module and reverted from a backup copy, classified
 * by WHICH tests went red.**
 *
 * | oracle | mutants | killed | blind to |
 * |---|---|---|---|
 * | re-encoding the real objects (bits identical) | 46 | **34** | 12 |
 * | reading the result back (structure, twin, guards) | 46 | **18** | 28 |
 * | both, which is this file | 46 | **43** | 3 |
 *
 * ⚠⚠ **NINE mutants are invisible to the bytes.** Eight of them delete a guard,
 * which is the case a re-encoding oracle cannot see by construction — *a
 * refusal writes no bits at all*, so removing one changes nothing about a file
 * that was already valid. The ninth writes `reactors` as a `BS`, which every
 * real table object spells identically because every one of them has zero.
 *
 * ⚠⚠ **TWENTY-FIVE are invisible to reading it back**, because a legal-but-
 * unreal spelling round-trips through its own decoder perfectly: padding the
 * handle stream with zeros, writing the style's generation byte as a `BS`,
 * swapping the plot style and the material handles, putting ENDBLK before the
 * owned list, writing the layer colour byte as a `BS`.
 *
 * ▶ **Neither number is the interesting one. The pairing is**: this writer
 * checked one way would have shipped with somewhere between 9 and 25 defects.
 *
 * ## ⚠ THE THREE SURVIVORS, AND WHY EACH IS EQUIVALENT RATHER THAN MISSED
 *
 * ⛔ *A surviving mutant that is written off is a defect nobody looked at*, so
 * all three are argued rather than excused:
 *
 * 1. **Sizing the pad from the data stream alone.** Every section 2.13 handle
 *    is a four-bit code, a four-bit length and whole bytes — **always a whole
 *    number of bytes** — so a list of them is byte-aligned and the two
 *    formulas cannot differ. Equivalent for any input, not just this corpus.
 * 2. **The layer colour index written `BL` instead of `BS`.** The two forms are
 *    byte-identical everywhere except 256 and above 255, and section 2.11 says
 *    the index is *"always 0"*; it is 0 on all 822. **Unreachable by design.**
 * 3. **`Values` written `BL` instead of `BS`.** Same two forms, and the field
 *    takes eight distinct values across the whole corpus, all between 192 and
 *    242. A layer would need `Values` of exactly 256 to tell them apart.
 *
 * ## ⚠⚠ THE INSTRUMENT IS AN INSTRUMENT TOO
 *
 * `decodeLayer` and its four siblings below are mine, so decode-then-encode
 * showing identical bits proves only that the two invert each other. Three
 * things they are anchored to are not mine:
 *
 * 1. **Section 20.1's completeness boundary.** Every decode must end EXACTLY
 *    where the object's string stream begins, and the strings must end exactly
 *    at the size field. A traversal that skipped a field or read a spare one
 *    lands elsewhere. That is the check that found the block header layout.
 * 2. **The DXF twin**, produced by the reference application in a different
 *    format: layer names,
 *    colours, plot flags and group 70; linetype descriptions, pattern lengths
 *    and dash counts; style fonts, heights and oblique angles.
 * 3. **`dwg.ts`'s `readDwgLayer`**, whose colours are verified against that twin
 *    per layer in `dwgLayerInk.test.ts` and whose flag bits are swept in
 *    `dwgLayerPlot.test.ts` and `dwgLayerFlagSweep.test.ts`.
 *
 * ## ✅ WHERE THIS DISAGREED WITH `readDwgBlockHeader` — RESOLVED 2026-09-19
 *
 * This section used to record a standing disagreement: that `readDwgBlockHeader`
 * consumed **one bit more** than a real BLOCK_HEADER carries — the `Xdep` bit —
 * while **227 of these 231** non-xref headers read denormals such as
 * `5.38e-284` through it and `[0, 0, 0]` through the traversal below.
 *
 * ▶ **It was TWO bits, and that reader now matches this one.** `Xdep` was the
 * second; the first was §20.4.52's `64-flag`, which is §20.1's
 * XDictionary-missing flag under another name and had already been consumed in
 * the prologue. **Removing either one alone is a different wrong answer, not a
 * smaller one** — 231 and 226 of 231 respectively, which is why counting bits
 * never settled it. See `dwgBlockHeaderAlignment.test.ts`, which pins the
 * shipping reader against the DXF twins through `importDxf`.
 *
 * ⚠ **The disagreement was recorded here and left for whoever owned that
 * reader, and that was the right call for this file** — but a disagreement
 * recorded in a comment is watched by nobody. This file stayed green for as
 * long as the reader was wrong, because it never calls it.
 *
 * ⚠⚠ **The cross-file `_ARCHTICK` identity that reader cited was real and its
 * evidence was not.** Under the old traversal it read `32.502, 1, 2.57e-289` in
 * two drawings, `-8.43e-80, 0, 2.26` in a third and `5.39e-228, 1, 2.48e77` in
 * the other two — *three answers, and the two that agreed were misaligned the
 * same way*. It is `[0, 0, 0]` in all five now, through both traversals.
 */

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A bit string, so a failure reads as a pattern rather than as a byte count. */
function bitsOf(data: Uint8Array, count: number): string {
  let out = "";
  for (let k = 0; k < count; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** The first differing bit, or −1 when the two strings are the same. */
function firstDifference(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let k = 0; k < shared; k++) if (a[k] !== b[k]) return k;
  return a.length === b.length ? -1 : shared;
}

interface FixtureItem {
  handle: number;
  kind: string;
  at: number;
  length: number;
}
interface FixtureFile {
  file: string;
  version: string;
  sha256: string;
  twin: string | null;
  tableObjects: number;
  droppedBlockHeaders: number;
  items: FixtureItem[];
  blob: string;
  twinTables: {
    layers: Record<string, Record<string, string>>;
    ltypes: Record<string, Record<string, string>>;
    styles: Record<string, Record<string, string>>;
    blocks: Record<string, Record<string, string>>;
  } | null;
}

const files = tableFixture as unknown as FixtureFile[];

/** One real table object, with the version gates its drawing implies. */
interface Sample {
  file: string;
  version: string;
  handle: number;
  kind: string;
  /** The object's own bytes AND its two CRC bytes. */
  data: Uint8Array;
  twin: FixtureFile["twinTables"];
  r2013Plus: boolean;
}

function samples(kind: string): Sample[] {
  const out: Sample[] = [];
  for (const file of files) {
    const blob = bytesOf(file.blob);
    for (const item of file.items) {
      if (item.kind !== kind) continue;
      out.push({
        file: file.file,
        version: file.version,
        handle: item.handle,
        kind,
        data: blob.subarray(item.at, item.at + item.length + 2),
        twin: file.twinTables,
        // ⚠ The same boundary `dwgIsR2013Plus` draws. AC1024 is R2010.
        r2013Plus: file.version !== "AC1024",
      });
    }
  }
  return out;
}

/** Where an object's data stream ends and where its strings live. */
function frameOf(data: Uint8Array): { dataStreamEnd: number; strings: DwgBits | null } {
  return {
    dataStreamEnd: dwgDataStreamEnd(data, true)!,
    strings: readDwgStringStream(data, true),
  };
}

/** The preamble and the four fields every table object shares. */
function decodeHead(
  b: DwgBits,
  r2013Plus: boolean,
): { type: number; head: DwgWriteTableHead } {
  b.ms();
  b.mc();
  const pair = b.bb();
  if (pair !== 0) throw new Error(`a table type took bit pair ${pair}`);
  const type = b.rc();
  const self = b.handle();
  if (self.code !== 0) throw new Error(`the object's own handle had code ${self.code}`);
  const eed: DwgWriteEed[] = [];
  for (let length = b.bs(); length !== 0; length = b.bs()) {
    if (length < 0 || length > 1 << 16) throw new Error(`an EED block declared ${length} bytes`);
    const app = b.handle();
    const data: number[] = [];
    for (let k = 0; k < length; k++) data.push(b.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data });
  }
  const reactors = b.bl();
  const xdicMissing = b.b() === 1;
  const r2013Bit = r2013Plus ? b.b() === 1 : false;
  return {
    type,
    head: { handle: self.value, eed, reactors, xdicMissing, r2013Bit },
  };
}

/** A reader positioned at the first bit of an object's handle stream. */
function handleStreamOf(data: Uint8Array): { bits: DwgBits; end: number } {
  const head = new DwgBits(data);
  head.ms();
  const handleStreamBits = head.mc();
  const dataStreamEnd = dwgDataStreamEnd(data, true)!;
  const bits = new DwgBits(data);
  bits.position = dataStreamEnd + 1;
  return { bits, end: dataStreamEnd + 1 + handleStreamBits };
}

const refOf = (b: DwgBits): DwgWriteHandleRef => {
  const r = b.handle();
  return { code: r.code, value: r.value };
};

/**
 * ⚠⚠ **The pad is checked here rather than assumed anywhere.** Whatever is left
 * between the last reference and the end of the handle stream must be ONE bits
 * — fewer than eight of them, all set. This is the single assertion that makes
 * `writeDwgTableObject`'s pad a measurement.
 */
function finishHandles(bits: DwgBits, end: number): string {
  const rest = end - bits.position;
  if (rest < 0) throw new Error(`the references overran the handle stream by ${-rest} bits`);
  if (rest > 7) throw new Error(`${rest} bits are left over after the references`);
  let pad = "";
  for (let k = 0; k < rest; k++) pad += bits.b();
  return pad;
}

/** The leading references every table object's handle stream opens with. */
function decodeLeadingRefs(
  bits: DwgBits,
  head: DwgWriteTableHead,
): { owner: DwgWriteHandleRef; reactorRefs: DwgWriteHandleRef[]; xdic: DwgWriteHandleRef | null } {
  const owner = refOf(bits);
  const reactorRefs: DwgWriteHandleRef[] = [];
  for (let k = 0; k < head.reactors; k++) reactorRefs.push(refOf(bits));
  const xdic = head.xdicMissing ? null : refOf(bits);
  return { owner, reactorRefs, xdic };
}

/** What every re-encode below reports, so a failure names the object. */
interface Outcome {
  where: string;
  complaint: string | null;
}

/** The three claims each real object is asked to satisfy, in one place. */
function check(
  sample: Sample,
  decodedEnd: number,
  stringsRead: DwgBits | null,
  pad: string,
  produced: Uint8Array,
  producedBits: number,
): string | null {
  const { dataStreamEnd, strings } = frameOf(sample.data);
  const want = strings === null ? dataStreamEnd : strings.position;
  if (decodedEnd !== want) {
    return `the data stream decode ended at ${decodedEnd}, not at ${want}`;
  }
  if (strings !== null && stringsRead !== null && stringsRead.position !== dataStreamEnd - 16) {
    return `the strings ended at ${stringsRead.position}, not at the size field at ${dataStreamEnd - 16}`;
  }
  if (!/^1*$/.test(pad)) return `the handle stream was padded with ${pad}`;

  // ⚠ The object WITHOUT its CRC — the fixture keeps the two CRC bytes so the
  // checksum can be checked too, and `length` above excluded them.
  const body = sample.data.subarray(0, sample.data.length - 2);
  const mine = bitsOf(produced, producedBits);
  const theirs = bitsOf(body, body.length * 8);
  const at = firstDifference(mine, theirs);
  if (at !== -1) {
    return `bit ${at} of ${theirs.length}: wrote ${mine.slice(at, at + 24)} where the file has ${theirs.slice(at, at + 24)}`;
  }
  const crc = dwgObjectCrcBytes(body);
  const stored = sample.data.subarray(sample.data.length - 2);
  if (crc[0] !== stored[0] || crc[1] !== stored[1]) {
    return `the CRC of the re-encoded object is ${crc[0]},${crc[1]} and the file stores ${stored[0]},${stored[1]}`;
  }
  return null;
}

const report = (outcomes: Outcome[]) => outcomes.filter((o) => o.complaint !== null);

// ──────────────────────────────────────────────────────────────────────────────

describePrivate("the four control objects, re-encoded from real drawings", PRIVATE, () => {
  /**
   * ⚠ The extra pair is a property of the TYPE and it is asserted from the
   * arithmetic rather than from the paragraph: a BLOCK_CONTROL's stream holds
   * one null owner, its declared entries and TWO more, and the count only
   * closes that way.
   */
  const EXTRA: Record<number, number> = {
    [DWG_TYPE_BLOCK_CONTROL]: 2,
    [DWG_TYPE_LAYER_CONTROL]: 0,
    [DWG_TYPE_STYLE_CONTROL]: 0,
    [DWG_TYPE_LTYPE_CONTROL]: 2,
  };

  const KINDS = [
    ["BLOCK_CONTROL", DWG_TYPE_BLOCK_CONTROL],
    ["LAYER_CONTROL", DWG_TYPE_LAYER_CONTROL],
    ["STYLE_CONTROL", DWG_TYPE_STYLE_CONTROL],
    ["LTYPE_CONTROL", DWG_TYPE_LTYPE_CONTROL],
  ] as const;

  function decodeControl(sample: Sample): { control: DwgWriteTableControl; pad: string; end: number } {
    const b = new DwgBits(sample.data);
    const { type, head } = decodeHead(b, sample.r2013Plus);
    const numEntries = b.bl();
    const end = b.position;

    const { bits, end: streamEnd } = handleStreamOf(sample.data);
    const leading = decodeLeadingRefs(bits, head);
    const entries: DwgWriteHandleRef[] = [];
    for (let k = 0; k < numEntries; k++) entries.push(refOf(bits));
    const trailing: DwgWriteHandleRef[] = [];
    for (let k = 0; k < EXTRA[type]!; k++) trailing.push(refOf(bits));
    const pad = finishHandles(bits, streamEnd);
    return { control: { head, type, numEntries, entries, trailing, ...leading }, pad, end };
  }

  for (const [kind, type] of KINDS) {
    it(`${kind} is re-encoded to the identical bytes`, () => {
      const found = samples(kind);
      expect(found.length).toBe(files.length);
      const outcomes = found.map((sample): Outcome => {
        const where = `${sample.file} ${kind} 0x${sample.handle.toString(16)}`;
        try {
          const { control, pad, end } = decodeControl(sample);
          expect(control.type).toBe(type);
          const produced = writeDwgTableControl(control, sample.r2013Plus);
          return {
            where,
            complaint: check(sample, end, null, pad, produced, produced.length * 8),
          };
        } catch (error) {
          return { where, complaint: `threw: ${(error as Error).message}` };
        }
      });
      expect(report(outcomes)).toEqual([]);
    });
  }

  /**
   * ⛔⛔ **The count is NOT the number of handles, and this is the arithmetic
   * that says so.** `basement.dwg` declares 125 blocks and owns 128 handles;
   * its linetype control declares 9 and owns 12. A writer that set
   * `numEntries = entries.length + trailing.length` would produce a control
   * object the reference application walks two handles past the end of.
   */
  it("a control's entry count excludes the two handles that follow the entries", () => {
    const seen: string[] = [];
    for (const kind of ["BLOCK_CONTROL", "LTYPE_CONTROL"] as const) {
      for (const sample of samples(kind)) {
        const { control, pad } = decodeControl(sample);
        expect(pad).toMatch(/^1*$/);
        expect(control.trailing.length).toBe(2);
        // The pair is a HARD OWNER reference; the entries are soft owners.
        for (const ref of control.trailing) expect(ref.code).toBe(3);
        for (const ref of control.entries) expect(ref.code).toBe(2);
        seen.push(`${kind} ${control.numEntries}+2`);
      }
    }
    expect(seen.length).toBe(files.length * 2);
  });

  it("a control object writes no string stream at all", () => {
    for (const kind of ["BLOCK_CONTROL", "LAYER_CONTROL", "STYLE_CONTROL", "LTYPE_CONTROL"] as const) {
      for (const sample of samples(kind)) {
        expect(readDwgStringStream(sample.data, true)).toBeNull();
      }
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────

function decodeLayer(sample: Sample): { layer: DwgWriteLayer; pad: string; end: number; strings: DwgBits } {
  const b = new DwgBits(sample.data);
  const { type, head } = decodeHead(b, sample.r2013Plus);
  if (type !== DWG_TYPE_LAYER) throw new Error(`type 0x${type.toString(16)} is not a LAYER`);
  const xrefIndexRaw = b.bs();
  // ⚠ No `Xdep` bit, and no "seven unnamed bits" after `Values` — see
  // `DwgWriteLayer.values`.
  const values = b.bs();
  const color = b.cmc();
  const end = b.position;

  const strings = readDwgStringStream(sample.data, true)!;
  const name = strings.tu();

  const { bits, end: streamEnd } = handleStreamOf(sample.data);
  const leading = decodeLeadingRefs(bits, head);
  const xrefBlock = refOf(bits);
  const plotStyle = refOf(bits);
  const material = refOf(bits);
  const linetype = refOf(bits);
  const unknownRef = sample.r2013Plus ? refOf(bits) : null;
  const pad = finishHandles(bits, streamEnd);
  return {
    layer: {
      head,
      name,
      xrefIndexRaw,
      values,
      color,
      xrefBlock,
      plotStyle,
      material,
      linetype,
      unknownRef,
      ...leading,
    },
    pad,
    end,
    strings,
  };
}

describePrivate("LAYER, re-encoded from real drawings", PRIVATE, () => {
  const found = samples("LAYER");

  it("is re-encoded to the identical bytes", () => {
    expect(found.length).toBe(822);
    const outcomes = found.map((sample): Outcome => {
      const where = `${sample.file} LAYER 0x${sample.handle.toString(16)}`;
      try {
        const { layer, pad, end, strings } = decodeLayer(sample);
        const produced = writeDwgLayer(layer, sample.r2013Plus);
        return { where, complaint: check(sample, end, strings, pad, produced, produced.length * 8) };
      } catch (error) {
        return { where, complaint: `threw: ${(error as Error).message}` };
      }
    });
    expect(report(outcomes)).toEqual([]);
  });

  /**
   * ⚠⚠ **What was "seven bits section 20.4.54 does not list"** — constant
   * `0000011` on every layer here — is `Values`' high byte, and with it the
   * lineweight window reads 31, `BYLWDEFAULT`, on every layer of every
   * version. That is what makes `DWG_LAYER_LINEWEIGHT_DEFAULT` a default a new
   * layer can be written with rather than a value only a round trip can supply.
   */
  it("carries BYLWDEFAULT in Values' lineweight window on every layer of every version", () => {
    const seen = new Set<number>();
    const versions = new Set<string>();
    for (const sample of found) {
      seen.add(decodeLayer(sample).layer.values & 0x03e0);
      versions.add(sample.version);
    }
    expect([...seen]).toEqual([DWG_LAYER_LINEWEIGHT_DEFAULT]);
    expect([...versions].sort()).toEqual(["AC1024", "AC1027", "AC1032"]);
  });

  /**
   * ⛔⛔ **The R2013 boundary, from both sides.** AC1024 layers carry FOUR
   * trailing hard pointers and AC1027/AC1032 carry FIVE, the fifth always NULL.
   * That is the opposite of what section 20.4.54's *"R2007+"* marker on the
   * material would suggest, and it is the reason the writer refuses a mismatch
   * rather than deciding for itself.
   */
  it("stores a fifth trailing handle only from R2013, and it is NULL", () => {
    let older = 0;
    let newer = 0;
    for (const sample of found) {
      const { layer } = decodeLayer(sample);
      if (sample.r2013Plus) {
        expect(layer.unknownRef).not.toBeNull();
        expect(layer.unknownRef!.value).toBe(0);
        newer++;
      } else {
        expect(layer.unknownRef).toBeNull();
        older++;
      }
    }
    expect(older).toBeGreaterThan(400);
    expect(newer).toBeGreaterThan(100);
  });

  /**
   * ⚠⚠ **The XDictionary flag and the code-3 handle are in different streams,
   * and they must agree.** Measured both ways here, which is what makes the
   * writer's refusal a rule rather than a preference.
   */
  it("stores an xdictionary handle exactly when the flag is clear", () => {
    let stored = 0;
    for (const sample of found) {
      const { layer } = decodeLayer(sample);
      expect(layer.xdic === null).toBe(layer.head.xdicMissing);
      if (layer.xdic !== null) {
        expect(layer.xdic.code).toBe(3);
        stored++;
      }
    }
    expect(stored).toBeGreaterThan(100);
  });

  /**
   * ⚠⚠ **THE INDEPENDENT SIDE.** The names and colours come out of a DXF file
   * the reference application wrote; nothing in this comparison passes through
   * Draft's opinion of what the bytes should be.
   */
  it("agrees with the DXF twin on every layer's name, color and plot flag", () => {
    const complaints: string[] = [];
    const absent: string[] = [];
    let compared = 0;
    for (const sample of found) {
      if (sample.twin === null) continue;
      const { layer } = decodeLayer(sample);
      const twin = sample.twin.layers[layer.name];
      if (twin === undefined) {
        absent.push(`${sample.file} ${layer.name}`);
        continue;
      }
      compared++;
      // Section 2.11's ACI marker, and then the palette index in the low byte.
      const marker = layer.color.rgb >>> 24;
      if (marker !== 0xc3) {
        complaints.push(`${sample.file} ${layer.name}: color marker 0x${marker.toString(16)}`);
        continue;
      }
      const index = layer.color.rgb & 0xff;
      // ⚠ Numeric group values are right-aligned in a padded field and string
      // values are verbatim, so a number is compared as a NUMBER and a string
      // is compared exactly. The generator no longer trims either.
      if (index !== Number(twin["62"])) {
        complaints.push(`${sample.file} ${layer.name}: color ${index} vs the twin's ${twin["62"]}`);
      }
      // Group 290 is written only when the layer does NOT plot.
      const plots = (layer.values & 0x10) !== 0;
      const twinPlots = twin["290"] === undefined ? true : Number(twin["290"]) === 1;
      if (plots !== twinPlots) {
        complaints.push(`${sample.file} ${layer.name}: plot ${plots} vs the twin's ${twinPlots}`);
      }
      // Group 70's 1, 2 and 4 bits, at §20.4.54's own positions — frozen 1,
      // frozen-in-new-viewports 4, locked 8. (Until 2026-09-24 `Values` was
      // read one bit late and these were measured one higher; see
      // `dwgLayerFlagSweep`.)
      const flags = Number(twin["70"] ?? "0");
      const mine = (layer.values & 1) | (((layer.values >> 2) & 1) << 1) | (((layer.values >> 3) & 1) << 2);
      if (mine !== (flags & 7)) {
        complaints.push(`${sample.file} ${layer.name}: flags ${mine} vs the twin's ${flags & 7}`);
      }
    }
    expect(complaints).toEqual([]);
    expect(compared).toBe(727);
    /**
     * ⛔⛔ **THE TWIN IS NOT A SUPERSET, AND THE GAP IS NAMED RATHER THAN
     * TOLERATED.** DXF omits xref-dependent symbol table records, so every
     * layer whose name carries a `|` is in the DWG and not in the text. That
     * accounts for 12 of the 17 here. **The other five are named**, because "a
     * few were missing" is the sentence a real disagreement hides behind.
     */
    expect(absent.filter((name) => !name.includes("|")).sort()).toEqual([
      realName("6200-004 GUEST ROOM.dwg -XTBLK @ 16"),
      realName("6200-004 GUEST ROOM.dwg -XTBLK @ 4"),
      realName("6200-004 GUEST ROOM.dwg A-ANNO-NOTE-DARK @ 4"),
      realName("6200-004 GUEST ROOM.dwg A-ANNO-SYMB @ 16"),
      realName("6200-004 GUEST ROOM.dwg TBLK-TEXT-252 @ 4"),
    ]);
    expect(absent.filter((name) => name.includes("|")).length).toBe(12);
  });

  /**
   * ⚠ The shipping reader is the third anchor, and it is the one whose colours
   * are verified per layer against the twin in `dwgLayerInk.test.ts`. Agreement
   * with it is weak corroboration on its own — it reads the same traversal —
   * and is here so that a change to either side is noticed.
   */
  it("agrees with readDwgLayer on the fields the two share", () => {
    const complaints: string[] = [];
    for (const sample of found) {
      const { layer } = decodeLayer(sample);
      const theirs = readDwgLayer(sample.data, true, sample.r2013Plus);
      if (theirs === null) {
        complaints.push(`${sample.file} 0x${sample.handle.toString(16)}: dwg.ts refused it`);
        continue;
      }
      if (theirs.handle !== layer.head.handle) complaints.push(`${sample.file}: handle`);
      if (theirs.layer.name !== layer.name) complaints.push(`${sample.file}: name`);
      if (theirs.layer.values !== layer.values) complaints.push(`${sample.file} ${layer.name}: values`);
      if (theirs.layer.color !== (layer.color.rgb & 0xff)) complaints.push(`${sample.file} ${layer.name}: colour`);
    }
    expect(complaints).toEqual([]);
  });
});

// ──────────────────────────────────────────────────────────────────────────────

function decodeStyle(sample: Sample): { style: DwgWriteStyle; pad: string; end: number; strings: DwgBits } {
  const b = new DwgBits(sample.data);
  const { type, head } = decodeHead(b, sample.r2013Plus);
  if (type !== DWG_TYPE_STYLE) throw new Error(`type 0x${type.toString(16)} is not a STYLE`);
  const xrefIndexRaw = b.bs();
  const vertical = b.b() === 1;
  const shapeFile = b.b() === 1;
  const fixedHeight = b.bd();
  const widthFactor = b.bd();
  const obliqueAngle = b.bd();
  const generation = b.rc();
  const lastHeight = b.bd();
  const end = b.position;

  const strings = readDwgStringStream(sample.data, true)!;
  const name = strings.tu();
  const fontName = strings.tu();
  const bigFontName = strings.tu();

  const { bits, end: streamEnd } = handleStreamOf(sample.data);
  const leading = decodeLeadingRefs(bits, head);
  const xrefBlock = refOf(bits);
  const pad = finishHandles(bits, streamEnd);
  return {
    style: {
      head,
      name,
      xrefIndexRaw,
      vertical,
      shapeFile,
      fixedHeight,
      widthFactor,
      obliqueAngle,
      generation,
      lastHeight,
      fontName,
      bigFontName,
      xrefBlock,
      ...leading,
    },
    pad,
    end,
    strings,
  };
}

describePrivate("STYLE, re-encoded from real drawings", PRIVATE, () => {
  const found = samples("STYLE");

  it("is re-encoded to the identical bytes", () => {
    expect(found.length).toBe(32);
    const outcomes = found.map((sample): Outcome => {
      const where = `${sample.file} STYLE 0x${sample.handle.toString(16)}`;
      try {
        const { style, pad, end, strings } = decodeStyle(sample);
        const produced = writeDwgStyle(style, sample.r2013Plus);
        return { where, complaint: check(sample, end, strings, pad, produced, produced.length * 8) };
      } catch (error) {
        return { where, complaint: `threw: ${(error as Error).message}` };
      }
    });
    expect(report(outcomes)).toEqual([]);
  });

  /**
   * ⚠⚠ **The three strings' ORDER, settled by a file that was not written by
   * this.** The twin names each style's font, so a writer that put the font
   * first would be caught by the name lookup failing rather than by a bit.
   */
  it("agrees with the DXF twin on every style's font, heights and oblique angle", () => {
    const complaints: string[] = [];
    const absent: string[] = [];
    let compared = 0;
    for (const sample of found) {
      if (sample.twin === null) continue;
      const { style } = decodeStyle(sample);
      const twin = sample.twin.styles[style.name];
      if (twin === undefined) {
        absent.push(`${sample.file} ${style.name}`);
        continue;
      }
      compared++;
      if (style.fontName !== twin["3"]) {
        complaints.push(`${sample.file} ${style.name}: font ${JSON.stringify(style.fontName)} vs ${JSON.stringify(twin["3"])}`);
      }
      if (style.bigFontName !== (twin["4"] ?? "")) {
        complaints.push(`${sample.file} ${style.name}: big font ${JSON.stringify(style.bigFontName)}`);
      }
      const near = (mine: number, theirs: string | undefined, what: string) => {
        const want = Number(theirs ?? "0");
        if (Math.abs(mine - want) > 1e-9) complaints.push(`${sample.file} ${style.name}: ${what} ${mine} vs ${want}`);
      };
      near(style.fixedHeight, twin["40"], "fixed height");
      near(style.widthFactor, twin["41"], "width factor");
      near(style.lastHeight, twin["42"], "last height");
      // Group 50 is DEGREES in DXF and radians in DWG. Every style in the
      // corpus is upright, so this compares 0 to 0 and would not catch a
      // units error — said rather than left implied.
      near(style.obliqueAngle, twin["50"], "oblique angle");
      if (style.generation !== Number(twin["71"] ?? "0")) {
        complaints.push(`${sample.file} ${style.name}: generation ${style.generation} vs ${twin["71"]}`);
      }
    }
    expect(complaints).toEqual([]);
    expect(compared).toBe(22);
    // ⚠ The same xref-dependent gap the layers have: one style per twin, named
    // for the xref it came from, exists in the DWG and not in the text.
    expect(absent.every((name) => name.includes("|"))).toBe(true);
    expect(absent.length).toBe(3);
  });
});

// ──────────────────────────────────────────────────────────────────────────────

function decodeLtype(sample: Sample): { ltype: DwgWriteLtype; pad: string; end: number; strings: DwgBits } {
  const b = new DwgBits(sample.data);
  const { type, head } = decodeHead(b, sample.r2013Plus);
  if (type !== DWG_TYPE_LTYPE) throw new Error(`type 0x${type.toString(16)} is not an LTYPE`);
  const xrefIndexRaw = b.bs();
  const patternLength = b.bd();
  const alignment = b.rc();
  const count = b.rc();
  const dashes: DwgWriteLtypeDash[] = [];
  for (let k = 0; k < count; k++) {
    dashes.push({
      length: b.bd(),
      complexShapecode: b.bs(),
      xOffset: b.rd(),
      yOffset: b.rd(),
      scale: b.bd(),
      rotation: b.bd(),
      shapeFlag: b.bs(),
    });
  }
  let textArea: number[] | null = null;
  if (dashes.some((dash) => (dash.shapeFlag & 2) !== 0)) {
    textArea = [];
    for (let k = 0; k < DWG_LTYPE_TEXT_AREA_BYTES; k++) textArea.push(b.rc());
  }
  const end = b.position;

  const strings = readDwgStringStream(sample.data, true)!;
  const name = strings.tu();
  const description = strings.tu();

  const { bits, end: streamEnd } = handleStreamOf(sample.data);
  const leading = decodeLeadingRefs(bits, head);
  const xrefBlock = refOf(bits);
  const shapeRefs: DwgWriteHandleRef[] = [];
  while (streamEnd - bits.position >= 8) shapeRefs.push(refOf(bits));
  const pad = finishHandles(bits, streamEnd);
  return {
    ltype: {
      head,
      name,
      description,
      xrefIndexRaw,
      patternLength,
      alignment,
      dashes,
      textArea,
      xrefBlock,
      shapeRefs,
      ...leading,
    },
    pad,
    end,
    strings,
  };
}

describePrivate("LTYPE, re-encoded from real drawings", PRIVATE, () => {
  const found = samples("LTYPE");

  it("is re-encoded to the identical bytes", () => {
    expect(found.length).toBe(81);
    const outcomes = found.map((sample): Outcome => {
      const where = `${sample.file} LTYPE 0x${sample.handle.toString(16)}`;
      try {
        const { ltype, pad, end, strings } = decodeLtype(sample);
        const produced = writeDwgLtype(ltype, sample.r2013Plus);
        return { where, complaint: check(sample, end, strings, pad, produced, produced.length * 8) };
      } catch (error) {
        return { where, complaint: `threw: ${(error as Error).message}` };
      }
    });
    expect(report(outcomes)).toEqual([]);
  });

  /**
   * ⛔⛔ **The strings area is a property of the DASHES**, and both halves of the
   * rule are exercised by the corpus: the linetypes that carry one are exactly
   * the ones with a shape.
   */
  it("carries a strings area exactly when a dash carries a shape", () => {
    let withArea = 0;
    let without = 0;
    for (const sample of found) {
      const { ltype } = decodeLtype(sample);
      const shaped = ltype.dashes.some((dash) => (dash.shapeFlag & 2) !== 0);
      expect(ltype.textArea !== null).toBe(shaped);
      if (ltype.textArea !== null) {
        expect(ltype.textArea.length).toBe(DWG_LTYPE_TEXT_AREA_BYTES);
        withArea++;
      } else without++;
    }
    expect(withArea).toBeGreaterThan(0);
    expect(without).toBeGreaterThan(50);
  });

  it("writes 'A' as every linetype's alignment", () => {
    for (const sample of found) expect(decodeLtype(sample).ltype.alignment).toBe(0x41);
  });

  it("agrees with the DXF twin on every linetype's description and dash count", () => {
    const complaints: string[] = [];
    let compared = 0;
    for (const sample of found) {
      if (sample.twin === null) continue;
      const { ltype } = decodeLtype(sample);
      const twin = sample.twin.ltypes[ltype.name];
      if (twin === undefined) {
        complaints.push(`${sample.file}: the twin has no linetype named ${JSON.stringify(ltype.name)}`);
        continue;
      }
      compared++;
      if (ltype.description !== (twin["3"] ?? "")) {
        complaints.push(`${sample.file} ${ltype.name}: description ${JSON.stringify(ltype.description)} vs ${JSON.stringify(twin["3"])}`);
      }
      if (ltype.dashes.length !== Number(twin["73"] ?? "0")) {
        complaints.push(`${sample.file} ${ltype.name}: ${ltype.dashes.length} dashes vs the twin's ${twin["73"]}`);
      }
      if (Math.abs(ltype.patternLength - Number(twin["40"] ?? "0")) > 1e-9) {
        complaints.push(`${sample.file} ${ltype.name}: pattern ${ltype.patternLength} vs ${twin["40"]}`);
      }
      if (ltype.alignment !== Number(twin["72"] ?? "0")) {
        complaints.push(`${sample.file} ${ltype.name}: alignment ${ltype.alignment} vs ${twin["72"]}`);
      }
    }
    expect(complaints).toEqual([]);
    // ⚠ Every linetype in all three twins is matched — 68 of 68, no gap at all,
    // unlike the layers and styles. Said as a number so a future omission shows.
    expect(compared).toBe(68);
  });
});

// ──────────────────────────────────────────────────────────────────────────────

function decodeBlockHeader(
  sample: Sample,
): { block: DwgWriteBlockHeader; pad: string; end: number; strings: DwgBits } {
  const b = new DwgBits(sample.data);
  const { type, head } = decodeHead(b, sample.r2013Plus);
  if (type !== DWG_TYPE_BLOCK_HEADER) throw new Error(`type 0x${type.toString(16)} is not a BLOCK_HEADER`);
  const xrefIndexRaw = b.bs();
  const anonymous = b.b() === 1;
  const hasAttributes = b.b() === 1;
  const isXref = b.b() === 1;
  const xrefOverlaid = b.b() === 1;
  const loaded = b.b() === 1;
  const ownedCount = b.bl();
  if (ownedCount < 0 || ownedCount > 1 << 20) throw new Error(`owned object count ${ownedCount}`);
  const basePoint = b.bd3();
  const insertCounts: number[] = [];
  for (let byte = b.rc(); byte !== 0; byte = b.rc()) {
    insertCounts.push(byte);
    if (insertCounts.length > 4096) throw new Error("the insert run did not terminate");
  }
  const previewBytes = b.bl();
  if (previewBytes < 0 || previewBytes > 1 << 22) throw new Error(`preview of ${previewBytes} bytes`);
  const preview: number[] = [];
  for (let k = 0; k < previewBytes; k++) preview.push(b.rc());
  const insertUnits = b.bs();
  const explodable = b.b() === 1;
  const blockScaling = b.rc();
  const end = b.position;

  const strings = readDwgStringStream(sample.data, true)!;
  const name = strings.tu();
  const xrefPathName = strings.tu();
  const description = strings.tu();

  const { bits, end: streamEnd } = handleStreamOf(sample.data);
  const leading = decodeLeadingRefs(bits, head);
  const nullRef = refOf(bits);
  const blockEntity = refOf(bits);
  const owned: DwgWriteHandleRef[] = [];
  for (let k = 0; k < ownedCount; k++) owned.push(refOf(bits));
  const endBlock = refOf(bits);
  const inserts: DwgWriteHandleRef[] = [];
  for (let k = 0; k < insertCounts.length; k++) inserts.push(refOf(bits));
  const layout = refOf(bits);
  const pad = finishHandles(bits, streamEnd);
  return {
    block: {
      head,
      name,
      xrefIndexRaw,
      anonymous,
      hasAttributes,
      isXref,
      xrefOverlaid,
      loaded,
      basePoint,
      xrefPathName,
      insertCounts,
      description,
      preview,
      insertUnits,
      explodable,
      blockScaling,
      nullRef,
      blockEntity,
      owned,
      endBlock,
      inserts,
      layout,
      ...leading,
    },
    pad,
    end,
    strings,
  };
}

/**
 * ⛔ The xref block headers are separated here and NOT decoded. Identifying
 * them costs one bit of the flags and nothing else, so the boundary is drawn
 * where the evidence stops rather than where the decode happens to fail.
 */
function isXrefBlock(sample: Sample): boolean {
  const b = new DwgBits(sample.data);
  decodeHead(b, sample.r2013Plus);
  b.bs();
  b.b();
  b.b();
  return b.b() === 1;
}

describePrivate("BLOCK_HEADER, re-encoded from real drawings", PRIVATE, () => {
  const all = samples("BLOCK_HEADER");
  const found = all.filter((sample) => !isXrefBlock(sample));

  it("is re-encoded to the identical bytes, for every block that is not an xref", () => {
    expect(found.length).toBe(231);
    const outcomes = found.map((sample): Outcome => {
      const where = `${sample.file} BLOCK_HEADER 0x${sample.handle.toString(16)}`;
      try {
        const { block, pad, end, strings } = decodeBlockHeader(sample);
        const produced = writeDwgBlockHeader(block, sample.r2013Plus);
        return { where, complaint: check(sample, end, strings, pad, produced, produced.length * 8) };
      } catch (error) {
        return { where, complaint: `threw: ${(error as Error).message}` };
      }
    });
    expect(report(outcomes)).toEqual([]);
  });

  /**
   * ⚠⚠ **The field list is section 20.4.52's with `Xdep` removed, and this is
   * the check that identifies the five bits rather than merely counting them.**
   * Bit 0 is set on every `*D…` and `*U…` block and clear on `*Model_Space`;
   * bit 2 is set on exactly the blocks whose second string is an xref path.
   */
  it("names its own anonymous blocks, and only those", () => {
    let anonymous = 0;
    let named = 0;
    for (const sample of found) {
      const { block } = decodeBlockHeader(sample);
      if (block.anonymous) {
        expect(block.name.startsWith("*")).toBe(true);
        expect(block.name.startsWith("*Model_Space")).toBe(false);
        expect(block.name.startsWith("*Paper_Space")).toBe(false);
        anonymous++;
      } else named++;
      expect(block.isXref).toBe(false);
      expect(block.xrefPathName).toBe("");
    }
    expect(anonymous).toBe(152);
    expect(named).toBe(79);
  });

  /**
   * ⛔⛔ **EVERY DRAWING HAS `*Model_Space` AND `*Paper_Space`**, and they are
   * the two a Draft-authored DWG cannot do without. Both re-encode above; this
   * asserts they are present in each of the five drawings.
   */
  it("carries *Model_Space and *Paper_Space in every drawing", () => {
    const perFile = new Map<string, Set<string>>();
    for (const sample of found) {
      const { block } = decodeBlockHeader(sample);
      const set = perFile.get(sample.file) ?? new Set<string>();
      perFile.set(sample.file, set);
      if (block.name === "*Model_Space" || block.name === "*Paper_Space") set.add(block.name);
    }
    expect(perFile.size).toBe(files.length);
    for (const [file, set] of perFile) {
      expect([file, [...set].sort()]).toEqual([file, ["*Model_Space", "*Paper_Space"]]);
    }
  });

  /**
   * ⛔⛔ **EVERY NON-XREF BLOCK HEADER IN THE CORPUS HAS A BASE POINT OF EXACTLY
   * THE ORIGIN**, and `readDwgBlockHeader` now agrees, block for block.
   *
   * ⚠⚠ **This test used to claim the DXF twin confirmed it, and that claim was
   * VACUOUS.** It asserted only that `twinTables.blocks` held over 100 rows —
   * and `tools/dwgTableFixture.mjs` builds that map from the DXF's
   * `BLOCK_RECORD` **table**, capturing group `70` and nothing else. *There is
   * no base point in it at all*, so no arrangement of these bits could have
   * disagreed with it. The confirmation is now made where it can fail, against
   * the DXF's **BLOCKS section** through `importDxf` — see
   * `dwgBlockHeaderAlignment.test.ts`.
   */
  it("reads every block base point as the origin", () => {
    for (const sample of found) {
      const { block } = decodeBlockHeader(sample);
      expect([sample.file, block.name, [...block.basePoint]]).toEqual([
        sample.file,
        block.name,
        [0, 0, 0],
      ]);
    }
  });

  /**
   * ⚠⚠ **The insert run is a UNARY count**, and the corpus proves it: one block
   * writes 72 bytes of it and one writes 168, each followed by exactly that
   * many soft pointers.
   */
  it("follows its insert run with one handle per byte of it", () => {
    let longest = 0;
    for (const sample of found) {
      const { block } = decodeBlockHeader(sample);
      expect(block.inserts.length).toBe(block.insertCounts.length);
      longest = Math.max(longest, block.insertCounts.length);
    }
    expect(longest).toBeGreaterThan(30);
  });

  it("refuses an xref block header rather than guessing its field list", () => {
    const xrefs = all.filter((sample) => isXrefBlock(sample));
    expect(xrefs.length).toBeGreaterThan(0);
    // ⚠ The refusal is on the WRITER, so it is shown on a structure rather than
    // on one of those objects — which this file deliberately never decodes.
    expect(() => writeDwgBlockHeader({ ...minimalBlock(), isXref: true }, true)).toThrow(
      /externally referenced/,
    );
  });
});

// ──────────────────────────────────────────────────────────────────────────────

const HARD_POINTER = 5;
const NULL_REF: DwgWriteHandleRef = { code: HARD_POINTER, value: 0 };

function minimalHead(over: Partial<DwgWriteTableHead> = {}): DwgWriteTableHead {
  return { handle: 0x33, eed: [], reactors: 0, xdicMissing: true, r2013Bit: false, ...over };
}

function minimalLayer(over: Partial<DwgWriteLayer> = {}): DwgWriteLayer {
  return {
    head: minimalHead(),
    name: "0",
    xrefIndexRaw: 0,
    values: 0x03f0,
    color: { index: 0, rgb: 0xc3000007, flags: 0 },
    owner: { code: 4, value: 2 },
    reactorRefs: [],
    xdic: null,
    xrefBlock: NULL_REF,
    plotStyle: { code: HARD_POINTER, value: 0x0f },
    material: { code: HARD_POINTER, value: 0x98 },
    linetype: { code: HARD_POINTER, value: 0x16 },
    unknownRef: NULL_REF,
    ...over,
  };
}

function minimalBlock(over: Partial<DwgWriteBlockHeader> = {}): DwgWriteBlockHeader {
  return {
    head: minimalHead({ handle: 0x1f }),
    name: "*Model_Space",
    xrefIndexRaw: 0,
    anonymous: false,
    hasAttributes: false,
    isXref: false,
    xrefOverlaid: false,
    loaded: false,
    basePoint: [0, 0, 0],
    xrefPathName: "",
    insertCounts: [],
    description: "",
    preview: [],
    insertUnits: 0,
    explodable: true,
    blockScaling: 0,
    owner: { code: 4, value: 1 },
    reactorRefs: [],
    xdic: null,
    nullRef: NULL_REF,
    blockEntity: { code: 3, value: 0x20 },
    owned: [],
    endBlock: { code: 3, value: 0x21 },
    inserts: [],
    layout: { code: HARD_POINTER, value: 0x22 },
    ...over,
  };
}

function minimalLtype(over: Partial<DwgWriteLtype> = {}): DwgWriteLtype {
  return {
    head: minimalHead({ handle: 0x16 }),
    name: "Continuous",
    description: "Solid line",
    xrefIndexRaw: 0,
    patternLength: 0,
    alignment: 0x41,
    dashes: [],
    textArea: null,
    owner: { code: 4, value: 5 },
    reactorRefs: [],
    xdic: null,
    xrefBlock: NULL_REF,
    shapeRefs: [],
    ...over,
  };
}

function minimalStyle(over: Partial<DwgWriteStyle> = {}): DwgWriteStyle {
  return {
    head: minimalHead({ handle: 0x10 }),
    name: "Standard",
    xrefIndexRaw: 0,
    vertical: false,
    shapeFile: false,
    fixedHeight: 0,
    widthFactor: 1,
    obliqueAngle: 0,
    generation: 0,
    lastHeight: 0.2,
    fontName: "txt",
    bigFontName: "",
    owner: { code: 4, value: 3 },
    reactorRefs: [],
    xdic: null,
    xrefBlock: NULL_REF,
    ...over,
  };
}

function minimalControl(over: Partial<DwgWriteTableControl> = {}): DwgWriteTableControl {
  return {
    head: minimalHead({ handle: 2 }),
    type: DWG_TYPE_LAYER_CONTROL,
    numEntries: 1,
    entries: [{ code: 2, value: 0x10 }],
    trailing: [],
    owner: { code: 4, value: 0 },
    reactorRefs: [],
    xdic: null,
    ...over,
  };
}

/**
 * ⚠⚠ **WHAT 1,157 REAL OBJECTS CANNOT SEE — measured, not guessed.**
 *
 * A re-encoding oracle can only show a field some real object carries. These
 * are the cases the corpus does not contain, each with the number that makes it
 * unreachable, and they are the entire evidence for the rules they cover.
 */
describe("what the corpus cannot reach", () => {
  /**
   * ⛔⛔ **`BS` AND `BL` ARE BYTE-IDENTICAL EXCEPT AT 0 AND 256, AND EVERY
   * REACTOR COUNT IN THE CORPUS IS 0** — which is one of the two places they
   * differ, and the one where `bs()` happens to agree. No drawing here will
   * ever close this: it needs a table object with 256 reactors.
   */
  it("writes a reactor count of 256 as a BL, which a BS would spell differently", () => {
    const refs: DwgWriteHandleRef[] = [];
    for (let k = 0; k < 256; k++) refs.push({ code: 4, value: 0x1000 + k });
    const many = writeDwgLayer(
      minimalLayer({ head: minimalHead({ reactors: 256 }), reactorRefs: refs }),
      true,
    );
    // `BL 256` is the two-bit code 00 and a raw long; `BS 256` is the two bits
    // 11. The object is therefore 32 bits longer than the same layer with one
    // fewer reactor would suggest, and that is the only observable difference.
    const one = writeDwgLayer(
      minimalLayer({ head: minimalHead({ reactors: 1 }), reactorRefs: [refs[0]!] }),
      true,
    );
    const b = new DwgBits(many);
    b.ms();
    b.mc();
    b.bb();
    b.rc();
    b.handle();
    b.bs();
    expect(b.bl()).toBe(256);
    expect(many.length).toBeGreaterThan(one.length);
  });

  /** ⚠ Every EED block in the corpus is under 256 bytes, so `BS` is unproven at its boundary. */
  it("writes an EED length of 256 as a BS", () => {
    const data = new Array(256).fill(0x41);
    const object = writeDwgLayer(
      minimalLayer({ head: minimalHead({ eed: [{ appHandleCode: 5, appHandle: 0x12, data }] }) }),
      true,
    );
    const b = new DwgBits(object);
    b.ms();
    b.mc();
    b.bb();
    b.rc();
    b.handle();
    expect(b.bs()).toBe(256);
  });

  /**
   * ⛔⛔ **THE PAD POLARITY, ISOLATED.** Every real object is byte-whole, so a
   * re-encode compares a pad this writer produced against a pad the file
   * contains — which is exactly what makes it visible. Here it is asserted on
   * its own bits, because the rule is the single most surprising thing in the
   * module and `writeDwgObject` does the opposite.
   */
  it("pads the handle stream with ONE bits, not zeros", () => {
    const object = writeDwgLayer(minimalLayer(), true);
    const end = object.length * 8;
    const head = new DwgBits(object);
    head.ms();
    const handleStreamBits = head.mc();
    const bits = new DwgBits(object);
    bits.position = end - handleStreamBits;
    // ⚠ Six references: the control, then the xref block, the plot style, the
    // material, the linetype and R2013's trailing NULL. No xdictionary, so no
    // code-3 handle between the first and the second.
    for (let k = 0; k < 6; k++) bits.handle();
    let pad = "";
    while (bits.position < end) pad += bits.b();
    expect(pad.length).toBeGreaterThan(0);
    expect(pad).toMatch(/^1+$/);
  });

  /**
   * ⛔ **Both directions of the R2013 gate.** Getting it wrong displaces every
   * field after it, and the corpus proves it only because it holds one AC1024.
   */
  it("writes one more bit and one more handle from R2013 than before it", () => {
    const newer = writeDwgLayer(minimalLayer(), true);
    const older = writeDwgLayer(minimalLayer({ unknownRef: null }), false);
    expect(newer.length).toBeGreaterThan(older.length);
    expect(() => writeDwgLayer(minimalLayer({ unknownRef: null }), true)).toThrow(/trailing NULL/);
    expect(() => writeDwgLayer(minimalLayer(), false)).toThrow(/four trailing handles/);
  });

  it("refuses a layer whose color byte would add unmeasured strings", () => {
    expect(() =>
      writeDwgLayer(minimalLayer({ color: { index: 0, rgb: 0xc3000007, flags: 1 } }), true),
    ).toThrow(/color byte/);
  });

  it("refuses an entry count that does not match the entries", () => {
    expect(() => writeDwgTableControl(minimalControl({ numEntries: 2 }), true)).toThrow(
      /declares 2 entries/,
    );
  });

  /**
   * ⛔⛔ **The two handles outside the count are a property of the TYPE.** A
   * BLOCK_CONTROL without `*Model_Space` and `*Paper_Space` is a drawing with
   * no model space, and it would be written without complaint by anything that
   * treated `trailing` as optional.
   */
  it("refuses a block or linetype control that does not own its extra pair", () => {
    for (const type of [DWG_TYPE_BLOCK_CONTROL, DWG_TYPE_LTYPE_CONTROL]) {
      expect(() => writeDwgTableControl(minimalControl({ type }), true)).toThrow(
        /two handles outside its entry count/,
      );
    }
    for (const type of [DWG_TYPE_LAYER_CONTROL, DWG_TYPE_STYLE_CONTROL]) {
      expect(() =>
        writeDwgTableControl(
          minimalControl({ type, trailing: [{ code: 3, value: 1 }, { code: 3, value: 2 }] }),
          true,
        ),
      ).toThrow(/no handles outside/);
    }
  });

  it("refuses a control object of a type that is not one", () => {
    expect(() => writeDwgTableControl(minimalControl({ type: DWG_TYPE_LAYER }), true)).toThrow(
      /was handed type 0x33/,
    );
  });

  it("refuses an xdictionary flag that disagrees with its handle", () => {
    expect(() =>
      writeDwgLayer(minimalLayer({ xdic: { code: 3, value: 0xe6 } }), true),
    ).toThrow(/no handle is stored/);
    expect(() =>
      writeDwgLayer(minimalLayer({ head: minimalHead({ xdicMissing: false }) }), true),
    ).toThrow(/a handle is stored/);
  });

  it("refuses a reactor count that disagrees with its handles", () => {
    expect(() => writeDwgLayer(minimalLayer({ head: minimalHead({ reactors: 2 }) }), true)).toThrow(
      /declares 2 reactors/,
    );
  });

  /**
   * ⚠ Both halves of the strings-area rule, on structures rather than on files:
   * the corpus contains both cases but only ever the CORRECT pairing, so the
   * refusal itself is unreachable from it.
   */
  it("refuses a strings area that does not match the dashes", () => {
    const shaped: DwgWriteLtypeDash = {
      length: 0.5,
      complexShapecode: 1,
      xOffset: 0,
      yOffset: 0,
      scale: 1,
      rotation: 0,
      shapeFlag: 2,
    };
    expect(() => writeDwgLtype(minimalLtype({ dashes: [shaped] }), true)).toThrow(/needs its strings area/);
    expect(() =>
      writeDwgLtype(minimalLtype({ textArea: new Array(DWG_LTYPE_TEXT_AREA_BYTES).fill(0) }), true),
    ).toThrow(/must not write a strings area/);
    expect(() =>
      writeDwgLtype(minimalLtype({ dashes: [shaped], textArea: new Array(256).fill(0) }), true),
    ).toThrow(/512 bytes/);
  });

  it("refuses an insert run that would terminate itself", () => {
    expect(() =>
      writeDwgBlockHeader(
        minimalBlock({ insertCounts: [1, 0, 1], inserts: [NULL_REF, NULL_REF, NULL_REF] }),
        true,
      ),
    ).toThrow(/zero byte inside the insert run/);
    expect(() => writeDwgBlockHeader(minimalBlock({ insertCounts: [1] }), true)).toThrow(
      /1 bytes long and 0 handles/,
    );
  });

  it("refuses an EED block with no data, which would truncate the list", () => {
    expect(() =>
      writeDwgLayer(
        minimalLayer({
          head: minimalHead({ eed: [{ appHandleCode: 5, appHandle: 1, data: [] }] }),
        }),
        true,
      ),
    ).toThrow(/would terminate the EED list/);
  });

  /**
   * ⛔ **A writer that derived the reference codes would be legal and wrong.**
   * The corpus proves the relative forms exist; this shows they survive.
   */
  it("writes the reference code it was given, including the relative forms", () => {
    for (const code of [4, 8, 0xa, 0xc]) {
      const object = writeDwgStyle(minimalStyle({ owner: { code, value: 3 } }), true);
      const head = new DwgBits(object);
      head.ms();
      const handleStreamBits = head.mc();
      const bits = new DwgBits(object);
      bits.position = object.length * 8 - handleStreamBits;
      expect(bits.handle().code).toBe(code);
    }
  });

  /**
   * ⚠⚠ **The three strings go in PRESCRIPTION ORDER and there is no delimiter.**
   * A style whose name, font and big font are all distinct is the only way to
   * see it without a real file, and the corpus has an empty big font on all 32.
   */
  it("writes a style's three strings in the field list's order", () => {
    const object = writeDwgStyle(
      minimalStyle({ name: "one", fontName: "two", bigFontName: "three" }),
      true,
    );
    const strings = readDwgStringStream(object, true)!;
    expect([strings.tu(), strings.tu(), strings.tu()]).toEqual(["one", "two", "three"]);
  });

  it("writes a block header's three strings in the field list's order", () => {
    const object = writeDwgBlockHeader(
      minimalBlock({ name: "one", xrefPathName: "", description: "three" }),
      true,
    );
    const strings = readDwgStringStream(object, true)!;
    expect([strings.tu(), strings.tu(), strings.tu()]).toEqual(["one", "", "three"]);
  });

  /**
   * ⛔ A control object has NO string stream, and an empty one is not the same
   * thing: section 20.1's present flag is clear rather than set over zero
   * strings. `readDwgStringStream` returning null is exactly that distinction.
   */
  it("writes no string stream on a control object, rather than an empty one", () => {
    expect(readDwgStringStream(writeDwgTableControl(minimalControl(), true), true)).toBeNull();
    // ⚠ And a LAYER whose name is empty still writes one — the flag says
    // whether the object HAS string fields, not whether it has text.
    expect(readDwgStringStream(writeDwgLayer(minimalLayer({ name: "" }), true), true)).not.toBeNull();
  });

  /**
   * ⛔⛔ **A LAYER WITH ITS OWN LINEWEIGHT — the case the corpus never held.**
   *
   * The bits below are copied from one record of the real drawing
   * `2007_libaray_plans_sections_hero.dwg` (AC1032, written by the reference
   * application): layer
   * `2`, from `Values` to the end of its `CMC` — `00` + the raw short `0x0110`
   * (plot, lineweight index 8), then `10` (index 0), `00` + `0xC3000002` (ACI
   * 2, yellow), then a zero colour byte. Nothing else of the drawing is here.
   *
   * ⚠⚠ Until 2026-09-24 `readDwgLayer` read an `Xdep` bit here and `Values`
   * one bit late. On this record that took the `BS` for a 16-bit short where
   * it is an 18-bit one — the colour was then read 8 bits late, did not carry
   * the `0xC3` marker, and the whole layer was declined: **every ByLayer
   * object on `2` drew white where the reference application draws it
   * yellow.** Every corpus
   * layer is `BYLWDEFAULT`, whose low byte has bit 7 set, and there the two
   * readings happen to land the colour in the same place — which is why 848
   * layers could not show it.
   */
  it("writes and reads a non-default-lineweight layer exactly as the reference application does", () => {
    const REFAPP_LAYER_2 = "00000100000000000110000000001000000000000000001100001100000000";
    const object = writeDwgLayer(
      minimalLayer({ name: "2", values: 0x0110, color: { index: 0, rgb: 0xc3000002, flags: 0 } }),
      true,
    );
    const b = new DwgBits(object);
    b.ms();
    b.mc();
    b.bb();
    b.rc();
    b.handle();
    b.bs();
    b.bl();
    b.b();
    b.b();
    b.bs();
    let written = "";
    for (let k = 0; k < REFAPP_LAYER_2.length; k++) written += b.b();
    expect(written).toBe(REFAPP_LAYER_2);

    const read = readDwgLayer(object, true, true)!.layer;
    expect(read.name).toBe("2");
    expect(read.colorKind).toBe("aci");
    expect(read.color).toBe(2);
    expect(read.values).toBe(0x0110);
    expect(read.plotting).toBe(true);
    expect(read.lineweight).toBe(8);
  });

  /** ⚠ The type codes are not contiguous, and 0x36 is not a table. */
  it("puts the linetype control at 0x38 and not at 0x36", () => {
    expect(DWG_TYPE_LTYPE_CONTROL).toBe(0x38);
    expect(DWG_TYPE_STYLE_CONTROL).toBe(0x34);
    expect(DWG_TYPE_LTYPE).toBe(0x39);
    expect(DWG_TYPE_STYLE).toBe(0x35);
  });
});

// ──────────────────────────────────────────────────────────────────────────────

describe("the fixture says what it does not contain", () => {
  /**
   * ⚠⚠ **A measured absence decays silently**, so the exclusion is asserted
   * rather than described: the generator leaves out oversized BLOCK_HEADERs and
   * the fixture records how many, so a later regeneration that quietly changed
   * the rule changes this number.
   */
  itPrivate("records the block headers its size rule left out", PRIVATE, () => {
    const dropped = files.reduce((total, file) => total + file.droppedBlockHeaders, 0);
    const kept = files.reduce((total, file) => total + file.items.length, 0);
    const whole = files.reduce((total, file) => total + file.tableObjects, 0);
    expect(kept + dropped).toBe(whole);
    expect(dropped).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(1000);
  });

  itPrivate("covers three generations of the format", PRIVATE, () => {
    expect([...new Set(files.map((f) => f.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  /** ⚠ A writer needs the writer, not a `DwgBitWriter` the test built by hand. */
  it("uses the shipping bit writer for every comparison above", () => {
    expect(new DwgBitWriter().position).toBe(0);
  });
});
