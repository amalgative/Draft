import { describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { defaultLevels } from "./datum/level";
import {
  BRACE_END_PARAMETER,
  BRACE_START_PARAMETER,
  braceRun,
  writeBraceEnd,
} from "./brace";
import { GRID_A_PARAMETER, GRID_B_PARAMETER } from "./column";
import {
  FOUNDATION_COLUMN_PARAMETER,
  FOUNDATION_KIND_PARAMETER,
  resolveFoundation,
} from "./foundation";
import {
  BEAM_SYSTEM_ANGLE_PARAMETER,
  BEAM_SYSTEM_PARAMETER,
  BEAM_SYSTEM_SPACING_PARAMETER,
  beamSystemRuns,
  isBeamSystem,
} from "./beamSystem";
import { STRUCTURAL_PARAMETER, isStructural, structuralElements } from "./structural";
import { emit, regenerate } from "./solve";
import { cellValue, makeSchedule, scheduleRows } from "../views/schedule";

function seededModel(): { model: ElementModel; g0: string; g1: string; gA: string; gB: string; l0: string; l1: string } {
  const model = new ElementModel(new IdMinter("st"));
  const levels = defaultLevels(() => model.mint());
  for (const l of levels) model.addLevel(l);
  const gA = model.mint();
  const gB = model.mint();
  const g1 = model.mint();
  model.addGrid({
    id: gA,
    name: "A",
    sequence: "letter",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 10000 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  model.addGrid({
    id: gB,
    name: "B",
    sequence: "letter",
    start: { x: 6000, y: 0 },
    end: { x: 6000, y: 10000 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  model.addGrid({
    id: g1,
    name: "1",
    sequence: "number",
    start: { x: 0, y: 0 },
    end: { x: 10000, y: 0 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  return { model, g0: g1, g1, gA, gB, l0: levels[0]!.id, l1: levels[1]!.id };
}

describe("Phase 3 structural completion — brace, foundation, beamSystem, structural flag", () => {
  it("resolves structural braces between columns and tracks grid movement automatically", () => {
    const { model, gA, gB, g1, l0 } = seededModel();
    const colType = model.mint();
    model.addType({ id: colType, category: "column", name: "C300", parameters: [], values: { sectionWidth: 300, sectionDepth: 300 } });
    const braceType = model.mint();
    model.addType({ id: braceType, category: "brace", name: "B150", parameters: [], values: { sectionWidth: 150, sectionDepth: 150 } });

    const c1 = model.mint();
    const c2 = model.mint();
    expect(
      model.addElement({
        id: c1,
        category: "column",
        typeId: colType,
        host: { kind: "grid", id: gA },
        level: l0,
        parameters: { [GRID_A_PARAMETER]: gA, [GRID_B_PARAMETER]: g1 },
      }),
    ).toBeNull();
    expect(
      model.addElement({
        id: c2,
        category: "column",
        typeId: colType,
        host: { kind: "grid", id: gB },
        level: l0,
        parameters: { [GRID_A_PARAMETER]: gB, [GRID_B_PARAMETER]: g1 },
      }),
    ).toBeNull();

    const brId = model.mint();
    const brace = {
      id: brId,
      category: "brace" as const,
      typeId: braceType,
      host: { kind: "level" as const, id: l0 },
      level: l0,
      parameters: {
        [BRACE_START_PARAMETER]: writeBraceEnd({ kind: "column", columnId: c1, at: "base" }),
        [BRACE_END_PARAMETER]: writeBraceEnd({ kind: "column", columnId: c2, at: "top" }),
      },
    };
    expect(model.addElement(brace)).toBeNull();

    const r1 = braceRun(model, brace);
    expect("refusal" in r1).toBe(false);
    if ("length" in r1) {
      expect(r1.a).toEqual({ x: 0, y: 0, z: 0 });
      expect(r1.b).toEqual({ x: 6000, y: 0, z: model.level(model.levels()[1]!.id)!.elevation });
    }

    // Move Grid B to X = 8000 -> brace automatically stretches with column C2.
    model.grid(gB)!.start = { x: 8000, y: 0 };
    model.grid(gB)!.end = { x: 8000, y: 10000 };
    const r2 = braceRun(model, brace);
    expect("length" in r2 && r2.b.x === 8000).toBe(true);

    const emitted = emit(model, brace);
    expect(emitted.refusal).toBeNull();
    expect(emitted.entities.some((e) => e.type === "solid")).toBe(true);
    expect(emitted.entities.some((e) => e.type === "line")).toBe(true);
  });

  it("emits pad, strip, and slab foundations with negative extrusion below level", () => {
    const { model, gA, g1, l0 } = seededModel();
    const colType = model.mint();
    model.addType({ id: colType, category: "column", name: "C300", parameters: [], values: {} });
    const fndType = model.mint();
    model.addType({ id: fndType, category: "foundation", name: "FND", parameters: [], values: {} });
    const wallType = model.mint();
    model.addType({ id: wallType, category: "wall", name: "W200", parameters: [], values: { thickness: 200 } });

    const colId = model.mint();
    model.addElement({
      id: colId,
      category: "column",
      typeId: colType,
      host: { kind: "grid", id: gA },
      level: l0,
      parameters: { [GRID_A_PARAMETER]: gA, [GRID_B_PARAMETER]: g1 },
    });

    const pad = {
      id: model.mint(),
      category: "foundation" as const,
      typeId: fndType,
      host: { kind: "element" as const, id: colId },
      level: l0,
      parameters: { [FOUNDATION_KIND_PARAMETER]: "pad", [FOUNDATION_COLUMN_PARAMETER]: colId, width: 1600, depth: 1200, thickness: 450 },
    };
    expect(model.addElement(pad)).toBeNull();
    const padGeom = resolveFoundation(model, pad);
    expect("loop" in padGeom && padGeom.top === 0 && padGeom.base === -450).toBe(true);

    const wallId = model.mint();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    const strip = {
      id: model.mint(),
      category: "foundation" as const,
      typeId: fndType,
      host: { kind: "element" as const, id: wallId },
      level: l0,
      parameters: { [FOUNDATION_KIND_PARAMETER]: "strip", width: 800, thickness: 300 },
    };
    expect(model.addElement(strip)).toBeNull();
    expect(emit(model, strip).entities.some((e) => e.type === "solid")).toBe(true);

    const mat = {
      id: model.mint(),
      category: "foundation" as const,
      typeId: fndType,
      host: { kind: "level" as const, id: l0 },
      level: l0,
      location: {
        kind: "boundary" as const,
        points: [
          { x: 0, y: 0 },
          { x: 5000, y: 0 },
          { x: 5000, y: 4000 },
          { x: 0, y: 4000 },
        ],
      },
      parameters: { [FOUNDATION_KIND_PARAMETER]: "slab", thickness: 500 },
    };
    expect(model.addElement(mat)).toBeNull();
    const regen = regenerate(model);
    expect(regen.entities.filter((e) => e.generatedBy?.includes(mat.id)).length).toBe(5);
  });

  it("generates parallel joist runs across rectangular and rotated beamSystem bays", () => {
    const { model, l0 } = seededModel();
    const beamType = model.mint();
    model.addType({ id: beamType, category: "beam", name: "J200", parameters: [], values: { sectionWidth: 100, sectionDepth: 250 } });
    const sys = {
      id: model.mint(),
      category: "beam" as const,
      typeId: beamType,
      host: { kind: "level" as const, id: l0 },
      level: l0,
      location: {
        kind: "boundary" as const,
        points: [
          { x: 0, y: 0 },
          { x: 6000, y: 0 },
          { x: 6000, y: 4800 },
          { x: 0, y: 4800 },
        ],
      },
      parameters: {
        [BEAM_SYSTEM_PARAMETER]: true,
        [BEAM_SYSTEM_SPACING_PARAMETER]: 1200,
        [BEAM_SYSTEM_ANGLE_PARAMETER]: 0,
      },
    };
    expect(isBeamSystem(sys)).toBe(true);
    expect(model.addElement(sys)).toBeNull();

    const runsRes = beamSystemRuns(model, sys);
    expect("runs" in runsRes).toBe(true);
    if ("runs" in runsRes) {
      expect(runsRes.runs).toHaveLength(4);
      expect(runsRes.runs[0]!.length).toBeCloseTo(6000, 6);
    }

    const out = emit(model, sys);
    expect(out.refusal).toBeNull();
    expect(out.entities.filter((e) => e.type === "solid")).toHaveLength(4);
    expect(out.entities.filter((e) => e.type === "line")).toHaveLength(4);
  });

  it("tracks structural membership on inherently structural categories and flagged walls/floors", () => {
    const { model, l0 } = seededModel();
    const wallType = model.mint();
    model.addType({ id: wallType, category: "wall", name: "Shear Wall", parameters: [], values: { thickness: 250 } });
    const braceType = model.mint();
    model.addType({ id: braceType, category: "brace", name: "Brace", parameters: [], values: {} });

    const archWall = {
      id: model.mint(),
      category: "wall" as const,
      typeId: wallType,
      host: { kind: "level" as const, id: l0 },
      level: l0,
      location: { kind: "line" as const, start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: {},
    };
    const structWall = {
      id: model.mint(),
      category: "wall" as const,
      typeId: wallType,
      host: { kind: "level" as const, id: l0 },
      level: l0,
      location: { kind: "line" as const, start: { x: 0, y: 3000 }, end: { x: 3000, y: 3000 } },
      parameters: { [STRUCTURAL_PARAMETER]: true },
    };
    model.addElement(archWall);
    model.addElement(structWall);

    expect(isStructural(model, archWall)).toBe(false);
    expect(isStructural(model, structWall)).toBe(true);
    expect(structuralElements(model).map((e) => e.id)).toEqual([structWall.id]);
    expect(cellValue(model, structWall, "structural")).toBe(true);

    const sched = makeSchedule("wall", ["id", "structural"]);
    const rows = scheduleRows(model, sched, model.elements());
    expect(rows.groups[0]!.rows.map((r) => r.cells.structural)).toEqual([false, true]);
  });
});
