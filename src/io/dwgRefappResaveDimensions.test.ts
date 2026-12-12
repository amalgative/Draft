import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  readDwgAttribute,
  readDwgBlockHeader,
  readDwgClasses,
  readDwgCommonEntity,
  readDwgDimStyle,
  readDwgHatch,
  readDwgLayer,
  readDwgLine,
  readDwgMText,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgStringStream,
  readDwgSystemHeader,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";

/**
 * ⛔⛔⛔ **THE REFERENCE APPLICATION'S OWN BYTES FOR DRAFT'S FIRST DIMENSIONS** —
 * the fourth re-save oracle, and the first of a sample with a DIMENSION, a
 * DIMSTYLE, a `*D` block, an attribute or a flag-16 hatch island in it.
 *
 * `fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg` is
 * `samples/draft-written-AC1032.dwg` as committed at `8fe62569` (md5
 * `6d04ed25…`, the file committed today), opened in the reference application's
 * 2027 release on 2026-09-24 and written back as AC1032. The session ran the
 * dimension checklist — `AUDIT` 0 before and after, `DIMSTYLE`, the layer list,
 * `LIST` on both dimensions, `DIMEDIT` Home, the grip STRETCH, `REGENALL` — and
 * **saved AFTER the stretch**: the horizontal dimension in this file measures
 * 30, not 20. See `fixtures/dwg/PROVENANCE.md` and `docs/formats/DWG_ACCEPTANCE.md`.
 *
 * ⚠⚠ **THE SAMPLE HAS MOVED ON SINCE — in six records, all named.** On
 * 2026-09-24 Draft took the reference application's closed filled arrowhead
 * from this very file (`src/engine/dimension/arrowhead.ts`): half the width,
 * base corners first, the dimension line stopping at the base. The regenerated
 * sample (md5 `fe1746d7…`) differs from the one the reference application
 * opened in the horizontal's dimension line and SOLIDs (93, 94, 95 — which it
 * had replaced anyway) and the vertical's (105, 106, 107 — which it kept, so
 * this file holds Draft's OLD vertical picture). Each is compared below.
 *
 * ⚠⚠ **AND AGAIN ON 2026-10-03 — the Q9 ruling: Draft now writes what the reference
 * application corrected.** The sample (md5 `e38baebb…`) changed in exactly the
 * `*D` BLOCKs and the `*D` contents, 20 records, nothing else (measured object
 * by object): the BLOCKs are numbered `*D2`, `*D3`; every content carries
 * transparency ByBlock; the SOLID arrowheads are ByLayer weight. **What that
 * does to this file's MEANING**, record by record:
 *
 * - **89, 101 (the BLOCKs) and 109–111 (the vertical's POINTs) went from
 *   "a Draft departure the reference application corrected" to
 *   BYTE-IDENTICAL**, CRC included — the strongest form this file has, and the
 *   proof the three corrections are the reference application's spelling and
 *   not only its values.
 * - **103, 104 (the vertical's extension lines) went the other way, from
 *   byte-identical to differing in their transparency alone.** The reference
 *   application did not rewrite them, so its copy is Draft's OLD record, with
 *   none; it says nothing about what that application wants, which its own nine
 *   (220–228) and the corpus's 1,191 do. 105–108 likewise now differ by the
 *   transparency as well.
 * - **The horizontal's picture (91–99 against the reference application's
 *   220–228)** now agrees in EVERY common field but the handle — transparency
 *   and weight included, where both were set aside before.
 *
 * ## ⚠⚠ WHAT THIS PROVES, AND THE CHAIN IT RESTS ON
 *
 * The comparison is against the COMMITTED SAMPLE, which `dwgExport.test.ts`
 * holds byte-for-byte equal to what `exportDwg` writes today — the chain the
 * other re-save tests use. ⚠ A re-save is the reference application re-ENCODING
 * what it read: identity says it spells a value the way Draft does; the
 * `LIST`s and the stretch are the half that says it understood it. ⚠ And the
 * stretch means the horizontal dimension's picture here is the reference
 * application's OWN, drawn from Draft's `Standard` — a witness to how it draws
 * a closed filled `*D` block, which no corpus drawing has.
 *
 * ## What the comparison found, 2026-09-24
 *
 * | record | handle | result |
 * |---|---|---|
 * | DIMENSION, vertical `<> TYP` | 70 | **byte-identical**, CRC included |
 * | DIMENSION, horizontal | 69 | the STRETCH, and nothing else: second point and 10-point x 30 → 40, measurement 20 → 30, `Flags 1` 10 → 11 (text now at its default place) and the text midpoint the reference application's default, (25, 46.8693) |
 * | DIMSTYLE `Standard` | 86 | every variable and string identical; the owner reference respelled, relative 12 → absolute 4, the same control |
 * | header `DIMSTYLE` and all 69 `DIM*` variables | — | identical — no `<style overrides>` |
 * | DIMSTYLE CONTROL | 10 | **byte-identical** — it differed in the curves re-save, when Draft listed nothing |
 * | LAYER `DEFPOINTS` | 87 | identical but the MATERIAL reference the reference application fills in on every layer |
 * | `*D` headers | 88, 100 | 100 **byte-identical**; 88 identical but its owned list, which names the reference application's redrawn picture |
 * | `*D` BLOCKs | 89, 101 | renamed `*D` → `*D2`, `*D3` — a Draft departure, 120 of 120 corpus `*D` BLOCKs carry the number. ✅ **Byte-identical since 2026-10-03**: Draft numbers them the same way (Q9) |
 * | the vertical's picture | 103–111 | LINEs and SOLIDs KEPT, not redrawn; the MTEXT's extents recomputed; the three POINTs gained transparency ByBlock — a Draft departure, 1,191 of 1,191 corpus `*D` contents carry it. ✅ **The POINTs byte-identical since 2026-10-03** (Q9); the kept LINEs, SOLIDs and MTEXT now differ from the reference application's copy by the ByBlock it did not write onto them |
 * | the horizontal's picture | 91–99 → 220–228 | ⛔ REDRAWN by the reference application: see the block below — arrowheads half Draft's width, the dimension line stopping at them, SOLIDs ByLayer weight, transparency ByBlock. **Since 2026-09-24 Draft draws the first two the same way, and since 2026-10-03 writes the last two (Q9)** |
 * | ATTRIBs, ATTDEFs, SEQENDs, both `ROOM` INSERTs, `ROOM`'s definition | 59–68, 78–85 | **byte-identical**, CRC included |
 * | HATCH `ANSI31`, `SOLID` | 57, 58 | **byte-identical** — the reference application wrote the island's flag 16 back as 16 |
 */

const ORACLE = "fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg";
const SAMPLE = "samples/draft-written-AC1032.dwg";

interface Obj {
  type: number;
  /** The object's own bytes — preamble to the end of its handle stream. */
  data: Uint8Array;
  /** The same, with §20.2's two CRC bytes after it. */
  withCrc: Uint8Array;
}

function sectionsOf(bytes: Uint8Array) {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  return (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
}

/** Every object in a file, by handle. The walk the other re-save tests make. */
function objectsOf(bytes: Uint8Array): Map<number, Obj> {
  const grab = sectionsOf(bytes);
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

const headerOf = (bytes: Uint8Array) => readDwgHeaderSection(sectionsOf(bytes)("AcDb:Header"), "AC1032").section;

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

const hex = (a: Uint8Array): string => [...a].map((b) => b.toString(16).padStart(2, "0")).join("");

const oracleBytes = new Uint8Array(readFileSync(ORACLE));
const sampleBytes = new Uint8Array(readFileSync(SAMPLE));
const oracle = objectsOf(oracleBytes);
const sample = objectsOf(sampleBytes);

const common = (o: Obj) => readDwgCommonEntity(new DwgBits(o.data), true, true)!;
/** A common entity with its own handle set aside — for records the reference application renumbered. */
const commonBut = (o: Obj, drop: readonly string[]) => {
  const c: Record<string, unknown> = { ...common(o) };
  for (const k of ["handle", ...drop]) delete c[k];
  return c;
};

/** §2.11's ENC transparency word for ByBlock — `0x01000000`. */
const TRANSPARENCY_BYBLOCK = 0x01000000;

describe("⚠ the fixture is the file its provenance names", () => {
  /*
   * ⚠ Re-pinned 2026-10-18 (was `387c42c1…` as received): the saving account's
   * name was replaced by `user` at the same length and every covering checksum
   * redone — fixtures/dwg/PROVENANCE.md, "The AC1032 saves, anonymised". The
   * objects compared here did not change; Draft imports the file identically.
   */
  it("⛔ sha256 6c78d48f…, AC1032, 109,799 bytes", async () => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", oracleBytes));
    expect(hex(digest)).toBe("6c78d48faaa9cecfce1091f9448cda288cd1ec9215e11257bab76dd968a94192");
    expect(new TextDecoder().decode(oracleBytes.subarray(0, 6))).toBe("AC1032");
    expect(oracleBytes.length).toBe(109_799);
  });

  /**
   * ⚠ Vacuity: every handle compared below must exist in BOTH files with the
   * same type, or a comparison of `undefined` to `undefined` would pass.
   */
  it("⚠ the reference application kept every handle this file compares, with its type", () => {
    const want: [number, number][] = [
      [10, 0x44], [57, 0x4e], [58, 0x4e], [59, 0x07], [60, 0x02], [61, 0x02], [62, 0x02], [63, 0x06],
      [64, 0x07], [65, 0x02], [66, 0x02], [67, 0x02], [68, 0x06], [69, 0x15], [70, 0x15],
      [78, 0x31], [79, 0x04], [80, 0x4d], [81, 0x03], [82, 0x03], [83, 0x03], [84, 0x03], [85, 0x05],
      [86, 0x45], [87, 0x33], [88, 0x31], [89, 0x04], [90, 0x05],
      [100, 0x31], [101, 0x04], [102, 0x05], [103, 0x13], [104, 0x13], [105, 0x13], [106, 0x1f], [107, 0x1f],
      [108, 0x2c], [109, 0x1b], [110, 0x1b], [111, 0x1b],
    ];
    for (const [handle, type] of want) {
      expect(sample.get(handle)?.type, `sample ${handle}`).toBe(type);
      expect(oracle.get(handle)?.type, `reference application ${handle}`).toBe(type);
    }
  });
});

/**
 * ⛔⛔ **EVERY ONE OF DRAFT'S 100 OBJECTS, ACCOUNTED FOR.** Byte-identical, or
 * named below with its reason, or gone — so no difference is tolerated by not
 * being looked at. A new difference, or a record that stops differing, fails
 * here and asks to be explained.
 */
describe("⛔⛔ the census — every object Draft wrote, identical or explained", () => {
  /**
   * The reference application's additions to the drawing's own tables,
   * dictionaries and layers.
   * ⚠ **Not compared here**: each of these 19 handles differed the same way
   * in the curves re-save (`db593b29`), which `dwgRefappResave.test.ts`,
   * `…Blocks` and `…Curves` explain where they compare them — the controls and
   * dictionaries it extends, the LAYOUTs it points the spaces at (31, 35),
   * the font file it names on a STYLE (17, 42), the MATERIAL it gives every
   * layer (16, 40, 41 — and 87 below), the MTEXT extents it recomputes (51).
   */
  const REFAPP_BOOKKEEPING = [2, 6, 8, 9, 12, 13, 14, 15, 16, 17, 23, 25, 26, 31, 35, 40, 41, 42, 51];
  /** The records this file compares field by field, each in its own block below. */
  const EXPLAINED_HERE = {
    69: "the horizontal DIMENSION — stretched",
    86: "the DIMSTYLE — its owner reference respelled",
    87: "DEFPOINTS — the MATERIAL reference",
    88: "the horizontal's *D header — owns the reference application's redrawn picture",
    103: "a vertical extension line — Draft's now transparency ByBlock; the reference application kept the old none",
    104: "a vertical extension line — Draft's now transparency ByBlock; the reference application kept the old none",
    105: "the vertical's dimension line — Draft's now stops at the arrowheads; the reference application kept the old one",
    106: "a vertical arrowhead — Draft's now the reference application's shape; it kept the old one",
    107: "a vertical arrowhead — Draft's now the reference application's shape; it kept the old one",
    108: "the vertical's MTEXT — extents recomputed; Draft's now transparency ByBlock, the reference application kept none",
  } as const;
  /** The horizontal's picture as Draft drew it — replaced by the reference application's 220–228. */
  const REDRAWN = [91, 92, 93, 94, 95, 96, 97, 98, 99];

  it("⛔ 100 objects: 62 byte-identical, 29 differing — each named — and 9 redrawn away", () => {
    const identical: number[] = [];
    const differing: number[] = [];
    const gone: number[] = [];
    for (const [handle, o] of sample) {
      const theirs = oracle.get(handle);
      if (!theirs) gone.push(handle);
      else if (hex(theirs.withCrc) === hex(o.withCrc)) identical.push(handle);
      else differing.push(handle);
    }
    expect(sample.size).toBe(100);
    expect(gone).toEqual(REDRAWN);
    expect(differing).toEqual(
      [...REFAPP_BOOKKEEPING, ...Object.keys(EXPLAINED_HERE).map(Number)].sort((a, b) => a - b),
    );
    // ⚠ 62 until 2026-09-24, when 105–107 changed in Draft's sample — see below.
    // ⚠ 59 until 2026-10-03 (Q9): 89, 101 and 109–111 joined, 103 and 104 left
    // — see this file's header.
    expect(identical.length).toBe(62);
  });

  it("⚠ the records the dimension writer added that came back byte-identical, CRC included", () => {
    // ⚠ 103 and 104 left this list on 2026-10-03 — see the census.
    for (const handle of [1, 10, 70, 90, 100, 102]) {
      expect(hex(sample.get(handle)!.withCrc), `handle ${handle}`).toBe(hex(oracle.get(handle)!.withCrc));
    }
  });
});

describe("⛔⛔ the DIMSTYLE — every variable the reference application's, and the header's the record's", () => {
  it("⛔⛔ Standard (handle 86): every value, string, EED and reference but the owner's spelling", () => {
    const ours = readDwgDimStyle(sample.get(86)!.data, true, true)!;
    const theirs = readDwgDimStyle(oracle.get(86)!.data, true, true)!;
    const { control: ourControl, ...ourRefs } = ours.dimStyle.refs;
    const { control: theirControl, ...theirRefs } = theirs.dimStyle.refs;
    expect({ ...ours.dimStyle, refs: ourRefs }).toEqual({ ...theirs.dimStyle, refs: theirRefs });
    expect([ours.dataEnd, ours.stringStart]).toEqual([theirs.dataEnd, theirs.stringStart]);
    expect(sample.get(86)!.data.length).toBe(oracle.get(86)!.data.length);
    /**
     * ⚠ NORMALISATION, pinned: Draft names the DIMSTYLE CONTROL relatively —
     * code 12, 86 − 76 = 10, `dwgHandleRefTo`'s rule and the corpus's form on
     * 94 of 94 — and the reference application's save writes it absolute,
     * code 4. The same object.
     */
    expect([ourControl.code, ourControl.value]).toEqual([12, 76]);
    expect([theirControl.code, theirControl.value]).toEqual([4, 10]);
    expect(86 - ourControl.value).toBe(theirControl.value);
    // ⚠ Non-vacuity: it is the style the DIMSTYLE dialog showed.
    expect(theirs.dimStyle.name).toBe("Standard");
    expect(Object.keys(theirs.dimStyle.values).length).toBe(67);
    const v = theirs.dimStyle.values;
    expect([v.DIMTXT, v.DIMASZ, v.DIMGAP, v.DIMEXE, v.DIMEXO, v.DIMTAD, v.DIMDEC]).toEqual([2.5, 1.5, 0.6, 0.5, 0.3, 1, 4]);
  });

  /**
   * ⛔ Step 2's *"no `<style overrides>`"*, from the bytes: the header's
   * current `DIMSTYLE` is 86 and every `DIM*` variable is what Draft wrote.
   */
  it("⛔ the header's DIMSTYLE is 86 and all 69 DIM* variables are unchanged", () => {
    const ours = headerOf(sampleBytes);
    const theirs = headerOf(oracleBytes);
    expect(ours.handles.DIMSTYLE!.value).toBe(86);
    expect(theirs.handles.DIMSTYLE!.value).toBe(86);
    const dim = (h: typeof ours) => Object.fromEntries(Object.entries(h.values).filter(([k]) => k.startsWith("DIM")));
    expect(Object.keys(dim(ours)).length).toBe(69);
    expect(dim(theirs)).toEqual(dim(ours));
  });
});

describe("⚠ DEFPOINTS — identical but for the MATERIAL the reference application gives every layer", () => {
  it("⚠ handle 87: every field the same; the material reference null in Draft, 130 in the reference application", () => {
    expect(readDwgLayer(sample.get(87)!.data, true, true)).toEqual(readDwgLayer(oracle.get(87)!.data, true, true));
    const layer = readDwgLayer(oracle.get(87)!.data, true, true)!.layer;
    expect([layer.name, layer.plotting, layer.color]).toEqual(["DEFPOINTS", false, 170]);
    const ours = refsOf(sample.get(87)!.data);
    const theirs = refsOf(oracle.get(87)!.data);
    expect(ours).toEqual(["4:2", "5:0", "5:15", "5:0", "5:22", "5:0"]);
    expect(theirs).toEqual(["4:2", "5:0", "5:15", "5:130", "5:22", "5:0"]);
    const classes = readDwgClasses(sectionsOf(oracleBytes)("AcDb:Classes"))!;
    expect(classes.get(oracle.get(130)!.type)!.dxfName).toBe("MATERIAL");
    // ⚠ The same change on Draft's three other layers — normalisation, not a DEFPOINTS matter.
    for (const handle of [16, 40, 41]) expect(refsOf(oracle.get(handle)!.data)[3], `layer ${handle}`).toBe("5:130");
  });
});

/**
 * One DIMENSION decoded field by field — §20.1's common entity data and all of
 * §20.4.22/§20.4.24, the R2007+ bits `readDwgDimension` skips included.
 */
function dimensionOf(data: Uint8Array) {
  const b = new DwgBits(data);
  const size = b.ms();
  const handleStreamBits = b.mc();
  b.bb();
  b.rc();
  b.handle();
  const eed: number[] = [];
  for (let n = b.bs(); n !== 0; n = b.bs()) {
    b.handle();
    for (let k = 0; k < n; k++) b.rc();
    eed.push(n);
  }
  const head = {
    size,
    handleStreamBits,
    eed,
    graphics: b.b(),
    entmode: b.bb(),
    reactors: b.bl(),
    xdicMissing: b.b(),
    dsBinary: b.b(),
    color: b.enc(),
    ltypeScale: b.bd(),
    ltypeFlags: b.bb(),
    plotstyleFlags: b.bb(),
    materialFlags: b.bb(),
    shadowFlags: b.rc(),
    visualStyles: [b.b(), b.b(), b.b()],
    invisible: b.bs(),
    lineweight: b.rc(),
  };
  const body = {
    version: b.rc(),
    extrusion: b.bd3(),
    textMidpoint: b.rd2(),
    elevation: b.bd(),
    flags1: b.rc(),
    textRotation: b.bd(),
    horizontalDirection: b.bd(),
    insertScale: [b.bd(), b.bd(), b.bd()],
    insertRotation: b.bd(),
    attachment: b.bs(),
    linespacingStyle: b.bs(),
    linespacingFactor: b.bd(),
    measurement: b.bd(),
    unknown: b.b(),
    flipArrow1: b.b(),
    flipArrow2: b.b(),
    insertionPoint: b.rd2(),
    first: b.bd3(),
    second: b.bd3(),
    definition: b.bd3(),
    extensionRotation: b.bd(),
    rotation: b.bd(),
  };
  return { head, body, userText: readDwgStringStream(data, true)!.tu(), refs: refsOf(data) };
}

describe("⛔⛔ the vertical dimension — Draft's record IS the reference application's record", () => {
  it("⛔⛔ handle 70 is byte-identical, CRC included", () => {
    expect(hex(sample.get(70)!.withCrc)).toBe(hex(oracle.get(70)!.withCrc));
  });

  /** ⚠ Non-vacuity: the reference application's bytes, read, are what the `LIST` showed. */
  it("⚠ the reference application's vertical: (10, 20) and (30, 40), 10-point (35, 40), text (33.15, 30), <> TYP, style 86, *D 100", () => {
    const d = dimensionOf(oracle.get(70)!.data);
    expect([d.body.first, d.body.second, d.body.definition, d.body.textMidpoint]).toEqual([
      [10, 20, 0], [30, 40, 0], [35, 40, 0], [33.15, 30],
    ]);
    expect([d.body.rotation, d.body.measurement, d.body.flags1, d.userText]).toEqual([Math.PI / 2, 20, 10, "<> TYP"]);
    expect(d.refs).toEqual(["5:40", "5:86", "5:100"]);
  });
});

/**
 * ⛔⛔ **THE HORIZONTAL DIMENSION — saved after step 7's STRETCH**, its right
 * extension grip dragged from (30, 40) to (40, 40) and not undone. Every field
 * the stretch does not move is Draft's; the five it does are pinned both ways.
 */
describe("⛔⛔ the horizontal dimension — Draft's record, then the reference application's stretch", () => {
  const ours = dimensionOf(sample.get(69)!.data);
  const theirs = dimensionOf(oracle.get(69)!.data);
  const STRETCHED = ["second", "definition", "measurement", "flags1", "textMidpoint"] as const;

  it("⛔⛔ every field but the five the stretch moves is identical — and the record the same length", () => {
    const without = (d: ReturnType<typeof dimensionOf>) => {
      const body: Record<string, unknown> = { ...d.body };
      for (const k of STRETCHED) delete body[k];
      return { ...d, body };
    };
    expect(without(theirs)).toEqual(without(ours));
    expect(sample.get(69)!.data.length).toBe(oracle.get(69)!.data.length);
  });

  it("⛔ Draft's: the record LISTed before the stretch — (30, 40), (30, 45), 20, text (20, 46.85), Flags 1 10", () => {
    expect([ours.body.first, ours.body.second, ours.body.definition]).toEqual([[10, 20, 0], [30, 40, 0], [30, 45, 0]]);
    expect([ours.body.measurement, ours.body.textMidpoint, ours.body.flags1]).toEqual([20, [20, 46.85], 10]);
    expect([ours.userText, ours.body.rotation, ours.refs]).toEqual(["", 0, ["5:16", "5:86", "5:88"]]);
  });

  /**
   * ⛔ The reference application's: the second point and the dimension line's
   * 10-point moved to x = 40, the measurement 30 — step 7's *"30.0000"* — and
   * ⚠ `Flags 1` bit 0 SET: the reference application now places the text
   * itself, at its default, and has put it there. Its x is the line's middle;
   * its y is the line (45), plus `DIMGAP` 0.6, plus HALF the reference
   * application's own MTEXT extents height for `30.0000`, 2.538515… — where
   * Draft's is half the nominal 2.5. **So the reference application's default
   * position is 0.0193 above Draft's**, the whole of step 6's answer: its
   * `DIMEDIT` Home would move Draft's text up by that, invisibly. Which of Home
   * or the stretch set the bit this file cannot say; either would.
   */
  it("⛔ the reference application's: (40, 40), (40, 45), 30, Flags 1 11, text (25, 45 + 0.6 + extents / 2)", () => {
    expect([theirs.body.first, theirs.body.second, theirs.body.definition]).toEqual([[10, 20, 0], [40, 40, 0], [40, 45, 0]]);
    expect([theirs.body.measurement, theirs.body.flags1]).toEqual([30, 11]);
    expect(theirs.body.textMidpoint).toEqual([25, 46.86925770308123]);
    const mtextHeight = mtextExtents(oracle.get(225)!.data)[0]!;
    expect(mtextHeight).toBe(2.538515406162465);
    expect(theirs.body.textMidpoint[1]).toBeCloseTo(45 + 0.6 + mtextHeight / 2, 12);
    expect(theirs.body.textMidpoint[1] - ours.body.textMidpoint[1]).toBeCloseTo(0.0193, 4);
    // ⚠ Still Draft's layer, style and — the handle kept — Draft's *D header.
    expect(theirs.refs).toEqual(["5:16", "5:86", "5:88"]);
  });
});

/**
 * An MTEXT's four extents doubles — the leading (height, width) and the R2018
 * block's transposed (width, height) — the walk `dwgRefappResave.test.ts`
 * makes.
 */
function mtextExtents(data: Uint8Array): number[] {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
  b.bd3();
  b.bd3();
  b.bd3();
  b.bd();
  b.bd();
  b.bd();
  b.bs();
  b.bs();
  const out = [b.bd(), b.bd()];
  b.bs();
  b.bd();
  b.b();
  b.bl();
  b.b();
  b.bs();
  b.b();
  b.bl();
  b.bd3();
  b.bd3();
  b.bd();
  b.bd();
  out.push(b.bd(), b.bd());
  return out;
}

/**
 * An MTEXT's bits with its four extents doubles cut out — and, with
 * `afterCommon`, everything up to the end of its common entity data too, so a
 * difference there (a transparency word) does not shift the comparison.
 */
function mtextBitsWithoutExtents(data: Uint8Array, afterCommon = false): string {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
  const commonEnd = afterCommon ? b.position : 0;
  b.bd3();
  b.bd3();
  b.bd3();
  b.bd();
  b.bd();
  b.bd();
  b.bs();
  b.bs();
  const ranges: [number, number][] = [];
  const take = () => {
    const from = b.position;
    b.bd();
    ranges.push([from, b.position]);
  };
  take();
  take();
  b.bs();
  b.bd();
  b.b();
  b.bl();
  b.b();
  b.bs();
  b.b();
  b.bl();
  b.bd3();
  b.bd3();
  b.bd();
  b.bd();
  take();
  take();
  // ⚠ With `afterCommon`, to the end of the handle stream and not the byte:
  // a shifted record pads its last byte differently.
  const head = new DwgBits(data);
  const size = head.ms();
  head.mc();
  const end = head.position + size * 8;
  const all = [...data].map((x) => x.toString(2).padStart(8, "0")).join("").slice(0, afterCommon ? end : undefined);
  let out = "";
  let at = commonEnd;
  for (const [from, to] of ranges) {
    out += all.slice(at, from);
    at = to;
  }
  return out + all.slice(at);
}

/**
 * ⚠⚠ **THE `*D` BLOCKS' OWN RECORDS — two Draft departures from the corpus
 * that the reference application corrected, and that the dimension writer's
 * census did not see.**
 *
 * 1. **The BLOCK entity's NAME.** Draft names the `*D` BLOCK_HEADER and its
 *    BLOCK both `*D`, bare. The corpus stores the header bare (120 of 120
 *    `*D` headers, measured 2026-09-24 over the 20 DWGs under
 *    `~/Dev/Test files/CAD/`) and the BLOCK **numbered**, `*D1`, `*D2`… (120
 *    of 120) — the writer's *"named `*D` bare, 124 of 124"* was measured on the
 *    header alone. The reference application kept both headers bare and
 *    numbered both BLOCKs, `*D2` and `*D3`. Why 2 and 3 and not 1 and 2 is not
 *    established.
 * 2. **Transparency.** Every entity in every corpus `*D` block — 1,191 of
 *    1,191: LINEs, POINTs, MTEXTs and the arrow INSERTs — carries §2.11's ENC
 *    transparency ByBlock, `0x01000000`. Draft writes none. The reference
 *    application set it on the vertical's three POINTs, which it rewrote in
 *    place, and on every entity it drew for the horizontal; the vertical's
 *    LINEs, SOLIDs and MTEXT it did not rewrite, and they kept Draft's.
 *
 * Neither was refused — `AUDIT` found 0 — so both were pinned here as KNOWN
 * DIFFERENT until 2026-10-03, when it was ruled (Q9) that Draft write them
 * the reference application's way. ✅ **Both are byte-identical now** — the
 * BLOCKs numbered by `dwgAnonymousBlockName`, the POINTs ByBlock — which is the
 * strongest thing this file can say: the reference application's SPELLING, CRC
 * included, not only its values.
 */
describe("⛔⛔ the *D blocks' records — two departures the reference application corrected, now written its way (Q9)", () => {
  for (const [handle, name] of [
    [89, "*D2"],
    [101, "*D3"],
  ] as const) {
    it(`⛔ BLOCK ${handle}: byte-identical, CRC included — named ${name} in Draft and in the reference application`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
      expect(readDwgStringStream(sample.get(handle)!.data, true)!.tu()).toBe(name);
      expect(readDwgStringStream(oracle.get(handle)!.data, true)!.tu()).toBe(name);
    });
  }

  it("⚠ both BLOCK_HEADERs stay named *D, bare — 100 byte-identical", () => {
    expect(readDwgBlockHeader(oracle.get(88)!.data, true, true)!.header.name).toBe("*D");
    expect(readDwgBlockHeader(oracle.get(100)!.data, true, true)!.header.name).toBe("*D");
    expect(hex(sample.get(100)!.withCrc)).toBe(hex(oracle.get(100)!.withCrc));
  });

  for (const handle of [109, 110, 111]) {
    it(`⛔ POINT ${handle} on DEFPOINTS: byte-identical, CRC included — transparency ByBlock in both`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
      expect(common(sample.get(handle)!).transparency).toBe(TRANSPARENCY_BYBLOCK);
      expect(common(oracle.get(handle)!).transparency).toBe(TRANSPARENCY_BYBLOCK);
    });
  }

  /**
   * ⚠ The vertical's KEPT records: the reference application did not rewrite
   * them, so its copy is Draft's old record — with no transparency — and since
   * 2026-10-03 Draft's carries ByBlock. Nothing else in the common data moved.
   */
  for (const handle of [103, 104, 105, 106, 107, 108]) {
    it(`⚠ ${handle}, kept by the reference application: the common data the same but the transparency — ByBlock in Draft, none in its copy`, () => {
      const drop = handle === 106 || handle === 107 ? ["transparency", "lineweight"] : ["transparency"];
      expect(commonBut(oracle.get(handle)!, drop)).toEqual(commonBut(sample.get(handle)!, drop));
      expect(common(sample.get(handle)!).transparency).toBe(TRANSPARENCY_BYBLOCK);
      expect(common(oracle.get(handle)!).transparency).toBe(null);
    });
  }

  it("⚠ 103 and 104, the vertical's extension lines: nothing but the transparency — the same line, layer and references", () => {
    for (const handle of [103, 104]) {
      expect(readDwgLine(oracle.get(handle)!.data, true, true)!.line).toEqual(readDwgLine(sample.get(handle)!.data, true, true)!.line);
      expect(refsOf(oracle.get(handle)!.data)).toEqual(refsOf(sample.get(handle)!.data));
    }
  });

  /**
   * ⚠ The vertical's MTEXT: every bit the reference application's but the four
   * extents doubles, as the text re-save found for the drawing's other MTEXT.
   * Draft's are estimates — the nominal height, and `estimateTextWidth` for
   * `20.0000 TYP`; the reference application's are its font's.
   */
  it("⚠ MTEXT 108: identical outside its extents and transparency — Draft (2.5, 17.05), the reference application (2.5385, 19.958)", () => {
    // ⚠ From the end of the common data: Draft's transparency word (since
    // 2026-10-03) sits inside it, and would shift every bit after — and so the
    // last byte's PADDING differs, which is all the length difference may be.
    const theirs = mtextBitsWithoutExtents(oracle.get(108)!.data, true);
    const ours = mtextBitsWithoutExtents(sample.get(108)!.data, true);
    const n = Math.min(theirs.length, ours.length);
    expect(theirs.slice(0, n)).toBe(ours.slice(0, n));
    expect(Math.abs(theirs.length - ours.length)).toBeLessThan(8);
    expect(n).toBeGreaterThan(800);
    expect(mtextExtents(sample.get(108)!.data)).toEqual([2.5, 17.05, 17.05, 2.5]);
    expect(mtextExtents(oracle.get(108)!.data)).toEqual([2.538515406162465, 19.95798319327731, 19.95798319327731, 2.538515406162465]);
    expect(readDwgMText(oracle.get(108)!.data, true, true)!.mtext.text).toBe("\\A1;20.0000 TYP");
  });
});

/**
 * ⛔⛔ **THE REFERENCE APPLICATION'S OWN PICTURE OF A CLOSED FILLED DIMENSION** —
 * the witness no corpus drawing could give, since every real style there uses
 * ticks. The stretch made the reference application redraw the horizontal's
 * `*D` block from `Standard`: it kept the header (88) and its BLOCK and ENDBLK
 * (89, 90), dropped Draft's nine entities (91–99) and wrote nine of its own
 * (220–228), **the same types in the same order** — three LINEs, two SOLIDs,
 * one MTEXT, three POINTs. So Draft's LAYOUT of a `*D` block is the reference
 * application's. What differs, each pinned:
 *
 * | part | Draft | the reference application |
 * |---|---|---|
 * | arrowhead | ✅ since 2026-09-24 **the same**: the base ±`size / 6`, then the tip twice — 0.5 wide for `DIMASZ` 1.5 (it was tip first, ±`size / 3`, 1.0 wide) | the base ±`size / 6`, then the tip twice |
 * | dimension line | ✅ since 2026-09-24 **the same**: arrowhead base to arrowhead base (it ran under the arrowheads) | arrowhead base to arrowhead base, 11.5 to 38.5 |
 * | arrowhead weight | ✅ since 2026-10-03 **the same**: ByLayer (29) (it was ByBlock, 30, `DIMLWD`'s) | **ByLayer (29)** — where its LINEs keep ByBlock |
 * | every entity | ✅ since 2026-10-03 **the same**: ByBlock (it was none) | ByBlock, as above |
 * | owner | relative, code 12 | absolute, code 4 — the same header |
 *
 * ⚠ The first two are how Draft DRAWS a closed filled arrowhead, and are
 * changed where it draws one — `src/engine/dimension/arrowhead.ts`, which the
 * screen, the plot and both writers now share. ⚠ The WEIGHT was left until
 * the Q9 ruling (2026-10-03): these two SOLIDs are its only witness, and
 * in the 20-DWG corpus every one of 240 arrowheads (all `_ARCHTICK` INSERTs)
 * carries its dimension LINEs' weight — 30 with 30 on 84 dimensions, 29 with
 * 29 on 36. Draft's SOLID arrowheads are ByLayer now, as these two are. The
 * same-arrowheads check after the stretch is by eye; the width is from the bytes.
 */
describe("⛔⛔ the horizontal's picture, redrawn by the reference application from Standard", () => {
  const OURS = [91, 92, 93, 94, 95, 96, 97, 98, 99];
  const THEIRS = [220, 221, 222, 223, 224, 225, 226, 227, 228];

  it("⛔ header 88: every field the same, its owned list the reference application's nine in place of Draft's", () => {
    const ours = readDwgBlockHeader(sample.get(88)!.data, true, true)!;
    const theirs = readDwgBlockHeader(oracle.get(88)!.data, true, true)!;
    expect(theirs).toEqual(ours);
    expect(refsOf(sample.get(88)!.data)).toEqual(["4:1", "5:0", "3:89", ...OURS.map((h) => `3:${h}`), "3:90", "5:0"]);
    expect(refsOf(oracle.get(88)!.data)).toEqual(["4:1", "5:0", "3:89", ...THEIRS.map((h) => `3:${h}`), "3:90", "5:0"]);
    for (const h of OURS) expect(oracle.has(h), `Draft's ${h} is gone`).toBe(false);
    expect(OURS.map((h) => sample.get(h)!.type)).toEqual(THEIRS.map((h) => oracle.get(h)!.type));
    expect(THEIRS.map((h) => oracle.get(h)!.type)).toEqual([0x13, 0x13, 0x13, 0x1f, 0x1f, 0x2c, 0x1b, 0x1b, 0x1b]);
  });

  it("⛔ every one of the reference application's nine: owned by 88 absolutely, and every common field Draft's — transparency and weight included", () => {
    OURS.forEach((ourHandle, k) => {
      const theirHandle = THEIRS[k]!;
      const ourRefs = refsOf(sample.get(ourHandle)!.data);
      const theirRefs = refsOf(oracle.get(theirHandle)!.data);
      expect(ourRefs[0]).toBe(`12:${ourHandle - 88}`);
      expect(theirRefs[0]).toBe("4:88");
      expect(theirRefs.slice(1)).toEqual(ourRefs.slice(1));
      expect(common(sample.get(ourHandle)!).transparency).toBe(TRANSPARENCY_BYBLOCK);
      expect(common(oracle.get(theirHandle)!).transparency).toBe(TRANSPARENCY_BYBLOCK);
      // ⛔ EVERYTHING in the common data is Draft's now — the transparency and
      // the SOLIDs' weight were set aside here until 2026-10-03 (Q9).
      expect(commonBut(oracle.get(theirHandle)!, [])).toEqual(commonBut(sample.get(ourHandle)!, []));
    });
  });

  /**
   * ⚠ The reference application's picture is of the STRETCHED dimension (second
   * extension at x = 40) and Draft's of the one it wrote (x = 30), so the
   * right-hand end of each is compared moved by the stretch's 10 — and the
   * left-hand end, which the stretch did not touch, as it stands.
   */
  const STRETCH = 10;
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v, `${a} vs ${b}`).toBeCloseTo(b[i]!, 12));

  it("⛔ the lines: extension lines Draft's (the second moved to x = 40); BOTH dimension lines stop at the arrowheads", () => {
    const line = (o: Obj) => {
      const { start, end } = readDwgLine(o.data, true, true)!.line;
      return [start, end];
    };
    expect(OURS.slice(0, 3).map((h) => line(sample.get(h)!))).toEqual([
      [[10, 20.3, 0], [10, 45.5, 0]],
      [[30, 40.3, 0], [30, 45.5, 0]],
      [[11.5, 45, 0], [28.5, 45, 0]],
    ]);
    expect(THEIRS.slice(0, 3).map((h) => line(oracle.get(h)!))).toEqual([
      [[10, 20.3, 0], [10.000000000000002, 45.5, 0]],
      [[40, 40.3, 0], [40, 45.5, 0]],
      [[11.500000000000002, 45, 0], [38.5, 45, 0]],
    ]);
    // ⛔ Arrowhead base to arrowhead base, in both: the left end the reference
    // application's to its own last bit, the right end the same 1.5 inside its
    // extension line.
    const [ourStart, ourEnd] = line(sample.get(93)!);
    const [theirStart, theirEnd] = line(oracle.get(222)!);
    near(ourStart!, theirStart!);
    near([ourEnd![0] + STRETCH, ourEnd![1], ourEnd![2]], theirEnd!);
    // ⚠ The extension gaps are Standard's DIMEXO 0.3 and DIMEXE 0.5 in both.
    for (const h of THEIRS.slice(0, 3)) expect(common(oracle.get(h)!).lineweight).toBe(30);
  });

  it("⛔ the arrowheads: the reference application's and Draft's are both 1.5 long and 0.5 wide, corners in the same order", () => {
    const corners = (o: Obj) => readDwgSimpleEntity(o.data, true, true)!.entity.corners;
    expect(corners(sample.get(94)!)).toEqual([[11.5, 45.25], [11.5, 44.75], [10, 45], [10, 45]]);
    expect(corners(sample.get(95)!)).toEqual([[28.5, 45.25], [28.5, 44.75], [30, 45], [30, 45]]);
    expect(corners(oracle.get(223)!)).toEqual([
      [11.500000000000002, 45.25], [11.500000000000002, 44.75], [10.000000000000002, 45], [10.000000000000002, 45],
    ]);
    expect(corners(oracle.get(224)!)).toEqual([[38.5, 45.25], [38.5, 44.75], [40, 45], [40, 45]]);
    // ⛔ The left one is the reference application's to its last bit (its own
    // transform leaves 2e-15 on its x); the right one its own moved by the
    // stretch.
    corners(sample.get(94)!).forEach((p, k) => near(p, corners(oracle.get(223)!)[k]!));
    expect(corners(sample.get(95)!).map(([x, y]) => [x! + STRETCH, y])).toEqual(corners(oracle.get(224)!));
    // ⚠ The ratio, from the bytes: both half-widths are DIMASZ / 6. Draft's was DIMASZ / 3.
    const halfWidth = (c: number[][]) => (Math.max(...c.map((p) => p[1]!)) - Math.min(...c.map((p) => p[1]!))) / 2;
    expect(halfWidth(corners(oracle.get(223)!))).toBeCloseTo(1.5 / 6, 12);
    expect(halfWidth(corners(sample.get(94)!))).toBeCloseTo(1.5 / 6, 12);
    // ⛔ Their weight: ByLayer (29) in both since 2026-10-03 (Q9) — Draft's was
    // ByBlock (30), its lines'.
    expect([common(sample.get(94)!).lineweight, common(sample.get(95)!).lineweight]).toEqual([29, 29]);
    expect([common(oracle.get(223)!).lineweight, common(oracle.get(224)!).lineweight]).toEqual([29, 29]);
  });

  /**
   * ⚠⚠ **THE VERTICAL'S PICTURE — the reference application KEPT Draft's OLD
   * one**, so this file holds it as the sample stood before 2026-09-24: its
   * dimension line and two SOLIDs came back byte-identical then, and differ
   * from the sample now. What the file can still say is that NOTHING else in
   * those records moved — the layer, the weight, every common field — and that
   * Draft's new ones are the shape the reference application drew for the
   * horizontal, turned upright.
   */
  it("⚠ the vertical: the reference application's copy is Draft's OLD picture; Draft's new one is its shape, upright", () => {
    const line = (o: Obj) => {
      const { start, end } = readDwgLine(o.data, true, true)!.line;
      return [start, end];
    };
    const corners = (o: Obj) => readDwgSimpleEntity(o.data, true, true)!.entity.corners;
    for (const h of [105, 106, 107]) {
      // ⚠ Since 2026-10-03 Draft's carry transparency ByBlock, and its SOLIDs
      // ByLayer weight (Q9); the reference application's copies are the old
      // records.
      const drop = h === 105 ? ["transparency"] : ["transparency", "lineweight"];
      expect(commonBut(oracle.get(h)!, drop)).toEqual(commonBut(sample.get(h)!, drop));
      expect(refsOf(oracle.get(h)!.data)).toEqual(refsOf(sample.get(h)!.data));
    }
    // The dimension line at x = 35: tip to tip in the reference application's
    // copy, base to base now.
    expect(line(oracle.get(105)!)).toEqual([[35, 20, 0], [35, 40, 0]]);
    expect(line(sample.get(105)!)).toEqual([[35, 21.5, 0], [35, 38.5, 0]]);
    // The heads: ±0.5 across, tip first, in the reference application's copy;
    // ±0.25, base first, now.
    const across = (c: number[][]) => Math.max(...c.map((p) => p[0]!)) - Math.min(...c.map((p) => p[0]!));
    expect([corners(oracle.get(106)!)[0], corners(oracle.get(107)!)[0]]).toEqual([[35, 20], [35, 40]]);
    [106, 107].forEach((h) => expect(across(corners(oracle.get(h)!))).toBeCloseTo(1, 12));
    [106, 107].forEach((h) => expect(across(corners(sample.get(h)!))).toBeCloseTo(0.5, 12));
    corners(sample.get(106)!).forEach((p, k) => near(p, [[34.75, 21.5], [35.25, 21.5], [35, 20], [35, 20]][k]!));
    corners(sample.get(107)!).forEach((p, k) => near(p, [[34.75, 38.5], [35.25, 38.5], [35, 40], [35, 40]][k]!));
  });

  it("⛔ the text: 30.0000 at the dimension's new midpoint, extents the reference application's font's", () => {
    const ours = readDwgMText(sample.get(96)!.data, true, true)!.mtext;
    const theirs = readDwgMText(oracle.get(225)!.data, true, true)!.mtext;
    expect([ours.text, ours.insertion]).toEqual(["\\A1;20.0000", [20, 46.85, 0]]);
    expect([theirs.text, theirs.insertion]).toEqual(["\\A1;30.0000", [25, 46.86925770308123, 0]]);
    const { text: _a, insertion: _b, ...ourRest } = ours;
    const { text: _c, insertion: _d, ...theirRest } = theirs;
    expect(theirRest).toEqual(ourRest);
    expect(mtextExtents(sample.get(96)!.data)).toEqual([2.5, 10.85, 10.85, 2.5]);
    expect(mtextExtents(oracle.get(225)!.data)).toEqual([2.538515406162465, 12.405462184873949, 12.405462184873949, 2.538515406162465]);
  });

  it("⛔ the DEFPOINTS points: the 13, 14 and 10 points, the last two moved with the stretch", () => {
    const point = (o: Obj) => readDwgSimpleEntity(o.data, true, true)!.entity.point;
    expect([97, 98, 99].map((h) => point(sample.get(h)!))).toEqual([[10, 20, 0], [30, 40, 0], [30, 45, 0]]);
    expect([226, 227, 228].map((h) => point(oracle.get(h)!))).toEqual([[10, 20, 0], [40, 40, 0], [40, 45, 0]]);
  });
});

/**
 * ⛔⛔ **THE ATTRIBUTES — every record byte-identical, CRC included.** The
 * attribute checklist was NOT reported step by step (see `docs/formats/DWG_ACCEPTANCE.md`),
 * so this is the ENCODING half only: the reference application re-wrote every
 * ATTRIB, ATTDEF, SEQEND, both `ROOM` INSERTs and `ROOM`'s definition exactly
 * as Draft wrote them — the INSERT's attribute flag and owned list, the SEQEND
 * chain, the invisible and constant flags, the missing extension dictionaries
 * included.
 */
describe("⛔⛔ the attributes — Draft's records ARE the reference application's records", () => {
  for (const handle of [59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 78, 79, 80, 81, 82, 83, 84, 85]) {
    it(`⛔ handle ${handle} is byte-identical, CRC included`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
    });
  }

  /** ⚠ Non-vacuity: what the reference application saved is the tag the screenshot shows. */
  it("⚠ the reference application's values: ROOM-1 101 / OFFICE / 120 SF, ROOM-2 102 / ROOM / 64 SF, AREA invisible", () => {
    const read = (h: number) => readDwgAttribute(oracle.get(h)!.data, true, true, true)!.attribute;
    expect([60, 61, 62, 65, 66, 67].map((h) => [read(h).tag, read(h).value, read(h).flags])).toEqual([
      ["NUMBER", "101", 0], ["NAME", "OFFICE", 0], ["AREA", "120 SF", 1],
      ["NUMBER", "102", 0], ["NAME", "ROOM", 0], ["AREA", "64 SF", 1],
    ]);
    expect([81, 82, 83, 84].map((h) => [read(h).tag, read(h).value, read(h).flags])).toEqual([
      ["NUMBER", "000", 0], ["NAME", "ROOM", 0], ["AREA", "0 SF", 1], ["LEVEL", "L1", 2],
    ]);
    expect(read(65).rotation).toBe(Math.PI / 2);
  });
});

/**
 * ⛔⛔ **THE ISLAND'S FLAG 16, WRITTEN BACK AS 16.** `dwgRefappResaveCurves` pins
 * the reference application's re-save of the OLD sample as `[1, 1]` — the flags
 * Draft wrote then. This is the first re-save of the new flags, and the
 * reference application kept them: the whole ANSI31 record is byte-identical,
 * CRC included, so an OUTERMOST path without the EXTERNAL bit is a form the
 * reference application writes itself, not one it repairs. (That it DRAWS the
 * styles by them — the island-flag checklist's steps 3 and 4 — was not
 * reported.)
 */
describe("⛔⛔ the hatches — byte-identical, the island's flag 16 kept", () => {
  for (const [handle, flags] of [
    [57, [1, 16]],
    [58, [1]],
  ] as const) {
    it(`⛔ HATCH ${handle} is byte-identical, and the reference application's path flags are ${JSON.stringify(flags)}`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
      expect(readDwgHatch(oracle.get(handle)!.data, true, true)!.hatch.paths.map((p) => p.flag)).toEqual(flags);
    });
  }
});
