/**
 * `.ambd` round-trip — **Phase 0's exit gate** (plan.md §8: *"a level and a grid exist,
 * save and reopen"*).
 *
 * **NEW in Build.**
 */

import { describe, expect, it } from "vitest";
import {
  AMBD_SCHEMA_VERSION,
  ModelDocumentSchema,
  dropReport,
  emptyModelDocument,
  fromDocument,
  toDocument,
  totalDrops,
} from "./ambd";
import { ElementModel } from "../element/model";
import { regenerate } from "../element/solve";
import { IdMinter } from "../element/ids";
import type { Level } from "../element/datum/level";
import type { Grid } from "../element/datum/grid";
import type { Point } from "../../engine/geometry/vec";

let currentModel: ElementModel;
const activeModel = () => currentModel;
const setModel = (m: ElementModel) => {
  currentModel = m;
};
const newModel = (prefix: string) => new ElementModel(new IdMinter(prefix));
function createLevel(name: string, elevation: number): { level: Level } | { refused: string } {
  const level: Level = { id: currentModel.mint(), name, elevation, story: true, generatesPlan: true };
  currentModel.addLevel(level);
  return { level };
}
function createGrid(start: Point, end: Point): { grid: Grid } | { refused: string } {
  const grid: Grid = {
    id: currentModel.mint(),
    name: "A",
    sequence: "letter",
    start,
    end,
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  };
  currentModel.addGrid(grid);
  return { grid };
}

/** A model with a level and a grid, built through the real commands. */
function modelWithDatums() {
  setModel(newModel("test"));
  const level = createLevel("Ground", 0);
  const grid = createGrid({ x: 0, y: 0 }, { x: 10000, y: 0 });
  if ("refused" in level) throw new Error(level.refused);
  if ("refused" in grid) throw new Error(grid.refused);
  return { level: level.level, grid: grid.grid };
}

describe("the Phase 0 exit gate — a level and a grid survive save and reopen", () => {
  it("round-trips a level and a grid", () => {
    const { level, grid } = modelWithDatums();
    // The active model — the one the real commands wrote into.
    const doc = toDocument(activeModel(), "Round trip");

    const parsed = ModelDocumentSchema.safeParse(JSON.parse(JSON.stringify(doc)));
    expect(parsed.success).toBe(true);

    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);
    expect(dropReport(drops)).toBeNull();

    expect(reopened.levels().map((l) => l.name)).toContain(level.name);
    expect(reopened.grids().map((g) => g.name)).toContain(grid.name);
    expect(reopened.level(level.id)?.elevation).toBe(0);
    expect(reopened.grid(grid.id)?.end.x).toBe(10000);
  });

  it("carries the client prefix and the id high-water mark (B14, invariant 7)", () => {
    modelWithDatums();
    const doc = toDocument(activeModel(), "Ids");
    expect(doc.clientPrefix).toBe("test");
    expect(doc.idSequence).toBeGreaterThan(0);

    const { model: reopened } = fromDocument(doc);
    // ⚠ The whole point: a reopened model must not remint an id that is already used.
    const before = new Set(reopened.allIds());
    const minted = reopened.mint();
    expect(before.has(minted)).toBe(false);
  });

  it("an empty document has §2.1's two default levels and nothing else", () => {
    const doc = emptyModelDocument("New", "local");
    expect(doc.version).toBe(AMBD_SCHEMA_VERSION);
    expect(doc.levels).toHaveLength(2);
    expect(doc.grids).toEqual([]);
    expect(doc.elements).toEqual([]);
  });
});

describe("⚠ a BUILDING survives save and reopen — not merely its datums", () => {
  /**
   * ⚠ **The gate above passed while this failed, and the gap is the lesson.** Phase 0's
   * exit gate is *"a level and a grid exist, save and reopen"* — and a level and a grid
   * are not elements, so neither passes through `ElementSchema`. `ElementSchema` declared
   * no `location`, a zod object strips what it does not declare, and so **every wall in
   * every saved model came back with no location line** and drew nothing.
   *
   * ⚠ **The pre-existing round-trip tests could not have caught it**: the wall and door
   * they build carry no `location`, so the field that was dropped was never there. That is
   * green by vacuum, the same shape as `alias15.test.ts` parsing an alias table that does
   * not exist (`ENGINE_FORK.md` §4).
   *
   * ⚠ **So this asserts GEOMETRY after the reopen, not the field.** Asserting
   * `location` survived would check the one thing I already knew to look for; regenerating
   * checks what the user actually loses, and it fails for a location dropped in any future
   * way — a renamed key, a stricter schema, a lossy Rust column.
   */
  it("regenerates geometry after a reopen (the assertion that catches a dropped location)", () => {
    const minted = new IdMinter("bld");
    const model = new ElementModel(minted);
    const levelId = minted.next();
    model.addLevel({ id: levelId, name: "Ground", elevation: 0, story: true, generatesPlan: true });
    const typeId = minted.next();
    model.addType({
      id: typeId,
      category: "wall",
      name: "Generic 200",
      parameters: [{ name: "thickness", kind: "length", binding: "type" }],
      values: { thickness: 200 },
    });
    const wallId = minted.next();
    expect(
      model.addElement({
        id: wallId,
        category: "wall",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
        parameters: {},
      }),
    ).toBeNull();

    const drawn = regenerate(model).entities.length;
    expect(drawn).toBeGreaterThan(0);

    // Through the real gate `model.load` uses, including a JSON hop — a structuredClone
    // would keep shapes zod would strip.
    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Building"))),
    );
    expect(parsed.success).toBe(true);
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);

    const after = regenerate(reopened);
    expect(after.reports).toEqual([]);
    expect(after.entities.length).toBe(drawn);
  });

  it("keeps an element with no location distinguishable from one that lost it", () => {
    // ⚠ A door is positioned by its host and legitimately has no location (§5.1). If
    // `location` were ever given a default, a wall that lost its line would become
    // indistinguishable from a door that never had one.
    const minted = new IdMinter("dor");
    const model = new ElementModel(minted);
    const levelId = minted.next();
    model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
    const wallType = minted.next();
    const doorType = minted.next();
    model.addType({ id: wallType, category: "wall", name: "W", parameters: [], values: {} });
    model.addType({ id: doorType, category: "door", name: "D", parameters: [], values: {} });
    const wallId = minted.next();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 1000, y: 0 } },
      parameters: {},
    });
    const doorId = minted.next();
    model.addElement({
      id: doorId,
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: wallId },
      level: levelId,
      parameters: {},
    });

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Mixed"))),
    );
    const { model: reopened } = fromDocument(parsed.data!);
    expect(reopened.element(wallId)?.location).toEqual({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 1000, y: 0 },
    });
    expect(reopened.element(doorId)?.location).toBeUndefined();
  });

  it("round-trips an arc and a boundary location, which no element emits yet", () => {
    // ⚠ Written now rather than when curved walls land: §4.1 says a location line is
    // "straight or arc" and §6.1 gives a floor a boundary sketch, so a file may already
    // contain either. A schema that parsed only `line` would drop them at the moment the
    // feature shipped, in a build nobody would think to re-test the reader on.
    const minted = new IdMinter("crv");
    const model = new ElementModel(minted);
    const levelId = minted.next();
    model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
    const wallType = minted.next();
    const floorType = minted.next();
    model.addType({ id: wallType, category: "wall", name: "W", parameters: [], values: {} });
    model.addType({ id: floorType, category: "floor", name: "F", parameters: [], values: {} });
    const arcWall = minted.next();
    model.addElement({
      id: arcWall,
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "arc", center: { x: 0, y: 0 }, radius: 3000, startAngle: 0, endAngle: 1.5 },
      parameters: {},
    });
    const floor = minted.next();
    model.addElement({
      id: floor,
      category: "floor",
      typeId: floorType,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 1000, y: 0 },
          { x: 1000, y: 1000 },
        ],
      },
      parameters: {},
    });

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Curves"))),
    );
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);
    expect(reopened.element(arcWall)?.location).toMatchObject({ kind: "arc", radius: 3000 });
    expect(reopened.element(floor)?.location).toMatchObject({ kind: "boundary" });
  });
});

describe("a malformed row is dropped and COUNTED, never the whole document", () => {
  it("drops one bad grid and keeps the building", () => {
    const doc = emptyModelDocument("Lenient", "local") as unknown as Record<string, unknown>;
    doc.grids = [
      // A grid a newer build wrote with a string where a boolean belongs.
      { id: "g1", name: "A", sequence: "letter", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, bubbleStart: "yes", bubbleEnd: true, bottomLevelId: null, topLevelId: null },
    ];
    const parsed = ModelDocumentSchema.safeParse(doc);
    // ⚠ The document still PARSES. This is the assertion that matters: a plain
    // z.array() would have failed here and refused to open the model.
    expect(parsed.success).toBe(true);

    const { model, drops } = fromDocument(parsed.data!);
    expect(drops.grids).toBe(1);
    expect(model.levels()).toHaveLength(2); // the rest of the file survived
    expect(dropReport(drops)).toContain("1 grids");
  });
});

describe("what the file does NOT contain", () => {
  it("has no field for emitted geometry (invariant 11)", () => {
    const doc = emptyModelDocument("None", "local");
    // ⚠ Guards a decision, not a shape: emitted entities are derived and regenerate
    // deterministically, so persisting them would store a second copy that disagrees
    // with the first the day a solver is fixed. A future `entities` key here would mean
    // that decision was reversed without anyone saying so.
    expect(Object.keys(doc)).not.toContain("entities");
    expect(Object.keys(doc)).not.toContain("solids");
  });

  it("persists mutes but has no schema for issues (B17)", () => {
    const doc = emptyModelDocument("Mutes", "local");
    expect(Object.keys(doc)).toContain("mutes");
    expect(Object.keys(doc)).not.toContain("issues");
  });
});

describe("hosted elements survive a file whose rows are in the wrong order", () => {
  it("adds a host before the thing it hosts, whatever the row order", () => {
    const minted = new IdMinter("ord");
    const model = new ElementModel(minted);
    const levelId = minted.next();
    model.addLevel({
      id: levelId,
      name: "L0",
      elevation: 0,
      story: true,
      generatesPlan: true,
    });
    const wallTypeId = minted.next();
    const doorTypeId = minted.next();
    model.addType({ id: wallTypeId, category: "wall", name: "W", parameters: [], values: {} });
    model.addType({ id: doorTypeId, category: "door", name: "D", parameters: [], values: {} });
    const wallId = minted.next();
    const doorId = minted.next();
    expect(
      model.addElement({
        id: wallId,
        category: "wall",
        typeId: wallTypeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        parameters: {},
      }),
    ).toBeNull();
    expect(
      model.addElement({
        id: doorId,
        category: "door",
        typeId: doorTypeId,
        host: { kind: "element", id: wallId },
        level: levelId,
        parameters: {},
      }),
    ).toBeNull();

    const doc = toDocument(model, "Order");
    // Reverse the element rows so the door comes before its wall — which is exactly
    // what a single-pass reader would refuse.
    doc.elements = [...doc.elements].reverse();

    const { model: reopened, drops } = fromDocument(doc);
    expect(drops.refused).toEqual([]);
    expect(reopened.element(doorId)?.host).toEqual({ kind: "element", id: wallId });
  });
});

describe("⚠⚠ §15.1's PHASES survive save and reopen — the thirteenth defect", () => {
  /**
   * **Found 2026-07-31 by asking what §14.4's Manage link needs**, which is the same way three
   * earlier defects turned up: `ModelDocumentSchema` had no `phases` row at all, so every model
   * saved since Phase 4 reopened with none.
   *
   * ⚠⚠ **The guard could not have caught this and it is worth knowing why.** `NothingUnpersisted`
   * protects a persisted shape from losing a FIELD; here the whole COLLECTION was absent, and
   * there was no schema for a guard to be attached to. **A shape with no schema has no guard, so
   * "every persisted shape is guarded" is only as good as the list of shapes.**
   *
   * ⚠ **It was worse than losing the phases.** An element's phase assignment lives in its
   * PARAMETERS and did persist — so a reopened building carried elements pointing at phase ids
   * that no longer existed, and §15.1's three plans silently collapsed into one.
   */
  function modelWithPhases() {
    setModel(newModel("phases"));
    const m = activeModel();
    // ⚠ Orders 10 and 20, not 0 and 1 — an `order` read as an array INDEX gives 0 and 1 for any
    // two phases, so index-shaped fixtures cannot tell the two apart (HANDOFF lesson 5).
    const existing = m.mint();
    const proposed = m.mint();
    expect(m.addPhase({ id: existing, name: "Existing", order: 10 })).toBeNull();
    expect(m.addPhase({ id: proposed, name: "Proposed", order: 20 })).toBeNull();
    return { m, existing, proposed };
  }

  it("brings back every phase, with its name and its ORDER", () => {
    const { m, existing, proposed } = modelWithPhases();
    const { model: reopened, drops } = fromDocument(
      JSON.parse(JSON.stringify(toDocument(m, "Phases"))),
    );
    expect(totalDrops(drops)).toBe(0);
    expect(reopened.phases().map((p) => [p.name, p.order])).toEqual([
      ["Existing", 10],
      ["Proposed", 20],
    ]);
    expect(reopened.phase(existing)?.name).toBe("Existing");
    expect(reopened.phase(proposed)?.name).toBe("Proposed");
  });

  it("⚠⚠ an ELEMENT's phase still resolves to a NAME after reopen — §18.3's shared vocabulary", () => {
    // The assertion that matters, rather than "a row survived": §18.3 says a Build phase and a
    // Manage phase are the same NAME, so a phase id that resolves to nothing is the link broken
    // at its one point of contact. Before the fix this returned undefined.
    const { m, existing } = modelWithPhases();
    const levelId = m.mint();
    m.addLevel({ id: levelId, name: "Ground", elevation: 0, story: true, generatesPlan: true });
    const typeId = m.mint();
    m.addType({ id: typeId, name: "Wall", category: "wall", parameters: [], values: {} });
    const wallId = m.mint();
    expect(
      m.addElement({
        id: wallId,
        category: "wall",
        typeId,
        host: { kind: "level", id: levelId },
        level: levelId,
        parameters: { phaseCreated: existing },
        location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      }),
    ).toBeNull();

    const { model: reopened } = fromDocument(JSON.parse(JSON.stringify(toDocument(m, "P"))));
    const created = reopened.element(wallId)!.parameters["phaseCreated"] as string;
    expect(reopened.phase(created)?.name).toBe("Existing");
  });

  it("⚠ a file written BEFORE phases existed still opens, with none", () => {
    // `.default([])`'s real job. Every `.ambd` written between Phase 4 and today genuinely has
    // no `phases` key, and refusing those would lose a building over a field nothing draws.
    const { m } = modelWithPhases();
    const raw = JSON.parse(JSON.stringify(toDocument(m, "Old"))) as Record<string, unknown>;
    delete raw.phases;
    const parsed = ModelDocumentSchema.parse(raw);
    expect(parsed.phases).toEqual([]);
  });

  it("⚠ §15.1's phase FILTERS are re-seeded rather than stored, and still resolve", () => {
    // The control for the decision NOT to persist them: they are derived defaults (B17's split),
    // so a view naming one still finds it after a reopen even though no row was written. ⚠ If
    // a filter ever becomes editable it becomes AUTHORED, and this test should start failing to
    // be the reminder — see `PhaseSchema`'s note.
    const { m } = modelWithPhases();
    const before = m.phaseFilters().map((f) => f.id);
    const { model: reopened } = fromDocument(JSON.parse(JSON.stringify(toDocument(m, "F"))));
    expect(reopened.phaseFilters().map((f) => f.id)).toEqual(before);
    expect(before.length).toBe(4);
  });
});
