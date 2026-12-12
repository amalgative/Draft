import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { PAPER_SIZES } from "../engine/scene/layout";
import { describeDropped, deserialize, serialize, type DroppedRows } from "./amdr";
import { WORLD_UCS } from "../engine/scene/ucs";

/**
 * §13.1's forward-compatibility rule, applied ROW BY ROW.
 *
 * Every test here corrupts ONE row of a file that is otherwise good, and asserts
 * that the drawing still opens with everything else intact. The failure they
 * exist to prevent is not subtle: an optional zod array fails the WHOLE parse
 * when one element is wrong, so a single named view written by a newer build
 * used to refuse a week's work.
 */

/** A drawing with a bit of everything the reader has to be lenient about. */
function furnished(): Drawing {
  const d = new Drawing("d1", "Drawing1");
  d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 10, y: 0 }, d.activeLayer));
  d.add(makeLine(d.nextId(), { x: 0, y: 5 }, { x: 10, y: 5 }, d.activeLayer));

  const sheet = d.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
  d.setActiveSpace(sheet.id);
  d.add(makeLine(d.nextId(), { x: 1, y: 1 }, { x: 2, y: 2 }, d.activeLayer));
  d.addLayout("Sheet 2", PAPER_SIZES.ISO_A4.size);
  d.setActiveSpace("model");

  d.views.save({
    name: "Overall",
    target: { x: 0, y: 0, z: 0 },
    halfHeight: 50,
    azimuth: 0.5,
    elevation: 0.6,
    visualStyle: "wireframe",
    ucs: WORLD_UCS,
    space: "model",
  });
  d.views.save({
    name: "Detail",
    target: { x: 1, y: 2, z: 3 },
    halfHeight: 5,
    azimuth: 0.1,
    elevation: 0.2,
    visualStyle: "shaded",
    ucs: WORLD_UCS,
    space: "model",
  });
  d.ucs.set({ ...WORLD_UCS, name: null, angle: 0.3 });
  d.ucs.save("Bench");
  d.setPlotStyleTables([
    { name: "mono", styles: [{ name: "Black", color: "#000000" }] },
    { name: "grey", styles: [{ name: "Grey", screening: 50 }] },
  ]);
  return d;
}

/** Serialize, break one row, and read it back. */
function afterBreaking(edit: (dto: Record<string, any>) => void) {
  const dto = JSON.parse(JSON.stringify(serialize(furnished()))) as Record<string, any>;
  edit(dto);
  return deserialize(dto, "d2");
}

const NONE: DroppedRows = {
  // Four of these arrived when the lenient SWEEP became a gate and found that
  // `layers`, `textStyles`, `dimStyles` and a table's own `styles` were still
  // strict — the layer one refusing the whole drawing over a single bad row.
  layers: 0,
  textStyles: 0,
  patterns: 0,
  dimStyles: 0,
  tableStyles: 0,
  plotStyles: 0,
  views: 0,
  layouts: 0,
  plotStyleTables: 0,
  pageSetups: 0,
  namedUcs: 0,
  materials: 0,
  // ⚠ Eleven more arrived when the sweep was asked the ARRAY-level question
  // the row-level one had never covered: each of these tables was present-
  // and-malformed fatal while absent was fine.
  tables: {
    textStyles: false,
    patterns: false,
    dimStyles: false,
    tableStyles: false,
    blocks: false,
    imageDefs: false,
    materials: false,
    nodes: false,
    wires: false,
    layouts: false,
    plotStyleTables: false,
    pageSetups: false,
    views: false,
  },
  ucs: false,
  workspace: false,
  // The `.amsys` record's losses — nothing, in a drawing that has no record.
  system: {
    record: false,
    meta: 0,
    host: false,
    rows: {
      parameters: 0,
      reference_planes: 0,
      reference_lines: 0,
      dimensions: 0,
      nested: 0,
      representations: 0,
    },
    tables: [],
  },
};

describe("a good file loses nothing", () => {
  it("reports no drops and no skips", () => {
    const { skipped, dropped, drawing } = deserialize(serialize(furnished()), "d2");
    expect(skipped).toBe(0);
    expect(dropped).toEqual(NONE);
    expect(drawing.views.list()).toHaveLength(2);
    expect(drawing.layouts()).toHaveLength(2);
    expect(describeDropped(dropped)).toBeNull();
  });
});

describe("one malformed row costs that row", () => {
  it("keeps the OTHER named view when one is unreadable", () => {
    // Broken BY NAME rather than by index: the stored order is the view table's,
    // not the order they were saved in, so an index would be asserting against
    // whichever one the table happened to put first.
    const { drawing, dropped } = afterBreaking((dto) => {
      dto.views.find((v: { name: string }) => v.name === "Overall").azimuth = "north-ish";
    });
    expect(dropped.views).toBe(1);
    expect(drawing.views.list().map((v) => v.name)).toEqual(["Detail"]);
  });

  it("keeps the OTHER sheet when one layout row is unreadable", () => {
    const { drawing, dropped } = afterBreaking((dto) => {
      dto.layouts.find((l: { name: string }) => l.name === "Sheet 1").paper = "A3";
    });
    expect(dropped.layouts).toBe(1);
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Sheet 2"]);
  });

  it("keeps the SHEET when one of its entities is unreadable", () => {
    // The row that mattered most: a sheet's entities live INSIDE its layout row,
    // so one bad annotation used to cost the paper size, the viewports and
    // everything else on that sheet.
    const { drawing, dropped, skipped } = afterBreaking((dto) => {
      dto.layouts.find((l: { name: string }) => l.name === "Sheet 1").entities[0].layerId = 42;
    });
    expect(dropped.layouts).toBe(0);
    expect(skipped).toBe(1);
    expect(drawing.layouts().map((l) => l.name).sort()).toEqual(["Sheet 1", "Sheet 2"]);
  });

  it("keeps the OTHER plot style table", () => {
    const { drawing, dropped } = afterBreaking((dto) => {
      dto.plotStyleTables.find((t: { name: string }) => t.name === "grey").styles = "none";
    });
    expect(dropped.plotStyleTables).toBe(1);
    expect(drawing.plotStyleTables().map((t) => t.name)).toEqual(["mono"]);
  });

  it("keeps the CURRENT frame when a NAMED coordinate system is unreadable", () => {
    const { drawing, dropped } = afterBreaking((dto) => {
      dto.ucs.named[0].origin = null;
    });
    expect(dropped.namedUcs).toBe(1);
    expect(dropped.ucs).toBe(false);
    // The CURRENT frame is the fixture's own — 0.3, not World's 0 — which is
    // what makes this an assertion that it SURVIVED rather than one that it was
    // reset to the same value a total loss would have given.
    expect(drawing.ucs.current.angle).toBeCloseTo(0.3, 12);
    expect(drawing.ucs.list().map((u) => u.name)).toEqual([]);
  });

  it("keeps the DRAWING when a model entity ROW is unreadable", () => {
    // Not its `data` blob, which was already skipped — its own columns. The
    // reader used to be lenient about the content and strict about the envelope.
    const { drawing, skipped } = afterBreaking((dto) => {
      dto.entities[0].layerId = 42;
    });
    expect(skipped).toBe(1);
    expect(drawing.count).toBe(1);
  });
});

describe("what cannot be salvaged is reported rather than hidden", () => {
  it("drops the whole UCS table when the CURRENT frame is unreadable", () => {
    const { dropped, drawing } = afterBreaking((dto) => {
      dto.ucs.current = "world";
    });
    expect(dropped.ucs).toBe(true);
    // World is where a drawing without one opens anyway, so nothing is wrong —
    // only lost.
    expect(drawing.ucs.current.name).toBe(WORLD_UCS.name);
  });

  it("reports NOTHING for a file written before these fields existed", () => {
    // §13.1's backward-compatibility case, and the one the `had()` guard is
    // for: an older `.amdr` simply has no `ucs`, `views` or `workspace` key.
    // Absent must read as "this drawing never had one", not as damage — a file
    // that opens with a red warning every time it is opened teaches a drafter
    // to ignore the warning.
    const dto = JSON.parse(JSON.stringify(serialize(furnished()))) as Record<string, any>;
    for (const key of ["ucs", "views", "workspace", "plotStyleTables", "layouts"]) {
      delete dto[key];
    }
    const { dropped } = deserialize(dto, "d2");
    expect(dropped).toEqual(NONE);
    expect(describeDropped(dropped)).toBeNull();
  });

  it("tells a MISSING field from an UNREADABLE one", () => {
    // The distinction the report exists for: a drawing that never saved an
    // arrangement and one whose arrangement is corrupt look identical after
    // `.catch(undefined)` unless the raw file is asked whether it had the key.
    const { dropped: absent } = deserialize(serialize(furnished()), "d2");
    expect(absent.workspace).toBe(false);

    const { dropped: broken } = afterBreaking((dto) => {
      dto.workspace = "left panel open";
    });
    expect(broken.workspace).toBe(true);
  });
});

describe("describeDropped", () => {
  it("says nothing when nothing was lost", () => {
    expect(describeDropped(NONE)).toBeNull();
  });

  it("names one loss in the singular", () => {
    expect(describeDropped({ ...NONE, views: 1 })).toBe(
      "1 named view could not be read and was dropped",
    );
  });

  it("names several, plurally, in one sentence", () => {
    expect(describeDropped({ ...NONE, views: 2, layouts: 1, workspace: true })).toBe(
      "2 named views, 1 sheet and the saved arrangement could not be read and were dropped",
    );
  });
});

/**
 * ⚠⚠ **THE UNITS ROW, WHICH WAS THE STRICT ONE LEFT — and it refused the whole
 * drawing rather than one row.**
 *
 * Found by asking what it would cost to add a fifth length format
 * (`scientific`, §8.1's missing one). The answer was not "a switch case": it was
 * that **every drawing saved with it would fail to open in any build that
 * predates it.** `units` is `.optional()` on the document, and *optional means
 * "may be absent", not "may be wrong"* — zod fails the entire parse on a field
 * that is present and unrecognised. Measured against zod directly before a line
 * was changed:
 *
 * ```
 * optional + absent          true
 * optional + a FUTURE value  FALSE   <- the whole document
 * catch    + a FUTURE value  true
 * ```
 *
 * ⚠ **This file's own header states the rule it broke** — *"an optional zod
 * array fails the WHOLE parse when one element is wrong, so a single named view
 * written by a newer build used to refuse a week's work."* Units were the same
 * failure in a non-array field, which is why the lenient sweep did not catch
 * them.
 *
 * ⚠⚠ **The catch is PER FIELD, not over the block**, so an unreadable format
 * costs the format and not the drafter's precision, denominator and base unit
 * with it. Each falls back to `DEFAULT_UNITS`' own value, so an unreadable field
 * lands exactly where an absent one does.
 */
describe("⚠⚠ a units field from a NEWER build costs that field, not the drawing", () => {
  /** ⚠ The control. Three of the four cases assert survival, and a drawing that
   *  failed to open for its own reasons would make all three vacuous. */
  it("the furnished drawing round-trips its units untouched", () => {
    const r = afterBreaking(() => {});
    expect(r.units.lengthType).toBe("decimal");
    expect(r.units.decimalPlaces).toBe(4);
    expect(r.units.baseUnit).toBe("inches");
  });

  /**
   * ⚠⚠ **THE FIXTURE NAMED A FORMAT THAT LATER SHIPPED.** This read
   * `"scientific"` for its first hours — a format this build had never heard of,
   * until §8.1's fifth format landed and made it one this build knows. **The
   * test then failed for the best possible reason: its premise had become
   * false.**
   *
   * ⚠ So the value is now one that cannot ever become real. *A fixture standing
   * for "unknown" must not name anything on the roadmap*, and both of these did
   * — the angle case named `"surveyor"`, which is §0.1's other [OPEN] and is
   * being built this afternoon.
   */
  it("⚠⚠ a length format this build has never heard of still OPENS the drawing", () => {
    const r = afterBreaking((dto) => {
      dto.units.lengthType = "aFormatFromSomeFutureBuild";
      dto.units.decimalPlaces = 7;
      dto.units.baseUnit = "meters";
    });
    // ⚠ The whole point: the drawing exists at all.
    expect([...r.drawing.all()].length, "the drawing did not open").toBeGreaterThan(0);
    expect(r.units.lengthType, "an unreadable format falls back to the default").toBe(
      "decimal",
    );
    // ⚠⚠ And the fields BESIDE it survived — this is what per-field catching
    // buys over catching the block, and a block-level catch would fail here.
    expect(r.units.decimalPlaces, "precision was lost with the format").toBe(7);
    expect(r.units.baseUnit, "the base unit was lost with the format").toBe("meters");
  });

  it("⚠ the same for an angle format", () => {
    const r = afterBreaking((dto) => {
      dto.units.angleType = "anAngleFormatFromSomeFutureBuild";
      dto.units.angleDecimalPlaces = 5;
    });
    expect(r.units.angleType).toBe("degrees");
    expect(r.units.angleDecimalPlaces, "precision was lost with the format").toBe(5);
  });

  /**
   * ⚠⚠ **THE THREE THAT STILL THREW AFTER THE ENUMS WERE FIXED**, and they were
   * found by re-measuring the fixed row rather than by declaring the enums done.
   * *A row is only as lenient as its strictest field*: catching three enums left
   * three numbers and the row object itself strict, so `units: null` and a
   * wrong-typed `decimalPlaces` still threw the whole document away.
   *
   * ⚠ These are a DAMAGED FILE rather than a newer build — a number is a number
   * in every version — which is why they are gated here and carry no notice.
   */
  it("⚠⚠ a units block that is not an object at all costs the units, not the drawing", () => {
    for (const bad of ["metric", null, 7] as const) {
      const r = afterBreaking((dto) => {
        dto.units = bad;
      });
      expect([...r.drawing.all()].length, `units: ${JSON.stringify(bad)} refused the drawing`)
        .toBeGreaterThan(0);
      expect(r.units.lengthType, `units: ${JSON.stringify(bad)}`).toBe("decimal");
      expect(r.units.decimalPlaces).toBe(4);
    }
  });

  it("⚠ a numeric units field of the wrong type costs that field", () => {
    const r = afterBreaking((dto) => {
      dto.units.decimalPlaces = "four";
      dto.units.lengthType = "fractional";
    });
    expect(r.units.decimalPlaces).toBe(4);
    expect(r.units.lengthType, "the format was lost with the precision").toBe("fractional");
  });

  it("⚠ and for a base unit, which is the same shape and was equally strict", () => {
    const r = afterBreaking((dto) => {
      dto.units.baseUnit = "furlongs";
      dto.units.lengthType = "fractional";
    });
    expect(r.units.baseUnit).toBe("inches");
    expect(r.units.lengthType, "the format was lost with the base unit").toBe("fractional");
  });
});
