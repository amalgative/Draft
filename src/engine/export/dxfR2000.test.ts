import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pluralRule.test.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makePoint,
  makeSpline,
  makeText,
} from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import { makeDimensionFields } from "../scene/dimension";
import { makeBlockRefFields } from "../scene/block";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { pt } from "../geometry/vec";

/**
 * DXF R2000 write (spec.md §13.2).
 *
 * ⚠⚠ **These assert on the TEXT, and that is a deliberate limit.** The proof
 * that the file is well-formed AC1015 belongs to an independent reader, not to
 * assertions written by the same person who wrote the writer — §13.2 says so,
 * and `tools/dxfOracle.mjs` is that reader. What these tests own is the part an
 * oracle cannot check: that Draft chose the right ENTITY for each of its own,
 * and that the degradation report stopped claiming losses that no longer
 * happen.
 *
 * ⚠ `npm run dxf:oracle` is not run here. A test suite that shells out to
 * Python would fail on a machine without `ezdxf` and be disabled within a week
 * — which is how a check that matters becomes one nobody runs. It is a separate
 * command, named in the spec and in the handoff.
 */
function furnished(): Drawing {
  const d = new Drawing("d", "D");
  const L = d.activeLayer;
  d.add({ ...makeLine(d.nextId(), pt(0, 0), pt(100, 0), L), color: "#ff8800", lineweight: 0.5 });
  d.add(makeCircle(d.nextId(), pt(50, 50), 20, L));
  d.add(makeArc(d.nextId(), { center: pt(0, 50), radius: 10, startAngle: 0, endAngle: 1 }, L));
  d.add(makePolyline(d.nextId(), [{ x: 0, y: 100, bulge: 0 }, { x: 40, y: 100, bulge: 0.5 }], false, L));
  d.add(makeEllipse(d.nextId(), { center: pt(150, 50), major: pt(30, 0), ratio: 0.5 }, L));
  d.add(makeSpline(d.nextId(), { points: [pt(200, 0), pt(220, 40), pt(240, 0)], closed: false }, L));
  d.add({
    id: d.nextId(), layerId: L, ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [[pt(300, 0), pt(360, 0), pt(360, 60)]], { patternName: "ANSI31" }),
  });
  d.add({
    id: d.nextId(), layerId: L, ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", pt(0, 200), pt(100, 200), pt(50, 215)),
    measurement: 100,
  });
  /**
   * ⛔⛔ **A TITLE BLOCK, because the sample carried NO ATTRIBUTES and that is
   * how an export defect survived nine days of a passing oracle.**
   *
   * `ATTDEF` and `ATTRIB` were written without their second subclass marker, so
   * a conforming R2000 reader never saw their TAG — the attribute's name.
   * `ezdxf` repaired 154 of them on a real drawing and this sample produced
   * ZERO, because it had no attributes for the oracle to look at. *An oracle is
   * only as good as what it is pointed at*, and a sample with none of a
   * construct cannot speak for it.
   *
   * ⚠ Both records, deliberately: the ATTDEF lives in the definition and the
   * ATTRIB on the reference, they are written by different branches, and only
   * one of them was ever going to be exercised by accident.
   */
  /**
   * ⚠⚠ **A NON-CONTINUOUS LINETYPE, because the sample had none and the LTYPE
   * table is what this morning's other export defect was about.** The table was
   * gathered from the ACTIVE space while the geometry came from model space, so
   * exporting with a sheet tab open wrote a file naming a linetype it never
   * defined — and `dxf.ts` says two lines above that defect that such a file is
   * *"rejected outright by some readers"*. The sample could not show it: every
   * entity in it was CONTINUOUS, so the table was correct by having nothing in
   * it. **A sample that exercises only the default cannot speak for the table.**
   */
  d.add({ ...makeLine(d.nextId(), pt(0, 300), pt(100, 300), L), linetype: "HIDDEN" });
  d.add(makePoint(d.nextId(), pt(120, 300), L));
  /**
   * ⚠⚠ **`vAlign: "top"`, and the default would NOT have exercised MTEXT.**
   * `mtextAttachment` returns null for a BASELINE text — MTEXT has no
   * attachment point that means it — so a multi-line baseline note splits into
   * separate TEXT records even at R2000, which is documented and deliberate.
   * `makeText` defaults to baseline, so the obvious fixture takes the one path
   * that avoids the construct it was meant to cover. **A fixture can exercise
   * the feature's NAME and miss the feature.**
   */
  d.add(makeText(d.nextId(), pt(0, 320), "LEVEL 2\nROOM 101", 2.5, L, { vAlign: "top" }));
  // ⚠ And the baseline one as well, because the SPLIT is a real path too and
  // the independent reader had never seen either.
  d.add(makeText(d.nextId(), pt(0, 360), "SPLIT ME\nSECOND LINE", 2.5, L));
  /**
   * ⚠⚠ **A 3D SOLID, A REGION and an XLINE — three of the nine types the writer
   * emits that the sample had never contained.** The writer has twenty `case`
   * arms and this fixture reached eleven of them, so nine constructs went out
   * to real drawings with no independent reader having ever looked at one.
   * Adding three of them is what found the attribute defect and the R12-blame
   * defect; there is no reason to think the rest are different.
   *
   * ⚠ A solid becomes faceted 3DFACEs and a region a polyline — both LOSSY, and
   * both reported. What the oracle checks is not that they survive whole but
   * that whatever Draft does write parses without repair.
   */
  d.add({
    id: d.nextId(), type: "solid", layerId: L, ...DEFAULT_APPEARANCE,
    at: pt(400, 200), rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
  });
  d.add({
    id: d.nextId(), type: "region", layerId: L, ...DEFAULT_APPEARANCE,
    loops: [[
      { x: 500, y: 0, bulge: 0 }, { x: 520, y: 0, bulge: 0 },
      { x: 520, y: 20, bulge: 0 }, { x: 500, y: 20, bulge: 0 },
    ]],
  });
  // ⚠ Infinite, so R12 drops it with a report and R2000 must say what it did.
  d.add({
    id: d.nextId(), type: "xline", layerId: L, ...DEFAULT_APPEARANCE,
    at: pt(0, 400), dir: pt(1, 0),
  });
  /**
   * ⚠⚠ **THE LAST FOUR SAMPLEABLE CONSTRUCTS — an ARRAY, a TABLE, a SURFACE and
   * an IMAGE.** With these the sample reaches eighteen of the writer's twenty
   * `case` arms.
   *
   * ⛔ The other two CANNOT be sampled, and that is a property of the writer
   * rather than a gap here: `underlay` and `viewport` write NOTHING — each adds
   * a degradation note and returns 0 — so there is no record in the file for an
   * independent reader to audit. *An oracle cannot check an absence.* Their
   * reports are covered by the suite; their bytes do not exist.
   *
   * ⚠ An array and a table are EXPLODED on the way out, so what the oracle sees
   * is lines and texts. That is still worth auditing: the explosion is where a
   * malformed record would come from.
   */
  const src = makeLine(d.nextId(), pt(600, 0), pt(610, 0), L);
  d.add(src);
  d.add({
    id: d.nextId(), type: "array", layerId: L, ...DEFAULT_APPEARANCE,
    at: pt(600, 0), sourceIds: [src.id],
    params: { kind: "rectangular", rows: 1, columns: 3, rowSpacing: 0, columnSpacing: 20 },
    placements: [
      { offset: pt(0, 0), turn: 0 },
      { offset: pt(20, 0), turn: 0 },
      { offset: pt(40, 0), turn: 0 },
    ],
  } as never);
  d.add({
    id: d.nextId(), type: "table", layerId: L, ...DEFAULT_APPEARANCE,
    at: pt(700, 0), rotation: 0, styleId: "Standard",
    colWidths: [20, 20], rowHeights: [6, 6],
    cells: [["PART", "QTY"], ["BEAM", "4"]],
    hasTitle: false, hasHeader: true,
  } as never);
  d.add({
    id: d.nextId(), type: "surface", layerId: L, ...DEFAULT_APPEARANCE,
    at: pt(800, 0), rotation: 0, file: "part.step", name: "part",
    faces: [{
      faceId: 1, surface: { kind: "plane" },
      mesh: { verts: [800, 0, 0, 804, 0, 0, 804, 3, 0, 800, 3, 0], tris: [0, 1, 2, 0, 2, 3] },
      rings: [[{ x: 800, y: 0, z: 0 }, { x: 804, y: 0, z: 0 }, { x: 804, y: 3, z: 0 }, { x: 800, y: 3, z: 0 }]],
      worstDeviation: 0, boundaryLimited: false,
    }],
  } as never);
  // ⚠ R2000 writes a real IMAGE record with an IMAGEDEF object behind it; R12
  // has nowhere to name the file and drops it with its own report.
  d.setImageDef({ id: "IMG1", path: "plan.png", size: { width: 640, height: 480 }, loaded: true });
  d.add({
    id: d.nextId(), type: "image", layerId: L, ...DEFAULT_APPEARANCE,
    definitionId: "IMG1", at: pt(900, 0), u: pt(64, 0), v: pt(0, 48),
    brightness: 50, contrast: 50, fade: 0, shown: true,
  } as never);
  d.setBlock({
    id: "TBLK", name: "TBLK", basePoint: pt(0, 0),
    entities: [
      makeLine("tb", pt(0, 0), pt(60, 0), L),
      makeText("tag", pt(2, 2), "PROJECT NAME", 2.5, L, { tag: "PROJECT" }),
    ],
  });
  d.add({
    id: d.nextId(), layerId: L, ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("TBLK", pt(400, 0), { attributes: { PROJECT: "Basement" } }),
  });
  return d;
}

const records = (text: string, type: string): number =>
  text.split("\r\n").filter((l, i, a) => a[i - 1] === "0" && l === type).length;

/**
 * Where `npm run dxf:oracle` finds the files to audit.
 *
 * ⚠⚠ **Written by the SUITE and audited by a separate command**, and the split
 * is deliberate. The oracle needs Python and `ezdxf`; a suite that fails without
 * them is one somebody disables, and a skipped test is a negative that reports
 * as green. So the suite always produces the artefacts — that costs nothing and
 * cannot rot — and the oracle audits whatever it finds, failing loudly when it
 * finds nothing rather than passing over an empty directory.
 */
// ⚠ The gate sets this to a directory of its own run; see `tools/gate.mjs`.
// @ts-expect-error no @types/node in this app tsconfig — vitest runs it, tsc cannot see `process`
const SAMPLE_DIR = (process.env.AMDR_DXF_SAMPLES as string | undefined) || "/tmp/amdr-dxf-samples";

describe("§13.2 R2000 writes the entity, where R12 wrote its appearance", () => {
  const wide = exportDxf(furnished(), "R2000").text;
  const old = exportDxf(furnished(), "R12").text;

  it("leaves both versions on disk for `npm run dxf:oracle`", () => {
    mkdirSync(SAMPLE_DIR, { recursive: true });
    writeFileSync(`${SAMPLE_DIR}/R2000.dxf`, wide);
    writeFileSync(`${SAMPLE_DIR}/R12.dxf`, old);
    expect(wide.length).toBeGreaterThan(1000);
    expect(old.length).toBeGreaterThan(1000);
  });

  it("declares the release it actually is", () => {
    expect(wide).toContain("AC1015");
    expect(old).toContain("AC1009");
  });

  it.each([
    ["LWPOLYLINE", "POLYLINE"],
    ["ELLIPSE", "POLYLINE"],
    ["SPLINE", "POLYLINE"],
    ["HATCH", "LINE"],
    ["DIMENSION", "LINE"],
  ])("writes %s where R12 could only write %s", (native) => {
    expect(records(wide, native), `${native} is missing from the R2000 file`).toBeGreaterThan(0);
    expect(records(old, native), `${native} cannot exist in an R12 file`).toBe(0);
  });

  it("⚠ carries the EXACT colour, not the nearest of 255 indices", () => {
    // 0xFF8800. §7.1 stores an RGB and R12 could only offer an approximation.
    expect(wide).toContain("\r\n420\r\n16746496\r\n");
    expect(old).not.toContain("\r\n420\r\n");
  });

  it("carries lineweights, which §13.2 listed as an R12 loss", () => {
    // 0.5mm, in DXF's hundredths of a millimetre.
    expect(wide).toContain("\r\n370\r\n50\r\n");
  });

  it("⚠⚠ gives every ENTITY a handle and an owner, positionally", () => {
    // The bookkeeping §13.2 calls the risky half: invisible, load-bearing, and
    // the reason a malformed file fails at the RECIPIENT rather than here.
    //
    // ⚠⚠ **This assertion was `toContain("330")` and a mutant walked through
    // it.** Deleting the handle and owner from EVERY entity left the file
    // passing, because the tables and the space blocks still write 330 — the
    // assertion was satisfied by a different part of the file from the one it
    // was about. So it is positional now: immediately after the record name.
    expect(wide).toMatch(/\r\n0\r\nLINE\r\n5\r\n[0-9A-F]+\r\n330\r\n1F\r\n100\r\nAcDbEntity\r\n/);
    expect(wide).toMatch(/\r\n0\r\nHATCH\r\n5\r\n[0-9A-F]+\r\n330\r\n1F\r\n/);
    expect(wide).toContain("*Model_Space");
    expect(wide).toContain("BLOCK_RECORD");
    // R12 has none of it, and must not grow any.
    expect(old).not.toContain("AcDbEntity");
    expect(old).not.toContain("BLOCK_RECORD");
  });

  it("⚠ every handle in the file is UNIQUE", () => {
    // A duplicate handle is the one structural error `ezdxf` cannot repair by
    // guessing, and the one a counter makes impossible until somebody writes a
    // literal. Cheap to assert, so it is asserted.
    /**
     * ⚠⚠ **Read as PAIRS, not matched as text.** This was a regex for a `5`
     * line followed by a hex line, and it went red on 2026-09-23 with no
     * duplicate in the file: a middle-centre MTEXT's `71 / 5` is a `5` line,
     * and the next group CODE, `1`, is hex. It fired the day a table's cells —
     * which carry a wrap width — began going out as MTEXT. *A pattern over the
     * text of a pair format matches values as codes.*
     */
    const lines = wide.split("\r\n");
    const handles: string[] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (lines[i]!.trim() === "5") handles.push(lines[i + 1]!);
    }
    expect(handles.length, "no handles were written at all").toBeGreaterThan(10);
    expect(new Set(handles).size, "two records share a handle").toBe(handles.length);
  });

  it("points each DIMENSION at an anonymous block that exists", () => {
    const name = /\r\n2\r\n(\*D\d+)\r\n/.exec(wide)?.[1];
    expect(name, "no anonymous dimension block was named").toBeDefined();
    // Named twice: once defining the block, once by the record that uses it.
    expect(wide.split(name!).length - 1).toBeGreaterThanOrEqual(3);
  });

  it("⚠ the R12 output is UNCHANGED — the wide path is additive", () => {
    // The whole reason both versions live in one writer. If this fails, R2000
    // did not add a branch, it changed the shared road.
    expect(old).toContain("\r\n0\r\nPOLYLINE\r\n");
    expect(old).toContain("\r\n0\r\nSEQEND\r\n");
    expect(old).not.toContain("AC1015");
  });
});

describe("§13.2 the degradation report stops claiming losses that stopped happening", () => {
  it("R12 loses strictly more than R2000, and R2000 never blames R12", () => {
    /**
     * ⚠ **Five became six on 2026-09-06**, and the new one is a loss that was
     * always happening and never said: R12 has no true colour, so this
     * fixture's `#ff8800` line goes out as palette index 30 — `#ff7f00`.
     * **The lineweight loss beside it had been reported since the beginning.**
     *
     * ⚠⚠ **`r2000.degraded` staying EMPTY is the assertion that matters**, and
     * it got stronger the same day: multi-line text and XLINE/RAY were being
     * degraded on every version, gated on nothing, and now are not.
     *
     * ⚠ **Six became seven on 2026-09-08**, when the fixture gained the
     * constructs the ORACLE was missing — a multi-line text among them. R12 has
     * no MTEXT, so it splits and says so; R2000 carries it whole and stays
     * silent. The number moved because the fixture got wider, not because a
     * loss appeared: *this count is a property of the FIXTURE, and it will move
     * again the next time somebody widens it.* The assertion below it is the
     * one that would catch a regression.
     */
    const d = furnished();
    const r12 = exportDxf(d, "R12").report;
    const r2000 = exportDxf(d, "R2000").report;

    /**
     * ⚠⚠ **NO EXACT COUNT FOR R12, and that is a correction of this test.** It
     * asserted 5, then 6, then 7, then 10 — moving every time the FIXTURE
     * gained a construct, which it did three times on 2026-09-08 alone while
     * the exporter was not changing at all. **A number that moves for reasons
     * unrelated to what it is checking teaches whoever meets it to update it
     * rather than read it**, and this file's own note beside the old value
     * already said the count was a property of the fixture.
     *
     * What the feature actually claims is a RELATION: the wider format loses
     * strictly less. That survives the fixture growing, and it is what would
     * break if a loss were reintroduced at R2000 or stopped being reported at
     * R12.
     */
    expect(
      r12.degraded.length,
      "R12 must lose strictly more than R2000 — that is the whole feature",
    ).toBeGreaterThan(r2000.degraded.length);
    // ⚠ Non-vacuous: a fixture that lost nothing anywhere would satisfy the
    // relation above with 0 > 0 being false, but 1 > 0 with a trivial fixture
    // would pass while proving little. The sample is wide on purpose.
    expect(r12.degraded.length).toBeGreaterThan(5);

    /**
     * ⛔⛔ **R2000's ONE remaining loss, and finding it is why the fixture was
     * widened.** It used to be zero — with a fixture that had no multi-line
     * text in it. Adding one showed that a BASELINE multi-line text splits at
     * R2000 too (MTEXT has no baseline attachment) **and reported it with R12's
     * sentence**: *"R12 has no MTEXT"*, on an export the drafter had chosen
     * R2000 for. The branch above this one records that defect as fixed; the
     * fix reached the case that can use MTEXT and not the case that cannot.
     *
     * ⚠ So the assertion is no longer "R2000 loses nothing" — that was only
     * true of a fixture with nothing to lose. It is the stronger claim: the one
     * thing R2000 still degrades is a limit of MTEXT itself, and it says so.
     */
    /**
     * ⛔⛔ **EVERY R2000 loss must be a limit of R2000**, and this is the
     * assertion that caught a real defect: a baseline multi-line text splits at
     * R2000 too, and reported it with R12's sentence — *"R12 has no MTEXT"* —
     * on a file the drafter had chosen R2000 for.
     */
    for (const loss of r2000.degraded) {
      expect(loss, "an R2000 export must not blame R12").not.toMatch(/\bR12\b/);
    }
    // ⚠ And it still loses SOMETHING, so the loop above is not vacuous.
    expect(r2000.degraded.length).toBeGreaterThan(0);
    // ⚠ And the same drawing is FEWER entities, because a hatch is one record
    // rather than its pattern lines — which is the difference between exporting
    // a hatch and exporting a picture of one.
    expect(r2000.entityCount).toBeLessThan(r12.entityCount);
  });
});

describe("§13.2 Draft's own round trip, through the wider version", () => {
  /**
   * ⚠⚠ **The question a wider writer has to answer before anything else: can
   * Draft still read its own output?** Widening the export moves five entity
   * kinds onto records the R12 path never produced, and a reader that took the
   * old shapes and not the new ones would lose a drafter's hatches and
   * dimensions through Draft's own writer and reader — which is exactly how
   * ATTDEF broke, with a writer at both ends (§13.2).
   */
  it("reads back every kind it now writes natively", () => {
    let n = 0;
    const back = importDxf(exportDxf(furnished(), "R2000").text, () => `r${++n}`);
    const kinds = new Set(back.entities.map((e) => e.type));
    for (const kind of ["line", "circle", "arc", "polyline", "ellipse", "spline", "hatch", "dimension"]) {
      expect(kinds.has(kind as never), `${kind} did not survive Draft's own round trip`).toBe(true);
    }
  });

  it("⚠ keeps the ellipse EXACT, where R12 handed back a tessellation", () => {
    let n = 0;
    const back = importDxf(exportDxf(furnished(), "R2000").text, () => `r${++n}`);
    const el = back.entities.find((e) => e.type === "ellipse");
    expect(el, "the ellipse came back as something else").toBeDefined();
    // The fixture's ellipse: centre (150,50), major (30,0), ratio 0.5. Exact,
    // because §13.2 records that DXF's form IS Draft's — so nothing is
    // converted and nothing can be lost converting it.
    expect(el!.type === "ellipse" && el!.center.x).toBeCloseTo(150, 6);
    expect(el!.type === "ellipse" && el!.ratio).toBeCloseTo(0.5, 9);

    // And the R12 path does NOT, which is the loss this closes.
    let m = 0;
    const older = importDxf(exportDxf(furnished(), "R12").text, () => `o${++m}`);
    expect(older.entities.some((e) => e.type === "ellipse")).toBe(false);
  });
});
