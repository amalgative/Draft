import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dwgExportDegraded, exportDwg, hasDwgContent } from "./dwgExport";
import { importDwg } from "./dwgImport";
import {
  assembleDwgSection,
  dwgDataStreamEnd,
  readDwgArc,
  readDwgCommonEntity,
  readDwgDimensionRecord,
  readDwgEntityHandles,
  readDwgMText,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgStringStream,
  readDwgSystemHeader,
  type DwgDimensionRecordBody,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { DWG_DIMENSION_FLAGS1, dwgDimensionRecord, dwgDimensionTextAnchor } from "./dwgExportDimensions";
import {
  DWG_DIMENSION_SAMPLE_WHEN,
  dwgDimensionSampleBytes,
  dwgDimensionSampleDrawing,
} from "./__fixtures__/dwgDimensionSample";
import { dimensionPicture, type DimensionPart } from "../engine/export/dimensionPicture";
import { createDrawing } from "../engine/scene/drawing";
import { makeDimensionFields, type DimensionEntityFields, type DimType } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import type { Entity } from "../engine/scene/entity";
import { DEFAULT_UNITS } from "../engine/units/units";

/**
 * ⛔⛔⛔ **ALIGNED, ANGULAR, RADIUS, DIAMETER AND ORDINATE INTO A DWG**
 * (2026-10-02) — each record held to exact values, its `*D` block to Draft's
 * picture, and the whole read back through Draft's own DWG reader.
 *
 * ⚠⚠ **What this CANNOT prove, said first.** No real DWG holds any of these
 * five kinds (every DIMENSION in 46 files is linear), so nothing here is the
 * reference application's spelling. The ORDER of each record is
 * §20.4.23–§20.4.29's and the ACadSharp reader's and writer's (MIT); which
 * Draft point fills which slot is ezdxf 1.4.4's own builders' (see
 * `dwgDimensionRecord`). This file proves the writer puts the points it means
 * to in the slots it means to, and that a reader written separately reads every
 * bit of them back. Whether the reference application agrees is
 * `docs/formats/DWG_WRITER_GAPS.md` item 11's checklist, on
 * `samples/draft-written-dimensions-AC1032.dwg`.
 *
 * ⚠ Every value is asserted EXACT: a DWG `BD` carries a double bit for bit, and
 * the sample's coordinates are chosen so the record's points are exact doubles.
 */

const sample = dwgDimensionSampleDrawing();
const exported = exportDwg(sample, { now: DWG_DIMENSION_SAMPLE_WHEN, units: DEFAULT_UNITS });

function sectionsOf(bytes: Uint8Array) {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  return (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
}
function objectsOf(bytes: Uint8Array): Map<number, { type: number; data: Uint8Array }> {
  const grab = sectionsOf(bytes);
  const objects = grab("AcDb:AcDbObjects");
  const out = new Map<number, { type: number; data: Uint8Array }>();
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    const prefix = Math.floor((p.dataAt - 10) / 8);
    out.set(row.handle, { type: p.type, data: objects.subarray(row.offset, row.offset + prefix + p.size) });
  }
  return out;
}
/** An entity's references after §20.4.2's common set — its layer excluded. */
function tailOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  head.mc();
  const end = head.position + size * 8;
  const common = readDwgCommonEntity(new DwgBits(data), true, true)!;
  const bits = readDwgEntityHandles(data, true, common)!.bits;
  const out: string[] = [];
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  return out;
}
/** A LINE's two points, read field by field. */
function lineOf(data: Uint8Array): [number, number][] {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
  b.b();
  const sx = b.rd();
  const ex = b.dd(sx);
  const sy = b.rd();
  const ey = b.dd(sy);
  return [
    [sx, sy],
    [ex, ey],
  ];
}
const layerOfEntity = (data: Uint8Array): number =>
  readDwgEntityHandles(data, true, readDwgCommonEntity(new DwgBits(data), true, true)!)!.layer;

const objects = objectsOf(exported.bytes!);
const nameOf = (data: Uint8Array) => readDwgStringStream(data, true)!.tu();
const dimensionsOf = (objs: Map<number, { type: number; data: Uint8Array }>) =>
  [...objs].filter(([, o]) => o.type >= 0x14 && o.type <= 0x1a);
const drafts = [...sample.modelSpace().all()].filter((e) => e.type === "dimension") as (DimensionEntityFields & Entity)[];
const pictureOf = (e: DimensionEntityFields) =>
  dimensionPicture(e, { dimStyle: (id) => sample.dimStyle(id), formatMeasurement: sample.formatMeasurement })!;
const dimensions = dimensionsOf(objects);
const byId = (id: string) => dimensions[drafts.findIndex((d) => d.id === id)]!;

/** A drawing of one dimension, written; its one DIMENSION read back. */
function writeOne(kind: DimType, origin1: { x: number; y: number }, origin2: { x: number; y: number }, linePoint: { x: number; y: number }, opts: { vertex?: { x: number; y: number }; axis?: "horizontal" | "vertical" } = {}) {
  const d = createDrawing();
  const fields = makeDimensionFields(kind, origin1, origin2, linePoint, opts);
  d.add({ id: "x", layerId: "0", ...fields, measurement: measureDimension(fields) } as Entity);
  const out = exportDwg(d, { now: DWG_DIMENSION_SAMPLE_WHEN });
  const objs = objectsOf(out.bytes!);
  const dims = dimensionsOf(objs);
  return { out, objs, read: dims.length === 1 ? readDwgDimensionRecord(dims[0]![1].data, true, true)! : null };
}

describe("⛔⛔ each kind's DIMENSION record — exact, slot for slot", () => {
  it("seven DIMENSIONs, of the five new types, in the drawing's order, and every one written", () => {
    expect(dimensions.map(([, o]) => o.type)).toEqual([0x16, 0x19, 0x1a, 0x17, 0x14, 0x14, 0x14]);
    expect(exported.entities).toBe(13);
    // ⚠ The one loss the sample carries ON PURPOSE: the negative ordinate.
    expect([Object.fromEntries(exported.skipped), Object.fromEntries(exported.approximated)]).toEqual([
      {},
      { dimensionOrdinateSign: 1 },
    ]);
  });

  /** Each record's tail as `readDwgDimensionRecord` reads it, against the slots `dwgDimensionRecord` names. */
  const expected: Record<string, { body: DwgDimensionRecordBody; measurement: number }> = {
    // ALIGNED: 13, 14 the origins; 10 the second origin carried onto the line
    // through (−8, 6) parallel to the diagonal — (−8, 6) + 50·(0.6, 0.8).
    d1: { body: { type: 0x16, p13: [0, 0, 0], p14: [30, 40, 0], p10: [22, 46, 0], extensionRotation: 0 }, measurement: 50 },
    // RADIUS: 10 the centre, 15 the arrowhead's point on the curve.
    d2: { body: { type: 0x19, p10: [60, 20, 0], p15: [70, 20, 0], leaderLength: 0 }, measurement: 10 },
    // DIAMETER: 15 the picked side (the text's), 10 the far end.
    d3: { body: { type: 0x1a, p15: [110, 20, 0], p10: [90, 20, 0], leaderLength: 0 }, measurement: 20 },
    // ANGULAR 3-POINT: 10 on the arc, 13 and 14 the legs' points, 15 the vertex;
    // the measurement in RADIANS.
    d4: { body: { type: 0x17, p10: [142, 9, 0], p13: [150, 0, 0], p14: [130, 20, 0], p15: [130, 0, 0] }, measurement: Math.PI / 2 },
    // ORDINATES: 10 the datum, 13 the feature, 14 the leader's end; Flags 2
    // bit 0 for an X ordinate; the measurement UNSIGNED.
    d5: { body: { type: 0x14, p10: [0, 0, 0], p13: [20, 60, 0], p14: [20, 70, 0], flags2: 1 }, measurement: 20 },
    d6: { body: { type: 0x14, p10: [0, 0, 0], p13: [20, 60, 0], p14: [30, 60, 0], flags2: 0 }, measurement: 60 },
    d7: { body: { type: 0x14, p10: [0, 0, 0], p13: [-10, 60, 0], p14: [-10, 70, 0], flags2: 1 }, measurement: 10 },
  };

  for (const [id, want] of Object.entries(expected)) {
    it(`⛔⛔ ${id} (0x${want.body.type.toString(16)}): the tail, the measurement, and the common data`, () => {
      const [, o] = byId(id);
      const read = readDwgDimensionRecord(o.data, true, true)!;
      expect(read.body).toEqual(want.body);
      expect(read.dimension.measurement).toBe(want.measurement);
      const draft = drafts.find((d) => d.id === id)!;
      const anchor = dwgDimensionTextAnchor(pictureOf(draft).geometry.text);
      expect(read.dimension).toEqual({
        versionByte: 0,
        extrusion: [0, 0, 1],
        textMidpoint: [anchor.midpoint.x, anchor.midpoint.y],
        elevation: 0,
        flags1: DWG_DIMENSION_FLAGS1,
        userText: "",
        textRotation: 0,
        horizontalDirection: 0,
        insertScale: [1, 1, 1],
        insertRotation: 0,
        attachment: anchor.attachment,
        linespacingStyle: 1,
        linespacingFactor: 1,
        measurement: want.measurement,
        unknownBit: false,
        flipArrow1: false,
        flipArrow2: false,
        insertionPoint: [0, 0],
      });
      // ⚠ ByLayer, model space — the 124 linear ones' spelling.
      expect([read.common.refs.entmode, read.common.color, read.common.lineweight]).toEqual([2, 256, 29]);
    });
  }

  it("⛔⛔ every record is read to its last bit — §20.1's string stream follows each tail exactly", () => {
    for (const [, o] of dimensions) {
      const read = readDwgDimensionRecord(o.data, true, true)!;
      expect(read.dataEnd + read.stringStreamBits).toBe(dwgDataStreamEnd(o.data, true));
      expect(read.dataEnd).toBe(readDwgStringStream(o.data, true)!.position);
    }
  });

  it("⛔ the handle tail is the DIMSTYLE then its own *D block, both code 5", () => {
    const style = [...objects].find(([, o]) => o.type === 0x45)![0];
    const headers = [...objects].filter(([, o]) => o.type === 0x31 && nameOf(o.data) === "*D").map(([h]) => h);
    expect(headers).toHaveLength(7);
    expect(dimensions.map(([, o]) => tailOf(o.data))).toEqual(headers.map((h) => [`5:${style}`, `5:${h}`]));
  });

  it("⛔ the text midpoints the anchors say — two worked by hand", () => {
    // ⚠ The radius's text sits on its landing, LEFT-anchored: attachment 4 at
    // (75, 20 + 0.6 + 2.5 / 2). The diameter's is centred over the centre.
    expect(readDwgDimensionRecord(byId("d2")[1].data, true, true)!.dimension.textMidpoint).toEqual([75, 21.85]);
    expect(readDwgDimensionRecord(byId("d2")[1].data, true, true)!.dimension.attachment).toBe(4);
    expect(readDwgDimensionRecord(byId("d3")[1].data, true, true)!.dimension.textMidpoint).toEqual([100, 21.85]);
  });
});

describe("⛔⛔ the slots a symmetric sample cannot tell apart", () => {
  it("⛔⛔ a radius's 15-point is where its arrowhead touches the curve, NOT origin1", () => {
    // ⚠ origin1 at (10, 0) fixes the radius; the placement point straight above
    // the centre puts the arrowhead at (0, 10). The sample's ray runs through
    // origin1, so there the two cannot differ.
    const { read } = writeOne("radial", { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 25 }, { vertex: { x: 0, y: 0 } });
    expect(read!.body).toEqual({
      type: 0x19,
      p10: [0, 0, 0],
      p15: [10 * Math.cos(Math.PI / 2), 10, 0],
      leaderLength: 0,
    });
    expect(read!.dimension.measurement).toBe(10);
  });

  it("⛔⛔ a diameter's 15 and 10 are the near and far ends of the ray through the placement point", () => {
    const { read } = writeOne("diameter", { x: 10, y: 0 }, { x: 10, y: 0 }, { x: -25, y: 0 }, { vertex: { x: 0, y: 0 } });
    // ⚠ Placed on the LEFT: near is (−10, 0), and origin1 — on the right — is the far end.
    expect(read!.body).toEqual({ type: 0x1a, p15: [-10, 10 * Math.sin(Math.PI), 0], p10: [10, 10 * Math.sin(2 * Math.PI), 0], leaderLength: 0 });
    expect(read!.dimension.measurement).toBe(20);
  });

  it("⛔ an aligned dimension's 10-point is on the SECOND extension line, not the first", () => {
    const { read } = writeOne("aligned", { x: 0, y: 0 }, { x: 0, y: 40 }, { x: -5, y: 10 });
    expect(read!.body).toEqual({ type: 0x16, p13: [0, 0, 0], p14: [0, 40, 0], p10: [-5, 40, 0], extensionRotation: 0 });
  });

  it("⛔ a Y ordinate's Flags 2 is 0 and an X ordinate's 1 — and the datum need not be the origin", () => {
    const y = writeOne("ordinate", { x: 7, y: 9 }, { x: 2, y: 3 }, { x: 15, y: 9 }, { axis: "vertical" });
    expect(y.read!.body).toEqual({ type: 0x14, p10: [2, 3, 0], p13: [7, 9, 0], p14: [15, 9, 0], flags2: 0 });
    expect(y.read!.dimension.measurement).toBe(6);
    const x = writeOne("ordinate", { x: 7, y: 9 }, { x: 2, y: 3 }, { x: 7, y: 15 }, { axis: "horizontal" });
    expect(x.read!.body).toEqual({ type: 0x14, p10: [2, 3, 0], p13: [7, 9, 0], p14: [7, 15, 0], flags2: 1 });
    expect(x.read!.dimension.measurement).toBe(5);
  });

  it("⛔ a reflex angle is measured as the sweep its arc point is in — in radians", () => {
    // ⚠ The arc point BELOW the vertex, outside the square corner: 270°.
    const { read } = writeOne("angular", { x: 10, y: 0 }, { x: 0, y: 10 }, { x: -6, y: -8 }, { vertex: { x: 0, y: 0 } });
    /**
     * ⚠⚠ **This pinned 13 = (10, 0), 14 = (0, 10) until 2026-10-02 — pick
     * order.** Counter-clockwise from (10, 0) to (0, 10) is 90°, so a reader
     * measuring 13 → 14 counter-clockwise (ezdxf does) read this 270° dimension
     * as 90°. The 270° sweep runs counter-clockwise from (0, 10) round to
     * (10, 0), so that is the order now (`angularLegsCcw`, by ruling).
     */
    expect(read!.body).toEqual({ type: 0x17, p10: [-6, -8, 0], p13: [0, 10, 0], p14: [10, 0, 0], p15: [0, 0, 0] });
    expect(read!.dimension.measurement).toBe(2 * Math.PI - Math.PI / 2);
  });

  it("⛔ a CLOCKWISE pick goes out counter-clockwise — 13 → 14 is the 90° it measures, not its 270° reflex", () => {
    // Picked (0, 10) first, then (10, 0); the arc point in the square corner.
    const { read } = writeOne("angular", { x: 0, y: 10 }, { x: 10, y: 0 }, { x: 7, y: 7 }, { vertex: { x: 0, y: 0 } });
    expect(read!.body).toEqual({ type: 0x17, p10: [7, 7, 0], p13: [10, 0, 0], p14: [0, 10, 0], p15: [0, 0, 0] });
    expect(read!.dimension.measurement).toBe(Math.PI / 2);
    // And the DEFPOINTS markers follow the record's own order.
    const draft = makeDimensionFields("angular", { x: 0, y: 10 }, { x: 10, y: 0 }, { x: 7, y: 7 }, { vertex: { x: 0, y: 0 } });
    expect(dwgDimensionRecord({ ...draft, measurement: measureDimension(draft) })!.points).toEqual([
      { x: 7, y: 7 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: 0, y: 0 },
    ]);
  });
});

describe("⛔⛔ each kind's *D block — Draft's picture, then the record's own points on DEFPOINTS", () => {
  const headerOf = (dimension: Uint8Array) => Number(tailOf(dimension)[1]!.split(":")[1]);
  const defpoints = [...objects].find(([, o]) => o.type === 0x33 && nameOf(o.data) === "DEFPOINTS")![0];
  const pointsOf: Record<string, number[][]> = {
    d1: [[0, 0, 0], [30, 40, 0], [22, 46, 0]],
    d2: [[60, 20, 0], [70, 20, 0]],
    d3: [[110, 20, 0], [90, 20, 0]],
    d4: [[142, 9, 0], [150, 0, 0], [130, 20, 0], [130, 0, 0]],
    d5: [[0, 0, 0], [20, 60, 0], [20, 70, 0]],
    d6: [[0, 0, 0], [20, 60, 0], [30, 60, 0]],
    d7: [[0, 0, 0], [-10, 60, 0], [-10, 70, 0]],
  };
  const typeOfPart = (p: DimensionPart) => ({ line: 0x13, arc: 0x11, solid: 0x1f, text: 0x2c })[p.kind];

  for (const draft of drafts) {
    it(`⛔⛔ ${draft.id} (${draft.dimType}): part for part, then ${pointsOf[draft.id]!.length} POINTs`, () => {
      const header = headerOf(byId(draft.id)[1].data);
      const picture = pictureOf(draft);
      const parts = picture.parts;
      const points = pointsOf[draft.id]!;
      // header, BLOCK, ENDBLK, then the picture and the points, in that order.
      const types = Array.from({ length: parts.length + points.length }, (_, k) => objects.get(header + 3 + k)!.type);
      expect(types).toEqual([...parts.map(typeOfPart), ...points.map(() => 0x1b)]);
      parts.forEach((part, k) => {
        const data = objects.get(header + 3 + k)!.data;
        expect(layerOfEntity(data), `part ${k}`).toBe(16);
        if (part.kind === "line") {
          expect(lineOf(data)).toEqual([
            [part.a.x, part.a.y],
            [part.b.x, part.b.y],
          ]);
        } else if (part.kind === "solid") {
          expect(readDwgSimpleEntity(data, true, true)!.entity.corners).toEqual(part.corners.map((c) => [c.x, c.y]));
        } else if (part.kind === "arc") {
          const arc = readDwgArc(data, true, true)!.arc;
          expect([arc.center, arc.radius]).toEqual([[part.arc.center.x, part.arc.center.y, 0], part.arc.radius]);
          // ⚠ Every angle here is already in [0, 2π) — see the reflex test below.
          expect([arc.startAngle, arc.endAngle]).toEqual([part.arc.startAngle, part.arc.endAngle]);
        } else {
          const mtext = readDwgMText(data, true, true)!.mtext;
          const anchor = dwgDimensionTextAnchor(part.text);
          expect([mtext.insertion[0], mtext.insertion[1], mtext.attachment]).toEqual([anchor.midpoint.x, anchor.midpoint.y, anchor.attachment]);
          expect(mtext.text).toBe(`\\A1;${part.text.content}`);
        }
      });
      const written = points.map((_, k) => {
        const data = objects.get(header + 3 + parts.length + k)!.data;
        expect(layerOfEntity(data)).toBe(defpoints);
        return readDwgSimpleEntity(data, true, true)!.entity.point;
      });
      expect(written).toEqual(points);
    });
  }

  it("⚠ the text each draws is Draft's — R, Ø, an angle, and the ordinate's own sign", () => {
    const texts = drafts.map((d) => pictureOf(d).geometry.text.content);
    expect(texts).toEqual(["50.0000", "R10.0000", "Ø20.0000", texts[3], "20.0000", "60.0000", "-10.0000"]);
    expect(texts[3]).toMatch(/^90/);
  });

  it("⛔ an arc below its vertex goes out with both angles in [0, 2π), the same arc", () => {
    // ⚠ Legs at −90° and 0°: the sweep STARTS at atan2's −π/2.
    const { objs } = writeOne("angular", { x: 0, y: -10 }, { x: 10, y: 0 }, { x: 12, y: -9 }, { vertex: { x: 0, y: 0 } });
    const d = createDrawing();
    const fields = makeDimensionFields("angular", { x: 0, y: -10 }, { x: 10, y: 0 }, { x: 12, y: -9 }, { vertex: { x: 0, y: 0 } });
    const picture = dimensionPicture({ ...fields, measurement: measureDimension(fields) }, { dimStyle: (id) => d.dimStyle(id), formatMeasurement: d.formatMeasurement })!;
    const drawn = picture.parts.filter((p) => p.kind === "arc").map((p) => (p as { arc: { startAngle: number; endAngle: number } }).arc);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn[0]!.startAngle).toBe(-Math.PI / 2);
    const arcs = [...objs].filter(([, o]) => o.type === 0x11).map(([, o]) => readDwgArc(o.data, true, true)!.arc);
    const wrap = (a: number) => (a < 0 ? a + Math.PI * 2 : a);
    expect(arcs.map((a) => [a.startAngle, a.endAngle])).toEqual(drawn.map((a) => [wrap(a.startAngle), wrap(a.endAngle)]));
    for (const a of arcs) for (const angle of [a.startAngle, a.endAngle]) expect(angle >= 0 && angle < Math.PI * 2).toBe(true);
  });

  it("⛔ an angular dimension's arc reaches the drawing's extents — its whole circle, as an ARC's does", () => {
    // ⚠ The 270° sweep from 90° round to 360°, radius 15: nothing but the arc's
    // circle reaches (−15, −15) — the legs, their extension lines and the text
    // all stay inside it.
    const { out } = writeOne("angular", { x: 10, y: 0 }, { x: 0, y: 10 }, { x: -9, y: 12 }, { vertex: { x: 0, y: 0 } });
    const header = readDwgHeaderSection(sectionsOf(out.bytes!)("AcDb:Header"), "AC1032").section;
    expect((header.values["EXTMIN"] as number[]).slice(0, 2)).toEqual([-15, -15]);
  });
});

describe("⛔⛔ Draft's own DWG reader takes the file back", () => {
  const nextId = () => {
    let k = 0;
    return () => `r${k++}`;
  };
  const imported = importDwg(exported.bytes!, nextId())!;

  const back = imported.entities.filter((e) => e.type === "dimension") as (DimensionEntityFields & Entity)[];

  it("⛔⛔ the ALIGNED dimension comes back an aligned dimension — origins, line point, measurement", () => {
    expect([back[0]!.dimType, back[0]!.origin1, back[0]!.origin2, back[0]!.linePoint, back[0]!.measurement]).toEqual([
      "aligned",
      { x: 0, y: 0 },
      { x: 30, y: 40 },
      { x: 22, y: 46 },
      50,
    ]);
  });

  it("⛔⛔ since 0.6.7 the other four kinds come back too — all seven, none unmapped", () => {
    /**
     * ⚠⚠ **Until 0.6.7 these four were COUNTED as not mapped** — `[3, 1, 1, 1]`
     * under 0x14, 0x17, 0x19, 0x1a — while `dxfImport` read the same kinds.
     * Now both readers map them through `dimensionFromDefinition`. ⚠ This is
     * the writer read back by its own reader: it cannot see a slot both get
     * wrong the same way. `dwgAngularDimensionImport.test.ts` holds the
     * oracles that can.
     */
    expect([0x14, 0x17, 0x19, 0x1a].map((t) => imported.unmapped.get(t))).toEqual([undefined, undefined, undefined, undefined]);
    const sent = drafts.map((d) => [d.dimType, d.origin1, d.origin2, d.vertex, d.axis, d.measurement]);
    expect(back.map((d) => [d.dimType, d.origin1, d.origin2, d.vertex, d.axis, d.measurement])).toEqual(sent);
    // ⚠ The line point is exact for the angular (on its arc), the ordinates
    // (the leader's end) and the radius; the aligned's is the dimension line's
    // own point (above), and the diameter's, text centred inside, comes back
    // at its centre — the same picture, `dimensionFromDefinition`'s `placed`.
    expect(back.map((d) => d.linePoint)).toEqual([
      { x: 22, y: 46 },
      { x: 75, y: 20 },
      { x: 100, y: 20 },
      { x: 142, y: 9 },
      { x: 20, y: 70 },
      { x: 30, y: 60 },
      { x: -10, y: 70 },
    ]);
    // ⚠ And the geometry they measure arrives whole.
    expect(imported.entities.filter((e) => e.type !== "dimension").map((e) => e.type)).toEqual([
      "line",
      "circle",
      "circle",
      "line",
      "line",
      "polyline",
    ]);
  });
});

describe("⛔⛔ what is still not written is counted, and each count is a sentence", () => {
  let serial = 0;
  const fields = (kind: DimType, over: Partial<DimensionEntityFields> = {}): Entity =>
    ({
      id: `${kind}-${serial++}`,
      layerId: "0",
      ...makeDimensionFields(kind, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 8, y: 8 }, { vertex: { x: 0, y: 0 }, measurement: 1 }),
      ...over,
    }) as unknown as Entity;

  it("exports arc length, jogged radius, center mark, and center line as exploded lines, arcs, and text", () => {
    const d = createDrawing();
    for (const kind of ["arclength", "jogged", "centermark", "centerline"] as const) d.add(fields(kind, { textOverride: "N" }));
    const out = exportDwg(d, { now: DWG_DIMENSION_SAMPLE_WHEN });
    expect(out.entities).toBe(4);
    expect(out.skipped.get("dimensionKind")).toBeUndefined();
    expect(out.approximated.get("dimensionExploded")).toBe(4);
    expect(dimensionsOf(objectsOf(out.bytes!))).toEqual([]);
    const parsed = importDwg(out.bytes!, () => d.nextId());
    expect(parsed).not.toBeNull();
    expect(parsed!.entities.length).toBeGreaterThan(0);
    const lines = dwgExportDegraded(out);
    expect(lines.some((l) => /^4 dimensions .* exported as lines, arcs, and text/.test(l)), lines.join("\n")).toBe(true);
  });

  it("⛔ a dimension Draft draws nothing for is dimensionEmpty, not written, and not content", () => {
    const d = createDrawing();
    // An aligned one between one point and itself; a radius of zero; an angle at its own leg.
    d.add(fields("aligned", { origin2: { x: 10, y: 0 } }));
    d.add(fields("radial", { origin1: { x: 0, y: 0 } }));
    d.add(fields("diameter", { vertex: undefined }));
    d.add(fields("angular", { origin1: { x: 0, y: 0 } }));
    expect(hasDwgContent(d)).toBe(false);
    const out = exportDwg(d, { now: DWG_DIMENSION_SAMPLE_WHEN });
    expect([out.entities, Object.fromEntries(out.skipped)]).toEqual([0, { dimensionEmpty: 4 }]);
    const lines = dwgExportDegraded(out);
    expect(lines.some((l) => /^4 dimensions measured nothing Draft could draw, and were not written/.test(l)), lines.join("\n")).toBe(true);
    // ⚠ No DEFPOINTS layer when no dimension went out.
    expect([...objectsOf(out.bytes!)].filter(([, o]) => o.type === 0x33 && nameOf(o.data) === "DEFPOINTS")).toEqual([]);
  });

  it("⛔ each new kind is content on its own", () => {
    for (const kind of ["aligned", "angular", "radial", "diameter", "ordinate"] as const) {
      const d = createDrawing();
      d.add(fields(kind, { axis: "horizontal" }));
      expect(hasDwgContent(d), kind).toBe(true);
    }
    const arc = createDrawing();
    arc.add(fields("arclength"));
    expect(hasDwgContent(arc)).toBe(true);
  });

  it("⛔ only a NEGATIVE ordinate is counted — zero and positive are not", () => {
    const d = createDrawing();
    d.add({ ...fields("ordinate", { axis: "horizontal", origin1: { x: 0, y: 5 }, origin2: { x: 0, y: 0 }, linePoint: { x: 0, y: 9 } }), measurement: 0 } as Entity);
    d.add({ ...fields("ordinate", { axis: "horizontal", origin1: { x: 4, y: 5 }, origin2: { x: 0, y: 0 }, linePoint: { x: 4, y: 9 } }), measurement: 4 } as Entity);
    expect(exportDwg(d, { now: DWG_DIMENSION_SAMPLE_WHEN }).approximated.get("dimensionOrdinateSign")).toBeUndefined();
    d.add({ ...fields("ordinate", { axis: "horizontal", origin1: { x: -4, y: 5 }, origin2: { x: 0, y: 0 }, linePoint: { x: -4, y: 9 } }), measurement: -4 } as Entity);
    const out = exportDwg(d, { now: DWG_DIMENSION_SAMPLE_WHEN });
    expect(out.approximated.get("dimensionOrdinateSign")).toBe(1);
    expect(dwgExportDegraded(out).some((l) => /^1 ordinate dimension reads a negative coordinate/.test(l))).toBe(true);
  });
});

describe("⚠ the sample opened in the reference application", () => {
  it("⚠ writes the sample when asked, and otherwise says nothing", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see the import above
    const path = process.env.DWG_EXPORT_DIMENSIONS_SAMPLE as string | undefined;
    if (path) writeFileSync(path, exported.bytes!);
    expect(exported.bytes!.length).toBeGreaterThan(0x100);
  });

  it("⛔⛔ the committed sample is what this writer produces today, byte for byte", () => {
    let onDisk: Uint8Array;
    try {
      onDisk = new Uint8Array(readFileSync("samples/draft-written-dimensions-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-dimensions-AC1032.dwg is missing — regenerate it with " +
          "DWG_EXPORT_DIMENSIONS_SAMPLE=samples/draft-written-dimensions-AC1032.dwg " +
          "npx vitest run src/io/dwgExportDimensionKinds.test.ts and commit it.",
      );
    }
    const now = dwgDimensionSampleBytes();
    expect(onDisk.length, "the committed dimension sample is stale — regenerate it, and say what changed").toBe(now.length);
    let firstDiff = -1;
    for (let k = 0; k < now.length; k++) {
      if (onDisk[k] !== now[k]) {
        firstDiff = k;
        break;
      }
    }
    expect(firstDiff, `the committed dimension sample first differs at byte ${firstDiff}`).toBe(-1);
  });
});
