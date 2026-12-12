import { describe, expect, it } from "vitest";
import { VersionLog, TRUNK, type Delta } from "./versionLog";
import { mergeChains } from "./merge";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §18.2's BRANCHES — a divergent chain from a named point (`plan.md` 7.2a).
 *
 * ⚠⚠ **A branch INHERITS its parent's history rather than copying it.** That is the
 * whole design and every test here is about one consequence of it: forking is free,
 * the two chains cannot drift, and a step recorded on one side after the fork is
 * invisible on the other. Copying would be simpler to write and wrong in a way that
 * only shows up months later, when the two copies of the same step disagree.
 */

/** A one-entity step. Content only matters where a test says it does. */
function step(id: string, label = "Line", x = 0): Delta {
  return {
    label,
    time: 0,
    author: "",
    before: [],
    after: [makeLine(id, pt(x, 0), pt(x + 1, 0), "0")],
  };
}

describe("a drawing that never branches", () => {
  it("is on the trunk, with one branch record and no ceremony", () => {
    // The property that keeps branching from costing anything: an ordinary drawing
    // must behave exactly as it did before branches existed.
    const log = new VersionLog();
    expect(log.branch()).toBe(TRUNK);
    expect(log.branches().map((b) => b.name)).toEqual([TRUNK]);
    log.append(step("e1"));
    expect(log.length).toBe(1);
    expect(log.deltas()).toHaveLength(1);
  });

  it("has a trunk whose parent is null, which is what stops the walk", () => {
    // ⚠ `effective` recurses on `from` and stops on null. A trunk carrying itself
    // as its own parent — or an empty string naming a branch that does not exist —
    // is an infinite loop or an empty history, and both look like a hang.
    const trunk = new VersionLog().branches()[0];
    expect(trunk.from).toBeNull();
    expect(trunk.forkAt).toBe(0);
  });
});

describe("cutting a branch", () => {
  it("inherits everything recorded so far", () => {
    const log = new VersionLog();
    log.append(step("e1"));
    log.append(step("e2"));
    const rec = log.createBranch("wip", "sam", 500);

    expect(rec).not.toBeNull();
    expect(rec!.from).toBe(TRUNK);
    expect(rec!.forkAt).toBe(2);
    expect(rec!.author).toBe("sam");
    expect(rec!.createdAt).toBe(500);

    log.checkout("wip");
    // Not a copy — a view. But it must READ as the full history, because that is
    // what the drafter forked from.
    expect(log.length).toBe(2);
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["e1", "e2"]);
  });

  it("⚠ does not move the drawing onto it — cutting and switching are two acts", () => {
    // A `createBranch` that also checked out would make "cut a branch to come back
    // to later" impossible to express without immediately switching away again.
    const log = new VersionLog();
    log.createBranch("wip");
    expect(log.branch()).toBe(TRUNK);
  });

  it("refuses a name already taken, and a blank one", () => {
    // ⚠ Refusing rather than moving is the property the STORE relies on: Rust
    // writes a branch record with OR IGNORE because this never edits one. If this
    // silently re-cut an existing branch, the two ends would disagree about where
    // it forked and only the client's answer would change.
    const log = new VersionLog();
    expect(log.createBranch("wip")).not.toBeNull();
    expect(log.createBranch("wip")).toBeNull();
    expect(log.createBranch("")).toBeNull();
    expect(log.createBranch("   ")).toBeNull();
    expect(log.createBranch(TRUNK)).toBeNull();
    expect(log.branches()).toHaveLength(2);
  });

  it("checkout refuses an unknown branch and leaves the drawing where it was", () => {
    const log = new VersionLog();
    log.append(step("e1"));
    expect(log.checkout("nope")).toBe(false);
    expect(log.branch()).toBe(TRUNK);
    // ⚠ The vacuity half: a checkout that silently succeeded onto a branch with no
    // lists would throw on the next append, or record into nothing.
    log.append(step("e2"));
    expect(log.length).toBe(2);
  });
});

describe("⚠⚠ divergence — the property the whole slice exists for", () => {
  it("work on a branch is invisible on the trunk, and the reverse", () => {
    const log = new VersionLog();
    log.append(step("shared"));
    log.createBranch("wip");

    log.checkout("wip");
    log.append(step("branch-only"));
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["shared", "branch-only"]);

    log.checkout(TRUNK);
    // If the branch had appended into a shared array — the bug a Map of chains
    // exists to prevent — this would read three steps.
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["shared"]);

    log.append(step("trunk-only"));
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["shared", "trunk-only"]);

    log.checkout("wip");
    // ⚠ And the direction that is easy to get wrong: the branch inherits the
    // parent's PREFIX AS IT WAS AT THE FORK, not the parent as it is now. A
    // `slice(0, forkAt)` that were a plain reference would show `trunk-only` here,
    // and a drafter would see somebody else's work appear inside their own history.
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["shared", "branch-only"]);
  });

  it("a branch cut from a branch inherits through both", () => {
    // The recursion in `effective`, exercised. Three levels is where a one-deep
    // implementation stops being distinguishable from a correct one.
    const log = new VersionLog();
    log.append(step("a"));
    log.createBranch("mid");
    log.checkout("mid");
    log.append(step("b"));
    log.createBranch("leaf");
    log.checkout("leaf");
    log.append(step("c"));

    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["a", "b", "c"]);
    log.checkout("mid");
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["a", "b"]);
    log.checkout(TRUNK);
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["a"]);
  });

  it("marks come across only up to the fork", () => {
    // A mark is a position in a history. The trunk's later milestones belong to a
    // history this branch is not on, and showing them would offer a drafter a
    // restore point that does not exist here.
    const log = new VersionLog();
    log.append(step("a"));
    log.mark("before the fork");
    log.createBranch("wip");
    log.append(step("b"));
    log.mark("trunk only");

    log.checkout("wip");
    expect(log.marks().map((m) => m.name)).toEqual(["before the fork"]);
    log.mark("branch only");
    expect(log.marks().map((m) => m.name)).toEqual(["before the fork", "branch only"]);

    log.checkout(TRUNK);
    expect(log.marks().map((m) => m.name)).toEqual(["before the fork", "trunk only"]);
  });

  it("⚠ a mark made on a branch records its EFFECTIVE position", () => {
    // The off-by-the-inherited-prefix bug. `mark` numbers against `effective`, so a
    // branch's first mark after two inherited steps sits at 3, not at 1 — because
    // `restoreTo` and `diff` count in the same units. Numbering against the branch's
    // OWN chain would restore to a point two steps earlier than the drafter named.
    const log = new VersionLog();
    log.append(step("a"));
    log.append(step("b"));
    log.createBranch("wip");
    log.checkout("wip");
    log.append(step("c"));
    expect(log.mark("here").at).toBe(3);
  });
});

describe("the two chains a merge is over", () => {
  it("are each side's work SINCE the fork, and nothing before it", () => {
    // ⚠ `mergeChains` takes exactly this: two chains and a common point. Handing it
    // the inherited prefix would make every shared step look like a change both
    // sides made, and the merge would be over the whole drawing.
    const log = new VersionLog();
    log.append(step("shared"));
    log.createBranch("wip");
    log.checkout("wip");
    log.append(step("theirs"));
    log.checkout(TRUNK);
    log.append(step("mine"));

    const chains = log.chainsToMerge("wip");
    expect(chains).not.toBeNull();
    expect(chains!.mine.map((d) => d.after[0].id)).toEqual(["mine"]);
    expect(chains!.theirs.map((d) => d.after[0].id)).toEqual(["theirs"]);

    // And the engine's first real caller: two ids nobody contested both survive.
    const merged = mergeChains(chains!.mine, chains!.theirs);
    expect(merged.conflicts).toEqual([]);
    expect(merged.merged.map((e) => e.id).sort()).toEqual(["mine", "theirs"]);
  });

  it("surface a conflict when both sides moved the same entity", () => {
    // The case §18.4 draws. Both branches edit `w1`'s end point; the merge must
    // refuse to pick, rather than take the later one.
    const log = new VersionLog();
    const w1 = makeLine("w1", pt(0, 0), pt(10, 0), "0");
    log.append({ label: "Wall", time: 0, author: "", before: [], after: [w1] });
    log.createBranch("wip");

    log.checkout("wip");
    log.append({
      label: "Move",
      time: 0,
      author: "sam",
      before: [w1],
      after: [{ ...w1, b: pt(20, 0) }],
    });
    log.checkout(TRUNK);
    log.append({
      label: "Move",
      time: 0,
      author: "ada",
      before: [w1],
      after: [{ ...w1, b: pt(30, 0) }],
    });

    const chains = log.chainsToMerge("wip")!;
    const merged = mergeChains(chains.mine, chains.theirs);
    expect(merged.conflicts).toHaveLength(1);
    expect(merged.conflicts[0].id).toBe("w1");
    expect(merged.conflicts[0].kind).toBe("property");
  });

  it("is null for a branch that is not a child of the current one", () => {
    // ⚠ Refused rather than approximated. Merging two branches whose common
    // ancestor is neither of them needs an ancestry walk this does not do, and a
    // merge run from the WRONG fork point silently re-applies work that was already
    // merged — the failure nobody traces back to a fork point.
    const log = new VersionLog();
    log.createBranch("a");
    log.createBranch("b");
    log.checkout("a");
    expect(log.chainsToMerge("b")).toBeNull();
    expect(log.chainsToMerge("nope")).toBeNull();
    // And the trunk is nobody's child.
    expect(log.chainsToMerge(TRUNK)).toBeNull();
  });
});

describe("branches through the store", () => {
  it("serialize carries every branch's own chain, with per-branch seq", () => {
    const log = new VersionLog();
    log.append(step("a"));
    log.createBranch("wip", "sam", 7);
    log.checkout("wip");
    log.append(step("b"));

    const out = log.serialize();
    // ⚠ Own chains, not effective ones: `a` appears ONCE. Serialising the effective
    // chain would store the inherited prefix on both branches, and the two copies
    // would be free to drift the moment either was written to.
    expect(out.deltas).toHaveLength(2);
    const wip = out.deltas.filter((d) => d.branch === "wip");
    expect(wip).toHaveLength(1);
    // ⚠ And its seq is 1, not 2 — the branch's own position. A global ordinal would
    // renumber one branch when another grew, and the store's immutability guard
    // would then hold the OLD content under a seq that now means a different step.
    expect(wip[0].seq).toBe(1);
    expect(out.current).toBe("wip");
    expect(out.branches.find((b) => b.name === "wip")).toMatchObject({
      from: TRUNK,
      forkAt: 1,
      createdAt: 7,
      author: "sam",
    });
  });

  it("survives a round trip through serialize and hydrate", () => {
    const log = new VersionLog();
    log.append(step("a"));
    log.mark("v1");
    log.createBranch("wip", "sam", 7);
    log.checkout("wip");
    log.append(step("b"));
    log.mark("wip-v1");

    const back = new VersionLog();
    back.hydrate(log.serialize());

    expect(back.branch()).toBe("wip");
    expect(back.deltas().map((d) => d.after[0].id)).toEqual(["a", "b"]);
    expect(back.marks().map((m) => m.name)).toEqual(["v1", "wip-v1"]);
    back.checkout(TRUNK);
    expect(back.deltas().map((d) => d.after[0].id)).toEqual(["a"]);
    // ⚠ The fork point has to survive too, or the next merge is over the wrong span.
    expect(back.chainsToMerge("wip")!.theirs.map((d) => d.after[0].id)).toEqual(["b"]);
  });

  it("⚠ hydrate sorts within a branch, not across the whole payload", () => {
    // A store returns rows in whatever order it likes. Two branches interleaved and
    // each scrambled must come back as two correctly ordered chains — a single
    // global sort by seq would interleave them.
    const back = new VersionLog();
    back.hydrate({
      branches: [{ name: "wip", from: TRUNK, forkAt: 0, createdAt: 0, author: "" }],
      deltas: [
        { branch: "wip", seq: 2, label: "", time: 0, author: "", data: { before: [], after: [{ id: "w2" }] } },
        { branch: TRUNK, seq: 2, label: "", time: 0, author: "", data: { before: [], after: [{ id: "t2" }] } },
        { branch: "wip", seq: 1, label: "", time: 0, author: "", data: { before: [], after: [{ id: "w1" }] } },
        { branch: TRUNK, seq: 1, label: "", time: 0, author: "", data: { before: [], after: [{ id: "t1" }] } },
      ],
      current: TRUNK,
    });
    expect(back.deltas().map((d) => d.after[0].id)).toEqual(["t1", "t2"]);
    back.checkout("wip");
    expect(back.deltas().map((d) => d.after[0].id)).toEqual(["w1", "w2"]);
  });

  it("a log written before branches existed reads onto the trunk", () => {
    // ⚠ Every `.amdr` saved by the last four sessions has no `branch` column and no
    // registry. It must open as an ordinary unbranched drawing, not as a drawing
    // with an unnamed branch nothing can reach.
    const back = new VersionLog();
    back.hydrate({
      deltas: [
        { seq: 1, label: "Line", time: 0, author: "", data: { before: [], after: [{ id: "e1" }] } },
        { seq: 2, label: "Line", time: 0, author: "", data: { before: [], after: [{ id: "e2" }] } },
      ],
      marks: [{ name: "v1", at: 1, time: 0, author: "" }],
    });
    expect(back.branch()).toBe(TRUNK);
    expect(back.branches().map((b) => b.name)).toEqual([TRUNK]);
    expect(back.deltas()).toHaveLength(2);
    expect(back.marks().map((m) => m.name)).toEqual(["v1"]);
  });

  it("a head naming a branch the payload never carried falls back to the trunk", () => {
    // Rather than leaving the log recording into a chain nothing describes, where
    // the drafter's next edit would land somewhere they could not navigate to.
    const back = new VersionLog();
    back.hydrate({
      deltas: [{ seq: 1, label: "", time: 0, author: "", data: { before: [], after: [{ id: "e1" }] } }],
      current: "vanished",
    });
    expect(back.branch()).toBe(TRUNK);
    expect(back.deltas()).toHaveLength(1);
  });

  it("hydrate REPLACES, so a second open does not splice two drawings together", () => {
    const log = new VersionLog();
    log.append(step("stale"));
    log.createBranch("old-branch");
    log.hydrate({
      deltas: [{ seq: 1, label: "", time: 0, author: "", data: { before: [], after: [{ id: "fresh" }] } }],
    });
    expect(log.deltas().map((d) => d.after[0].id)).toEqual(["fresh"]);
    expect(log.branches().map((b) => b.name)).toEqual([TRUNK]);
  });
});

describe("states across a fork", () => {
  it("⚠ a fresh branch can still answer stateAt from the snapshot it forked at", () => {
    // Snapshots are per branch, like marks and deltas — and like marks, a branch
    // INHERITS the ones at or before its fork. Without that, `stateAt` returns null
    // on a branch until somebody saves, and `VDIFF` against a version older than the
    // fork answers "no state here" on a drawing that plainly has one.
    const log = new VersionLog();
    log.append(step("a"));
    log.addSnapshot({ at: 1, entities: [makeLine("a", pt(0, 0), pt(1, 0), "0")], tables: [] });
    log.createBranch("wip");
    log.checkout("wip");
    log.append(step("b", "Line", 5));

    const state = log.stateAt(2);
    expect(state, "the parent's snapshot covers the inherited prefix").not.toBeNull();
    expect(state!.entities.map((e) => e.id).sort()).toEqual(["a", "b"]);
  });

  it("a snapshot taken AFTER the fork on the trunk is not visible on the branch", () => {
    // The mirror of the marks rule, and the one that matters: a state captured on a
    // history this branch is not on would rebuild the drawing with the other side's
    // work folded in.
    const log = new VersionLog();
    log.append(step("a"));
    log.createBranch("wip");
    log.append(step("trunk-only"));
    log.addSnapshot({ at: 2, entities: [], tables: [] });

    log.checkout("wip");
    expect(log.snapshots()).toEqual([]);
    expect(log.stateAt(1)).toBeNull();
  });
});
