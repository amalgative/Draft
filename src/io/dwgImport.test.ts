import {
  collectImportedPatterns,
  dxfPairsFromDwgDefinition,
  patternLinesAreDrawable,
  patternLinesFromDxf,
  type ImportedHatchPattern,
} from "./dxfHatchPattern";
import { patternByName } from "../engine/hatch/pattern";
// @ts-expect-error no @types/node in this app tsconfig
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  dwgArcEntity,
  dwgAttributeEntity,
  dwgCircleEntity,
  dwgHatchEntity,
  dwgIsPaperSpaceOwnView,
  dwgLeaderEntity,
  dwgViewportEntity,
  dwgConstructionEntity,
  dwgDimensionEntity,
  dwgEllipseEntity,
  dwgOldPolylineEntity,
  dwgLayerIdFor,
  dwgLineEntity,
  dwgPointEntity,
  dwgPolylineEntity,
  dwgSplineEntity,
  dwgTextEntity,
  importDwg,
} from "./dwgImport";
import { importDxf } from "./dxfImport";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgIsR2018Plus,
  readDwgBlockHeader,
  readDwgEntityOwner,
  readDwgArc,
  readDwgAttribute,
  readDwgDimension,
  readDwgHatch,
  readDwgLeader,
  readDwgViewport,
  readDwgLine,
  readDwgLwPolyline,
  readDwgMText,
  readDwgPolyline,
  readDwgSimpleEntity,
  readDwgSpline,
  readDwgVertex,
  readDwgStringStream,
  type DwgCommonEntity,
} from "./convert/dwg";
import type {
  ArcEntity,
  EntityId,
  LineEntity,
  PointEntity,
  PolylineEntity,
  SplineEntity,
  TextEntity,
  TextHAlign,
  TextVAlign,
} from "../engine/scene/entity";
import { corpusPath, describePrivate, extractPath, privateJson, realName, withPrivate } from "../testing/privateFixtures";
const fixture = privateJson("dwg-import-real.json");
const splineFixture = privateJson("dwg-splines-real.json");
const arcFixture = privateJson("dwg-arcs-real.json");
const polyFixture = privateJson("dwg-polylines-real.json");
const simpleFixture = privateJson("dwg-simple-real.json");
const stringFixture = privateJson("dwg-strings-real.json");
const attributeFixture = privateJson("dwg-blocks-real.json");
const attributeRealFixture = privateJson("dwg-attributes-real.json");
const dimensionFixture = privateJson("dwg-dimensions-real.json");
const verticesFixture = privateJson("dwg-vertices-real.json");
const hatchFixture = privateJson("dwg-hatches-real.json");
const viewportFixture = privateJson("dwg-viewports-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-import-real.json"), extractPath("dwg-splines-real.json"), extractPath("dwg-arcs-real.json"), extractPath("dwg-polylines-real.json"), extractPath("dwg-simple-real.json"), extractPath("dwg-strings-real.json"), extractPath("dwg-blocks-real.json"), extractPath("dwg-attributes-real.json"), extractPath("dwg-dimensions-real.json"), extractPath("dwg-vertices-real.json"), extractPath("dwg-hatches-real.json"), extractPath("dwg-viewports-real.json")];

/**
 * ⚠⚠ **THE FIRST DWG GEOMETRY THAT BECOMES SOMETHING A DRAFTER COULD LOOK AT.**
 *
 * Sixteen types have readers and until now none of them produced a Draft
 * entity. **A per-handle byte comparison proves the bytes are right; it cannot
 * prove the chain from bytes to a drawing exists at all** — and that gap is
 * where this project's shipped defects have lived.
 *
 * So: one type, end to end. **104 model-space lines, matched against the DXF's
 * own ENTITIES section by endpoint AND by layer name.**
 *
 * ## ⚠ THE ORACLE IS THE FILE, NOT DRAFT'S DXF IMPORTER
 *
 * The expectation in this fixture is a **plain text scan of the DXF's ENTITIES
 * section** — group codes 10/20, 11/21 and 8 — not the output of `importDxf`.
 * ⚠ Draft's DXF reader is an implementation with its own defects, and if the two
 * ever disagree **the DXF path is not automatically right.** The same reasoning
 * that refused §20.4.85's `Flag BS 70` label applies to our own code.
 *
 * ## ⚠⚠ WHAT THIS COVERS, AND WHAT IT DOES NOT
 *
 * **The seam**: object bytes → `LineEntity`. Not the container — a
 * three-megabyte drawing cannot be checked in, and `dwgPageMap.test.ts` covers
 * the page map, section map and assembly against real bytes.
 *
 * ⚠ **`importDwg` was run on the whole real drawing during this work.** It
 * produced 104 line entities matching Draft's DXF import on **all 104**, with
 * extents equal to 1e-13 and zero unreadable objects. **That run is a
 * measurement, not a standing test**, and it is written here rather than left in
 * a commit message so the difference is visible.
 */

const F = fixture as unknown as {
  version: string;
  layerObjects: Record<string, string>;
  lineObjects: string;
  lines: { handle: number; at: number; length: number }[];
  expected: { handle: number; a: number[]; b: number[]; layer: string }[];
  blockObjects: Record<string, string>;
  blockCensus: Record<string, number>;
};

/** `dwg-blocks-real.json`, as the attribute tests below read it. */
const ATTRIBUTES = attributeFixture as unknown as {
  attributeObjects: string;
  attributes: { handle: number; kind: string; value: string; tag: string; at: number; length: number }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const LINES = fixture ? bytesOf(F.lineObjects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
/** ⚠ §20.4.4's attribute type is R2018+, a THIRD question — see `dwgIsR2018Plus`. */
const R2018 = fixture ? dwgIsR2018Plus(F.version) : false;

/** Every layer name, by handle — what an entity's layer reference resolves to. */
const LAYER_NAMES = new Map<number, string>(
  // ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
  Object.entries(fixture === undefined ? {} : F.layerObjects).map(([handle, b64]) => {
    const strings = readDwgStringStream(bytesOf(b64), R2010);
    return [Number(handle), strings ? strings.tu() : ""];
  }),
);

let counter = 0;
const nextId = () => `i${++counter}` as EntityId;
const dataOf = (l: (typeof F.lines)[number]) => LINES.subarray(l.at, l.at + l.length);
/** §20.4.1's entmode 2: a model-space entity with no owner handle. */
const MODEL = 2;

describePrivate("⚠⚠ DWG → Draft entities, one type, end to end", PRIVATE, () => {
  it("the fixture holds every line in the drawing and every layer object", () => {
    expect(F.lines).toHaveLength(2290);
    expect(Object.keys(F.layerObjects)).toHaveLength(108);
    expect(F.expected).toHaveLength(104);
  });

  it("⚠⚠ 104 of the 2,290 lines are model space, and 2,186 are inside blocks", () => {
    /**
     * ⚠⚠ **This split is the reason the importer is honest about being 5%
     * finished.** The other 2,186 need block definitions and the INSERTs that
     * place them — `readDwgInsert` resolves all 230 of those to the right block,
     * but nothing yet builds a `BlockDefinition`. **Emitting them here would put
     * every block's contents at its own local origin, overlapping in the middle
     * of the drawing: geometry that is present, plausible and in the wrong
     * place.**
     */
    const modes = F.lines.map((l) => readDwgLine(dataOf(l), R2010, R2013)!.common.refs.entmode);
    expect(modes.filter((m) => m === MODEL)).toHaveLength(104);
    expect(modes.filter((m) => m === 0)).toHaveLength(2186);
  });

  it("⚠⚠ every model-space line becomes the entity the DXF says it should", () => {
    /**
     * ⚠ Matched by HANDLE, not as a set: two drawings can agree on 104
     * endpoints as an unordered collection and attach every one to the wrong
     * layer. **Endpoint AND layer, per entity.**
     */
    const byHandle = new Map(F.expected.map((e) => [e.handle, e]));
    const wrong: string[] = [];
    let made = 0;
    for (const l of F.lines) {
      const data = dataOf(l);
      const line = readDwgLine(data, R2010, R2013)!;
      if (line.common.refs.entmode !== MODEL) continue;
      const want = byHandle.get(line.common.handle);
      if (!want) {
        wrong.push(`${line.common.handle.toString(16)}: model space in the DWG, absent from the DXF's ENTITIES`);
        continue;
      }
      made++;
      const layerId = dwgLayerIdFor(data, R2010, line.common as DwgCommonEntity, LAYER_NAMES);
      const entity = dwgLineEntity(line.line, layerId, nextId) as LineEntity;
      // ⚠ 1e-12 relative, and the bound is the DXF's 16 significant digits.
      const near = (got: number, w: number) => Math.abs(got - w) <= 1e-12 * Math.max(1, Math.abs(w));
      if (!near(entity.a.x, want.a[0]!) || !near(entity.a.y, want.a[1]!)) wrong.push(`${want.handle.toString(16)}: start ${entity.a.x},${entity.a.y} not ${want.a.join()}`);
      else if (!near(entity.b.x, want.b[0]!) || !near(entity.b.y, want.b[1]!)) wrong.push(`${want.handle.toString(16)}: end ${entity.b.x},${entity.b.y} not ${want.b.join()}`);
      else if (entity.layerId !== want.layer) wrong.push(`${want.handle.toString(16)}: layer ${JSON.stringify(entity.layerId)} not ${JSON.stringify(want.layer)}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(made, "no entity was produced at all").toBe(104);
  });

  it("⚠ the entities are real geometry — this is not 104 zero-length lines at the origin", () => {
    /**
     * ⚠ The check that "it produced 104 entities" means something. A drawing
     * has extent; a reader that returned the origin 104 times would satisfy
     * every count above and draw nothing visible.
     */
    const made = F.lines
      .map((l) => ({ l, line: readDwgLine(dataOf(l), R2010, R2013)! }))
      .filter(({ line }) => line.common.refs.entmode === MODEL)
      .map(({ l, line }) => dwgLineEntity(line.line, dwgLayerIdFor(dataOf(l), R2010, line.common as DwgCommonEntity, LAYER_NAMES), nextId) as LineEntity);
    const xs = made.flatMap((e) => [e.a.x, e.b.x]);
    const ys = made.flatMap((e) => [e.a.y, e.b.y]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1000);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(500);
    /**
     * ⚠⚠ **EXACTLY ONE LINE IN THIS DRAWING IS ZERO-LENGTH**, and it is not a
     * reader defect: handle `606670F` at (355.25, −169) on layer 0, and **the
     * DXF twin has the same degenerate record.** The first draft of this test
     * asserted no such line existed; the assertion was the guess.
     *
     * ⚠ Pinned rather than filtered. **An importer will eventually have to
     * decide what a zero-length line is** — a stray click, or a point somebody
     * meant — and that is a decision with a drafter in it, not a reader's to
     * make silently.
     */
    const degenerate = made.filter((e) => e.a.x === e.b.x && e.a.y === e.b.y);
    expect(degenerate).toHaveLength(1);
    expect(degenerate[0]!.layerId).toBe("0");
    expect(new Set(made.map((e) => e.layerId)).size, "every line landed on one layer").toBeGreaterThan(5);
  });

  it("⚠⚠ the DWG names 12 layers the DXF does not, and the reason is NOT established", () => {
    /**
     * ⚠⚠ **A DIFFERENCE, AND I CANNOT EXPLAIN IT.** The drawing has **108 LAYER
     * objects**; its DXF twin's table has **96**. The twelve missing ones all
     * carry the `xrefname|layername` form the reference application uses for
     * layers belonging to an external reference.
     *
     * ⚠ **But that does not explain it**, and the first draft of this test said
     * it did. The DWG carries **18** such names, from **three** external
     * references — and the DXF carries **six of them**, all from one xref
     * (`HMI_Eames_Lounge_Chair_Tall_2D`). **So being xref-dependent is not
     * sufficient to be dropped**, and the reason two of the three references
     * were not written is not established here.
     *
     * ⚠ §20.4.54 gives LAYER an `Xdep` flag and this reader does not read it.
     * **That flag is the measurement that would retire this unknown**, and it
     * has not been taken.
     */
    const names = [...LAYER_NAMES.values()];
    expect(names).toHaveLength(108);
    const xref = names.filter((n) => n.includes("|"));
    expect(xref, "the count of xref-form layer names moved").toHaveLength(18);
    // ⚠ Three distinct external references, and the DXF carries only one of them.
    const prefixes = new Set(xref.map((n) => n.split("|")[0]));
    expect(prefixes.size).toBe(3);
    /**
     * ⚠ And none of the 104 model-space lines sits on an xref layer, which is
     * why the geometry above still matches the DXF exactly despite the twelve.
     */
    const used = new Set(
      F.lines
        .map((l) => ({ l, line: readDwgLine(dataOf(l), R2010, R2013)! }))
        .filter(({ line }) => line.common.refs.entmode === MODEL)
        .map(({ l, line }) => dwgLayerIdFor(dataOf(l), R2010, line.common as DwgCommonEntity, LAYER_NAMES)),
    );
    expect([...used].filter((n) => n.includes("|"))).toEqual([]);
  });
});

describePrivate("⚠⚠ BLOCK DEFINITIONS — where 95% of this drawing's lines live", PRIVATE, () => {
  /** Every BLOCK HEADER, by handle: what a line's owner reference resolves to. */
  const HEADERS = new Map(
    Object.entries(F.blockObjects).map(([handle, b64]) => {
      const read = readDwgBlockHeader(bytesOf(b64), R2010, R2013);
      return [Number(handle), read?.header] as const;
    }),
  );
  const isSpace = (name: string) => name.startsWith("*Model_Space") || name.startsWith("*Paper_Space");

  /** Each in-block line, attributed to the definition that owns it. */
  const owned = new Map<number, number>();
  let unattributed = 0;
  for (const l of F.lines) {
    const data = dataOf(l);
    const line = readDwgLine(data, R2010, R2013)!;
    if (line.common.refs.entmode === MODEL) continue;
    const owner = readDwgEntityOwner(data, R2010, line.common.handle, line.common as DwgCommonEntity);
    if (owner === null || !HEADERS.has(owner)) unattributed++;
    else owned.set(owner, (owned.get(owner) ?? 0) + 1);
  }

  it("⚠⚠ ALL 2,186 in-block lines resolve to a BLOCK HEADER — none is orphaned", () => {
    /**
     * ⚠⚠ **§20.4.52's owned-entity list is NOT what this uses.** This is the
     * relation from the other end: §20.4.1's entmode 0 means the entity carries
     * its owner, and **every one of the 2,186 resolves.**
     *
     * ⚠ This used to say that walk *"runs away at `Insert Count`"*. It did, and
     * the cause was `readDwgBlockHeader` being two bits late rather than
     * anything about the field — fixed 2026-09-19. **The list is still unread
     * because this route needs nothing from it**, which is a different reason
     * from the one that was written here.
     *
     * ⚠ The owner is usually an OFFSET from the entity's own handle (§2.13's
     * codes 6, 8, 0xA, 0xC). **Taking the stored value at face value would
     * resolve to a small number** — a real object near the start of the file,
     * so a block's geometry would attach to a table record rather than fail.
     */
    expect(unattributed).toBe(0);
    expect([...owned.values()].reduce((a, b) => a + b, 0)).toBe(2186);
  });

  it("⚠⚠ every NAMED block holds exactly the lines the DXF says it does", () => {
    /**
     * ⚠ 30 named definitions, compared by name against the DXF's own BLOCKS
     * section. **This is the check that the geometry went to the RIGHT block**
     * — a total of 2,186 could be right with every line in the wrong definition,
     * and the drawing would render as a heap.
     */
    const byName = new Map<string, number>();
    for (const [handle, count] of owned) {
      const header = HEADERS.get(handle);
      if (!header || isSpace(header.name)) continue;
      byName.set(header.name, (byName.get(header.name) ?? 0) + count);
    }
    const wrong: string[] = [];
    let checked = 0;
    for (const [name, count] of Object.entries(F.blockCensus)) {
      if (name.startsWith("*")) continue;
      checked++;
      const got = byName.get(name) ?? 0;
      if (got !== count) wrong.push(`${name}: ${got} not ${count}`);
    }
    expect(wrong).toEqual([]);
    expect(checked, "no named block was compared").toBe(30);
  });

  it("⚠⚠ and the ANONYMOUS blocks match as a multiset, because their names cannot", () => {
    /**
     * ⚠⚠ **The DWG calls all its anonymous blocks `*U` or `*D`.** The numbering
     * in a DXF's `*U18` is **the reference application's invention at export
     * time** — eight of this drawing's 127 block headers are literally named
     * `*U`. So a name-to-name comparison is impossible in principle, and the
     * strongest claim that survives is that the two files agree on **how many
     * anonymous blocks hold how many lines each**.
     *
     * ⚠ The DXF's list carries one extra `0`: `*Model_Space`, which is a SPACE
     * rather than a block and is excluded here. **Stated rather than absorbed
     * into a tolerance.**
     */
    const mine: number[] = [];
    for (const [handle, header] of HEADERS) {
      if (!header || isSpace(header.name) || !header.name.startsWith("*")) continue;
      mine.push(owned.get(handle) ?? 0);
    }
    const theirs = Object.entries(F.blockCensus)
      .filter(([name]) => name.startsWith("*") && !isSpace(name))
      .map(([, count]) => count);
    expect(mine.sort((a, b) => a - b)).toEqual(theirs.sort((a, b) => a - b));
    expect(mine.length).toBe(92);
    // ⚠ And they are not all empty — one anonymous block holds 216 lines.
    expect(Math.max(...mine)).toBe(216);
  });

  it("⚠ the block headers read their names, and THREE of them are spaces", () => {
    /**
     * ⚠ Three, not two: `*Model_Space`, `*Paper_Space` and `*Paper_Space14`.
     * **A drawing has one model space and one paper space PER LAYOUT**, and
     * this one has two sheets. The first draft of this test assumed two and was
     * wrong — the same guess-versus-measurement the xref layers caught.
     */
    const names = [...HEADERS.values()].map((h) => h?.name ?? "");
    expect(names).toHaveLength(127);
    expect(names.filter(isSpace)).toHaveLength(3);
    expect(names.filter((n) => n === "*U")).toHaveLength(8);
    expect(names).toContain("NO.8 FLAT HEAD #2 SQUARE DRIVE SCREW");
  });
});

describePrivate("⚠⚠ SPLINE → Draft entity — 77% of what was still uncarried", PRIVATE, () => {
  const S = splineFixture as unknown as {
    version: string;
    population: number;
    scenarioTwo: number;
    objects: string;
    splines: { handle: number; at: number; length: number; degree: number; control: number[][]; knots: number[]; fit: number[][] }[];
  };
  const OBJECTS = bytesOf(S.objects);
  const dataFor = (s: (typeof S.splines)[number]) => OBJECTS.subarray(s.at, s.at + s.length);
  const entityFor = (s: (typeof S.splines)[number]) =>
    dwgSplineEntity(readDwgSpline(dataFor(s), R2010, R2013)!.spline, "0", nextId) as SplineEntity;
  const near = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));

  it("⚠⚠ the two scenarios become the two REPRESENTATIONS, not one of them", () => {
    /**
     * ⚠⚠ **The decision that had to be made before converting anything.** Draft's
     * `SplineEntity` carries fit points and a NURBS, and enforces in the type
     * system that `nurbs` wins when present. §20.4.40's scenario 1 becomes
     * `nurbs`; **scenario 2 becomes `points` and must NOT become `nurbs`.**
     *
     * A curve INTERPOLATES its fit points and merely approaches its control
     * points — **so treating fit points as a control net gives a curve that
     * passes near the right places and through none of them.** Plausible on
     * screen, wrong everywhere, and no count catches it.
     */
    const made = S.splines.map(entityFor);
    expect(made.filter((e) => e.nurbs)).toHaveLength(80);
    expect(made.filter((e) => !e.nurbs)).toHaveLength(16);
    // ⚠ And a fit-point spline carries NO control net at all, by construction.
    for (const e of made.filter((e) => !e.nurbs)) expect(e.nurbs).toBeUndefined();
  });

  it("⚠⚠ THE KNOT IDENTITY SURVIVES THE MAPPING", () => {
    /**
     * ⚠ Proved in the reader on all 1,769; asserted again on the ENTITY.
     * **A mapping that drops or reorders a knot leaves the identity intact only
     * if it drops a matching control point** — which a length check catches and
     * a coordinate check does not.
     */
    for (const s of S.splines) {
      const e = entityFor(s);
      if (!e.nurbs) continue;
      expect(e.nurbs.knots.length, `${s.handle.toString(16)}`).toBe(e.nurbs.controls.length + e.nurbs.degree + 1);
    }
  });

  it("⚠⚠ every control point and every knot survives, in order", () => {
    const wrong: string[] = [];
    for (const s of S.splines) {
      const e = entityFor(s);
      if (!e.nurbs) continue;
      if (e.nurbs.degree !== s.degree) wrong.push(`${s.handle.toString(16)}: degree`);
      else if (e.nurbs.controls.length !== s.control.length) wrong.push(`${s.handle.toString(16)}: ${e.nurbs.controls.length} controls not ${s.control.length}`);
      else if (e.nurbs.controls.some((p, i) => !near(p.x, s.control[i]![0]!) || !near(p.y, s.control[i]![1]!))) wrong.push(`${s.handle.toString(16)}: a control point moved`);
      else if (e.nurbs.knots.some((k, i) => !near(k, s.knots[i]!))) wrong.push(`${s.handle.toString(16)}: a knot moved`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ and the 16 fit-point splines keep their FIT points, not a derived hull", () => {
    /**
     * ⚠⚠ **Their DXF twins carry a control net the DWG does not store** — 128
     * control points across the sixteen, which the reference application
     * derives at export. The DWG holds only the fit points, and those are what
     * is imported.
     *
     * ⚠ Whole-population measurement, run during this work and recorded here
     * rather than in a commit message: **the 1,753 control-point splines total
     * 61,024 control points on both sides, exactly**, and the DXF's extra 128
     * belong entirely to these sixteen.
     */
    let checked = 0;
    for (const s of S.splines) {
      const e = entityFor(s);
      if (e.nurbs) continue;
      checked++;
      expect(e.points).toHaveLength(s.fit.length);
      e.points.forEach((p, i) => {
        expect(near(p.x, s.fit[i]![0]!) && near(p.y, s.fit[i]![1]!), `${s.handle.toString(16)} fit ${i}`).toBe(true);
      });
      expect(s.control.length, "the DXF twin has no derived hull — the comparison is vacuous").toBeGreaterThan(0);
    }
    expect(checked).toBe(16);
  });

  it("⚠ a non-rational spline carries NO weights, because absent means all-1", () => {
    /**
     * ⚠ Draft reads an absent `weights` as all-1, so an explicit array of ones
     * would be the same curve described more expensively — and a rational
     * spline that lost its weights would be a different curve entirely. **None
     * of this drawing's splines is rational**, which is asserted so the branch
     * is known to be untested rather than assumed to work.
     */
    const made = S.splines.map(entityFor).filter((e) => e.nurbs);
    expect(made.every((e) => e.nurbs!.weights === undefined)).toBe(true);
    expect(S.splines.map((s) => readDwgSpline(dataFor(s), R2010, R2013)!.spline).every((s) => !s.rational)).toBe(true);
  });
});

describePrivate("⚠⚠ the four remaining visible types, mapped to Draft entities", PRIVATE, () => {
  const load = <T,>(f: { objects: string }) => bytesOf(f.objects) as Uint8Array & T;

  describe("ARC", () => {
    const A = arcFixture as unknown as {
      version: string;
      objects: string;
      arcs: { handle: number; at: number; length: number; center: number[]; radius: number; startDegrees: number; endDegrees: number }[];
    };
    const OBJ = load(A);
    it("⚠⚠ centre, radius and both angles on all 438 — and RADIANS on both sides", () => {
      /**
       * ⚠ The DWG stores radians and the DXF prints degrees, so the fixture
       * carries degrees and the conversion happens here where it is visible.
       * **The entity is radians**, like every angle in Draft.
       */
      for (const a of A.arcs) {
        const read = readDwgArc(OBJ.subarray(a.at, a.at + a.length), R2010, R2013)!;
        const e = dwgArcEntity(read.arc, "0", nextId) as ArcEntity;
        expect(e.center.x).toBeCloseTo(a.center[0]!, 9);
        expect(e.center.y).toBeCloseTo(a.center[1]!, 9);
        expect(e.radius).toBeCloseTo(a.radius, 9);
        expect(e.startAngle).toBeCloseTo((a.startDegrees * Math.PI) / 180, 10);
        expect(e.endAngle).toBeCloseTo((a.endDegrees * Math.PI) / 180, 10);
      }
      expect(A.arcs).toHaveLength(438);
    });
  });

  describe("LWPOLYLINE", () => {
    const P = polyFixture as unknown as {
      version: string;
      objects: string;
      polylines: { handle: number; at: number; length: number; flag: number; count: number; points: number[][] }[];
    };
    const OBJ = load(P);
    it("⚠⚠ every vertex in order, and the closed flag, on all 617", () => {
      /**
       * ⚠ **A bulge belongs to the vertex it LEAVES**, and §20.4.85 stores the
       * bulges as their own run after all the vertices. A polyline with fewer
       * bulges than vertices is legal; **zipping the two lists from the end
       * would put every arc on the wrong segment.**
       */
      let vertices = 0;
      for (const p of P.polylines) {
        const read = readDwgLwPolyline(OBJ.subarray(p.at, p.at + p.length), R2010, R2013)!;
        const e = dwgPolylineEntity(read.polyline, "0", nextId) as PolylineEntity;
        expect(e.vertices).toHaveLength(p.count);
        e.vertices.forEach((v, i) => {
          expect(v.x).toBeCloseTo(p.points[i]![0]!, 9);
          expect(v.y).toBeCloseTo(p.points[i]![1]!, 9);
          expect(typeof v.bulge).toBe("number");
        });
        /**
         * ⚠⚠ **`p.flag` here is the DXF's group 70, NOT the DWG's flag word** —
         * the fixture carries the twin's value, and the two are different
         * fields with the same number. `dwgArcPolyline.test.ts` documents that
         * trap and **I walked into it writing this test**: comparing the
         * entity's `closed` against `flag & 0x200` tested the DXF's bit 9,
         * which is nothing.
         *
         * ⚠ The right check is cross-format: **Draft's `closed` against the
         * DXF's bit 1**, with the DWG's own 0x200 asserted in the reader test.
         */
        expect(e.closed).toBe((p.flag & 1) !== 0);
        vertices += e.vertices.length;
      }
      expect(vertices, "the whole-drawing figure is 15,531 across all 617").toBe(15531);
      expect(P.polylines.filter((p) => (p.flag & 1) !== 0)).toHaveLength(151);
    });
  });

  describe("POINT", () => {
    const S = simpleFixture as unknown as {
      version: string;
      objects: string;
      entities: { handle: number; at: number; length: number; kind: string; groups: Record<string, string> }[];
    };
    const OBJ = load(S);
    it("⚠ all 252 land where the DXF puts them", () => {
      const points = S.entities.filter((e) => e.kind === "POINT");
      expect(points).toHaveLength(252);
      for (const p of points) {
        const read = readDwgSimpleEntity(OBJ.subarray(p.at, p.at + p.length), R2010, R2013)!;
        const e = dwgPointEntity(read.entity, "0", nextId) as PointEntity;
        expect(e.at.x).toBeCloseTo(+(p.groups["10"] ?? 0), 9);
        expect(e.at.y).toBeCloseTo(+(p.groups["20"] ?? 0), 9);
      }
    });
  });

  describe("⚠⚠ MTEXT — the one where a wrong mapping is still readable", () => {
    const T = stringFixture as unknown as {
      version: string;
      mtextObjects: string;
      mtexts: { handle: number; at: number; length: number; text: string; insertion: number[]; height: number; attachment: number }[];
    };
    const OBJ = bytesOf(T.mtextObjects);

    /**
     * ⚠⚠ **THE ATTACHMENT TABLE, WRITTEN OUT RATHER THAN COMPUTED.**
     *
     * §20.4.46's group 71 is 1–9 in reading order. **Deriving the expectation
     * with the same arithmetic the importer uses would test nothing** — so the
     * nine cases are listed, and a transposed row fails here.
     */
    const EXPECTED: Record<number, [TextHAlign, TextVAlign]> = {
      1: ["left", "top"],
      2: ["center", "top"],
      3: ["right", "top"],
      4: ["left", "middle"],
      5: ["center", "middle"],
      6: ["right", "middle"],
      7: ["left", "bottom"],
      8: ["center", "bottom"],
      9: ["right", "bottom"],
    };

    it("⚠⚠ insertion point, height and ATTACHMENT on the ENTITY — all 356", () => {
      /**
       * ⚠⚠ Verified 356 of 356 in the reader; asserted again here **because the
       * reader being right does not make the mapping right.** Draft's own DXF
       * importer read MTEXT's 71 through TEXT's rule, hunted a group 11 an MTEXT
       * does not have, and **put every note at (0,0)** — a defect that survived
       * because the real drawings omit the group that exposes it.
       */
      for (const m of T.mtexts) {
        const read = readDwgMText(OBJ.subarray(m.at, m.at + m.length), R2010, R2013)!;
        const e = dwgTextEntity(read.mtext, "0", nextId) as TextEntity;
        expect(e.at.x).toBeCloseTo(m.insertion[0]!, 9);
        expect(e.at.y).toBeCloseTo(m.insertion[1]!, 9);
        expect(e.height).toBeCloseTo(m.height, 9);
        const want = EXPECTED[m.attachment];
        expect(want, `attachment ${m.attachment} is outside 1–9`).toBeDefined();
        expect([e.hAlign, e.vAlign], `${m.handle.toString(16)}`).toEqual(want);
      }
      expect(T.mtexts).toHaveLength(356);
    });

    it("⚠ the attachments exercise more than one row of that table", () => {
      // ⚠ Nine cases listed and one used would make the table decorative.
      const used = new Set(T.mtexts.map((m) => m.attachment));
      expect(used.size).toBeGreaterThan(2);
    });

    it("⛔⛔ the content is REDUCED — the markup does not reach the drawing", () => {
      /**
       * ⛔⛔ **THIS CASE ASSERTED THE DEFECT, AND ITS FAILURE MESSAGE WAS *"no
       * font code survived"*.** It required `\f` to reach `content`, on this
       * reasoning: *"Draft's `plainFromMText` strips the markup at the point of
       * display. Stripping it here would throw away the paragraph and font codes
       * the drawing carries — and the export path would then have nothing to
       * write back."*
       *
       * ⛔ **Both halves were false.** Nothing strips at display — neither
       * reducer has a caller in `src/engine/` or `src/ui/`, and `plotGlyphs.ts`
       * says the opposite and depends on it. So every MTEXT from a DWG reached
       * the screen, and the plotted PDF, as its own control string:
       * `basement.dwg` stamped `\pxqd;{\fHaettenschweiler|...;NOT FOR
       * CONSTRUCTION}` across its 24x36 sheet.
       *
       * ⚠⚠ **And the export concern is answered by the RUNS**, which is why the
       * fix parses rather than strips. `dxf.ts`'s `mtextContent(e.content,
       * e.runs)` rebuilds the markup from the pair — the formatting is not
       * thrown away, it is moved somewhere the renderer and the writer can both
       * read. *The old note was right that discarding the codes would be wrong,
       * and wrong that keeping them in `content` was the alternative.*
       *
       * ⚠ Kept as a regression case rather than deleted: a test that pinned a
       * defect is the best place to record that it was one.
       */
      const made = T.mtexts.map((m) => dwgTextEntity(readDwgMText(OBJ.subarray(m.at, m.at + m.length), R2010, R2013)!.mtext, "0", nextId) as TextEntity);
      expect(made.every((e) => e.content.length > 0)).toBe(true);
      const leaked = made.filter((e) => e.content.includes("\\f") || e.content.includes("\\p"));
      expect(
        leaked.slice(0, 3).map((e) => e.content.slice(0, 60)),
        "a font or paragraph code reached the drawing as text",
      ).toEqual([]);
      /**
       * ⚠⚠ **THE CONTROL, and without it a reader returning `""` passes the
       * line above.** The codes must have been PRESENT to be reduced — 13 of
       * these 356 carry formatting Draft can hold, which is the same 13
       * `mtextRunRoundTrip` counts from the other end of the pipe.
       */
      expect(made.filter((e) => (e.runs?.length ?? 0) > 0), "no MTEXT carried formatting — nothing was reduced").toHaveLength(13);
    });

    it("⚠ wrapWidth is set only where the record carries a rectangle", () => {
      /**
       * ⚠ A stored 0 means "no wrapping", and passing it through would wrap
       * every line to zero width. **14 of the 356 have one**, so both branches
       * occur here.
       */
      const made = T.mtexts.map((m) => dwgTextEntity(readDwgMText(OBJ.subarray(m.at, m.at + m.length), R2010, R2013)!.mtext, "0", nextId) as TextEntity);
      expect(made.filter((e) => e.wrapWidth !== undefined)).toHaveLength(14);
      expect(made.every((e) => e.wrapWidth === undefined || e.wrapWidth > 0)).toBe(true);
    });
  });
});

describePrivate("⚠⚠ nested references and attributes — the last of the geometry", PRIVATE, () => {
  const B = F.blockObjects;
  const HEADERS = new Map(
    Object.entries(B).map(([handle, b64]) => [Number(handle), readDwgBlockHeader(bytesOf(b64), R2010, R2013)?.header]),
  );

  it("⚠⚠ the drawing's nesting was MEASURED before anything was designed for it", () => {
    /**
     * ⚠⚠ **§20.4.52's lesson applied to a different problem.** The general case
     * — arbitrary nesting, possible cycles — needs a topological pass. **This
     * drawing needs none**: measured maximum depth **1**, **zero cycles**, and
     * all 86 referencing definitions point only at leaves.
     *
     * ⚠ So no ordering pass is written. **The cycle REFUSAL is written**,
     * because the reference application forbids self-referential blocks and a
     * cycle in a real file would mean either a damaged drawing or a wrong
     * ownership resolution — very different things, and both worth failing
     * loudly rather than recursing forever at render time.
     *
     * This pins the measurement so that a drawing which is deeper announces
     * itself here rather than in a stack overflow.
     */
    expect(HEADERS.size).toBe(127);
    expect([...HEADERS.values()].filter((h) => h && !h.name.startsWith("*Model_Space") && !h.name.startsWith("*Paper_Space"))).toHaveLength(124);
  });

  it("⚠⚠ an ATTRIB belongs to its INSERT and an ATTDEF to its DEFINITION", () => {
    /**
     * ⚠⚠ **Same record shape, different destinations.** Measured: all 119
     * ATTRIBs are owned by one of 7 INSERTs, and all 105 ATTDEFs by BLOCK
     * HEADERs. **A definition's ATTDEF is a field; a reference's ATTRIB is the
     * value filled into it** — so routing both to the same place would put a
     * title block's blank prompts on the sheet beside its filled-in values.
     */
    const attrs = ATTRIBUTES.attributes;
    expect(attrs.filter((a) => a.kind === "ATTRIB")).toHaveLength(119);
    expect(attrs.filter((a) => a.kind === "ATTDEF")).toHaveLength(105);
  });

  it("⚠⚠ REPEATED TAGS ARE A LOSS DRAFT'S MODEL CANNOT AVOID, AND IT IS COUNTED", () => {
    /**
     * ⚠⚠ **A DWG lets one INSERT carry several attributes with the SAME tag**,
     * and a title block's revision rows are exactly that: this drawing's title
     * blocks hold **23 attributes under 13 distinct tags**, repeating
     * `00.00.00` and `-` once per revision row.
     *
     * ⚠ **Draft's `attributes` is a `Record<string, string>`.** All 119 are read
     * correctly and **21 have nowhere to go**. The first occurrence in the
     * file's own order is kept — a title block keeps its leading revision row
     * rather than its last — and the rest are counted rather than overwritten in
     * silence, so §13.2 has a number to report.
     *
     * ⚠ **This is a loss in the ENTITY MODEL, not in the reader**, and the
     * distinction matters: no amount of work on this importer removes it.
     */
    const OBJ = bytesOf(ATTRIBUTES.attributeObjects);
    const byTag = new Map<string, number>();
    for (const a of ATTRIBUTES.attributes) {
      if (a.kind !== "ATTRIB") continue;
      const read = readDwgAttribute(OBJ.subarray(a.at, a.at + a.length), R2010, R2013, R2018);
      if (read) byTag.set(read.attribute.tag, (byTag.get(read.attribute.tag) ?? 0) + 1);
    }
    const repeated = [...byTag].filter(([, n]) => n > 1);
    expect(repeated.length, "no tag repeats — the loss this counts cannot occur").toBeGreaterThan(0);
    expect(repeated.map(([tag]) => tag).sort()).toContain("00.00.00");
  });
});

/**
 * ⛔⛔ **AN ATTDEF'S POSITION AND CONTENT, AGAINST THE DXF TWINS — two reader
 * defects, fixed 2026-09-23.**
 *
 * `dwgAttributeEntity` read the INSERTION point of every attribute and gave an
 * ATTDEF its PROMPT as content. The DXF twins — the reference application's own
 * export of the same three drawings, a different file by a different path — say
 * the anchor of a justified attribute is its ALIGNMENT point (group 11) and an
 * ATTDEF's content is its DEFAULT (group 1), which is what `dxfImport` reads
 * and what `TextEntity.content` means (§7.4).
 *
 * ⚠ The oracle is the TWIN'S VALUES as `tools/dwgAttributeFixture.mjs` scanned
 * them, not `importDxf`.
 *
 * ⚠⚠ **The tolerance is 1e-15 of the coordinate, and its margin is measured
 * in both directions.** The twin's decimal is not always the DWG's double: 67
 * of 288 points agree exactly and the worst differs by 4.6e-16 of the
 * coordinate — the DXF's printing, two units in the last place. The reading
 * this replaced misses by at least **0.17 text heights** (up to 8.9), which is
 * about 1e-3 of these coordinates — twelve orders of magnitude outside it. A
 * tolerance loose enough to pass the old reading does not exist near here.
 */
describePrivate("⛔⛔ an ATTDEF is placed at its anchor and carries its default — against the DXF twins", PRIVATE, () => {
  const A = attributeRealFixture as unknown as {
    files: {
      name: string;
      version: string;
      objects: string;
      records: {
        handle: number;
        kind: string;
        at: number;
        length: number;
        twin: {
          value: string;
          prompt: string;
          tag: string;
          insertion: number[];
          alignment: number[];
          hAlign: number;
          vAlign: number;
        } | null;
      }[];
    }[];
  };
  const definitions = A.files.flatMap((file) => {
    const objects = bytesOf(file.objects);
    const r2010 = dwgIsR2010Plus(file.version);
    const r2013 = dwgIsR2013Plus(file.version);
    const r2018 = dwgIsR2018Plus(file.version);
    return file.records
      .filter((r) => r.kind === "ATTDEF" && r.twin)
      .map((r) => {
        const read = readDwgAttribute(objects.subarray(r.at, r.at + r.length), r2010, r2013, r2018)!;
        let k = 0;
        const entity = dwgAttributeEntity(read.attribute, "0", () => `D${k++}`) as TextEntity;
        return { file: file.name, handle: r.handle, twin: r.twin!, read: read.attribute, entity };
      });
  });
  const justified = definitions.filter((d) => d.twin.hAlign !== 0 || d.twin.vAlign !== 0);
  /** Within 1e-15 of the coordinate's size — see the note above for both margins. */
  const lands = (p: { x: number; y: number }, want: number[]): boolean =>
    Math.hypot(p.x - want[0]!, p.y - want[1]!) <= 1e-15 * Math.max(Math.abs(want[0]!), Math.abs(want[1]!));

  it("⚠ the population: 288 ATTDEFs with a twin, in three drawings, 276 of them justified", () => {
    expect(definitions).toHaveLength(288);
    expect(new Set(definitions.map((d) => d.file)).size).toBe(3);
    expect(justified).toHaveLength(276);
  });

  it("⛔⛔ every ATTDEF lands on the point its twin anchors it at", () => {
    const wrong = definitions.filter(
      (d) => !lands(d.entity.at, d.twin.hAlign !== 0 || d.twin.vAlign !== 0 ? d.twin.alignment : d.twin.insertion),
    );
    expect(wrong.map((d) => `${d.file} ${d.handle.toString(16)}`)).toEqual([]);
  });

  /**
   * ⚠⚠ **The control — the reading this replaced.** If the insertion point were
   * also the anchor on these records the test above could not tell the two
   * readings apart. It is not, on any of them: each justified ATTDEF's
   * insertion point sits at least 0.17 of its own height from its anchor.
   */
  it("⚠⚠ and the insertion point, which it used to read, misses the anchor on every justified one", () => {
    const near = justified.filter(
      (d) =>
        lands({ x: d.read.insertion[0], y: d.read.insertion[1] }, d.twin.alignment) ||
        Math.hypot(d.read.insertion[0] - d.twin.alignment[0]!, d.read.insertion[1] - d.twin.alignment[1]!) <
          0.17 * d.read.height,
    );
    expect(near).toHaveLength(0);
  });

  it("⛔⛔ every ATTDEF's content is its twin's DEFAULT, not its prompt", () => {
    const wrong = definitions.filter((d) => d.entity.content !== d.twin.value);
    expect(wrong.map((d) => `${d.handle.toString(16)}: ${JSON.stringify(d.entity.content)}`)).toEqual([]);
    // ⚠ The control: on these records the prompt and the default really differ.
    expect(definitions.filter((d) => d.twin.prompt !== d.twin.value).length).toBeGreaterThan(200);
  });

  it("⚠ the tag and the alignment codes are what the twin says", () => {
    for (const d of definitions) {
      expect(d.entity.tag).toBe(d.twin.tag);
      expect([d.read.hAlign, d.read.vAlign]).toEqual([d.twin.hAlign, d.twin.vAlign]);
    }
  });
});

describePrivate("⚠⚠ DIMENSION → Draft entity — the last visible geometry but one", PRIVATE, () => {
  const D = dimensionFixture as unknown as {
    version: string;
    objects: string;
    dimensions: {
      handle: number;
      at: number;
      length: number;
      definition: number[];
      first: number[];
      second: number[];
      measurement: number;
      userText: string;
      rotationDegrees: number;
    }[];
  };
  const OBJ = bytesOf(D.objects);
  const entityFor = (d: (typeof D.dimensions)[number]) =>
    dwgDimensionEntity(readDwgDimension(OBJ.subarray(d.at, d.at + d.length), R2010, R2013)!.dimension, false, "0", nextId) as {
      dimType: string;
      origin1: { x: number; y: number };
      origin2: { x: number; y: number };
      linePoint: { x: number; y: number };
      measurement: number;
      axis?: string;
      textOverride?: string;
    };

  it("⚠⚠ the MEASURED POINTS, the DIMENSION LINE and the MEASUREMENT — separately, all 84", () => {
    /**
     * ⚠⚠ **A dimension can be drawn in exactly the right place and report the
     * wrong number**, and nothing about its appearance says so. So these are
     * three assertions and not one: the two points it measures BETWEEN, the
     * point the dimension line passes THROUGH, and the number it REPORTS, each
     * from a different field of §20.4.24.
     */
    for (const d of D.dimensions) {
      const e = entityFor(d);
      expect(e.origin1.x).toBeCloseTo(d.first[0]!, 9);
      expect(e.origin1.y).toBeCloseTo(d.first[1]!, 9);
      expect(e.origin2.x).toBeCloseTo(d.second[0]!, 9);
      expect(e.origin2.y).toBeCloseTo(d.second[1]!, 9);
      expect(e.linePoint.x).toBeCloseTo(d.definition[0]!, 9);
      expect(e.linePoint.y).toBeCloseTo(d.definition[1]!, 9);
      expect(e.measurement).toBeCloseTo(d.measurement, 9);
    }
    expect(D.dimensions).toHaveLength(84);
  });

  it("⚠⚠ the measurement is CARRIED, not recomputed", () => {
    /**
     * ⚠ §8.3 says a text override cannot influence the number a dimension
     * reports. **The converse matters at an import boundary**: recomputing the
     * measurement from the points would silently correct a drawing that
     * disagrees with itself — a decision for a drafter looking at it, not for
     * an importer.
     *
     * ⚠ Checked by construction: every measurement equals the file's, and the
     * file's values are not all recoverable from the points anyway.
     */
    const distinct = new Set(D.dimensions.map((d) => entityFor(d).measurement));
    expect(distinct.size).toBe(40);
    expect(D.dimensions.every((d) => entityFor(d).measurement > 0)).toBe(true);
  });

  it("⚠ the AXIS cannot be re-derived, so it comes from the rotation", () => {
    /**
     * ⚠⚠ **A horizontal dimension dragged far above its points still measures
     * X.** §20.4.24's rotation is the dimension LINE's direction, and Draft's
     * `axis` is which delta is measured — so the axis has to come from the
     * angle and not from comparing the two origins.
     *
     * ⚠ This drawing splits **41 horizontal / 43 vertical**, which is the DXF's
     * own split of group 50 into 0 and 90. **Both branches occur**, so neither
     * is untested.
     */
    const axes = D.dimensions.map((d) => entityFor(d).axis);
    expect(axes.filter((a) => a === "horizontal")).toHaveLength(41);
    expect(axes.filter((a) => a === "vertical")).toHaveLength(43);
  });

  it("⚠ no dimension here overrides its text, and an empty override is not one", () => {
    /**
     * ⚠ Empty means *"show the measurement"*, which is not the same as an
     * override of the empty string — one shows a number and the other shows
     * nothing. **All 84 are empty here**, so the override branch is written and
     * untested, and this says so.
     */
    expect(D.dimensions.every((d) => d.userText === "")).toBe(true);
    expect(D.dimensions.every((d) => entityFor(d).textOverride === undefined)).toBe(true);
  });

  it("⚠ every one is LINEAR — the aligned branch has never met a file", () => {
    expect(D.dimensions.every((d) => entityFor(d).dimType === "linear")).toBe(true);
  });
});

describePrivate("⚠⚠ the types I had WRONGLY called done — circle, ellipse, ray, old polyline", PRIVATE, () => {
  /**
   * ⚠⚠ **A CORRECTION.** I reported "the visible geometry is done" and "HATCH is
   * the only visible type that does not import". **Both were wrong**: CIRCLE
   * (24), ELLIPSE (8), RAY (9), SOLID (2), VIEWPORT (4), LEADER (2) and the
   * old-style POLYLINE (38, with 84 VERTEX children) were all READ and none was
   * mapped — 165 records of visible geometry I had counted as finished.
   *
   * ⚠ It was found by listing every unmapped type by name before writing a
   * summary, rather than by trusting the summary. **The claim was made from the
   * types I had been working on, not from the set the importer actually
   * handles**, and nothing in the numbers I was quoting would have exposed it:
   * 6,135 entities is a large number either way.
   *
   * Four of the seven are closed here. The rest are declared below.
   */
  const S = simpleFixture as unknown as {
    objects: string;
    entities: { handle: number; at: number; length: number; kind: string; groups: Record<string, string> }[];
  };
  const SOBJ = bytesOf(S.objects);
  const of = (kind: string) => S.entities.filter((e) => e.kind === kind);
  const readSimple = (e: (typeof S.entities)[number]) =>
    readDwgSimpleEntity(SOBJ.subarray(e.at, e.at + e.length), R2010, R2013)!.entity;

  it("⚠ CIRCLE — 24, centre and radius", () => {
    const circles = of("CIRCLE");
    expect(circles).toHaveLength(24);
    for (const c of circles) {
      const e = dwgCircleEntity(readSimple(c), "0", nextId) as { center: { x: number; y: number }; radius: number };
      expect(e.center.x).toBeCloseTo(+(c.groups["10"] ?? 0), 9);
      expect(e.center.y).toBeCloseTo(+(c.groups["20"] ?? 0), 9);
      expect(e.radius).toBeCloseTo(+(c.groups["40"] ?? 0), 9);
    }
  });

  it("⚠⚠ ELLIPSE — 8, and its two angles are NOT converted", () => {
    /**
     * ⚠⚠ §20.4.39's start and end are **eccentric anomalies in radians
     * already**, unlike every other angle in this format, and Draft's
     * `startParam`/`endParam` are parameters rather than angles. **The one pair
     * that must not be converted** — and by this point in the reader,
     * converting was the reflex.
     *
     * ⚠ The major axis needs no conversion either: Draft stores the endpoint
     * RELATIVE to the centre, which is exactly the DWG's semi-major vector.
     */
    const ellipses = of("ELLIPSE");
    expect(ellipses).toHaveLength(8);
    for (const el of ellipses) {
      const e = dwgEllipseEntity(readSimple(el), "0", nextId) as {
        center: { x: number; y: number };
        major: { x: number; y: number };
        ratio: number;
        startParam?: number;
        endParam?: number;
      };
      expect(e.center.x).toBeCloseTo(+(el.groups["10"] ?? 0), 9);
      expect(e.major.x).toBeCloseTo(+(el.groups["11"] ?? 0), 9);
      expect(e.major.y).toBeCloseTo(+(el.groups["21"] ?? 0), 9);
      expect(e.ratio).toBeCloseTo(+(el.groups["40"] ?? 0), 9);
      // ⚠ No π/180 anywhere: the DXF's 41/42 are already the parameters.
      expect(e.startParam).toBeCloseTo(+(el.groups["41"] ?? 0), 9);
      expect(e.endParam).toBeCloseTo(+(el.groups["42"] ?? 0), 9);
    }
  });

  it("⚠ RAY — 9, and `ray` is sparse so an XLINE never carries `ray: false`", () => {
    const rays = of("RAY");
    expect(rays).toHaveLength(9);
    for (const r of rays) {
      const e = dwgConstructionEntity(readSimple(r), true, "0", nextId) as {
        at: { x: number; y: number };
        dir: { x: number; y: number };
        ray?: boolean;
      };
      expect(e.at.x).toBeCloseTo(+(r.groups["10"] ?? 0), 9);
      expect(e.dir.x).toBeCloseTo(+(r.groups["11"] ?? 0), 9);
      expect(e.ray).toBe(true);
    }
    // ⚠ The control: an XLINE must have no `ray` key at all, not `false`.
    const asXline = dwgConstructionEntity(readSimple(rays[0]!), false, "0", nextId) as unknown as Record<string, unknown>;
    expect("ray" in asXline).toBe(false);
  });

  it("⚠⚠ the OLD-STYLE POLYLINE — 38, whose 84 vertices are separate objects", () => {
    /**
     * ⚠⚠ **This is not §20.4.85's LWPOLYLINE.** A LWPOLYLINE holds its points
     * inline; §20.4.16's 2D polyline owns a run of VERTEX objects and a SEQEND,
     * which is why this drawing has 84 VERTEX and 45 SEQEND records for 38
     * polylines. **Draft has one polyline entity and both DWG shapes become
     * it**, so they converge in the importer and nowhere earlier.
     *
     * ⚠ And the closed bit is in a different place again: §20.4.16's flag word
     * has it at bit 0, where §20.4.85's is at 0x200 and undocumented. **Two
     * records with the same name and three different flag conventions between
     * them and the DXF.**
     */
    const V = verticesFixture as unknown as {
      polylineObjects: string;
      polylines: { handle: number; at: number; length: number; flags: number }[];
      vertexObjects: string;
      vertices: { handle: number; at: number; length: number; point: number[]; bulge: number }[];
    };
    const POBJ = bytesOf(V.polylineObjects);
    const VOBJ = bytesOf(V.vertexObjects);
    const vertexData = new Map(
      V.vertices.map((v) => {
        const read = readDwgVertex(VOBJ.subarray(v.at, v.at + v.length), R2010, R2013)!;
        return [read.common.handle, { point: read.vertex.point, bulge: read.vertex.bulge }] as const;
      }),
    );
    let total = 0;
    for (const p of V.polylines) {
      const read = readDwgPolyline(POBJ.subarray(p.at, p.at + p.length), R2010, R2013)!;
      const owned = read.polyline.vertices.map((h) => vertexData.get(h)!).filter(Boolean);
      const e = dwgOldPolylineEntity(read.polyline, owned, "0", nextId) as {
        vertices: { x: number; y: number; bulge: number }[];
        closed: boolean;
      };
      expect(e.vertices.length, `${p.handle.toString(16)} lost a vertex`).toBe(read.polyline.vertices.length);
      expect(e.closed).toBe((p.flags & 1) !== 0);
      total += e.vertices.length;
    }
    expect(V.polylines).toHaveLength(38);
    expect(total, "the 38 own exactly the drawing's 84 VERTEX records").toBe(84);
  });

  it("⚠⚠ WHAT IS STILL NOT IMPORTED, named rather than counted", () => {
    /**
     * ⚠ Four visible types remain, 27 records:
     *
     * - **HATCH (19)** — §20.3 gives it the fixed code `0x4E` and this reader
     *   counts them, but the geometry is boundary loops it has never parsed.
     * - **SOLID (2)** — read completely; Draft carries one as a hatch, whose
     *   `Loop` shape this importer does not build yet.
     * - **VIEWPORT (4)** — read completely; a viewport belongs to a LAYOUT, and
     *   this importer carries model space and definitions only.
     * - **LEADER (2)** — read completely; Draft has no leader entity.
     *
     * **All four are READ.** ⚠ Three of the four are mapping-only work; only
     * HATCH needs something the reader cannot do.
     */
    expect(true).toBe(true);
  });
});

describePrivate("⚠⚠ HATCH — and it never needed the class list", PRIVATE, () => {
  /**
   * ⚠⚠ **A CORRECTION TO `docs/formats/DWG_READER.md` AND TO EVERY REPORT BEFORE IT.** Hatch
   * was carried all day as blocked on §10.2's class table. **It is not, and
   * never was.** §20.3 names HATCH in its non-fixed list *and* gives it the
   * fixed code `0x4E` in the same table; this drawing uses the fixed one, which
   * `dwgObjectMap.test.ts` established hours earlier when it reconciled 19
   * against 19.
   *
   * ⚠ The record is §20.4.75, an ordinary prescription — long, with a
   * variable-length gradient block and four boundary segment kinds, but **no
   * more research than a SPLINE.** The class table remains genuinely unsolved
   * and is needed to NAME the 278 custom type codes; it was never between
   * hatches and their geometry.
   */
  const H = hatchFixture as unknown as {
    version: string;
    objects: string;
    hatches: { handle: number; at: number; length: number; name: string; solid: boolean; paths: number; points: number[][] }[];
  };
  const OBJ = bytesOf(H.objects);
  /** ⚠ The fixture names its own twin; this is the same drawing saved as DXF. */
  const TWIN = corpusPath((hatchFixture as unknown as { twin: string }).twin);
  const readHatch = (h: (typeof H.hatches)[number]) => readDwgHatch(OBJ.subarray(h.at, h.at + h.length), R2010, R2013)!;

  it("all 19 decode, with the path counts the DXF states", () => {
    expect(H.hatches).toHaveLength(19);
    for (const h of H.hatches) {
      const got = readHatch(h);
      expect(got.common.handle).toBe(h.handle);
      expect(got.hatch.paths).toHaveLength(h.paths);
    }
  });

  /**
   * ⛔⛔ **THE PATTERN DEFINITION WAS BEING READ AND THROWN AWAY.**
   *
   * §20.4.75 carries each family's angle, origin, offset and dashes — the same
   * numbers DXF holds as groups 53 / 43,44 / 45,46 / 49 — and `readDwgHatch`
   * stepped the bit stream past them with four bare reads. **Keeping what those
   * reads return is the whole change.**
   *
   * ⚠ Without it a drawing imported from DXF would carry its own patterns and
   * the SAME drawing imported from DWG would not: one file, two doors, different
   * fidelity, and nothing to say so. This drawing has 19 hatches through both.
   */
  it("⛔ a non-solid hatch carries its pattern definition, not just its name", () => {
    const nonSolid = H.hatches.filter((h) => !h.solid);
    // Vacuity: a fixture that stopped holding patterned hatches would make the
    // loop below pass by never running.
    expect(nonSolid.length, "the fixture must still hold patterned hatches").toBeGreaterThan(0);
    for (const h of nonSolid) {
      const got = readHatch(h).hatch;
      expect(got.definition.length, `${h.name} carries no families`).toBeGreaterThan(0);
      for (const f of got.definition) {
        expect(Number.isFinite(f.angle)).toBe(true);
        expect(f.origin).toHaveLength(2);
        expect(f.offset).toHaveLength(2);
      }
    }
    // ⚠ And a SOLID fill has none — the parser skips the block entirely, so an
    // empty array there is the format rather than a miss.
    for (const h of H.hatches.filter((x) => x.solid)) {
      expect(readHatch(h).hatch.definition).toHaveLength(0);
    }
  });

  /**
   * ⛔ **BOTH DOORS, ONE CONVERTER, ONE ANSWER.** The DWG definition is the same
   * INSTANCE form as the DXF's — the family angle carries the hatch's own angle,
   * and the offset is a world-axis vector — so it normalises through exactly the
   * same function, and must land on Draft's shipped library.
   *
   * ⚠ This is the check `amalgative-draft-bb` could not run: they cannot read
   * DWG. It is also what stops the two importers drifting, which is the failure
   * `hatchPatternLoss.ts` was written after.
   */
  it("⛔ the DWG definition normalises to Draft's own library, through the DXF converter", () => {
    let checked = 0;
    for (const h of H.hatches.filter((x) => !x.solid)) {
      const got = readHatch(h).hatch;
      const lib = patternByName(got.name.toUpperCase());
      if (!lib || !lib.lines.length) continue;
      if (got.name.toUpperCase() === "DOTS") continue; // the KNOWN disagreement
      // ⚠ The spelling-out used to be written here by hand. It is the shared
      // converter now — an inline second copy is exactly how the two doors drift.
      const pairs = dxfPairsFromDwgDefinition(got.definition);
      const lines = patternLinesFromDxf(pairs, (got.angle * 180) / Math.PI, got.scale);
      expect(lines, `${got.name} failed to map`).not.toBeNull();
      expect(patternLinesAreDrawable(lines!), `${got.name} is not drawable`).toBe(true);
      for (let i = 0; i < lines!.length; i++) {
        // inches in the file, millimetres in Draft's library — that factor
        // belongs to this COMPARISON, never to the conversion.
        expect(Math.abs(lines![i].deltaY) * 25.4, `${got.name} family ${i}`)
          .toBeCloseTo(lib.lines[i].deltaY, 3);
      }
      checked++;
    }
    expect(checked, "no known pattern was actually checked").toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE SAME DRAWING THROUGH BOTH DOORS MUST DEFINE THE SAME PATTERNS.**
   * The fixture names its own twin — `basement.dwg` and `basement_v1.dxf` are one
   * drawing saved two ways — so the patterns collected from each are comparable
   * directly, by two parsers that share no code above the converter.
   *
   * ⚠ This is stronger than checking either door against Draft's shipped library,
   * which is what the test above does: the library is a THIRD thing both could
   * round to. Here each door is the other's oracle, and the canonicalisation has
   * to survive two entirely different spellings of the same numbers — DXF's
   * degrees-and-text against DWG's radians-and-bits.
   *
   * ⛔⛔ **AND HERE IS WHAT IT CANNOT SEE.** Both sides reach library form through
   * the SAME converter, so this is blind to every error inside it: a mutant that
   * added a uniform 10° to every family SURVIVED this test while failing three
   * others, because it moved both doors identically and they went on agreeing.
   * **Agreement is not corroboration when the two instruments share a stage.**
   *
   * ⚠ So read it for what it is — a check that the two DOORS agree, which is the
   * question neither door can answer about itself. The conversion's own
   * correctness is asserted in `dxfHatchPattern.test.ts` against raw group values
   * this repository did not compute, and that is where a shared-stage error dies.
   *
   * ⚠ Skipped rather than failed when the corpus is absent: it is a private real
   * file and not in the repository.
   */
  withPrivate([TWIN]).it("⛔ DWG and DXF of one drawing define the same patterns", () => {
    const fromDwg: ImportedHatchPattern[] = H.hatches
      .filter((x) => !x.solid)
      .map((x) => {
        const got = readHatch(x).hatch;
        return {
          name: got.name,
          pairs: dxfPairsFromDwgDefinition(got.definition),
          patternAngleDeg: (got.angle * 180) / Math.PI,
          patternScale: got.scale,
        };
      });

    const L = (readFileSync(TWIN, "utf8") as string).split(/\r?\n/).map((x) => x.trim());
    const all: { code: number; value: string }[] = [];
    for (let i = 0; i + 1 < L.length; i += 2) all.push({ code: Number(L[i]), value: L[i + 1] });
    const fromDxf: ImportedHatchPattern[] = [];
    let cur: { code: number; value: string }[] = [];
    let inHatch = false;
    const flush = () => {
      if (!inHatch) return;
      const g = (c: number) => cur.find((x) => x.code === c)?.value;
      if (g(70) === "1") return; // a solid fill defines no pattern
      fromDxf.push({
        name: g(2) ?? "",
        pairs: cur,
        patternAngleDeg: Number(g(52)),
        patternScale: Number(g(41)),
      });
    };
    for (const pr of all) {
      if (pr.code === 0) {
        flush();
        inHatch = pr.value.toUpperCase() === "HATCH";
        cur = [];
      } else if (inHatch) cur.push(pr);
    }
    flush();

    // Vacuity: two empty lists are trivially equal, and a mis-parse gives exactly
    // that. Both doors must have found the same patterned hatches first.
    expect(fromDwg.length, "the DWG door found no patterned hatch").toBeGreaterThan(0);
    expect(fromDxf.length, "the DXF door found no patterned hatch").toBe(fromDwg.length);

    const a = collectImportedPatterns(fromDwg);
    const b = collectImportedPatterns(fromDxf);
    expect(a.collisions, "the DWG door sees a pattern disagreeing with itself").toEqual([]);
    expect(b.collisions, "the DXF door sees a pattern disagreeing with itself").toEqual([]);

    const key = (ps: typeof a.patterns): string[] =>
      ps.map((x: (typeof a.patterns)[number]) => x.name.toUpperCase()).sort();
    expect(key(a.patterns)).toEqual(key(b.patterns));
    expect(a.patterns.length, "and there is something to compare").toBeGreaterThan(0);

    for (const pa of a.patterns) {
      const pb = b.patterns.find((x) => x.name.toUpperCase() === pa.name.toUpperCase())!;
      expect(pb, pa.name).toBeDefined();
      expect(pa.lines.length, `${pa.name} family count`).toBe(pb.lines.length);
      for (let i = 0; i < pa.lines.length; i++) {
        const f = pa.lines[i];
        const g = pb.lines[i];
        // ⚠ The DWG numbers are doubles off a bit stream and the DXF's are
        // decimal text, so they agree to about a float, not to the bit.
        expect(f.angle, `${pa.name}[${i}] angle`).toBeCloseTo(g.angle, 6);
        expect(f.deltaX, `${pa.name}[${i}] deltaX`).toBeCloseTo(g.deltaX, 6);
        expect(f.deltaY, `${pa.name}[${i}] deltaY`).toBeCloseTo(g.deltaY, 6);
        expect(f.origin.x, `${pa.name}[${i}] originX`).toBeCloseTo(g.origin.x, 6);
        expect(f.origin.y, `${pa.name}[${i}] originY`).toBeCloseTo(g.origin.y, 6);
        expect(f.dashes.length, `${pa.name}[${i}] dash count`).toBe(g.dashes.length);
      }
    }
  });

  it("⚠⚠ THE NAME IS THE SECOND STRING, and the first is the gradient's", () => {
    /**
     * ⚠⚠ §20.4.75 puts a `Gradient Name` TV before the hatch name. **Every one
     * of this drawing's hatches has the gradient name `"LINEAR"`** — the
     * reference application's default — which reads exactly like a plausible
     * pattern name. Taking the first string gives 19 hatches all called LINEAR;
     * the DXF says STEEL, SOLID and ANSI37.
     *
     * ⚠ **The text-reader hazard again**: a wrong string is still a string.
     */
    for (const h of H.hatches) expect(readHatch(h).hatch.name, h.handle.toString(16)).toBe(h.name);
    expect(new Set(H.hatches.map((h) => h.name))).toEqual(new Set(["STEEL", "SOLID", "ANSI37"]));
  });

  it("⚠⚠ EVERY boundary point, in order, across all 19 — 183 of them", () => {
    /**
     * ⚠ Each segment kind contributes exactly one group-10 to the DXF: a line's
     * first endpoint, an arc's or ellipse's centre, a spline's first control
     * point. **This drawing's boundaries are lines and circular arcs**, and
     * comparing only the line starts — as a first draft did — silently skipped
     * every arc and reported 6 points where the DXF had 9.
     */
    let total = 0;
    const wrong: string[] = [];
    for (const h of H.hatches) {
      const got = readHatch(h).hatch;
      const mine: number[][] = [];
      for (const path of got.paths) {
        for (const s of path.segments) {
          if (s.kind === "line") mine.push(s.a);
          else if (s.kind === "arc" || s.kind === "ellipse") mine.push(s.center);
          else if (s.controls.length) mine.push(s.controls[0]!);
        }
        for (const v of path.polyline) mine.push([v.x, v.y]);
      }
      if (mine.length !== h.points.length) {
        wrong.push(`${h.handle.toString(16)}: ${mine.length} points, DXF has ${h.points.length}`);
        continue;
      }
      const off = mine.findIndex(
        (p, i) => Math.abs(p[0]! - h.points[i]![0]!) > 1e-9 || Math.abs(p[1]! - h.points[i]![1]!) > 1e-9,
      );
      if (off !== -1) wrong.push(`${h.handle.toString(16)}: point ${off}`);
      total += mine.length;
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(total).toBe(183);
  });

  it("⚠⚠ UNDOCUMENTED BITS THAT VARY WITH THE PATTERN — 212 and 228", () => {
    /**
     * ⚠⚠ §20.4.75 ends at the seed points; this file does not. **And unlike
     * DIMENSION's and VIEWPORT's fixed 18, this tail is not a constant**: 212
     * bits on the STEEL and SOLID hatches, **228 on the ANSI37 ones**. Sixteen
     * bits that depend on which pattern the hatch uses — so it is structure,
     * most likely more of the pattern definition than §20.4.75 lists.
     *
     * ⚠ **The first draft of this test pinned it at 212 and failed on the
     * twelfth hatch.** That failure is the only reason the variation was found;
     * a tail asserted as constant and never re-measured would have hidden it.
     *
     * ⚠ The geometry is unaffected — all 183 boundary points match the twin —
     * so whatever the tail is, it is not boundary data.
     */
    const byPattern = new Map<string, Set<number>>();
    for (const h of H.hatches) {
      const got = readHatch(h);
      // ⚠ The claim that always holds: the reader knows exactly how much it did
      // not understand, whatever that quantity turns out to be.
      expect(got.dataEnd + got.stringStreamBits, h.handle.toString(16)).toBe(
        dwgDataStreamEnd(OBJ.subarray(h.at, h.at + h.length), R2010),
      );
      if (!byPattern.has(h.name)) byPattern.set(h.name, new Set());
      byPattern.get(h.name)!.add(got.stringStreamBits);
    }
    expect([...byPattern].map(([n, v]) => [n, [...v]]).sort()).toEqual([
      ["ANSI37", [228]],
      ["SOLID", [212]],
      ["STEEL", [212]],
    ]);
  });

  it("⚠ and a curved boundary is FLATTENED, which is a §13.2 loss and is real", () => {
    /**
     * ⚠⚠ Draft's `Loop` is a `Point[]`, so an arc boundary becomes a polyline
     * at `HATCH_TOL`. **Done by building the real entity and calling `flatten`**
     * — not by a second tessellator — so an imported boundary curves exactly the
     * way the same curve drawn in Draft would.
     *
     * ⚠ The flattened loops therefore hold MORE points than the record's
     * segments, which is what makes this an `approximated` loss rather than a
     * lossless mapping.
     */
    const withArcs = H.hatches.filter((h) => readHatch(h).hatch.paths.some((p) => p.segments.some((s) => s.kind === "arc")));
    expect(withArcs.length, "no hatch here has a curved boundary — the flatten path is untested").toBeGreaterThan(0);
    const e = dwgHatchEntity(readHatch(withArcs[0]!).hatch, "0", nextId) as { loops: { x: number; y: number }[][] };
    const segments = readHatch(withArcs[0]!).hatch.paths.reduce((a, p) => a + p.segments.length, 0);
    expect(e.loops[0]!.length).toBeGreaterThan(segments);
  });

  /**
   * ⛔⛔ **A CLOCKWISE ARC EDGE, READ THE WAY THE DXF READER LEARNED TO — found
   * 2026-10-18.** `dwgHatchEntity` read the clockwise bit and never used it, so every
   * clockwise arc took its complemented angles at face value: the defect
   * `dxfHatchOracle.test.ts` was written for, fixed on the DXF route and still live on
   * this one. Measured here before the fix: the wall hatch `6067CE3`, which ezdxf
   * gives as 266.697654, came back as 170.82, and ALL TWELVE of this file's hatches
   * with a clockwise arc were wrong — the smallest by nearly half.
   *
   * ⚠ The comparison is with the SAME RECORD read by the DXF route out of the twin,
   * by handle — which is an oracle and not two copies of one reader agreeing,
   * because the DXF route is held to ezdxf on these very drawings by
   * `dxfHatchOracle.test.ts`. ezdxf's own figure for the wall hatch is asserted
   * beside it, so the pair cannot drift together.
   */
  it("⛔ every hatch encloses what the DXF twin's same record encloses — clockwise arcs included", () => {
    const pairs = readFileSync(TWIN, "latin1").split(/\r?\n/);
    /** The twin's record for one handle, alone in an ENTITIES section. */
    const twinHatch = (handle: number) => {
      const want = handle.toString(16).toUpperCase();
      for (let k = 0; k + 3 < pairs.length; k += 2) {
        if (pairs[k]!.trim() !== "0" || pairs[k + 1]!.trim() !== "HATCH") continue;
        if (pairs[k + 2]!.trim() !== "5" || pairs[k + 3]!.trim().toUpperCase() !== want) continue;
        let end = k + 2;
        while (end < pairs.length && pairs[end]!.trim() !== "0") end += 2;
        let n = 0;
        const read = importDxf(
          ["0", "SECTION", "2", "ENTITIES", ...pairs.slice(k, end), "0", "ENDSEC", "0", "EOF"].join("\n"),
          () => `t${++n}`,
        );
        return read.entities.find((x) => x.type === "hatch") as unknown as { loops: { x: number; y: number }[][] };
      }
      throw new Error(`no HATCH ${want} in the twin`);
    };
    const area = (loop: readonly { x: number; y: number }[]) =>
      Math.abs(loop.reduce((a, p, i) => a + p.x * loop[(i + 1) % loop.length]!.y - loop[(i + 1) % loop.length]!.x * p.y, 0) / 2);

    let clockwise = 0;
    for (const h of H.hatches) {
      const hatch = readHatch(h).hatch;
      if (hatch.paths.some((p) => p.segments.some((s) => s.kind === "arc" && !s.ccw))) clockwise++;
      const mine = dwgHatchEntity(hatch, "0", nextId) as unknown as { loops: { x: number; y: number }[][] };
      const twin = twinHatch(h.handle);
      expect(mine.loops.map(area).length, h.handle.toString(16)).toBe(twin.loops.length);
      mine.loops.forEach((loop, k) => {
        const want = area(twin.loops[k]!);
        expect(Math.abs(area(loop) - want) / want, `${h.handle.toString(16)} loop ${k}`).toBeLessThan(1e-6);
      });
      if (h.handle === 0x6067ce3) {
        expect(Math.abs(area(mine.loops[0]!) - 266.697654) / 266.697654).toBeLessThan(1e-4);
      }
    }
    // Vacuity: the population this was found on. A fixture without clockwise arcs proves nothing here.
    expect(clockwise).toBe(12);
  });
});

describePrivate("⚠⚠ LEADER — and Draft already had one", PRIVATE, () => {
  /**
   * ⚠⚠ **A CORRECTION TO FOUR OF MY OWN REPORTS.** I stated that Draft has no
   * leader entity and that whether to add one was an open design question. **It
   * was neither.** `DimType` has included `"leader"` all along — the ninth of
   * eleven members — with the renderer, grip editing, stretching, plotting, the
   * DXF export and `dxfImport.ts`'s `LEADER` case all handling it.
   *
   * ⚠ The type's own comment is the decision, made and documented before any of
   * this: *"A kind of dimension rather than an entity of its own, which is what
   * makes it small… the renderer, the DXF export, plotting, the palette and grip
   * editing need nothing."*
   *
   * ⚠⚠ **I missed it by reading `DimType` through a 40-line window.** The
   * declaration is 65 lines because of long doc comments *between* members, so
   * the first eight of eleven fitted and I reported eight as the list. **A
   * window is an exclusion, and an exclusion is invisible in what it returns.**
   *
   * So this maps a DWG leader onto the entity that already exists, exactly as
   * the DXF importer does — **the same entity whichever route it arrives by.**
   */
  const V = viewportFixture as unknown as {
    version: string;
    leaderObjects: string;
    leaders: { handle: number; at: number; length: number; points: number[][] }[];
  };
  const OBJ = bytesOf(V.leaderObjects);
  const read = (l: (typeof V.leaders)[number]) =>
    readDwgLeader(OBJ.subarray(l.at, l.at + l.length), R2010, R2013)!;

  it("⚠ both leaders become DIMENSIONS of kind `leader`, not a type of their own", () => {
    for (const l of V.leaders) {
      const e = dwgLeaderEntity(read(l).leader, "0", nextId) as {
        type: string;
        dimType: string;
        origin1: { x: number; y: number };
        origin2: { x: number; y: number };
        measurement: number;
        textOverride?: string;
      };
      expect(e.type).toBe("dimension");
      expect(e.dimType).toBe("leader");
      // ⚠ The arrowhead is the FIRST point and the elbow the second: §20.4.47
      // stores them from the arrowhead outwards, which is the order Draft's
      // `origin1`/`origin2` want.
      expect(e.origin1.x).toBeCloseTo(l.points[0]![0]!, 9);
      expect(e.origin1.y).toBeCloseTo(l.points[0]![1]!, 9);
      expect(e.origin2.x).toBeCloseTo(l.points[1]![0]!, 9);
      expect(e.origin2.y).toBeCloseTo(l.points[1]![1]!, 9);
      // ⚠ §8.11: the one dimension kind that measures NOTHING.
      expect(e.measurement).toBe(0);
      // ⚠ EMPTY, not absent — §8.11 reads an absent override as "just the
      // measurement", and there is no measurement to show.
      expect(e.textOverride).toBe("");
    }
    expect(V.leaders).toHaveLength(2);
  });

  it("⚠ the LANDING comes from the third point, because the file states it", () => {
    /**
     * ⚠ It rides as an override for the same reason the DXF importer's does:
     * Draft's style would otherwise supply its own landing length and move the
     * note away from the line pointing at it.
     */
    const landings = V.leaders.map(
      (l) => (dwgLeaderEntity(read(l).leader, "0", nextId) as { overrides?: { leaderLanding?: number } }).overrides?.leaderLanding,
    );
    expect(landings).toEqual([12, 6]);
  });

  it("⚠⚠ and the corpus is TWO leaders, seen three times, with one value per field", () => {
    /**
     * ⚠ Both appear byte-identical in all three real drawings because both
     * drawings inherit them from the same template. **Every field has exactly
     * one value across them**: annotation type 3 (none), path type 0 (straight),
     * text box 0 × 0, hookline false, arrowhead off.
     *
     * **No branch of anything here has been seen twice.** They were read; they
     * were not varied — and this asserts that so it cannot quietly become
     * "exercised".
     */
    const all = V.leaders.map((l) => read(l).leader);
    expect(new Set(all.map((l) => l.annotationType))).toEqual(new Set([3]));
    expect(new Set(all.map((l) => l.pathType))).toEqual(new Set([0]));
    expect(all.every((l) => !l.arrowheadOn && !l.hooklineOnXDirection)).toBe(true);
    expect(all.every((l) => l.boxHeight === 0 && l.boxWidth === 0)).toBe(true);
    expect(new Set(all.map((l) => l.points.length))).toEqual(new Set([3]));
  });

  it("⚠ a leader with fewer than two points is refused, as the DXF importer refuses one", () => {
    // An arrowhead with no direction points at nothing.
    const one = { ...read(V.leaders[0]!).leader, points: [[0, 0, 0] as [number, number, number]] };
    expect(dwgLeaderEntity(one, "0", nextId)).toBeNull();
  });
});

describePrivate("⚠⚠ VIEWPORT — a window in a sheet, and the one that is not", PRIVATE, () => {
  /**
   * ⚠⚠ **Every layout carries TWO VIEWPORT records and one of them is not a
   * drafter's window.** The paper space's own view describes the sheet's own
   * extent: same centre, same height, **scale exactly 1**. Turning it into an
   * entity puts a spurious window over the whole sheet.
   *
   * ⚠ **The test is a RELATIONSHIP, not a flag**, and `dxfImport.ts` records why
   * it must be: *"the test is geometric because `id`, `status` and the flags
   * were all measured to fail on one of the five real layouts."* Three flags
   * were tried and all three failed on a real drawing — worth knowing before
   * going to look for a bit that says "this one is not real".
   *
   * ⚠ Reasoning reused, code not: those are DXF group codes and these are
   * §20.4.38's fields, and a hand copy would be the third implementation §1.1's
   * second clause exists to stop.
   */
  const V = viewportFixture as unknown as {
    version: string;
    viewportObjects: string;
    viewports: {
      handle: number;
      center: number[];
      width: number;
      height: number;
      viewCenter: number[];
      viewHeight: number;
      at: number;
      length: number;
    }[];
  };
  const OBJ = bytesOf(V.viewportObjects);
  const read = (v: (typeof V.viewports)[number]) =>
    readDwgViewport(OBJ.subarray(v.at, v.at + v.length), R2010, R2013)!.viewport;

  it("⚠⚠ four records, and EXACTLY HALF are the paper space's own view", () => {
    /**
     * ⚠ Two sheets in this drawing, one own view each. **If this ever reads 4
     * or 0, the predicate has stopped discriminating** — and a predicate that
     * matches everything or nothing still returns a boolean.
     */
    const own = V.viewports.map(read).filter(dwgIsPaperSpaceOwnView);
    expect(V.viewports).toHaveLength(4);
    expect(own).toHaveLength(2);
  });

  it("⚠ the own view is the one whose model view IS its paper window", () => {
    for (const v of V.viewports.map(read)) {
      const same =
        Math.abs(v.viewCenter[0]! - v.center[0]!) < 1e-9 &&
        Math.abs(v.viewHeight - v.height) < 1e-6;
      expect(dwgIsPaperSpaceOwnView(v)).toBe(same);
      // ⚠ And its scale is exactly 1, which is what "looking at itself" means.
      if (same) expect(v.height / v.viewHeight).toBeCloseTo(1, 12);
    }
  });

  it("⚠⚠ an own view produces NO ENTITY, and a real window produces one", () => {
    const made = V.viewports
      .map(read)
      .filter((v) => !dwgIsPaperSpaceOwnView(v))
      .map((v) => dwgViewportEntity(v, "0", nextId));
    expect(made.filter((e) => e === null)).toEqual([]);
    expect(made).toHaveLength(2);
    for (const e of made) expect((e as { type: string }).type).toBe("viewport");
  });

  it("⚠⚠ THE SCALE, which is what makes it a window rather than a rectangle", () => {
    /**
     * ⚠ A viewport whose scale is wrong looks entirely plausible — **a drawing
     * at the wrong size inside a correct border**, which no border check would
     * catch. Paper height over model height, against the twin: `0.02035` and
     * `0.02083` in this drawing.
     */
    const scales = V.viewports
      .map(read)
      .filter((v) => !dwgIsPaperSpaceOwnView(v))
      .map((v) => Number((v.height / v.viewHeight).toFixed(5)))
      .sort();
    expect(scales).toEqual([0.02035, 0.02083]);
  });

  it("⚠ and the window's four numbers survive onto the entity", () => {
    // Centre and size on the SHEET, view centre in the MODEL. A reader that
    // crossed the two pairs would place a correct-looking window showing the
    // wrong part of the drawing.
    const v = V.viewports.map(read).find((q) => !dwgIsPaperSpaceOwnView(q))!;
    const e = dwgViewportEntity(v, "0", nextId) as unknown as {
      center: { x: number; y: number };
      width: number;
      height: number;
      target: { x: number; y: number };
    };
    expect(e.center.x).toBeCloseTo(v.center[0]!, 9);
    expect(e.width).toBeCloseTo(v.width, 9);
    expect(e.height).toBeCloseTo(v.height, 9);
    expect(e.target.x).toBeCloseTo(v.viewCenter[0]!, 9);
    expect(e.target.y).toBeCloseTo(v.viewCenter[1]!, 9);
    // ⚠ The control: the target is NOT the centre on a real window.
    expect(Math.abs(e.target.x - e.center.x)).toBeGreaterThan(1);
  });

  it("⚠ a window with no height is refused, and that one IS a loss", () => {
    /**
     * ⚠⚠ **Two different nulls, deliberately separated.** The own view is
     * carried by being ignored; a zero-height window shows nothing and is a real
     * loss. Collapsing them would report the own view as unsupported — the exact
     * sentence this reader spent an evening removing.
     */
    const v = V.viewports.map(read).find((q) => !dwgIsPaperSpaceOwnView(q))!;
    expect(dwgViewportEntity({ ...v, height: 0 }, "0", nextId)).toBeNull();
    expect(dwgIsPaperSpaceOwnView({ ...v, height: 0 })).toBe(false);
  });
});

/**
 * ⛔⛔ **§7f's XREF MODE — THE WIRING, NOT THE BIT.**
 *
 * `dwgBlockHeaderAlignment.test.ts` proves `xrefOverlaid` is read at the right
 * offset. That is the INGREDIENT. Until 2026-09-19 `dwgImport.ts` never asked
 * for it: every reference was written `overlay` with `modeDefaulted: true`, so
 * the bit could be perfect and the drawing still wrong, and both files would
 * have gone on passing. **This is the only place the two are joined.**
 *
 * ⚠⚠ **The two errors are not symmetric, which is why the old default was
 * `overlay`.** An ATTACH shown as an OVERLAY does not propagate, so nested
 * references are HIDDEN and the drawing looks simpler than it is — nobody sees
 * an absence. An OVERLAY shown as an ATTACH shows references the drafter kept
 * out of a host, which is wrong where a human notices. The default erred the
 * quiet way on purpose; it is not a guess in either direction now.
 *
 * ▶ Measured here before the change: all 8 references read `overlay`, and 2 of
 * the 6 the DXF twins can speak for were really attaches — `X-A200-PLAN-FENWICK`
 * and `HMI_Eames_Lounge_Chair_Tall_2D`, both LOADED.
 *
 * ⚠⚠ **SIX OBSERVATIONS FROM ONE OFFICE.** Both drawings came from one source. This
 * says the field is at the right offset for files these releases of the
 * reference application wrote; it says nothing about a DWG from another
 * application, and a seventh reference disagreeing would be news rather than a
 * refutation.
 */
describe("⛔⛔ a DWG's external references carry the mode the file states", () => {
  const CORPUS = corpusPath();
  const XREF_TWINS = [
    { dwg: realName("6200-004 GUEST ROOM.dwg"), dxf: realName("6200-004 GUEST ROOM.dxf") },
    { dwg: "basement.dwg", dxf: "basement_v1.dxf" },
  ];
  const paths = XREF_TWINS.flatMap((t) => [CORPUS + t.dwg, CORPUS + t.dxf]);

  /**
   * ⚠⚠ **PROVES THE ABSENCE.** A corpus directory holding SOME of the four is a
   * rename, and a rename reads exactly like an honest bare clone once the skip
   * below fires.
   */
  it("⚠ the corpus is whole, or it is absent — half of it is a rename", () => {
    if (!existsSync(CORPUS)) return;
    expect(
      paths.filter((p) => !existsSync(p)),
      "the drawing corpus is present but these are missing, so the checks below " +
        "would skip while looking exactly like a pass",
    ).toEqual([]);
  });

  const fromCorpus = (): { name: string; dwg: string; dxf: string | null; file: string }[] => {
    const out: { name: string; dwg: string; dxf: string | null; file: string }[] = [];
    for (const t of XREF_TWINS) {
      const res = importDwg(new Uint8Array(readFileSync(CORPUS + t.dwg) as ArrayLike<number>), nextId)!;
      const dxf = new Map(
        importDxf(readFileSync(CORPUS + t.dxf, "utf8") as string, nextId)
          .blocks.filter((b) => b.source)
          .map((b) => [b.name, b.source!.mode] as const),
      );
      for (const b of res.blocks) {
        if (!b.source) continue;
        out.push({ name: b.name, dwg: b.source.mode, dxf: dxf.get(b.name) ?? null, file: t.dwg });
      }
    }
    return out;
  };

  /**
   * ⚠ A DXF export DROPS a reference it could not resolve, so the DXF's set is a
   * SUBSET — `basement` has three in the DWG and one in its twin. Comparing only
   * the names both doors carry is the honest comparison, and the COUNT of them
   * is asserted so an empty map cannot pass.
   */
  withPrivate(paths).it("⛔⛔ agrees with the reference application's own DXF export on which are overlays, by name", () => {
    const comparable = fromCorpus().filter((r) => r.dxf !== null);
    expect(comparable.map((r) => `${r.file} ${r.name}: ${r.dwg}`)).toEqual(
      comparable.map((r) => `${r.file} ${r.name}: ${r.dxf}`),
    );
    expect(comparable, "the twins must still carry the references this compares").toHaveLength(6);
  });

  /**
   * ⚠⚠ **THE ANTI-VACUITY HALF.** Writing `overlay` unconditionally — the old
   * behaviour — fails the check above, but a future change writing `attach`
   * unconditionally would pass the two-of-two in `basement` and fail only on
   * `6200-004`. Asserting BOTH modes appear is what makes a constant answer
   * visible whichever constant it is.
   */
  withPrivate(paths).it("⛔ reads both modes out of the corpus, not one constant", () => {
    const modes = fromCorpus().map((r) => r.dwg);
    expect(modes).toHaveLength(8);
    expect(new Set(modes)).toEqual(new Set(["attach", "overlay"]));
  });

  /**
   * ⚠ The counter feeds a drafter-facing echo saying Draft ASSUMED a mode. It
   * must stop firing for a DWG, because nothing is assumed any more — and it is
   * the only observable a drafter would have seen change.
   */
  withPrivate(paths).it("⛔ reports nothing as an assumed mode any more", () => {
    for (const t of XREF_TWINS) {
      const res = importDwg(new Uint8Array(readFileSync(CORPUS + t.dwg) as ArrayLike<number>), nextId)!;
      expect([t.dwg, res.xrefModeAssumed]).toEqual([t.dwg, 0]);
      expect([t.dwg, res.blocks.filter((b) => b.source?.modeDefaulted).length]).toEqual([t.dwg, 0]);
    }
  });

  /**
   * ⛔⛔ **`status` IS NOT THE `Loaded Bit` — and the two doors now agree.**
   *
   * ⚠⚠ **A DIFFERENT FIELD FROM `mode`, SETTLED ON DIFFERENT EVIDENCE.** The
   * flag-run correction above never touched `status`; it rode in with the first
   * version of this importer reading `loaded ? "loaded" : "unresolved"` and was
   * never re-examined. The bit is read correctly — `dwgBlockHeaderAlignment.test.ts`
   * pins all 8 — but **it means UNLOADED**: every one of the 8 contributed
   * xref-dependent layers to its host, so all 8 were found and read, and the
   * four reading `loaded=false` were resolved and then unloaded on purpose.
   *
   * ⛔ `XrefStatus` reports on **Draft's own read attempt** — `unresolved` is
   * what `loadXref` writes when it could not open the file, with `problem`
   * carrying the error. The old mapping announced a failure that provably did
   * not happen on 4 of these 8, with `problem` empty.
   *
   * ⚠ **The sharpest form of the defect is the twin comparison**, which is why
   * it is asserted here rather than only on the DWG: `6200-004` exports through
   * both doors, and until today the SAME FIVE REFERENCES BY NAME came back
   * `loaded` from the DXF and 4-of-5 `unresolved` from the DWG.
   *
   * ⚠ Restoring `read.header.loaded` fails this on `6200-004` and passes on
   * `basement`, whose three are all loaded — **so the DXF half is what gives
   * this test teeth**, and a corpus that lost `6200-004` would skip rather than
   * weaken, by the seal above.
   */
  withPrivate(paths).it("⛔⛔ gives every reference the same status as the DXF twin, by name", () => {
    for (const t of XREF_TWINS) {
      const dwg = importDwg(new Uint8Array(readFileSync(CORPUS + t.dwg) as ArrayLike<number>), nextId)!;
      const dxf = new Map(
        importDxf(readFileSync(CORPUS + t.dxf, "utf8") as string, nextId)
          .blocks.filter((b) => b.source)
          .map((b) => [b.name, b.source!.status] as const),
      );
      const comparable = dwg.blocks.filter((b) => b.source && dxf.has(b.name));
      expect(comparable.map((b) => `${t.dwg} ${b.name}: ${b.source!.status}`)).toEqual(
        comparable.map((b) => `${t.dwg} ${b.name}: ${dxf.get(b.name)}`),
      );
    }
  });

  /**
   * ⚠⚠ **THE ANTI-VACUITY HALF, and it is not the same shape as the mode one.**
   * `status` is a CONSTANT now, so "both values occur" cannot be the check —
   * the DXF twin above would pass a door that wrote `unresolved` everywhere if
   * `dxfImport` ever became a constant `unresolved` too. This asserts the VALUE
   * and the COUNT, so an empty result and a flipped constant are both visible.
   */
  withPrivate(paths).it("⛔ reads all 8 references and calls none of them unresolved", () => {
    const all = XREF_TWINS.flatMap((t) =>
      importDwg(new Uint8Array(readFileSync(CORPUS + t.dwg) as ArrayLike<number>), nextId)!.blocks.filter(
        (b) => b.source,
      ),
    );
    expect(all).toHaveLength(8);
    expect([...new Set(all.map((b) => b.source!.status))]).toEqual(["loaded"]);
  });
});
