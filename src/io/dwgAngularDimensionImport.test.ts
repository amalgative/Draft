import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dwgDimensionKindEntity, importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import { exportDwg } from "./dwgExport";
import {
  dwgDataStreamEnd,
  dwgFormatOf,
  readDwgDimension,
  readDwgDimensionRecord,
  readDwgEntryName,
  readDwgObjectHead,
  type DwgObjectFormat,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgBitRun, writeDwgBitRun, writeDwgObject, writeDwgStringStream } from "./convert/dwgStringStream";
import { openDwgObjects } from "./__fixtures__/dwgObjects";
import { EZDXF_ANGULAR_RECORDS } from "./__fixtures__/ezdxfAngularDimensions";
import { createDrawing } from "../engine/scene/drawing";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_DIM_STYLE_ID, defaultDimStyles } from "../engine/scene/dimStyle";
import type { Entity } from "../engine/scene/entity";
import { JOB, corpusPath, itPrivate, privatePath, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **DWG ANGULAR DIMENSIONS INTO DRAFT — §20.4.27's TWO-LINE and §20.4.26's
 * THREE-POINT record** (0.6.7). Until then `importDwg` counted both unmapped,
 * with radius, diameter and ordinate, while `dxfImport` read all five; both
 * now go through `dimensionFromDefinition`.
 *
 * ## ⚠⚠ THE ORACLES, AND WHAT EACH ONE CAN SEE
 *
 * 1. **ezdxf 1.4.4's own records** (`EZDXF_ANGULAR_RECORDS`) — the points
 *    an independent writer put in each group, with ezdxf's own measurement
 *    and the arc its renderer drew. A DWG record is built from the SAME group
 *    values, field for field, and must import as the DXF record does and as
 *    ezdxf reads it. ⚠ ezdxf cannot read a DWG, so what it witnesses is the
 *    MEANING of each lettered point — which §20.4.26/§20.4.27 letter as the
 *    DXF groups — not the bits.
 * 2. **The ODA specification's field lists, written out here by hand** — not
 *    through `writeDwgDimension`, the entity writer — for AC1015, AC1018,
 *    AC1021, AC1024 and AC1032: the version gates of §20.4.1 and §20.4.22, a
 *    `T` user text before R2007 and a string stream from it, `RL` and `MC`
 *    framing. §20.1's completeness boundary says the reader consumed every
 *    field from the right bits. ⚠ The bit primitives and the R2010+ framing
 *    are Draft's (`DwgBitWriter`, `writeDwgObject`), each measured against
 *    real objects elsewhere; the FIELD ORDER is not, and the ACadSharp DWG
 *    reader (MIT) reads both records in this order.
 * 3. **Draft's writer → Draft's reader**, a whole AC1032 file — which compares
 *    the reader with the writer and so cannot see a slot both get wrong the
 *    same way; oracles 1 and 2 are what can.
 *
 * ⛔ **Not here: a DWG written by another application.** No such file with an
 * angular dimension exists on the machine this was written on — every
 * DIMENSION in the private corpus and in `fixtures/dwg/` is LINEAR — and the
 * last test is the tripwire that says so, and fails the day one arrives.
 */

type P2 = [number, number];
type P3 = [number, number, number];

/** One record's fields, as §20.4.22 and §20.4.23/§20.4.26–§20.4.29 list them. */
interface SpecAngular {
  type: 0x14 | 0x17 | 0x18 | 0x19 | 0x1a;
  handle: number;
  layer: number;
  dimStyle: number;
  block: number;
  userText: string;
  textMidpoint: P2;
  measurement: number;
  p10: P3;
  p13: P3;
  p14: P3;
  p15: P3;
  /** §20.4.27's `16-pt`, a `2RD`; ANG2LN only. */
  p16: P2;
  /** §20.4.23's `Flags 2`; ORDINATE only. */
  flags2?: number;
}

/**
 * **One DIMENSION object, written field by field from the ODA specification**
 * — §20.1's framing, §20.4.1's common entity data, §20.4.22's common dimension
 * data and §20.4.26's or §20.4.27's tail — at any version from R2000.
 *
 * ⚠ Model space (entmode 2), no reactors, ByLayer everything, so the handle
 * stream holds only what §20.4.1 makes unconditional: the R2000 XDICTIONARY
 * (null), the LAYER, then §20.4.22's DIMSTYLE and anonymous BLOCK.
 */
function specObject(v: DwgObjectFormat, r2013: boolean, d: SpecAngular): Uint8Array {
  const data = new DwgBitWriter();
  // §20.4.1, after the type.
  data.handle(0, d.handle);
  data.bs(0); // EED: none
  data.b(0); // no graphic
  data.bb(2); // entmode: model space
  data.bl(0); // reactors
  if (v.r2004) data.b(1); // R2004+: XDic missing
  if (r2013) data.b(0); // R2013+: has DS binary data
  if (!v.r2004) data.b(1); // R13–R2000: nolinks
  data.bs(256); // colour ByLayer — R2000's CMC index, R2004+'s ENC with no flags
  data.bd(1); // linetype scale
  data.bb(0); // linetype ByLayer
  data.bb(0); // plot style ByLayer
  if (v.r2007) {
    data.bb(0); // material ByLayer
    data.rc(0); // shadow flags
  }
  if (v.r2010) for (let k = 0; k < 3; k++) data.b(0); // visual styles
  data.bs(0); // invisibility
  data.rc(29); // lineweight ByLayer
  // §20.4.22.
  if (v.r2010) data.rc(0); // version
  data.bd3([0, 0, 1]); // extrusion
  data.rd2(d.textMidpoint);
  data.bd(0); // elevation
  data.rc(10); // Flags 1
  if (!v.r2007) data.t(d.userText); // ⚠ R2007+: in the string stream
  data.bd(0); // text rotation
  data.bd(0); // horizontal direction
  data.bd3([1, 1, 1]); // insert scale
  data.bd(0); // insert rotation
  data.bs(5); // attachment
  data.bs(1); // linespacing style
  data.bd(1); // linespacing factor
  data.bd(d.measurement);
  if (v.r2007) for (let k = 0; k < 3; k++) data.b(0); // unknown, flip arrow 1, flip arrow 2
  data.rd2([0, 0]); // 12-pt
  if (d.type === 0x17) {
    // §20.4.26: 10, 13, 14, 15.
    data.bd3(d.p10);
    data.bd3(d.p13);
    data.bd3(d.p14);
    data.bd3(d.p15);
  } else if (d.type === 0x18) {
    // §20.4.27: a `2RD` 16, then 13, 14, 15, 10.
    data.rd2(d.p16);
    data.bd3(d.p13);
    data.bd3(d.p14);
    data.bd3(d.p15);
    data.bd3(d.p10);
  } else if (d.type === 0x14) {
    // §20.4.23: 10, 13, 14, `Flags 2`.
    data.bd3(d.p10);
    data.bd3(d.p13);
    data.bd3(d.p14);
    data.rc(d.flags2 ?? 0);
  } else if (d.type === 0x19) {
    // §20.4.28: 10, 15, leader length.
    data.bd3(d.p10);
    data.bd3(d.p15);
    data.bd(0);
  } else {
    // §20.4.29: 15, 10, leader length.
    data.bd3(d.p15);
    data.bd3(d.p10);
    data.bd(0);
  }
  const handles = new DwgBitWriter();
  if (!v.r2004) handles.handle(3, 0); // R2000: the XDICTIONARY handle is always there
  handles.handle(5, d.layer);
  handles.handle(5, d.dimStyle);
  handles.handle(5, d.block);
  const strings = v.r2007 ? [d.userText] : [];
  if (v.r2010) return writeDwgObject({ type: d.type, data: dwgBitRun(data), strings, handles: dwgBitRun(handles) });

  // R2000–R2007: MS | BS type | RL endbit | data [| string stream] | handles | pad.
  const tail = new DwgBitWriter();
  writeDwgBitRun(tail, dwgBitRun(data));
  if (v.r2007) writeDwgStringStream(tail, strings);
  const body = new DwgBitWriter();
  body.bs(d.type);
  // ⚠ `endbit` counts from the bit after the MS to the handle stream's first.
  body.rl(body.position + 32 + tail.position);
  writeDwgBitRun(body, dwgBitRun(tail));
  writeDwgBitRun(body, dwgBitRun(handles));
  while (body.position & 7) body.b(0);
  const out = new DwgBitWriter();
  out.ms(body.position / 8);
  writeDwgBitRun(out, dwgBitRun(body));
  return out.bytes();
}

const VERSIONS = ["AC1015", "AC1018", "AC1021", "AC1024", "AC1032"] as const;
const R2013 = (version: string) => version === "AC1027" || version === "AC1032";

type Dim = DimensionEntityFields & Entity;
let serial = 0;
const nextId = () => `a${++serial}`;
/** A record read the way `importDwg` reads it, then mapped the way it maps it. */
function readSpec(version: string, d: SpecAngular) {
  const v = dwgFormatOf(version);
  const bytes = specObject(v, R2013(version), d);
  const read = readDwgDimensionRecord(bytes, v, R2013(version));
  const entity = read ? (dwgDimensionKindEntity(read, "0", nextId) as Dim | null) : null;
  return { bytes, v, read, entity };
}
/** The fields that make a dimension what it is — everything but its id and layer. */
const essence = (d: DimensionEntityFields) => ({
  dimType: d.dimType,
  origin1: d.origin1,
  origin2: d.origin2,
  linePoint: d.linePoint,
  vertex: d.vertex,
  axis: d.axis,
  measurement: d.measurement,
  textOverride: d.textOverride,
  styleId: d.styleId,
});

const groups = (record: [number, string][]) => {
  const at = (code: number): P3 => {
    const x = record.find(([c]) => c === code);
    const y = record.find(([c]) => c === code + 10);
    return [Number(x?.[1] ?? 0), Number(y?.[1] ?? 0), 0];
  };
  return { at, text: record.find(([c]) => c === 1)?.[1] ?? "" };
};
/** ezdxf's record as the DWG record of the same kind, every lettered point in its slot. */
function specOf(label: string, overrides: Partial<SpecAngular> = {}): SpecAngular {
  const f = EZDXF_ANGULAR_RECORDS.find((r) => r.name === label)!;
  const g = groups(f.record);
  const p16 = g.at(16);
  const p11 = g.at(11);
  return {
    type: f.ezdxf.type === 37 ? 0x17 : 0x18,
    handle: 0x2a0,
    layer: 0x10,
    dimStyle: 0x4f,
    block: 0x2a1,
    userText: g.text,
    textMidpoint: [p11[0], p11[1]],
    measurement: (f.ezdxf.measurement * Math.PI) / 180,
    p10: g.at(10),
    p13: g.at(13),
    p14: g.at(14),
    p15: g.at(15),
    p16: [p16[0], p16[1]],
    ...overrides,
  };
}

const DXF_HEAD = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
const dxfOf = (record: [number, string][]) =>
  [...DXF_HEAD, "0", "DIMENSION", ...record.flatMap(([c, v]) => [String(c), v]), "0", "ENDSEC", "0", "EOF"].join("\n");
const dxfDimension = (label: string): Dim => {
  const record = EZDXF_ANGULAR_RECORDS.find((r) => r.name === label)!.record;
  const dims = importDxf(dxfOf(record), nextId).entities.filter((e) => e.type === "dimension") as Dim[];
  expect(dims, label).toHaveLength(1);
  return dims[0]!;
};

const DEG = 180 / Math.PI;
const near = (a: { x: number; y: number } | undefined, b: number[] | null | undefined, what: string) => {
  expect(a, what).toBeDefined();
  expect(a!.x, what).toBeCloseTo(b![0]!, 9);
  expect(a!.y, what).toBeCloseTo(b![1]!, 9);
};

const TWO_LINE = ["twoLine45", "twoLineVirtual60", "twoLineOpposite", "twoLineAdjacent", "twoLineReversedText"];
const THREE_POINT = ["threePoint120", "threePoint45Text"];
/** Where ezdxf's rule — first line's direction to the second's — and the arc point agree. */
const EZDXF_AGREES = ["twoLine45", "twoLineVirtual60", "twoLineReversedText", ...THREE_POINT];

describe("⛔⛔ ezdxf's angular records, as DWG records: the DXF reader's answer and ezdxf's", () => {
  it("⛔⛔ every one, at every version, imports EXACTLY as its DXF twin does", () => {
    /**
     * ⚠⚠ **Both doors, one drawing.** The DWG record holds the DXF record's
     * points in §20.4.26's and §20.4.27's slots, so the two readers must
     * agree to the bit — and they share `dimensionFromDefinition`, so a
     * difference here is a slot read from the wrong place, never a
     * difference of opinion.
     */
    for (const label of [...TWO_LINE, ...THREE_POINT]) {
      const twin = essence(dxfDimension(label));
      for (const version of VERSIONS) {
        const { entity } = readSpec(version, specOf(label));
        expect(entity, `${label} ${version}`).not.toBeNull();
        expect(essence(entity!), `${label} ${version}`).toEqual(twin);
      }
    }
  });

  it("⛔ the vertex is ezdxf's arc centre, the arc point its 16 (two-line) or 10 (three-point), the legs on their lines", () => {
    for (const version of VERSIONS) {
      for (const label of [...TWO_LINE, ...THREE_POINT]) {
        const ez = EZDXF_ANGULAR_RECORDS.find((r) => r.name === label)!.ezdxf;
        const d = readSpec(version, specOf(label)).entity!;
        expect(d.dimType, label).toBe("angular");
        near(d.vertex, ez.arc, `${label} ${version} vertex`);
        near(d.linePoint, ez.type === 37 ? ez.p10 : ez.p16, `${label} ${version} arc point`);
        // ⚠ The arc ezdxf drew passes through Draft's arc point at ezdxf's radius.
        expect(Math.hypot(d.linePoint.x - ez.arc![0]!, d.linePoint.y - ez.arc![1]!), label).toBeCloseTo(
          ez.type === 37 ? Math.hypot(ez.p10![0]! - ez.arc![0]!, ez.p10![1]! - ez.arc![1]!) : ez.arc![2]!,
          9,
        );
        if (ez.type === 37) {
          near(d.origin1, ez.p13, `${label} leg 1`);
          near(d.origin2, ez.p14, `${label} leg 2`);
        } else {
          // ⚠ Each leg on its OWN line: the first on 13→14, the second on 15→10.
          const off = (o: { x: number; y: number }, p: number[], q: number[]) =>
            Math.abs((o.x - p[0]!) * (q[1]! - p[1]!) - (o.y - p[1]!) * (q[0]! - p[0]!)) /
            ((q[0]! - p[0]!) ** 2 + (q[1]! - p[1]!) ** 2);
          expect(off(d.origin1, ez.p13!, ez.p14!), `${label} leg 1 off line 1`).toBeLessThan(1e-12);
          expect(off(d.origin2, ez.p15!, ez.p10!), `${label} leg 2 off line 2`).toBeLessThan(1e-12);
        }
      }
    }
  });

  it("⛔ the angle is ezdxf's wherever ezdxf's rule and the arc point agree — and the arc point's quadrant where not", () => {
    for (const version of VERSIONS) {
      for (const label of EZDXF_AGREES) {
        const ez = EZDXF_ANGULAR_RECORDS.find((r) => r.name === label)!.ezdxf;
        const d = readSpec(version, specOf(label)).entity!;
        expect(d.measurement * DEG, `${label} ${version}`).toBeCloseTo(ez.measurement, 9);
        expect(measureDimension(d) * DEG, `${label} ${version}`).toBeCloseTo(ez.measurement, 9);
      }
      // ⚠ ezdxf reads 45° for both; the quadrant 16 is in says 45° and 135°
      // (`dxfDimensionAngles.test.ts` derives both from the lines).
      expect(readSpec(version, specOf("twoLineOpposite")).entity!.measurement * DEG).toBeCloseTo(45, 9);
      expect(readSpec(version, specOf("twoLineAdjacent")).entity!.measurement * DEG).toBeCloseTo(135, 9);
    }
  });

  it("⛔ text overrides: ezdxf's `CHECK` and `<> DEG` come through; `<>` alone is no override", () => {
    const expected: Record<string, string | undefined> = {
      twoLine45: undefined,
      twoLineVirtual60: undefined,
      twoLineOpposite: undefined,
      twoLineAdjacent: undefined,
      twoLineReversedText: "<> DEG",
      threePoint120: undefined,
      threePoint45Text: "CHECK",
    };
    for (const version of VERSIONS) {
      for (const [label, text] of Object.entries(expected)) {
        expect(readSpec(version, specOf(label)).entity!.textOverride, `${label} ${version}`).toBe(text);
      }
      // ⚠ An EMPTY user text is the DWG's usual "just the measurement".
      expect(readSpec(version, specOf("threePoint120", { userText: "" })).entity!.textOverride, version).toBeUndefined();
    }
  });
});

describe("⛔⛔ every field of both records, at five versions — read from the right bits", () => {
  for (const version of VERSIONS) {
    it(`${version}: points, user text and DIMSTYLE exactly, and the data stream read to its end`, () => {
      for (const label of ["twoLineReversedText", "threePoint45Text"]) {
        const spec = specOf(label, { userText: `${label} ü 30°` });
        const { bytes, v, read } = readSpec(version, spec);
        expect(read, `${label} ${version}`).not.toBeNull();
        expect(read!.common.type).toBe(spec.type);
        expect(read!.common.handle).toBe(spec.handle);
        expect(read!.dimension.userText, `${label} ${version}`).toBe(spec.userText);
        expect(read!.dimension.textMidpoint).toEqual(spec.textMidpoint);
        expect(read!.dimension.measurement).toBe(spec.measurement);
        expect(read!.dimension.insertionPoint).toEqual([0, 0]);
        expect(read!.body).toEqual(
          spec.type === 0x17
            ? { type: 0x17, p10: spec.p10, p13: spec.p13, p14: spec.p14, p15: spec.p15 }
            : { type: 0x18, p16: spec.p16, p13: spec.p13, p14: spec.p14, p15: spec.p15, p10: spec.p10 },
        );
        // ⚠ §20.4.22's first common handle: the DIMSTYLE, not the BLOCK after it.
        expect(read!.dimStyle, `${label} ${version}`).toBe(spec.dimStyle);
        /**
         * ⚠⚠ **§20.1's completeness boundary.** From R2007 the data stream
         * ends one bit before the handles and the string stream sits in
         * between; before it, the data stream ends AT the handles. A field
         * skipped or invented lands anywhere else.
         */
        const handlesAt = readDwgObjectHead(new DwgBits(bytes), v)!.handlesAt;
        if (v.r2007) expect(read!.dataEnd + read!.stringStreamBits, `${label} ${version}`).toBe(dwgDataStreamEnd(bytes, v));
        else expect(read!.dataEnd, `${label} ${version}`).toBe(handlesAt);
      }
    });
  }

  it("⚠ AC1021 carries §20.4.22's three R2007+ bits — a reader gating them on R2010 misreads every point after", () => {
    /**
     * ⚠⚠ `readDwgDimensionRecord` gated them on R2010+ — the writer's gate —
     * until 0.6.7, when `importDwg` started reading through it. Every caller
     * then passed an R2010+ format; an AC1021 angular would have come in with
     * its 12-pt and every point after it read three bits late.
     */
    const spec = specOf("threePoint120");
    const { read } = readSpec("AC1021", spec);
    expect([read!.dimension.unknownBit, read!.dimension.flipArrow1, read!.dimension.flipArrow2]).toEqual([false, false, false]);
    expect(read!.body).toEqual({ type: 0x17, p10: spec.p10, p13: spec.p13, p14: spec.p14, p15: spec.p15 });
  });
});

describe("⛔ radius, diameter and ordinate — unread until 0.6.7 as well, and read the DXF reader's way", () => {
  /**
   * ⚠ The same oracle as the angular suite's second, and its limit: the field
   * ORDER is §20.4.23/§20.4.28/§20.4.29's, written by hand, and the MEANING of
   * each point is the DXF reader's, which `dxfDimensionKindsImport.test.ts`
   * holds to ezdxf's records. A DXF twin carrying the same points in the same
   * groups must import identically.
   */
  const pt = (code: number, p: P3 | P2): [number, string][] => [[code, String(p[0])], [code + 10, String(p[1])], [code + 20, "0"]];
  const twin = (flags70: number, points: [number, P3 | P2][], measurement: number): Dim => {
    const record: [number, string][] = [
      [8, "0"], [2, "*D1"], [3, "Standard"], [70, String(flags70)], [1, "<>"], [42, String(measurement)],
      ...points.flatMap(([c, p]) => pt(c, p)),
    ];
    const dims = importDxf(dxfOf(record), nextId).entities.filter((e) => e.type === "dimension") as Dim[];
    expect(dims).toHaveLength(1);
    return dims[0]!;
  };
  const base = { handle: 0x2b0, layer: 0x10, dimStyle: 0x4f, block: 0x2b1, userText: "", p13: [0, 0, 0] as P3, p14: [0, 0, 0] as P3, p16: [0, 0] as P2 };
  const CASES: { label: string; spec: SpecAngular; dxf: Dim; expected: Partial<DimensionEntityFields> }[] = [
    {
      label: "radius",
      spec: { ...base, type: 0x19, p10: [60, 20, 0], p15: [70, 20, 0], textMidpoint: [75, 20], measurement: 10 },
      dxf: twin(4 | 32, [[10, [60, 20, 0]], [15, [70, 20, 0]], [11, [75, 20]]], 10),
      expected: { dimType: "radial", vertex: { x: 60, y: 20 }, origin1: { x: 70, y: 20 }, linePoint: { x: 75, y: 20 }, measurement: 10 },
    },
    {
      label: "diameter",
      spec: { ...base, type: 0x1a, p10: [90, 20, 0], p15: [110, 20, 0], textMidpoint: [105, 20], measurement: 20 },
      dxf: twin(3 | 32, [[10, [90, 20, 0]], [15, [110, 20, 0]], [11, [105, 20]]], 20),
      expected: { dimType: "diameter", vertex: { x: 100, y: 20 }, origin1: { x: 110, y: 20 }, linePoint: { x: 105, y: 20 }, measurement: 20 },
    },
    {
      label: "ordinate X",
      spec: { ...base, type: 0x14, p10: [0, 0, 0], p13: [20, 60, 0], p14: [20, 70, 0], p15: [0, 0, 0], flags2: 1, textMidpoint: [20, 72], measurement: 20 },
      dxf: twin(6 | 32 | 64, [[10, [0, 0, 0]], [13, [20, 60, 0]], [14, [20, 70, 0]], [11, [20, 72]]], 20),
      expected: { dimType: "ordinate", axis: "horizontal", origin1: { x: 20, y: 60 }, origin2: { x: 0, y: 0 }, linePoint: { x: 20, y: 70 }, measurement: 20 },
    },
    {
      label: "ordinate Y",
      spec: { ...base, type: 0x14, p10: [0, 0, 0], p13: [20, 60, 0], p14: [30, 60, 0], p15: [0, 0, 0], flags2: 0, textMidpoint: [32, 60], measurement: 60 },
      dxf: twin(6 | 32, [[10, [0, 0, 0]], [13, [20, 60, 0]], [14, [30, 60, 0]], [11, [32, 60]]], 60),
      expected: { dimType: "ordinate", axis: "vertical", origin1: { x: 20, y: 60 }, origin2: { x: 0, y: 0 }, linePoint: { x: 30, y: 60 }, measurement: 60 },
    },
  ];

  for (const { label, spec, dxf, expected } of CASES) {
    it(`${label}: at every version, its DXF twin exactly, and the drawing it describes`, () => {
      expect(dxf).toMatchObject(expected);
      for (const version of VERSIONS) {
        const { bytes, v, read, entity } = readSpec(version, spec);
        expect(entity, `${label} ${version}`).not.toBeNull();
        expect(essence(entity!), `${label} ${version}`).toEqual(essence(dxf));
        expect(entity, `${label} ${version}`).toMatchObject(expected);
        if (v.r2007) expect(read!.dataEnd + read!.stringStreamBits, `${label} ${version}`).toBe(dwgDataStreamEnd(bytes, v));
        else expect(read!.dataEnd, `${label} ${version}`).toBe(readDwgObjectHead(new DwgBits(bytes), v)!.handlesAt);
      }
    });
  }
});

describe("⛔ what cannot be held is refused and COUNTED, never dropped", () => {
  it("parallel lines, an arc point on the vertex, and a zero-length line map to nothing — `importDwg` counts each unmapped", () => {
    /**
     * ⚠ Null from `dwgDimensionKindEntity` is the branch a degenerate SOLID
     * and a LINEAR measuring nothing take: `unmapped`, which the import
     * report names (`mergeImport`'s *"Not imported: 0x18 (1)"*).
     */
    const parallel = specOf("twoLine45", { p15: [100, 5, 0], p10: [120, 5, 0] });
    const onVertex = specOf("threePoint120", { p10: [300, 0, 0] });
    const noLength = specOf("twoLine45", { p10: [100, 0, 0] });
    for (const version of VERSIONS) {
      for (const spec of [parallel, onVertex, noLength]) {
        const { read, entity } = readSpec(version, spec);
        expect(read, version).not.toBeNull();
        expect(entity, version).toBeNull();
      }
    }
  });
});

describe("⛔ Draft's writer → Draft's reader, a whole AC1032 file", () => {
  /**
   * ⚠ This compares the reader with the writer, so it cannot catch a slot both
   * get wrong the same way — the two suites above can. What it adds is the
   * whole path: the object map, `MAPPED`, the dispatch, and a DIMSTYLE that is
   * NOT `Standard`.
   */
  const drawing = createDrawing();
  const [standard] = defaultDimStyles();
  drawing.setDimStyles([...drawing.dimStyles(), { ...standard!, id: "angles", name: "Angles" }]);
  const add = (id: string, origin1: { x: number; y: number }, origin2: { x: number; y: number }, arc: { x: number; y: number }, vertex: { x: number; y: number }, opts: { textOverride?: string; styleId?: string } = {}) => {
    const fields = makeDimensionFields("angular", origin1, origin2, arc, { vertex, ...opts });
    drawing.add({ id, layerId: "0", ...fields, measurement: measureDimension(fields) } as Entity);
  };
  // A right angle at the origin; a 60° one, overridden and in its own style.
  add("q1", { x: 20, y: 0 }, { x: 0, y: 20 }, { x: 8, y: 6 }, { x: 0, y: 0 });
  add("q2", { x: 140, y: 0 }, { x: 105, y: 8.660254037844386 }, { x: 115, y: 4 }, { x: 100, y: 0 }, { textOverride: "<> TYP", styleId: "angles" });
  const out = exportDwg(drawing, { now: new Date(Date.UTC(2026, 9, 20)) });
  let k = 0;
  const imported = importDwg(out.bytes!, () => `w${++k}`)!;
  const back = imported.entities.filter((e) => e.type === "dimension") as Dim[];

  it("⛔⛔ both come back angular: vertex, legs, arc point, angle and text override", () => {
    expect([0x17, 0x18].map((t) => imported.unmapped.get(t))).toEqual([undefined, undefined]);
    expect(back.map((d) => [d.dimType, d.vertex, d.origin1, d.origin2, d.linePoint, d.textOverride])).toEqual([
      ["angular", { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }, { x: 8, y: 6 }, undefined],
      ["angular", { x: 100, y: 0 }, { x: 140, y: 0 }, { x: 105, y: 8.660254037844386 }, { x: 115, y: 4 }, "<> TYP"],
    ]);
    expect(back[0]!.measurement).toBeCloseTo(Math.PI / 2, 12);
    expect(back[1]!.measurement).toBeCloseTo(Math.PI / 3, 12);
  });

  it("⛔ each record names its DIMSTYLE — and each dimension comes back in it", () => {
    const objs = openDwgObjects(out.bytes!);
    const dims = [...objs.objects.values()].filter((o) => o.type === 0x17);
    expect(dims).toHaveLength(2);
    const styles = dims.map((o) => {
      const h = readDwgDimensionRecord(o.bytes, objs.fmt, objs.r2013)!.dimStyle!;
      return readDwgEntryName(objs.objects.get(h)!.bytes, objs.fmt, objs.r2013);
    });
    expect(styles).toEqual(["Standard", "Angles"]);
    /**
     * ⛔ **Pinned KNOWN WRONG until 0.6.7** — both came back on Draft's default,
     * from either format, and this said so. It went red the day the readers
     * mapped the file's styles (`dimStyleImport.ts`), and is now the assertion.
     */
    expect(back.map((d) => d.styleId)).toEqual([DEFAULT_DIM_STYLE_ID, "Angles"]);
    expect(imported.dimStyles.map((s) => s.name)).toEqual(["Standard", "Angles"]);
  });
});

const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

itPrivate(
  "⛔⛔ the reference application's own bytes: the record reader's common part and DIMSTYLE on every real DIMENSION, against its DXF twin",
  TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)]),
  () => {
    /**
     * ⚠⚠ **The part of an angular record a real file CAN witness.** Every
     * real DIMENSION here is LINEAR, but §20.4.22's common data and its two
     * handles are the SAME in all seven records, and `readDwgDimensionRecord`
     * is what reads them for the angular ones. So, on the reference
     * application's bytes (AC1024 and AC1032):
     * - the record reader agrees with `readDwgDimension` — long verified
     *   against these drawings — on the common data and the points, and lands
     *   on §20.1's boundary;
     * - its DIMSTYLE handle names the style the DXF twin's group 3 names, for
     *   the same entity by HANDLE — 124 of 124 when measured, 2026-10-20.
     */
    let compared = 0;
    for (const [dwg, dxf] of TWINS) {
      const o = openDwgObjects(corpusPath(dwg));
      const ours = new Map<number, string | null>();
      for (const x of o.objects.values()) {
        if (x.type < 0x14 || x.type > 0x1a) continue;
        const record = readDwgDimensionRecord(x.bytes, o.fmt, o.r2013)!;
        const linear = readDwgDimension(x.bytes, o.fmt, o.r2013)!;
        expect(record.body.type, dwg).toBe(0x15);
        const body = record.body as Extract<typeof record.body, { type: 0x15 }>;
        expect([body.p13, body.p14, body.p10, body.rotation], dwg).toEqual([
          linear.dimension.first,
          linear.dimension.second,
          linear.dimension.definition,
          linear.dimension.rotation,
        ]);
        expect([record.dimension.userText, record.dimension.measurement, record.dimension.textMidpoint], dwg).toEqual([
          linear.dimension.userText,
          linear.dimension.measurement,
          linear.dimension.textMidpoint,
        ]);
        expect(record.dataEnd + record.stringStreamBits, dwg).toBe(dwgDataStreamEnd(x.bytes, o.fmt));
        const style = record.dimStyle === null ? undefined : o.objects.get(record.dimStyle);
        ours.set(x.handle, style ? readDwgEntryName(style.bytes, o.fmt, o.r2013) : null);
      }
      // The twin's DIMENSIONs by handle (5) and style name (3).
      const lines = (readFileSync(corpusPath(dxf), "latin1") as string).split(/\r?\n/).map((l) => l.trim());
      const theirs = new Map<number, string>();
      for (let i = 0; i + 1 < lines.length; i += 2) {
        if (lines[i] !== "0" || lines[i + 1] !== "DIMENSION") continue;
        let handle = -1;
        let style = "";
        for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
          if (lines[j] === "5") handle = parseInt(lines[j + 1]!, 16);
          if (lines[j] === "3") style = lines[j + 1]!;
        }
        theirs.set(handle, style);
      }
      expect(theirs.size, dwg).toBe(ours.size);
      for (const [handle, style] of theirs) expect(ours.get(handle), `${dwg} #${handle.toString(16)}`).toBe(style);
      compared += theirs.size;
    }
    expect(compared).toBeGreaterThan(0);
  },
  120_000,
);

/** Every `.dwg` and `.dwt` under `dir`, recursively. */
function drawingsUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir) as string[]) {
    const path = `${dir}/${name}`;
    if ((statSync(path) as { isDirectory(): boolean }).isDirectory()) out.push(...drawingsUnder(path));
    else if (/\.(dwg|dwt)$/i.test(name)) out.push(path);
  }
  return out;
}

itPrivate(
  "⛔ TRIPWIRE: no drawing another application wrote holds a DWG angular dimension — yet",
  [corpusPath()],
  () => {
    /**
     * ⚠⚠ **The witness this file does not have.** Measured 2026-10-20: every
     * DIMENSION in the private corpus and in `fixtures/dwg/` is §20.4.24's
     * LINEAR. So nothing here shows the reference application's own spelling
     * of an ANG2LN or ANG3PT record. **The day one arrives this fails** — and
     * that drawing is the oracle to add above, ahead of anything Draft wrote.
     */
    const library = privatePath("library/").replace(/\/$/, "");
    const files = [
      ...drawingsUnder(corpusPath().replace(/\/$/, "")),
      ...(existsSync(library) ? drawingsUnder(library) : []),
      ...drawingsUnder("fixtures/dwg"),
    ];
    expect(files.length).toBeGreaterThan(0);
    const angular: string[] = [];
    let linear = 0;
    for (const file of files) {
      if (!existsSync(file)) continue;
      for (const o of openDwgObjects(file).objects.values()) {
        if (o.type === 0x15) linear++;
        if (o.type === 0x17 || o.type === 0x18) angular.push(file);
      }
    }
    // ⚠ The instrument first: a walk that saw no DIMENSION at all proves nothing.
    expect(linear).toBeGreaterThan(0);
    expect(angular, "a drawing with a DWG angular dimension has arrived — make it this file's oracle").toEqual([]);
  },
  120_000,
);
