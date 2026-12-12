import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  readDwgBlockHeader,
  readDwgCommonEntity,
  readDwgInsert,
  readDwgLwPolyline,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgStringStream,
  readDwgSystemHeader,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { dwgSampleBytes } from "./__fixtures__/dwgSample";

/**
 * ⛔⛔⛔ **THE REFERENCE APPLICATION'S OWN BYTES FOR DRAFT'S FIRST BLOCK** — the
 * second re-save oracle, and the first for anything a block is made of.
 *
 * `fixtures/dwg/refapp-resaved-blocks-AC1032.dwg` is
 * `samples/draft-written-AC1032.dwg` as written at `5a67f152` — the first
 * sample with a block in it — opened in the reference application's 2027
 * release on 2026-09-23, AUDITed (*"Total errors found 0 fixed 0"*, one
 * block audited), and written back with `SAVEAS` as AC1032. See
 * `fixtures/dwg/PROVENANCE.md`. Every handle Draft wrote survived, so each
 * record can be put beside the reference application's re-encoding of it.
 *
 * ## ⚠⚠ WHAT THIS PROVES, AND THE CHAIN IT RESTS ON
 *
 * ⛔⛔ **The comparison is against the drawing the reference application SAW,
 * written by today's `exportDwg`** — `dwgSampleBytes({ curves: false })`: the
 * sample drawing without the ellipse, spline and hatches added after this
 * re-save. Those five come after the two references in model space, and a
 * definition is written after model space, so in the COMMITTED sample `MARK`'s
 * seven records sit at 71–77 where the reference application saved them at
 * 54–60 (59–65 from the curves, ten more from the room tag's two references,
 * six ATTRIBs and two SEQENDs, and two more from the two DIMENSIONs, all added
 * 2026-09-23) — and a BLOCK_HEADER's owned list, an INSERT's header reference
 * and every record's own handle are absolute numbers, so no renumbered record
 * can be byte-identical to the reference application's.
 *
 * ⚠ Built from the SAME `dwgSampleDrawing` the committed sample is — one
 * definition, in `__fixtures__/dwgSample.ts`, so this cannot drift into a
 * drawing of its own (the hazard `dwgRefappResave.test.ts` names). And the
 * last block below holds the committed sample's `MARK` to this one record by
 * record, handle numbers mapped, so the chain *writer = sample = reference
 * application* still closes.
 *
 * ⚠ **A re-save is the reference application re-ENCODING what it READ**, so
 * identity says it spells a value the way Draft does; it does not by itself say
 * it understood it. The understanding half is a `LIST` of both references
 * and a look at where their grips sit — recorded in `docs/formats/DWG_ACCEPTANCE.md`. The
 * two are different measurements of the same thing.
 *
 * ## What the comparison found, 2026-09-23
 *
 * | record | handle | result |
 * |---|---|---|
 * | BLOCK CONTROL | 1 | **byte-identical**, CRC included — `MARK` counted, soft owner |
 * | `MARK`'s BLOCK_HEADER | 54 | **byte-identical** — base point, flags, owned list, insert list |
 * | `MARK`'s BLOCK, ENDBLK | 55, 60 | **byte-identical** — entmode 0, relative owners |
 * | `MARK`'s square, diagonal, circle, TEXT | 56–59 | **byte-identical** |
 * | both INSERTs | 52, 53 | **byte-identical** — scale codes `11` and `10`, rotation, header reference |
 * | `*Model_Space`, `*Paper_Space` BLOCK_HEADERs | 31, 35 | ⚠ the reference application NORMALISED: every data field identical; the LAYOUT reference Draft writes null now names a LAYOUT it created (141, 142) |
 * | the spaces' BLOCK and ENDBLK | 32, 33, 36, 37 | ⛔ **differed — a Draft spelling the reference application rewrote**: entmode 0 plus an owner, where it writes 2 (model) and 1 (paper) and no owner. **Fixed**; byte-identical since |
 */

const ORACLE = "fixtures/dwg/refapp-resaved-blocks-AC1032.dwg";
const SAMPLE = "samples/draft-written-AC1032.dwg";

interface Obj {
  type: number;
  /** The object's own bytes — preamble to the end of its handle stream. */
  data: Uint8Array;
  /** The same, with §20.2's two CRC bytes after it. */
  withCrc: Uint8Array;
}

/** Every object in a file, by handle. The walk `dwgRefappResave.test.ts` makes. */
function objectsOf(bytes: Uint8Array): Map<number, Obj> {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  const grab = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const objects = grab("AcDb:AcDbObjects");
  const out = new Map<number, Obj>();
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    const size = Math.floor((p.dataAt - 10) / 8) + p.size;
    out.set(row.handle, {
      type: p.type,
      data: objects.subarray(row.offset, row.offset + size),
      withCrc: objects.subarray(row.offset, row.offset + size + 2),
    });
  }
  return out;
}

/** Every reference in an object's handle stream, as `code:value`. */
function refsOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  const handleStreamBits = head.mc();
  const end = head.position + size * 8;
  const bits = new DwgBits(data);
  bits.position = end - handleStreamBits;
  const out: string[] = [];
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  return out;
}

/**
 * A BLOCK_HEADER's data-stream fields after the preamble — the ones
 * `readDwgBlockHeader` does not return included — so two headers of different
 * LENGTH can still be compared field by field.
 */
function headerFields(data: Uint8Array) {
  const b = new DwgBits(data);
  b.ms();
  b.mc();
  b.bb();
  b.rc();
  const fields = {
    handle: b.handle().value,
    eed: b.bs(),
    reactors: b.bl(),
    xdicMissing: b.b(),
    r2013: b.b(),
    xrefIndexRaw: b.bs(),
    anonymous: b.b(),
    hasAttributes: b.b(),
    isXref: b.b(),
    overlaid: b.b(),
    loaded: b.b(),
    owned: b.bl(),
    base: b.bd3(),
    counts: [] as number[],
    preview: 0,
    insertUnits: 0,
    explodable: 0,
    scaling: 0,
  };
  for (let c = b.rc(); c !== 0; c = b.rc()) fields.counts.push(c);
  fields.preview = b.bl();
  fields.insertUnits = b.bs();
  fields.explodable = b.b();
  fields.scaling = b.rc();
  return { fields, name: readDwgStringStream(data, true)!.tu() };
}

const hex = (a: Uint8Array): string => [...a].map((b) => b.toString(16).padStart(2, "0")).join("");

const oracleBytes = new Uint8Array(readFileSync(ORACLE));
const oracle = objectsOf(oracleBytes);
/** The committed sample — for the four space records, whose handles did not move. */
const sample = objectsOf(new Uint8Array(readFileSync(SAMPLE)));
/** The drawing the reference application re-saved, written by today's writer — see the header. */
const blockEra = objectsOf(dwgSampleBytes({ curves: false }));

describe("⚠ the fixture is the file its provenance names", () => {
  /*
   * ⚠ Re-pinned 2026-10-18 (was `8beaa7ad…` as received): the saving account's
   * name was replaced by `user` at the same length and every covering checksum
   * redone — fixtures/dwg/PROVENANCE.md, "The AC1032 saves, anonymised". The
   * objects compared here did not change; Draft imports the file identically.
   */
  it("⛔ sha256 99c1598f…, AC1032, 20,112 bytes", async () => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", oracleBytes));
    expect(hex(digest)).toBe("99c1598fef96eac4ffa238857e4523eb51065cc95b5e4f28e452aae4e795a082");
    expect(new TextDecoder().decode(oracleBytes.subarray(0, 6))).toBe("AC1032");
    expect(oracleBytes.length).toBe(20_112);
  });

  /**
   * ⚠ Vacuity: every handle compared below must exist in BOTH files with the
   * same type, or a comparison of `undefined` to `undefined` would pass.
   */
  it("⚠ the reference application kept every handle this file compares, with its type", () => {
    const want: [number, number][] = [
      [1, 0x30], [31, 0x31], [32, 0x04], [33, 0x05], [35, 0x31], [36, 0x04], [37, 0x05],
      [52, 0x07], [53, 0x07], [54, 0x31], [55, 0x04], [56, 0x4d], [57, 0x13], [58, 0x12], [59, 0x01], [60, 0x05],
    ];
    for (const [handle, type] of want) {
      expect(blockEra.get(handle)?.type, `Draft ${handle}`).toBe(type);
      expect(oracle.get(handle)?.type, `reference application ${handle}`).toBe(type);
    }
  });
});

describe("⛔⛔⛔ the block — Draft's records ARE the reference application's records", () => {
  /**
   * ⛔⛔ **Every record the block writer produces, byte for byte, CRC included.**
   * The INSERT framing had 557 real records behind it and the BLOCK_HEADER 231;
   * the WIRING between them — owned list, insert list, owners, control count —
   * had only Draft's reader. The reference application re-encoded all of it
   * unchanged.
   */
  for (const [handle, what] of [
    [1, "the BLOCK CONTROL, counting MARK"],
    [52, "the INSERT at (80, 10), scale code 11"],
    [53, "the INSERT at (90, 30), rotated 45° at scale 2, code 10"],
    [54, "MARK's BLOCK_HEADER"],
    [55, "MARK's BLOCK"],
    [56, "the square (LWPOLYLINE)"],
    [57, "the diagonal (LINE)"],
    [58, "the circle"],
    [59, "the TEXT M"],
    [60, "MARK's ENDBLK"],
  ] as const) {
    it(`⛔⛔ ${what} (handle ${handle}) is byte-identical, CRC included`, () => {
      expect(hex(blockEra.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
    });
  }

  /**
   * ⚠ Non-vacuity for the identity above: the reference application's bytes,
   * read, are the block the sample says it holds — so "identical" is identical
   * to the right thing.
   */
  it("⚠ the reference application's MARK: base point (1, 1), four contents, two INSERTs", () => {
    const { header } = readDwgBlockHeader(oracle.get(54)!.data, true, true)!;
    expect([header.name, header.basePoint, header.anonymous, header.hasAttributes, header.isXref]).toEqual([
      "MARK", [1, 1, 0], false, false, false,
    ]);
    expect(refsOf(oracle.get(54)!.data)).toEqual([
      "4:1", "5:0", "3:55", "3:56", "3:57", "3:58", "3:59", "3:60", "4:52", "4:53", "5:0",
    ]);
    const { fields } = headerFields(oracle.get(54)!.data);
    expect([fields.owned, fields.counts, fields.explodable, fields.scaling]).toEqual([4, [1, 1], 1, 0]);
  });
});

/**
 * ⛔⛔ **STEP 5 OF THE CHECKLIST, answered from the reference application's
 * bytes.** A screenshot could not show whether each reference is centred
 * on its insertion point; the grips could — the insert point was on centre, both
 * references — and this is the same question answered by arithmetic on what the
 * reference application saved.
 *
 * ⚠ The transform is §20.4.9's, written out here rather than borrowed from
 * `refMatrix`, so a defect there cannot make this agree: world = insertion +
 * R(rotation) · S(scale) · (p − base).
 */
describe("⛔⛔ step 5 — each reference is centred on its insertion point", () => {
  const base = readDwgBlockHeader(oracle.get(54)!.data, true, true)!.header.basePoint;
  const square = readDwgLwPolyline(oracle.get(56)!.data, true, true)!.polyline.points;
  const circle = readDwgSimpleEntity(oracle.get(58)!.data, true, true)!.entity;

  it("⚠ MARK's contents are centred on its base point in the definition's own coordinates", () => {
    expect(base).toEqual([1, 1, 0]);
    expect(square).toEqual([[0, 0], [2, 0], [2, 2], [0, 2]]);
    expect(circle.point).toEqual([1, 1, 0]);
    expect(circle.radius).toBe(0.5);
  });

  for (const handle of [52, 53]) {
    it(`⛔⛔ INSERT ${handle}: the square's centre and the circle's centre land on the insertion point`, () => {
      const { insertion, scale, rotation } = readDwgInsert(oracle.get(handle)!.data, true, true)!.insert;
      const place = ([x, y]: readonly [number, number]): [number, number] => {
        const sx = (x - base[0]) * scale[0];
        const sy = (y - base[1]) * scale[1];
        return [
          insertion[0] + sx * Math.cos(rotation) - sy * Math.sin(rotation),
          insertion[1] + sx * Math.sin(rotation) + sy * Math.cos(rotation),
        ];
      };
      const corners = square.map(place);
      const cx = corners.reduce((n, [x]) => n + x, 0) / 4;
      const cy = corners.reduce((n, [, y]) => n + y, 0) / 4;
      expect(cx).toBeCloseTo(insertion[0], 12);
      expect(cy).toBeCloseTo(insertion[1], 12);
      expect(place([circle.point[0], circle.point[1]])).toEqual([insertion[0], insertion[1]]);
    });
  }

  it("⚠ the rotated one's corners are the diamond the checklist names", () => {
    const { insertion, scale, rotation } = readDwgInsert(oracle.get(53)!.data, true, true)!.insert;
    expect([insertion, scale, rotation]).toEqual([[90, 30, 0], [2, 2, 2], Math.PI / 4]);
    const r = 2 * Math.SQRT2;
    const corners = square.map(([x, y]) => {
      const sx = (x - base[0]) * 2;
      const sy = (y - base[1]) * 2;
      return [90 + sx * Math.SQRT1_2 - sy * Math.SQRT1_2, 30 + sx * Math.SQRT1_2 + sy * Math.SQRT1_2];
    });
    const expected = [[90, 30 - r], [90 + r, 30], [90, 30 + r], [90 - r, 30]];
    corners.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(expected[i]![0]!, 12);
      expect(y).toBeCloseTo(expected[i]![1]!, 12);
    });
  });
});

/**
 * ⛔⛔ **THE SPACES' BLOCK AND ENDBLK — the question `docs/formats/DWG_WRITER_GAPS.md` §4.8
 * left open, answered.** The corpus writes `*Model_Space`'s with entmode 2 and
 * the active `*Paper_Space`'s with entmode 1, no owner, 21 of 21 drawings each;
 * Draft wrote entmode 0 and an absolute owner. The reference application
 * accepted Draft's form and **rewrote it into the corpus's** — so Draft now
 * writes it that way, and the four records are byte-identical.
 */
describe("⛔⛔ the spaces' BLOCK and ENDBLK — entmode 2 and 1, no owner, as the reference application writes them", () => {
  for (const [handle, entmode, what] of [
    [32, 2, "*Model_Space's BLOCK"],
    [33, 2, "*Model_Space's ENDBLK"],
    [36, 1, "*Paper_Space's BLOCK"],
    [37, 1, "*Paper_Space's ENDBLK"],
  ] as const) {
    it(`⛔⛔ ${what} (handle ${handle}): entmode ${entmode}, only layer 0 in its handle stream, and Draft's is identical`, () => {
      const common = readDwgCommonEntity(new DwgBits(oracle.get(handle)!.data), true, true)!;
      expect(common.refs.entmode).toBe(entmode);
      expect(refsOf(oracle.get(handle)!.data)).toEqual(["5:16"]);
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
    });
  }
});

/**
 * ⚠⚠ **NORMALISATION, NOT A DEFECT — and pinned so it stays told apart.** The
 * two spaces' BLOCK_HEADERs are one byte longer in the reference application's
 * file, and the only reason is §20.4.52's trailing LAYOUT reference: Draft
 * writes it null because it writes no LAYOUT (`omitted: "layouts"`), and the
 * reference application created one for each space (141 and 142, type 0x52) and
 * pointed the headers at them. Every data field and every other reference is
 * the same.
 */
describe("⚠⚠ the spaces' BLOCK_HEADERs — identical but for the LAYOUT the reference application adds", () => {
  for (const [handle, layout] of [
    [31, 141],
    [35, 142],
  ] as const) {
    it(`⚠ handle ${handle}: every field the same; the last reference null in Draft, LAYOUT ${layout} in the reference application`, () => {
      expect(headerFields(blockEra.get(handle)!.data)).toEqual(headerFields(oracle.get(handle)!.data));
      const ours = refsOf(blockEra.get(handle)!.data);
      const theirs = refsOf(oracle.get(handle)!.data);
      expect(ours.slice(0, -1)).toEqual(theirs.slice(0, -1));
      expect(ours[ours.length - 1]).toBe("5:0");
      expect(theirs[theirs.length - 1]).toBe(`5:${layout}`);
      expect(oracle.get(layout)!.type, "a LAYOUT").toBe(0x52);
      expect(blockEra.has(layout), "Draft writes no LAYOUT").toBe(false);
    });
  }
});

/**
 * The object's bits between its own handle and its handle stream — every data
 * field and the string stream, and nothing that names a handle absolutely.
 */
function bodyBits(data: Uint8Array): string {
  const b = new DwgBits(data);
  const size = b.ms();
  const handleStreamBits = b.mc();
  const end = b.position + size * 8;
  b.bb();
  b.rc();
  b.handle();
  let out = "";
  for (let k = b.position; k < end - handleStreamBits; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/**
 * ⛔⛔ **THE COMMITTED SAMPLE HOLDS THE SAME BLOCK, RENUMBERED** — the link that
 * keeps the chain closed now that the sample is not the file the reference
 * application saw.
 *
 * Every record `MARK` is made of, and both INSERTs, compared with the ones
 * above that are identical to the reference application's: the same type, the
 * same DATA and STRING bits from its own handle to its handle stream, and the
 * same handle stream once each absolute reference to a moved record is mapped.
 * Relative references are compared as they are — a definition's records moved
 * together, so their distances did not change.
 *
 * ⚠ The BLOCK CONTROL (1) is held separately since the room tag arrived: it
 * counts a second definition now, and the two dimensions' `*D` blocks since
 * they arrived, so its count and list GREW rather than moved — see its own
 * test below.
 */
describe("⛔⛔ the committed sample's MARK is the reference application's MARK, its handles moved by seventeen", () => {
  const moved = new Map([[54, 71], [55, 72], [56, 73], [57, 74], [58, 75], [59, 76], [60, 77]]);
  const renumber = (ref: string): string => {
    const [code, value] = ref.split(":").map(Number) as [number, number];
    return code >= 2 && code <= 5 && moved.has(value) ? `${code}:${moved.get(value)}` : ref;
  };
  for (const old of [52, 53, 54, 55, 56, 57, 58, 59, 60]) {
    const now = moved.get(old) ?? old;
    it(`⛔ Draft's ${old} is the committed sample's ${now}: same type, same fields, references mapped`, () => {
      const was = blockEra.get(old)!;
      const is = sample.get(now)!;
      expect(is.type).toBe(was.type);
      expect(bodyBits(is.data)).toBe(bodyBits(was.data));
      expect(refsOf(is.data)).toEqual(refsOf(was.data).map(renumber));
    });
  }

  it("⚠ vacuity: the mapping moves something — the header's owned list really names 71–77", () => {
    expect(refsOf(sample.get(71)!.data)).toEqual([
      "4:1", "5:0", "3:72", "3:73", "3:74", "3:75", "3:76", "3:77", "4:52", "4:53", "5:0",
    ]);
  });

  it("⛔ the BLOCK CONTROL names MARK at its new handle, then ROOM, then the two *D blocks — creation order", () => {
    expect(refsOf(blockEra.get(1)!.data)).toEqual(["4:0", "2:54", "3:31", "3:35"]);
    expect(refsOf(sample.get(1)!.data)).toEqual(["4:0", "2:71", "2:78", "2:88", "2:100", "3:31", "3:35"]);
  });
});
