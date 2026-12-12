import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity, type EntityId } from "../scene/entity";
import { makeLayer } from "../scene/layer";

/**
 * ⚠⚠ **TWO LOSSES THAT R2000 DID NOT REQUIRE, AND WERE TAKEN ANYWAY.**
 *
 * The exporter has twenty version-gated decisions. **Two more were not gated at
 * all**: a multi-line text was split into single-line `TEXT` records, and an
 * `XLINE`/`RAY` was dropped — both on every version, and both reported with a
 * message naming **R12**, which the drafter had not chosen.
 *
 * ⚠ Found by round-tripping the real drawings through the exporter and back:
 * `basement_v1.dxf` went out as R2000 and came back with **8 texts as 10**, and
 * its construction lines gone, with the report blaming a format that was not
 * being written.
 *
 * ## ⚠ Why these are export tests rather than round-trip tests
 *
 * A round trip compares Draft's writer to Draft's reader and **cannot see a
 * field the writer never emitted** — both sides agree because neither has it.
 * So every assertion here reads the ORIGINAL entity, and the records themselves
 * were checked against `ezdxf` while the change was made: it reports
 * `MTEXT attachment=8` with `plain_text()` returning the three lines, and
 * `XLINE`/`RAY` with the right start point and unit vector.
 */

let counter = 0;
const nextId = () => `t${++counter}` as EntityId;

/**
 * ⚠ The unit is DECLARED — `$INSUNITS` has been the drawing's own since
 * 2026-09-19, and an export that names none reports that it is unitless. These
 * fixtures assert an EMPTY report, so leaving the unit off would make the
 * assertions below about the unit rather than about the records they name.
 * Millimetres because it is not the writer's default arm (`unitless`) and not
 * the settings default (`inches`), so a constant on either side still fails.
 */
const roundTrip = (entities: Entity[], version: "R12" | "R2000") => {
  const drawing = new Drawing("d", "Export");
  drawing.addMany(entities);
  const out = exportDxf(drawing, version, "millimeters");
  let n = 0;
  return { out, back: importDxf(out.text, () => `r${++n}` as EntityId) };
};

const NOTE = "line one\nline two\nline three";

describe("⚠⚠ multi-line text is an MTEXT where the format has one", () => {
  for (const vAlign of ["bottom", "top", "middle"] as const) {
    it(`⚠ ${vAlign}-aligned text stays ONE entity at R2000`, () => {
      /**
       * ⚠ These three map EXACTLY onto MTEXT's attachment point, against
       * `textRenderer.ts`'s own arithmetic. **Measured before choosing: every
       * multi-line text in both real drawings is `bottom`** — 3 of 3 and 7
       * of 7 — so the exact cases are the ones that occur.
       */
      const text = makeText(nextId(), { x: 5, y: 7 }, NOTE, 2.5, "0", {
        vAlign,
        hAlign: "center",
        rotation: 0.3,
      });
      const { out, back } = roundTrip([text], "R2000");
      const got = back.entities.filter((e) => e.type === "text");
      expect(got, "the note was split on a format that carries it whole").toHaveLength(1);
      expect(out.text, "no MTEXT record was written").toContain("MTEXT");
      expect(out.report.degraded, "a loss was reported that did not happen").toEqual([]);

      const only = got[0] as ReturnType<typeof makeText>;
      expect(only.content).toBe(NOTE);
      expect([only.at.x, only.at.y], "the attachment point moved").toEqual([5, 7]);
      expect([only.vAlign, only.hAlign]).toEqual([vAlign, "center"]);
      expect(only.height).toBe(2.5);
      expect(only.rotation).toBeCloseTo(0.3, 9);
    });

    it(`⚠ and at R12 it still splits, and still says so — ${vAlign}`, () => {
      // The control: the old behaviour is correct for R12 and must survive.
      const text = makeText(nextId(), { x: 5, y: 7 }, NOTE, 2.5, "0", { vAlign, hAlign: "center" });
      const { out, back } = roundTrip([text], "R12");
      expect(back.entities.filter((e) => e.type === "text")).toHaveLength(3);
      expect(out.report.degraded.some((d) => /MTEXT/.test(d)), "the split went unreported").toBe(true);
    });
  }

  it("⚠⚠ `baseline` still splits, because MTEXT cannot express it", () => {
    /**
     * MTEXT attaches by the text BLOCK's top, middle or bottom. Draft's
     * `baseline` anchors the FIRST LINE'S BASELINE, which sits inside the top
     * line at a distance no group code carries. **Writing it as Top would put
     * every baseline-anchored note about a line-height out**, and a note in the
     * wrong place is worse than one in separate pieces.
     *
     * ⚠ Neither of the real drawings contains a baseline-aligned multi-line text.
     */
    const text = makeText(nextId(), { x: 0, y: 0 }, NOTE, 1, "0", { vAlign: "baseline" });
    const { out, back } = roundTrip([text], "R2000");
    expect(back.entities.filter((e) => e.type === "text")).toHaveLength(3);
    expect(out.report.degraded.some((d) => /MTEXT/.test(d)), "it split without saying so").toBe(true);
  });

  it("⚠⚠ braces and backslashes survive — they are MTEXT's own control characters", () => {
    /**
     * `{`, `}` and `\` mean something to MTEXT, so they are escaped on the way
     * out. ⚠ **The importer stripped braces unconditionally and had never seen a
     * correctly escaped MTEXT**, because nothing in this project wrote one: a
     * note reading `a{b}c\d` round-tripped to `a\b\c\\d` the first time this
     * export ran.
     */
    const awkward = "a{b}c\\d\nsecond {line}";
    const text = makeText(nextId(), { x: 0, y: 0 }, awkward, 1, "0", { vAlign: "bottom" });
    const { back } = roundTrip([text], "R2000");
    const got = back.entities.filter((e) => e.type === "text");
    expect(got).toHaveLength(1);
    expect((got[0] as ReturnType<typeof makeText>).content).toBe(awkward);
  });

  it("⚠ a SINGLE-line text is still a TEXT — MTEXT is not used for everything", () => {
    // The control for the whole family: nothing above should have changed the
    // ordinary case, which is most of every drawing.
    const text = makeText(nextId(), { x: 1, y: 2 }, "A-101", 2, "0", { vAlign: "bottom" });
    const { out, back } = roundTrip([text], "R2000");
    expect(out.text, "a one-line label became an MTEXT").not.toContain("MTEXT");
    expect(back.entities.filter((e) => e.type === "text")).toHaveLength(1);
  });
});

describe("⚠⚠ construction lines survive R2000 — XLINE and RAY arrived with R13", () => {
  const construction = (ray: boolean): Entity =>
    ({
      id: nextId(),
      type: "xline",
      at: { x: 3, y: 4 },
      dir: { x: 0.6, y: 0.8 },
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...(ray ? { ray: true as const } : {}),
    }) as unknown as Entity;

  it("⚠⚠ both arrive back, and the ray flag with them", () => {
    const { out, back } = roundTrip([construction(false), construction(true)], "R2000");
    const got = back.entities.filter((e) => e.type === "xline") as unknown as {
      at: { x: number; y: number };
      dir: { x: number; y: number };
      ray?: boolean;
    }[];
    expect(got, "construction lines were dropped on a format that has them").toHaveLength(2);
    expect(got.map((e) => e.ray ?? false), "XLINE and RAY are different records").toEqual([false, true]);
    for (const e of got) {
      expect([e.at.x, e.at.y]).toEqual([3, 4]);
      expect(e.dir.x).toBeCloseTo(0.6, 9);
      expect(e.dir.y).toBeCloseTo(0.8, 9);
    }
    expect(out.report.degraded, "a loss was reported that did not happen").toEqual([]);
  });

  it("⚠ and at R12 they are still dropped, and still reported", () => {
    /**
     * The control. R12 genuinely has neither, and there is no finite stand-in —
     * clipping one to the extents would hand the receiving program an ordinary
     * LINE where a construction line was, which is geometry appearing from
     * nothing.
     */
    const { out, back } = roundTrip([construction(false), construction(true)], "R12");
    expect(back.entities.filter((e) => e.type === "xline")).toHaveLength(0);
    expect(out.report.degraded.some((d) => /XLINE/.test(d)), "they vanished silently").toBe(true);
  });
});

describe("⚠⚠ R12's colour loss is reported, and only when a colour actually shifts", () => {
  const drawingWith = (color: string) => {
    const drawing = new Drawing("c", "Colour");
    const layer = makeLayer("L");
    (layer as unknown as { color: string }).color = color;
    drawing.addLayer(layer);
    drawing.addMany([
      { ...makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 1 }, "L"), color } as Entity,
    ]);
    return drawing;
  };
  const fired = (color: string, version: "R12" | "R2000") =>
    exportDxf(drawingWith(color), version).report.degraded.some((d) => /palette/i.test(d));

  it("⚠⚠ a colour that SHIFTS is reported at R12", () => {
    // `#123456` maps to the nearest index Draft carries, which is near-black —
    // a dark navy reaching a consultant as black, previously in silence while
    // the smaller lineweight loss was reported.
    expect(fired("#123456", "R12")).toBe(true);
  });

  it("⚠ a colour that lands EXACTLY is not reported — §13.2's rule against a warning nobody can act on", () => {
    // A drawing of primary colours loses nothing, and telling its drafter
    // otherwise teaches them to ignore the line that matters.
    expect(fired("#ff0000", "R12")).toBe(false);
  });

  it("⚠⚠ `ByBackground` is a SENTINEL, not a colour — layer 0 carries it in every drawing", () => {
    /**
     * The check tests what `parseColor` can read rather than a list of names.
     * A check that excluded only `ByLayer` and `ByBlock` would have put this
     * note on **every R12 export ever made**, because every drawing has a
     * layer 0 and layer 0's colour is `ByBackground`.
     */
    const drawing = new Drawing("c", "Colour");
    drawing.addMany([makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 1 }, "0")]);
    expect(exportDxf(drawing, "R12").report.degraded).toEqual([]);
  });

  it("⚠ and R2000 never reports it, because R2000 carries every colour exactly", () => {
    expect(fired("#123456", "R2000")).toBe(false);
    expect(fired("#ff0000", "R2000")).toBe(false);
  });
});
