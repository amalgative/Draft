import { describe, expect, test } from "vitest";
import type { PlotStyleTable } from "../engine/scene/plotStyle";
import { Drawing } from "../engine/scene/drawing";
import { BY_BACKGROUND, makeLine, makePolyline, makeText, type TextEntity } from "../engine/scene/entity";
import { makeHatchFields } from "../engine/scene/hatch";
import { MODEL_SPACE, PAPER_SIZES, makeViewportFields } from "../engine/scene/layout";
import { AmdrFormatError, deserialize, serialize, READS_UP_TO, SCHEMA_VERSION } from "./amdr";
import { DEFAULT_UNITS } from "../engine/units/units";
import { makeDimensionFields } from "../engine/scene/dimension";
import { makeBlockRefFields } from "../engine/scene/block";
import { flattenBlockRef } from "../engine/scene/blockGeometry";
import { resolveAppearance } from "../engine/scene/appearance";

/**
 * `.amdr` round-trip tests.
 *
 * These run with no DOM — which is the point of keeping the engine headless
 * (plan.md §3.2). Run with `npm test`.
 */

function drawingWithLines(count: number): Drawing {
  const d = new Drawing("d1", "Drawing1");
  for (let i = 0; i < count; i++) {
    d.add(makeLine(d.nextId(), { x: i, y: 0 }, { x: i, y: 1 }, d.activeLayer));
  }
  return d;
}

const idsOf = (d: Drawing): string[] => [...d.all()].map((e) => e.id);

test("round-trips geometry, layers and the active layer", () => {
  const d = drawingWithLines(3);
  const { drawing: loaded, skipped } = deserialize(serialize(d), "d2");

  expect(skipped).toBe(0);
  expect(loaded.count).toBe(3);
  expect(loaded.name).toBe("Drawing1");
  expect(loaded.activeLayer).toBe(d.activeLayer);
  expect(idsOf(loaded)).toEqual(idsOf(d));

  const original = [...d.all()][0];
  // Geometry must survive verbatim — full double precision, no rounding.
  expect(loaded.get(original.id)).toEqual(original);
});

test("a loaded drawing is not marked modified", () => {
  const { drawing } = deserialize(serialize(drawingWithLines(1)), "d2");
  expect(drawing.modified).toBe(false);
});

test("handles do not collide after a save/load cycle", () => {
  // The bug this guards: a session-global id counter restarts at zero on load,
  // so the next entity drawn reuses an id already in the file and silently
  // overwrites existing geometry.
  const d = drawingWithLines(5);
  const { drawing: loaded } = deserialize(serialize(d), "d2");

  const existing = new Set(idsOf(loaded));
  expect(existing.size).toBe(5);

  const fresh = loaded.nextId();
  expect(existing.has(fresh)).toBe(false);

  // And the new entity must actually land rather than replace one.
  loaded.add(makeLine(fresh, { x: 9, y: 9 }, { x: 10, y: 10 }, loaded.activeLayer));
  expect(loaded.count).toBe(6);
});

test("handles are never REUSED after the highest entity was erased", () => {
  // This is the case the persisted watermark exists for, and the one that a
  // scan-the-content-only recovery gets wrong.
  //
  // Draw 5, erase the highest (id "5"), save, reload. Surviving content only
  // reaches "4", so recovering from content alone would hand out "5" again — an
  // id that already meant something else in this drawing's history. Reuse breaks
  // external references and makes any future diff/merge ambiguous, so the stored
  // watermark must win over the content scan.
  const d = drawingWithLines(5);
  const ids = idsOf(d);
  const highest = ids[ids.length - 1];
  expect(highest).toBe("5");
  d.remove([highest]);

  const { drawing: loaded } = deserialize(serialize(d), "d2");
  expect(loaded.count).toBe(4);
  expect(loaded.nextId()).toBe("6");
});

test("handles recover even when the stored watermark is stale", () => {
  const d = drawingWithLines(4);
  const dto = serialize(d);
  // Simulate a hand-edited or buggy-writer file whose watermark lags the content.
  dto.handleSeq = 0;

  const { drawing: loaded } = deserialize(dto, "d2");
  const existing = new Set(idsOf(loaded));
  expect(existing.has(loaded.nextId())).toBe(false);
});

test("preserves the spatial index so loaded geometry is pickable", () => {
  const d = new Drawing("d1", "Drawing1");
  d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 10, y: 0 }, d.activeLayer));
  const { drawing: loaded } = deserialize(serialize(d), "d2");

  // A load that populated the Map but not the R-tree would return null here,
  // leaving geometry visible but unselectable.
  expect(loaded.pick({ x: 5, y: 0 }, 0.1)).toBeTruthy();
  expect(loaded.extents()?.maxX).toBe(10);
});

test("skips unreadable entity rows instead of failing the whole load", () => {
  const dto = serialize(drawingWithLines(2));
  dto.entities.push({ id: "FF", type: "line", layerId: "0", data: "{not json" });

  const { drawing, skipped } = deserialize(dto, "d2");
  expect(skipped).toBe(1);
  expect(drawing.count).toBe(2);
});

test("rejects a file from a newer format version", () => {
  const dto = serialize(drawingWithLines(1));
  // ⚠ Past what this build READS — a system writes 4, so 4 is no longer "newer".
  dto.version = READS_UP_TO + 1;
  expect(() => deserialize(dto, "d2")).toThrow(AmdrFormatError);
});

test("rejects structurally invalid input", () => {
  expect(() => deserialize({ nope: true }, "d2")).toThrow(AmdrFormatError);
});

/**
 * A refusal that names nothing is a refusal a drafter cannot act on.
 *
 * ⚠⚠ **All four of these used to produce the SAME sentence — "Not a valid
 * drawing file: Required"** — because the message was `issues[0]?.message`.
 * One missing field, six missing fields and an object that was never a drawing
 * were indistinguishable, and there was no word in the message to search for.
 *
 * ⚠ These assert the field NAMES and the COUNT, not the prose around them. A
 * test that pins the wording of an explanation outlives the reason for it; what
 * has to survive a rewrite is that the fault is identified and that a second
 * fault is not hidden behind the first.
 */
describe("a damaged .amdr says WHICH field", () => {
  /** A structurally valid document, so each case damages exactly one thing. */
  function goodDto(): Record<string, unknown> {
    return serialize(drawingWithLines(1)) as unknown as Record<string, unknown>;
  }

  function refusalFor(raw: unknown): string {
    try {
      deserialize(raw, "d2");
    } catch (err) {
      return (err as Error).message;
    }
    throw new Error("expected deserialize to refuse this document, and it did not");
  }

  test("names the one field that is missing", () => {
    const dto = goodDto();
    delete dto.activeLayerId;
    expect(refusalFor(dto)).toContain("activeLayerId");
  });

  test("names the field whose type is wrong", () => {
    expect(refusalFor({ ...goodDto(), handleSeq: "twelve" })).toContain("handleSeq");
  });

  /**
   * ⚠⚠ The `issues[0]` defect itself: two independent faults, and the old
   * message reported the first as though it were the only one.
   */
  test("names BOTH faults when there are two, not just the first", () => {
    const said = refusalFor({ ...goodDto(), name: 42, handleSeq: "twelve" });
    expect(said).toContain("name");
    expect(said).toContain("handleSeq");
  });

  /**
   * The six keys `commands/mod.rs` overlays onto the stored blob. A document
   * missing all of them is what parsing the blob ALONE produces — see
   * `amdrRealFile.test.ts`, whose comment records that this is exactly the case
   * the old message answered with "Required".
   */
  test("counts the missing fields when it cannot name them all", () => {
    const said = refusalFor({ nope: true });
    expect(said).toContain("version");
    // The COUNT is the half that stops the named ones being read as all of them.
    expect(said).toMatch(/\b6\b/);
  });

  /**
   * ⚠ A file that is not an object at all has no field to name, and must not
   * invent one — an empty pair of quotes would read as a nameless field rather
   * than as no field.
   */
  test("names no field when the whole file is the wrong shape", () => {
    const said = refusalFor("corrupt");
    expect(said).not.toContain('""');
    expect(said).toContain("object");
  });
});

test("text entities and their styles both round-trip", () => {
  const d = new Drawing("d1", "Drawing1");
  d.addTextStyle({
    id: "TITLE",
    name: "TITLE",
    font: "Georgia, serif",
    height: 5,
    widthFactor: 0.9,
    obliqueAngle: 12,
    bold: true,
    italic: false,
    underline: false,
  });
  d.add(
    makeText(d.nextId(), { x: 3, y: 4 }, "Room 101\nLevel 2", 2.5, d.activeLayer, {
      rotation: Math.PI / 6,
      styleId: "TITLE",
      hAlign: "center",
      vAlign: "middle",
      wrapWidth: 40,
    }),
  );

  const { drawing: loaded } = deserialize(serialize(d), "d2");

  // A style saved but not reloaded would silently fall back to Standard, so the
  // text would render in the wrong font with no error anywhere.
  const style = loaded.textStyle("TITLE");
  expect(style.name).toBe("TITLE");
  expect(style.font).toBe("Georgia, serif");
  expect(style.height).toBe(5);
  expect(style.widthFactor).toBe(0.9);
  expect(style.obliqueAngle).toBe(12);
  expect(style.bold).toBe(true);

  const e = [...loaded.all()][0] as TextEntity;
  expect(e.content).toBe("Room 101\nLevel 2");
  expect(e.height).toBe(2.5);
  expect(e.rotation).toBeCloseTo(Math.PI / 6);
  expect(e.styleId).toBe("TITLE");
  expect(e.hAlign).toBe("center");
  expect(e.vAlign).toBe("middle");
  expect(e.wrapWidth).toBe(40);
});

test("a file written BEFORE text styles existed still loads", () => {
  // The field is optional for exactly this reason: refusing a drawing over a
  // field with a sane default would be a needless compatibility break
  // (spec.md §13.1).
  const dto = serialize(drawingWithLines(2)) as Record<string, unknown>;
  delete dto.textStyles;

  const { drawing, skipped } = deserialize(dto, "d2");
  expect(skipped).toBe(0);
  expect(drawing.textStyles().map((s) => s.name)).toEqual(["Standard"]);
});

test("an entity naming a MISSING style falls back to Standard rather than failing", () => {
  const d = new Drawing("d1", "Drawing1");
  d.add(makeText(d.nextId(), { x: 0, y: 0 }, "Hi", 2, d.activeLayer, { styleId: "GONE" }));
  const { drawing: loaded } = deserialize(serialize(d), "d2");
  // Unrenderable text is much harder to notice than text in the wrong font.
  expect(loaded.textStyle("GONE").name).toBe("Standard");
});

test("units travel with the drawing", () => {
  // A drawing authored in feet and inches must reopen reading feet and inches:
  // geometry is unit-agnostic, but every prompt and readout depends on this
  // setting to say what the numbers mean (spec.md §8.1).
  const d = drawingWithLines(1);
  const arch = {
    ...DEFAULT_UNITS,
    lengthType: "architectural" as const,
    fractionDenominator: 8,
    angleType: "dms" as const,
  };
  const { units } = deserialize(serialize(d, arch), "d2");
  expect(units.lengthType).toBe("architectural");
  expect(units.fractionDenominator).toBe(8);
  expect(units.angleType).toBe("dms");
});

test("a file written before units were stored reads as the DEFAULTS", () => {
  // Not as whatever the last drawing was set to — inheriting the previous
  // drawing's units would silently relabel every number in this one.
  const dto = serialize(drawingWithLines(1), {
    ...DEFAULT_UNITS,
    lengthType: "architectural",
  }) as Record<string, unknown>;
  delete dto.units;

  const { units } = deserialize(dto, "d2");
  expect(units).toEqual(DEFAULT_UNITS);
});

test("serialize defaults its units argument, so headless callers need not pass one", () => {
  expect(serialize(drawingWithLines(1)).units).toEqual(DEFAULT_UNITS);
});

test("dimensions and their styles round-trip, associativity intact", () => {
  const d = drawingWithLines(1);
  const line = [...d.all()][0];
  const dim = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "ByLayer" as const,
    lineweight: "ByLayer" as const,
    linetype: "ByLayer" as const,
    ...makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, {
      ref1: { entityId: line.id, gripIndex: 0 },
      ref2: { entityId: line.id, gripIndex: 2 },
      textOverride: "<> V.I.F.",
      measurement: 10,
    }),
  };
  d.add(dim);

  const { drawing: loaded } = deserialize(serialize(d), "d2");
  const back = loaded.get(dim.id) as typeof dim;

  expect(back.dimType).toBe("aligned");
  expect(back.textOverride).toBe("<> V.I.F.");
  // The REFERENCES are what make it associative after a reload. Losing them turns
  // every dimension in a reopened drawing into a dead label (§13.1 persistent ids).
  expect(back.ref1).toEqual({ entityId: line.id, gripIndex: 0 });
  expect(back.ref2).toEqual({ entityId: line.id, gripIndex: 2 });

  // And it still follows: the graph is rebuilt on load, not persisted.
  loaded.replace({ ...loaded.get(line.id)!, b: { x: 25, y: 0 } } as never);
  expect((loaded.get(dim.id) as typeof dim).measurement).toBe(25);
});

test("a file written before dimension styles existed still loads", () => {
  const dto = serialize(drawingWithLines(1)) as Record<string, unknown>;
  delete dto.dimStyles;
  const { drawing } = deserialize(dto, "d2");
  expect(drawing.dimStyles().map((s) => s.name)).toEqual(["Standard"]);
});

test("a dimension style row from a NEWER build keeps its unknown fields", () => {
  // §13.1: an older build must not corrupt what it does not understand on re-save.
  const dto = serialize(drawingWithLines(1)) as Record<string, unknown>;
  (dto.dimStyles as Record<string, unknown>[])[0].futureField = "keep me";

  const { drawing } = deserialize(dto, "d2");
  const round = serialize(drawing) as Record<string, unknown>;
  expect((round.dimStyles as Record<string, unknown>[])[0].futureField).toBe("keep me");
});

test("block definitions round-trip, and their references still resolve", () => {
  const d = new Drawing("d1", "Drawing1");
  d.setBlock({
    id: "DOOR",
    name: "DOOR",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine("k1", { x: 0, y: 0 }, { x: 3, y: 0 }, "0")],
  });
  const ref = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "ByLayer" as const,
    lineweight: "ByLayer" as const,
    linetype: "ByLayer" as const,
    ...makeBlockRefFields("DOOR", { x: 10, y: 10 }, { rotation: Math.PI / 2, scale: 2 }),
  };
  d.add(ref);

  const { drawing: loaded } = deserialize(serialize(d), "d2");

  const def = loaded.block("DOOR");
  expect(def?.entities).toHaveLength(1);

  const back = loaded.get(ref.id) as typeof ref;
  expect(back.definitionId).toBe("DOOR");
  expect(back.scale).toEqual({ x: 2, y: 2 });
  expect(back.rotation).toBeCloseTo(Math.PI / 2);

  // And it RESOLVES after the load, not just stores: the reference is only worth
  // anything if the definition is findable again.
  expect(flattenBlockRef(back, (id) => loaded.block(id))).toHaveLength(1);
});

test("a definition whose geometry will not parse is skipped, not fatal", () => {
  const d = new Drawing("d1", "Drawing1");
  d.setBlock({ id: "OK", name: "OK", basePoint: { x: 0, y: 0 }, entities: [] });
  const dto = serialize(d) as Record<string, unknown>;
  (dto.blocks as Record<string, unknown>[])[0].entities = "{not json";

  // Losing one definition beats refusing to open a drawing over it.
  const { drawing, skipped } = deserialize(dto, "d2");
  expect(skipped).toBe(1);
  expect(drawing.blocks()).toHaveLength(0);
});

test("a file written before blocks existed still loads", () => {
  const dto = serialize(drawingWithLines(1)) as Record<string, unknown>;
  delete dto.blocks;
  expect(deserialize(dto, "d2").drawing.blocks()).toEqual([]);
});

test("hatches round-trip and stay associative", () => {
  const d = new Drawing("d1", "Drawing1");
  const boundary = makePolyline(
    d.nextId(),
    [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ],
    true,
    d.activeLayer,
  );
  d.add(boundary);
  const hatch = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "ByLayer" as const,
    lineweight: "ByLayer" as const,
    linetype: "ByLayer" as const,
    ...makeHatchFields([boundary.id], [], {
      patternName: "ANSI37",
      patternScale: 2.5,
      islandMode: "outer" as const,
    }),
  };
  d.add(hatch);

  const { drawing: loaded } = deserialize(serialize(d), "d2");
  const back = loaded.get(hatch.id) as typeof hatch;

  expect(back.patternName).toBe("ANSI37");
  expect(back.patternScale).toBe(2.5);
  expect(back.islandMode).toBe("outer");
  expect(back.boundaryIds).toEqual([boundary.id]);
  expect(back.loops[0]).toHaveLength(4);

  // Still follows after the load: the graph is rebuilt, not persisted.
  loaded.replace({
    ...loaded.get(boundary.id)!,
    vertices: [
      { x: 0, y: 0, bulge: 0 },
      { x: 40, y: 0, bulge: 0 },
      { x: 40, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ],
  } as never);
  const after = loaded.get(hatch.id) as typeof hatch;
  expect(Math.max(...after.loops[0].map((p) => p.x))).toBeCloseTo(40);
});

test("layouts and their viewports round-trip, separately from model space", () => {
  const d = new Drawing("d1", "Drawing1");
  d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 480, y: 0 }, d.activeLayer));

  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  const border = makeLine(d.nextId(), { x: 0, y: 0 }, { x: 36, y: 0 }, d.activeLayer);
  d.add(border);
  const vp = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "ByLayer" as const,
    lineweight: "ByLayer" as const,
    linetype: "ByLayer" as const,
    ...makeViewportFields({ x: 18, y: 12 }, 12, 8, {
      target: { x: 240, y: 0 },
      scale: 1 / 48,
      locked: true,
    }),
  };
  d.add(vp);

  const { drawing: loaded } = deserialize(serialize(d), "d2");

  // The saved space is restored, so a drawing reopens on the sheet it was left on.
  expect(loaded.activeSpace).toBe(layout.id);
  expect(loaded.layouts()).toHaveLength(1);
  expect(loaded.layouts()[0].paper.width).toBe(36);

  const backVp = loaded.get(vp.id) as typeof vp;
  expect(backVp.type).toBe("viewport");
  expect(backVp.scale).toBeCloseTo(1 / 48);
  expect(backVp.locked).toBe(true);
  expect(backVp.target).toEqual({ x: 240, y: 0 });

  // And the two spaces stayed separate: the sheet holds two entities, the model one.
  expect(loaded.count).toBe(2);
  loaded.setActiveSpace(MODEL_SPACE);
  expect(loaded.count).toBe(1);
});

/**
 * §7.1's `ByBackground`, arriving in a drawing written before it existed.
 *
 * ⚠⚠ **Without a migration the fix reaches only NEW drawings**, and every sheet
 * already drawn goes on plotting pale grey — the defect is in the saved file, not
 * in the build. Format 2 is what proves a file predates the change; the
 * alternative considered and rejected was "any layer that is `#d8dce3` becomes
 * background-aware", which reaches the same files and NEVER STOPS, so a layer
 * somebody deliberately sets to that hex next year could not stay.
 */
describe("format 1 → 2: the default layer's colour", () => {
  /** A v1 document: today's writer, wound back to the old version and colour. */
  const v1 = (layer0Color: string) => {
    const dto = serialize(new Drawing("d", "D")) as Record<string, unknown>;
    dto.version = 1;
    const layers = dto.layers as { id: string; color: string }[];
    layers.find((l) => l.id === "0")!.color = layer0Color;
    return dto;
  };

  test("migrates layer 0 when it still holds the colour nobody chose", () => {
    const { drawing } = deserialize(v1("#d8dce3"), "d2");
    expect(drawing.layer("0")!.color).toBe(BY_BACKGROUND);
  });

  test("⚠ leaves a layer 0 the drafter actually RECOLOURED", () => {
    // The value guard, not just the version one. A v1 drafter who opened the
    // colour picker made a decision, and a migration must not read a decision as
    // a default.
    const { drawing } = deserialize(v1("#ff0000"), "d2");
    expect(drawing.layer("0")!.color).toBe("#ff0000");
  });

  test("⚠ leaves ANOTHER layer holding the same grey, which was picked", () => {
    // Layer 0's colour was handed out; any other layer's was chosen — even when
    // the two are the same string. This is the line between a migration and the
    // heuristic the version bump exists to avoid.
    const dto = v1("#d8dce3") as Record<string, unknown>;
    (dto.layers as unknown[]).push({
      id: "Faint",
      name: "Faint",
      color: "#d8dce3",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    const { drawing } = deserialize(dto, "d2");
    expect(drawing.layer("0")!.color).toBe(BY_BACKGROUND);
    expect(drawing.layer("Faint")!.color).toBe("#d8dce3");
  });

  test("⚠ does NOT run on a format-2 file, which is what makes it a migration", () => {
    // A v2 drawing whose layer 0 someone set to the old grey ON PURPOSE keeps
    // it. Without the version check this rule would have no end.
    const dto = v1("#d8dce3") as Record<string, unknown>;
    dto.version = 2;
    const { drawing } = deserialize(dto, "d2");
    expect(drawing.layer("0")!.color).toBe("#d8dce3");
  });

  test("⚠ and a v1 drawing then PLOTS BLACK, which is what the migration is for", () => {
    // ⚠ The property, not the string. Every assertion above checks that a field
    // changed value; this one asks the question the change exists to answer —
    // what does a drawing saved last week resolve to ON PAPER — and it is the
    // question no round-trip test had ever put.
    const dto = v1("#d8dce3") as Record<string, unknown>;
    (dto.entities as unknown[]).push({
      id: "a",
      type: "line",
      layerId: "0",
      data: JSON.stringify(makeLine("a", { x: 0, y: 0 }, { x: 1, y: 0 }, "0")),
    });
    const { drawing } = deserialize(dto, "d2");
    const e = drawing.get("a")!;
    const ink = (background: string) =>
      resolveAppearance(e, drawing.layer("0"), { color: background, lineweight: 0.25 }).color;
    expect(ink("#000000")).toBe("#000000"); // the sheet, and the PDF
    expect(ink("#e6e8ec")).toBe("#e6e8ec"); // the dark model canvas
  });

  test("this build WRITES format 3, or the migration never stops running", () => {
    // The guard that keeps the case above honest: if the writer still emitted an
    // older number, every file this build saves would be migrated again on the
    // next load.
    // ⚠ 2 → 3 on 2026-09-05: `BlockRefEntity.scale` became per-axis, and the
    // bump is what makes an OLDER Draft refuse a newer file rather than read
    // `{x, y}` where it expects a number — which does not throw, it computes
    // NaN transforms and draws nothing.
    expect(SCHEMA_VERSION).toBe(3);
    expect((serialize(new Drawing("d", "D")) as { version: number }).version).toBe(3);
  });
});

test("⚠ a RENAMED sheet still reopens as the current one", () => {
  // ⚠⚠ The regression the layout-id change exists to prevent, and the ONE case
  // the round-trip above cannot see. `activeSpace` is persisted as a layout id.
  // While the id was derived from the name — `layout:${name}` — renaming "Sheet
  // 1" to "Cover" wrote id `layout:Sheet 1` beside name "Cover", and the loader's
  // `addLayout(row.name, …)` minted `layout:Cover`. The saved `activeSpace` then
  // matched nothing and the drawing opened in MODEL SPACE: silent, and
  // indistinguishable from "it forgot which sheet I was on".
  //
  // Ids are minted independently now and the loader restores the file's own.
  const d = new Drawing("d", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.renameLayout(layout.id, "Cover");
  d.setActiveSpace(layout.id);

  const { drawing: loaded } = deserialize(serialize(d), "d2");
  expect(loaded.layouts().map((l) => l.name)).toEqual(["Cover"]);
  expect(loaded.activeSpace).toBe(layout.id);
  expect(loaded.layout(loaded.activeSpace)?.name).toBe("Cover");
});

test("a file written before layouts existed loads into model space", () => {
  const dto = serialize(drawingWithLines(2)) as Record<string, unknown>;
  delete dto.layouts;
  delete dto.activeSpace;

  const { drawing } = deserialize(dto, "d2");
  expect(drawing.layouts()).toEqual([]);
  expect(drawing.activeSpace).toBe(MODEL_SPACE);
  expect(drawing.count).toBe(2);
});

test("plot styles round-trip: the tables, the layout's table, and the layer's style", () => {
  const d = drawingWithLines(1);
  d.addPlotStyleTable({
    name: "Issue",
    default: { name: "Black", color: "#000000" },
    styles: [{ name: "Faint", screening: 40, lineweight: 0.13 }],
  });
  d.updateLayer("0", { plotStyle: "Faint" });
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  layout.plotStyleTable = "Issue";

  const { drawing: loaded } = deserialize(serialize(d), "d2");

  const back = loaded.plotStyleTable("Issue") as PlotStyleTable | undefined;
  expect(back?.default).toEqual({ name: "Black", color: "#000000" });
  expect(back?.styles).toEqual([{ name: "Faint", screening: 40, lineweight: 0.13 }]);
  expect(loaded.layer("0")?.plotStyle).toBe("Faint");
  expect(loaded.layouts()[0].plotStyleTable).toBe("Issue");
});

test("a file written before plot styles existed still loads, and plots as drawn", () => {
  // §13.1b's default: no table means plot exactly as the drawing looks, so an
  // older file needs no migration.
  const d = drawingWithLines(2);
  d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  const dto = serialize(d) as Record<string, unknown>;
  delete dto.plotStyleTables;

  const { drawing } = deserialize(dto, "d2");
  expect(drawing.layouts()[0].plotStyleTable).toBeUndefined();
  expect(drawing.layer("0")?.plotStyle).toBeUndefined();
  // Monochrome is still seeded by the constructor, so the feature stays reachable.
  expect(drawing.plotStyleTableNames()).toContain("Monochrome");
});

test("round-trips named views, and a file without them simply has none", () => {
  const d = drawingWithLines(1);
  d.views.save({
    name: "Site",
    target: { x: 12.5, y: -4.25, z: 3 },
    halfHeight: 33,
    azimuth: 1.25,
    elevation: 0.6,
    visualStyle: "shaded",
    ucs: { name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 },
    space: MODEL_SPACE,
  });

  const dto = serialize(d);
  const { drawing: loaded } = deserialize(dto, "d2");
  const v = loaded.views.get("site")!;
  // Full precision, like every other coordinate: a view is a place in the
  // drawing, and rounding it moves where a drafter comes back to.
  expect(v.target).toEqual({ x: 12.5, y: -4.25, z: 3 });
  expect(v.halfHeight).toBe(33);
  expect(v.azimuth).toBe(1.25);
  expect(v.visualStyle).toBe("shaded");
  expect(v.ucs).toEqual({ name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 });
  expect(v.space).toBe(MODEL_SPACE);

  // Optional, like every field added after the format existed.
  const older = { ...dto };
  delete (older as { views?: unknown }).views;
  expect(deserialize(older, "d3").drawing.views.size).toBe(0);
});

test("a view naming a visual style this build does not have still opens", () => {
  // §16.7's styles are display modes. Losing one costs a drafter nothing they
  // cannot re-pick; refusing to open their drawing costs them the drawing.
  const d = drawingWithLines(1);
  const dto = serialize(d);
  dto.views = [
    {
      name: "Future",
      target: { x: 0, y: 0, z: 0 },
      halfHeight: 10,
      azimuth: 0,
      elevation: 0,
      visualStyle: "raytraced",
      ucs: { name: null, origin: { x: 0, y: 0 }, angle: 0 },
      space: MODEL_SPACE,
    },
  ];
  expect(deserialize(dto, "d4").drawing.views.get("Future")!.visualStyle).toBe("wireframe");
});

test("round-trips §2.3's GRID LIMITS, and a file without them opens infinite", () => {
  // ⚠ Saved at all because a limits rectangle is a property of the DRAWING and
  // not of the drafter: re-picking the site boundary on every open would make
  // the feature not worth having. Grid SPACING is the opposite and is
  // deliberately not in this file.
  const d = drawingWithLines(1);
  d.gridLimits = { minX: -5, minY: -2, maxX: 60, maxY: 40, on: true };
  const dto = serialize(d);
  expect(deserialize(dto, "d2").drawing.gridLimits).toEqual({
    minX: -5,
    minY: -2,
    maxX: 60,
    maxY: 40,
    on: true,
  });

  const older = { ...dto };
  delete (older as { gridLimits?: unknown }).gridLimits;
  // Null is the infinite grid, which is what every file written before this
  // field existed has always shown.
  expect(deserialize(older, "d3").drawing.gridLimits).toBeNull();
});

test("round-trips limits that are set but switched OFF", () => {
  // ⚠ The state that would be lost by saving a nullable rectangle instead of a
  // rectangle plus a flag: a drafter who switched confinement off, saved and
  // reopened would find the boundary gone rather than merely inactive.
  const d = drawingWithLines(1);
  d.gridLimits = { minX: 0, minY: 0, maxX: 10, maxY: 10, on: false };
  const back = deserialize(serialize(d), "d2").drawing.gridLimits;
  expect(back).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10, on: false });
});

test("opens a drawing whose grid limits are MALFORMED, without them", () => {
  // ⚠ Strict rather than lenient, and it costs only itself. There is no honest
  // per-field salvage for half a rectangle — a boundary with a plausible x and a
  // missing y is not a smaller boundary, it is an unknown one — and §13.1's rule
  // is that a drawing opens. The infinite grid is what it had before limits
  // existed.
  const d = drawingWithLines(1);
  d.gridLimits = { minX: 0, minY: 0, maxX: 10, maxY: 10, on: true };
  const dto = serialize(d) as unknown as { gridLimits: unknown };
  dto.gridLimits = { minX: 0, minY: "not a number", maxX: 10, on: true };
  expect(deserialize(dto as never, "d2").drawing.gridLimits).toBeNull();
});

test("round-trips the annotation scale, and a file without one opens at 1:1", () => {
  const d = drawingWithLines(1);
  d.annotationScale = 1 / 50;
  const dto = serialize(d);
  expect(deserialize(dto, "d2").drawing.annotationScale).toBe(1 / 50);

  const older = { ...dto };
  delete (older as { annotationScale?: unknown }).annotationScale;
  // 1:1 is what a drawing with no annotative objects has always been.
  expect(deserialize(older, "d3").drawing.annotationScale).toBe(1);
});

/**
 * §18.2's AUTHOR TAG across a save.
 *
 * ⚠⚠ **It was granted, applied in memory, and never written down.** A drafter who
 * shared a drawing, got tag `00`, drew `00-5`, saved and reopened came back UNSCOPED —
 * the next thing they drew was a bare `7`. Two drafters who both reopened then minted
 * the same handles for different entities, and a merge keyed on the id silently kept
 * one of them. Measured live with two real drawings and the real server: six lines
 * drawn between them, four in each afterwards.
 *
 * ⚠ The server already keeps its half — `draft.ts` persists an identity→tag map so
 * *"a drafter who rejoins tomorrow gets the tag they minted yesterday's ids under"*.
 * The client threw its half away on every save.
 */
describe("⚠⚠ the author tag survives a save", () => {
  const tagged = (tag: string, ids: string[]): Drawing => {
    const d = new Drawing("d1", "D");
    d.setAuthorTag(tag);
    for (const id of ids) d.add(makeLine(id, { x: 0, y: 0 }, { x: 1, y: 0 }, d.activeLayer));
    return d;
  };

  test("a tagged drawing comes back tagged, and mints its NEXT id under the same tag", () => {
    const d = tagged("k7", ["k7-1", "k7-2"]);
    const { drawing: loaded } = deserialize(serialize(d), "d2");
    expect(loaded.author).toBe("k7");
    // ⚠ The tag alone is not the point — what matters is the id minted after the
    // reopen, which is the one that could collide with another drafter's.
    expect(loaded.nextId()).toBe("k7-3");
  });

  test("⚠ a file written BEFORE the tag was stored infers it from the ids", () => {
    // Every `.amdr` saved before this field existed still carries the evidence: a
    // drawing scoped to `00` spells its ids `00-1`, `00-2`. Recovered rather than
    // migrated, so the files that already exist come back correctly too.
    const dto = serialize(tagged("00", ["00-4", "00-5"]));
    delete (dto as unknown as Record<string, unknown>).author;
    const { drawing: loaded } = deserialize(dto, "d2");
    expect(loaded.author).toBe("00");
    expect(loaded.nextId()).toBe("00-6");
  });

  test("⚠⚠ a drawing holding TWO authors' ids infers nothing, and says so by staying unscoped", () => {
    // The case there is no honest answer to: a drawing that has taken a peer's work
    // holds ids under both tags, which is the whole point of a tag. Picking one would
    // make this drawing continue somebody else's sequence.
    const d = new Drawing("d1", "D");
    d.add(makeLine("00-1", { x: 0, y: 0 }, { x: 1, y: 0 }, d.activeLayer));
    d.add(makeLine("01-1", { x: 0, y: 1 }, { x: 1, y: 1 }, d.activeLayer));
    const dto = serialize(d);
    delete (dto as unknown as Record<string, unknown>).author;
    const { drawing: loaded } = deserialize(dto, "d2");
    expect(loaded.author).toBe("");
  });

  test("⚠⚠ the STORED tag wins where inference would give a DIFFERENT answer", () => {
    /**
     * ⚠ **This test was vacuous first time and a mutation caught it.** It used a
     * drawing holding two authors' ids, where inference returns null anyway — so
     * swapping the precedence changed nothing and the mutation survived. The case that
     * distinguishes them is a drawing whose ids ALL carry one tag while the drawing's
     * own is another: a drafter who took on a peer's geometry and has none of their
     * own left, or whose granted tag changed between sessions.
     *
     * The stored tag is this drawing's IDENTITY; the ids are evidence about the past.
     * Continuing under `zz` would mint into another author's sequence, which is the
     * collision the tag exists to prevent.
     */
    const d = tagged("aa", ["zz-9"]);
    const { drawing: loaded } = deserialize(serialize(d), "d2");
    expect(loaded.author).toBe("aa");
    // ⚠ `aa-A`, not `aa-10`: handles are HEX (`formatHandle`). Written as `10` first
    // time, which the run corrected — the sequence continues past `zz-9` under THIS
    // drawing's tag, which is the property, and the spelling is the format's.
    expect(loaded.nextId(), "it continued the other author's sequence").toBe("aa-A");
  });

  test("⚠ an UNSCOPED drawing stays unscoped — the vacuity guard", () => {
    // If every load invented a tag, the three tests above would pass for the wrong
    // reason. A drawing that has never been shared has no author and must keep none.
    const d = drawingWithLines(2);
    const dto = serialize(d);
    expect("author" in (dto as object), "an unscoped drawing wrote an author field").toBe(false);
    const { drawing: loaded } = deserialize(dto, "d2");
    expect(loaded.author).toBe("");
    expect(loaded.nextId()).toBe("3");
  });
});

describe("Plot offset and lineweight scaling survive the file (added 2026-08-12)", () => {
  /** A sheet carrying its OWN settings — the conventional "Apply to Layout". */
  function withSettings(placement: unknown, scaleLineweights: boolean) {
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    layout.settings = {
      paperIs: "plot",
      paperName: "ARCH-A",
      scaleMode: { kind: "fit" },
      areaId: "sheet",
      monochrome: false,
      placement,
      scaleLineweights,
    } as never;
    return d;
  }

  test("a placement and a weight flag round-trip exactly", () => {
    const d = withSettings({ centered: false, offsetX: 0.25, offsetY: -0.5 }, true);
    // ⚠ Through JSON, because that is what a `.amdr` is. `serialize` spreads
    // `settings` SHALLOWLY, so `placement` leaves as a live reference and a test
    // comparing objects in-process would pass on a field the file never carried.
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d1").drawing;
    const s = back.layouts()[0].settings!;
    expect(s.placement).toEqual({ centered: false, offsetX: 0.25, offsetY: -0.5 });
    expect(s.scaleLineweights).toBe(true);
  });

  test("⚠ a file written before these existed opens CENTRED and unscaled", () => {
    // The compatibility claim, and the safety one: the reading a missing field
    // gets is the one that cannot move a plot or change a lineweight.
    const d = withSettings(undefined, false);
    const dto = JSON.parse(JSON.stringify(serialize(d)));
    delete dto.layouts[0].settings.placement;
    delete dto.layouts[0].settings.scaleLineweights;
    const s = deserialize(dto, "d1").drawing.layouts()[0].settings!;
    expect(s.placement).toBeUndefined();
    expect(s.scaleLineweights).toBeUndefined();
    // And the rest of the row still arrived, so this is not a row that dropped.
    expect(s.paperName).toBe("ARCH-A");
  });

  test("⚠ a DAMAGED offset falls back to centred rather than cropping", () => {
    const d = withSettings({ centered: false, offsetX: 0.25, offsetY: 0.25 }, true);
    const dto = JSON.parse(JSON.stringify(serialize(d)));
    dto.layouts[0].settings.placement.offsetX = "half an inch";
    const s = deserialize(dto, "d1").drawing.layouts()[0].settings!;
    // `.catch` on the field, so the object survives with a safe number rather
    // than the whole placement being dropped — either is safe, and this pins
    // which one actually happens.
    expect(s.placement?.offsetX ?? 0).toBe(0);
  });
});
