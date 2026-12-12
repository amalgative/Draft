import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import {
  makeCircle,
  makeLine,
  DEFAULT_APPEARANCE,
  type ArrayEntity,
  type Entity,
  type HatchEntity,
  type SolidEntity,
} from "../engine/scene/entity";
import { makeHatchFields } from "../engine/scene/hatch";
import { loopOf } from "../engine/hatch/boundary";
import { pt } from "../engine/geometry/vec";
import { serialize, deserialize } from "./amdr";
import { PAPER_SIZES } from "../engine/scene/layout";

/**
 * ⚠⚠⚠ **THE BATCH-DERIVE SHAPE, HUNTED ACROSS EVERY TYPE THAT HAS IT.**
 *
 * `io/associativitySurvivesLoadOrder.test.ts` guards ONE instance: a dimension
 * saved before the geometry it measures came back de-associated. The shape is
 * general — *a batch deriving entities one at a time, where a later entity is
 * an earlier one's referent* — and `registerDependencies` gives edges to **five
 * entity types**: `dimension`, `hatch`, `blockref`, `array`, `solid`. The
 * dimension was guarded. **The other four were not tested at all.**
 *
 * ⚠ **`derive()` also has exactly five branches and THEY ARE NOT THE SAME
 * FIVE** — `blockref`, `array`, `dimension`, `hatch`, `table`. The two lists
 * overlap in four and disagree at both ends, and the disagreement is the whole
 * finding: `solid` has edges but is never derived at add, `table` is derived at
 * add but has no edges. Counting either list and assuming it answers for the
 * other gets both `solid` and `table` wrong.
 *
 * ⚠ The sweep was done by MEASUREMENT, not by reading `derive()`. Every kind
 * below was built into a batch in the adverse order and compared against the
 * same batch in the safe order, first with the two-pass fix in place and then
 * with it reverted. Two kinds moved.
 *
 * ## What is order-SENSITIVE, and what the loss is
 *
 * | kind | reads | what one pass loses |
 * |---|---|---|
 * | dimension | `dimensionSources` | its refs — guarded next door |
 * | **hatch** | `boundaryIds` | **an island, silently: `resolveLoops` drops boundaries it cannot find INDIVIDUALLY and keeps the rest** |
 * | **array** | `sourceIds`, `pathId` | **its base point, computed from only the sources that had arrived — so every placement moves** |
 *
 * ## What is order-INDEPENDENT, and why it is not the two-pass fix that saves it
 *
 * **Solids are not in `derive()` at all** — no sweep, boolean, loft, extrusion
 * or revolution recomputes as it is added, so its cached section survives any
 * order, and `registerDependencies` stores edges by id without looking anything
 * up. **Block references and tables read TABLES, not entities**, and
 * `deserialize` calls `setBlocks` before `addMany`. Measured, not assumed: with
 * the two-pass fix reverted, the extrusion below was unchanged in both orders.
 *
 * ⚠⚠ **That is a claim about the mechanism, and mechanisms move.** The solid
 * case below therefore asserts the INVARIANT — a solid added before its profile
 * still follows it — rather than "nothing derives a solid". If somebody teaches
 * `derive()` about solids, that test is the one that has to be looked at.
 *
 * ## ⚠ Partial resolution is the difference, and it is why "keeps the previous
 * ## value when it finds nothing" did not save these
 *
 * `resolveLoops` and `rederiveArray` BOTH have a total-failure fallback, and
 * both are correct: a hatch whose whole boundary is gone keeps its loops, an
 * array with no sources left keeps itself. Neither fallback fires here.
 * **In a batch the referents are not all missing — they are missing one at a
 * time**, and a partial answer looks like a successful recompute to every
 * check either function makes.
 *
 * ## ⚠⚠ And nothing recomputes them afterwards
 *
 * `addMany` propagates from the ids it just added, and `invalidate` excludes
 * the SEEDS — *"they are the change, not a consequence of it"*. The hatch and
 * the array are in that seed set, so the damaged value is what the drawing
 * opens with and what the next save writes. It heals only if the drafter later
 * edits a boundary or a source, which they have no reason to do.
 */

const RADIUS_OUTER = 100;
const RADIUS_ISLAND = 10;

/** The entity array the file actually carries, wherever the schema puts it. */
function entityRows(dto: Record<string, unknown>): Record<string, unknown>[] {
  const spaces = dto.spaces as { entities?: Record<string, unknown>[] }[] | undefined;
  const rows = spaces?.[0]?.entities ?? (dto.entities as Record<string, unknown>[] | undefined);
  expect(rows, "the DTO has no entity array where this test looks — the schema moved").toBeDefined();
  return rows as Record<string, unknown>[];
}

/**
 * Save, move the row of `type` to `to`, reopen.
 *
 * ⚠ The MIDDLE, not the front, and that is the whole point for these two kinds.
 * A dimension breaks when it precedes its only referent; a hatch and an array
 * have SEVERAL, so the damaging position is between them — before the front,
 * `resolveLoops` finds nothing and its total-failure fallback correctly saves
 * the loops.
 */
function saveReorderReopen(
  d: Drawing,
  type: string,
  to: number,
): Drawing {
  const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
  const rows = entityRows(dto);
  const at = rows.findIndex((r) => r.type === type);
  expect(at, `no ${type} row in the file — this test is aimed at nothing`).toBeGreaterThan(-1);
  const [row] = rows.splice(at, 1);
  rows.splice(to, 0, row);
  expect(rows[to].type, "the row did not land where this test put it").toBe(type);
  return deserialize(dto, "d2").drawing;
}

// --- hatch ----------------------------------------------------------------

function drawingWithHatch(): { d: Drawing; hatchId: string; islandId: string } {
  const d = new Drawing("d1", "Drawing1");
  const outerId = d.nextId();
  const islandId = d.nextId();
  const hatchId = d.nextId();
  const outer = makeCircle(outerId, pt(0, 0), RADIUS_OUTER, d.activeLayer);
  const island = makeCircle(islandId, pt(0, 0), RADIUS_ISLAND, d.activeLayer);
  const hatch: HatchEntity = {
    id: hatchId,
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([outerId, islandId], [loopOf(outer)!, loopOf(island)!], {}),
  };
  d.addMany([outer, island, hatch]);
  return { d, hatchId, islandId };
}

describe("⛔ a HATCH keeps every island whatever order the file lists entities in", () => {
  /**
   * ⚠ The control, and it carries the weight: if the hatch had only one loop in
   * the ordinary case too, the test below would pass on a drawing that never
   * had an island.
   */
  it("⚠ CONTROL — boundaries first: the hatch loads with both loops", () => {
    const { d, hatchId } = drawingWithHatch();
    const loaded = saveReorderReopen(d, "hatch", 2).get(hatchId) as HatchEntity;
    expect(loaded, "the hatch did not survive the round trip at all").toBeDefined();
    expect(loaded.loops.length).toBe(2);
  });

  it("⛔ HATCH BETWEEN ITS BOUNDARIES — the island survives", () => {
    const { d, hatchId } = drawingWithHatch();
    const loaded = saveReorderReopen(d, "hatch", 1).get(hatchId) as HatchEntity;
    expect(
      loaded.loops.length,
      "the hatch came back with one loop instead of two. `resolveLoops` drops a boundary it " +
        "cannot find and KEEPS the rest, so a hatch listed between its outer boundary and its " +
        "island loses the island and fills it — and for a WIPEOUT that means a mask covering " +
        "drawing the drafter never masked. Nothing recomputes it afterwards: the hatch is one " +
        "of `addMany`'s own seeds.",
    ).toBe(2);
  });

  /**
   * ⚠⚠ The invariant rather than the symptom. Asserting only "two loops" would
   * pass on a fix that produced two loops of the wrong size.
   */
  it("⛔ both orders load to the same hatch", () => {
    const a = drawingWithHatch();
    const b = drawingWithHatch();
    expect((saveReorderReopen(b.d, "hatch", 1).get(b.hatchId) as HatchEntity).loops).toEqual(
      (saveReorderReopen(a.d, "hatch", 2).get(a.hatchId) as HatchEntity).loops,
    );
  });

  /**
   * ⚠ `boundaryIds` survives EITHER way — the ids are copied, not resolved — so
   * a hatch that has lost an island still looks perfectly associative. That is
   * what makes this silent, and it is why the assertion above is about `loops`.
   */
  it("⚠ and the damage is invisible in boundaryIds, which is why it is silent", () => {
    const { d, hatchId } = drawingWithHatch();
    const loaded = saveReorderReopen(d, "hatch", 1).get(hatchId) as HatchEntity;
    expect(loaded.boundaryIds.length).toBe(2);
  });
});

// --- array ----------------------------------------------------------------

const SRC_A_X = 0;
const SRC_B_X = 100;
/** Both sources present, so the bounds centre is the midpoint of the pair. */
const CENTRE_OF_BOTH = 55;

function drawingWithArray(): { d: Drawing; arrayId: string } {
  const d = new Drawing("d1", "Drawing1");
  const aId = d.nextId();
  const bId = d.nextId();
  const arrayId = d.nextId();
  const a = makeLine(aId, pt(SRC_A_X, 0), pt(SRC_A_X + 10, 0), d.activeLayer);
  const b = makeLine(bId, pt(SRC_B_X, 0), pt(SRC_B_X + 10, 0), d.activeLayer);
  const array: ArrayEntity = {
    id: arrayId,
    type: "array",
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(CENTRE_OF_BOTH, 0),
    sourceIds: [aId, bId],
    params: {
      kind: "rectangular",
      columns: 2,
      rows: 1,
      columnSpacing: 500,
      rowSpacing: 0,
      angle: 0,
    },
    placements: [],
  };
  d.addMany([a, b, array]);
  return { d, arrayId };
}

describe("⛔ an ARRAY keeps its base point whatever order the file lists entities in", () => {
  it("⚠ CONTROL — sources first: the array's base point is the centre of both", () => {
    const { d, arrayId } = drawingWithArray();
    const loaded = saveReorderReopen(d, "array", 2).get(arrayId) as ArrayEntity;
    expect(loaded, "the array did not survive the round trip at all").toBeDefined();
    expect(loaded.at.x).toBeCloseTo(CENTRE_OF_BOTH);
  });

  it("⛔ ARRAY BETWEEN ITS SOURCES — the base point is still the centre of both", () => {
    const { d, arrayId } = drawingWithArray();
    const loaded = saveReorderReopen(d, "array", 1).get(arrayId) as ArrayEntity;
    expect(
      loaded.at.x,
      "the array's base point was recomputed from only the sources that had arrived, so it " +
        "landed on the first source instead of the centre of the pair — and every placement is " +
        "measured from it. The items draw somewhere the drafter never put them, the file is " +
        "re-saved that way, and `sourceIds` still lists both so nothing looks wrong.",
    ).toBeCloseTo(CENTRE_OF_BOTH);
  });

  it("⛔ both orders load to the same array", () => {
    const a = drawingWithArray();
    const b = drawingWithArray();
    const first = saveReorderReopen(a.d, "array", 2).get(a.arrayId) as ArrayEntity;
    const second = saveReorderReopen(b.d, "array", 1).get(b.arrayId) as ArrayEntity;
    expect({ at: second.at, placements: second.placements }).toEqual({
      at: first.at,
      placements: first.placements,
    });
  });
});

// --- the kinds that are order-independent, pinned by their invariant --------

/**
 * ⚠⚠ **A SOLID SURVIVES THE SAME ORDER, AND NOT BECAUSE OF THE TWO-PASS FIX.**
 *
 * Nothing derives a solid as it is added, so its cached section is whatever the
 * file said and the graph edge is stored by id without a lookup. Measured with
 * the two-pass reverted: unchanged in both orders.
 *
 * ## ⚠⚠⚠ THIS PAIR IS A FORWARD PIN, NOT A GUARD THAT CAN FAIL TODAY — and
 * ## saying so is the point, because it is otherwise indistinguishable from one
 *
 * **Mutation-measured, and the first mutant did not kill it.** Teaching
 * `derive()` about extrusions with the destructive reading — *"the profile is
 * gone, detach"*, the exact reading `recomputeDimension` takes — left all 11
 * tests here GREEN. It has to, and that is the honest description of this pair:
 * with the two-pass fix in place the profile is already in the space by the time
 * pass 2 runs, so a destructive derive never fires.
 *
 * It took **both** mutations together — a destructive solid branch in `derive()`
 * AND a one-pass `addMany` — to turn it red. So what these two tests actually
 * assert is *"if solids ever start deriving at add time, they must do it under
 * the two-pass discipline"*. They cannot catch today's code being wrong, because
 * today's code does not do the thing they are about.
 *
 * ⚠ Left in deliberately rather than deleted as vacuous. `propagate`'s extrusion
 * branch already `continue`s on a profile it cannot resolve, which is the same
 * partial-answer shape the hatch and array cases above are made of; the day that
 * reading moves into `derive()` is the day this fires. **But a reader who takes
 * it for a live guard will over-count the coverage of this file by two.**
 */
describe("⚠ a SOLID added before its profile still follows it", () => {
  function extrusionDrawing(profileFirst: boolean): number {
    const d = new Drawing("d1", "Drawing1");
    const profId = d.nextId();
    const solId = d.nextId();
    const prof = makeCircle(profId, pt(0, 0), 50, d.activeLayer);
    const sol = {
      id: solId,
      type: "solid",
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: { kind: "extrusion", profileId: profId, loop: [], height: 10 },
    } as unknown as SolidEntity;
    d.addMany(profileFirst ? [prof, sol] : [sol, prof]);

    const p = d.get(profId) as Entity;
    if (p.type !== "circle") throw new Error("the fixture's profile is not a circle");
    d.replace({ ...p, radius: 120 });
    const loop = ((d.get(solId) as SolidEntity).primitive as { loop: { x: number }[] }).loop;
    return loop.length ? Math.max(...loop.map((q) => q.x)) : Number.NaN;
  }

  it("⚠ CONTROL — profile first: editing the profile regenerates the solid", () => {
    expect(extrusionDrawing(true)).toBeCloseTo(120);
  });

  it("⚠ solid first: it regenerates just the same", () => {
    expect(
      extrusionDrawing(false),
      "an extrusion listed before its profile stopped following it. If `derive()` has learned " +
        "about solids, it needs the partial-resolution reading the hatch and array cases above " +
        "describe — a profile that is later in the batch is not a profile that is gone.",
    ).toBeCloseTo(120);
  });
});

// --- the RESTORE door ------------------------------------------------------

/**
 * ⚠⚠⚠ **`addManyTo` IS THE SECOND DOOR, AND LAST TIME IT WAS THE UNDEFENDED
 * ONE.**
 *
 * When the dimension case was fixed, reverting the two-pass in `addMany` failed
 * four tests and reverting it in `addManyTo` failed none — the same change made
 * at two call sites, only one of them proved. Both sites were mutated
 * SEPARATELY for the hatch and the array, and these are the tests that caught
 * the `addManyTo` mutant.
 */
describe("⛔ a RESTORE onto a sheet keeps hatches and arrays whole too", () => {
  it("⛔ hatch restored between its boundaries keeps its island", () => {
    const d = new Drawing("d1", "Drawing1");
    const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");
    const outerId = d.nextId();
    const islandId = d.nextId();
    const hatchId = d.nextId();
    const outer = makeCircle(outerId, pt(0, 0), RADIUS_OUTER, d.activeLayer);
    const island = makeCircle(islandId, pt(0, 0), RADIUS_ISLAND, d.activeLayer);
    const hatch: HatchEntity = {
      id: hatchId,
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([outerId, islandId], [loopOf(outer)!, loopOf(island)!], {}),
    };
    d.addManyTo(sheet.id, [outer, hatch, island]);
    expect(
      (d.get(hatchId) as HatchEntity).loops.length,
      "a hatch restored between its boundaries lost the island — the same defect as the load " +
        "path, through the door RESTORE uses",
    ).toBe(2);
  });

  it("⛔ array restored between its sources keeps its base point", () => {
    const d = new Drawing("d1", "Drawing1");
    const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");
    const aId = d.nextId();
    const bId = d.nextId();
    const arrayId = d.nextId();
    const a = makeLine(aId, pt(SRC_A_X, 0), pt(SRC_A_X + 10, 0), d.activeLayer);
    const b = makeLine(bId, pt(SRC_B_X, 0), pt(SRC_B_X + 10, 0), d.activeLayer);
    const array: ArrayEntity = {
      id: arrayId,
      type: "array",
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: pt(CENTRE_OF_BOTH, 0),
      sourceIds: [aId, bId],
      params: {
        kind: "rectangular",
        columns: 2,
        rows: 1,
        columnSpacing: 500,
        rowSpacing: 0,
        angle: 0,
      },
      placements: [],
    };
    d.addManyTo(sheet.id, [a, array, b]);
    expect(
      (d.get(arrayId) as ArrayEntity).at.x,
      "an array restored between its sources came back based on the first one alone",
    ).toBeCloseTo(CENTRE_OF_BOTH);
  });
});
