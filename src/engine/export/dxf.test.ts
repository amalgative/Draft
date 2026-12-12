import { describe, expect, test } from "vitest";
import { exportDxf as exportAny } from "./dxf";
import { parseColor, toAci } from "./dxfColor";
import { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeText,
  type DimensionEntity,
  type HatchEntity,
} from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { makeHatchFields } from "../scene/hatch";
import { makeBlockRefFields } from "../scene/block";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **Pinned to R12, because that is what this file is ABOUT.** `exportDxf`'s
 * default moved to R2000 on 2026-08-30 (spec.md §13.2), and every assertion
 * below describes an R12 output — the POLYLINE a spline becomes, the exploded
 * hatch, the lineweight loss. Letting them follow the default would not have
 * tested the new version; it would have deleted the old one's coverage and
 * called the deletion a pass.
 */
const exportDxf = (drawing: Parameters<typeof exportAny>[0]) => exportAny(drawing, "R12");


/**
 * The output is PARSED back rather than string-matched.
 *
 * DXF is a stream of (code, value) pairs, so a test that greps for "LINE" passes
 * on a file whose LINE has no coordinates. Reading it as pairs is the only way
 * to assert what a receiving program will actually see.
 */
function pairs(text: string): { code: number; value: string }[] {
  // NOT filtered for blank lines: an empty VALUE is legal DXF — the STYLE
  // table's big-font field is one — and dropping it desynchronises every pair
  // after it, which makes the whole file parse as nonsense.
  const lines = text.split(/\r\n/);
  if (lines[lines.length - 1] === "") lines.pop(); // the trailing newline only
  const out: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    out.push({ code: Number(lines[i]), value: lines[i + 1] });
  }
  return out;
}

/** Every entity in the ENTITIES section, as a code→values map. */
function entities(text: string): Map<string, string[]>[] {
  const all = pairs(text);
  const start = all.findIndex((p, i) => p.code === 2 && p.value === "ENTITIES" && all[i - 1]?.value === "SECTION");
  const out: Map<string, string[]>[] = [];
  let current: Map<string, string[]> | null = null;
  for (let i = start + 1; i < all.length; i++) {
    const { code, value } = all[i];
    if (code === 0) {
      if (value === "ENDSEC") break;
      current = new Map([["type", [value]]]);
      out.push(current);
      continue;
    }
    if (!current) continue;
    const key = String(code);
    current.set(key, [...(current.get(key) ?? []), value]);
  }
  return out;
}

const typesIn = (text: string) => entities(text).map((e) => e.get("type")![0]);

describe("the file is structurally a DXF R12", () => {
  test("it declares R12 and closes every section it opens", () => {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    const { text } = exportDxf(d);

    const p = pairs(text);
    expect(p.some((x) => x.code === 1 && x.value === "AC1009")).toBe(true);

    const sections = p.filter((x) => x.code === 0 && x.value === "SECTION").length;
    const ends = p.filter((x) => x.code === 0 && x.value === "ENDSEC").length;
    expect(sections).toBe(ends);
    expect(p[p.length - 1]).toEqual({ code: 0, value: "EOF" });
  });

  test("every line ends CRLF, which older readers require", () => {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    const { text } = exportDxf(d);
    expect(text.includes("\r\n")).toBe(true);
    expect(text.split("\n").every((l) => l === "" || l.endsWith("\r"))).toBe(true);
  });

  test("numbers never use exponent notation", () => {
    // Several R12 readers parse `1e-7` as zero, which silently moves geometry to
    // the origin — the kind of corruption that is only noticed much later.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(1e-7, 0), pt(1234567.5, 0.0000001), d.activeLayer));
    const { text } = exportDxf(d);
    expect(text).not.toMatch(/\de[+-]?\d/i);
  });

  test("the header carries the drawing's extents", () => {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(-5, -5), pt(25, 15), d.activeLayer));
    const p = pairs(exportDxf(d).text);
    const extMax = p.findIndex((x) => x.code === 9 && x.value === "$EXTMAX");
    expect(Number(p[extMax + 1].value)).toBeCloseTo(25);
    expect(Number(p[extMax + 2].value)).toBeCloseTo(15);
  });
});

describe("geometry maps onto R12's own entities", () => {
  function withGeometry() {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 5), d.activeLayer));
    d.add(makeCircle(d.nextId(), pt(20, 20), 7, d.activeLayer));
    d.add(
      makeArc(
        d.nextId(),
        { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI / 2 },
        d.activeLayer,
      ),
    );
    d.add(
      makePolyline(
        d.nextId(),
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0.5 },
          { x: 10, y: 10, bulge: 0 },
        ],
        true,
        d.activeLayer,
      ),
    );
    return d;
  }

  test("each primitive becomes its R12 counterpart", () => {
    const types = typesIn(exportDxf(withGeometry()).text);
    expect(types).toContain("LINE");
    expect(types).toContain("CIRCLE");
    expect(types).toContain("ARC");
    expect(types).toContain("POLYLINE");
  });

  test("a line carries BOTH its endpoints", () => {
    // The assertion a grep for "LINE" cannot make.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(1, 2), pt(3, 4), d.activeLayer));
    const line = entities(exportDxf(d).text).find((e) => e.get("type")![0] === "LINE")!;
    expect(Number(line.get("10")![0])).toBeCloseTo(1);
    expect(Number(line.get("20")![0])).toBeCloseTo(2);
    expect(Number(line.get("11")![0])).toBeCloseTo(3);
    expect(Number(line.get("21")![0])).toBeCloseTo(4);
  });

  test("arc angles are in DEGREES, CCW from start to end", () => {
    // Radians would come out as a 57× wrong arc — plausible-looking and wrong.
    const d = new Drawing("d1", "D");
    d.add(
      makeArc(
        d.nextId(),
        { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI / 2 },
        d.activeLayer,
      ),
    );
    const arc = entities(exportDxf(d).text).find((e) => e.get("type")![0] === "ARC")!;
    expect(Number(arc.get("50")![0])).toBeCloseTo(0);
    expect(Number(arc.get("51")![0])).toBeCloseTo(90);
  });

  test("a polyline writes VERTEX entities and a SEQEND, with bulges intact", () => {
    // R12 has no LWPOLYLINE. A reader that finds a POLYLINE without its SEQEND
    // treats the rest of the file as part of it.
    const types = typesIn(exportDxf(withGeometry()).text);
    expect(types.filter((t) => t === "VERTEX")).toHaveLength(3);
    expect(types).toContain("SEQEND");

    const text = exportDxf(withGeometry()).text;
    const verts = entities(text).filter((e) => e.get("type")![0] === "VERTEX");
    expect(verts.some((v) => Number(v.get("42")?.[0] ?? 0) === 0.5)).toBe(true);
  });

  test("an ellipse degrades to a POLYLINE, and says so", () => {
    // R12 has NO ellipse entity — it arrived with R2000. So the curve goes out
    // faceted, and the loss is reported rather than left for a drafter to find
    // on the round trip.
    const d = new Drawing("d1", "D");
    d.add(makeEllipse(d.nextId(), { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0"));
    const { text, report } = exportDxf(d);
    const types = typesIn(text);
    expect(types).toContain("POLYLINE");
    expect(types).toContain("SEQEND");
    expect(types).not.toContain("ELLIPSE");
    expect(report.degraded.some((m) => /ellipse/i.test(m))).toBe(true);

    // Closed, and WITHOUT the repeated first vertex — the closed flag draws
    // that span itself, so emitting the repeat puts a zero-length segment on
    // every reader's screen.
    const poly = entities(text).find((e) => e.get("type")![0] === "POLYLINE")!;
    expect(Number(poly.get("70")![0]) & 1).toBe(1);
    const verts = entities(text).filter((e) => e.get("type")![0] === "VERTEX");
    const first = verts[0];
    const last = verts[verts.length - 1];
    expect(Number(first.get("10")![0])).toBeCloseTo(10);
    expect(Number(last.get("10")![0])).not.toBeCloseTo(10);
    // And the facets really trace the ellipse rather than its bounding box.
    for (const v of verts) {
      const x = Number(v.get("10")![0]);
      const y = Number(v.get("20")![0]);
      expect(Math.abs((x * x) / 100 + (y * y) / 25 - 1)).toBeLessThan(1e-6);
    }
  });

  test("an elliptical ARC is written OPEN, with its ends kept", () => {
    const d = new Drawing("d1", "D");
    d.add(
      makeEllipse(
        d.nextId(),
        { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI / 2 },
        "0",
      ),
    );
    const { text } = exportDxf(d);
    const poly = entities(text).find((e) => e.get("type")![0] === "POLYLINE")!;
    expect(Number(poly.get("70")![0]) & 1).toBe(0);
    const verts = entities(text).filter((e) => e.get("type")![0] === "VERTEX");
    expect(Number(verts[0].get("10")![0])).toBeCloseTo(10);
    expect(Number(verts[0].get("20")![0])).toBeCloseTo(0);
    expect(Number(verts[verts.length - 1].get("10")![0])).toBeCloseTo(0);
    expect(Number(verts[verts.length - 1].get("20")![0])).toBeCloseTo(5);
  });

  test("a drawing with no ellipse says nothing about them", () => {
    // The rule this whole report follows: a warning that fires on every export
    // is one a drafter learns to ignore.
    expect(
      exportDxf(withGeometry()).report.degraded.some((m) => /ellipse/i.test(m)),
    ).toBe(false);
  });

  test("a closed polyline says so", () => {
    const poly = entities(exportDxf(withGeometry()).text).find(
      (e) => e.get("type")![0] === "POLYLINE",
    )!;
    expect(Number(poly.get("70")![0]) & 1).toBe(1);
  });

  test("a block reference becomes an INSERT naming its definition", () => {
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "DOOR",
      name: "DOOR",
      basePoint: pt(0, 0),
      entities: [makeLine("k", pt(0, 0), pt(3, 0), "0")],
    });
    d.add({
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("DOOR", pt(10, 10), { scale: 2, rotation: Math.PI / 2 }),
    });
    const { text } = exportDxf(d);

    const insert = entities(text).find((e) => e.get("type")![0] === "INSERT")!;
    expect(insert.get("2")![0]).toBe("DOOR");
    expect(Number(insert.get("41")![0])).toBeCloseTo(2);
    expect(Number(insert.get("50")![0])).toBeCloseTo(90);

    // And the definition itself is in the BLOCKS section, or the INSERT is a
    // dangling reference that draws nothing.
    expect(text).toContain("BLOCKS");
    expect(text).toMatch(/\r\n0\r\nBLOCK\r\n/);
  });
});

describe("a reference's attributes (§7.4) reach the file", () => {
  /** A tag block and one reference of it, with a per-instance value. */
  function tagged(opts: { attMode?: "constant"; attInvisible?: boolean } = {}) {
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "TAG",
      name: "TAG",
      basePoint: pt(0, 0),
      entities: [makeText("t", pt(1, 1), "101", 2.5, "0", { tag: "ROOM", ...opts })],
    });
    d.add({
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("TAG", pt(5, 5), { attributes: { ROOM: "204" } }),
    });
    return exportDxf(d);
  }

  test("the definition's placeholder is an ATTDEF carrying its tag", () => {
    // ⚠ It went out as a TEXT: the tag, the prompt and the fact that it was a
    // FIELD were all dropped, so the definition arrived in the receiving program
    // as a caption reading its own default. R12 has had ATTDEF since the format
    // existed, so there was nothing to trade away.
    const { text } = tagged();
    const all = pairs(text);
    const at = all.findIndex((p) => p.code === 0 && p.value === "ATTDEF");
    expect(at).toBeGreaterThan(-1);
    const rec = all.slice(at + 1, at + 20);
    expect(rec.find((p) => p.code === 2)?.value).toBe("ROOM");
    expect(rec.find((p) => p.code === 1)?.value).toBe("101"); // the default
  });

  test("the reference's VALUE is an ATTRIB, announced by 66 and closed by SEQEND", () => {
    // ⚠⚠ The defect this suite was written for. `ATTEXT` could build a schedule
    // from a drawing whose DXF said nothing about a single value in it, and no
    // degradation note was written either — §13.2's rule is exploded or reported
    // and this was NEITHER, because nobody had decided the loss. It simply was
    // not written.
    const { text } = tagged();
    const ents = entities(text);
    const insert = ents.find((e) => e.get("type")![0] === "INSERT")!;
    expect(insert.get("66")).toEqual(["1"]);

    const attrib = ents.find((e) => e.get("type")![0] === "ATTRIB")!;
    expect(attrib.get("2")).toEqual(["ROOM"]);
    expect(attrib.get("1")).toEqual(["204"]);
    // The run must be closed, or every entity after it reads as part of it.
    expect(ents.map((e) => e.get("type")![0])).toContain("SEQEND");
  });

  test("the ATTRIB lands where the reference puts it, not where the definition does", () => {
    // The placeholder sits at (1,1) in the definition and the reference is at
    // (5,5), so a receiving program that draws the ATTRIB where the file says
    // must put it at (6,6). Reading it from the definition would stack every
    // room number in a drawing on top of each other at the origin.
    const { text } = tagged();
    const attrib = entities(text).find((e) => e.get("type")![0] === "ATTRIB")!;
    expect(Number(attrib.get("10")![0])).toBeCloseTo(6);
    expect(Number(attrib.get("20")![0])).toBeCloseTo(6);
  });

  test("an INVISIBLE attribute is written with the flag, not dropped", () => {
    // §7.4's invisible mode is about DISPLAY, and the walk that answers "what is
    // drawn" correctly returns nothing for one. The file is not that question: an
    // invisible room number is still data, `ATTEXT` still extracts it, and R12
    // says invisible with a flag — so it goes out and says so.
    const { text } = tagged({ attInvisible: true });
    const attrib = entities(text).find((e) => e.get("type")![0] === "ATTRIB")!;
    expect(attrib.get("1")).toEqual(["204"]);
    expect(Number(attrib.get("70")![0]) & 1).toBe(1);
  });

  test("a CONSTANT attribute writes the definition's value, not the reference's", () => {
    // Constant means constant in the DRAWING (§7.4) — a stored value that
    // disagrees is not the answer, and the rule that decides this is the one the
    // draw walk and EXPLODE already share.
    const { text } = tagged({ attMode: "constant" });
    const attrib = entities(text).find((e) => e.get("type")![0] === "ATTRIB")!;
    expect(attrib.get("1")).toEqual(["101"]);
    expect(Number(attrib.get("70")![0]) & 2).toBe(2);
  });

  test("a reference to a definition with no attributes writes no 66 and no SEQEND", () => {
    // The vacuity guard for the four above: a writer that emitted the flag
    // unconditionally would pass every one of them and hand a reader an empty
    // ATTRIB run to look for.
    const d = new Drawing("d1", "D");
    d.setBlock({ id: "B", name: "B", basePoint: pt(0, 0), entities: [makeLine("l", pt(0, 0), pt(1, 0), "0")] });
    d.add({
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("B", pt(5, 5)),
    });
    const ents = entities(exportDxf(d).text);
    expect(ents.find((e) => e.get("type")![0] === "INSERT")!.get("66")).toBeUndefined();
    expect(ents.map((e) => e.get("type")![0])).not.toContain("SEQEND");
  });
});

describe("lossy degradation is reported, never silent (§13.2)", () => {
  test("a hatch explodes into its pattern lines, with a warning", () => {
    const d = new Drawing("d1", "D");
    const hatch: HatchEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [[pt(0, 0), pt(20, 0), pt(20, 20), pt(0, 20)]], {
        patternName: "ANSI31",
      }),
    };
    d.add(hatch);
    const { text, report } = exportDxf(d);

    expect(typesIn(text).filter((t) => t === "LINE").length).toBeGreaterThan(3);
    expect(report.degraded.some((m) => /HATCH/i.test(m))).toBe(true);
  });

  test("a dimension explodes into lines, a solid and text, with a warning", () => {
    const d = new Drawing("d1", "D");
    const line = makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer);
    d.add(line);
    const dim: DimensionEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 10), { measurement: 100 }),
    };
    d.add(dim);
    const { text, report } = exportDxf(d);

    const types = typesIn(text);
    expect(types).toContain("SOLID"); // the arrowheads
    expect(types).toContain("TEXT"); // the measurement
    expect(report.degraded.some((m) => /associativity/i.test(m))).toBe(true);
  });

  test("a multi-line text becomes several TEXT entities, with a warning", () => {
    // R12 has no MTEXT, and a newline inside a TEXT's group 1 is not readable.
    const d = new Drawing("d1", "D");
    d.add(makeText(d.nextId(), pt(0, 0), "LEVEL 2\nROOM 101", 2, d.activeLayer));
    const { text, report } = exportDxf(d);

    expect(typesIn(text).filter((t) => t === "TEXT")).toHaveLength(2);
    expect(report.degraded.some((m) => /MTEXT/i.test(m))).toBe(true);
    // And neither of them contains a raw newline.
    expect(text.split(/\r\n/).some((l) => l.includes("\n"))).toBe(false);
  });

  test("layouts are reported as not exported", () => {
    const d = new Drawing("d1", "D");
    d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.layouts()[0].space.put(makeLine("s1", pt(0, 0), pt(1, 0), "0"));
    expect(exportDxf(d).report.degraded.some((m) => /layout/i.test(m))).toBe(true);
  });

  /**
   * ⚠⚠ **A report that fires on every export is one a drafter stops reading**,
   * which costs them the reports that matter. The lineweight row below already
   * says so and is gated on there being something to lose; this one was gated on
   * a sheet EXISTING.
   *
   * ⛔ And every drawing has one. `createDrawing()` adds "Sheet 1" before the
   * drafter touches anything, so the loss report fired on essentially every DXF
   * Draft has ever written, reporting the loss of nothing. The guard that was
   * meant to catch exactly this could not see it, because it builds a bare
   * `new Drawing(…)` rather than the thing a drafter actually holds.
   */
  test("⚠ an EMPTY sheet is not a loss, and is not reported", () => {
    const d = new Drawing("d1", "D");
    d.add(makeLine("m1", pt(0, 0), pt(10, 0), "0"));
    d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    expect(exportDxf(d).report.degraded.some((m) => /layout/i.test(m))).toBe(false);
  });

  /**
   * ⛔⛔ **THE ACTIVE SPACE DECIDED WHAT THE LTYPE TABLE CONTAINED.**
   *
   * The entity loop walks `drawing.modelSpace()`, but the linetype table and the
   * lineweight report were both gathered from `drawing.all()` — which is
   * `this.current.all()`, the space whose TAB IS OPEN. Exporting while looking at
   * a sheet therefore wrote a file whose LTYPE table omitted every linetype only
   * model-space entities used, and suppressed the lineweight report entirely.
   *
   * ⚠⚠ **The entity still names its linetype**, so the file is not merely
   * incomplete — it names a linetype it never defines. `dxf.ts` says two lines
   * above the defect that such a file is *"rejected outright by some readers —
   * the whole file fails to open, not just that layer"*, and readers that do
   * recover silently draw the line CONTINUOUS. Confirmed with `ezdxf`: a HIDDEN
   * line exported from a sheet tab arrives CONTINUOUS, with a FIX note.
   *
   * ⚠ This is §13.2's *arrived intact and wrong*, and it is reached by the
   * ordinary act of exporting while a sheet tab happens to be open.
   *
   * ⚠⚠ Written as an INVARIANT rather than as a golden string: the two exports
   * must AGREE. Neither side is a fixture anybody hand-wrote, and neither side is
   * Draft's own importer — so this cannot pass by Draft agreeing with itself,
   * and it keeps biting if the writer changes for unrelated reasons.
   */
  test("⛔⛔ exporting from a SHEET writes the same file as exporting from the model", () => {
    const d = new Drawing("d1", "D");
    d.add({
      ...makeLine("m1", pt(0, 0), pt(10, 0), "0"),
      linetype: "HIDDEN",
      lineweight: 1.4,
    });
    const sheet = d.addLayout("S", PAPER_SIZES["ARCH-D"].size);

    const fromModel = exportDxf(d);
    expect(d.setActiveSpace(sheet.id)).toBe(true);
    const fromSheet = exportDxf(d);

    // The bytes, and the sentences said about them.
    expect(fromSheet.text).toBe(fromModel.text);
    expect(fromSheet.report.degraded).toEqual(fromModel.report.degraded);
  });

  /** ⚠ The half above that is easiest to read wrongly: HIDDEN must be DEFINED. */
  test("⛔ a linetype used in the model is in the LTYPE table, whichever tab is open", () => {
    const d = new Drawing("d1", "D");
    d.add({ ...makeLine("m1", pt(0, 0), pt(10, 0), "0"), linetype: "HIDDEN" });
    const sheet = d.addLayout("S", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(sheet.id);

    const { text } = exportDxf(d);
    // The LTYPE table section, not the entity's own group 6.
    const tables = text.slice(0, text.indexOf("ENTITIES"));
    expect(tables).toContain("HIDDEN");
  });

  test("reports LINEWEIGHT as lost, because R12 has no group for it", () => {
    // Newly worth reporting: the Properties palette made per-entity lineweight
    // settable, and an override that vanishes on export without a word is the
    // kind of silent loss every other degradation here exists to prevent.
    const d = new Drawing("d1", "D");
    const line = makeLine("a", pt(0, 0), pt(10, 0), "0");
    d.add({ ...line, lineweight: 1.4 });
    expect(exportDxf(d).report.degraded.some((m) => /lineweight/i.test(m))).toBe(true);
  });

  test("reports a LAYER's lineweight too, not only an entity's", () => {
    const d = new Drawing("d1", "D");
    d.updateLayer("0", { lineweight: 2 });
    expect(exportDxf(d).report.degraded.some((m) => /lineweight/i.test(m))).toBe(true);
  });

  test("says NOTHING about lineweight when none was ever set", () => {
    // The gate that keeps the warning meaningful: a drawing at the default loses
    // nothing, since a reader defaulting produces the same plot.
    const d = new Drawing("d1", "D");
    d.add(makeLine("a", pt(0, 0), pt(10, 0), "0"));
    expect(exportDxf(d).report.degraded.some((m) => /lineweight/i.test(m))).toBe(false);
  });

  test("a clean drawing reports NOTHING degraded", () => {
    // The warning has to mean something. If it fires on every export, a drafter
    // learns to ignore it and misses the one that mattered.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    d.add(makeCircle(d.nextId(), pt(5, 5), 2, d.activeLayer));
    expect(exportDxf(d).report.degraded).toEqual([]);
  });
});

describe("tables", () => {
  test("layers are written, and a linetype they name is DEFINED first", () => {
    // A LAYER entry naming an undefined linetype is rejected outright by some
    // readers — the whole file fails to open, not just that layer.
    const d = new Drawing("d1", "D");
    d.addLayer({
      id: "WALLS",
      name: "WALLS",
      color: "#ff0000",
      lineweight: 0.5,
      linetype: "Dashed",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    const { text } = exportDxf(d);

    const ltypeAt = text.indexOf("LTYPE");
    const layerAt = text.indexOf("\r\n2\r\nLAYER\r\n");
    expect(ltypeAt).toBeGreaterThan(-1);
    expect(ltypeAt).toBeLessThan(layerAt);
    expect(text).toContain("DASHED");
    expect(text).toContain("WALLS");
  });

  test("an ENTITY's own linetype is defined too, and spelled the same way", () => {
    // ⚠ The rule above, applied to the OTHER place that names a linetype. §7.2
    // lets an object override its layer's, and that name went out as group 6
    // against a table built from the LAYERS alone — so a line set to Hidden on a
    // continuous layer wrote `6 Hidden` into a file defining CONTINUOUS only,
    // which is the exact condition the test above exists to prevent.
    //
    // Both halves are asserted because either alone passes while the file is
    // broken: a definition nothing references, or a reference to a name spelled
    // differently, are each useless in their own way.
    const d = new Drawing("d1", "D");
    d.add({ ...makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer), linetype: "Hidden" });
    const { text } = exportDxf(d);

    const defined = pairs(text)
      .filter((p, i, all) => p.code === 2 && all[i - 1]?.value === "LTYPE")
      .map((p) => p.value);
    expect(defined).toContain("HIDDEN");
    expect(entities(text)[0].get("6")).toEqual(["HIDDEN"]);
  });

  test("a linetype used only inside a BLOCK definition is defined as well", () => {
    // An INSERT draws its definition's entities, so a name they use is a name
    // the file uses — and the definition's entities are not in `all()`.
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [{ ...makeLine("c", pt(0, 0), pt(1, 0), "0"), linetype: "Center" }],
    });
    const { text } = exportDxf(d);
    const defined = pairs(text)
      .filter((p, i, all) => p.code === 2 && all[i - 1]?.value === "LTYPE")
      .map((p) => p.value);
    expect(defined).toContain("CENTER");
  });

  test("a layer that is OFF is written as a negative colour index", () => {
    // R12's only way of saying it. A reader given a positive index shows the
    // layer, and geometry the drafter had hidden reappears.
    const d = new Drawing("d1", "D");
    d.addLayer({
      id: "HIDDEN",
      name: "HIDDEN",
      color: "#ff0000",
      lineweight: 0.25,
      linetype: "Continuous",
      on: false,
      frozen: false,
      locked: false,
      plot: true,
    });
    const { text } = exportDxf(d);
    expect(text).toMatch(/\r\n62\r\n-\d+\r\n/);
  });
});

describe("colour mapping", () => {
  test("the standard drafting colours map to their exact ACI index", () => {
    // Getting "red" back as index 12 rather than 1 looks like a bug to whoever
    // opens the file, even though it is a close match.
    expect(toAci("#ff0000")).toBe(1);
    expect(toAci("#ffff00")).toBe(2);
    expect(toAci("#00ff00")).toBe(3);
    expect(toAci("#00ffff")).toBe(4);
    expect(toAci("#0000ff")).toBe(5);
    expect(toAci("#ff00ff")).toBe(6);
    expect(toAci("#ffffff")).toBe(7);
  });

  test("near-black is the default pen, not a dark grey", () => {
    // Index 7 flips with the background, which is what a drafter means by
    // "black" on a dark screen and "white" on paper.
    expect(toAci("#000000")).toBe(7);
    expect(toAci("#101010")).toBe(7);
  });

  test("an unparseable colour still exports visibly", () => {
    // A dropped or invisible entity is far harder to notice than a wrong shade.
    expect(toAci("rgba(1,2,3,0.5)")).toBe(7);
    expect(toAci("")).toBe(7);
  });

  test("named colours and short hex both parse", () => {
    expect(parseColor("red")).toEqual([255, 0, 0]);
    expect(parseColor("#f00")).toEqual([255, 0, 0]);
    expect(parseColor("nonsense")).toBeNull();
  });
});
