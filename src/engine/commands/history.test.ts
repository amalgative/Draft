import { describe, expect, it } from "vitest";
import { History, type Command } from "./history";

/**
 * The undo stack, as the History panel reads it (spec.md §11.4, §14 gap 9).
 *
 * `undoTo` has existed since Phase 1 and had no caller and no test until the
 * panel arrived — which is worth saying, because "multi-step rollback" is the
 * whole justification §4.5.1 gives for dropping the conventional `UNDO Mark`/`Back`.
 * The divergence rested on a function nothing had ever run.
 */

/** A command that records the order things happened in. */
const step = (log: string[], name: string): Command => ({
  label: name,
  do: () => log.push(`do ${name}`),
  undo: () => log.push(`undo ${name}`),
});

function stacked(n: number) {
  const log: string[] = [];
  const h = new History();
  for (let i = 1; i <= n; i++) h.execute(step(log, String(i)));
  log.length = 0;
  return { h, log };
}

describe("rolling back to a step", () => {
  it("undoes the step at that index AND everything after it", () => {
    // §11.4: "you click the step you want to return to". Clicking step 2 of five
    // must undo 5, 4, 3 and 2 — in that order, since undoing 2 before 5 would
    // apply the reversals out of sequence.
    const { h, log } = stacked(5);
    h.undoTo(1);
    expect(log).toEqual(["undo 5", "undo 4", "undo 3", "undo 2"]);
    expect(h.entries().map((e) => e.label)).toEqual(["1"]);
  });

  it("does nothing when already at or below the index", () => {
    const { h, log } = stacked(3);
    h.undoTo(3);
    expect(log).toEqual([]);
    h.undoTo(9);
    expect(log).toEqual([]);
  });

  it("rolls back the WHOLE stack at index zero", () => {
    const { h } = stacked(4);
    h.undoTo(0);
    expect(h.entries()).toEqual([]);
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);
  });
});

describe("the redo future the panel shows", () => {
  it("lists what was rolled past, NEXT first", () => {
    // A drafter who overshoots has to see what they rolled past, or the panel
    // makes overshooting easy and recovering from it blind. Next-first, because
    // the next redo is the one nearest "now".
    const { h } = stacked(4);
    h.undoTo(1);
    expect(h.redoEntries().map((e) => e.label)).toEqual(["2", "3", "4"]);
  });

  it("comes forward again, in the order it was undone", () => {
    const { h, log } = stacked(4);
    h.undoTo(1);
    log.length = 0;
    h.redoTo(2);
    expect(log).toEqual(["do 2", "do 3"]);
    expect(h.entries().map((e) => e.label)).toEqual(["1", "2", "3"]);
    expect(h.redoEntries().map((e) => e.label)).toEqual(["4"]);
  });

  it("stops at the end rather than running off it", () => {
    const { h } = stacked(2);
    h.undoTo(0);
    h.redoTo(99);
    expect(h.entries().map((e) => e.label)).toEqual(["1", "2"]);
    expect(h.canRedo()).toBe(false);
  });

  it("is DISCARDED by a new command, as it must be", () => {
    // The future is only reachable while nothing has diverged from it. A new
    // command after a rollback makes those steps unreapplicable, and a panel
    // still offering them would offer a button that cannot work.
    const { h, log } = stacked(3);
    h.undoTo(1);
    expect(h.redoEntries()).toHaveLength(2);
    h.execute(step(log, "new"));
    expect(h.redoEntries()).toEqual([]);
  });
});

describe("what a row shows", () => {
  it("carries the label, the detail and the time", () => {
    const h = new History();
    h.execute({ label: "Erase", detail: "line", do: () => {}, undo: () => {} });
    const [e] = h.entries();
    expect(e.label).toBe("Erase");
    expect(e.detail).toBe("line");
    expect(e.time).toBeGreaterThan(0);
  });

  it("reports entries OLDEST first, which the panel reverses", () => {
    // Worth pinning: the panel reads from "now" backwards, and if this order
    // ever flipped every row's click target would point at the wrong step
    // without anything looking wrong.
    const { h } = stacked(3);
    expect(h.entries().map((e) => e.label)).toEqual(["1", "2", "3"]);
  });
});
