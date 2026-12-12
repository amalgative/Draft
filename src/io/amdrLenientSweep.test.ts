import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { defaultLayers } from "../engine/scene/layer";
import { defaultTextStyles } from "../engine/scene/textStyle";
import { defaultDimStyles } from "../engine/scene/dimStyle";
import { monochromeTable } from "../engine/scene/plotStyle";
import { PAPER_SIZES } from "../engine/scene/layout";
import { deserialize, describeDropped, serialize } from "./amdr";

/**
 * §13.1's "drop the row, never the file", as a GATE over EVERY array in the
 * format.
 *
 * **This is the fourth sweep, and the last one `docs/internal/STATUS.md` was still carrying by
 * hand.** The pattern is the same each time and worth stating once more: a sweep
 * that keeps finding the same shape is a test nobody has written yet. §15's
 * aliases, every settings field against its writers, and every bus event against
 * its listeners are all gates now; this was the one left, recorded as "as
 * mechanical as the other three".
 *
 * **It tests the PROPERTY, not the spelling.** A test that grepped `amdr.ts` for
 * `lenientRows` would pass for a field wrapped in the helper and read wrongly,
 * and would have to be rewritten the day the helper is renamed. This corrupts
 * one row of each array in a real serialized document and asks the reader two
 * questions: did the drawing still open, and did the OTHER rows survive.
 *
 * ⚠ **The trap `docs/internal/STATUS.md` records about the fixture is real**: `PAPER_SIZES` is
 * a `Record<string, PaperSize>`, so `PAPER_SIZES.A3` type-checks and is
 * `undefined`. The keys are `ISO_A3` and `ARCH-D`.
 */

/** A drawing with at least two rows in every array the format writes. */
function populated(): Drawing {
  const d = new Drawing("d1", "Sweep");

  d.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL", color: "#00ff00" },
  ]);
  d.setTextStyles([...defaultTextStyles(), { ...defaultTextStyles()[0], id: "Title", name: "Title" }]);
  d.setDimStyles([...defaultDimStyles(), { ...defaultDimStyles()[0], id: "Detail", name: "Detail" }]);

  // ⚠ `monochromeTable()` ships with an EMPTY `styles` array — it is a
  // default-only table — so the nested case would have been vacuous. The
  // fixture supplies rows of its own, which is what the guard above caught.
  d.setPlotStyleTables([
    { ...monochromeTable(), styles: [{ name: "Heavy", lineweight: 0.7 }, { name: "Faint", screening: 40 }] },
    { ...monochromeTable(), name: "Screened", styles: [{ name: "Half", screening: 50 }, { name: "Full" }] },
  ]);

  for (const name of ["Door", "Window"]) {
    d.setBlock({
      id: name,
      name,
      basePoint: { x: 0, y: 0 },
      entities: [makeLine(`${name}-1`, { x: 0, y: 0 }, { x: 1, y: 0 }, "0")],
    });
  }

  for (const name of ["Sheet A", "Sheet B"]) {
    const layout = d.addLayout(name, PAPER_SIZES["ISO_A3"].size ?? PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
    d.add(makeLine(d.nextId(), { x: 0, y: 5 }, { x: 10, y: 5 }, "0"));
  }
  d.setActiveSpace("model");

  d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 5, y: 0 }, "0"));
  d.add(makeLine(d.nextId(), { x: 0, y: 1 }, { x: 5, y: 1 }, "A-WALL"));

  for (const name of ["Plan", "Detail"]) {
    d.views.save({
      name,
      target: { x: 0, y: 0, z: 0 },
      halfHeight: 10,
      azimuth: 0,
      elevation: 0,
      visualStyle: "wireframe",
      ucs: d.ucs.snapshot().current,
      space: "model",
    });
  }
  d.ucs.save("Site");
  d.ucs.save("Roof");

  // ⛔ The `.amsys` record's lists (2026-10-02) — two rows in each, so a system
  // definition's file is swept like every other array in the format.
  d.setSystem({
    id: "sweep-system",
    meta: { name: "Sweep", category: "c", version: 1, author: "", description: "" },
    parameters: [
      { id: "p1", name: "A", kind: "number", scope: "type", default: 1 },
      { id: "p2", name: "B", kind: "number", scope: "instance", default: 2 },
    ],
    framework: {
      reference_planes: [{ id: "r1" }, { id: "r2" }],
      reference_lines: [{ name: "l1" }, { name: "l2" }],
      dimensions: [{ name: "d1" }, { name: "d2" }],
    },
    nested: [
      { id: "n1", version: 1 },
      { id: "n2", version: 1 },
    ],
    host: null,
    representations: [
      { id: "s1", view_kind: "model_3d" },
      { id: "s2", view_kind: "plan_cut" },
    ],
  });

  return d;
}

/** The `.amsys` record's list at `path` inside `system`. */
const systemList =
  (...path: string[]) =>
  (d: Record<string, unknown>): unknown[] =>
    path.reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], d.system) as unknown[];

/** Every array in the document, by the path a corrupter can reach it at. */
const ARRAYS: { path: string; read: (dto: Record<string, unknown>) => unknown[] }[] = [
  { path: "layers", read: (d) => d.layers as unknown[] },
  { path: "textStyles", read: (d) => d.textStyles as unknown[] },
  { path: "dimStyles", read: (d) => d.dimStyles as unknown[] },
  { path: "blocks", read: (d) => d.blocks as unknown[] },
  { path: "layouts", read: (d) => d.layouts as unknown[] },
  { path: "plotStyleTables", read: (d) => d.plotStyleTables as unknown[] },
  { path: "views", read: (d) => d.views as unknown[] },
  { path: "ucs.named", read: (d) => (d.ucs as { named: unknown[] }).named },
  { path: "entities", read: (d) => d.entities as unknown[] },
  {
    // A sheet's entities live INSIDE its layout row, which is what made that the
    // row that mattered most: one bad annotation used to cost the paper size,
    // the viewports and everything else on the sheet.
    path: "layouts[0].entities",
    read: (d) => (d.layouts as { entities: unknown[] }[])[0].entities,
  },
  {
    // A plot style table's own rows. One unreadable style should cost that
    // style, not the table it is in — and not the drawing.
    path: "plotStyleTables[0].styles",
    read: (d) => (d.plotStyleTables as { styles: unknown[] }[])[0].styles,
  },
  /**
   * ⛔ The `.amsys` record's lists that REQUIRE fields — §2.3's ids, and
   * `nested`'s version. One bad parameter must cost that parameter, not the
   * system and not the drawing.
   *
   * ⚠ `reference_lines` and `dimensions` are NOT here, and that is their
   * design rather than a gap: their rows are kept whole with no required field
   * (§4 is unbuilt), so `{ nonsense: true }` IS a valid row of theirs. Their
   * leniency is asserted below with a row that is not an object at all.
   */
  { path: "system.parameters", read: systemList("parameters") },
  { path: "system.framework.reference_planes", read: systemList("framework", "reference_planes") },
  { path: "system.nested", read: systemList("nested") },
  { path: "system.representations", read: systemList("representations") },
];

const fresh = (): Record<string, unknown> =>
  JSON.parse(JSON.stringify(serialize(populated()))) as Record<string, unknown>;

describe("every array in the .amdr format drops the ROW, never the file", () => {
  it("has something in every array, or the sweep below is vacuous", () => {
    // The guard the other three gates all needed: a fixture that silently
    // stopped populating one of these would make its case pass for nothing.
    const dto = fresh();
    for (const { path, read } of ARRAYS) {
      expect(read(dto).length, `${path} is empty — the fixture stopped filling it`).toBeGreaterThan(
        1,
      );
    }
  });

  for (const { path, read } of ARRAYS) {
    it(`survives a corrupt row in ${path}`, () => {
      const dto = fresh();
      const rows = read(dto);
      const before = rows.length;
      // A row whose own COLUMNS are wrong, not a row whose blob will not parse:
      // the reader has always skipped the second and used to fail the whole file
      // on the first. It was lenient about the content and strict about the
      // envelope.
      rows[0] = { nonsense: true, id: 42 };

      const out = deserialize(dto, "d1");
      // The drawing OPENED — the whole point.
      expect(out.drawing).toBeTruthy();
      // And what was not corrupt is still there.
      expect(read(JSON.parse(JSON.stringify(serialize(out.drawing)))).length).toBe(before - 1);
    });

    it(`survives a NULL row in ${path}`, () => {
      const dto = fresh();
      read(dto)[0] = null;
      expect(() => deserialize(dto, "d1")).not.toThrow();
    });

    it(`survives EVERY row in ${path} being corrupt`, () => {
      // The degenerate end of the same rule. Losing every layer must not lose
      // the geometry, and losing every entity must not lose the layers.
      const dto = fresh();
      const rows = read(dto);
      for (let i = 0; i < rows.length; i++) rows[i] = { nonsense: true };
      expect(() => deserialize(dto, "d1")).not.toThrow();
    });
  }
});

describe("what the drawing keeps when a row goes", () => {
  it("keeps the GEOMETRY when a layer row is corrupt", () => {
    // The worst of the ones this sweep found: `layers` was a plain `z.array`, so
    // one malformed layer refused the entire drawing — the exact failure §13.1
    // forbids, and the one the lenient work had already fixed for views, sheets,
    // plot style tables and coordinate systems.
    const dto = fresh();
    (dto.layers as unknown[])[0] = { id: 42 };
    const out = deserialize(dto, "d1");
    expect([...out.drawing.all()].length).toBe(2);
  });

  it("falls back to the default layer table when every layer goes", () => {
    // A drawing with no layers at all cannot resolve any appearance, so the
    // reader substitutes the shipped table rather than leaving it empty.
    const dto = fresh();
    (dto.layers as unknown[]).forEach((_, i) => {
      (dto.layers as unknown[])[i] = { id: 42 };
    });
    const out = deserialize(dto, "d1");
    expect(out.drawing.layers().length).toBeGreaterThan(0);
  });

  it("keeps the LAYERS when an entity row is corrupt", () => {
    const dto = fresh();
    (dto.entities as unknown[])[0] = { id: 42 };
    const out = deserialize(dto, "d1");
    expect(out.drawing.layers().map((l) => l.id)).toContain("A-WALL");
    expect(out.skipped).toBeGreaterThan(0);
  });
});

/**
 * §13.1's other half: "**every drop is REPORTED**, in its own sentence and as an
 * error".
 *
 * A row silently vanishing is the same bug wearing a different coat — the reader
 * already says so about entity counts, and the four fields this sweep made
 * lenient needed the same treatment. Three mutations survived until this block
 * existed: not counting layers, not counting plot styles, and not naming layers
 * in the sentence.
 */
describe("what a drop is reported as", () => {
  const dropOne = (path: keyof ReturnType<typeof fresh> | "plotStyle") => {
    const dto = fresh();
    if (path === "plotStyle") (dto.plotStyleTables as { styles: unknown[] }[])[0].styles[0] = { id: 1 };
    else (dto[path] as unknown[])[0] = { id: 1 };
    return deserialize(dto, "d1");
  };

  it("counts a dropped LAYER and names it", () => {
    const { dropped } = dropOne("layers");
    expect(dropped.layers).toBe(1);
    expect(describeDropped(dropped)).toMatch(/1 layer /);
  });

  it("counts a dropped TEXT STYLE and names it", () => {
    const { dropped } = dropOne("textStyles");
    expect(dropped.textStyles).toBe(1);
    expect(describeDropped(dropped)).toMatch(/1 text style /);
  });

  it("counts a dropped DIMENSION STYLE and names it", () => {
    const { dropped } = dropOne("dimStyles");
    expect(dropped.dimStyles).toBe(1);
    expect(describeDropped(dropped)).toMatch(/1 dimension style /);
  });

  it("counts a dropped PLOT STYLE separately from a dropped table", () => {
    // Different losses: a lost table changes how a whole sheet prints, a lost
    // style changes one assignment. Counting them together would say "2 plot
    // style tables" about one table and one style.
    const { dropped } = dropOne("plotStyle");
    expect(dropped.plotStyles).toBe(1);
    expect(dropped.plotStyleTables).toBe(0);
    expect(describeDropped(dropped)).toMatch(/1 plot style /);
  });

  it("pluralises, and joins several losses into one sentence", () => {
    const dto = fresh();
    (dto.layers as unknown[])[0] = { id: 1 };
    (dto.textStyles as unknown[])[0] = { id: 1 };
    (dto.textStyles as unknown[])[1] = { id: 1 };
    const { dropped } = deserialize(dto, "d1");
    expect(describeDropped(dropped)).toBe(
      "1 layer and 2 text styles could not be read and were dropped",
    );
  });

  it("says NOTHING when nothing was dropped", () => {
    const { dropped } = deserialize(fresh(), "d1");
    expect(describeDropped(dropped)).toBeNull();
  });
});

/**
 * ⛔⛔ **THE SAME RULE ONE LEVEL UP: drop the TABLE, never the file.**
 *
 * ⚠ Everything above corrupts a ROW. Nothing corrupted the ARRAY, so a field
 * holding something that is not a list at all was never asked about — and
 * `lenientRows` does nothing there, because it is `z.array(...)` with a per-row
 * catch and an array schema handed a string simply fails. Every one of these
 * fields carries a docblock saying it is optional "so a file written before it
 * existed still loads", and then discards the WHOLE DRAWING if the field is
 * present and malformed. Absent is survivable; damaged is fatal. That is the
 * §13.1 failure those same docblocks cite avoiding.
 *
 * ⚠ The list is every top-level table the format writes, derived from `amdr.ts`
 * rather than inherited: `nodes` and `wires` are in it, which a nine-item count
 * reaching me from elsewhere had left out.
 *
 * ⚠ `layers` and `entities` are deliberately NOT here. They are required, and a
 * drawing whose geometry will not parse has nothing to open.
 */
const TABLES = [
  { key: "textStyles", noun: "the text styles" },
  { key: "patterns", noun: "the patterns" },
  { key: "dimStyles", noun: "the dimension styles" },
  { key: "tableStyles", noun: "the table styles" },
  { key: "blocks", noun: "the blocks" },
  { key: "imageDefs", noun: "the image definitions" },
  { key: "nodes", noun: "the node graph" },
  { key: "wires", noun: "the node connections" },
  { key: "layouts", noun: "the sheets" },
  { key: "plotStyleTables", noun: "the plot style tables" },
  { key: "pageSetups", noun: "the page setups" },
  { key: "views", noun: "the named views" },
] as const;

describe("⛔ every OPTIONAL table drops the table, never the file", () => {
  for (const { key, noun } of TABLES) {
    it(`survives ${key} being a string, and says so`, () => {
      const dto = fresh();
      dto[key] = key; // present, and not a list
      const out = deserialize(dto, "d1");

      // 1. The drawing OPENED — the whole point.
      expect(out.drawing, `${key} cost the whole drawing`).toBeTruthy();
      // 2. And the loss is confined: the geometry and the layers are untouched.
      expect([...out.drawing.all()].length).toBe(2);
      expect(out.drawing.layers().map((l) => l.id)).toContain("A-WALL");

      // 3. ⛔ §13.1's other half — **every drop is REPORTED**. This is also the
      // vacuity guard, and a better one than asking whether the key appears in a
      // serialized document: `nodes` and `wires` are legitimately absent from a
      // drawing with no graph, so that question fails for an innocent reason.
      // A renamed or unknown field would leave this false, because the reader
      // would never have looked at the key this test is setting.
      expect(out.dropped.tables[key], `${key} vanished without being reported`).toBe(true);
      expect(describeDropped(out.dropped)).toContain(noun);
    });
  }

  it("⚠ a table that is merely ABSENT is not reported as dropped", () => {
    // The distinction the whole `had()` mechanism exists for: a file written
    // before a table existed must open silently, and a damaged one must not.
    const dto = fresh();
    for (const { key } of TABLES) delete dto[key];
    const out = deserialize(dto, "d1");
    expect(describeDropped(out.dropped), "absent is not a loss").toBeNull();
  });

  it("⚠ several damaged tables are named in ONE sentence", () => {
    const dto = fresh();
    dto.textStyles = "x";
    dto.views = "x";
    const said = describeDropped(deserialize(dto, "d1").dropped);
    expect(said).toContain("the text styles");
    expect(said).toContain("the named views");
    expect(said).toMatch(/could not be read and were dropped$/);
  });
});

/**
 * ⛔ The `.amsys` record's two lists with NO required field — `reference_lines`
 * and `dimensions` — are lenient against what CAN be wrong with one of their
 * rows: not being an object at all.
 */
describe("the system record's free-form lists drop a row that is not an object", () => {
  for (const path of [
    ["framework", "reference_lines"],
    ["framework", "dimensions"],
  ] as const) {
    it(`survives a non-object row in system.${path.join(".")}`, () => {
      const dto = fresh();
      const rows = systemList(...path)(dto);
      const before = rows.length;
      rows[0] = 42;
      const out = deserialize(dto, "d1");
      expect(out.drawing.system, "the record was lost over one row").not.toBeNull();
      expect(systemList(...path)(JSON.parse(JSON.stringify(serialize(out.drawing)))).length).toBe(before - 1);
      expect(out.dropped.system.rows[path[1]]).toBe(1);
    });
  }
});
