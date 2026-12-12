import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dwgExportDegraded, exportDwg, hasDwgContent } from "./dwgExport";
import { importDwg, importDwgWithEveryBlock } from "./dwgImport";
import {
  assembleDwgSection,
  dwgDataStreamEnd,
  readDwgBlockHeader,
  readDwgCommonEntity,
  readDwgEntityHandles,
  readDwgEntityOwner,
  readDwgHatch,
  readDwgHeader,
  readDwgInsert,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSimpleEntity,
  readDwgSpline,
  readDwgStringStream,
  readDwgSystemHeader,
  readDwgText,
  readDwgAttribute,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { createDrawing } from "../engine/scene/drawing";
import { DEFAULT_UNITS } from "../engine/units/units";
import { makeLayer } from "../engine/scene/layer";
import { makeHatchFields } from "../engine/scene/hatch";
import { dwgSampleBytes, dwgSampleDrawing } from "./__fixtures__/dwgSample";
import { splineSpans } from "../engine/geometry/spline";
import { estimateTextWidth } from "../engine/scene/textStyle";
import { bsplinePointAt } from "../engine/geometry/bspline";
import { BY_BLOCK, BY_LAYER, type Entity } from "../engine/scene/entity";
import type { Drawing } from "../engine/scene/drawing";
import type { NodeGraph } from "../engine/graph/nodeGraph";

/**
 * ⛔⛔⛔ **THE ORACLE HERE IS DRAFT'S OWN READER, AND THAT IS NOT PROOF THAT
 * THE REFERENCE APPLICATION OPENS THE FILE.**
 *
 * `importDwg` is in this repository and so is `exportDwg`. A reader and a writer
 * that are wrong in the same direction agree perfectly and for free — which is
 * why every LAYER, LTYPE, STYLE, BLOCK_HEADER, control object, DICTIONARY,
 * APPID, PLACEHOLDER, BLOCK, ENDBLK, LINE, CIRCLE, ARC, POINT and LWPOLYLINE
 * record this file puts through the container is separately checked against
 * **the reference application's own bytes** in `dwgTableObjects.test.ts`,
 * `dwgEntityWriter*.test.ts` and `dwgObjectWriters.test.ts`.
 *
 * ▶ What this file adds is the thing no byte comparison can: **that the pieces
 * AGREE.** The object map's handle-ordered deltas have to land on the objects
 * the tables reference, the block header's owned list has to name the entities
 * that exist, the header's control-object handles have to resolve, and the
 * container has to reassemble every section. Four independently encoded places
 * have to match for a single line to come back out.
 *
 * ⚠ Set `DWG_EXPORT_SAMPLE` to a path to have the last test write a sample file
 * there — the one a human can try in the reference application, which is the
 * only thing that settles the question this file cannot.
 */

/** A fixed date, so one run's bytes are the next run's bytes. */
const WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/**
 * ⚠⚠ **`units` but NOT `unit`, and the pair is deliberate.** This fixture has
 * no unit and says so — `INSUNITS 0`, the honest absence — while still
 * declaring a display format, because a DWG header has to carry one and
 * omitting it leaves the template's **Architectural** constants standing.
 *
 * ⛔ That combination is the defect found in the reference application's
 * 2027 release on 2026-09-20: a file declaring `INSUNITS 0`, *no unit at all*,
 * whose coordinate readout said `-0'-0 11/32"`. **The sample a human opens has
 * to be what `DWGOUT` actually produces**, and `saveFormats.ts` passes the
 * drafter's settings.
 */
const exported = exportDwg(dwgSampleDrawing(), { now: WHEN, units: DEFAULT_UNITS });

describe("⚠⚠ the file is a DWG — the container, walked as a reader walks it", () => {
  it("⛔ produces bytes at all, and they open as AC1032", () => {
    expect(exported.bytes, "nothing was written").not.toBeNull();
    const header = readDwgHeader(exported.bytes!);
    expect(header?.signature).toBe("AC1032");
    expect(header?.generation).toBe("r2007+");
    expect(header?.encrypted).toBe(false);
  });

  it("⚠⚠ the system header decodes and the file ends where it says it does", () => {
    const system = readDwgSystemHeader(exported.bytes!);
    expect(system, "the system header did not decode").not.toBeNull();
    expect(system!.signature).toBe("AcFssFcAJMB");
    expect(system!.secondHeaderAddress + 0x6c).toBe(exported.bytes!.length);
  });

  it("⛔⛔ every section the writer put in comes back out by name", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const map = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const names = map.map((s) => s.name);
    for (const wanted of [
      "AcDb:Header",
      "AcDb:AuxHeader",
      "AcDb:Classes",
      "AcDb:Handles",
      "AcDb:AcDbObjects",
      "AcDb:ObjFreeSpace",
      "AcDb:Template",
      "AcDb:SummaryInfo",
      "AcDb:AppInfo",
      "AcDb:RevHistory",
    ]) {
      expect(names, `${wanted} is not in the section map`).toContain(wanted);
      const assembled = assembleDwgSection(bytes, pages, map.find((s) => s.name === wanted)!);
      expect(assembled, `${wanted} did not assemble`).not.toBeNull();
    }
  });

  /**
   * ⚠⚠ **THE OBJECT MAP IS THE ONLY THING THAT KNOWS WHERE AN OBJECT STARTS**,
   * and its rows are DELTAS — so one wrong row moves every object after it. This
   * asserts the stride from the other side: each row's offset plus that object's
   * own declared size plus the two CRC bytes must land on the NEXT row.
   */
  it("⛔⛔ the map's offsets tile the objects section exactly, with no gaps", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const grab = (name: string) =>
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
    const objects = grab("AcDb:AcDbObjects");
    const rows = readDwgObjectMap(grab("AcDb:Handles"))!;
    expect(rows.length, "the object map decoded no rows").toBeGreaterThan(20);

    // ⚠ `ca 0d 00 00` — the four bytes every real objects section opens with,
    // 21 of 21 drawings. The first object starts at 4 in all of them and here.
    expect([...objects.subarray(0, 4)]).toEqual([0xca, 0x0d, 0x00, 0x00]);
    expect(Math.min(...rows.map((r) => r.offset))).toBe(4);

    const sorted = [...rows].sort((a, b) => a.offset - b.offset);
    let at = 4;
    for (const row of sorted) {
      expect(row.offset, `object 0x${row.handle.toString(16)} is not where the stride says`).toBe(
        at,
      );
      const preamble = readDwgObjectPreamble(
        objects.subarray(row.offset, row.offset + 32),
        0,
        true,
      );
      expect(preamble, `object 0x${row.handle.toString(16)} has no preamble`).not.toBeNull();
      // The MS/MC prefix is the difference between the declared size and where
      // the type begins; `dataAt` is a BIT position past the type's ten bits.
      const prefix = Math.floor((preamble!.dataAt - 10) / 8);
      at = row.offset + prefix + preamble!.size + 2;
    }
    expect(at, "the last object does not end at the end of the section").toBe(objects.length);
  });

  it("⚠ the handles are strictly ascending, which is what §23.1's deltas need", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const rows = readDwgObjectMap(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Handles")!)!,
    )!;
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i]!.handle, `row ${i}`).toBeGreaterThan(rows[i - 1]!.handle);
    }
    expect(rows[0]!.handle, "the first object is the BLOCK CONTROL at handle 1").toBe(1);
  });

  /**
   * ⛔⛔ **A HANDLE REFERENCED BY NOTHING IS A DANGLING POINTER IN A DRAWING.**
   * Every object's own handle is in the map; this asserts the converse for the
   * handles §9's header names, which is where the reference application starts
   * reading.
   */
  it("⛔⛔ every control object the header names exists in the object map", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const grab = (name: string) =>
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
    const objects = grab("AcDb:AcDbObjects");
    const rows = readDwgObjectMap(grab("AcDb:Handles"))!;
    const typeOf = new Map<number, number>();
    for (const row of rows) {
      const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true);
      if (p) typeOf.set(row.handle, p.type);
    }
    // ⚠ The handles are the reference application's own numbering, measured off
    // an AC1032 template. Asserting the TYPE at each one is what says the
    // scheme was applied and not merely declared.
    for (const [handle, type, what] of [
      [1, 0x30, "BLOCK CONTROL"],
      [2, 0x32, "LAYER CONTROL"],
      [3, 0x34, "STYLE CONTROL"],
      [5, 0x38, "LTYPE CONTROL"],
      [6, 0x3c, "VIEW CONTROL"],
      [7, 0x3e, "UCS CONTROL"],
      [8, 0x40, "VPORT CONTROL"],
      [9, 0x42, "APPID CONTROL"],
      [10, 0x44, "DIMSTYLE CONTROL"],
      [12, 0x2a, "the Named Object Dictionary"],
      [15, 0x50, "the plot style PLACEHOLDER"],
      [16, 0x33, "layer 0"],
      [17, 0x35, "style Standard"],
      [18, 0x43, "appid ACAD"],
      [31, 0x31, "*Model_Space"],
      [32, 0x04, "the model space BLOCK"],
      [33, 0x05, "the model space ENDBLK"],
      [35, 0x31, "*Paper_Space"],
    ] as const) {
      expect(typeOf.get(handle), `${what} is not at handle ${handle}`).toBe(type);
    }
    // ⚠ Handle 4 and handle 11 are absent in the template and absent here.
    expect(typeOf.has(4), "handle 4 was allocated; the template leaves it free").toBe(false);
    expect(typeOf.has(11), "handle 11 was allocated; the template leaves it free").toBe(false);
  });

  /**
   * ⛔⛔ **§9's HEADER IS WHERE THE REFERENCE APPLICATION STARTS READING A
   * DRAWING**, and it is 298 positional fields with no tag and no delimiter
   * between them — two adjacent `BS`s swapped re-read perfectly and name two
   * different variables. Decoding it back and finding the handles this writer
   * put in is what says the walk landed where it meant to.
   */
  it("⛔⛔ the header section decodes, and its handles are the objects that exist", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const decoded = readDwgHeaderSection(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
      "AC1032",
    );
    // ⚠ §20.1's declared string-stream width against the one actually written:
    // they are encoded in different places and a drifted walk breaks the tie.
    expect(decoded.declaredStringBits).toBe(decoded.stringBits);
    expect(decoded.section.handles.CLAYER).toEqual({ code: 5, value: 16 });
    expect(decoded.section.handles.DICT_NAMED_OBJECTS).toEqual({ code: 3, value: 12 });
    expect(decoded.section.handles.BLOCK_RECORD_MODEL_SPACE).toEqual({ code: 5, value: 31 });
    expect(decoded.section.handles.BLOCK_RECORD_PAPER_SPACE).toEqual({ code: 5, value: 35 });
    expect(decoded.section.handles.LTYPE_CONTINUOUS).toEqual({ code: 5, value: 22 });

    /**
     * ⛔ **`HANDSEED` IS ONE PAST THE HIGHEST HANDLE, and it is not a
     * decoration.** The reference application allocates the next object's
     * handle from it; a seed at or below a handle already in the object map is
     * a drawing whose next edit collides with an object that exists.
     */
    const rows = readDwgObjectMap(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Handles")!)!,
    )!;
    expect(decoded.section.values.HANDSEED).toBe(Math.max(...rows.map((r) => r.handle)) + 1);

    // ⚠ The extents are the drawing's, not the template's: the sample's
    // leftmost point is the POINT at (-4, -5) and its rightmost the line's end.
    expect(decoded.section.values.EXTMIN).toEqual([-4, -5, 0]);
    expect(decoded.section.values.EXTMAX).toEqual([100, 50, 0]);

    // ⚠⚠ §9's own stated default for the first unknown double, and the single
    // best signal that the 298-field walk started on the right bit.
    expect(decoded.section.values.unknownBd1).toBe(412148564080);

    /**
     * ⛔⛔ **NO ABSOLUTE PATH AND NO GUID FROM ANYBODY ELSE'S MACHINE.** The
     * value table this header starts from was decoded out of a real template
     * whose `STYLESHEET` names a plot-style file inside one person's Windows
     * profile and whose two GUIDs identify that file. Emptying them is a
     * decision `dwgExportHeader.ts` records, and this is what holds it.
     */
    expect(decoded.section.strings.STYLESHEET).toBe("");
    expect(decoded.section.strings.FINGERPRINTGUID).toBe(
      "{00000000-0000-0000-0000-000000000000}",
    );
    expect(decoded.section.strings.VERSIONGUID).toBe("{00000000-0000-0000-0000-000000000000}");
  });

  it("⚠ the Named Object Dictionary names five entries, by name", () => {
    const bytes = exported.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const grab = (name: string) =>
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
    const objects = grab("AcDb:AcDbObjects");
    const rows = readDwgObjectMap(grab("AcDb:Handles"))!;
    const nod = rows.find((r) => r.handle === 12)!;
    const preamble = readDwgObjectPreamble(objects.subarray(nod.offset, nod.offset + 32), 0, true)!;
    const data = objects.subarray(nod.offset, nod.offset + preamble.size + 16);
    const strings = readDwgStringStream(data, true)!;
    const names = [strings.tu(), strings.tu(), strings.tu(), strings.tu(), strings.tu()];
    expect(names).toEqual([
      "ACAD_GROUP",
      "ACAD_LAYOUT",
      "ACAD_MLINESTYLE",
      "ACAD_PLOTSETTINGS",
      "ACAD_PLOTSTYLENAME",
    ]);
  });
});

describe("⛔⛔ the round trip — written, then read back by Draft's own reader", () => {
  let counter = 0;
  // ⚠ Every block (0.6.7, `importBlocks.ts`): the dimension PICTURES this writer writes are read back too.
  const back = importDwgWithEveryBlock(exported.bytes!, () => `R${counter++}`);

  it("⛔ the reader opens it at all", () => {
    expect(back, "importDwg refused the file this writer produced").not.toBeNull();
  });

  it("⛔⛔ every layer comes back, with its name, colour and flags", () => {
    const byName = new Map(back!.layers.map((l) => [l.name, l]));
    // ⚠ DEFPOINTS since 2026-09-23 — the layer the dimensions' definition points sit on.
    expect([...byName.keys()].sort()).toEqual(["0", "DEFPOINTS", "FROZEN-LAYER", "WALLS"]);
    expect(byName.get("DEFPOINTS")!.plot, "DEFPOINTS never plots").toBe(false);

    const walls = byName.get("WALLS")!;
    expect(walls.color, "WALLS' colour").toBe("#ff0000");
    expect(walls.locked, "WALLS is locked").toBe(true);
    expect(walls.frozen).toBe(false);
    expect(walls.plot).toBe(true);
    expect(walls.linetype).toBe("Continuous");

    const frozen = byName.get("FROZEN-LAYER")!;
    expect(frozen.color).toBe("#00ff00");
    expect(frozen.frozen, "FROZEN-LAYER is frozen").toBe(true);
    expect(frozen.plot, "FROZEN-LAYER does not plot").toBe(false);
    expect(frozen.locked).toBe(false);
  });

  it("⛔⛔ twenty objects in, twenty out, on the layers they went in on", () => {
    const kinds = new Map<string, number>();
    for (const e of back!.entities) kinds.set(e.type, (kinds.get(e.type) ?? 0) + 1);
    expect(Object.fromEntries(kinds)).toEqual({
      line: 2,
      circle: 1,
      arc: 1,
      point: 1,
      polyline: 1,
      // ⚠ Two TEXTs and one MTEXT — all three are Draft's one `text` (§0.1).
      text: 3,
      // ⚠ The four INSERTs — MARK's two and ROOM's two. Their contents are in
      // the DEFINITION, and their ATTRIBs are VALUES on them, not entities.
      blockref: 4,
      ellipse: 2,
      spline: 1,
      hatch: 2,
      dimension: 2,
    });
    const onLayer = (type: string) => back!.entities.filter((e) => e.type === type).map((e) => e.layerId);
    expect(onLayer("dimension").sort()).toEqual(["0", "WALLS"]);
    expect(onLayer("circle")).toEqual(["WALLS"]);
    expect(onLayer("point")).toEqual(["FROZEN-LAYER"]);
    expect(onLayer("polyline")).toEqual(["WALLS"]);
    expect(onLayer("line").sort()).toEqual(["0", "WALLS"]);
    expect(onLayer("arc")).toEqual(["0"]);
    expect(onLayer("text").sort()).toEqual(["0", "0", "WALLS"]);
    expect(onLayer("blockref").sort()).toEqual(["0", "0", "WALLS", "WALLS"]);
    expect(onLayer("ellipse").sort()).toEqual(["0", "WALLS"]);
    expect(onLayer("spline")).toEqual(["0"]);
    expect(onLayer("hatch").sort()).toEqual(["0", "WALLS"]);
  });

  /**
   * ⚠⚠ **THE GEOMETRY, NOT THE COUNT.** Every count above passes for a writer
   * that puts the right number of objects at the wrong coordinates — which is
   * exactly what an R2010 drawing did to this repository's reader once, *"every
   * count right and every coordinate wrong"*.
   */
  it("⛔⛔ every coordinate survives, exactly", () => {
    const line = back!.entities.filter((e) => e.type === "line") as Extract<
      Entity,
      { type: "line" }
    >[];
    const long = line.find((l) => l.layerId === "0")!;
    expect(long.a).toEqual({ x: 0, y: 0 });
    expect(long.b).toEqual({ x: 100, y: 50 });
    const wall = line.find((l) => l.layerId === "WALLS")!;
    expect(wall.a).toEqual({ x: 10, y: 20 });
    expect(wall.b).toEqual({ x: 30, y: 40 });

    const circle = back!.entities.find((e) => e.type === "circle") as Extract<
      Entity,
      { type: "circle" }
    >;
    expect(circle.center).toEqual({ x: 5, y: 6 });
    expect(circle.radius).toBe(7);

    const arc = back!.entities.find((e) => e.type === "arc") as Extract<Entity, { type: "arc" }>;
    expect(arc.center).toEqual({ x: 1, y: 2 });
    expect(arc.radius).toBe(3);
    // ⚠ RADIANS both sides. The DXF twin prints degrees; nothing converts here.
    expect(arc.startAngle).toBeCloseTo(0.5, 12);
    expect(arc.endAngle).toBeCloseTo(2, 12);

    const point = back!.entities.find((e) => e.type === "point") as Extract<
      Entity,
      { type: "point" }
    >;
    expect(point.at).toEqual({ x: -4, y: -5 });

    const poly = back!.entities.find((e) => e.type === "polyline") as Extract<
      Entity,
      { type: "polyline" }
    >;
    expect(poly.closed).toBe(false);
    expect(poly.vertices.map((v) => [v.x, v.y])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
  });

  /**
   * ⚠⚠ **A LOSS REPORT WITH ONE LINE IN IT IS THE CLAIM BEING MADE.** Every
   * entity in the sample is of a type this writer says it writes, so `unsupported`
   * must be empty — and if a type is quietly dropped, the count above falls and
   * this stays empty, which is why both are asserted.
   *
   * ⚠ Until 2026-09-23 the report was EMPTY. The spline added then is the one
   * reason, and it is deliberate: a spline drawn through points is what a
   * drafter draws, and it goes out as control points (`dwgSplineOf`) — the
   * curve exact, the editing handle changed. A sample that avoided the one
   * case every drafter meets would test a writer nobody uses.
   */
  it("⚠ nothing in the sample was lost, and the one change of kind is named", () => {
    expect(Object.fromEntries(exported.unsupported)).toEqual({});
    expect(Object.fromEntries(exported.skipped)).toEqual({});
    expect(exported.entities).toBe(20);
    // ⚠ Four: DEFPOINTS is written for the dimensions.
    expect(exported.layers).toBe(4);
    expect(exported.blocks).toBe(2);
    // ⚠ No text, ellipse or hatch in the sample needed approximating: the
    // three texts are the shapes the writer carries exactly (bar the estimates
    // `emitText` lists), and neither hatch is associative.
    expect(Object.fromEntries(exported.approximated)).toEqual({ splineFitPoints: 1 });
  });

  it("⚠ the reader found nothing it could not read", () => {
    expect(back!.unreadable, "objects the reader could not parse").toBe(0);
    /**
     * ⚠⚠ **EVERY NON-ENTITY OBJECT LANDS IN `unmapped`, AND THAT IS THE
     * READER'S BEHAVIOUR ON A FILE THE REFERENCE APPLICATION WROTE TOO** —
     * `importDwg` counts any type it has no Draft entity for, and a LAYER is
     * one of those. So this is NOT a report that something was lost; it is the
     * object population of the file, read back by type, and it is asserted
     * whole because that is the one assertion a missing table would fail.
     *
     * ⛔ 39 objects, and the sum is the check: 72 objects in the map, 18 of them
     * the model-space entities counted above, 9 the two blocks' contents and 6
     * the ATTRIBs — which `importDwg` reads as VALUES on their INSERTs, never
     * as entities, and so neither maps nor counts as unmapped. The two SEQENDs
     * are here: nothing reads one.
     */
    const unmapped = [...back!.unmapped.entries()].sort((a, b) => a[0] - b[0]);
    expect(unmapped).toEqual([
      [0x04, 6], // BLOCK — one per space, MARK's, ROOM's and the two dimensions' *D
      [0x05, 6], // ENDBLK
      [0x06, 2], // SEQEND — one per ROOM reference
      [0x2a, 6], // DICTIONARY — the NOD and its five children
      [0x30, 1], // BLOCK CONTROL
      [0x31, 6], // BLOCK_HEADER — *Model_Space, *Paper_Space, MARK, ROOM and two *D
      [0x32, 1], // LAYER CONTROL
      [0x33, 4], // LAYER — 0, WALLS, FROZEN-LAYER and DEFPOINTS
      [0x34, 1], // STYLE CONTROL
      [0x35, 2], // STYLE — Standard and NOTES
      [0x38, 1], // LTYPE CONTROL
      [0x39, 3], // LTYPE — ByBlock, ByLayer, Continuous
      [0x3c, 1], // VIEW CONTROL
      [0x3e, 1], // UCS CONTROL
      [0x40, 1], // VPORT CONTROL
      [0x42, 1], // APPID CONTROL
      [0x43, 1], // APPID — ACAD
      [0x44, 1], // DIMSTYLE CONTROL
      [0x45, 1], // DIMSTYLE — Standard
      [0x50, 1], // ACDBPLACEHOLDER
    ]);
    const inBlocks = back!.blocks.reduce((n, b) => n + b.entities.length, 0);
    // ⚠ Each *D block holds three LINEs, two SOLIDs, an MTEXT and three POINTs.
    expect(inBlocks, "MARK's four objects, ROOM's five and the two pictures' nine each, read back INTO them").toBe(27);
    const values = back!.entities.reduce(
      (n, e) => n + (e.type === "blockref" ? Object.keys(e.attributes ?? {}).length : 0),
      0,
    );
    expect(values, "the six ATTRIBs, read back as values on the two ROOM references").toBe(6);
    expect(
      unmapped.reduce((n, [, count]) => n + count, 0) + back!.entities.length + inBlocks + values,
      "the object population",
    ).toBe(100);
  });
});

/**
 * Every object in a written file, by handle — the type and the object's bytes.
 *
 * ⚠ The same walk the container tests above make, once, for the tests below
 * that have to look INSIDE a record Draft's reader does not surface: a STYLE's
 * xdata, and which STYLE a text's handle stream names.
 */
function objectsOf(bytes: Uint8Array): Map<number, { type: number; data: Uint8Array }> {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  const grab = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const objects = grab("AcDb:AcDbObjects");
  const out = new Map<number, { type: number; data: Uint8Array }>();
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    const prefix = Math.floor((p.dataAt - 10) / 8);
    out.set(row.handle, { type: p.type, data: objects.subarray(row.offset, row.offset + prefix + p.size) });
  }
  return out;
}

/**
 * Every reference after §20.4.2's common set, to the end of the handle stream,
 * as `code:value` — so a tail one handle too long or too short is visible.
 */
function tailOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  const handleStreamBits = head.mc();
  const end = head.position + size * 8;
  const common = readDwgCommonEntity(new DwgBits(data), true, true)!;
  const bits = readDwgEntityHandles(data, true, common)!.bits;
  const out: string[] = [];
  // ⚠ Whatever is left under a byte is the pad, which is all ones.
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  expect(handleStreamBits, "the handle stream's own declared length").toBeGreaterThan(0);
  return out;
}

/** The STYLE a TEXT or MTEXT points at — the first handle after §20.4.2's common set. */
function styleHandleOf(data: Uint8Array): number {
  return Number(tailOf(data)[0]!.split(":")[1]);
}

/**
 * ⛔⛔⛔ **TEXT — the first time anything outside Draft could see Draft's words.**
 *
 * Read back through `importDwg`, which reads MTEXT as it always has and TEXT
 * through `readDwgText`, new with this writer. ⚠ **That makes the TEXT half of
 * this block Draft agreeing with Draft on one reading of §20.4.3's framing** —
 * the body is anchored to 353 real ATTRIB/ATTDEF bodies in
 * `dwgEntityWriter2.test.ts`, the framing to nothing but the specification and
 * the reference-application checklist in `samples/README.md`. The MTEXT half is
 * anchored to 1,039 real MTEXTs re-encoded bit for bit in
 * `dwgEntityWriter3.test.ts`.
 */
describe("⛔⛔⛔ text — written, read back, and looked at from inside", () => {
  let counter = 0;
  const back = importDwg(exported.bytes!, () => `T${counter++}`)!;
  type Text = Extract<Entity, { type: "text" }>;
  const texts = back.entities.filter((e): e is Text => e.type === "text");
  const byContent = (content: string): Text => {
    const hit = texts.find((t) => t.content === content);
    if (!hit) throw new Error(`no text reading ${JSON.stringify(content)} came back; got ${texts.map((t) => JSON.stringify(t.content)).join(", ")}`);
    return hit;
  };

  it("⛔⛔ the rotated baseline TEXT: words, point, height, rotation and layer", () => {
    const t = byContent("DRAFT TEXT");
    expect(t.at).toEqual({ x: 20, y: 10 });
    expect(t.height).toBe(2.5);
    // ⚠ Written as a raw double and read as one: exact, not merely close.
    expect(t.rotation).toBe(Math.PI / 6);
    expect(t.layerId).toBe("0");
    expect(t.hAlign).toBe("left");
    expect(t.vAlign).toBe("baseline");
  });

  /**
   * ⚠⚠ **The centred TEXT comes back at its ANCHOR, not at its insertion point**
   * — which is an estimate, see `emitText`. A reader taking the insertion point
   * would put it `estimateTextWidth / 2` to the left; this asserts the exact
   * number, so a writer that stored the anchor ONLY as the insertion point and
   * a reader that read it from there would both be caught.
   */
  it("⛔⛔ the centred TEXT comes back centred on the exact point it was written at", () => {
    const t = byContent("CENTRED");
    expect(t.at).toEqual({ x: 50, y: 5 });
    expect(t.hAlign).toBe("center");
    expect(t.vAlign).toBe("baseline");
    expect(t.height).toBe(2);
    expect(t.rotation).toBe(0);
    expect(t.layerId).toBe("WALLS");
  });

  it("⛔⛔ the MTEXT keeps BOTH lines in one object, anchored top-left", () => {
    const t = byContent("FIRST LINE\nSECOND LINE");
    expect(t.at).toEqual({ x: 60, y: 40 });
    expect(t.height).toBe(3);
    // ⚠ atan2 of the x-axis vector written as (cos 0, sin 0): exactly 0.
    expect(t.rotation).toBe(0);
    expect(t.hAlign).toBe("left");
    expect(t.vAlign).toBe("top");
    expect(t.layerId).toBe("0");
    expect(t.wrapWidth).toBeUndefined();
  });

  /**
   * ⛔⛔ **`importDwg` does not read STYLE records at all**, so every text above
   * came back in `Standard` whatever it was written in, and a writer pointing
   * every text at handle 17 would pass everything so far. This reads the
   * records and the handles directly.
   */
  it("⛔⛔ each text's handle stream names the STYLE it was written in", () => {
    const objects = objectsOf(exported.bytes!);
    const styles = new Map<string, number>();
    for (const [handle, o] of objects) {
      if (o.type === 0x35) styles.set(readDwgStringStream(o.data, true)!.tu(), handle);
    }
    expect([...styles.keys()].sort()).toEqual(["NOTES", "Standard"]);
    expect(styles.get("Standard"), "Standard keeps the reference application's handle 17").toBe(17);

    const named: Record<string, string> = {};
    for (const [, o] of objects) {
      if (o.type !== 0x01 && o.type !== 0x2c) continue;
      const value = readDwgStringStream(o.data, true)!.tu();
      const style = [...styles].find(([, h]) => h === styleHandleOf(o.data))?.[0] ?? "(none)";
      named[value] = `${o.type === 0x01 ? "TEXT" : "MTEXT"} in ${style}`;
    }
    expect(named).toEqual({
      "DRAFT TEXT": "TEXT in Standard",
      CENTRED: "TEXT in NOTES",
      "FIRST LINE\\PSECOND LINE": "MTEXT in Standard",
      // ⚠ The TEXT inside MARK — its owner comes BEFORE the layer, in the
      // common part, so its tail is the same one reference long.
      M: "TEXT in Standard",
      // ⚠ The two dimensions' texts, inside their *D blocks, in the dimension
      // style's text style.
      "\\A1;20.0000": "MTEXT in Standard",
      "\\A1;20.0000 TYP": "MTEXT in Standard",
    });
  });

  /**
   * ⚠⚠ **THE TAILS, WHOLE — the one thing `importDwg` cannot see at all**, since
   * it reads neither handle. Measured in the reference application's own
   * files: an ATTRIB/ATTDEF ends `…layer, style` on 224 of 224, and a
   * non-annotative R2018 MTEXT ends `…layer, style, 5:0` on 594 of 594. One
   * reference too few leaves the reference application reading the next
   * object's business as a handle.
   */
  it("⛔⛔ a TEXT's handle tail is its STYLE; an MTEXT's is its STYLE and a null application", () => {
    const objects = objectsOf(exported.bytes!);
    const tails: Record<string, string[]> = {};
    for (const [, o] of objects) {
      if (o.type !== 0x01 && o.type !== 0x2c) continue;
      tails[readDwgStringStream(o.data, true)!.tu()] = tailOf(o.data);
    }
    const notes = [...objects].find(([, o]) => o.type === 0x35 && readDwgStringStream(o.data, true)!.tu() === "NOTES")![0];
    expect(tails).toEqual({
      "DRAFT TEXT": ["5:17"],
      CENTRED: [`5:${notes}`],
      "FIRST LINE\\PSECOND LINE": ["5:17", "5:0"],
      M: ["5:17"],
      "\\A1;20.0000": ["5:17", "5:0"],
      "\\A1;20.0000 TYP": ["5:17", "5:0"],
    });
  });

  /**
   * ⚠⚠ **THE TYPEFACE IS IN THE XDATA, in the exact byte shape 20 of 20 real
   * TrueType STYLE records carry** — see `styleFontEed`. Asserted as bytes
   * because that is what the reference application reads, and the one-byte
   * code before each item is the kind of thing a round trip through Draft
   * could never see.
   */
  it("⛔⛔ a STYLE names its typeface in ACAD xdata and leaves the font file empty", () => {
    const objects = objectsOf(exported.bytes!);
    const found: Record<string, { font: string; eed: string; widthFactor: number }> = {};
    for (const [, o] of objects) {
      if (o.type !== 0x35) continue;
      const b = new DwgBits(o.data);
      b.ms();
      b.mc();
      b.bb();
      b.rc();
      b.handle();
      let eed = "";
      for (let length = b.bs(); length !== 0; length = b.bs()) {
        const app = b.handle();
        const bytes: number[] = [];
        for (let k = 0; k < length; k++) bytes.push(b.rc());
        eed += `${app.code}:${app.value}:${bytes.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
      }
      b.bl();
      b.b();
      b.b();
      b.bs();
      b.b();
      b.b();
      b.bd();
      const widthFactor = b.bd();
      const strings = readDwgStringStream(o.data, true)!;
      const name = strings.tu();
      found[name] = { font: strings.tu(), eed, widthFactor };
    }
    const utf16 = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0") + "00").join("");
    expect(found["Standard"]).toEqual({
      font: "",
      // "Helvetica Neue" — Draft's default stack's first family — then 34.
      eed: `5:18:000e00${utf16("Helvetica Neue")}4722000000`,
      widthFactor: 1,
    });
    expect(found["NOTES"]).toEqual({
      font: "",
      // "Arial", then 34 + BOLD — the flags `CZ TXT 11x17 H` carries.
      eed: `5:18:000500${utf16("Arial")}4722000002`,
      widthFactor: 0.8,
    });
  });

  it("⚠ the TEXT carries its style's width factor on itself, where the reference application draws from", () => {
    const objects = objectsOf(exported.bytes!);
    const centred = [...objects.values()].find(
      (o) => o.type === 0x01 && readDwgStringStream(o.data, true)!.tu() === "CENTRED",
    )!;
    const read = readDwgText(centred.data, true, true)!;
    expect(read.text.widthFactor).toBe(0.8);
    expect(read.text.hAlign).toBe(1);
    // ⚠⚠ The ALIGNMENT point is the anchor; the insertion is the estimate,
    // back along the baseline by half of `estimateTextWidth`.
    expect(read.text.alignment).toEqual([50, 5]);
    expect(read.text.insertion[0]).toBeLessThan(50);
    expect(read.text.insertion[1]).toBe(5);
  });
});

describe("⚠⚠ text the DWG cannot carry whole — counted, and still written", () => {
  const base = {
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    height: 2,
    rotation: 0,
    styleId: "Standard",
    hAlign: "left",
    vAlign: "baseline",
  } as const;
  const roundTrip = (...entities: Partial<Extract<Entity, { type: "text" }>>[]) => {
    const drawing = createDrawing();
    entities.forEach((e, i) => drawing.add({ ...base, id: `t${i}`, ...e } as Entity));
    const out = exportDwg(drawing, { now: WHEN });
    let n = 0;
    const back = importDwg(out.bytes!, () => `B${n++}`)!;
    return { out, texts: back.entities as Extract<Entity, { type: "text" }>[] };
  };

  /**
   * ⚠⚠ **`dxf.ts`'s own split, with `dxf.ts`'s own offset**, so a DWG and a
   * DXF of one drawing agree line for line — and counted, with a sentence that
   * says how to avoid it.
   */
  it("⛔ a baseline text of two lines becomes two TEXTs, a LINE_SPACING apart, and is counted once", () => {
    const { out, texts } = roundTrip({ content: "ONE\nTWO", at: { x: 5, y: 7 } });
    expect(out.approximated.get("textLines")).toBe(1);
    expect(out.entities).toBe(1);
    const lines = texts.map((t) => [t.content, t.at.x, t.at.y]).sort();
    expect(lines).toEqual([
      ["ONE", 5, 7],
      ["TWO", 5, 7 - 2 * 1.4],
    ]);
  });

  it("⛔ a wrap width on a TOP text is carried as MTEXT's column, not counted", () => {
    const { out, texts } = roundTrip({ content: "WRAPPED NOTE", vAlign: "top", wrapWidth: 12 });
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(texts[0]!.wrapWidth).toBe(12);
    expect(texts[0]!.vAlign).toBe("top");
  });

  it("⛔ a wrap width on a BASELINE text cannot be carried, and is counted", () => {
    const { out, texts } = roundTrip({ content: "WRAPPED NOTE", wrapWidth: 12 });
    expect(out.approximated.get("textWrap")).toBe(1);
    expect(texts[0]!.content).toBe("WRAPPED NOTE");
  });

  /**
   * ⚠ MTEXT's three control characters are escaped by `mtextContent` and
   * un-escaped by `parseMText`, so a drafter's brace survives as a brace.
   */
  it("⛔ MTEXT's own control characters in a drafter's words come back as written", () => {
    const words = "a {brace} and a \\ backslash\nline two";
    const { texts } = roundTrip({ content: words, vAlign: "bottom", hAlign: "right" });
    expect(texts[0]!.content).toBe(words);
    expect(texts[0]!.hAlign).toBe("right");
    expect(texts[0]!.vAlign).toBe("bottom");
  });

  it("⛔ runs on a TOP text go out as MTEXT codes and come back as runs", () => {
    const { out, texts } = roundTrip({
      content: "BOLD plain",
      vAlign: "top",
      runs: [{ from: 0, to: 4, font: "Arial", bold: true }],
    });
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(texts[0]!.content).toBe("BOLD plain");
    expect(texts[0]!.runs?.[0]).toMatchObject({ from: 0, to: 4, font: "Arial", bold: true });
  });

  /**
   * ⛔⛔ **`mtextContent` spells no bold or italic without a font** — `dxf.ts`'s
   * `runCodes` carries them only inside a `\f`. So that run is LOST even on the
   * MTEXT path, and this is what says the loss is counted rather than silent.
   *
   * ⚠ Underline was on this list until 2026-09-23, when `runCodes` began
   * writing `\L`; it is now carried — see the test below — and counting it
   * would report a loss that did not happen.
   */
  it("⛔⛔ a run MTEXT's markup here cannot spell is counted, on the MTEXT path too", () => {
    const { out } = roundTrip(
      { content: "under", vAlign: "top", runs: [{ from: 0, to: 5, underline: true }] },
      { content: "bold", vAlign: "top", runs: [{ from: 0, to: 4, bold: true }] },
      { content: "runs", runs: [{ from: 0, to: 4, font: "Arial" }] },
    );
    // The bold-without-font MTEXT and the baseline TEXT with runs; NOT the underline.
    expect(out.approximated.get("textFormatting")).toBe(2);
  });

  it("⛔⛔ an underlined run goes out as MTEXT's \\L and comes back underlined", () => {
    const { out, texts } = roundTrip({
      content: "SECTION A-A",
      vAlign: "top",
      runs: [
        { from: 0, to: 7, underline: true },
        { from: 8, to: 11, underline: false },
      ],
    });
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(texts[0]!.content).toBe("SECTION A-A");
    expect(texts[0]!.runs).toEqual([
      { from: 0, to: 7, underline: true },
      { from: 8, to: 11, underline: false },
    ]);
  });

  it("⛔ fields and a background mask are counted, and the words still go out", () => {
    const { out, texts } = roundTrip({
      content: "SHEET 1",
      background: true,
      fields: [{ from: 6, to: 7, expression: "sheet" } as never],
    });
    expect(out.approximated.get("textFields")).toBe(1);
    expect(out.approximated.get("textBackground")).toBe(1);
    expect(texts[0]!.content).toBe("SHEET 1");
  });

  /**
   * ⛔⛔ **A tagged text is an ATTDEF, never a caption** — and in model space it
   * is one with entmode 2 and no owner, as all 75 of the corpus's model-space
   * ATTDEFs are (the block drawings', which define their fields there). It was
   * SKIPPED until 2026-09-23. `*Model_Space`'s header then sets *has
   * attributes*, as those drawings' do.
   */
  it("⛔⛔ a tagged text in model space goes out as an ATTDEF and comes back as itself", () => {
    const { out, texts } = roundTrip({ content: "101", tag: "ROOM", hAlign: "center", vAlign: "middle", at: { x: 4, y: 6 } });
    expect(Object.fromEntries(out.skipped)).toEqual({});
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(out.entities).toBe(1);
    expect(texts.map((t) => [t.tag, t.content, t.at, t.hAlign, t.vAlign])).toEqual([
      ["ROOM", "101", { x: 4, y: 6 }, "center", "middle"],
    ]);
    const objects = objectsOf(out.bytes!);
    const [handle, def] = [...objects].find(([, o]) => o.type === 0x03)!;
    expect(readDwgCommonEntity(new DwgBits(def.data), true, true)!.refs.entmode).toBe(2);
    expect(readDwgBlockHeader(objects.get(31)!.data, true, true)!.header.hasAttributes).toBe(true);
    expect(refsOf(objects.get(31)!.data)).toContain(`3:${handle}`);
  });

  /**
   * ⛔ **EVERY TEXT REASON HAS A SENTENCE** — the same check the geometry
   * reasons get below, for the same reason: the codes are strings.
   */
  it("⛔ all five text reasons render, and none renders as its own key", () => {
    const { out } = roundTrip(
      { content: "a\nb" },
      { content: "w", wrapWidth: 3 },
      // ⚠ Bold with no font, since an underline is carried now.
      { content: "u", vAlign: "top", runs: [{ from: 0, to: 1, bold: true }] },
      { content: "f", fields: [{ from: 0, to: 1, expression: "x" } as never] },
      { content: "m", background: true },
    );
    expect([...out.approximated.keys()].sort()).toEqual([
      "textBackground",
      "textFields",
      "textFormatting",
      "textLines",
      "textWrap",
    ]);
    const lines = dwgExportDegraded(out);
    // Five reasons and the model-space sentence.
    expect(lines.length, lines.join("\n")).toBe(6);
    for (const line of lines) expect(line, "a key rendered instead of a sentence").not.toMatch(/^dwgExport\./);
  });
});

/**
 * Every reference in an object's handle stream, from its first to its pad, as
 * `code:value` — for the non-entity objects `tailOf` cannot start inside.
 */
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

/** An INSERT's §20.4.9 scale code — the two bits after its insertion point. */
function scaleCodeOf(data: Uint8Array): number {
  const bits = new DwgBits(data);
  readDwgCommonEntity(bits, true, true);
  bits.bd3();
  return bits.bb();
}

/**
 * ⛔⛔⛔ **BLOCKS — a definition and two references, written, read back, and
 * looked at from inside.**
 *
 * ⚠ `importDwg` reading a block back is Draft agreeing with Draft, as the file
 * header says of everything here. What anchors the RECORDS is elsewhere:
 * `writeDwgInsert` re-encodes 557 real INSERTs bit for bit in
 * `dwgEntityWriter2.test.ts`, `writeDwgBlockHeader` 231 real BLOCK_HEADERs in
 * `dwgTableObjects.test.ts`, and BLOCK/ENDBLK are the records model space has
 * always written. What this block adds is that the pieces AGREE — a header's
 * owned list and insert list naming exactly the objects that exist, each
 * content's owner naming its header, the control counting the definition — and
 * that each field is the corpus's spelling where the writer had a choice.
 */
describe("⛔⛔⛔ blocks — a definition and two references", () => {
  let counter = 0;
  const back = importDwg(exported.bytes!, () => `K${counter++}`)!;
  const objects = objectsOf(exported.bytes!);
  const nameOfObject = (o: { data: Uint8Array }) => readDwgStringStream(o.data, true)!.tu();
  const headerHandle = [...objects].find(([, o]) => o.type === 0x31 && nameOfObject(o) === "MARK")![0];
  // ⚠ MARK's two — the sample's ROOM references are INSERTs too, and have
  // their own block below.
  const inserts = [...objects]
    .filter(([, o]) => o.type === 0x07 && readDwgInsert(o.data, true, true)!.insert.blockHeader === headerHandle)
    .map(([h]) => h);

  it("⛔⛔ the definition comes back: its name, its base point, and its four objects in its own coordinates", () => {
    // ⛔ And NOT the two dimensions' anonymous `*D` pictures: they belong to their
    // dimensions, which draw themselves, and are no drafter's block (0.6.7, `importBlocks.ts`).
    expect(back.blocks.map((b) => b.name)).toEqual(["MARK", "ROOM"]);
    const mark = back.blocks[0]!;
    expect(mark.basePoint).toEqual({ x: 1, y: 1 });
    const byType = new Map(mark.entities.map((e) => [e.type, e]));
    expect([...byType.keys()].sort()).toEqual(["circle", "line", "polyline", "text"]);
    expect(mark.entities.every((e) => e.layerId === "WALLS"), "every content on WALLS").toBe(true);
    const square = byType.get("polyline") as Extract<Entity, { type: "polyline" }>;
    expect(square.closed).toBe(true);
    expect(square.vertices.map((v) => [v.x, v.y])).toEqual([[0, 0], [2, 0], [2, 2], [0, 2]]);
    const diagonal = byType.get("line") as Extract<Entity, { type: "line" }>;
    expect([diagonal.a, diagonal.b]).toEqual([{ x: 0, y: 0 }, { x: 2, y: 2 }]);
    const circle = byType.get("circle") as Extract<Entity, { type: "circle" }>;
    expect([circle.center, circle.radius]).toEqual([{ x: 1, y: 1 }, 0.5]);
    const text = byType.get("text") as Extract<Entity, { type: "text" }>;
    expect([text.content, text.at, text.height]).toEqual(["M", { x: 0.2, y: 1.4 }, 0.4]);
  });

  /**
   * ⚠⚠ **EXACT, not close** — the rotation is a raw double and the scale a
   * raw double under code `10`; neither is computed on the way through.
   */
  it("⛔⛔ both references come back: definition, point, rotation, scale and layer, exactly", () => {
    const refs = back.entities.filter((e) => e.type === "blockref") as Extract<Entity, { type: "blockref" }>[];
    const mark = back.blocks[0]!;
    const one = refs.find((r) => r.at.x === 80)!;
    const two = refs.find((r) => r.at.x === 90)!;
    expect([one.definitionId, one.at, one.rotation, one.scale, one.layerId]).toEqual([
      mark.id, { x: 80, y: 10 }, 0, { x: 1, y: 1 }, "0",
    ]);
    expect([two.definitionId, two.at, two.rotation, two.scale, two.layerId]).toEqual([
      mark.id, { x: 90, y: 30 }, Math.PI / 4, { x: 2, y: 2 }, "WALLS",
    ]);
  });

  /**
   * ⛔⛔ **§20.4.52's two lists, each checked against what EXISTS.** The owned
   * list must be exactly the four contents — ascending, as 120 of 120 real
   * definitions list theirs — and the insert run must be exactly the two
   * INSERTs, as every real definition's is. A list one short is a drawing
   * the reference application's AUDIT repairs; a list naming the wrong objects
   * is worse.
   */
  it("⛔⛔ MARK's BLOCK_HEADER owns its four contents and lists its two INSERTs, and nothing else", () => {
    const refs = refsOf(objects.get(headerHandle)!.data);
    const block = headerHandle + 1;
    const contents = [block + 1, block + 2, block + 3, block + 4];
    const endBlock = block + 5;
    expect(refs).toEqual([
      "4:1", // the BLOCK CONTROL, soft pointer
      "5:0", // §20.4.52's NULL
      `3:${block}`,
      ...contents.map((h) => `3:${h}`),
      `3:${endBlock}`,
      ...inserts.map((h) => `4:${h}`),
      "5:0", // no LAYOUT
    ]);
    expect(inserts, "two INSERTs in the file").toHaveLength(2);
    expect(objects.get(block)!.type, "the BLOCK").toBe(0x04);
    expect(objects.get(endBlock)!.type, "the ENDBLK").toBe(0x05);
    expect(contents.map((h) => objects.get(h)!.type)).toEqual([0x4d, 0x13, 0x12, 0x01]);
    // ⚠ The header's own fields, through Draft's reader.
    const read = readDwgBlockHeader(objects.get(headerHandle)!.data, true, true)!.header;
    expect([read.name, read.basePoint, read.anonymous, read.hasAttributes, read.isXref]).toEqual([
      "MARK", [1, 1, 0], false, false, false,
    ]);
  });

  /**
   * ⛔⛔ **Every object inside a definition NAMES its header**, which is how
   * both the reference application and `importDwg` find where it belongs —
   * entmode 0 and a relative owner reference. An in-block object written with
   * model space's entmode 2 would be drawn loose at the drawing's origin as
   * well as in every reference.
   */
  it("⛔⛔ the BLOCK, the ENDBLK and every content name MARK's header as owner, with entmode 0", () => {
    const block = headerHandle + 1;
    for (let h = block; h <= block + 5; h++) {
      const o = objects.get(h)!;
      const common = readDwgCommonEntity(new DwgBits(o.data), true, true)!;
      expect(common.refs.entmode, `handle ${h} entmode`).toBe(0);
      expect(readDwgEntityOwner(o.data, true, h, common), `handle ${h} owner`).toBe(headerHandle);
    }
    expect(nameOfObject(objects.get(block)!), "the BLOCK's name is its header's").toBe("MARK");
  });

  /**
   * ⚠⚠ **The owner's SPELLING, which the resolution above cannot see.** A
   * relative and an absolute reference resolve to the same header, so a
   * writer that spelled every owner absolutely would pass everything above.
   * `dwgHandleRefTo`'s shortest-form rule is what reproduces the corpus — all
   * 120 real definitions' BLOCK and ENDBLK owners — and it gives the BLOCK,
   * one past its header, `8` (minus one) and everything later `C` (minus an
   * offset), exactly as the reference application spells them.
   */
  it("⚠⚠ the owners are spelled as the reference application spells them — 8 for the BLOCK, C after it", () => {
    const block = headerHandle + 1;
    const ownerRef = (h: number): string => {
      const data = objects.get(h)!.data;
      const bits = new DwgBits(data);
      bits.position = dwgDataStreamEnd(data, true)! + 1;
      const r = bits.handle();
      return `${r.code}:${r.value}`;
    };
    expect(ownerRef(block)).toBe("8:0");
    for (let h = block + 1; h <= block + 5; h++) expect(ownerRef(h), `handle ${h}`).toBe(`12:${h - headerHandle}`);
  });

  /**
   * ⚠⚠ **The header's flags, raw** — `readDwgBlockHeader` returns the name,
   * base point and four of them, and not the rest. Each value here is the one
   * the corpus's 120 real definitions take for a block like this: no reactors,
   * no extension dictionary (23 of 120), not from an xref, no ATTDEFs, not
   * loaded-as-xref, explodable (115), scale-any (52 — Draft scales per axis),
   * and the drawing's own INSUNITS, here unitless (0).
   */
  it("⚠⚠ the header's flag run is the corpus's own shape for such a block", () => {
    const data = objects.get(headerHandle)!.data;
    const b = new DwgBits(data);
    b.ms();
    b.mc();
    b.bb();
    b.rc(); // type 0x31, one byte under code 0
    expect(b.handle().value).toBe(headerHandle);
    expect(b.bs(), "no EED").toBe(0);
    const fields = {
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
      counts: [b.rc(), b.rc(), b.rc()],
      preview: b.bl(),
      insertUnits: b.bs(),
      explodable: b.b(),
      scaling: b.rc(),
    };
    expect(fields).toEqual({
      reactors: 0,
      xdicMissing: 1,
      r2013: 0,
      xrefIndexRaw: 0,
      anonymous: 0,
      hasAttributes: 0,
      isXref: 0,
      overlaid: 0,
      loaded: 0,
      owned: 4,
      base: [1, 1, 0],
      counts: [1, 1, 0], // two INSERTs, then the terminator
      preview: 0,
      insertUnits: 0,
      explodable: 1,
      scaling: 0,
    });
  });

  it("⛔⛔ each INSERT names MARK's header, hard pointer, and sits in model space", () => {
    for (const h of inserts) {
      const o = objects.get(h)!;
      const common = readDwgCommonEntity(new DwgBits(o.data), true, true)!;
      expect(common.refs.entmode, "model space").toBe(2);
      // ⚠ 557 of 557 real INSERTs: code 5, absolute.
      expect(tailOf(o.data)).toEqual([`5:${headerHandle}`]);
    }
  });

  /**
   * ⚠ The scale code is a CHOICE among spellings that read back alike — see
   * `dwgEntityWriter2.ts` — so the round trip cannot see it. Measured over 557
   * real INSERTs: `11` for (1, 1, 1), `10` for any other uniform scale.
   */
  it("⛔ the unit reference stores no scale, and the scaled one stores one double", () => {
    const at = (x: number) =>
      inserts.find((h) => readDwgInsert(objects.get(h)!.data, true, true)!.insert.insertion[0] === x)!;
    expect(scaleCodeOf(objects.get(at(80))!.data)).toBe(3);
    expect(scaleCodeOf(objects.get(at(90))!.data)).toBe(2);
  });

  it("⛔ the BLOCK CONTROL counts MARK, ROOM and the two *D blocks, soft owners, and keeps the two spaces trailing", () => {
    const room = [...objects].find(([, o]) => o.type === 0x31 && nameOfObject(o) === "ROOM")![0];
    const dBlocks = [...objects].filter(([, o]) => o.type === 0x31 && nameOfObject(o) === "*D").map(([h]) => h);
    expect(dBlocks).toHaveLength(2);
    expect(refsOf(objects.get(1)!.data)).toEqual([
      "4:0",
      `2:${headerHandle}`,
      `2:${room}`,
      ...dBlocks.map((h) => `2:${h}`),
      "3:31",
      "3:35",
    ]);
  });

  /**
   * ⚠ Extents come from what the INSERTs PLACE, not from the definition's own
   * coordinates — a door symbol drawn about the origin says nothing about
   * where the plan is. Both references here sit inside the rest of the
   * sample, so the header's extents are what they were without them.
   */
  it("⚠ a definition's own coordinates do not reach the drawing's extents", () => {
    const d = createDrawing();
    d.setBlock({
      id: "FAR",
      name: "FAR",
      basePoint: { x: 0, y: 0 },
      entities: [{ id: "f", type: "line", layerId: "0", a: { x: -1000, y: -1000 }, b: { x: -999, y: -999 } }] as Entity[],
    });
    d.add({ id: "r", type: "blockref", layerId: "0", definitionId: "FAR", at: { x: 1000, y: 1000 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
    const bytes = exportDwg(d, { now: WHEN }).bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
    const header = readDwgHeaderSection(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
      "AC1032",
    ).section;
    expect(header.values["EXTMIN"]).toEqual([0, 0, 0]);
    expect(header.values["EXTMAX"]).toEqual([1, 1, 0]);
  });
});

/** A drawing holding one definition of `entities`, and references made by `refs`. */
function blockDrawing(
  entities: Entity[],
  refs: Partial<Extract<Entity, { type: "blockref" }>>[] = [{}],
  def: Partial<import("../engine/scene/block").BlockDefinition> = {},
): Drawing {
  const d = createDrawing();
  d.setBlock({ id: "B", name: "B", basePoint: { x: 0, y: 0 }, entities, ...def });
  refs.forEach((r, i) =>
    d.add({
      id: `r${i}`,
      type: "blockref",
      layerId: "0",
      definitionId: def.id ?? "B",
      at: { x: i * 10, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      ...r,
    } as Entity),
  );
  return d;
}

const LINE: Entity = { id: "l", type: "line", layerId: "WALLS", a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } as Entity;

describe("⛔⛔ blocks the DWG cannot carry whole — written as far as they go, and named", () => {
  /**
   * ⚠⚠ **NESTING IS NATIVE**, so it is written rather than flattened: the
   * inner reference is an INSERT owned by the outer definition, and the inner
   * definition's insert list names it. A flattened nest would draw right and
   * lose the relationship a recipient edits through.
   */
  it("⛔⛔ a block inside a block stays a reference inside a definition", () => {
    const d = createDrawing();
    d.setBlock({ id: "INNER", name: "INNER", basePoint: { x: 0, y: 0 }, entities: [LINE] });
    d.setBlock({
      id: "OUTER",
      name: "OUTER",
      basePoint: { x: 0, y: 0 },
      entities: [
        { id: "n", type: "blockref", layerId: "WALLS", definitionId: "INNER", at: { x: 5, y: 0 }, rotation: Math.PI / 2, scale: { x: 3, y: 3 } },
      ] as Entity[],
    });
    d.add({ id: "r", type: "blockref", layerId: "0", definitionId: "OUTER", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
    const out = exportDwg(d, { now: WHEN });
    expect(out.blocks).toBe(2);
    expect(Object.fromEntries(out.approximated)).toEqual({});
    let n = 0;
    const back = importDwg(out.bytes!, () => `N${n++}`)!;
    const outer = back.blocks.find((b) => b.name === "OUTER")!;
    const inner = back.blocks.find((b) => b.name === "INNER")!;
    expect(outer.entities).toHaveLength(1);
    const nested = outer.entities[0] as Extract<Entity, { type: "blockref" }>;
    expect([nested.type, nested.definitionId, nested.at, nested.rotation, nested.scale]).toEqual([
      "blockref", inner.id, { x: 5, y: 0 }, Math.PI / 2, { x: 3, y: 3 },
    ]);
    expect(back.entities.map((e) => e.type)).toEqual(["blockref"]);

    // ⚠ INNER's insert list names the NESTED INSERT, which OUTER owns.
    const objects = objectsOf(out.bytes!);
    const header = (name: string) =>
      [...objects].find(([, o]) => o.type === 0x31 && readDwgStringStream(o.data, true)!.tu() === name)![0];
    const nestedInsert = [...objects].find(([h, o]) => {
      if (o.type !== 0x07) return false;
      const common = readDwgCommonEntity(new DwgBits(o.data), true, true)!;
      return readDwgEntityOwner(o.data, true, h, common) === header("OUTER");
    })![0];
    expect(refsOf(objects.get(header("INNER"))!.data)).toContain(`4:${nestedInsert}`);
  });

  /**
   * ⚠⚠ **PER-AXIS SCALE IS WRITTEN AS STORED** — code `00`, which 76 real
   * INSERTs use, X raw and Y as a `DD` against it — and a mirror with it. ⚠ Z
   * is 1 for a non-uniform placement, `dxf.ts`'s group-43 rule.
   */
  it("⛔ a non-uniform or mirrored scale is written exactly, under code 00", () => {
    const out = exportDwg(
      blockDrawing([LINE], [{ scale: { x: 2, y: 0.5 } }, { scale: { x: -1, y: 1 } }]),
      { now: WHEN },
    );
    const objects = objectsOf(out.bytes!);
    const inserts = [...objects].filter(([, o]) => o.type === 0x07).map(([, o]) => o.data);
    expect(inserts.map(scaleCodeOf)).toEqual([0, 0]);
    expect(inserts.map((data) => readDwgInsert(data, true, true)!.insert.scale)).toEqual([
      [2, 0.5, 1],
      [-1, 1, 1],
    ]);
  });

  it("⛔ a clipped reference goes out whole, and is counted", () => {
    const out = exportDwg(
      blockDrawing([LINE], [{ clip: { loop: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], enabled: true } }, { clip: { loop: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], enabled: false } }]),
      { now: WHEN },
    );
    // ⚠ A clip switched OFF draws whole in Draft too, so it is not a loss.
    expect(out.approximated.get("blockClip")).toBe(1);
    expect(out.entities).toBe(2);
  });

  /**
   * ⛔⛔ **The placeholder goes out as an ATTDEF and every reference's value as
   * an ATTRIB** — until 2026-09-23 both were dropped and counted
   * (`attributeDefinition`, `blockAttributes`). Nothing is counted now.
   */
  it("⛔⛔ a block with a placeholder goes out with it, and each reference with its own value", () => {
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "101", height: 1, rotation: 0, tag: "ROOM" } as Entity;
    const out = exportDwg(blockDrawing([LINE, tag], [{ attributes: { ROOM: "204" } }, {}]), { now: WHEN });
    expect(Object.fromEntries(out.skipped)).toEqual({});
    expect(Object.fromEntries(out.approximated)).toEqual({});
    let n = 0;
    const back = importDwg(out.bytes!, () => `A${n++}`)!;
    const def = back.blocks[0]!;
    expect(def.entities.map((e) => e.type)).toEqual(["line", "text"]);
    const placeholder = def.entities[1] as Extract<Entity, { type: "text" }>;
    expect([placeholder.tag, placeholder.content]).toEqual(["ROOM", "101"]);
    const refs = back.entities as Extract<Entity, { type: "blockref" }>[];
    // ⚠ The second reference gives no value, so its ATTRIB carries the DEFAULT.
    expect(refs.map((r) => r.attributes)).toEqual([{ [placeholder.id]: "204" }, { [placeholder.id]: "101" }]);
  });

  /**
   * ⛔⛔ **A TITLE BLOCK'S REPEATED TAGS SURVIVE THE ROUND TRIP.** Two revision
   * rows under one tag, each with its own value. `importDwg` keys a value by
   * PLACEHOLDER when the Nth ATTRIB's tag is the Nth ATTDEF's — and it used to
   * look for the placeholders while walking in handle order, before this
   * writer's definitions (which follow model space) had any, so both rows fell
   * back to the tag and the second collapsed into the first. Fixed in the
   * reader, 2026-09-23 (`keyAttributes`).
   */
  it("⛔⛔ two placeholders under one tag keep their own values, there and back", () => {
    const row = (id: string, y: number) =>
      ({ id, type: "text", layerId: "0", at: { x: 0, y }, content: "-", height: 1, rotation: 0, tag: "REV" }) as Entity;
    const out = exportDwg(blockDrawing([row("a", 0), row("b", 2)], [{ attributes: { a: "A1", b: "B2" } }]), { now: WHEN });
    let n = 0;
    const back = importDwg(out.bytes!, () => `T${n++}`)!;
    expect(back.attributesCollapsed).toBe(0);
    const [first, second] = back.blocks[0]!.entities;
    const ref = back.entities[0] as Extract<Entity, { type: "blockref" }>;
    expect(ref.attributes).toEqual({ [first!.id]: "A1", [second!.id]: "B2" });
  });

  /**
   * ⛔⛔ **The definition's BASE POINT lands on the insertion point**, for an
   * ATTRIB as for the geometry — `refMatrix` shifts by it first. The sample's
   * ROOM has its base at the origin, so this is the case that can tell.
   */
  it("⛔⛔ an ATTRIB is placed relative to its definition's base point", () => {
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 3, y: 2 }, content: "A", height: 1, rotation: 0, tag: "T" } as Entity;
    const out = exportDwg(blockDrawing([tag], [{ at: { x: 10, y: 0 } }], { basePoint: { x: 1, y: 1 } }), { now: WHEN });
    const o = [...objectsOf(out.bytes!).values()].find((x) => x.type === 0x02)!;
    expect(readDwgAttribute(o.data, true, true, true)!.attribute.insertion).toEqual([12, 1]);
  });

  /**
   * ⚠ **A multi-line CENTRED placeholder is estimated from the line it writes**
   * — the first — not from the whole text: the insertion point is the start of
   * the baseline of what is in the file.
   */
  it("⚠ a centred multi-line placeholder's insertion is estimated from its first line", () => {
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "AB\nCDEFGH", height: 1, rotation: 0, tag: "T", hAlign: "center", vAlign: "baseline" } as Entity;
    const out = exportDwg(blockDrawing([tag], []), { now: WHEN });
    const o = [...objectsOf(out.bytes!).values()].find((x) => x.type === 0x03)!;
    const a = readDwgAttribute(o.data, true, true, true)!.attribute;
    expect([a.value, a.alignment, a.insertion]).toEqual(["AB", [0, 0], [-estimateTextWidth("AB", 1) / 2, 0]]);
  });

  /**
   * ⛔ **Verify and preset** are §20.4.4 flags 4 and 8, on the ATTDEF and on
   * each ATTRIB — `dxf.ts`'s `attFlags`, and what `dwgAttributeEntity` reads
   * back. ⚠ No real file sets either; the flag byte's position is proven by 870.
   */
  it("⛔ the verify and preset modes go out as flags 4 and 8 and come back", () => {
    const text = (id: string, tag: string, attMode: "verify" | "preset") =>
      ({ id, type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "x", height: 1, rotation: 0, tag, attMode }) as Entity;
    const out = exportDwg(blockDrawing([text("v", "V", "verify"), text("p", "P", "preset")]), { now: WHEN });
    const objects = objectsOf(out.bytes!);
    const flags = [...objects.values()]
      .filter((o) => o.type === 0x02 || o.type === 0x03)
      .map((o) => [o.type, readDwgAttribute(o.data, true, true, true)!.attribute.flags]);
    expect(flags).toEqual([[0x02, 4], [0x02, 8], [0x03, 4], [0x03, 8]]);
    let n = 0;
    const back = importDwg(out.bytes!, () => `V${n++}`)!;
    expect(back.blocks[0]!.entities.map((e) => (e as Extract<Entity, { type: "text" }>).attMode)).toEqual(["verify", "preset"]);
  });

  /**
   * ⛔ **A block whose only placeholder is CONSTANT: its references carry no
   * ATTRIB, no SEQEND, and the attribute flag CLEAR** — the ATTDEF draws in
   * each of them. The definition's header still sets *has attributes*: it owns
   * an ATTDEF.
   */
  it("⛔ a constant placeholder's references carry no ATTRIB and clear the flag", () => {
    const fixed = { id: "c", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "L1", height: 1, rotation: 0, tag: "LEVEL", attMode: "constant" } as Entity;
    const out = exportDwg(blockDrawing([fixed], [{}, {}]), { now: WHEN });
    const objects = objectsOf(out.bytes!);
    const types = [...objects.values()].map((o) => o.type);
    expect(types.filter((t) => t === 0x02 || t === 0x06)).toEqual([]);
    for (const o of objects.values()) {
      if (o.type !== 0x07) continue;
      const { insert } = readDwgInsert(o.data, true, true)!;
      expect([insert.hasAttributes, insert.ownedCount, tailOf(o.data).length]).toEqual([false, 0, 1]);
    }
    const header = [...objects.values()].find((o) => o.type === 0x31 && readDwgStringStream(o.data, true)!.tu() === "B")!;
    expect(readDwgBlockHeader(header.data, true, true)!.header.hasAttributes).toBe(true);
  });

  /**
   * ⛔⛔ **A reference inside a definition carries its ATTRIBs there**: owned by
   * the NESTED INSERT, entmode 0, as the corpus's 4 in-block INSERTs with
   * attributes are — and the outer definition's owned list names the INSERT
   * and not them.
   */
  it("⛔⛔ a nested reference's ATTRIBs are owned by the nested INSERT, inside the outer definition", () => {
    const d = createDrawing();
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 1, y: 0 }, content: "A", height: 1, rotation: 0, tag: "T" } as Entity;
    d.setBlock({ id: "INNER", name: "INNER", basePoint: { x: 0, y: 0 }, entities: [tag] });
    d.setBlock({
      id: "OUTER",
      name: "OUTER",
      basePoint: { x: 0, y: 0 },
      entities: [
        { id: "n", type: "blockref", layerId: "WALLS", definitionId: "INNER", at: { x: 5, y: 0 }, rotation: 0, scale: { x: 2, y: 2 }, attributes: { t: "B" } as Record<string, string> },
      ] as Entity[],
    });
    d.add({ id: "r", type: "blockref", layerId: "0", definitionId: "OUTER", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
    const out = exportDwg(d, { now: WHEN });
    const objects = objectsOf(out.bytes!);
    const [attrib, o] = [...objects].find(([, x]) => x.type === 0x02)!;
    const read = readDwgAttribute(o.data, true, true, true)!;
    expect(read.common.refs.entmode).toBe(0);
    expect(refsOf(o.data)[0]).toBe("8:0");
    const nested = attrib - 1;
    expect(objects.get(nested)!.type).toBe(0x07);
    // ⚠ In the OUTER definition's coordinates: (5, 0) + 2 × (1, 0).
    expect([read.attribute.value, read.attribute.insertion, read.attribute.height]).toEqual(["B", [7, 0], 2]);
    const outer = [...objects.values()].find((x) => x.type === 0x31 && readDwgStringStream(x.data, true)!.tu() === "OUTER")!;
    const owned = refsOf(outer.data);
    expect(owned).toContain(`3:${nested}`);
    expect(owned).not.toContain(`3:${attrib}`);
    let n = 0;
    const back = importDwg(out.bytes!, () => `N${n++}`)!;
    const inner = back.blocks.find((b) => b.name === "OUTER")!.entities[0] as Extract<Entity, { type: "blockref" }>;
    expect(Object.values(inner.attributes ?? {})).toEqual(["B"]);
  });

  /**
   * ⚠⚠ **A stretched reference stretches its ATTRIBs' glyphs** — the placeholder
   * placed by `transformEntityParts` carries a `stretch`, and §20.4.3's own
   * width factor holds it exactly, as a TEXT's does. Nothing counted.
   */
  it("⚠ a non-uniformly scaled reference writes its ATTRIB with the stretch as a width factor", () => {
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 1, y: 1 }, content: "A", height: 1, rotation: 0, tag: "T", styleId: "Standard" } as Entity;
    const out = exportDwg(blockDrawing([tag], [{ scale: { x: 2, y: 1 } }]), { now: WHEN });
    expect(Object.fromEntries(out.approximated)).toEqual({});
    const o = [...objectsOf(out.bytes!).values()].find((x) => x.type === 0x02)!;
    const a = readDwgAttribute(o.data, true, true, true)!.attribute;
    expect([a.insertion, a.height, a.widthFactor]).toEqual([[2, 1], 1, 2]);
  });

  /**
   * ⛔ **A value of several lines keeps its first** — §20.4.4's multi-line
   * attribute embeds an MTEXT this writer does not produce (0 of 870 real
   * attributes use it) — and it is COUNTED, once per record written: the
   * placeholder's default and a reference's value are separate losses.
   */
  it("⛔ a multi-line default or value keeps its first line and is counted, and the sentence renders", () => {
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "ONE\nTWO", height: 1, rotation: 0, tag: "T" } as Entity;
    const out = exportDwg(blockDrawing([tag], [{ attributes: { T: "A\nB" } }, { attributes: { T: "C" } }]), { now: WHEN });
    // The ATTDEF's default, and the first reference's value.
    expect(out.approximated.get("attributeLines")).toBe(2);
    const values = [...objectsOf(out.bytes!).values()]
      .filter((o) => o.type === 0x02 || o.type === 0x03)
      .map((o) => readDwgAttribute(o.data, true, true, true)!.attribute.value);
    expect(values).toEqual(["A", "C", "ONE"]);
    const lines = dwgExportDegraded(out);
    expect(lines.length).toBe(2);
    expect(lines[0]).not.toMatch(/^dwgExport\./);
    expect(lines[0]).toMatch(/2 attributes/);
  });

  /**
   * ⚠ **What a placeholder's TEXT cannot carry is counted as a text's is** —
   * runs, a wrap width — once, on the ATTDEF.
   */
  it("⚠ formatting and a wrap width on a placeholder are counted once, on the definition", () => {
    const tag = {
      id: "t", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "AB", height: 1, rotation: 0, tag: "T",
      runs: [{ from: 0, to: 1, bold: true }], wrapWidth: 5,
    } as Entity;
    const out = exportDwg(blockDrawing([tag], [{}, {}]), { now: WHEN });
    expect(Object.fromEntries(out.approximated)).toEqual({ textFormatting: 1, textWrap: 1 });
  });

  /**
   * ⛔ **Layer `0` inside a block is NOT a loss any more** — see the note where
   * `blockLayerZero` used to be counted in `dwgExport.ts`. The DWG reads such an
   * object through the reference's layer, and since 2026-09-23 so does Draft
   * (`flattenBlockRef`'s layer-0 rule), so there is no difference to report.
   *
   * ⚠ Pinned as ABSENCE with the object still written ON LAYER 0: the reader's
   * rule only applies if the file says `0`, so "fixing" the report by moving the
   * object onto the reference's layer in the file would break every OTHER
   * reference to the same block.
   */
  it("⛔ a layer-0 object in a block is written on layer 0 and reports nothing", () => {
    const zero = { ...LINE, layerId: "0" } as Entity;
    const out = exportDwg(blockDrawing([zero], [{ layerId: "WALLS" }, { layerId: "0" }, { layerId: "WALLS" }]), { now: WHEN });
    expect([...out.approximated.keys()].filter((k) => k.startsWith("block"))).toEqual([]);
    let n = 0;
    const back = importDwg(out.bytes!, () => `Z${n++}`)!;
    expect(back.blocks[0]!.entities.map((e) => e.layerId)).toEqual(["0"]);
  });

  /**
   * ⛔⛔ **An external reference is neither written nor bound** — `writeDwgBlockHeader`
   * refuses the xref branch, and binding would freeze a live reference to
   * another file into a copy. Counted per definition; its references go
   * nowhere.
   */
  it("⛔⛔ an external reference is skipped and named, and so are its placements", () => {
    const d = blockDrawing([LINE], [{}, {}], {
      source: { path: "site.dwg", mode: "attach", status: "loaded", via: [] },
    });
    const out = exportDwg(d, { now: WHEN });
    expect(out.skipped.get("externalReference")).toBe(1);
    expect(out.entities).toBe(0);
    expect(out.blocks).toBe(0);
    expect(hasDwgContent(d)).toBe(false);
  });

  it("⛔ a reference to a definition the drawing lacks is skipped and counted", () => {
    const d = createDrawing();
    d.add({ id: "r", type: "blockref", layerId: "0", definitionId: "GONE", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
    const out = exportDwg(d, { now: WHEN });
    expect(out.skipped.get("blockMissing")).toBe(1);
    expect(out.entities).toBe(0);
    expect(hasDwgContent(d)).toBe(false);
  });

  /**
   * ⚠ A name a DWG block may not hold is written with `_` for the offending
   * character and counted; two that collide once cleaned are told apart.
   */
  it("⛔ a name the DWG cannot hold is cleaned, kept unique, and counted", () => {
    const d = createDrawing();
    d.setBlock({ id: "DOOR/WINDOW", name: "DOOR/WINDOW", basePoint: { x: 0, y: 0 }, entities: [LINE] });
    d.setBlock({ id: "DOOR_WINDOW", name: "DOOR_WINDOW", basePoint: { x: 0, y: 0 }, entities: [LINE] });
    const out = exportDwg(d, { now: WHEN });
    expect(out.approximated.get("blockRenamed")).toBe(1);
    let n = 0;
    const back = importDwg(out.bytes!, () => `R${n++}`)!;
    expect(back.blocks.map((b) => b.name).sort()).toEqual(["DOOR_WINDOW", "DOOR_WINDOW_2"]);
  });

  /**
   * ⚠⚠ **An imported ANONYMOUS block goes back out as one** — `*U`, the bit
   * set — the shape all 155 of the corpus's anonymous definitions have. The
   * `#…` suffix is Draft's own, invented on the way in.
   */
  it("⚠ an anonymous block keeps its anonymity, and is not counted as renamed", () => {
    const d = blockDrawing([LINE], [{}], { id: "*U#3f", name: "*U#3f" });
    const out = exportDwg(d, { now: WHEN });
    expect(out.approximated.get("blockRenamed")).toBeUndefined();
    const objects = objectsOf(out.bytes!);
    // ⚠ The one BLOCK_HEADER that is neither space.
    const header = [...objects].find(([h, o]) => o.type === 0x31 && h !== 31 && h !== 35)![1];
    const read = readDwgBlockHeader(header.data, true, true)!.header;
    expect([read.name, read.anonymous]).toEqual(["*U", true]);
    // ⛔ Its BLOCK entity is NUMBERED by the header's place in the BLOCK
    // CONTROL — `*U0`, the only entry — as every corpus anonymous BLOCK is
    // (`dwgAnonymousBlockName`; the Q9 ruling, 2026-10-03). It was `*U`.
    const blocks = [...objects].filter(([h, o]) => o.type === 0x04 && h !== 32 && h !== 36);
    expect(blocks.map(([, o]) => readDwgStringStream(o.data, true)!.tu())).toEqual(["*U0"]);
  });
  /**
   * ⛔⛔ **A COMPONENT goes out as its CURRENT geometry** — one ordinary block
   * per parameter set a reference uses, `componentRecords.ts`'s pre-pass shared
   * with DXF — and is counted, because a recipient cannot retune it. The
   * reference at the defaults names the definition; the retuned one names the
   * variant, which holds the circle at ITS radius.
   */
  /**
   * ⛔ **Every block reason reaches a sentence** — the codes are strings, so a
   * typo on either side is silent, and `t` renders a missing key AS the key.
   * One drawing triggers all seven (six since `blockLayerZero` went); the count
   * is what a missing entry fails.
   */
  it("⛔ every block reason renders, and none renders as its own key", () => {
    const d = createDrawing();
    const tag = { id: "t", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "1", height: 1, rotation: 0, tag: "N" } as Entity;
    d.setBlock({ id: "A/B", name: "A/B", basePoint: { x: 0, y: 0 }, entities: [{ ...LINE, layerId: "0" } as Entity, tag] });
    d.setBlock({
      id: "X",
      name: "X",
      basePoint: { x: 0, y: 0 },
      entities: [],
      source: { path: "x.dwg", mode: "attach", status: "loaded", via: [] },
    });
    const loop = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
    d.add({ id: "r1", type: "blockref", layerId: "WALLS", definitionId: "A/B", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 }, clip: { loop, enabled: true } } as Entity);
    d.add({ id: "r2", type: "blockref", layerId: "0", definitionId: "GONE", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
    d.setBlock({ id: "Ring", name: "Ring", basePoint: { x: 0, y: 0 }, entities: [], graph: { nodes: [], wires: [] }, params: {} });
    const out = exportDwg(d, { now: WHEN });
    // ⚠ The tagged text in `A/B` adds NOTHING since 2026-09-23: it goes out as
    // an ATTDEF, and `blockAttributes` and `attributeDefinition` are gone.
    expect([...out.approximated.keys()].sort()).toEqual(["blockClip", "blockRenamed", "components"]);
    expect([...out.skipped.keys()].sort()).toEqual(["blockMissing", "externalReference"]);
    const lines = dwgExportDegraded(out);
    // ⚠ Three approximations, two skips, and the model-space sentence. It was
    // five: `blockLayerZero` went on 2026-09-23 — see the test above.
    expect(lines.length).toBe(6);
    for (const line of lines) expect(line, "a key rendered instead of a sentence").not.toMatch(/^dwgExport\./);
  });

  it("⛔⛔ a component is written as its current geometry, one block per parameter set, and counted", () => {
    const graph: NodeGraph = {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 } },
        { id: "n2", type: "number", params: { value: 0 } },
        { id: "n3", type: "point", params: {} },
        { id: "n4", type: "circle", params: {} },
        { id: "draw_n4", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
        { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
        { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
        { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
        { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
      ],
    };
    const d = blockDrawing([], [{}, { params: { "n1.value": 9 } }], {
      id: "Ring",
      name: "Ring",
      graph,
      params: { "n1.value": 5 },
    });
    const out = exportDwg(d, { now: WHEN });
    expect(out.blocks).toBe(2);
    expect(out.approximated.get("components")).toBe(1);
    let n = 0;
    const back = importDwg(out.bytes!, () => `C${n++}`)!;
    const radii = Object.fromEntries(
      back.blocks.map((b) => [b.name, b.entities.map((e) => (e.type === "circle" ? e.radius : e.type))]),
    );
    expect(radii).toEqual({ Ring: [5], Ring$0: [9] });
    const named = back.entities.map((e) => back.blocks.find((b) => b.id === (e as Extract<Entity, { type: "blockref" }>).definitionId)!.name);
    expect(named).toEqual(["Ring", "Ring$0"]);
  });
});

/**
 * §20.4.75's own fields of one HATCH this writer produced, decoded verbatim —
 * including the gradient block, the per-path handle counts and the seed points
 * `readDwgHatch` consumes and drops.
 *
 * ⚠ Written for THIS writer's shape: segment paths of lines only. Any other
 * path or segment kind throws, which is itself an assertion.
 */
function hatchBodyOf(data: Uint8Array) {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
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
  const solid = b.b() === 1;
  const associative = b.b() === 1;
  const paths: { flag: number; lines: [number, number][][]; boundaryHandles: number }[] = [];
  for (let n = b.bl(), k = 0; k < n; k++) {
    const flag = b.bl();
    if ((flag & 2) !== 0) throw new Error(`path ${k} is a polyline path`);
    const lines: [number, number][][] = [];
    for (let m = b.bl(), j = 0; j < m; j++) {
      const kind = b.rc();
      if (kind !== 1) throw new Error(`path ${k} segment ${j} is of kind ${kind}, not a line`);
      lines.push([b.rd2(), b.rd2()]);
    }
    paths.push({ flag, lines, boundaryHandles: b.bl() });
  }
  const style = b.bs();
  const patternType = b.bs();
  let pattern: { angle: number; scale: number; double: boolean; lines: { angle: number; origin: [number, number]; offset: [number, number]; dashes: number[] }[] } | null = null;
  if (!solid) {
    pattern = { angle: b.bd(), scale: b.bd(), double: b.b() === 1, lines: [] };
    for (let n = b.bs(), k = 0; k < n; k++) {
      const line = { angle: b.bd(), origin: b.bd2(), offset: b.bd2(), dashes: [] as number[] };
      for (let m = b.bs(), j = 0; j < m; j++) line.dashes.push(b.bd());
      pattern.lines.push(line);
    }
  }
  // ⚠ No pixel size: no path sets bit 4, which is the only thing that summons one.
  const seeds: [number, number][] = [];
  for (let n = b.bl(), k = 0; k < n; k++) seeds.push(b.rd2());
  return { gradient, elevation, extrusion, solid, associative, paths, style, patternType, pattern, seeds, end: b.position };
}

/** §20.4.40's own fields, as the R2013+ stream STATES them — before the override. */
function splineHeadOf(data: Uint8Array) {
  const b = new DwgBits(data);
  readDwgCommonEntity(b, true, true);
  const scenario = b.bl();
  const splineFlags = b.bl();
  const knotParameter = b.bl();
  const degree = b.bl();
  const rational = b.b() === 1;
  const closed = b.b() === 1;
  const periodic = b.b() === 1;
  const knotTolerance = b.bd();
  const controlTolerance = b.bd();
  const knots = b.bl();
  const controls = b.bl();
  const weighted = b.b() === 1;
  return { scenario, splineFlags, knotParameter, degree, rational, closed, periodic, knotTolerance, controlTolerance, knots, controls, weighted };
}

/**
 * ⛔⛔⛔ **ELLIPSES, SPLINES AND HATCHES — written, read back, and looked at
 * from inside.**
 *
 * ⚠ `importDwg` reading these back is Draft agreeing with Draft, as the file
 * header says of everything here. What anchors the RECORDS is elsewhere:
 * `writeDwgEllipse` re-encodes 8 real ELLIPSEs in `dwgEntityWriter5.test.ts`,
 * `writeDwgSpline` 11,879 real SPLINEs in `dwgEntityWriter3.test.ts` and
 * `writeDwgHatch` 185 real HATCHes in `dwgEntityWriter4.test.ts`, each bit for
 * bit. What this block adds is that each FIELD this
 * writer chose is the corpus's own spelling — the numbers are at each field in
 * `dwgExport.ts` — and that the curve Draft draws is the curve that goes out.
 */
/**
 * ⛔⛔⛔ **ATTRIBUTES — the sample's room tag: one definition with four
 * placeholders and two references to it, written, read back, and looked at
 * from inside.**
 *
 * ⚠ `importDwg` reading them back is Draft agreeing with Draft. What anchors
 * the RECORDS is elsewhere: `writeDwgAttribute` re-encodes all 870 real
 * ATTRIBs and ATTDEFs bit for bit and `writeDwgSeqend` all 103 real SEQENDs in
 * `dwgEntityWriter5.test.ts`, and `writeDwgInsert` 557 real INSERTs, 65 of them
 * carrying attributes, in `dwgEntityWriter2.test.ts`. What this block adds is
 * that the pieces AGREE — an INSERT's owned list naming exactly its ATTRIBs and
 * SEQEND, each of those naming the INSERT as owner — and that every field the
 * writer chose is the corpus's spelling (the counts are in `dwgExport.ts`, at
 * `attributeBytes` and `emitAttributes`).
 */
describe("⛔⛔⛔ attributes — the sample's room tag, its four placeholders and two references", () => {
  let counter = 0;
  const back = importDwg(exported.bytes!, () => `Q${counter++}`)!;
  const objects = objectsOf(exported.bytes!);
  const nameOfObject = (o: { data: Uint8Array }) => readDwgStringStream(o.data, true)!.tu();
  const room = [...objects].find(([, o]) => o.type === 0x31 && nameOfObject(o) === "ROOM")![0];
  const inserts = [...objects]
    .filter(([, o]) => o.type === 0x07 && readDwgInsert(o.data, true, true)!.insert.blockHeader === room)
    .map(([h]) => h);
  const attribute = (h: number) => readDwgAttribute(objects.get(h)!.data, true, true, true)!;
  type Text = Extract<Entity, { type: "text" }>;
  const definition = back.blocks.find((b) => b.name === "ROOM")!;

  it("⚠ the population: two ROOM INSERTs, six ATTRIBs, two SEQENDs, four ATTDEFs", () => {
    expect(inserts).toHaveLength(2);
    const count = (type: number) => [...objects.values()].filter((o) => o.type === type).length;
    expect([count(0x02), count(0x06), count(0x03)]).toEqual([6, 2, 4]);
  });

  it("⛔⛔ the definition comes back with its four placeholders: tag, DEFAULT, anchor, alignment, mode, layer", () => {
    const rows = definition.entities
      .filter((e): e is Text => e.type === "text")
      .map((t) => [t.tag, t.content, t.at, t.height, t.hAlign, t.vAlign, t.attMode ?? null, t.attInvisible ?? false, t.layerId]);
    expect(rows).toEqual([
      ["NUMBER", "000", { x: 0, y: 0.3 }, 1.2, "center", "middle", null, false, "0"],
      ["NAME", "ROOM", { x: -3.5, y: -1.5 }, 0.6, "left", "baseline", null, false, "WALLS"],
      ["AREA", "0 SF", { x: 3.5, y: -1.8 }, 0.5, "right", "bottom", null, true, "WALLS"],
      ["LEVEL", "L1", { x: -3.5, y: 1.7 }, 0.4, "left", "top", "constant", false, "WALLS"],
    ]);
    expect(definition.entities.map((e) => e.type)).toEqual(["polyline", "text", "text", "text", "text"]);
  });

  /**
   * ⛔⛔ **THE VALUES — the reason attributes exist.** Keyed by placeholder,
   * which `importDwg` does when the Nth ATTRIB's tag is the Nth ATTDEF's. ⚠
   * ROOM-2 left `NAME` at its default and its ATTRIB carries the default, as
   * the reference application's own do when a drafter accepts one (351 of 507
   * real ATTRIBs).
   */
  it("⛔⛔ both references come back with their VALUES, the invisible one included", () => {
    const refs = back.entities.filter((e) => e.type === "blockref" && e.definitionId === definition.id) as Extract<
      Entity,
      { type: "blockref" }
    >[];
    const valuesOf = (r: (typeof refs)[number]) =>
      Object.fromEntries(Object.entries(r.attributes ?? {}).map(([id, v]) => [(definition.entities.find((e) => e.id === id) as Text).tag, v]));
    const one = refs.find((r) => r.at.x === 70)!;
    const two = refs.find((r) => r.at.x === 52)!;
    expect(valuesOf(one)).toEqual({ NUMBER: "101", NAME: "OFFICE", AREA: "120 SF" });
    expect(valuesOf(two)).toEqual({ NUMBER: "102", NAME: "ROOM", AREA: "64 SF" });
    expect([two.rotation, two.scale, two.layerId]).toEqual([Math.PI / 2, { x: 1.5, y: 1.5 }, "WALLS"]);
  });

  /**
   * ⛔⛔ **§20.4.9's owned list — the INSERT names its ATTRIBs and SEQEND, all
   * code 3 absolute, after the BLOCK_HEADER**, as all 65 real INSERTs with
   * attributes do; the owned count is the ATTRIB count (65 of 65).
   */
  it("⛔⛔ each ROOM INSERT carries the attribute flag, three ATTRIBs and a SEQEND, in that order", () => {
    for (const h of inserts) {
      const { insert } = readDwgInsert(objects.get(h)!.data, true, true)!;
      expect([insert.hasAttributes, insert.ownedCount]).toEqual([true, 3]);
      expect(insert.attributes).toEqual([h + 1, h + 2, h + 3]);
      expect(tailOf(objects.get(h)!.data)).toEqual([`5:${room}`, `3:${h + 1}`, `3:${h + 2}`, `3:${h + 3}`, `3:${h + 4}`]);
      expect([h + 1, h + 2, h + 3, h + 4].map((k) => objects.get(k)!.type)).toEqual([0x02, 0x02, 0x02, 0x06]);
    }
  });

  /**
   * ⛔⛔ **Each ATTRIB: owned by its INSERT, entmode 0, the owner spelled by
   * `dwgHandleRefTo`'s rule** (507 of 507 real ones) — `8` for the one straight
   * after it, `C` with the distance after that — then its ATTDEF's layer and
   * STYLE (507 of 507 each). ⚠ `NUMBER`'s ATTDEF is on `0`, so both its ATTRIBs
   * are on `0` — ROOM-2's under an INSERT on `WALLS`, as 125 real ones are.
   */
  it("⛔⛔ each ATTRIB names its INSERT as owner, then its placeholder's layer and style", () => {
    const layerHandle = (name: string) => [...objects].find(([, o]) => o.type === 0x33 && nameOfObject(o) === name)![0];
    const style = (name: string) => [...objects].find(([, o]) => o.type === 0x35 && nameOfObject(o) === name)![0];
    for (const h of inserts) {
      expect(refsOf(objects.get(h + 1)!.data)).toEqual(["8:0", `5:${layerHandle("0")}`, `5:${style("Standard")}`]);
      expect(refsOf(objects.get(h + 2)!.data)).toEqual(["12:2", `5:${layerHandle("WALLS")}`, `5:${style("NOTES")}`]);
      expect(refsOf(objects.get(h + 3)!.data)).toEqual(["12:3", `5:${layerHandle("WALLS")}`, `5:${style("Standard")}`]);
      for (const k of [1, 2, 3]) {
        const common = readDwgCommonEntity(new DwgBits(objects.get(h + k)!.data), true, true)!;
        expect([common.refs.entmode, common.refs.xdicMissing, common.color, common.lineweight]).toEqual([0, true, 256, 29]);
      }
    }
  });

  /**
   * ⛔ **The SEQEND: entmode 0, owned by the INSERT, on the INSERT's layer, and
   * nothing else** — 65 of 65 real ones, each field.
   */
  it("⛔ each SEQEND is owned by its INSERT and sits on the INSERT's layer", () => {
    for (const h of inserts) {
      const seqend = objects.get(h + 4)!;
      const common = readDwgCommonEntity(new DwgBits(seqend.data), true, true)!;
      expect([common.type, common.refs.entmode, common.refs.xdicMissing, common.color, common.lineweight]).toEqual([
        0x06, 0, true, 256, 29,
      ]);
      const insertLayer = refsOf(objects.get(h)!.data)[0]!;
      expect(refsOf(seqend.data)).toEqual(["12:4", insertLayer]);
      // ⚠ Nothing after the common data: §20.4.8 is the common data alone.
      expect(dwgDataStreamEnd(seqend.data, true)).not.toBeNull();
    }
  });

  /**
   * ⛔⛔ **WHERE EACH VALUE IS, AND HOW BIG** — the placeholder carried through
   * the reference, `flattenBlockRef`'s transform. ROOM-2 is turned 90° at 1.5:
   * `NUMBER`'s anchor (0, 0.3) lands at (52 − 0.45, 44), 1.8 high, turned π/2.
   * ⚠ Close to 1e-12 rather than exact: the turn goes through `cos(π/2)`,
   * which is 6e-17, not 0. A wrong base point or scale moves these by tenths.
   */
  it("⛔⛔ each ATTRIB's anchor, height and rotation are its placeholder's, placed by its reference", () => {
    const [one, two] = [...inserts].sort((a, b) => a - b);
    const near = (p: readonly number[], q: readonly number[]) => {
      expect(p[0]).toBeCloseTo(q[0]!, 12);
      expect(p[1]).toBeCloseTo(q[1]!, 12);
    };
    // NUMBER — centre/middle: the ALIGNMENT point is the anchor.
    const n1 = attribute(one! + 1).attribute;
    const n2 = attribute(two! + 1).attribute;
    near(n1.alignment, [70, 22.3]);
    near(n2.alignment, [51.55, 44]);
    expect([n1.height, n1.rotation, n1.hAlign, n1.vAlign]).toEqual([1.2, 0, 1, 2]);
    expect(n2.height).toBeCloseTo(1.8, 12);
    expect(n2.rotation).toBeCloseTo(Math.PI / 2, 12);
    // NAME — left/baseline: ONE point, the insertion.
    const m1 = attribute(one! + 2).attribute;
    const m2 = attribute(two! + 2).attribute;
    near(m1.insertion, [66.5, 20.5]);
    near(m2.insertion, [54.25, 38.75]);
    expect([m1.hAlign, m1.vAlign, m1.value, m2.value]).toEqual([0, 0, "OFFICE", "ROOM"]);
    // AREA — right/bottom.
    near(attribute(one! + 3).attribute.alignment, [73.5, 20.2]);
    near(attribute(two! + 3).attribute.alignment, [54.7, 49.25]);
  });

  /**
   * ⚠⚠ **THE ESTIMATED INSERTION POINT — header item 8, extended to attributes.**
   * A justified attribute stores its anchor as the ALIGNMENT point (exact) and
   * the left end of its baseline as the INSERTION point, which the reference
   * application computes from glyphs and Draft estimates: back along the
   * baseline by `estimateTextWidth` (half for centre, all for right), and DOWN
   * the text's own y axis to where `textRenderer.ts` puts the first baseline —
   * a full height for top, half for middle, none for bottom. Asserted from
   * those two rules, not from the file: on ROOM-2, turned 90°, "down" is +x.
   */
  it("⚠⚠ a justified attribute's insertion point is the start of the baseline Draft draws", () => {
    const [one, two] = [...inserts].sort((a, b) => a - b);
    const near = (p: readonly number[], q: readonly number[]) => {
      expect(p[0]).toBeCloseTo(q[0]!, 12);
      expect(p[1]).toBeCloseTo(q[1]!, 12);
    };
    // NUMBER, middle centre, 1.2 high: half the width back, half the height down.
    near(attribute(one! + 1).attribute.insertion, [70 - estimateTextWidth("101", 1.2) / 2, 22.3 - 0.6]);
    // Turned 90° at 1.5: back is −y, down is +x.
    near(attribute(two! + 1).attribute.insertion, [51.55 + 0.9, 44 - estimateTextWidth("102", 1.8) / 2]);
    // AREA, bottom right: the whole width back, nothing down.
    near(attribute(one! + 3).attribute.insertion, [73.5 - estimateTextWidth("120 SF", 0.5), 20.2]);
    // LEVEL's ATTDEF, top left: nothing back, a full height down.
    const level = [...objects.values()].find((o) => o.type === 0x03 && attributeOf(o).tag === "LEVEL")!;
    near(attributeOf(level).insertion, [-3.5, 1.7 - 0.4]);
  });

  /**
   * ⚠⚠ **An ATTRIB of a NOTES-style placeholder carries NOTES' width factor on
   * itself**, as a TEXT does — §20.4.3's 41 is what the reference application
   * draws from. The ATTRIB's width factor equals its ATTDEF's on 507 of 507
   * real ones.
   */
  it("⚠ the NOTES-style ATTRIB and its ATTDEF carry the style's width factor", () => {
    const def = [...objects].find(([, o]) => o.type === 0x03 && attributeOf(o).tag === "NAME")![1];
    expect(attributeOf(def).widthFactor).toBe(0.8);
    for (const h of inserts) expect(attribute(h + 2).attribute.widthFactor).toBe(0.8);
  });

  /**
   * ⛔⛔ **THE MODES.** `AREA` is invisible on its ATTDEF and on each ATTRIB
   * (§20.4.4 flag 1); `LEVEL` is constant (flag 2) and has NO ATTRIB — a
   * constant value is the definition's, and the reference application draws
   * the ATTDEF in every reference. ⚠ 0 of 870 real attributes set any mode
   * bit: on the checklist.
   */
  it("⛔⛔ the invisible placeholder is flagged on both records; the constant one has no ATTRIB", () => {
    const flagsOf = (tag: string) =>
      [...objects.values()]
        .filter((o) => (o.type === 0x02 || o.type === 0x03) && attributeOf(o).tag === tag)
        .map((o) => [o.type, attributeOf(o).flags]);
    expect(flagsOf("AREA")).toEqual([[0x02, 1], [0x02, 1], [0x03, 1]]);
    expect(flagsOf("LEVEL")).toEqual([[0x03, 2]]);
    expect(flagsOf("NUMBER")).toEqual([[0x02, 0], [0x02, 0], [0x03, 0]]);
  });

  /**
   * ⛔⛔ **§20.4.4's collar, byte for byte what the reference application
   * writes**: version 0, attribute type 1, field length 0, the lock bit SET
   * (694 of 870, and an ATTRIB's always its ATTDEF's), and ATTDEF's second
   * version byte 0. Read raw, because `readDwgAttribute` drops four of the six.
   */
  it("⛔⛔ every attribute's collar is the corpus's: 0, 1, 0, flags, locked, and 0 on an ATTDEF", () => {
    for (const o of objects.values()) {
      if (o.type !== 0x02 && o.type !== 0x03) continue;
      expect(collarOf(o.data), `type ${o.type}`).toEqual({
        version: 0,
        attributeType: 1,
        fieldLength: 0,
        flags: attributeOf(o).flags,
        lock: 1,
        definitionVersion: o.type === 0x03 ? 0 : null,
      });
    }
  });

  it("⛔ an ATTDEF's strings are its DEFAULT, its tag and its tag again as the prompt", () => {
    const defs = [...objects.values()].filter((o) => o.type === 0x03).map((o) => {
      const s = readDwgStringStream(o.data, true)!;
      return [s.tu(), s.tu(), s.tu()];
    });
    expect(defs).toEqual([
      ["000", "NUMBER", "NUMBER"],
      ["ROOM", "NAME", "NAME"],
      ["0 SF", "AREA", "AREA"],
      ["L1", "LEVEL", "LEVEL"],
    ]);
  });

  /**
   * ⛔⛔ **§20.4.52's flag and lists.** ROOM's header sets *has attributes* and
   * owns its polyline and four ATTDEFs; MARK's and model space's clear it
   * (37 of 37 and 290 of 290 real headers follow that rule). **No header owns
   * an ATTRIB or a SEQEND** — 0 of 327 real ones do.
   */
  it("⛔⛔ ROOM's header has attributes and owns its ATTDEFs; no header owns an ATTRIB or SEQEND", () => {
    const headers = [...objects].filter(([, o]) => o.type === 0x31);
    const flag = Object.fromEntries(headers.map(([, o]) => [nameOfObject(o), readDwgBlockHeader(o.data, true, true)!.header.hasAttributes]));
    expect(flag).toEqual({ "*Model_Space": false, "*Paper_Space": false, MARK: false, ROOM: true, "*D": false });
    const owned = headers.flatMap(([, o]) => refsOf(o.data).map((r) => Number(r.split(":")[1])));
    for (const h of owned) expect([0x02, 0x06]).not.toContain(objects.get(h)?.type);
    const roomRefs = refsOf(objects.get(room)!.data);
    const block = room + 1;
    expect(roomRefs.slice(2, 9)).toEqual([
      `3:${block}`,
      ...[1, 2, 3, 4, 5].map((k) => `3:${block + k}`),
      `3:${block + 6}`,
    ]);
    expect([1, 2, 3, 4, 5].map((k) => objects.get(block + k)!.type)).toEqual([0x4d, 0x03, 0x03, 0x03, 0x03]);
  });

  it("⛔ each ATTDEF is owned by ROOM's header, entmode 0, and ends layer, style", () => {
    for (const k of [2, 3, 4, 5]) {
      const h = room + 1 + k;
      const common = readDwgCommonEntity(new DwgBits(objects.get(h)!.data), true, true)!;
      expect(common.refs.entmode).toBe(0);
      expect(refsOf(objects.get(h)!.data)[0]).toBe(`12:${h - room}`);
      expect(tailOf(objects.get(h)!.data)).toHaveLength(1);
    }
  });
});

/** An ATTRIB's or ATTDEF's fields, through Draft's reader. */
function attributeOf(o: { data: Uint8Array }) {
  return readDwgAttribute(o.data, true, true, true)!.attribute;
}

/**
 * §20.4.4's collar, read RAW — `readDwgAttribute` reads the version, the field
 * length, the lock bit and ATTDEF's second version byte and returns none of them.
 */
function collarOf(data: Uint8Array) {
  const b = new DwgBits(data);
  const common = readDwgCommonEntity(b, true, true)!;
  const flags = b.rc();
  if (!(flags & 0x01)) b.rd();
  b.rd2();
  if (!(flags & 0x02)) {
    b.dd(0);
    b.dd(0);
  }
  b.be();
  b.bt();
  if (!(flags & 0x04)) b.rd();
  if (!(flags & 0x08)) b.rd();
  b.rd();
  if (!(flags & 0x10)) b.rd();
  if (!(flags & 0x20)) b.bs();
  if (!(flags & 0x40)) b.bs();
  if (!(flags & 0x80)) b.bs();
  const version = b.rc();
  const attributeType = b.rc();
  const fieldLength = b.bs();
  const attributeFlags = b.rc();
  const lock = b.b();
  const definitionVersion = common.type === 0x03 ? b.rc() : null;
  return { version, attributeType, fieldLength, flags: attributeFlags, lock, definitionVersion };
}

/**
 * ⛔⛔ **HANDLE STABILITY — what adding the room tag moved, and nothing else.**
 * Compared against `dwgSampleDrawing({ attributes: false })` — the drawing that
 * was opened in the reference application with AUDIT 0 at `db593b29`, written by
 * today's writer (so with the hatches' corrected gradient colour): every object
 * at handles 1–58 is byte-identical except the four that NAME something the
 * room tag moved — the BLOCK CONTROL and `*Model_Space`'s header, whose lists
 * grew, and MARK's two INSERTs, whose definition moved from 59 to 69. 43 are
 * unchanged.
 */
describe("⛔⛔ the room tag moves only what names it", () => {
  const before = objectsOf(dwgSampleBytes({ attributes: false }));
  // ⚠ Without the dimensions added after it, which move MARK and ROOM again.
  const after = objectsOf(dwgSampleBytes({ dimensions: false }));
  it("⛔⛔ handles 1–58 are byte-identical but for 1, 10, 31, 52 and 53", () => {
    const hex = (d: Uint8Array) => Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
    const changed: number[] = [];
    for (const [h, o] of before) {
      if (h > 58) continue;
      if (!after.has(h)) throw new Error(`handle ${h} vanished`);
      if (hex(o.data) !== hex(after.get(h)!.data)) changed.push(h);
    }
    // ⚠ 10 since 2026-09-23: the DIMSTYLE CONTROL names `Standard`, which is
    // allocated after every definition and so moves with ROOM's eight records.
    expect(changed).toEqual([1, 10, 31, 52, 53]);
    // ⚠ Vacuity: the comparison really covers the file — every table, style,
    // layer, text and curve.
    expect([...before.keys()].filter((h) => h <= 58).length - changed.length).toBe(42);
  });
});

describe("⛔⛔⛔ ellipses, splines and hatches — the sample's five", () => {
  let counter = 0;
  const back = importDwg(exported.bytes!, () => `C${counter++}`)!;
  const objects = objectsOf(exported.bytes!);
  const ofType = (type: number) => [...objects].filter(([, o]) => o.type === type);
  const ellipses = back.entities.filter((e) => e.type === "ellipse") as Extract<Entity, { type: "ellipse" }>[];
  const hatches = back.entities.filter((e) => e.type === "hatch") as Extract<Entity, { type: "hatch" }>[];
  const source = dwgSampleDrawing();

  it("⛔⛔ the closed ellipse comes back tilted, centred and proportioned exactly, sweeping 0 to 2π", () => {
    const e = ellipses.find((x) => x.center.x === 20)!;
    expect([e.center, e.major, e.ratio, e.layerId]).toEqual([{ x: 20, y: 40 }, { x: 6, y: 2 }, 0.5, "0"]);
    expect([e.startParam, e.endParam]).toEqual([0, Math.PI * 2]);
  });

  it("⛔⛔ the elliptical arc keeps its vertical axis and its two PARAMETERS, unconverted", () => {
    const e = ellipses.find((x) => x.center.x === 40)!;
    expect([e.center, e.major, e.ratio, e.layerId]).toEqual([{ x: 40, y: 40 }, { x: 0, y: 5 }, 0.4, "WALLS"]);
    expect([e.startParam, e.endParam]).toEqual([0, Math.PI]);
  });

  it("⚠⚠ each ELLIPSE is the corpus's shape: Z 0, a plain (0,0,1) extrusion, nothing after the layer", () => {
    const records = ofType(0x23);
    expect(records.length).toBe(2);
    for (const [, o] of records) {
      const r = readDwgSimpleEntity(o.data, true, true)!;
      expect([r.entity.point[2], r.entity.vector[2]], "centre and axis Z").toEqual([0, 0]);
      // ⚠ The reader does not surface the extrusion, so §20.4.39's three
      // `3BD`s are walked here: centre, axis, then the extrusion.
      const b = new DwgBits(o.data);
      readDwgCommonEntity(b, true, true);
      b.bd3();
      b.bd3();
      expect(b.bd3(), "a plain (0, 0, 1)").toEqual([0, 0, 1]);
      expect(r.dataEnd, "the record ends where §20.1 says it does").toBe(dwgDataStreamEnd(o.data, true));
      expect(tailOf(o.data), "one LAYER and nothing after it").toEqual([]);
    }
  });

  /**
   * ⛔⛔ **THE CURVE, compared where it is DEFINED rather than sampled.** Draft
   * draws the spline as `splineSpans`' Bézier chain; what comes back is a
   * B-spline whose control points must BE that chain's points, in order, with
   * knots tripled at each join — the one knot vector under which the two are
   * the same curve. Equality, not closeness: nothing is computed on the way.
   */
  it("⛔⛔ the spline comes back as the Bézier chain Draft draws, control point for control point", () => {
    const s = back.entities.find((e) => e.type === "spline") as Extract<Entity, { type: "spline" }>;
    const drawn = [...source.all()].find((e) => e.id === "14") as Extract<Entity, { type: "spline" }>;
    const spans = splineSpans({ points: drawn.points, closed: false });
    expect(spans.length).toBe(3);
    const chain = [spans[0]!.p0, ...spans.flatMap((c) => [c.p1, c.p2, c.p3])];
    expect(s.nurbs!.degree).toBe(3);
    expect(s.nurbs!.controls).toEqual(chain.map((p) => ({ x: p.x, y: p.y })));
    expect(s.nurbs!.knots).toEqual([0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3]);
    expect(s.nurbs!.weights).toBeUndefined();
    expect(s.closed).toBe(false);
    // ⚠ And the curve through its FIT POINTS: each lies on it, exactly, at a knot.
    for (let i = 0; i < drawn.points.length; i++) {
      expect(bsplinePointAt(s.nurbs!, i)).toEqual(drawn.points[i]);
    }
  });

  it("⚠⚠ the SPLINE is the corpus's control-point shape: scenario 1, flags 0, parameter 15, 1e-9 and 1e-10", () => {
    const [, o] = ofType(0x24)[0]!;
    expect(splineHeadOf(o.data)).toEqual({
      scenario: 1,
      splineFlags: 0,
      knotParameter: 15,
      degree: 3,
      rational: false,
      closed: false,
      periodic: false,
      knotTolerance: 1e-9,
      controlTolerance: 1e-10,
      knots: 14,
      controls: 10,
      weighted: false,
    });
    expect(tailOf(o.data)).toEqual([]);
    const r = readDwgSpline(o.data, true, true)!;
    expect(r.dataEnd, "the record ends where §20.1 says it does").toBe(dwgDataStreamEnd(o.data, true));
  });

  it("⛔⛔ the pattern hatch comes back: ANSI31, its rectangle, its island, island mode normal", () => {
    const h = hatches.find((x) => x.patternName !== "SOLID")!;
    expect([h.patternName, h.patternScale, h.patternAngle, h.islandMode, h.layerId]).toEqual(["ANSI31", 1, 0, "normal", "0"]);
    // ⚠ A segment path reads back with its closing point repeated.
    expect(h.loops).toEqual([
      [{ x: 30, y: 2 }, { x: 42, y: 2 }, { x: 42, y: 12 }, { x: 30, y: 12 }, { x: 30, y: 2 }],
      [{ x: 34, y: 5 }, { x: 38, y: 5 }, { x: 38, y: 9 }, { x: 34, y: 9 }, { x: 34, y: 5 }],
    ]);
  });

  it("⛔⛔ the solid hatch comes back SOLID, its triangle and its layer", () => {
    const h = hatches.find((x) => x.patternName === "SOLID")!;
    expect(h.layerId).toBe("WALLS");
    expect(h.loops).toEqual([[{ x: 5, y: 30 }, { x: 15, y: 30 }, { x: 10, y: 38 }, { x: 5, y: 30 }]]);
  });

  /**
   * ⚠⚠ **Every field the writer CHOSE, against the corpus's spelling of it.**
   * The counts are at each field in `dwgExport.ts`; this asserts the sample
   * carries exactly those spellings, so a change to any one is a change here.
   */
  it("⚠⚠ each HATCH is the corpus's shape, field for field", () => {
    const records = ofType(0x4e);
    expect(records.length).toBe(2);
    for (const [, o] of records) {
      const h = hatchBodyOf(o.data);
      // 168 of 185.
      expect(h.gradient).toEqual({
        isGradient: 0,
        reserved: 0,
        angle: 0,
        shift: 0,
        singleColor: 0,
        tint: 1,
        colors: [
          // ⚠ The corpus's SIGNED decode, literally — not a hand-converted hex
          // long, which is how `0xC3000000` stood here, agreeing with the
          // writer's same slip until the reference application's re-save
          // rewrote it.
          { value: 0, unknownShort: 0, rgb: -1040187137, ignoredByte: 0 },
          { value: 1, unknownShort: 0, rgb: -1023410432, ignoredByte: 0 },
        ],
      });
      // 185 of 185; 114 of 114 non-associative.
      expect([h.elevation, h.extrusion, h.associative]).toEqual([0, [0, 0, 1], false]);
      // No path names a source. ⚠ Each path's FLAG is its nesting, which is not
      // one value per hatch — asserted per hatch below.
      for (const path of h.paths) expect(path.boundaryHandles).toBe(0);
      // 163 of 185 carry one seed; 58 real seeds are the origin.
      expect(h.seeds).toEqual([[0, 0]]);
      expect(h.patternType, "predefined — library and SOLID alike").toBe(1);
      expect(tailOf(o.data), "one LAYER and nothing after it").toEqual([]);
      const r = readDwgHatch(o.data, true, true)!;
      expect(h.end, "the verbatim decode ends where the reader does").toBe(r.dataEnd);
      expect(r.dataEnd + r.stringStreamBits, "and the strings fill the rest").toBe(dwgDataStreamEnd(o.data, true));
    }
  });

  it("⛔⛔ the pattern hatch's paths, pattern block, definition line and strings", () => {
    const [, o] = ofType(0x4e).find(([, x]) => !hatchBodyOf(x.data).solid)!;
    const h = hatchBodyOf(o.data);
    expect(h.style, "normal").toBe(0);
    // ⛔ The rectangle EXTERNAL (1), its island OUTERMOST (16) and nothing else —
    // the corpus's spelling on all 39 of its depth-1 islands. Flag 1 on both,
    // until 2026-09-23, reads as `normal` to a reader applying the style by flag.
    expect(h.paths.map((p) => p.flag)).toEqual([1, 16]);
    expect(h.paths.map((p) => p.lines)).toEqual([
      [[[30, 2], [42, 2]], [[42, 2], [42, 12]], [[42, 12], [30, 12]], [[30, 12], [30, 2]]],
      [[[34, 5], [38, 5]], [[38, 5], [38, 9]], [[38, 9], [34, 9]], [[34, 9], [34, 5]]],
    ]);
    expect([h.pattern!.angle, h.pattern!.scale, h.pattern!.double]).toEqual([0, 1, false]);
    // ⚠ ANSI31: one family at 45°, 3.175 apart, through the hatch's ORIGIN —
    // (30, 2), the rectangle's corner — with its offset turned into x/y.
    expect(h.pattern!.lines.length).toBe(1);
    const [line] = h.pattern!.lines;
    expect(line!.angle).toBeCloseTo(Math.PI / 4, 15);
    expect(line!.origin).toEqual([30, 2]);
    expect(line!.offset[0]).toBeCloseTo(-3.175 / Math.SQRT2, 12);
    expect(line!.offset[1]).toBeCloseTo(3.175 / Math.SQRT2, 12);
    expect(line!.dashes).toEqual([]);
    // ⛔ The gradient's name FIRST, then the pattern's.
    const strings = readDwgStringStream(o.data, true)!;
    expect([strings.tu(), strings.tu()]).toEqual(["LINEAR", "ANSI31"]);
  });

  it("⚠ the solid hatch stores no pattern block and names itself SOLID", () => {
    const [, o] = ofType(0x4e).find(([, x]) => hatchBodyOf(x.data).solid)!;
    expect(hatchBodyOf(o.data).pattern).toBeNull();
    expect(hatchBodyOf(o.data).paths.map((p) => p.flag), "one boundary, EXTERNAL").toEqual([1]);
    const strings = readDwgStringStream(o.data, true)!;
    expect([strings.tu(), strings.tu()]).toEqual(["LINEAR", "SOLID"]);
  });
});

/** One drawing of `entities`, exported, and read back. */
function roundTrip(entities: Entity[], prepare?: (d: Drawing) => void) {
  const drawing = createDrawing();
  prepare?.(drawing);
  for (const e of entities) drawing.add(e);
  const result = exportDwg(drawing, { now: WHEN });
  let n = 0;
  const back = importDwg(result.bytes!, () => `T${n++}`)!;
  return { result, back, objects: objectsOf(result.bytes!) };
}

/** A spline's fit points when it has none — typed, so the literal is not `never[]`. */
const NO_POINTS: { x: number; y: number }[] = [];

const RECT = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 8 },
  { x: 0, y: 8 },
];

const hatchOf = (id: string, loops: { x: number; y: number }[][], opts: Parameters<typeof makeHatchFields>[2] = {}, extra: object = {}): Entity =>
  ({ id, layerId: "0", ...makeHatchFields([], loops, opts), ...extra }) as Entity;

describe("⛔⛔ curves and fills the DWG cannot carry whole — written as far as they go, and named", () => {
  it("⛔⛔ a CLOSED fit-point spline closes in the file as the reference application's 12 closed splines do", () => {
    const { result, back, objects } = roundTrip([
      { id: "s", type: "spline", layerId: "0", closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }] } as Entity,
    ]);
    const s = back.entities[0] as Extract<Entity, { type: "spline" }>;
    expect(s.closed).toBe(true);
    const c = s.nurbs!.controls;
    expect(c[0], "the first control point repeated as the last").toEqual(c[c.length - 1]);
    expect(s.nurbs!.knots).toEqual([0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3]);
    const [[, o]] = [...objects].filter(([, x]) => x.type === 0x24);
    expect(splineHeadOf(o!.data).closed).toBe(true);
    expect(result.approximated.get("splineFitPoints")).toBe(1);
  });

  it("⚠ a spline whose tangents are held still goes out as the curve Draft draws", () => {
    const drawn = { id: "s", type: "spline", layerId: "0", closed: false, startTangent: 1, endTangent: -0.5, points: [{ x: 0, y: 0 }, { x: 10, y: 3 }] } as Extract<Entity, { type: "spline" }>;
    const { back } = roundTrip([drawn]);
    const s = back.entities[0] as Extract<Entity, { type: "spline" }>;
    const [span] = splineSpans({ points: drawn.points, closed: false, startTangent: 1, endTangent: -0.5 });
    expect(s.nurbs!.controls).toEqual([span!.p0, span!.p1, span!.p2, span!.p3].map((p) => ({ x: p.x, y: p.y })));
  });

  /**
   * ⚠⚠ **A control-point spline is the file's curve returned to it** — the
   * round trip closes, and there is nothing to report. The rational one is the
   * branch no real file witnesses: §20.4.40's weight is lettered `D`, and 0 of
   * 11,879 corpus splines carry one. Draft's reader and writer agree here;
   * the reference application has not been asked.
   */
  it("⛔⛔ a control-point spline goes out as itself, weights included, and is not reported", () => {
    const nurbs = {
      degree: 2,
      controls: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, Math.SQRT1_2, 1],
    };
    const { result, back, objects } = roundTrip([
      { id: "n", type: "spline", layerId: "0", closed: false, points: NO_POINTS, nurbs } as Entity,
    ]);
    const s = back.entities[0] as Extract<Entity, { type: "spline" }>;
    expect(s.nurbs).toEqual(nurbs);
    expect(result.approximated.size).toBe(0);
    const [[, o]] = [...objects].filter(([, x]) => x.type === 0x24);
    expect([splineHeadOf(o!.data).rational, splineHeadOf(o!.data).weighted]).toEqual([true, true]);
  });

  /**
   * ⚠ A control-point spline's closed flag is the file's, carried rather than
   * derived — the curve closes by its knots and control points either way.
   */
  it("⚠ a CLOSED control-point spline keeps its closed bit", () => {
    const nurbs = {
      degree: 1,
      controls: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }, { x: 0, y: 0 }],
      knots: [0, 0, 1, 2, 3, 3],
    };
    const { back, objects } = roundTrip([{ id: "n", type: "spline", layerId: "0", closed: true, points: NO_POINTS, nurbs } as Entity]);
    expect((back.entities[0] as Extract<Entity, { type: "spline" }>).closed).toBe(true);
    const [[, o]] = [...objects].filter(([, x]) => x.type === 0x24);
    expect(splineHeadOf(o!.data).closed).toBe(true);
  });

  it("⚠ weights that are all 1 go out as a polynomial spline — the same curve, as dxf.ts writes it", () => {
    const nurbs = { degree: 1, controls: [{ x: 0, y: 0 }, { x: 5, y: 5 }], knots: [0, 0, 1, 1], weights: [1, 1] };
    const { back, objects } = roundTrip([{ id: "n", type: "spline", layerId: "0", closed: false, points: NO_POINTS, nurbs } as Entity]);
    expect((back.entities[0] as Extract<Entity, { type: "spline" }>).nurbs!.weights).toBeUndefined();
    const [[, o]] = [...objects].filter(([, x]) => x.type === 0x24);
    expect(splineHeadOf(o!.data).weighted).toBe(false);
  });

  it("⛔ a spline with no curve to write is SKIPPED and named — too few points, or knots that do not fit", () => {
    const { result, back } = roundTrip([
      { id: "a", type: "spline", layerId: "0", closed: false, points: [{ x: 1, y: 1 }] } as Entity,
      {
        id: "b",
        type: "spline",
        layerId: "0",
        closed: false,
        points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        nurbs: { degree: 3, controls: [{ x: 0, y: 0 }, { x: 1, y: 1 }], knots: [0, 1] },
      } as Entity,
    ]);
    expect(result.skipped.get("splineInvalid")).toBe(2);
    expect(result.entities).toBe(0);
    expect(back.entities).toEqual([]);
  });

  /**
   * ⚠ §20.4.40's reader refuses a degree above 32, and `bsplineRefusal` does
   * not — so a curve Draft draws can still be one the DWG cannot hold. Skipped
   * and named, not thrown: the rest of the drawing still goes out.
   */
  it("⚠ a control-point spline of degree 33 is skipped and named, and the drawing still goes out", () => {
    const degree = 33;
    const controls = Array.from({ length: degree + 1 }, (_, i) => ({ x: i, y: i % 2 }));
    const knots = [...Array(degree + 1).fill(0), ...Array(degree + 1).fill(1)];
    const { result } = roundTrip([
      { id: "d", type: "spline", layerId: "0", closed: false, points: NO_POINTS, nurbs: { degree, controls, knots } } as Entity,
      { id: "l", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } as Entity,
    ]);
    expect(result.skipped.get("splineInvalid")).toBe(1);
    expect(result.entities).toBe(1);
  });

  it("⛔⛔ an ASSOCIATIVE hatch goes out non-associative and says so — by boundary objects or by pick point", () => {
    const { result, objects } = roundTrip([
      { ...hatchOf("h1", [RECT]), boundaryIds: ["x"] } as Entity,
      { ...hatchOf("h2", [RECT]), pickPoint: { x: 4, y: 3 } } as Entity,
    ]);
    expect(result.approximated.get("hatchAssociative")).toBe(2);
    const bodies = [...objects].filter(([, o]) => o.type === 0x4e).map(([, o]) => hatchBodyOf(o.data));
    expect(bodies.map((b) => b.associative)).toEqual([false, false]);
    // ⚠ The pick point is the hatch's SEED — the click that found it.
    expect(bodies.map((b) => b.seeds)).toEqual([[[0, 0]], [[4, 3]]]);
  });

  it("⛔ a pattern neither the drawing nor the library knows goes out SOLID, as Draft draws it, and is named", () => {
    const { result, back, objects } = roundTrip([hatchOf("h", [RECT], { patternName: "NO_SUCH_PATTERN" })]);
    expect(result.approximated.get("hatchPatternMissing")).toBe(1);
    expect((back.entities[0] as Extract<Entity, { type: "hatch" }>).patternName).toBe("SOLID");
    // ⚠ The reader names any solid fill SOLID, so the record's own name is read too.
    const [, o] = [...objects].find(([, x]) => x.type === 0x4e)!;
    const strings = readDwgStringStream(o.data, true)!;
    expect([strings.tu(), strings.tu()]).toEqual(["LINEAR", "SOLID"]);
    expect(hatchBodyOf(o.data).pattern).toBeNull();
  });

  it("⛔ a solid fill's own colour is named; the control, a pattern hatch's, is not", () => {
    const { result } = roundTrip([
      hatchOf("s", [RECT], { patternName: "SOLID", solidColor: "#00ff00" }),
      hatchOf("p", [RECT], { patternName: "ANSI31", solidColor: "#00ff00" }),
    ]);
    expect(result.approximated.get("hatchSolidColor")).toBe(1);
  });

  it("⛔⛔ a MASK is not written, and is named", () => {
    const { result, back } = roundTrip([hatchOf("m", [RECT], { patternName: "SOLID", mask: true })]);
    expect(result.skipped.get("hatchMask")).toBe(1);
    expect(result.entities).toBe(0);
    expect(back.entities).toEqual([]);
  });

  it("⚠ a hatch whose loops enclose nothing is not written, and is named; a degenerate loop beside a good one is dropped", () => {
    const empty = roundTrip([hatchOf("e", [[{ x: 0, y: 0 }, { x: 1, y: 1 }]])]);
    expect(empty.result.skipped.get("hatchEmpty")).toBe(1);
    expect(empty.result.entities).toBe(0);
    const doubled = [RECT[0]!, RECT[1]!, RECT[1]!, RECT[2]!, RECT[3]!];
    const mixed = roundTrip([hatchOf("m", [[...RECT, { x: 0, y: 0 }], [{ x: 3, y: 3 }, { x: 3, y: 3 }], doubled])]);
    const h = mixed.back.entities[0] as Extract<Entity, { type: "hatch" }>;
    // ⚠ The repeated closing point of the first loop does not become a
    // zero-length segment; it comes back as the reader's own closing point.
    expect(h.loops).toEqual([[...RECT, RECT[0]], [...RECT, RECT[0]]]);
    // ⚠ And the reader would hide a zero-length segment by merging its ends, so
    // the RECORD is read: four segments per ring, none of them a point.
    const [, o] = [...mixed.objects].find(([, x]) => x.type === 0x4e)!;
    const paths = hatchBodyOf(o.data).paths;
    expect(paths.map((p) => p.lines.length)).toEqual([4, 4]);
    for (const p of paths) for (const [a, b] of p.lines) expect(a, "a zero-length boundary segment").not.toEqual(b);
  });

  it("⛔ each island mode goes out as §20.4.75's style and comes back", () => {
    const modes = ["normal", "outer", "ignore"] as const;
    const { back, objects } = roundTrip(modes.map((m, i) => hatchOf(`h${i}`, [RECT], { islandMode: m })));
    expect((back.entities as Extract<Entity, { type: "hatch" }>[]).map((h) => h.islandMode)).toEqual([...modes]);
    const styles = [...objects].filter(([, o]) => o.type === 0x4e).map(([, o]) => hatchBodyOf(o.data).style);
    expect(styles).toEqual([0, 1, 2]);
  });

  it("⛔ a hatch's own angle and scale go out on the pattern block and come back", () => {
    const { back } = roundTrip([hatchOf("h", [RECT], { patternName: "ANSI31", patternAngle: 0.3, patternScale: 2.5 })]);
    const h = back.entities[0] as Extract<Entity, { type: "hatch" }>;
    expect([h.patternAngle, h.patternScale]).toEqual([0.3, 2.5]);
  });

  /**
   * ⛔⛔ **A pattern the DRAWING defines goes out as its own lines, custom**,
   * and Draft's reader collects it back into the drawing's pattern store —
   * which is how a pattern the recipient's library lacks survives the trip.
   */
  it("⛔⛔ a drawing's own pattern goes out CUSTOM, with its lines, and returns to the drawing", () => {
    const lines = [
      { angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 2, dashes: [] },
      { angle: 90, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 4, dashes: [1.5, -0.5] },
    ];
    const { back, objects } = roundTrip([hatchOf("h", [RECT], { patternName: "Grid_Custom" })], (d) =>
      d.setPatternDefinitions([{ name: "Grid_Custom", description: "", lines }]),
    );
    const [[, o]] = [...objects].filter(([, x]) => x.type === 0x4e);
    const body = hatchBodyOf(o!.data);
    expect(body.patternType, "custom").toBe(2);
    const strings = readDwgStringStream(o!.data, true)!;
    expect([strings.tu(), strings.tu()], "upper-cased, as dxf.ts and every corpus name").toEqual(["LINEAR", "GRID_CUSTOM"]);
    expect(body.pattern!.lines.length).toBe(2);
    expect(body.pattern!.lines[1]!.dashes).toEqual([1.5, -0.5]);
    const returned = back.patterns.find((p) => p.name.toLowerCase() === "grid_custom");
    expect(returned, "the reader collects the definition back").toBeDefined();
    expect(returned!.lines.map((l) => [l.angle, l.deltaY, l.dashes])).toEqual([
      [0, 2, []],
      [90, 4, [1.5, -0.5]],
    ]);
  });

  /**
   * ⚠ The header's EXTMIN/EXTMAX grow by each object's own bounds. The
   * sample's five sit inside what it already spans, so this is where a curve
   * or fill that forgot to grow them is seen.
   */
  it("⛔ each of the three grows the drawing's extents by its own bounds", () => {
    const extentsOf = (e: Entity) => {
      const d = createDrawing();
      d.add(e);
      const bytes = exportDwg(d, { now: WHEN }).bytes!;
      const system = readDwgSystemHeader(bytes)!;
      const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
      const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
      const header = readDwgHeaderSection(
        assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
        "AC1032",
      ).section;
      return [header.values["EXTMIN"], header.values["EXTMAX"]];
    };
    expect(extentsOf({ id: "e", type: "ellipse", layerId: "0", center: { x: 100, y: 50 }, major: { x: 0, y: 10 }, ratio: 0.5 } as Entity))
      .toEqual([[95, 40, 0], [105, 60, 0]]);
    expect(extentsOf(hatchOf("h", [[{ x: -7, y: 3 }, { x: 20, y: 3 }, { x: 20, y: 9 }]])))
      .toEqual([[-7, 3, 0], [20, 9, 0]]);
    const [min, max] = extentsOf({ id: "s", type: "spline", layerId: "0", closed: false, points: [{ x: 200, y: 0 }, { x: 210, y: 5 }, { x: 220, y: 0 }] } as Entity) as number[][];
    expect([min![0], max![0]]).toEqual([200, 220]);
  });

  it("⛔ every curve and fill reason renders, and none renders as its own key", () => {
    const { result } = roundTrip([
      { id: "s", type: "spline", layerId: "0", closed: false, points: [{ x: 0, y: 0 }, { x: 4, y: 1 }] } as Entity,
      { id: "bad", type: "spline", layerId: "0", closed: false, points: NO_POINTS } as Entity,
      { ...hatchOf("a", [RECT]), boundaryIds: ["x"] } as Entity,
      hatchOf("u", [RECT], { patternName: "NO_SUCH_PATTERN" }),
      hatchOf("c", [RECT], { patternName: "SOLID", solidColor: "#00ff00" }),
      hatchOf("m", [RECT], { mask: true }),
      hatchOf("e", []),
    ]);
    expect([...result.approximated.keys()].sort()).toEqual([
      "hatchAssociative",
      "hatchPatternMissing",
      "hatchSolidColor",
      "splineFitPoints",
    ]);
    expect([...result.skipped.keys()].sort()).toEqual(["hatchEmpty", "hatchMask", "splineInvalid"]);
    const lines = dwgExportDegraded(result);
    // ⚠ Seven reasons plus the unconditional model-space sentence.
    expect(lines.length).toBe(8);
    for (const line of lines) expect(line, "a key rendered instead of a sentence").not.toMatch(/^dwgExport\./);
  });
});

describe("§13.2 — what is refused, and what is exploded rather than dropped", () => {
  it("⛔ an entity type with no DWG writer is NAMED rather than silently dropped", () => {
    const drawing = createDrawing();
    // ⚠ This was a `text` until text was written (2026-09-23), then an
    // ellipse until ellipses were written the same day; a REGION still has no
    // DWG writer.
    drawing.add({
      id: "t",
      type: "region",
      layerId: "0",
      loops: [
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 5, y: 0, bulge: 0 },
          { x: 5, y: 5, bulge: 0 },
        ],
      ],
    } as Entity);
    drawing.add({
      id: "x",
      type: "xline",
      layerId: "0",
      at: { x: 0, y: 0 },
      dir: { x: 1, y: 0 },
    } as Entity);
    const out = exportDwg(drawing, { now: WHEN });
    expect(Object.fromEntries(out.unsupported)).toEqual({ region: 1, xline: 1 });
    expect(out.entities).toBe(0);
    expect(out.bytes, "a drawing of only unsupported entities is still a file").not.toBeNull();
  });

  /**
   * ⛔⛔ **A bulged polyline stays ONE polyline** (fix/094). Until then it
   * became LINEs and ARCs — one object several — and was counted
   * `polylineBulge`. `dwgPolylineWidth.test.ts` holds the spelling.
   */
  it("⛔⛔ a bulged polyline goes out as one LWPOLYLINE with its arcs, and nothing is counted", () => {
    const drawing = createDrawing();
    drawing.add({
      id: "p",
      type: "polyline",
      layerId: "0",
      closed: false,
      vertices: [
        { x: 0, y: 0, bulge: 1 },
        { x: 10, y: 0 },
        { x: 20, y: 10 },
      ],
    } as Entity);
    const out = exportDwg(drawing, { now: WHEN });
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(out.entities).toBe(1);

    let n = 0;
    const back = importDwg(out.bytes!, () => `B${n++}`)!;
    expect(back.entities.map((e) => e.type)).toEqual(["polyline"]);
    expect((back.entities[0] as { vertices: { bulge: number }[] }).vertices.map((v) => v.bulge)).toEqual([1, 0, 0]);
  });

  it("⚠ an empty drawing still writes a legal file with its tables", () => {
    const out = exportDwg(createDrawing(), { now: WHEN });
    expect(out.bytes).not.toBeNull();
    expect(out.entities).toBe(0);
    // ⚠ Layer `0` is written whether or not the drawing has one — §9's `CLAYER`
    // has to name a layer and the two BLOCK entities have to sit on one.
    expect(out.layers).toBe(1);
    let n = 0;
    const back = importDwg(out.bytes!, () => `E${n++}`)!;
    expect(back.entities).toEqual([]);
    expect(back.layers.map((l) => l.name)).toEqual(["0"]);
  });

  /**
   * ⛔⛔ **THE OMISSIONS ARE PART OF THE PRODUCT, NOT A TODO LIST.** This pins
   * the list so that adding a LAYOUT writer — or quietly deciding a drawing does
   * not need one — is a change to a test rather than a silent narrowing of what
   * the caller is told.
   */
  it("⛔ the drawing-level omissions are reported, not hidden", () => {
    const out = exportDwg(createDrawing(), { now: WHEN });
    expect(out.omitted).toContain("layouts");
    expect(out.omitted).toContain("vportTable");
    // ⚠ Dimension styles are WRITTEN since 2026-09-23.
    expect(out.omitted).not.toContain("dimStyleTable");
    // ⚠ Blocks are WRITTEN since 2026-09-23, so this must no longer claim them.
    expect(out.omitted).not.toContain("blocks");
    expect(out.omitted).toContain("classes");
  });
});

describe("⚠ determinism, and the sample a human can try", () => {
  it("⚠⚠ the same drawing and the same clock produce the same bytes", () => {
    const a = exportDwg(dwgSampleDrawing(), { now: WHEN });
    const b = exportDwg(dwgSampleDrawing(), { now: WHEN });
    expect(a.bytes!.length).toBe(b.bytes!.length);
    expect(a.bytes!.every((byte, i) => byte === b.bytes![i])).toBe(true);
  });

  /**
   * ⛔⛔ **THE ONLY ORACLE THAT SETTLES THE QUESTION IS THE REFERENCE
   * APPLICATION, AND IT IS NOT IN THIS REPOSITORY.** Set `DWG_EXPORT_SAMPLE` to
   * a path and this writes the sample drawing there.
   */
  it("⚠ writes a sample when asked, and otherwise says nothing", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see the import above
    const path = process.env.DWG_EXPORT_SAMPLE as string | undefined;
    if (path) writeFileSync(path, exported.bytes!);
    expect(exported.bytes!.length).toBeGreaterThan(0x100);
  });

  /**
   * ⛔⛔ **`samples/draft-written-AC1032.dwg` IS COMMITTED, AND A COMMITTED
   * GENERATED FILE GOES STALE SILENTLY.**
   *
   * It exists so the file can be opened in the reference application on a
   * machine that is not this one — the only oracle that settles whether this
   * writer works, and the one thing no test in this repository can supply. ⚠
   * But it sits in a tree beside `fixtures/`, whose files are REAL
   * reference-application output captured as input. This one is this writer's
   * output, and the day the writer changes it becomes a picture of a program
   * that no longer exists, indistinguishable from a current one.
   *
   * ▶ So it is compared byte for byte against what the writer produces NOW.
   * `exportDwg` is deterministic given a fixed `now` — the two runs that
   * produced the committed file were identical — so this is an equality rather
   * than a tolerance.
   *
   * ⚠⚠ It asserts against `exported`, the same object the rest of this file
   * checks, rather than re-deriving a drawing of its own. A guard holding its
   * own copy of `dwgSampleDrawing()` would drift into comparing the file against a
   * DIFFERENT drawing and still pass.
   */
  it("⛔⛔ the committed sample is what this writer produces today", () => {
    let onDisk: Uint8Array;
    try {
      // ⚠ No `@ts-expect-error` here, unlike the `writeFileSync` call above: the
      // directive on the IMPORT already covers every use in this file, so a
      // second one is UNUSED and `tsc` fails on that — TS2578. Caught by the
      // gate's build step, after `npx vitest run` passed this file green.
      onDisk = new Uint8Array(readFileSync("samples/draft-written-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-AC1032.dwg is missing. It is committed on purpose — " +
          "regenerate it with DWG_EXPORT_SAMPLE=samples/draft-written-AC1032.dwg " +
          "and commit the result.",
      );
    }
    const now = exported.bytes!;
    expect(
      onDisk.length,
      "the committed sample is a DIFFERENT LENGTH from what the writer produces now — " +
        "it is stale. Regenerate with DWG_EXPORT_SAMPLE and commit, and say in the " +
        "message what changed, because anyone testing that file in the reference " +
        "application was testing an older writer.",
    ).toBe(now.length);
    let firstDiff = -1;
    for (let k = 0; k < now.length; k++) {
      if (onDisk[k] !== now[k]) {
        firstDiff = k;
        break;
      }
    }
    expect(
      firstDiff,
      `the committed sample first differs at byte ${firstDiff} — it is stale, see above`,
    ).toBe(-1);
  });
});

/**
 * ⚠⚠ **THE LOSS REPORT IS A DRAFTER-FACING SURFACE, so it is tested as one.**
 * `dwgExportDegraded` is what turns the exporter's codes into the sentences a
 * save command prints; a code with no sentence is a loss the drafter never
 * hears about, which is the defect §13.2 exists to prevent.
 */
describe("⛔⛔ the loss report — every code reaches a sentence", () => {
  it("⚠ a clean export still says what a DWG from Draft is", () => {
    const lines = dwgExportDegraded(exported);
    // ⚠ The sample's one reason — its spline, see "the one change of kind".
    expect(lines.length, "the model-space sentence is unconditional").toBe(2);
    expect(lines[0]).toMatch(/^1 spline drawn through points/);
    expect(lines[1]).toMatch(/model space/i);
    // ⚠ Sheets are written since 2026-10-02, and 3D solids as meshes; the
    // sentence said "Sheets are not written yet" until then, and must not now.
    expect(lines[1]).toMatch(/model space and every sheet/);
    expect(lines[1]).toMatch(/3D solids are written as polyface meshes/);
    expect(lines[1]).not.toMatch(/not written yet/);
    // ⚠ Blocks are written since 2026-09-23; the sentence must stop saying otherwise.
    expect(lines[1]).not.toMatch(/Sheets, blocks/);
  });

  it("⛔⛔ an unsupported entity is NAMED, not merely counted", () => {
    const drawing = createDrawing();
    drawing.add({
      id: "t",
      type: "xline",
      layerId: "0",
      at: { x: 0, y: 0 },
      dir: { x: 1, y: 0 },
    } as Entity);
    const lines = dwgExportDegraded(exportDwg(drawing, { now: WHEN }));
    // ⚠ The noun a drafter sees in the properties panel, not the token `xline`
    // — `entityTypeName` reads it as *construction line*.
    expect(lines.some((l) => /construction line/i.test(l)), lines.join("\n")).toBe(true);
    expect(lines.some((l) => /\bxline\b/.test(l)), lines.join("\n")).toBe(false);
    expect(lines.some((l) => l.startsWith("1 object")), lines.join("\n")).toBe(true);
  });

  /**
   * ⛔ **EVERY REASON THIS EXPORTER CAN PRODUCE MUST HAVE A SENTENCE.** The
   * codes are strings, so a typo on either side is silent — this walks a
   * drawing that triggers every non-text one (the text reasons have their own
   * test) and asserts the count, which is the one check a missing key fails.
   * ⚠ Its title said "all six" while it enumerated eight; it names no number
   * now, so adding a reason cannot make it wrong again.
   */
  it("⛔ every geometry and layer approximation reason renders, and none renders as its own key", () => {
    const drawing = createDrawing();
    const off = makeLayer("OFF-LAYER", "#123456");
    off.on = false;
    drawing.addLayer(off);
    const dashed = makeLayer("DASHED", "#654321");
    dashed.linetype = "Hidden";
    dashed.lineweight = 0.5;
    drawing.addLayer(dashed);
    const child = makeLayer("CHILD", "#abcdef");
    child.parent = "DASHED";
    drawing.addLayer(child);
    drawing.add({
      id: "p",
      type: "polyline",
      layerId: "0",
      closed: false,
      vertices: [
        { x: 0, y: 0, bulge: 0.4 },
        { x: 10, y: 0 },
      ],
      color: "#ff0000",
      // ⛔ Colour was the only one of these three ever reported — the object's
      // own lineweight and linetype left as its layer's with nothing said.
      lineweight: 0.35,
      linetype: "Dashed",
      // ⛔ And the two the writer put out as defaults with nothing said.
      thickness: 2,
      elevation: 5,
    } as Entity);

    const out = exportDwg(drawing, { now: WHEN });
    expect([...out.approximated.keys()].sort()).toEqual([
      "entityColor",
      "entityLinetype",
      "entityLineweight",
      "entityPlane",
      "entityThickness",
      "layerLinetype",
      "layerLineweight",
      "layerNesting",
      "layerOff",
    ]);
    const lines = dwgExportDegraded(out);
    // ⚠ Nine reasons plus the unconditional model-space sentence (`polylineBulge` went in fix/094).
    expect(lines.length).toBe(10);
    // ⛔ `t` renders the KEY when the catalogue has no entry — a visible fault
    // rather than a crash, and therefore something a test has to look for.
    for (const line of lines) expect(line, "a key rendered instead of a sentence").not.toMatch(/^dwgExport\./);
  });
});

/**
 * ⛔⛔ **AN OBJECT'S OWN STATE — hidden, transparency, thickness, its plane —
 * which every record went out without, with nothing said.** Found 2026-09-23.
 * The first two are now WRITTEN, and are asserted by reading the file back
 * through `importDwg`; the last two are REPORTED, and are asserted by their
 * reason and their sentence. Each has a control, because a sentence that fires
 * on every drawing is one a drafter learns to skip.
 *
 * ⚠ One object of every written type, plus a bulged polyline — one record
 * since fix/094, where its segments were once separate records each carrying
 * the polyline's state.
 */
describe("⛔⛔ an object's own state — written where the DWG can hold it, named where it cannot", () => {
  const every = (own: Partial<Entity>): Entity[] =>
    [
      { id: "l", type: "line", a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      { id: "c", type: "circle", center: { x: 20, y: 0 }, radius: 2 },
      { id: "a", type: "arc", center: { x: 30, y: 0 }, radius: 2, startAngle: 0, endAngle: 1 },
      { id: "p", type: "point", at: { x: 40, y: 0 } },
      {
        id: "pl",
        type: "polyline",
        closed: false,
        vertices: [
          { x: 50, y: 0 },
          { x: 55, y: 0 },
        ],
      },
      {
        id: "pb",
        type: "polyline",
        closed: false,
        vertices: [
          { x: 60, y: 0, bulge: 1 },
          { x: 65, y: 0 },
          { x: 70, y: 5 },
        ],
      },
      { id: "tt", type: "text", at: { x: 80, y: 0 }, content: "TOP", height: 2, rotation: 0, styleId: "Standard", hAlign: "left", vAlign: "top" },
      { id: "tb", type: "text", at: { x: 90, y: 0 }, content: "BASE", height: 2, rotation: 0, styleId: "Standard", hAlign: "left", vAlign: "baseline" },
    ].map((e) => ({ layerId: "0", ...e, ...own }) as Entity);

  const out = (entities: Entity[]) => {
    const drawing = createDrawing();
    for (const e of entities) drawing.add(e);
    const result = exportDwg(drawing, { now: WHEN });
    let n = 0;
    const back = importDwg(result.bytes!, () => `B${n++}`)!;
    return { result, back: back.entities };
  };

  it("⛔⛔ a HIDDEN object stays hidden — every record, the bulged polyline included", () => {
    const { result, back } = out(every({ hidden: true }));
    // 8 objects, 8 records: the bulged one is one LWPOLYLINE (fix/094).
    expect(back.length).toBe(8);
    expect(back.filter((e) => e.hidden === true).length, "a record went out visible").toBe(8);
    // ⚠ Written, so nothing to report.
    expect([...result.approximated.keys()]).toEqual([]);
  });

  it("⚠ the control: a visible object comes back with no hidden field at all", () => {
    const { back } = out(every({}));
    expect(back.length).toBe(8);
    expect(back.some((e) => "hidden" in e)).toBe(false);
  });

  it("⛔⛔ an object's own TRANSPARENCY comes back — a value and ByBlock, on every record", () => {
    const half = out(every({ transparency: 0.5 })).back;
    expect(half.length).toBe(8);
    // ⚠ Alpha is a byte: 0.5 is written as 128 and reads back as 1 - 128/255.
    for (const e of half) expect(e.transparency, e.type).toBeCloseTo(1 - 128 / 255, 12);
    const byBlock = out(every({ transparency: BY_BLOCK })).back;
    for (const e of byBlock) expect(e.transparency, e.type).toBe(BY_BLOCK);
  });

  it("⚠ the control: ByLayer — explicit or absent — writes no transparency", () => {
    for (const own of [{}, { transparency: BY_LAYER }] as Partial<Entity>[]) {
      const { result, back } = out(every(own));
      expect(back.some((e) => e.transparency !== undefined)).toBe(false);
      expect([...result.approximated.keys()]).toEqual([]);
    }
  });

  it("⛔⛔ a THICKNESS is named, once per object, and the sentence renders", () => {
    const { result } = out(every({ thickness: 3 }));
    expect(result.approximated.get("entityThickness")).toBe(8);
    const lines = dwgExportDegraded(result);
    expect(lines.some((l) => /^8 objects had a thickness/.test(l)), lines.join("\n")).toBe(true);
  });

  it("⛔⛔ a TILTED PLANE is named on every record type, text included", () => {
    const { result } = out(every({ normal: { x: 1, y: 0, z: 0 } }));
    expect(result.approximated.get("entityPlane")).toBe(8);
    const lines = dwgExportDegraded(result);
    expect(lines.some((l) => /^8 objects were raised above or tilted/.test(l)), lines.join("\n")).toBe(true);
  });

  it("⛔ an ELEVATION is named where it is dropped — and NOT on text, which writes it", () => {
    const { result, back } = out(every({ elevation: 4 }));
    // Six geometry objects; the two texts carry it in their insertion point.
    expect(result.approximated.get("entityPlane")).toBe(6);
    const texts = back.filter((e) => e.type === "text");
    expect(texts.length).toBe(2);
  });

  it("⚠ the controls: a flat drawing, a zero thickness and a world normal say nothing", () => {
    const { result } = out(every({ thickness: 0, elevation: 0, normal: { x: 0, y: 0, z: 1 } }));
    expect([...result.approximated.keys()]).toEqual([]);
  });

  it("⚠ an object that is not WRITTEN is not also reported for its thickness or plane", () => {
    const drawing = createDrawing();
    drawing.add({
      id: "e",
      type: "xline",
      layerId: "0",
      at: { x: 0, y: 0 },
      dir: { x: 1, y: 0 },
      thickness: 2,
      elevation: 3,
    } as Entity);
    const result = exportDwg(drawing, { now: WHEN });
    expect(Object.fromEntries(result.unsupported)).toEqual({ xline: 1 });
    expect(result.approximated.size).toBe(0);
  });
});

/**
 * ⚠⚠ **`hasDwgContent` AND `exportDwg`'s SWITCH MUST AGREE**, and this is what
 * holds them there. `threeDmExport.ts` makes the same point about
 * `hasThreeDmContent` and `mesh.ts` about `hasMeshBodies`; all three are asked
 * BEFORE the save dialog while the switch is asked after. A disagreement is not
 * a wrong number — it is either a chooser that opens and then writes a file with
 * no geometry in it, or a refusal of an export Draft could have done.
 *
 * ⚠ Asked of unwritable types as well as writable ones. A set that is too WIDE
 * is the failure a sweep over the writer's own list cannot see, and it is the
 * direction that wastes a drafter's decision about where to put the file.
 */
describe("⚠⚠ the pre-dialog refusal agrees with the writer, type by type", () => {
  const one = (e: Entity): Drawing => {
    const d = createDrawing();
    d.add(e);
    return d;
  };

  const cases: [string, Entity][] = [
    ["line", { id: "1", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }],
    ["circle", { id: "1", type: "circle", layerId: "0", center: { x: 0, y: 0 }, radius: 1 }],
    ["arc", { id: "1", type: "arc", layerId: "0", center: { x: 0, y: 0 }, radius: 1, startAngle: 0, endAngle: 1 }],
    ["point", { id: "1", type: "point", layerId: "0", at: { x: 0, y: 0 } }],
    ["polyline", { id: "1", type: "polyline", layerId: "0", closed: false, vertices: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }],
    ["text", { id: "1", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "x", height: 2.5, rotation: 0 }],
    // ⚠ A TAGGED text was the one writable type with an unwritable case until
    // 2026-09-23; it is an ATTDEF now, and both must say so.
    ["attribute definition", { id: "1", type: "text", layerId: "0", at: { x: 0, y: 0 }, content: "x", height: 2.5, rotation: 0, tag: "T" }],
    ["ellipse", { id: "1", type: "ellipse", layerId: "0", center: { x: 0, y: 0 }, major: { x: 5, y: 0 }, ratio: 0.5 }],
    ["spline", { id: "1", type: "spline", layerId: "0", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }], closed: false }],
    ["hatch", { id: "1", layerId: "0", ...makeHatchFields([], [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]]) } as Entity],
    // ⚠ And the three unwritable cases of writable types.
    ["masking hatch", { id: "1", layerId: "0", ...makeHatchFields([], [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]], { mask: true }) } as Entity],
    ["hatch enclosing nothing", { id: "1", layerId: "0", ...makeHatchFields([], [[{ x: 0, y: 0 }, { x: 1, y: 0 }]]) } as Entity],
    ["spline of one point", { id: "1", type: "spline", layerId: "0", points: [{ x: 0, y: 0 }], closed: false }],
    ["construction line", { id: "1", type: "xline", layerId: "0", at: { x: 0, y: 0 }, dir: { x: 1, y: 0 } }],
  ] as [string, Entity][];

  it("⛔⛔ both answer the same about every type tried", () => {
    const disagreements: string[] = [];
    for (const [name, entity] of cases) {
      const d = one(entity);
      const claims = hasDwgContent(d);
      const wrote = exportDwg(d, { now: WHEN }).entities > 0;
      if (claims !== wrote) {
        disagreements.push(`${name}: hasDwgContent says ${claims}, the writer wrote ${wrote ? "one" : "none"}`);
      }
    }
    expect(disagreements, "a chooser would open and write nothing, or an export would be refused").toEqual([]);
  });

  /**
   * ⚠ Vacuity, and it matters in BOTH directions: the sweep must contain types
   * the writer takes and types it does not, or it passes against a check that
   * always says yes or always says no.
   */
  it("⚠ the sweep really covers both answers", () => {
    const answers = cases.map(([, e]) => hasDwgContent(one(e)));
    expect(answers.filter(Boolean).length, "no writable type in the sweep").toBeGreaterThan(3);
    expect(answers.filter((a) => !a).length, "no UNwritable type in the sweep").toBeGreaterThan(1);
  });

  /**
   * ⚠ A block reference cannot go through `one()`: whether it is writable
   * depends on its DEFINITION — present, absent, or another file's — which is
   * the writable type with an unwritable case that `one()` cannot build.
   */
  it("⛔⛔ a block reference: both agree it is written, and both agree when it is not", () => {
    const withDef = (def: Partial<import("../engine/scene/block").BlockDefinition> | null): Drawing => {
      const d = createDrawing();
      if (def) d.setBlock({ id: "B", name: "B", basePoint: { x: 0, y: 0 }, entities: [], ...def });
      d.add({ id: "r", type: "blockref", layerId: "0", definitionId: "B", at: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
      return d;
    };
    const cases: [string, Drawing, boolean][] = [
      ["an empty definition", withDef({}), true],
      ["a missing definition", withDef(null), false],
      ["an external reference", withDef({ source: { path: "x.dwg", mode: "attach", status: "loaded", via: [] } }), false],
    ];
    for (const [name, d, expected] of cases) {
      expect(hasDwgContent(d), `${name}: hasDwgContent`).toBe(expected);
      expect(exportDwg(d, { now: WHEN }).entities > 0, `${name}: the writer`).toBe(expected);
    }
  });

  it("⚠ an empty drawing is refused, and the writer agrees", () => {
    expect(hasDwgContent(createDrawing())).toBe(false);
    expect(exportDwg(createDrawing(), { now: WHEN }).entities).toBe(0);
  });
});
