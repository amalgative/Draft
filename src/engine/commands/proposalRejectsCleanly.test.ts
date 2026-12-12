import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { History } from "./history";
import { AddEntitiesCommand, DeleteEntitiesCommand } from "./entityCommands";
import { serialize } from "../../io/amdr";

/**
 * §7.3's ONE safety property, gated before any provider exists.
 *
 * ⚠⚠ **A rejected proposal must leave NOTHING.** `plan.md` 7.3 settles that the
 * assistant PROPOSES — *a run plus a held undo step, not a second world* — and
 * `PHASE7_3_ASSISTANT_SEAM.md` (removed 2026-10-27; in git history) measures that the mechanism already exists:
 * `groupMark()` before, `group(mark, label)` to collapse, `undo()` to reject,
 * **and accept is nothing at all.**
 *
 * ⚠ **So the whole of "reject" rests on the grouping being COMPLETE.** A
 * proposal that ran three commands and grouped two leaves the third behind, and
 * the drawing is then a state the drafter cannot reason about — *half a
 * registration is worse than none*, one layer up.
 *
 * ⚠⚠ **BYTE-IDENTICAL, not "looks right".** An entity count is the assertion
 * that passes over a moved endpoint, a changed layer, or a handle sequence that
 * did not rewind. `serialize()` is what a save writes, so comparing it is
 * comparing the thing that would actually reach the file.
 *
 * ⚠⚠ **AND WRITING IT THAT WAY IMMEDIATELY FOUND SOMETHING: IT IS *NOT* BYTE
 * IDENTICAL.** `handleSeq` goes 2 → 8 across a seven-command proposal and
 * **does not rewind on undo.** That is CORRECT — §3.11's handles must be
 * monotonic and never reused, and a watermark that rewound would let a later
 * entity mint an id a redo could resurrect — **but it means a rejected proposal
 * leaves a trace in the saved file**, and `Drawing.modified` is defined as
 * *"the bytes a save would write have changed"*.
 *
 * ⚠ **So the honest property is "identical except the handle watermark", and
 * the exception is EXCLUDED EXPLICITLY rather than by comparing something
 * weaker.** A test written to pass would have compared entity lists and never
 * discovered this; §7.3 has to state that propose-then-reject dirties the
 * drawing.
 */
const parse = (d: Drawing) => JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;

/** Everything a save would write, EXCEPT the monotonic handle watermark. */
function snap(d: Drawing): string {
  const { handleSeq: _handleSeq, ...rest } = parse(d);
  return JSON.stringify(rest);
}

const watermark = (d: Drawing) => parse(d).handleSeq as number;

function drawn(): Drawing {
  const d = new Drawing("d1", "D1");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
  d.add(makeCircle(d.nextId(), pt(5, 5), 2, d.activeLayer));
  return d;
}

/** One proposal step: add an entity, as a real undoable command. */
const addOne = (d: Drawing, n: number) =>
  new AddEntitiesCommand(d, [makeLine(d.nextId(), pt(n, n), pt(n + 1, n), d.activeLayer)]);

describe("⚠⚠ a rejected proposal leaves the drawing byte-identical", () => {
  it("one command: reject undoes it", () => {
    const d = drawn();
    const h = new History();
    const before = snap(d);

    const mark = h.groupMark();
    h.execute(addOne(d, 1));
    expect(snap(d)).not.toBe(before);

    // ⚠ `group` REFUSES a single entry — "fewer than two, and one command is
    // already one step". A caller reading that `false` as failure would be
    // wrong; a caller reading it as "nothing to undo" would be worse.
    expect(h.group(mark, "proposal")).toBe("nothing-to-group");
    h.undo();
    expect(snap(d)).toBe(before);
  });

  it("⚠⚠ SEVEN commands: one grouped entry, ONE undo, identical", () => {
    const d = drawn();
    const h = new History();
    const before = snap(d);

    const mark = h.groupMark();
    for (let i = 1; i <= 7; i++) h.execute(addOne(d, i));
    expect(h.group(mark, "proposal")).toBe("grouped");
    expect(h.entries().length).toBe(1);

    h.undo();
    expect(snap(d)).toBe(before);
    expect(h.canUndo()).toBe(false);
  });

  it("a proposal that ERASES as well as adds rewinds both", () => {
    const d = drawn();
    const h = new History();
    const before = snap(d);
    const victim = [...d.all()][0]!;

    const mark = h.groupMark();
    h.execute(addOne(d, 1));
    h.execute(new DeleteEntitiesCommand(d, [victim.id]));
    h.execute(addOne(d, 2));
    expect(h.group(mark, "proposal")).toBe("grouped");

    h.undo();
    expect(snap(d)).toBe(before);
  });

  /**
   * ⚠⚠ **THE HALF-GROUPED CASE, which is the defect this file exists for.**
   * Grouping from the WRONG mark leaves the first command outside the group, so
   * one undo takes back most of the proposal and leaves the rest standing.
   * **The drawing is then neither what it was nor what was proposed.**
   */
  it("a group that misses one command does NOT come back clean", () => {
    const d = drawn();
    const h = new History();
    const before = snap(d);

    h.execute(addOne(d, 1)); // ⚠ outside the mark — the bug being modelled
    const mark = h.groupMark();
    h.execute(addOne(d, 2));
    h.execute(addOne(d, 3));
    expect(h.group(mark, "proposal")).toBe("grouped");

    h.undo();
    expect(snap(d)).not.toBe(before);
  });

  /**
   * ⚠⚠ **A PROPOSAL LONGER THAN THE STACK CANNOT BE REJECTED AT ALL, and
   * `group` says so rather than truncating.** Its own note: *"the group would be
   * a PARTIAL one wearing a whole one's label"*, and by then the earliest
   * entries are already gone — **so `undo` cannot get them back and reject
   * becomes a promise the machinery cannot keep.**
   *
   * ⚠ **`false` from `group` therefore means two different things**: nothing to
   * do (fewer than two), or the proposal is unrejectable. **7.3 must tell them
   * apart, because one is fine and the other must refuse the proposal outright
   * BEFORE it runs.**
   */
  it("a proposal longer than maxDepth refuses to group, and is NOT recoverable", () => {
    const d = drawn();
    const h = new History(4);
    const before = snap(d);

    const mark = h.groupMark();
    for (let i = 1; i <= 6; i++) h.execute(addOne(d, i));
    // ⚠⚠ NAMED, and named DIFFERENTLY from the benign one. A boolean here said
    // only "did not group", which a caller reads as "nothing to undo".
    expect(h.group(mark, "proposal")).toBe("beyond-depth");

    // Undo everything the stack still holds — and it is still not what it was.
    while (h.canUndo()) h.undo();
    expect(snap(d)).not.toBe(before);
  });

  /**
   * ⚠ The bound stated as a number rather than as a hope: a proposal must stay
   * under the history's depth, and 7.3 has to enforce it at the point where it
   * decides how many commands to run.
   */
  /**
   * ⚠⚠ **THE ONE EXCEPTION, PINNED AS DELIBERATE.** The watermark does not
   * rewind, because §3.11's handles must be monotonic and never reused — a
   * rewind would let a later entity mint an id that a redo resurrects. **So a
   * rejected proposal is not a no-op on the FILE**, and §7.3 must say so
   * rather than letting a drafter discover a dirty dot they did not earn.
   */
  it("⚠⚠ the handle watermark does NOT rewind, and that is the one thing that changes", () => {
    const d = drawn();
    const h = new History();
    const beforeMark = watermark(d);

    const mark = h.groupMark();
    for (let i = 1; i <= 3; i++) h.execute(addOne(d, i));
    h.group(mark, "proposal");
    h.undo();

    expect(watermark(d)).toBeGreaterThan(beforeMark);
    // ⚠ And an id minted AFTER the rejection is new, never one the proposal used.
    const reused = d.nextId();
    expect(reused).not.toBe("3");
  });

  it("the same proposal fits when the stack is deep enough", () => {
    const d = drawn();
    const h = new History(100);
    const before = snap(d);
    const mark = h.groupMark();
    for (let i = 1; i <= 6; i++) h.execute(addOne(d, i));
    expect(h.group(mark, "proposal")).toBe("grouped");
    h.undo();
    expect(snap(d)).toBe(before);
  });
});
