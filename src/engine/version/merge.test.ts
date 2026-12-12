import { describe, expect, it } from "vitest";
import { mergeChains, mergeDelta, resolve, type Merge } from "./merge";
import type { Delta } from "./versionLog";
import { makeLine, type Entity, type LineEntity } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * The merge engine (`spec.md` §18.3, §18.4, `plan.md` 7.2b).
 *
 * ⚠ **§18.3 is a TABLE, and this file is that table.** Every row has a test, because
 * "every hard decision here is in the rules" — a merge engine that gets six rows
 * right and the seventh wrong produces a drawing that is wrong in one place, which is
 * worse than one that fails.
 */
const line = (id: string, x = 0): LineEntity => makeLine(id, pt(x, 0), pt(x + 10, 0), "0");
const moved = (e: LineEntity, x: number): LineEntity => ({ ...e, a: pt(x, 0) });
const onLayer = (e: Entity, layerId: string): Entity => ({ ...e, layerId });
const generated = (e: Entity, by = "node:7C"): Entity => ({ ...e, generatedBy: by });

const step = (before: Entity[], after: Entity[], label = "Step"): Delta => ({
  label,
  time: 0,
  author: "",
  before,
  after,
});

/** Ids in `merged`, for readable assertions. */
const mergedIds = (m: Merge) => m.merged.map((e) => e.id).sort();
const only = <T>(xs: readonly T[]): T => {
  expect(xs).toHaveLength(1);
  return xs[0];
};

describe("§18.3 — one row at a time", () => {
  it("changed on ONE side only takes the change", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], []);
    expect(m.conflicts).toEqual([]);
    expect((only(m.merged) as LineEntity).a.x).toBe(5);
  });

  it("changed on BOTH to the SAME value takes it once", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [moved(a, 5)])]);
    expect(m.conflicts).toEqual([]);
    // ⚠ Once, not twice — a merge that appended both sides would write the entity
    // twice and the second write would look like an edit nobody made.
    expect(m.merged).toHaveLength(1);
    expect((m.merged[0] as LineEntity).a.x).toBe(5);
  });

  it("changed on both in DIFFERENT properties is MERGED, and keeps both edits", () => {
    // One moved the wall, the other put it on a layer — §18.3's own example.
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [onLayer(a, "WALLS")])]);
    expect(m.conflicts).toEqual([]);
    const got = only(m.merged) as LineEntity;
    expect(got.a.x).toBe(5);
    expect(got.layerId).toBe("WALLS");
    expect(got.b.x).toBe(10);
  });

  it("merging is SYMMETRIC — which side is 'mine' does not change the result", () => {
    // ⚠ The assertion that actually holds this rule up. An engine that applied
    // only one side's properties, or that let the first side win a tie, passes
    // every test above and fails this one — and the two sides of a merge are the
    // same two chains whichever drafter is sitting down.
    const a = line("1");
    const mineChain = [step([a], [moved(a, 5)])];
    const theirChain = [step([a], [onLayer(a, "WALLS")])];
    const forward = only(mergeChains(mineChain, theirChain).merged);
    const backward = only(mergeChains(theirChain, mineChain).merged);
    expect(forward).toEqual(backward);
  });

  it("changed on both in the SAME property is a CONFLICT, naming only that property", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [moved(a, 9)])]);
    expect(m.merged).toEqual([]);
    const c = only(m.conflicts);
    expect(c.kind).toBe("property");
    expect(c.properties).toEqual(["a"]);
    expect((c.mine as LineEntity).a.x).toBe(5);
    expect((c.theirs as LineEntity).a.x).toBe(9);
    expect((c.base as LineEntity).a.x).toBe(0);
  });

  it("a property both sides changed to the SAME value does not make the entity conflict", () => {
    // Both put it on WALLS; only one moved it. The shared edit agrees, so the
    // moved end merges — this is the row above and the row before it at once.
    const a = line("1");
    const m = mergeChains(
      [step([a], [onLayer(moved(a, 5), "WALLS")])],
      [step([a], [onLayer(a, "WALLS")])],
    );
    expect(m.conflicts).toEqual([]);
    const got = only(m.merged) as LineEntity;
    expect(got.layerId).toBe("WALLS");
    expect(got.a.x).toBe(5);
  });

  it("deleted on one side and changed on the other is a CONFLICT, never silent", () => {
    const a = line("1");
    const m = mergeChains([step([a], [])], [step([a], [moved(a, 5)])]);
    expect(m.merged).toEqual([]);
    expect(m.removed).toEqual([]);
    const c = only(m.conflicts);
    expect(c.kind).toBe("delete");
    // ⚠ Absent MEANS deleted. Both readings destroy somebody's work, so neither
    // is taken — that is the whole point of the row.
    expect(c.mine).toBeUndefined();
    expect((c.theirs as LineEntity).a.x).toBe(5);
  });

  it("deleted on BOTH sides is deleted", () => {
    const a = line("1");
    const m = mergeChains([step([a], [])], [step([a], [])]);
    expect(m.conflicts).toEqual([]);
    expect(m.removed).toEqual(["1"]);
    expect(m.merged).toEqual([]);
  });

  it("added on one side is added", () => {
    const a = line("1");
    const m = mergeChains([step([], [a])], []);
    expect(m.conflicts).toEqual([]);
    expect(mergedIds(m)).toEqual(["1"]);
  });

  it("an entity NEITHER side touched is not a merge question at all", () => {
    const a = line("1");
    const b = line("2", 40);
    const m = mergeChains([step([a], [moved(a, 5)])], [step([b], [moved(b, 45)])]);
    expect(m.conflicts).toEqual([]);
    expect(mergedIds(m)).toEqual(["1", "2"]);
  });
});

describe("§18.3 — derived geometry is REGENERATED, never merged", () => {
  it("a dimension changed on both sides is handed to regeneration, not conflicted", () => {
    // ⚠⚠ The rule that a general-purpose merge gets wrong. Merging a derived
    // entity property-by-property gives a dimension whose text disagrees with the
    // line it measures — wrong in the way nobody checks.
    const d = generated(line("d1"));
    const m = mergeChains(
      [step([d], [generated(moved(d as LineEntity, 5))])],
      [step([d], [generated(moved(d as LineEntity, 9))])],
    );
    expect(m.regenerate.map((r) => r.id)).toEqual(["d1"]);
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toEqual([]);
  });

  it("a derived entity touched on ONE side is still regenerated rather than taken", () => {
    // Its geometry is the generator's to decide once the SOURCES are resolved, so
    // taking one side's copy would freeze a value the next pass overwrites.
    const d = generated(line("d1"));
    const m = mergeChains([step([d], [generated(moved(d as LineEntity, 5))])], []);
    expect(m.regenerate.map((r) => r.id)).toEqual(["d1"]);
    expect(m.merged).toEqual([]);
  });

  it("⚠⚠ a derived entity the receiving side does NOT have is written, not dropped", () => {
    // **THE CASE EVERY TEST ABOVE MISSED, AND IT LOST WORK.** All of them start from
    // a derived entity that existed at the FORK, so the receiving drawing already
    // has it and writing nothing is right — the regeneration pass rebuilds it.
    //
    // A branch that ran DIM is the other case entirely. The entity is not in the
    // trunk's drawing, so "leave it to the regeneration pass" leaves it to nothing:
    // the generator graph is keyed off the entity, and an entity never written is
    // never regenerated. Merging the branch silently deleted the dimension — no
    // conflict, no message, and the drafter had no reason to look.
    const d = generated(line("d1"));
    const m = mergeChains([], [step([], [d])]);
    expect(m.regenerate.map((r) => r.id)).toEqual(["d1"]);
    expect(m.merged, "still not MERGED — its geometry is not ours to decide").toEqual([]);

    // The receiving drawing has no `d1`, so the step must create it.
    const delta = mergeDelta(m, () => undefined);
    expect(delta.after.map((e) => e.id)).toEqual(["d1"]);
    expect(delta.after[0].generatedBy, "and it stays derived, so the pass claims it").toBe(
      "node:7C",
    );
  });

  it("but one the receiving side already HAS is left for the pass, not overwritten", () => {
    // The other half, and the reason this is a `current` lookup rather than a blanket
    // write: taking one side's copy of a dimension that is already here would freeze
    // a measurement the next regeneration overwrites anyway.
    const d = generated(line("d1"));
    const m = mergeChains(
      [step([d], [generated(moved(d as LineEntity, 5))])],
      [step([d], [generated(moved(d as LineEntity, 9))])],
    );
    const delta = mergeDelta(m, (id) => (id === "d1" ? d : undefined));
    expect(delta.after).toEqual([]);
    expect(delta.before).toEqual([]);
  });

  it("ordinary geometry is NOT swept into regeneration", () => {
    // The vacuity guard for the two above: the marker is `generatedBy`, and an
    // engine that regenerated everything would pass them both.
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], []);
    expect(m.regenerate).toEqual([]);
    expect(mergedIds(m)).toEqual(["1"]);
  });

  it("one side DETACHED and the other edited is a conflict, not a regeneration", () => {
    // ⚠ Detaching is a decision about who OWNS the entity, not a claim about its
    // geometry. Regenerating over it would undo the detach without telling anyone.
    const d = generated(line("d1"));
    const detached = line("d1");
    const m = mergeChains(
      [step([d], [detached])],
      [step([d], [generated(moved(d as LineEntity, 9))])],
    );
    expect(m.regenerate).toEqual([]);
    const c = only(m.conflicts);
    expect(c.properties).toEqual(["generatedBy"]);
  });

  it("both sides detaching the same entity agrees, and the entity merges normally", () => {
    const d = generated(line("d1"));
    const m = mergeChains([step([d], [line("d1")])], [step([d], [line("d1")])]);
    expect(m.conflicts).toEqual([]);
    expect(m.regenerate).toEqual([]);
    expect(only(m.merged).generatedBy).toBeUndefined();
  });
});

describe("a sparse property that one side CLEARED", () => {
  it("is cleared by the merge, not left behind", () => {
    // ⚠ Sparse fields mean something by being ABSENT. A merge that could only SET
    // a property would silently drop the side that removed one.
    const a: Entity = { ...line("1"), group: "core" };
    const m = mergeChains([step([a], [line("1")])], [step([a], [onLayer(a, "WALLS")])]);
    expect(m.conflicts).toEqual([]);
    const got = only(m.merged);
    expect(got.group).toBeUndefined();
    expect(got.layerId).toBe("WALLS");
  });
});

describe("§18.2 — two clients that minted one handle", () => {
  it("both ADDING the same id with different content is asked, never guessed", () => {
    const m = mergeChains([step([], [line("1")])], [step([], [line("1", 40)])]);
    const c = only(m.conflicts);
    expect(c.kind).toBe("property");
    // No fork state exists — there is nothing to build a merge from.
    expect(c.base).toBeUndefined();
    expect(c.properties).toContain("a");
  });

  it("both adding the same id with the SAME content is not a conflict", () => {
    const m = mergeChains([step([], [line("1")])], [step([], [line("1")])]);
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toHaveLength(1);
  });
});

describe("§18.4 — a merge with conflicts is not committed", () => {
  it("mergeDelta REFUSES while a conflict is unresolved", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [moved(a, 9)])]);
    expect(() => mergeDelta(m, () => a)).toThrow(/unresolved conflict/);
  });

  it("resolving by pointing at one side lets it commit, and the choice is what lands", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [moved(a, 9)])]);
    const settled = resolve(m, "1", moved(a, 9));
    expect(settled.conflicts).toEqual([]);
    const { before, after } = mergeDelta(settled, (id) => (id === "1" ? a : undefined));
    expect((after[0] as LineEntity).a.x).toBe(9);
    // ⚠ `before` is the drawing's PRESENT state, so this lands as one ordinary
    // undoable step rather than as a write history cannot see.
    expect((before[0] as LineEntity).a.x).toBe(0);
  });

  it("choosing the DELETION is a real choice, and removes the entity", () => {
    const a = line("1");
    const m = mergeChains([step([a], [])], [step([a], [moved(a, 5)])]);
    const settled = resolve(m, "1", null);
    expect(settled.conflicts).toEqual([]);
    const { before, after } = mergeDelta(settled, (id) => (id === "1" ? a : undefined));
    // In `before` and not in `after` is how a deletion is spelled.
    expect(before.map((e) => e.id)).toEqual(["1"]);
    expect(after).toEqual([]);
  });

  it("a conflict-free merge commits without anyone resolving anything", () => {
    const a = line("1");
    const m = mergeChains([step([a], [moved(a, 5)])], [step([a], [onLayer(a, "WALLS")])]);
    const { after } = mergeDelta(m, (id) => (id === "1" ? a : undefined));
    expect((after[0] as LineEntity).a.x).toBe(5);
    expect(after[0].layerId).toBe("WALLS");
  });

  it("removing something already gone on this side is not a step", () => {
    const a = line("1");
    const m = mergeChains([step([a], [])], [step([a], [])]);
    const { before, after } = mergeDelta(m, () => undefined);
    expect(before).toEqual([]);
    expect(after).toEqual([]);
  });
});

describe("merging is over the NET of a chain, not its steps", () => {
  it("work done and undone on one side does not reach the merge", () => {
    // ⚠ The property that makes an offline queue safe (§18.5): a drafter on a
    // train who drew a wall, moved it four times and erased it has produced
    // nothing to merge, and must not produce four conflicts.
    const a = line("1");
    const b = line("2", 40);
    const m = mergeChains(
      [step([], [b]), step([b], [moved(b, 45)]), step([moved(b, 45)], [])],
      [step([a], [moved(a, 5)])],
    );
    expect(m.conflicts).toEqual([]);
    expect(mergedIds(m)).toEqual(["1"]);
    expect(m.removed).toEqual([]);
  });

  it("an entity moved five times on each side conflicts ONCE, on where it ended", () => {
    const a = line("1");
    const mineChain = [step([a], [moved(a, 1)]), step([moved(a, 1)], [moved(a, 2)])];
    const theirChain = [step([a], [moved(a, 8)]), step([moved(a, 8)], [moved(a, 9)])];
    const m = mergeChains(mineChain, theirChain);
    const c = only(m.conflicts);
    expect((c.mine as LineEntity).a.x).toBe(2);
    expect((c.theirs as LineEntity).a.x).toBe(9);
  });
});
