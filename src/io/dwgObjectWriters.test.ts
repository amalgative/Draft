import { describe, expect, it } from "vitest";
import { DwgBits } from "./convert/dwgBits";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgObjectCrcBytes } from "./convert/dwgObjectCrc";
import { dwgDataStreamEnd, readDwgStringStream } from "./convert/dwg";
import { writeDwgCommon, type DwgWriteCommon, type DwgWriteEed } from "./convert/dwgEntityWriter";
import { dwgBitRun } from "./convert/dwgStringStream";
import type { DwgWriteHandleRef, DwgWriteTableHead } from "./convert/dwgTableObjects";
import {
  DWG_CONTROL_TYPES,
  DWG_OBJECTS_SECTION_PROLOGUE,
  DWG_TYPE_APPID,
  DWG_TYPE_BLOCK,
  DWG_TYPE_DICTIONARY,
  DWG_TYPE_DIMSTYLE_CONTROL,
  DWG_TYPE_ENDBLK,
  DWG_TYPE_PLACEHOLDER,
  dwgAssembleEntity,
  dwgRunFrom,
  writeDwgAppId,
  writeDwgBlockEntity,
  writeDwgControl,
  writeDwgDictionary,
  writeDwgEndBlkEntity,
  writeDwgPlaceholder,
} from "./dwgObjectWriters";
import { describePrivate, extractPath, itPrivate, privateJson } from "../testing/privateFixtures";
const fixture = privateJson("dwg-export-objects-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-export-objects-real.json")];

/**
 * ⛔⛔⛔ **476 REAL DWG OBJECTS, DECODED AND WRITTEN BACK BIT FOR BIT.**
 *
 * | type | objects | files | versions |
 * |---|---|---|---|
 * | DICTIONARY | 166 | 6 | AC1024, AC1027, AC1032 |
 * | APPID | 71 | 6 | 3 |
 * | ACDBPLACEHOLDER | 23 | 6 | 3 |
 * | VIEW / UCS / VPORT / APPID / DIMSTYLE CONTROL | 6 each, 30 | 6 | 3 |
 * | BLOCK and ENDBLK | 48 each, 96 | 6 | 3 |
 * | LINE, through `dwgAssembleEntity` | 90 | 3 | AC1024, AC1032 |
 *
 * ⚠ The counts above are what the fixture carries; `tools/dwgExportObjectsFixture.mjs`
 * records what each drawing HAS beside it, and the first test asserts the two
 * against each other so a shrinking fixture cannot masquerade as a passing one.
 *
 * ## ⚠⚠ WHY A RE-ENCODING ORACLE AND NOT A ROUND TRIP
 *
 * A round trip through a decoder written beside the writer passes for a writer
 * that emits a legal spelling no real file uses — `dwgTableObjects.test.ts`
 * measured that exactly: of 46 mutants, **25 are invisible to reading the result
 * back** and are caught only by comparing against the reference application's
 * bytes. The decoder below is therefore deliberately *verbatim*: it keeps every
 * field the way the file spells it, including the ones nothing in Draft
 * consumes.
 */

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
  seen: Record<string, number>;
  dropped: Record<string, number>;
  prologue: number[];
  firstOffset: number;
  items: FixtureItem[];
  blob: string;
}

const FILES = fixture as unknown as FixtureFile[];

/** ⚠ `atob`, not `Buffer` — this tsconfig has no `@types/node`. */
const blobOf = (f: FixtureFile) => {
  const bin = atob(f.blob);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

const r2010Of = (v: string) => v === "AC1024" || v === "AC1027" || v === "AC1032";
const r2013Of = (v: string) => v === "AC1027" || v === "AC1032";

/** One object's own bytes — without §20.2's two CRC bytes, which follow them. */
function bodyOf(f: FixtureFile, item: FixtureItem): Uint8Array {
  return blobOf(f).subarray(item.at, item.at + item.length);
}

/** The two CRC bytes the reference application wrote after the object. */
function crcOf(f: FixtureFile, item: FixtureItem): Uint8Array {
  return blobOf(f).subarray(item.at + item.length, item.at + item.length + 2);
}

/**
 * §20.2's preamble and §20.1's head, kept VERBATIM.
 *
 * ⚠ Not a second reader and must never be used as one — the shipping reader is
 * `dwg.ts`. What this adds is the fields `readDwgDictionary` and its siblings
 * consume and drop: the EED blocks, the reactor count's `BL` spelling and the
 * R2013 bit. **A writer is the inverse of the reader's TRAVERSAL, not of its
 * return type.**
 */
function decodeHead(
  data: Uint8Array,
  r2010: boolean,
  r2013: boolean,
): { bits: DwgBits; type: number; head: DwgWriteTableHead } {
  const bits = new DwgBits(data);
  bits.ms();
  if (r2010) bits.mc();
  const pair = bits.bb();
  const type = pair === 0 ? bits.rc() : pair === 1 ? bits.rc() + 0x1f0 : bits.rs() & 0xffff;
  const self = bits.handle();
  expect(self.code, "an object's own handle is §2.13 code 0").toBe(0);
  const eed: DwgWriteEed[] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    const app = bits.handle();
    const payload: number[] = [];
    for (let k = 0; k < length; k++) payload.push(bits.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data: payload });
  }
  const reactors = bits.bl();
  const xdicMissing = bits.b() === 1;
  const r2013Bit = r2013 ? bits.b() === 1 : false;
  return { bits, type, head: { handle: self.value, eed, reactors, xdicMissing, r2013Bit } };
}

/** The handle stream, positioned at its first reference. */
function handleStream(data: Uint8Array, r2010: boolean): DwgBits {
  const end = dwgDataStreamEnd(data, r2010);
  expect(end, "the object's own header did not parse").not.toBeNull();
  const bits = new DwgBits(data);
  // ⚠ `end` is §20.1's string-stream present bit; the handles start after it.
  bits.position = end! + 1;
  return bits;
}

function leadingRefs(bits: DwgBits, head: DwgWriteTableHead) {
  const owner = bits.handle();
  const reactorRefs: DwgWriteHandleRef[] = [];
  for (let k = 0; k < head.reactors; k++) reactorRefs.push(bits.handle());
  const xdic = head.xdicMissing ? null : bits.handle();
  return { owner, reactorRefs, xdic };
}

/** Every item of every file, flattened, so a sweep is one loop. */
function* every(kind: string): Generator<{ f: FixtureFile; item: FixtureItem }> {
  for (const f of FILES) for (const item of f.items) if (item.kind === kind) yield { f, item };
}

const countOf = (kind: string) => [...every(kind)].length;

describePrivate("⚠ the fixture is real, and says what it left out", PRIVATE, () => {
  it("⚠⚠ vacuity — six drawings, three versions, and every type present", () => {
    expect(FILES.length).toBe(6);
    expect(new Set(FILES.map((f) => f.version))).toEqual(new Set(["AC1024", "AC1027", "AC1032"]));
    for (const kind of [
      "DICTIONARY",
      "APPID",
      "PLACEHOLDER",
      "VIEW_CONTROL",
      "UCS_CONTROL",
      "VPORT_CONTROL",
      "APPID_CONTROL",
      "DIMSTYLE_CONTROL",
      "BLOCK",
      "ENDBLK",
      "LINE",
    ]) {
      expect(countOf(kind), `no ${kind} in the fixture`).toBeGreaterThan(0);
    }
  });

  /**
   * ⛔ **A SHRINKING FIXTURE MUST NOT LOOK LIKE A PASSING ONE.** The generator
   * writes what each drawing HAS beside what it carried, so the arithmetic is
   * checkable from inside the test rather than from the generator's console.
   */
  it("⛔ what is carried plus what was dropped is what each drawing has", () => {
    for (const f of FILES) {
      for (const [kind, total] of Object.entries(f.seen)) {
        const carried = f.items.filter((i) => i.kind === kind).length;
        expect(carried + (f.dropped[kind] ?? 0), `${f.file} ${kind}`).toBe(total);
      }
    }
  });

  /**
   * ⚠⚠ **`ca 0d 00 00`, 6 of 6 here and 21 of 21 across the whole corpus**, and
   * the first object starts at byte 4 in every one. Nothing in the document
   * names these four bytes. `DWG_OBJECTS_SECTION_PROLOGUE` is what `exportDwg`
   * writes, and this is the only thing that says it is right.
   */
  it("⚠⚠ the objects section's four-byte prologue is the same in every drawing", () => {
    for (const f of FILES) {
      expect(f.prologue, f.file).toEqual([...DWG_OBJECTS_SECTION_PROLOGUE]);
      expect(f.firstOffset, `${f.file}'s first object`).toBe(4);
    }
  });

  it("⚠ the stored CRC is the CRC of the object, on every one of them", () => {
    let checked = 0;
    for (const f of FILES) {
      for (const item of f.items) {
        expect(hex(dwgObjectCrcBytes(bodyOf(f, item))), `${f.file} 0x${item.handle.toString(16)}`).toBe(
          hex(crcOf(f, item)),
        );
        checked++;
      }
    }
    expect(checked).toBe(476);
  });
});

describe("⛔⛔ the five control objects re-encode to the reference application's own bytes", () => {
  const KINDS = [
    ["VIEW_CONTROL", 0x3c],
    ["UCS_CONTROL", 0x3e],
    ["VPORT_CONTROL", 0x40],
    ["APPID_CONTROL", 0x42],
    ["DIMSTYLE_CONTROL", DWG_TYPE_DIMSTYLE_CONTROL],
  ] as const;

  for (const [kind, type] of KINDS) {
    itPrivate(`${kind} — every one in the corpus, whole`, PRIVATE, () => {
      let checked = 0;
      for (const { f, item } of every(kind)) {
        const r2010 = r2010Of(f.version);
        const r2013 = r2013Of(f.version);
        const data = bodyOf(f, item);
        const { bits, type: read, head } = decodeHead(data, r2010, r2013);
        expect(read, `${f.file} 0x${item.handle.toString(16)}`).toBe(type);
        const numEntries = bits.bl();
        // ⛔ DIMSTYLE CONTROL alone carries an `RC` here — see `moreHandles`.
        const moreCount = type === DWG_TYPE_DIMSTYLE_CONTROL ? bits.rc() : 0;
        const hs = handleStream(data, r2010);
        const lead = leadingRefs(hs, head);
        const entries: DwgWriteHandleRef[] = [];
        for (let k = 0; k < numEntries; k++) entries.push(hs.handle());
        const moreHandles: DwgWriteHandleRef[] = [];
        for (let k = 0; k < moreCount; k++) moreHandles.push(hs.handle());
        const out = writeDwgControl(
          { head, type, numEntries, entries, moreHandles, ...lead },
          r2013,
        );
        expect(hex(out), `${f.file} 0x${item.handle.toString(16)}`).toBe(hex(data));
        checked++;
      }
      expect(checked, "the sweep found nothing to check").toBe(6);
    });
  }

  /**
   * ⛔⛔ **THE `RC` AFTER `Numentries` IS NOT IN §20.4.67 AND IS IN EVERY FILE.**
   * The paragraph gives DIMSTYLE CONTROL the same three lines as APPID CONTROL.
   * Measured: the count is **4 in four drawings and 1 in the fifth**, so it is
   * neither absent nor constant — which is why it is carried and not defaulted.
   */
  itPrivate("⛔⛔ DIMSTYLE CONTROL's undocumented trailing handles are real and vary", PRIVATE, () => {
    const counts: number[] = [];
    for (const { f, item } of every("DIMSTYLE_CONTROL")) {
      const data = bodyOf(f, item);
      const { bits } = decodeHead(data, r2010Of(f.version), r2013Of(f.version));
      bits.bl();
      counts.push(bits.rc());
    }
    expect(counts.length).toBe(6);
    expect(counts.every((n) => n > 0), "a drawing with none would settle the empty case").toBe(true);
    // ⛔⛔ `STL RECT TUBE.dwg` is in the fixture for exactly this: 20 of the 21
    // drawings in the corpus write 4 and it writes 1. **A writer that hardcoded
    // 4 passes every other check here**, which is why the variation is
    // committed rather than described.
    expect(counts.filter((n) => n === 1).length, "the outlier is not in the fixture").toBe(1);
    expect(new Set(counts).size, "the count is not constant across the corpus").toBeGreaterThan(1);
  });

  it("⛔ refuses a type that is not a symbol table control", () => {
    const head: DwgWriteTableHead = {
      handle: 1,
      eed: [],
      reactors: 0,
      xdicMissing: true,
      r2013Bit: false,
    };
    const base = {
      head,
      owner: { code: 4, value: 0 },
      reactorRefs: [],
      xdic: null,
      numEntries: 0,
      entries: [],
    };
    expect(() => writeDwgControl({ ...base, type: 0x33 }, true)).toThrow(/not a symbol table/);
    // ⛔ The two that DO have handles outside their entry count belong to
    // `writeDwgTableControl`, which carries them. Refused rather than written
    // short — a BLOCK CONTROL missing its two spaces is a drawing with no
    // model space that still parses.
    expect(() => writeDwgControl({ ...base, type: 0x30 }, true)).toThrow(/writeDwgTableControl/);
    expect(() => writeDwgControl({ ...base, type: 0x38 }, true)).toThrow(/writeDwgTableControl/);
  });

  it("⛔ refuses trailing handles on a table that has none", () => {
    expect(() =>
      writeDwgControl(
        {
          head: { handle: 1, eed: [], reactors: 0, xdicMissing: true, r2013Bit: false },
          owner: { code: 4, value: 0 },
          reactorRefs: [],
          xdic: null,
          type: 0x3c,
          numEntries: 0,
          entries: [],
          moreHandles: [{ code: 5, value: 9 }],
        },
        true,
      ),
    ).toThrow(/only DIMSTYLE CONTROL/);
  });

  it("⚠ every control type is one of the nine, and no more", () => {
    expect([...DWG_CONTROL_TYPES].sort((a, b) => a - b)).toEqual([
      0x30, 0x32, 0x34, 0x38, 0x3c, 0x3e, 0x40, 0x42, 0x44,
    ]);
  });
});

describePrivate("⛔⛔ APPID re-encodes to the reference application's own bytes", PRIVATE, () => {
  it("every APPID in the fixture, whole", () => {
    let checked = 0;
    for (const { f, item } of every("APPID")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const { bits, type, head } = decodeHead(data, r2010, r2013);
      expect(type).toBe(DWG_TYPE_APPID);
      const xrefIndexRaw = bits.bs();
      const unknownRc = bits.rc();
      const name = readDwgStringStream(data, r2010)!.tu();
      const hs = handleStream(data, r2010);
      const lead = leadingRefs(hs, head);
      const xrefBlock = hs.handle();
      const out = writeDwgAppId({ head, name, xrefIndexRaw, unknownRc, xrefBlock, ...lead }, r2013);
      expect(hex(out), `${f.file} ${name}`).toBe(hex(data));
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  /**
   * ⛔⛔ **§20.4.66's FIELD LIST IS TWO BITS WIDER THAN EVERY FILE.** The
   * paragraph names a `64-flag B` and an `Xdep B` around the `BS`, for twelve
   * bits. Every APPID measured carries **ten**, and the ten are `1000000000`.
   * This asserts the WIDTH, which is the thing that displaces the string stream
   * — not the split, which a corpus of zeros cannot decide.
   */
  it("⛔⛔ the field between the head and the string stream is TEN bits, always", () => {
    const widths = new Set<number>();
    const patterns = new Set<string>();
    for (const { f, item } of every("APPID")) {
      const r2010 = r2010Of(f.version);
      const data = bodyOf(f, item);
      const { bits } = decodeHead(data, r2010, r2013Of(f.version));
      const from = bits.position;
      const to = dwgDataStreamEnd(data, r2010)!;
      const name = readDwgStringStream(data, r2010)!.tu();
      // The string stream is the name's `BS` code, its code units, and §20.1's
      // 16-bit size; what is left before it is the record's own field.
      const bsBits = name.length === 0 ? 2 : name.length < 0x100 ? 10 : 18;
      const own = to - from - (bsBits + name.length * 16 + 16);
      widths.add(own);
      let pattern = "";
      for (let k = from; k < from + own; k++) {
        pattern += (data[k >> 3]! >> (7 - (k & 7))) & 1;
      }
      patterns.add(pattern);
    }
    expect([...widths]).toEqual([10]);
    expect([...patterns]).toEqual(["1000000000"]);
  });
});

describePrivate("⛔⛔ DICTIONARY re-encodes to the reference application's own bytes", PRIVATE, () => {
  it("every dictionary in the fixture, names and handles alike", () => {
    let checked = 0;
    let withEntries = 0;
    let empty = 0;
    for (const { f, item } of every("DICTIONARY")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const { bits, type, head } = decodeHead(data, r2010, r2013);
      expect(type).toBe(DWG_TYPE_DICTIONARY);
      const count = bits.bl();
      const cloning = bits.bs();
      const hardOwner = bits.rc();
      const names: string[] = [];
      if (count > 0) {
        const strings = readDwgStringStream(data, r2010)!;
        for (let k = 0; k < count; k++) names.push(strings.tu());
      }
      const hs = handleStream(data, r2010);
      const lead = leadingRefs(hs, head);
      const entries = names.map((name) => ({ name, ref: hs.handle() }));
      const out = writeDwgDictionary({ head, cloning, hardOwner, entries, ...lead }, r2013);
      expect(hex(out), `${f.file} 0x${item.handle.toString(16)}`).toBe(hex(data));
      if (count === 0) empty++;
      else withEntries++;
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    // ⚠⚠ **An EMPTY dictionary has NO string stream and a non-empty one does**,
    // which is one present bit apart. Both arms must be exercised or the rule is
    // asserted by nothing.
    expect(empty, "no empty dictionary in the fixture").toBeGreaterThan(0);
    expect(withEntries, "no populated dictionary in the fixture").toBeGreaterThan(0);
  });
});

describePrivate("⛔ ACDBPLACEHOLDER re-encodes to the reference application's own bytes", PRIVATE, () => {
  it("every one in the fixture — head and references, nothing between", () => {
    let checked = 0;
    for (const { f, item } of every("PLACEHOLDER")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const { type, head } = decodeHead(data, r2010, r2013);
      expect(type).toBe(DWG_TYPE_PLACEHOLDER);
      const hs = handleStream(data, r2010);
      const out = writeDwgPlaceholder({ head, ...leadingRefs(hs, head) }, r2013);
      expect(hex(out), `${f.file} 0x${item.handle.toString(16)}`).toBe(hex(data));
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
});

/**
 * ⛔⛔ **THE ENTITY FRAME — the two numbers `DwgWritePreamble` says it cannot
 * compute.** `writeDwgLine` and its nine siblings take the object's size and the
 * handle stream's width as INPUTS, because the writer that could compute them
 * *"does not exist yet"*. `dwgAssembleEntity` is that writer, and this is what
 * says it is right: real BLOCK, ENDBLK and LINE objects, re-framed from their
 * own dissected parts, compared against the reference application's bytes.
 */
describePrivate("⛔⛔ the entity frame reproduces real objects, MS, MC and pad included", PRIVATE, () => {
  /** §20.4.1's common entity data, verbatim — the fields the reader drops too. */
  function decodeCommon(b: DwgBits, r2010: boolean, r2013: boolean): DwgWriteCommon {
    const sizeBytes = b.ms();
    const handleStreamBits = r2010 ? b.mc() : 0;
    const pair = b.bb();
    const type = pair === 0 ? b.rc() : pair === 1 ? b.rc() + 0x1f0 : b.rs() & 0xffff;
    const self = b.handle();
    const eed: DwgWriteEed[] = [];
    for (let length = b.bs(); length !== 0; length = b.bs()) {
      const app = b.handle();
      const payload: number[] = [];
      for (let k = 0; k < length; k++) payload.push(b.rc());
      eed.push({ appHandleCode: app.code, appHandle: app.value, data: payload });
    }
    let graphics: number[] | null = null;
    if (b.b() === 1) {
      const length = r2010 ? b.bll() : b.rl();
      graphics = [];
      for (let k = 0; k < length; k++) graphics.push(b.rc());
    }
    const entmode = b.bb();
    const reactors = b.bl();
    const xdicMissing = b.b() === 1;
    const hasDsBinaryData = r2013 ? b.b() === 1 : false;
    const color = b.enc();
    const ltypeScale = b.bd();
    const ltypeFlags = b.bb();
    const plotstyleFlags = b.bb();
    let materialFlags = 0;
    let shadowFlags = 0;
    let visualStyles: [boolean, boolean, boolean] = [false, false, false];
    if (r2010) {
      materialFlags = b.bb();
      shadowFlags = b.rc();
      visualStyles = [b.b() === 1, b.b() === 1, b.b() === 1];
    }
    const invisibleRaw = b.bs();
    const lineweight = b.rc();
    return {
      preamble: { sizeBytes, handleStreamBits },
      type,
      handle: self.value,
      eed,
      graphics,
      entmode,
      reactors,
      xdicMissing,
      hasDsBinaryData,
      color: {
        index: color.index,
        rgb: color.rgb,
        transparency: color.transparency,
        book: color.book,
      },
      ltypeScale,
      ltypeFlags,
      plotstyleFlags,
      materialFlags,
      shadowFlags,
      visualStyles,
      invisibleRaw,
      lineweight,
    };
  }

  /**
   * The handle stream AND the pad, verbatim.
   *
   * ⚠⚠ **The pad is part of what is being tested.** `writeDwgObject` pads with
   * zeros; measured over three drawings, **22,323 of 22,928** real entities with
   * a pad have one that is all ONES. Taking the bits as they are and comparing
   * the whole object is what makes the difference visible.
   */
  function tailRun(data: Uint8Array, r2010: boolean) {
    const end = dwgDataStreamEnd(data, r2010)!;
    const w = new DwgBitWriter();
    for (let k = end + 1; k < data.length * 8; k++) {
      w.b((data[k >> 3]! >> (7 - (k & 7))) & 1);
    }
    return dwgBitRun(w);
  }

  it("⛔⛔ every BLOCK, whole — the one entity whose only field is its name", () => {
    let checked = 0;
    for (const { f, item } of every("BLOCK")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const common = decodeCommon(new DwgBits(data), r2010, r2013);
      expect(common.type).toBe(DWG_TYPE_BLOCK);
      const name = readDwgStringStream(data, r2010)!.tu();
      const out = writeDwgBlockEntity(
        (w, preamble) => writeDwgCommon(w, { ...common, preamble }, r2010, r2013),
        name,
        tailRun(data, r2010),
      );
      expect(hex(out), `${f.file} ${name}`).toBe(hex(data));
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  it("⛔⛔ every ENDBLK, whole — the entity with no fields at all", () => {
    let checked = 0;
    for (const { f, item } of every("ENDBLK")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const common = decodeCommon(new DwgBits(data), r2010, r2013);
      expect(common.type).toBe(DWG_TYPE_ENDBLK);
      const out = writeDwgEndBlkEntity(
        (w, preamble) => writeDwgCommon(w, { ...common, preamble }, r2010, r2013),
        tailRun(data, r2010),
      );
      expect(hex(out), `${f.file} 0x${item.handle.toString(16)}`).toBe(hex(data));
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  /**
   * ⚠⚠ **A LINE IS HERE FOR ITS FRAME, NOT ITS GEOMETRY.** `dwgEntityWriter.test.ts`
   * already re-encodes thousands of LINE RECORDS against real bytes; what it
   * cannot check is the `MS`, the `MC` and the pad, because it is handed
   * the reference application's own values for the first two. This computes
   * all three.
   */
  it("⛔⛔ every LINE, whole — the size, the handle-stream width and the pad", () => {
    let checked = 0;
    for (const { f, item } of every("LINE")) {
      const r2010 = r2010Of(f.version);
      const r2013 = r2013Of(f.version);
      const data = bodyOf(f, item);
      const bits = new DwgBits(data);
      const common = decodeCommon(bits, r2010, r2013);
      const zerosZ = bits.b() === 1;
      const sx = bits.rd();
      const ex = bits.dd(sx);
      const sy = bits.rd();
      const ey = bits.dd(sy);
      const sz = zerosZ ? 0 : bits.rd();
      const ez = zerosZ ? 0 : bits.dd(sz);
      const thickness = bits.bt();
      const extrusion = bits.be();
      // ⚠ Landing exactly on §20.1's string-stream bit is the completeness
      // check: a traversal that consumed one field too few finishes early.
      expect(bits.position, `${f.file} 0x${item.handle.toString(16)} did not consume every field`).toBe(
        dwgDataStreamEnd(data, r2010),
      );
      const out = dwgAssembleEntity(
        common.type,
        (w, preamble) =>
          // ⚠ `writeDwgCommon` plus the record's own fields, which is what
          // `writeDwgLine` is — inlined here so the frame is what is under test
          // and not the LINE writer, which has its own file.
          {
            writeDwgCommon(w, { ...common, preamble }, r2010, r2013);
            w.b(zerosZ ? 1 : 0);
            w.rd(sx);
            w.dd(ex, sx);
            w.rd(sy);
            w.dd(ey, sy);
            if (!zerosZ) {
              w.rd(sz);
              w.dd(ez, sz);
            }
            w.bt(thickness);
            w.be(extrusion);
          },
        [],
        tailRun(data, r2010),
      );
      expect(hex(out), `${f.file} 0x${item.handle.toString(16)}`).toBe(hex(data));
      checked++;
    }
    expect(checked).toBeGreaterThan(80);
  });

  it("⚠ the run extractor refuses a start past the end of its run", () => {
    const w = new DwgBitWriter();
    w.rc(0xa5);
    // ⚠ Starting AT the end is a legal empty run; one past it is not.
    expect(dwgRunFrom(dwgBitRun(w), 8).bits).toBe(0);
    expect(dwgRunFrom(dwgBitRun(w), 3).bits).toBe(5);
    expect(() => dwgRunFrom(dwgBitRun(w), 9)).toThrow(/has no bit/);
    expect(() => dwgRunFrom(dwgBitRun(w), -1)).toThrow(/has no bit/);
  });
});
