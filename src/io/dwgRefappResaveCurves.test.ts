import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  dwgDataStreamEnd,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgSpline,
  readDwgStringStream,
  readDwgSystemHeader,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";

/**
 * ⛔⛔⛔ **THE REFERENCE APPLICATION'S OWN BYTES FOR DRAFT'S FIRST ELLIPSES,
 * SPLINE AND HATCHES** — the third re-save oracle.
 *
 * `fixtures/dwg/refapp-resaved-curves-AC1032.dwg` is
 * `samples/draft-written-AC1032.dwg` as merged at `db593b29`, opened in the
 * reference application's 2027 release on 2026-09-23 — `AUDIT` *"Total
 * errors found 0 fixed 0"*, `LIST` on the two ellipses and the spline, `AREA`
 * on both hatches — and written back with `SAVEAS` as AC1032. See
 * `fixtures/dwg/PROVENANCE.md`. Every handle Draft wrote survived, so each
 * record can be put beside the reference application's re-encoding of it.
 *
 * ## ⚠⚠ WHAT THIS PROVES, AND THE CHAIN IT RESTS ON
 *
 * The comparison is against the COMMITTED SAMPLE, which `dwgExport.test.ts`
 * holds byte-for-byte equal to what `exportDwg` writes today — the chain the
 * two earlier re-save tests use. ⚠ A re-save is the reference application
 * re-ENCODING what it read: identity says it spells a value the way Draft does,
 * and the `LIST` and `AREA` readings (`docs/formats/DWG_ACCEPTANCE.md`) are the half that
 * says it understood it.
 *
 * ## What the comparison found, 2026-09-23
 *
 * | record | handle | result |
 * |---|---|---|
 * | ELLIPSE, closed | 54 | **byte-identical**, CRC included — the 0-to-2π spelling no real file had |
 * | ELLIPSE, arc | 55 | **byte-identical**, CRC included |
 * | SPLINE | 56 | **byte-identical**, CRC included — the Bézier-form knots and all ten control points |
 * | HATCH `ANSI31` | 57 | ⛔ **one field differed, a Draft DEFECT, fixed**: the second gradient colour. Every other field — paths, island style, pattern block, definition line and its origin, seed, strings, handles — identical |
 * | HATCH `SOLID` | 58 | ⛔ the same one field, the same defect; everything else identical |
 *
 * ⛔⛔ **The defect.** §20.4.75's non-gradient block carries two colours, and the
 * corpus's is blue and yellow — `0xC20000FF`, `0xC2FFFF00`, 168 of 185. The
 * second was hand-converted from its signed decode to `0xC3000000`, the ACI
 * marker with index 0, and the export test pinned that same constant, so the
 * two agreed. The reference application rewrote it to `0xC2000000`. The writer
 * now carries the corpus's value, so **the committed sample's two hatches now
 * differ from this fixture in that one field and in no other** — pinned below.
 * What the reference application would write for the corrected value is not
 * measured; a re-save of the new sample settles it. ✅ It did, 2026-09-24: the
 * reference application's re-save of the new sample holds both hatches
 * byte-identical — `dwgRefappResaveDimensions.test.ts`.
 *
 * ⚠ **2026-09-23, later: a second field now differs on the ANSI31, by a CHANGE
 * rather than a defect the reference application exposed** — its island's path
 * flag, 1 in this fixture and 16 in the sample, since the DWG writer flags each
 * path by its nesting. Pinned below with `PATH_FLAGS`; the reference
 * application accepted the old value, and — measured 2026-09-24,
 * `dwgRefappResaveDimensions.test.ts` — wrote the new one back unchanged: its
 * re-save of the new sample holds `[1, 16]`, the whole record byte-identical.
 */

const ORACLE = "fixtures/dwg/refapp-resaved-curves-AC1032.dwg";
const SAMPLE = "samples/draft-written-AC1032.dwg";

interface Obj {
  type: number;
  /** The object's own bytes — preamble to the end of its handle stream. */
  data: Uint8Array;
  /** The same, with §20.2's two CRC bytes after it. */
  withCrc: Uint8Array;
}

/** Every object in a file, by handle. The walk the other re-save tests make. */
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
 * One HATCH decoded field by field — §20.1's common entity data and all of
 * §20.4.75, the fields `readDwgHatch` drops included — so two records can be
 * compared FIELD by field, and a difference named rather than located as a bit.
 */
function hatchOf(data: Uint8Array) {
  const b = new DwgBits(data);
  const size = b.ms();
  const handleStreamBits = b.mc();
  b.bb();
  b.rc();
  const handle = b.handle().value;
  const eed: number[] = [];
  for (let n = b.bs(); n !== 0; n = b.bs()) {
    b.handle();
    for (let k = 0; k < n; k++) b.rc();
    eed.push(n);
  }
  const common = {
    size,
    handleStreamBits,
    handle,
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
  const gradient = {
    isGradient: b.bl(),
    reserved: b.bl(),
    angle: b.bd(),
    shift: b.bd(),
    singleColor: b.bl(),
    tint: b.bd(),
    colors: [] as { value: number; unknownShort: number; rgb: number; ignoredByte: number }[],
  };
  for (let n = b.bl(), k = 0; k < n; k++) {
    gradient.colors.push({ value: b.bd(), unknownShort: b.bs(), rgb: b.bl(), ignoredByte: b.rc() });
  }
  const elevation = b.bd();
  const extrusion = b.bd3();
  const solid = b.b();
  const associative = b.b();
  const paths: { flag: number; lines: [number, number][][]; boundaryHandles: number }[] = [];
  for (let n = b.bl(), k = 0; k < n; k++) {
    const flag = b.bl();
    if ((flag & 2) !== 0) throw new Error(`path ${k} is a polyline path`);
    const lines: [number, number][][] = [];
    for (let m = b.bl(), j = 0; j < m; j++) {
      const kind = b.rc();
      if (kind !== 1) throw new Error(`path ${k} segment ${j} is of kind ${kind}`);
      lines.push([b.rd2(), b.rd2()]);
    }
    paths.push({ flag, lines, boundaryHandles: b.bl() });
  }
  const style = b.bs();
  const patternType = b.bs();
  let pattern: {
    angle: number;
    scale: number;
    double: number;
    lines: { angle: number; origin: [number, number]; offset: [number, number]; dashes: number[] }[];
  } | null = null;
  if (!solid) {
    pattern = { angle: b.bd(), scale: b.bd(), double: b.b(), lines: [] };
    for (let n = b.bs(), k = 0; k < n; k++) {
      const line = { angle: b.bd(), origin: b.bd2(), offset: b.bd2(), dashes: [] as number[] };
      for (let m = b.bs(), j = 0; j < m; j++) line.dashes.push(b.bd());
      pattern.lines.push(line);
    }
  }
  const pixelSize = paths.some((p) => (p.flag & 4) !== 0) ? b.bd() : null;
  const seeds: [number, number][] = [];
  for (let n = b.bl(), k = 0; k < n; k++) seeds.push(b.rd2());
  const dataEnd = b.position;
  const s = readDwgStringStream(data, true)!;
  const strings = [s.tu(), s.tu()];
  return {
    common,
    gradient,
    elevation,
    extrusion,
    solid,
    associative,
    paths,
    style,
    patternType,
    pattern,
    pixelSize,
    seeds,
    dataEnd,
    strings,
    refs: refsOf(data),
  };
}

const hex = (a: Uint8Array): string => [...a].map((b) => b.toString(16).padStart(2, "0")).join("");

const oracleBytes = new Uint8Array(readFileSync(ORACLE));
const oracle = objectsOf(oracleBytes);
const sample = objectsOf(new Uint8Array(readFileSync(SAMPLE)));

/** The corpus's second gradient colour, `0xC2FFFF00` read signed — 168 of 185. */
const CORPUS_YELLOW = -1023410432;
/**
 * What the reference application wrote in its place over Draft's old
 * `0xC3000000` — `0xC2000000`.
 */
const REFAPP_REWRITE = -1040187392;

describe("⚠ the fixture is the file its provenance names", () => {
  /*
   * ⚠ Re-pinned 2026-10-18 (was `ba0e5f4f…` as received): the saving account's
   * name was replaced by `user` at the same length and every covering checksum
   * redone — fixtures/dwg/PROVENANCE.md, "The AC1032 saves, anonymised". The
   * objects compared here did not change; Draft imports the file identically.
   */
  it("⛔ sha256 2bf228d0…, AC1032, 19,307 bytes", async () => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", oracleBytes));
    expect(hex(digest)).toBe("2bf228d0303060bf6e02a2796f3c93cd864f3c566b3983a61ad2b57f180ff603");
    expect(new TextDecoder().decode(oracleBytes.subarray(0, 6))).toBe("AC1032");
    expect(oracleBytes.length).toBe(19_307);
  });

  /**
   * ⚠ Vacuity: every handle compared below must exist in BOTH files with the
   * same type, or a comparison of `undefined` to `undefined` would pass.
   */
  it("⚠ the reference application kept all five handles, with their types", () => {
    const want: [number, number][] = [[54, 0x23], [55, 0x23], [56, 0x24], [57, 0x4e], [58, 0x4e]];
    for (const [handle, type] of want) {
      expect(sample.get(handle)?.type, `sample ${handle}`).toBe(type);
      expect(oracle.get(handle)?.type, `reference application ${handle}`).toBe(type);
    }
  });
});

describe("⛔⛔⛔ the ellipses and the spline — Draft's records ARE the reference application's records", () => {
  for (const [handle, what] of [
    [54, "the closed ellipse — the 0-to-2π sweep no real file had"],
    [55, "the elliptical arc, parameters 0 to π"],
    [56, "the spline, ten control points in Bézier form"],
  ] as const) {
    it(`⛔⛔ ${what} (handle ${handle}) is byte-identical, CRC included`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
    });
  }

  /**
   * ⚠ Non-vacuity: the reference application's bytes, read, are what the
   * `LIST` showed — so "identical" is identical to the right thing.
   */
  it("⚠ the reference application's ellipses: centres, axes, ratios and sweeps as LIST read them", () => {
    const closed = readDwgSimpleEntity(oracle.get(54)!.data, true, true)!.entity;
    expect([closed.point, closed.vector, closed.axisRatio, closed.start, closed.end]).toEqual([
      [20, 40, 0], [6, 2, 0], 0.5, 0, 2 * Math.PI,
    ]);
    const arc = readDwgSimpleEntity(oracle.get(55)!.data, true, true)!.entity;
    expect([arc.point, arc.vector, arc.axisRatio, arc.start, arc.end]).toEqual([
      [40, 40, 0], [0, 5, 0], 0.4, 0, Math.PI,
    ]);
  });

  it("⚠ the reference application's spline: degree 3 (LIST's order 4), knots 0–3 tripled, (45, 15) … (63, 25)", () => {
    const { spline, dataEnd } = readDwgSpline(oracle.get(56)!.data, true, true)!;
    expect(dataEnd).toBe(dwgDataStreamEnd(oracle.get(56)!.data, true));
    expect([spline.scenario, spline.degree, spline.rational, spline.periodic, spline.closed]).toEqual([
      1, 3, false, false, false,
    ]);
    expect(spline.knots).toEqual([0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3]);
    expect(spline.controlPoints.length).toBe(10);
    expect(spline.controlPoints[0]).toEqual([45, 15, 0]);
    expect(spline.controlPoints[9]).toEqual([63, 25, 0]);
    expect(spline.fitPoints).toEqual([]);
  });
});

/**
 * ⛔ **The ISLAND's path flag — the second field the sample no longer shares
 * with this fixture, since 2026-09-23.** Draft wrote every boundary path
 * EXTERNAL (1), and the reference application's re-save kept that: `[1, 1]` on
 * the ANSI31. The DWG writer now flags each path by its nesting, as the corpus
 * does on all 39 of its depth-1 islands (flag 16 and nothing else) and as the
 * DXF writer does, so the sample's island is OUTERMOST: `[1, 16]`. A flag-1
 * island is what a reader applying the island style by flag draws as `normal`
 * whatever the style (`hatchFidelity.test.ts`, 5.). Both values are pinned
 * below. ✅ What the reference application writes for the new one was measured
 * 2026-09-24 from its re-save of the new sample: `[1, 16]`, kept —
 * `dwgRefappResaveDimensions.test.ts`. The SOLID triangle has one path and its
 * flag is unchanged.
 */
const PATH_FLAGS = {
  57: { draft: [1, 16], refappResaveOfTheOldSample: [1, 1] },
  58: { draft: [1], refappResaveOfTheOldSample: [1] },
} as const;

describe("⛔⛔ the hatches — every field the reference application's, but the two Draft has changed since", () => {
  for (const [handle, what] of [
    [57, "the ANSI31 hatch with its island"],
    [58, "the SOLID triangle"],
  ] as const) {
    /**
     * ⛔⛔ Everything a hatch is — its boundary, its island, its island style,
     * its pattern block and definition line through the origin, its seed, its
     * two strings, its handle stream — compared field by field, with ONLY the
     * second gradient colour and the path FLAGS set aside, each pinned on its
     * own below.
     */
    it(`⛔⛔ ${what} (handle ${handle}): identical in every field but the second gradient colour and the path flags`, () => {
      const ours = hatchOf(sample.get(handle)!.data);
      const theirs = hatchOf(oracle.get(handle)!.data);
      const without = (h: ReturnType<typeof hatchOf>) => ({
        ...h,
        gradient: { ...h.gradient, colors: h.gradient.colors.map((c, i) => (i === 1 ? { ...c, rgb: 0 } : c)) },
        paths: h.paths.map((p) => ({ ...p, flag: -1 })),
      });
      expect(without(ours)).toEqual(without(theirs));
      // ⚠ And the rest of the object's bytes match too: the same length, and
      // both BL colours at full width, so no field after it moved.
      expect(sample.get(handle)!.data.length).toBe(oracle.get(handle)!.data.length);
    });

    it(`⛔ ${what} (handle ${handle}): Draft's second colour is the corpus's yellow; the reference application's re-save holds its rewrite of the old ByBlock`, () => {
      expect(hatchOf(sample.get(handle)!.data).gradient.colors[1]!.rgb).toBe(CORPUS_YELLOW);
      expect(hatchOf(oracle.get(handle)!.data).gradient.colors[1]!.rgb).toBe(REFAPP_REWRITE);
      // ⚠ The first colour, which Draft always had right, is the reference
      // application's too.
      expect(hatchOf(oracle.get(handle)!.data).gradient.colors[0]!.rgb).toBe(-1040187137);
    });

    it(`⛔ ${what} (handle ${handle}): Draft's path flags are the nesting's; the reference application's re-save holds the old all-EXTERNAL ones`, () => {
      expect(hatchOf(sample.get(handle)!.data).paths.map((p) => p.flag)).toEqual(PATH_FLAGS[handle].draft);
      expect(hatchOf(oracle.get(handle)!.data).paths.map((p) => p.flag)).toEqual(
        PATH_FLAGS[handle].refappResaveOfTheOldSample,
      );
    });
  }

  /**
   * ⚠ Non-vacuity: what the reference application saved is the hatch that was
   * measured — an `AREA` of 104 is the rectangle less its island, so the
   * island's path must be the second one and the style must leave it empty.
   */
  it("⚠ the reference application's ANSI31: two paths, island style normal, one family at 45° through (30, 2)", () => {
    const h = hatchOf(oracle.get(57)!.data);
    expect([h.solid, h.associative, h.style, h.patternType, h.paths.length]).toEqual([0, 0, 0, 1, 2]);
    expect(h.paths.map((p) => [p.flag, p.lines.length, p.boundaryHandles])).toEqual([[1, 4, 0], [1, 4, 0]]);
    expect(h.pattern!.lines.length).toBe(1);
    expect(h.pattern!.lines[0]!.origin).toEqual([30, 2]);
    expect(h.pattern!.lines[0]!.angle).toBeCloseTo(Math.PI / 4, 15);
    expect(h.seeds).toEqual([[0, 0]]);
    expect(h.strings).toEqual(["LINEAR", "ANSI31"]);
  });

  it("⚠ the reference application's SOLID: one path, no pattern block, named SOLID", () => {
    const h = hatchOf(oracle.get(58)!.data);
    expect([h.solid, h.pattern, h.paths.length, h.strings]).toEqual([1, null, 1, ["LINEAR", "SOLID"]]);
  });
});
