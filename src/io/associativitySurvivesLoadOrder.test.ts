import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine, DEFAULT_APPEARANCE, type DimensionEntity, type Entity } from "../engine/scene/entity";
import { makeDimensionFields } from "../engine/scene/dimension";
import { pt } from "../engine/geometry/vec";
import { serialize, deserialize } from "./amdr";
import { PAPER_SIZES } from "../engine/scene/layout";

/**
 * ⚠⚠⚠ **A DIMENSION SAVED BEFORE THE GEOMETRY IT MEASURES CAME BACK
 * DE-ASSOCIATED, SILENTLY AND PERMANENTLY.**
 *
 * `derive()` recomputes a dimension as it is added, and `recomputeDimension`
 * detaches a ref it cannot resolve — *"the measured geometry is gone: detach
 * this end and keep the last point"*. That reading is right for an ERASE. In a
 * batch add it is wrong: the geometry is not gone, it is **later in the array**.
 * The function cannot tell the two apart, and it took the destructive one.
 *
 * ## ⚠⚠ Why the file can be in that order — it is not a corrupt file
 *
 * `amdr.ts` writes entities in **PAINT ORDER**, deliberately, and says so: the
 * array *is* the arrival half of the draw order, so writing storage order
 * instead *"would reshuffle what covers what every time a drawing was saved and
 * reopened"*. **Paint order has nothing to do with dependency order.**
 * `SENDTOBACK` (`modify.sendtoback`) on a dimension puts it first.
 *
 *     SENDTOBACK the dimension -> save -> open
 *       -> ref1 and ref2 undefined, no graph edge, and moving the wall
 *          leaves the dimension behind. For ever. With no message.
 *
 * ⚠ Measured before the fix: line-first, the dimension follows a move
 * (linePoint.y 10 -> 350); dimension-first, it does not (10 -> 10).
 *
 * ⚠⚠ **Found while writing a DETERMINISM guard**, not while looking for a load
 * defect — the guard's fixture added a dimension before its line to prove
 * order-independence, and the drawing disagreed with itself. See
 * `engine/deps/determinism.test.ts`.
 *
 * ⚠ This is the same seam as `adoptFrom`: between `deserialize` and the live
 * `Drawing` is where load defects hide, because both halves are individually
 * correct.
 */

const LINE_Y = 0;
const MOVED_Y = 340;

function drawingWithDimension(): { d: Drawing; lineId: string; dimId: string } {
  const d = new Drawing("d1", "Drawing1");
  const lineId = d.nextId();
  const dimId = d.nextId();
  d.add(makeLine(lineId, pt(0, LINE_Y), pt(100, LINE_Y), d.activeLayer));
  const dim: DimensionEntity = {
    id: dimId,
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("aligned", pt(0, LINE_Y), pt(100, LINE_Y), pt(50, LINE_Y + 10), {
      ref1: { entityId: lineId, gripIndex: 0 },
      ref2: { entityId: lineId, gripIndex: 2 },
      measurement: 100,
    }),
  };
  d.add(dim);
  return { d, lineId, dimId };
}

/** The entity array the file actually carries, wherever the schema puts it. */
function entityRows(dto: Record<string, unknown>): Record<string, unknown>[] {
  const spaces = dto.spaces as { entities?: Record<string, unknown>[] }[] | undefined;
  const rows = spaces?.[0]?.entities ?? (dto.entities as Record<string, unknown>[] | undefined);
  expect(rows, "the DTO has no entity array where this test looks — the schema moved").toBeDefined();
  return rows as Record<string, unknown>[];
}

/**
 * Save, optionally put the dimension first (what SENDTOBACK produces), reopen,
 * then move the line and report whether the dimension followed.
 */
function saveAndReopen(dimensionFirst: boolean): {
  refsSurvived: boolean;
  followed: boolean;
  before: number;
  after: number;
} {
  const { d, lineId, dimId } = drawingWithDimension();
  const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
  const rows = entityRows(dto);

  const at = rows.findIndex((r) => r.type === "dimension");
  expect(at, "no dimension row in the file — this test is aimed at nothing").toBeGreaterThan(-1);
  if (dimensionFirst && at !== 0) rows.unshift(...rows.splice(at, 1));
  expect((rows[0].type === "dimension") === dimensionFirst).toBe(true);

  const { drawing } = deserialize(dto, "d2");
  const loaded = drawing.get(dimId) as DimensionEntity;
  expect(loaded, "the dimension did not survive the round trip at all").toBeDefined();

  const before = loaded.linePoint.y;
  const line = drawing.get(lineId) as Entity;
  if (line.type !== "line") throw new Error("unreachable");
  drawing.replace({ ...line, a: pt(0, MOVED_Y), b: pt(100, MOVED_Y) });
  const after = (drawing.get(dimId) as DimensionEntity).linePoint.y;

  return {
    refsSurvived: loaded.ref1 !== undefined && loaded.ref2 !== undefined,
    followed: after !== before,
    before,
    after,
  };
}

describe("⛔ associativity survives whatever order the file lists entities in", () => {
  /**
   * ⚠ The control, and it carries the weight: if the dimension did not follow
   * in the ordinary case either, the test below would pass on a drawing where
   * nothing is associative at all.
   */
  it("⚠ CONTROL — geometry first: the dimension follows a move", () => {
    const r = saveAndReopen(false);
    expect(r.refsSurvived, "the refs did not survive an ORDINARY save/open").toBe(true);
    expect(r.followed, `linePoint.y stayed at ${r.before} — nothing is associative here`).toBe(true);
    expect(r.after).toBeCloseTo(MOVED_Y + 10);
  });

  it("⛔ DIMENSION FIRST — the refs survive, which is what SENDTOBACK produces", () => {
    const r = saveAndReopen(true);
    expect(
      r.refsSurvived,
      "the dimension came back with ref1/ref2 undefined. A drafter who sent it to back and " +
        "saved has lost associativity permanently, with no message — moving the wall now " +
        "leaves the dimension behind.",
    ).toBe(true);
  });

  it("⛔ DIMENSION FIRST — and it still follows the geometry it measures", () => {
    const r = saveAndReopen(true);
    expect(
      r.followed,
      `linePoint.y stayed at ${r.before} after the line moved to ${MOVED_Y}. ` +
        "The refs may be present while the dependency edge is not — both halves have to work.",
    ).toBe(true);
    expect(r.after).toBeCloseTo(MOVED_Y + 10);
  });

  /**
   * ⚠⚠ Both orders must produce the SAME drawing, which is the invariant rather
   * than the symptom. Asserting only "the dimension followed" would pass on a
   * fix that made it follow to a different place.
   */
  it("⛔ both orders load to the same geometry", () => {
    const a = saveAndReopen(false);
    const b = saveAndReopen(true);
    expect({ before: b.before, after: b.after }).toEqual({ before: a.before, after: a.after });
  });
});

/**
 * ⚠⚠⚠ **`addManyTo` HAD THE SAME DEFECT AND NOTHING REACHED IT — the mutant
 * survived.**
 *
 * Reverting the two-pass fix in `addMany` failed four tests; reverting it in
 * `addManyTo` failed none. That method exists for RESTORE, and its own comment
 * says why it must exist separately: *"a title block erased from a sheet and
 * restored while the model was current came back in the middle of the
 * building."* So a restore is the second door to the same silent
 * de-association, and it was undefended.
 *
 * ⚠ Found by mutating the fix rather than by writing the fix. Two call sites
 * were changed together because they are the same idea; only one was proved,
 * and "I changed both" is not evidence about either.
 */
describe("⛔ a RESTORE onto a sheet keeps associativity too", () => {
  it("⛔ dimension restored BEFORE the geometry it measures still follows it", () => {
    const d = new Drawing("d1", "Drawing1");
    const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");

    const lineId = d.nextId();
    const dimId = d.nextId();
    const line = makeLine(lineId, pt(0, LINE_Y), pt(100, LINE_Y), d.activeLayer);
    const dim: DimensionEntity = {
      id: dimId,
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, LINE_Y), pt(100, LINE_Y), pt(50, LINE_Y + 10), {
        ref1: { entityId: lineId, gripIndex: 0 },
        ref2: { entityId: lineId, gripIndex: 2 },
        measurement: 100,
      }),
    };

    // ⚠ The dimension FIRST, which is what a restore replaying a log in draw
    // order hands over when the dimension was sent to back.
    d.addManyTo(sheet.id, [dim, line]);

    const restored = d.get(dimId) as DimensionEntity;
    expect(
      restored.ref1,
      "a dimension restored before its geometry came back de-associated — the same defect as " +
        "the load path, through the door restore uses",
    ).toBeDefined();
    expect(restored.ref2).toBeDefined();
  });
});
