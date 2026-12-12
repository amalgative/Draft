import { describe, expect, it } from "vitest";
import { VersionLog, changedProperties, netChange, type Delta } from "./versionLog";
import { makeCircle, makeLine, type Entity, type LineEntity } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * The durable log (`spec.md` §18.1, `plan.md` 7.1b).
 *
 * ⚠ **The claims worth testing are the ones a drafter's Thursday depends on**:
 * that a diff says what NET changed rather than replaying work that is no longer
 * there, and that restoring an old version does not destroy the newer ones.
 */
const line = (id: string, x = 0): LineEntity => makeLine(id, pt(x, 0), pt(x + 10, 0), "0");
const at = (e: LineEntity, x: number): LineEntity => ({ ...e, a: pt(x, 0) });

const step = (before: Entity[], after: Entity[], label = "Step"): Delta => ({
  label,
  time: 0,
  author: "",
  before,
  after,
});

describe("what changed between two points", () => {
  it("reports an addition, a removal and a change apart", () => {
    // `1` EXISTS before the run — that is what makes it a change rather than an
    // addition, and the distinction is the next test.
    const a = line("1");
    const b = line("2", 20);
    const c = line("3", 40);
    const diff = netChange([
      step([], [b]),
      step([b], []),
      step([a], [at(a, 5)]),
      step([], [c]),
    ]);
    // `2` was drawn and erased inside the run: it is not in the diff at all,
    // because a drafter asking "what changed" is not asking about work that is
    // no longer in the drawing.
    expect([...diff.keys()].sort()).toEqual(["1", "3"]);
    expect(diff.get("1")!.kind).toBe("changed");
    expect(diff.get("1")!.properties).toEqual(["a"]);
    expect(diff.get("3")!.kind).toBe("added");
  });

  it("an entity created inside the run reads as ADDED, not changed", () => {
    const a = line("1");
    const diff = netChange([step([], [a]), step([a], [at(a, 5)])]);
    expect(diff.get("1")!.kind).toBe("added");
    // And it is reported as it ENDED, not as it was first drawn.
    expect((diff.get("1")!.after as LineEntity).a.x).toBe(5);
  });

  it("an edit that was reverted is NOT a change", () => {
    // Moved away and back is the case that makes a step-replaying diff lie.
    const a = line("1");
    const diff = netChange([step([a], [at(a, 5)]), step([at(a, 5)], [a])]);
    expect(diff.size).toBe(0);
  });

  it("names the properties that differ, and only those", () => {
    const a = makeCircle("1", pt(0, 0), 5, "0");
    const moved = { ...a, center: pt(3, 0), layerId: "WALLS" };
    expect(changedProperties(a, moved)).toEqual(["center", "layerId"]);
    // Structural, not by reference: two equal points are two objects.
    expect(changedProperties(a, { ...a, center: pt(0, 0) })).toEqual([]);
  });
});

describe("naming a point, and coming back to it", () => {
  it("a mark records the position, and names need not be unique", () => {
    // Two drafters both calling a version "for review" is ordinary; refusing the
    // second would be a dialog about bookkeeping at the worst moment.
    const log = new VersionLog();
    log.append(step([], [line("1")]));
    const first = log.mark("for review", "k7");
    log.append(step([], [line("2", 20)]));
    const second = log.mark("for review", "m2");
    expect(first.at).toBe(1);
    expect(second.at).toBe(2);
    expect(log.marks()).toHaveLength(2);
  });

  it("restoring is a DELTA, not a rewind — the log keeps everything after it", () => {
    // ⚠⚠ §18.1's rule. The step that puts the drawing back is returned so it can
    // go through the ordinary commit path: one undoable step, recorded like any
    // other work, and versions made after it still exist.
    const log = new VersionLog();
    const a = line("1");
    log.append(step([], [a]));
    const mark = log.mark("clean");
    const b = line("2", 20);
    log.append(step([], [b])); // added since
    log.append(step([a], [at(a, 9)])); // changed since

    const now = new Map<string, Entity>([
      ["1", at(a, 9)],
      ["2", b],
    ]);
    const { before, after } = log.restoreTo(mark.at, (id) => now.get(id));

    // `2` is in before and not in after — how a deletion is spelled.
    expect(before.map((e) => e.id).sort()).toEqual(["1", "2"]);
    expect(after.map((e) => e.id)).toEqual(["1"]);
    expect((after[0] as LineEntity).a.x).toBe(0);
    // Nothing was dropped from the log by restoring.
    expect(log.length).toBe(3);
  });

  it("brings back what was erased, as it was", () => {
    const log = new VersionLog();
    const a = line("1");
    log.append(step([], [a]));
    const mark = log.mark("before the erase");
    log.append(step([a], []));
    const { before, after } = log.restoreTo(mark.at, () => undefined);
    expect(before).toEqual([]);
    expect(after).toEqual([a]);
  });

  it("a step that changed nothing is not history", () => {
    // Commands do produce these, and a log full of them is one nobody reads.
    const log = new VersionLog();
    log.append(step([], []));
    expect(log.length).toBe(0);
  });

  it("a diff to a point beyond the log is clamped, not an error", () => {
    // A mark from a file whose log was truncated must not throw in the middle of
    // a drafter's VDIFF.
    const log = new VersionLog();
    log.append(step([], [line("1")]));
    expect(log.diff(0, 99).size).toBe(1);
    expect(log.diff(99, 0).size).toBe(0);
  });
});

describe("onChanged — the seam a surface that DRAWS the history listens on", () => {
  /**
   * ⚠ **Separate from `onAppend`/`onBranch` because those are the TRANSPORT's**,
   * and their asymmetry is load-bearing: `adoptBranch` must not announce a
   * peer's branch back to the room. A panel needs the opposite.
   */
  const watched = () => {
    const log = new VersionLog();
    let n = 0;
    const off = log.onChanged(() => n++);
    return { log, count: () => n, off };
  };

  const step = (label = "s") => ({
    label,
    time: 1,
    author: "",
    before: [],
    after: [{ id: `e${Math.random()}`, type: "line" }] as never,
  });

  it("fires on an append", () => {
    const w = watched();
    w.log.append(step());
    expect(w.count()).toBe(1);
  });

  it("does NOT fire on a no-op append, which is not history", () => {
    const w = watched();
    w.log.append({ label: "nothing", time: 1, author: "", before: [], after: [] });
    expect(w.count()).toBe(0);
  });

  it("fires on a mark, a branch and a checkout", () => {
    const w = watched();
    w.log.mark("issued");
    w.log.createBranch("wip");
    w.log.checkout("wip");
    expect(w.count()).toBe(3);
  });

  it("⚠ fires on adoptBranch, where the TRANSPORT's seam deliberately does not", () => {
    // A branch that arrived from the room is a branch that must appear in the
    // graph. This is the case that makes it a second seam rather than a reuse.
    const w = watched();
    let announced = 0;
    w.log.onBranch(() => announced++);
    w.log.adoptBranch({ name: "peer", from: "main", forkAt: 0, createdAt: 1, author: "x" });
    expect(w.count()).toBe(1);
    expect(announced).toBe(0);
  });

  it("⚠ fires on hydrate, so a panel open across an OPEN stops drawing the old drawing", () => {
    const w = watched();
    w.log.hydrate({ deltas: [] });
    expect(w.count()).toBe(1);
  });

  it("stops after unsubscribing", () => {
    const w = watched();
    w.off();
    w.log.mark("x");
    expect(w.count()).toBe(0);
  });
});
