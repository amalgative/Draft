import { afterEach, describe, expect, it, vi } from "vitest";
import { History, type Command } from "./history";

/**
 * `History.group` — several commands that ran as ONE operation, undone as one
 * step (`spec.md` §4.5).
 *
 * ⚠⚠ **The defect it exists for: one Ctrl-Z after REGION left the drawing
 * EMPTY.** `ctx.erase(consumed)` then `ctx.commit(made)` were two entries, so a
 * single undo removed the region AND left the outline still erased — a state the
 * drawing had never been in. `drawing.ts` argues the principle about the tab
 * strip: that is "the kind that makes a drafter distrust undo on the operation
 * where trusting it matters most".
 *
 * ⚠ These test the MECHANISM against a fake command. `regionShips.test.ts` tests
 * the behaviour a drafter meets, and `session.test.ts` the wiring. Three levels
 * deliberately: a mechanism that works and is not called is this project's most
 * common finding.
 */

afterEach(() => vi.useRealTimers());

/** A command that records what it did, so order can be asserted rather than assumed. */
function spy(name: string, log: string[], erased?: readonly unknown[]): Command {
  return {
    label: name,
    ...(erased ? { erased } : {}),
    do: () => log.push(`do:${name}`),
    undo: () => log.push(`undo:${name}`),
  };
}

describe("grouping what one operation did", () => {
  it("collapses everything since the mark into ONE entry", () => {
    const h = new History();
    const log: string[] = [];
    const mark = h.groupMark();
    h.execute(spy("a", log));
    h.execute(spy("b", log));
    h.execute(spy("c", log));
    expect(h.entries()).toHaveLength(3);

    expect(h.group(mark, "Region")).toBe("grouped");
    expect(h.entries().map((e) => e.label)).toEqual(["Region"]);
  });

  it("⚠ undoes its parts in REVERSE order, and one undo is enough", () => {
    const h = new History();
    const log: string[] = [];
    const mark = h.groupMark();
    h.execute(spy("erase", log));
    h.execute(spy("add", log));
    h.group(mark, "Region");

    log.length = 0;
    h.undo();
    // ⚠ Reverse. Forwards would undo the erase before the commit that consumed
    // its entities, which is the ordering bug a group is most likely to have.
    expect(log).toEqual(["undo:add", "undo:erase"]);
    expect(h.canUndo()).toBe(false);
  });

  it("redoes its parts in FORWARD order, and one redo is enough", () => {
    const h = new History();
    const log: string[] = [];
    const mark = h.groupMark();
    h.execute(spy("erase", log));
    h.execute(spy("add", log));
    h.group(mark, "Region");
    h.undo();

    log.length = 0;
    h.redo();
    expect(log).toEqual(["do:erase", "do:add"]);
    expect(h.canUndo()).toBe(true);
    expect(h.canRedo()).toBe(false);
  });

  /**
   * ⚠⚠ **A CONTROLLED CLOCK, and without it this test proved nothing.**
   *
   * Written with the real clock it PASSED against a mutant that stamped the
   * group `Date.now()` — the whole test ran inside one millisecond, so the two
   * values were equal and the assertion could not tell them apart. That is an
   * equivalent mutant created by the test, not by the code, and it reads
   * exactly like a line nobody covers.
   */
  it("keeps the time of the FIRST part, not the moment of grouping", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-09-05T09:00:00Z"));
      const h = new History();
      const mark = h.groupMark();
      h.execute(spy("a", []));
      const first = h.entries()[0]!.time;

      // An hour passes while the drafter answers the command's prompts.
      vi.setSystemTime(new Date("2026-09-05T10:00:00Z"));
      h.execute(spy("b", []));
      h.group(mark, "Region");

      // The history panel sorts and reads by this; stamping it "now" would move
      // the operation to the end of the drafter's day.
      expect(h.entries()[0]!.time).toBe(first);
      expect(h.entries()[0]!.time).not.toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing, and says so, when the command made ONE entry or none", () => {
    const h = new History();
    const markA = h.groupMark();
    expect(h.group(markA, "Nothing"), "grouped an empty run").toBe("nothing-to-group");
    h.execute(spy("only", []));
    expect(h.group(markA, "One"), "grouped a single entry").toBe("nothing-to-group");
    // ⚠ And it left the entry exactly as it was, under its own label.
    expect(h.entries().map((e) => e.label)).toEqual(["only"]);
  });
});

describe("⚠⚠ undoTo cannot be made to spin", () => {
  /**
   * ⚠⚠ **A NEGATIVE INDEX HUNG THE APP, and it was reached by ordinary
   * arithmetic.** `undo()` on an empty stack pops nothing and returns, so
   * `while (length > -2)` never ends. The caller that produced -2 subtracted a
   * STACK DEPTH from a MONOTONIC EXECUTE COUNT — two numbers that are equal
   * until `group()` splices, and diverge silently afterwards. It surfaced as a
   * test run that never finished rather than as a failure.
   */
  it("treats a negative index as zero rather than looping forever", () => {
    const h = new History();
    h.execute(spy("a", []));
    h.execute(spy("b", []));
    h.undoTo(-2);
    expect(h.canUndo(), "the stack should be empty, not spinning").toBe(false);
    expect(h.entries()).toEqual([]);
  });

  it("⚠ and still redoes everything it undid", () => {
    const h = new History();
    const log: string[] = [];
    h.execute(spy("a", log));
    h.execute(spy("b", log));
    h.undoTo(-5);
    log.length = 0;
    h.redoTo(2);
    expect(log).toEqual(["do:a", "do:b"]);
  });
});

describe("⚠⚠ what it REFUSES, rather than doing partially", () => {
  it("refuses when maxDepth has already dropped part of the run", () => {
    // Three-deep stack, five commands: the first two are gone.
    const h = new History(3);
    const mark = h.groupMark();
    for (const n of ["a", "b", "c", "d", "e"]) h.execute(spy(n, []));
    expect(h.entries().map((e) => e.label)).toEqual(["c", "d", "e"]);

    // ⚠⚠ A group of the three that survive, wearing the label of all five, is
    // indistinguishable from a correct one at the moment it matters — the
    // drafter presses Ctrl-Z once and gets part of an operation back.
    expect(h.group(mark, "Region"), "grouped a PARTIAL run").toBe("beyond-depth");
    expect(h.entries().map((e) => e.label), "the stack was disturbed").toEqual(["c", "d", "e"]);
  });

  it("⚠ counts EXECUTES, not stack depth, so an overflow cannot shift the range", () => {
    // The trap this method's token exists for: with an index-based mark, the
    // shifting below would make the recorded number name a different entry and
    // the group would silently collapse the wrong commands.
    const h = new History(3);
    h.execute(spy("old1", []));
    h.execute(spy("old2", []));
    const mark = h.groupMark();
    const log: string[] = [];
    h.execute(spy("x", log));
    h.execute(spy("y", log));
    expect(h.entries().map((e) => e.label)).toEqual(["old2", "x", "y"]);

    expect(h.group(mark, "Op")).toBe("grouped");
    // `old2` survives untouched; only what came after the mark is grouped.
    expect(h.entries().map((e) => e.label)).toEqual(["old2", "Op"]);
    // ⚠ Cleared first: `execute` already logged the `do:` calls, and asserting
    // against an uncleared log tests the setup rather than the undo.
    log.length = 0;
    h.undo();
    expect(log).toEqual(["undo:y", "undo:x"]);
  });
});

describe("⚠⚠ OOPS — a group only reports `erased` when EVERY part erased", () => {
  it("hides it when the operation also created something", () => {
    // The rule is `Command.erased`'s own: "a step that also created or modified
    // something leaves it undefined, so OOPS cannot resurrect the 'before' half
    // of a TRIM". Measured on REGION before this landed, `lastErased()` returned
    // the consumed polyline — OOPS would have put the outline back on top of the
    // region it was made into.
    const h = new History();
    const mark = h.groupMark();
    h.execute(spy("erase", [], [{ id: "1" }]));
    h.execute(spy("add", []));
    h.group(mark, "Region");
    expect(h.lastErased()).toBeNull();
  });

  it("reports the union when the operation was ONLY erasing", () => {
    const h = new History();
    const mark = h.groupMark();
    h.execute(spy("first", [], [{ id: "1" }]));
    h.execute(spy("second", [], [{ id: "2" }]));
    h.group(mark, "Erase");
    expect(h.lastErased()).toEqual([{ id: "1" }, { id: "2" }]);
  });
});
