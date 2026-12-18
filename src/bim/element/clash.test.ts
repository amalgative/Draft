import { describe, expect, it } from "vitest";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { END_A_PARAMETER, END_B_PARAMETER, OFFSET_PARAMETER, SECTION_DEPTH_PARAMETER, SECTION_WIDTH_PARAMETER, writeEnd } from "./beam";
import { detectBimClashes } from "./clash";
import { GRID_A_PARAMETER, GRID_B_PARAMETER } from "./column";
import { defaultLevels } from "./datum/level";
import { FOUNDATION_COLUMN_PARAMETER, FOUNDATION_KIND_PARAMETER } from "./foundation";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, WIDTH_PARAMETER } from "./opening";

describe("BIM 3D clash detection", () => {
  it("detects overlapping beam/wall clashes and skips intentional hosted pairs", async () => {
    const model = new ElementModel(new IdMinter("cl"));
    for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
    const g0 = model.levels()[0]!;

    const gA = model.mint();
    const gB = model.mint();
    model.addGrid({
      id: gA,
      name: "A",
      sequence: "letter",
      start: { x: 0, y: -1000 },
      end: { x: 0, y: 4000 },
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    model.addGrid({
      id: gB,
      name: "1",
      sequence: "number",
      start: { x: -1000, y: 0 },
      end: { x: 4000, y: 0 },
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });

    const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Wall 200", [], { thickness: 200 });
    const doorType = ensureDefaultElementTypeFromModel(model, "door", "Door 900", [], {
      [WIDTH_PARAMETER]: 900,
      [HEIGHT_PARAMETER]: 2100,
    });
    const beamType = ensureDefaultElementTypeFromModel(model, "beam", "W300", [], {
      [SECTION_WIDTH_PARAMETER]: 200,
      [SECTION_DEPTH_PARAMETER]: 300,
    });
    const colType = ensureDefaultElementTypeFromModel(model, "column", "Col 300", [], {
      sectionWidth: 300,
      sectionDepth: 300,
    });
    const fndType = ensureDefaultElementTypeFromModel(model, "foundation", "Pad 1200", [], {
      [FOUNDATION_KIND_PARAMETER]: "pad",
    });

    const wallId = model.mint();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: g0.id },
      level: g0.id,
      location: { kind: "line", start: { x: 0, y: 1500 }, end: { x: 5000, y: 1500 } },
      parameters: { height: 3000 },
    });
    // Hosted door inside wall — intentional relation, never a clash
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: wallId },
      level: g0.id,
      parameters: { [DISTANCE_PARAMETER]: 2500 },
    });

    // Beam crossing right through the solid wall section at x=1000 (away from the doorway at x=2500) -> REAL CLASH
    const beamId = model.mint();
    model.addElement({
      id: beamId,
      category: "beam",
      typeId: beamType,
      host: { kind: "level", id: g0.id },
      level: g0.id,
      location: { kind: "line", start: { x: 1000, y: 500 }, end: { x: 1000, y: 2500 } },
      parameters: {
        [END_A_PARAMETER]: writeEnd({ kind: "point", at: { x: 1000, y: 500 } }),
        [END_B_PARAMETER]: writeEnd({ kind: "point", at: { x: 1000, y: 2500 } }),
        [OFFSET_PARAMETER]: 1800,
      },
    });

    // Column + foundation sitting directly beneath it -> intentional relation, never a clash
    const colId = model.mint();
    model.addElement({
      id: colId,
      category: "column",
      typeId: colType,
      host: { kind: "level", id: g0.id },
      level: g0.id,
      parameters: { [GRID_A_PARAMETER]: gA, [GRID_B_PARAMETER]: gB },
    });
    model.addElement({
      id: model.mint(),
      category: "foundation",
      typeId: fndType,
      host: { kind: "level", id: g0.id },
      level: g0.id,
      parameters: { [FOUNDATION_COLUMN_PARAMETER]: colId },
    });

    const clashes = await detectBimClashes(model);
    expect(clashes.length).toBe(1);
    expect(new Set([clashes[0]!.elementA, clashes[0]!.elementB])).toEqual(new Set([wallId, beamId]));
    expect(clashes[0]!.volumeMm3).toBeGreaterThan(1000);
  });
});
