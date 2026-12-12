import { describe, expect, it } from "vitest";
import {
  graphRowDetail,
  graphRows,
  hasVersionHistory,
  markDate,
  rowOf,
  versionGraph,
  type VersionGraphInput,
} from "./versionGraph";

/**
 * The shape of a version history, laid out.
 *
 * ⚠ **Tested as a pure function because the layout is the SHARED half** — the
 * History panel and the file chooser render this and nothing else. A bug here is
 * a bug in both, and a test that drove one surface would leave the other's
 * failure to be found by looking at it.
 */

const g = (over: Partial<VersionGraphInput> = {}) =>
  versionGraph({ branches: [], marks: [], current: "main", ...over });

const mark = (name: string, at: number, branch = "main", time = 0) => ({ name, at, branch, time });

describe("what is worth drawing at all", () => {
  it("⚠ reports a drawing with no history as having none, without hiding it", () => {
    // The layout still describes what it knows — one trunk, no marks. Deciding
    // that is not worth drawing is ONE question, answered here for both
    // surfaces; an early return of "nothing" from the layout would be a second
    // answer to it.
    const out = g();
    expect(hasVersionHistory(out)).toBe(false);
    expect(out.lanes.map((l) => l.branch)).toEqual(["main"]);
  });

  it("⚠ still says 'no history' for a trunk that has moved but never been marked", () => {
    // A drawing edited for an hour has a head far from zero and nothing named.
    // A graph of one line with one dot on it is not history.
    const out = g({ head: 40 });
    expect(hasVersionHistory(out)).toBe(false);
  });

  it("has history as soon as there is one mark", () => {
    expect(hasVersionHistory(g({ marks: [mark("issued", 3)] }))).toBe(true);
  });

  it("has history as soon as there is a second branch, marked or not", () => {
    const out = g({ branches: [{ name: "wip", from: "main", forkAt: 2 }] });
    expect(hasVersionHistory(out)).toBe(true);
  });
});

describe("lanes", () => {
  it("⚠ gives the trunk a lane even though nothing lists it", () => {
    // The trunk is not a row in `version_branch` — a drawing STARTS on it. A
    // summary listing only forks would otherwise drop every mark made before
    // the first branch was cut.
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 2 }],
      marks: [mark("first", 1, "main")],
    });
    expect(out.lanes.map((l) => l.branch)).toEqual(["main", "wip"]);
  });

  it("⚠ orders lanes depth-first from the root, not alphabetically", () => {
    // "alpha" forked off "wip", so it belongs beside wip. Sorted by name it
    // would sit between "main" and "wip" and its fork line would cross a lane
    // it has nothing to do with.
    const out = g({
      branches: [
        { name: "wip", from: "main", forkAt: 2 },
        { name: "alpha", from: "wip", forkAt: 5 },
      ],
      marks: [mark("a", 1, "main")],
    });
    expect(out.lanes.map((l) => l.branch)).toEqual(["main", "wip", "alpha"]);
  });

  it("orders siblings by where they forked, earliest first", () => {
    const out = g({
      branches: [
        { name: "late", from: "main", forkAt: 9 },
        { name: "early", from: "main", forkAt: 2 },
      ],
      marks: [mark("a", 1, "main")],
    });
    expect(out.lanes.map((l) => l.branch)).toEqual(["main", "early", "late"]);
  });

  it("⚠ draws a branch whose parent is missing as a root rather than dropping it", () => {
    // A partial summary must still show what it does know. Silently omitting a
    // branch is the failure a drafter cannot see.
    const out = g({
      branches: [{ name: "orphan", from: "gone", forkAt: 4 }],
      marks: [mark("a", 1, "main")],
    });
    expect(out.lanes.map((l) => l.branch)).toContain("orphan");
    expect(out.lanes.find((l) => l.branch === "orphan")!.from).toBeNull();
  });

  it("marks the branch being recorded into", () => {
    const out = g({
      current: "wip",
      branches: [{ name: "wip", from: "main", forkAt: 2 }],
      marks: [mark("a", 1, "main")],
    });
    expect(out.lanes.find((l) => l.branch === "wip")!.current).toBe(true);
    expect(out.lanes.find((l) => l.branch === "main")!.current).toBe(false);
  });
});

describe("depth, which is the vertical axis", () => {
  it("⚠ is a position in the chain, NOT a timestamp", () => {
    // Wall clocks are not monotonic across machines: a branch adopted from a
    // room carries another machine's times, and laying out by time would draw a
    // fork above the point it forked from.
    const out = g({
      marks: [mark("later", 2, "main", 1000), mark("earlier", 5, "main", 10)],
    });
    const at = out.nodes.filter((n) => n.kind === "mark").map((n) => n.at);
    expect(at).toEqual([2, 5]);
  });

  it("reaches the head of the branch being recorded into", () => {
    expect(g({ marks: [mark("a", 2)], head: 11 }).depth).toBe(11);
  });

  it("⚠ falls back to the deepest mark when no length is known", () => {
    // The chooser reads a summary without opening the drawing, so it knows
    // where the marks are and not where the branches end. A branch drawn as
    // ending at its last named version is honest about that.
    expect(g({ marks: [mark("a", 7)] }).depth).toBe(7);
  });
});

describe("edges", () => {
  it("joins a branch to its parent at the point it forked", () => {
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 2, length: 6 }],
      marks: [mark("a", 1, "main")],
    });
    const fork = out.edges.find((e) => e.kind === "fork")!;
    expect(fork.branch).toBe("wip");
    expect(fork.fromLane).toBe(0);
    expect(fork.toLane).toBe(1);
    expect(fork.fromAt).toBe(2);
    expect(fork.toAt).toBe(2);
  });

  it("⚠ starts a branch's spine at its fork, not at zero", () => {
    // A spine from 0 would draw "wip" as having existed since the drawing did,
    // which is the one thing a fork point is there to deny.
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 2, length: 6 }],
      marks: [mark("a", 1, "main")],
    });
    const spine = out.edges.find((e) => e.kind === "spine" && e.branch === "wip")!;
    expect(spine.fromAt).toBe(2);
    expect(spine.toAt).toBe(6);
  });

  it("has no spine for a branch that has not moved since it forked", () => {
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 2 }],
      marks: [mark("a", 1, "main")],
    });
    expect(out.edges.filter((e) => e.kind === "spine" && e.branch === "wip")).toEqual([]);
  });
});

describe("nodes", () => {
  it("puts a mark where it was named, carrying its name and time", () => {
    const out = g({ marks: [mark("issued for tender", 4, "main", 999)] });
    const n = out.nodes.find((x) => x.kind === "mark")!;
    expect(n).toMatchObject({ at: 4, label: "issued for tender", time: 999, lane: 0 });
  });

  it("orders one branch's marks oldest first", () => {
    const out = g({ marks: [mark("c", 9), mark("a", 1), mark("b", 5)] });
    expect(out.nodes.filter((n) => n.kind === "mark").map((n) => n.label)).toEqual(["a", "b", "c"]);
  });

  it("⚠ adds NO tip node where the newest mark is already the tip", () => {
    // A second dot on top of the last mark reads as two versions one step
    // apart, which is a history the drawing does not have.
    const out = g({ marks: [mark("a", 5)], head: 5 });
    expect(out.nodes.filter((n) => n.kind === "tip")).toEqual([]);
  });

  it("adds a tip where the branch has grown past its newest mark", () => {
    const out = g({ marks: [mark("a", 5)], head: 12 });
    const tip = out.nodes.find((n) => n.kind === "tip")!;
    expect(tip.at).toBe(12);
    expect(tip.label).toBe("main");
  });

  it("⚠ shows a freshly cut branch as a tip at its fork", () => {
    // Otherwise cutting a branch and looking at the graph shows nothing new,
    // and the drafter cannot tell whether VBRANCH worked.
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 3 }],
      marks: [mark("a", 1, "main")],
    });
    const tip = out.nodes.find((n) => n.kind === "tip" && n.branch === "wip")!;
    expect(tip.at).toBe(3);
  });
});

describe("rows, which is how a long history fits in a panel", () => {
  it("⚠ gives a row only where something HAPPENS, not one per position", () => {
    // An afternoon's drafting is hundreds of deltas. A row each would be a
    // mostly empty column thousands of pixels long with four dots in it.
    const out = g({ marks: [mark("a", 2), mark("b", 400)], head: 900 });
    expect(graphRows(out)).toEqual([900, 400, 2, 0]);
  });

  it("⚠ runs deepest first, the way the History panel beside it runs", () => {
    const rows = graphRows(g({ marks: [mark("a", 1), mark("b", 9)] }));
    expect(rows[0]).toBeGreaterThan(rows[rows.length - 1]);
  });

  it("gives a fork point a row even when nothing was named there", () => {
    const out = g({
      branches: [{ name: "wip", from: "main", forkAt: 6, length: 8 }],
      marks: [mark("a", 1, "main")],
    });
    expect(graphRows(out)).toContain(6);
  });

  it("⚠ snaps a position between rows DOWN, never up", () => {
    // Rounding up would draw a spine as reaching a version it has not reached.
    const rows = [10, 5, 0];
    expect(rowOf(rows, 10)).toBe(0);
    expect(rowOf(rows, 7)).toBe(1);
    expect(rowOf(rows, 5)).toBe(1);
    expect(rowOf(rows, 0)).toBe(2);
  });

  it("never indexes off the end for a position below every row", () => {
    expect(rowOf([10, 5], -3)).toBe(1);
    expect(rowOf([], 4)).toBe(0);
  });
});

describe("a row's labels", () => {
  it("⚠⚠ carries EVERY mark at a position, because two can share one", () => {
    // Found by driving the app. §18: a mark is identified by its POSITION and
    // names are not unique — marking, drawing nothing, and marking again is
    // ordinary. A row showing one name drew "first" and lost "issued" entirely,
    // with nothing failing.
    const rows = graphRowDetail(g({ marks: [mark("first", 1), mark("issued", 1)] }));
    const row = rows.find((r) => r.at === 1)!;
    expect(row.marks.map((m) => m.label)).toEqual(["first", "issued"]);
  });

  it("⚠ keeps them on ONE row, not one row each", () => {
    // Two names for one state. Separate rows would draw a step between them
    // that the drawing does not have.
    const rows = graphRowDetail(g({ marks: [mark("first", 1), mark("issued", 1)] }));
    expect(rows.filter((r) => r.at === 1)).toHaveLength(1);
  });

  it("falls back to the tip or root node on a row nothing was named at", () => {
    const rows = graphRowDetail(g({ marks: [mark("a", 2)], head: 9 }));
    const tip = rows.find((r) => r.at === 9)!;
    expect(tip.marks).toEqual([]);
    expect(tip.node!.kind).toBe("tip");
  });

  it("gathers marks from different branches sharing a position", () => {
    const rows = graphRowDetail(
      g({
        branches: [{ name: "wip", from: "main", forkAt: 3, length: 3 }],
        marks: [mark("on main", 3, "main"), mark("on wip", 3, "wip")],
      }),
    );
    expect(rows.find((r) => r.at === 3)!.marks).toHaveLength(2);
  });
});

/**
 * ⚠⚠ **The date is decided HERE because the chooser's width is what it costs.**
 * Driving the chooser for the first time showed every name ellipsised beside a
 * column of identical "Aug 11"s. Which rows print a date is one question, so
 * both surfaces ask it once — a renderer that decided for itself would be one
 * fact stated in two places, and the panel's answer is the one nobody re-reads.
 */
describe("which rows print a date", () => {
  const day = (d: number, h = 12) => new Date(2026, 7, d, h).getTime();

  it("⚠ prints the day ONCE for a run of marks made on it", () => {
    // An afternoon's work is many marks and one date. Repeating it on every row
    // spends the width the NAMES need.
    const rows = graphRowDetail(
      g({
        marks: [
          mark("first", 1, "main", day(11, 9)),
          mark("second", 2, "main", day(11, 14)),
          mark("third", 3, "main", day(11, 17)),
        ],
      }),
    );
    const printed = rows.filter((r) => r.showTime);
    expect(printed).toHaveLength(1);
    // Deepest first, so the newest of the run carries it — the first one read.
    expect(printed[0]!.at).toBe(3);
  });

  it("⚠ prints it again the moment the day changes", () => {
    // The guard must not be "the first row wins": a history spanning months is
    // exactly where the dates carry the meaning.
    const rows = graphRowDetail(
      g({
        marks: [
          mark("old", 1, "main", day(3)),
          mark("newer", 2, "main", day(9)),
          mark("newest", 3, "main", day(9, 18)),
        ],
      }),
    );
    expect(rows.filter((r) => r.showTime).map((r) => r.at)).toEqual([3, 1]);
  });

  it("⚠ never prints one on a row where nothing was named", () => {
    // A tip or a root is where a branch has REACHED, not when — a date there
    // would read as a version that was never cut.
    const rows = graphRowDetail(g({ marks: [mark("a", 2, "main", day(11))], head: 9 }));
    const tip = rows.find((r) => r.at === 9)!;
    expect(tip.time).toBeNull();
    expect(tip.showTime).toBe(false);
  });

  it("⚠ a run broken by an undated row still prints the day only once", () => {
    // The rule compares days, not adjacent rows: a tip between two marks made
    // on one day must not make the older one print the date again.
    const rows = graphRowDetail(
      g({
        branches: [{ name: "wip", from: "main", forkAt: 1, length: 4 }],
        marks: [mark("a", 1, "main", day(11, 9)), mark("b", 2, "wip", day(11, 15))],
      }),
    );
    expect(rows.filter((r) => r.showTime).map((r) => r.at)).toEqual([2]);
  });

  it("⚠ the printed string and the rule that hides it come from one function", () => {
    // A rule that compared days while the label printed something else could
    // hide a date that would have read differently.
    const t = day(11, 9);
    const rows = graphRowDetail(g({ marks: [mark("a", 1, "main", t)] }));
    expect(rows.find((r) => r.at === 1)!.time).toBe(t);
    expect(markDate(t)).toBe(markDate(day(11, 23)));
    expect(markDate(t)).not.toBe(markDate(day(12)));
  });
});
