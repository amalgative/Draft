import { describe, expect, it } from "vitest";
import { mergeTableChains, type TableMerge } from "./merge";
import {
  netTableChange,
  tableKey,
  VersionLog,
  type Delta,
  type TableRecord,
} from "./versionLog";

/**
 * §18.3's NAME TABLES, merged BY NAME.
 *
 * ⚠⚠ **The rule this file exists for: two drafters who both add a layer called
 * `WALLS` have added ONE layer.** A merge keyed on a handle would call them two —
 * and since every named-table lookup in this app is case-INSENSITIVE, the drawing
 * would then hold two rows that one name resolves to, arbitrarily.
 *
 * The rest of §18.3's table applies unchanged; what differs is the key.
 */
const row = (name: string, value: Record<string, unknown>): TableRecord => ({
  kind: "layer",
  name,
  value,
});

const step = (before: TableRecord[], after: TableRecord[]): Delta => ({
  label: "Layer",
  time: 0,
  author: "",
  before: [],
  after: [],
  tables: { before, after },
});

const names = (m: TableMerge) => m.merged.map((r) => r.name).sort();

describe("a table row, merged by name", () => {
  it("⚠ both drafters adding WALLS have added ONE layer", () => {
    const walls = row("WALLS", { color: "#fff" });
    const m = mergeTableChains([step([], [walls])], [step([], [walls])]);
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toHaveLength(1);
    expect(names(m)).toEqual(["WALLS"]);
  });

  it("and CASE does not make them two", () => {
    const m = mergeTableChains(
      [step([], [row("WALLS", { color: "#fff" })])],
      [step([], [row("walls", { color: "#fff" })])],
    );
    expect(m.merged).toHaveLength(1);
    expect(m.conflicts).toEqual([]);
  });

  it("changed on both in DIFFERENT properties is merged", () => {
    const base = row("WALLS", { color: "#fff", frozen: false });
    const m = mergeTableChains(
      [step([base], [row("WALLS", { color: "#f00", frozen: false })])],
      [step([base], [row("WALLS", { color: "#fff", frozen: true })])],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged[0]!.value).toEqual({ color: "#f00", frozen: true });
  });

  it("changed on both in the SAME property is a conflict naming it", () => {
    const base = row("WALLS", { color: "#fff" });
    const m = mergeTableChains(
      [step([base], [row("WALLS", { color: "#f00" })])],
      [step([base], [row("WALLS", { color: "#00f" })])],
    );
    expect(m.merged).toEqual([]);
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]!.properties).toEqual(["color"]);
    expect(m.conflicts[0]!.name).toBe("WALLS");
  });

  it("deleted on one side and changed on the other is a conflict, never silent", () => {
    const base = row("WALLS", { color: "#fff" });
    const m = mergeTableChains(
      [step([base], [])],
      [step([base], [row("WALLS", { color: "#f00" })])],
    );
    expect(m.removed).toEqual([]);
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]!.mine).toBeUndefined();
    expect(m.conflicts[0]!.theirs).toBeDefined();
  });

  it("deleted on both is deleted; changed on one side only takes the change", () => {
    const base = row("WALLS", { color: "#fff" });
    const both = mergeTableChains([step([base], [])], [step([base], [])]);
    expect(both.removed).toEqual([{ kind: "layer", name: "WALLS" }]);
    expect(both.conflicts).toEqual([]);

    const one = mergeTableChains([step([base], [row("WALLS", { color: "#f00" })])], []);
    expect(one.conflicts).toEqual([]);
    expect(one.merged[0]!.value).toEqual({ color: "#f00" });
  });

  it("a property CLEARED on one side is cleared by the merge", () => {
    // Sparse fields mean something by being absent, here as for entities.
    const base = row("WALLS", { color: "#fff", note: "x" });
    const m = mergeTableChains(
      [step([base], [row("WALLS", { color: "#fff" })])],
      [step([base], [row("WALLS", { color: "#f00", note: "x" })])],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged[0]!.value).toEqual({ color: "#f00" });
  });

  it("a property both sides changed to the SAME value does not conflict", () => {
    // ⚠ Both froze it; only one recoloured. The shared edit AGREES, so the
    // recolour merges — the row above and the row before it at once. Without this
    // an engine that conflicted on any shared property name passes everything else.
    const base = row("WALLS", { color: "#fff", frozen: false });
    const m = mergeTableChains(
      [step([base], [row("WALLS", { color: "#f00", frozen: true })])],
      [step([base], [row("WALLS", { color: "#fff", frozen: true })])],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged[0]!.value).toEqual({ color: "#f00", frozen: true });
  });

  it("two DIFFERENT kinds with the same name never collide", () => {
    // ⚠ The key is kind AND name. A text style called `WALLS` is not the layer.
    const m = mergeTableChains(
      [step([], [{ kind: "layer", name: "WALLS", value: { color: "#f00" } }])],
      [step([], [{ kind: "textStyle", name: "WALLS", value: { font: "arial" } }])],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toHaveLength(2);
  });

  it("merging tables is SYMMETRIC", () => {
    const base = row("WALLS", { color: "#fff", frozen: false });
    const mine = [step([base], [row("WALLS", { color: "#f00", frozen: false })])];
    const theirs = [step([base], [row("WALLS", { color: "#fff", frozen: true })])];
    expect(mergeTableChains(mine, theirs).merged[0]).toEqual(
      mergeTableChains(theirs, mine).merged[0],
    );
  });
});

describe("the net effect over a run of table steps", () => {
  it("a layer added and then deleted inside the run is not in the diff", () => {
    const walls = row("WALLS", { color: "#fff" });
    expect(netTableChange([step([], [walls]), step([walls], [])]).size).toBe(0);
  });

  it("a rename reads as a removal PLUS an addition, because it changes the key", () => {
    // ⚠ Honest rather than lossy: a rename migrates every reference to the old
    // name, so it is not a change a property-wise merge could reason about.
    const before = row("WALLS", { color: "#fff" });
    const after = row("PARTITIONS", { color: "#fff" });
    const net = netTableChange([step([before], [after])]);
    expect(net.get(tableKey(before))!.change).toBe("removed");
    expect(net.get(tableKey(after))!.change).toBe("added");
  });

  it("an edit that was reverted is not a change", () => {
    const base = row("WALLS", { color: "#fff" });
    const edited = row("WALLS", { color: "#f00" });
    expect(netTableChange([step([base], [edited]), step([edited], [base])]).size).toBe(0);
  });

  it("a table-only step is recorded rather than dropped as a no-op", () => {
    // ⚠ Renaming a layer touches no entity. Before `append`'s emptiness test asked
    // about the tables too, every name-table change was silently discarded by the
    // guard meant for no-ops.
    const walls = row("WALLS", { color: "#fff" });
    expect(netTableChange([step([], [walls])]).size).toBe(1);
  });
});

describe("the log records a table-only step", () => {
  it("⚠ a rename touches no entity, and must still be recorded", () => {
    // The guard in `append` exists for no-op steps. Before it asked about the
    // tables too, every name-table change was silently discarded by it — a whole
    // feature dropped by a line meant to filter noise.
    const log = new VersionLog();
    log.append(step([], [row("WALLS", { color: "#fff" })]));
    expect(log.length).toBe(1);
    expect(log.tableDiff(0).size).toBe(1);
  });

  it("and a genuinely empty step is still dropped", () => {
    // The vacuity guard for the test above: the no-op filter must still work, or
    // it would pass by having been removed rather than by having been widened.
    const log = new VersionLog();
    log.append({ label: "Nothing", time: 0, author: "", before: [], after: [] });
    expect(log.length).toBe(0);
  });
});
