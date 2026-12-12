/**
 * Laying out a version history as a graph (`spec.md` §18).
 *
 * ⚠⚠ **ONE layout for both surfaces, and this project has already paid for the
 * alternative.** The plot preview and the plotter share `plotSheet.ts` because a
 * second copy of a layout does not fail — it DRIFTS, and the half nobody
 * re-reads is the one that goes wrong. The History panel draws the open
 * drawing's history and the file chooser draws a highlighted file's; those are
 * two data sources, not two graphs, so the shape is computed exactly once here
 * and both render the result.
 *
 * ⚠ **Neutral vocabulary on purpose.** This module knows nothing about
 * `VersionLog` and nothing about the Rust summary — it takes branches, marks and
 * a head position. That is what lets the chooser, which is portable and may not
 * import §18, be handed a laid-out graph rather than a log.
 *
 * ⚠ **The vertical axis is DEPTH, not time.** `forkAt` and `VersionMark.at` are
 * both positions in a branch's effective chain, and a branch inherits its
 * parent's chain up to `forkAt` — so two branches at the same `at` are at the
 * same number of steps from the root even though they are different states.
 * That is the same axis git graphs use, and it is the reason a fork can be drawn
 * as a join at one row rather than needing timestamps to be monotonic. Wall
 * clocks are not: a drawing merged from a room carries another machine's times.
 */
import { formatDateOnly } from "../../i18n/t";

/** A branch, as both surfaces already record one. */
export interface GraphBranch {
  readonly name: string;
  /** The branch it diverged from; null only for the trunk. */
  readonly from: string | null;
  /** Position in the parent's effective chain where it diverged. */
  readonly forkAt: number;
  /**
   * How long its effective chain is now, if known.
   *
   * ⚠ **Optional because the chooser does not know it.** A summary read without
   * opening the drawing has marks but no chain length for branches other than
   * the head's. When it is missing the deepest mark stands in, which draws a
   * branch that ends at its last named version — honest about what is known.
   */
  readonly length?: number;
}

/** A named point, carrying the branch it was named on. */
export interface GraphMark {
  readonly name: string;
  readonly at: number;
  readonly time: number;
  readonly branch: string;
}

export interface VersionGraphInput {
  readonly branches: readonly GraphBranch[];
  readonly marks: readonly GraphMark[];
  /** The branch being recorded into. */
  readonly current: string;
  /** The current branch's tip, if known. */
  readonly head?: number;
}

export interface GraphNode {
  readonly kind: "mark" | "tip" | "root";
  readonly branch: string;
  readonly lane: number;
  readonly at: number;
  /** A mark's name, or a branch's name at its tip. */
  readonly label: string;
  readonly time: number | null;
  /** On the branch being recorded into. */
  readonly current: boolean;
}

/** A branch's spine, and the diagonal joining it to its parent. */
export interface GraphEdge {
  readonly kind: "spine" | "fork";
  readonly branch: string;
  readonly fromLane: number;
  readonly fromAt: number;
  readonly toLane: number;
  readonly toAt: number;
}

export interface GraphLane {
  readonly branch: string;
  readonly lane: number;
  readonly from: string | null;
  readonly forkAt: number;
  /** Its deepest point. */
  readonly tip: number;
  readonly current: boolean;
}

export interface VersionGraph {
  readonly lanes: readonly GraphLane[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  /** The deepest position anything reaches — the axis's extent. */
  readonly depth: number;
}

/**
 * Lay out a version history.
 *
 * ⚠ **It always reports what it knows, and never decides whether that is worth
 * showing** — `hasVersionHistory` does, once, for both surfaces. An early
 * return of "nothing" here would be a SECOND answer to that question, and two
 * readers of one fact with nothing comparing them is this repo's oldest defect
 * class. A drawing with one branch and no marks lays out to one root node; both
 * surfaces then decline to draw it.
 */
export function versionGraph(input: VersionGraphInput): VersionGraph {
  const known = new Map<string, GraphBranch>();
  for (const b of input.branches) known.set(b.name, b);

  /**
   * ⚠ **A mark on a branch nobody listed still gets a lane.** The trunk is not a
   * row in `version_branch` — a drawing starts on it — so a summary that lists
   * only forks would otherwise silently drop every mark made before the first
   * branch was cut.
   */
  for (const m of input.marks) {
    if (!known.has(m.branch)) known.set(m.branch, { name: m.branch, from: null, forkAt: 0 });
  }
  if (!known.has(input.current)) {
    known.set(input.current, { name: input.current, from: null, forkAt: 0 });
  }

  const tipOf = (b: GraphBranch): number => {
    const marks = input.marks.filter((m) => m.branch === b.name);
    const deepest = marks.reduce((n, m) => Math.max(n, m.at), b.forkAt);
    const head = b.name === input.current ? (input.head ?? 0) : 0;
    return Math.max(b.length ?? 0, deepest, head);
  };

  /**
   * ⚠ **Lane order is depth-first from the roots**, so a branch sits next to the
   * one it came from. Ordering by name would put "wip" three lanes from the
   * trunk it forked off and draw a fork line across two unrelated branches.
   */
  const children = new Map<string, GraphBranch[]>();
  const roots: GraphBranch[] = [];
  for (const b of known.values()) {
    const parent = b.from !== null && known.has(b.from) ? b.from : null;
    // A branch whose parent was not listed is drawn as a root rather than
    // dropped: a partial summary must still show what it does know.
    if (parent === null) {
      roots.push(b);
    } else {
      const kids = children.get(parent) ?? [];
      kids.push(b);
      children.set(parent, kids);
    }
  }
  const byFork = (a: GraphBranch, b: GraphBranch) =>
    a.forkAt - b.forkAt || a.name.localeCompare(b.name);
  roots.sort(byFork);

  const lanes: GraphLane[] = [];
  const laneOf = new Map<string, number>();
  const walk = (b: GraphBranch) => {
    const lane = lanes.length;
    laneOf.set(b.name, lane);
    lanes.push({
      branch: b.name,
      lane,
      from: b.from !== null && known.has(b.from) ? b.from : null,
      forkAt: b.forkAt,
      tip: tipOf(b),
      current: b.name === input.current,
    });
    for (const child of (children.get(b.name) ?? []).sort(byFork)) walk(child);
  };
  for (const r of roots) walk(r);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const lane of lanes) {
    const start = lane.from === null ? 0 : lane.forkAt;
    if (lane.tip > start) {
      edges.push({
        kind: "spine",
        branch: lane.branch,
        fromLane: lane.lane,
        fromAt: start,
        toLane: lane.lane,
        toAt: lane.tip,
      });
    }
    if (lane.from !== null) {
      edges.push({
        kind: "fork",
        branch: lane.branch,
        fromLane: laneOf.get(lane.from)!,
        fromAt: lane.forkAt,
        toLane: lane.lane,
        toAt: lane.forkAt,
      });
    } else {
      nodes.push({
        kind: "root",
        branch: lane.branch,
        lane: lane.lane,
        at: 0,
        label: lane.branch,
        time: null,
        current: lane.current,
      });
    }

    for (const m of input.marks.filter((x) => x.branch === lane.branch).sort((a, b) => a.at - b.at)) {
      nodes.push({
        kind: "mark",
        branch: lane.branch,
        lane: lane.lane,
        at: m.at,
        label: m.name,
        time: m.time,
        current: lane.current,
      });
    }

    /**
     * ⚠ **A tip node only where the branch has grown PAST its last mark.** A
     * branch whose newest mark is its tip already has a dot there, and a second
     * one on top of it reads as two versions one step apart.
     */
    const lastMark = nodes.reduce(
      (n, x) => (x.branch === lane.branch && x.kind === "mark" ? Math.max(n, x.at) : n),
      -1,
    );
    if (lane.tip > Math.max(lastMark, start === 0 ? 0 : start - 1)) {
      nodes.push({
        kind: "tip",
        branch: lane.branch,
        lane: lane.lane,
        at: lane.tip,
        label: lane.branch,
        time: null,
        current: lane.current,
      });
    }
  }

  const depth = lanes.reduce((n, l) => Math.max(n, l.tip), 0);
  return { lanes, nodes, edges, depth };
}

/**
 * Is there anything worth drawing?
 *
 * ⚠ **The same question both surfaces ask**, and asking it here rather than in
 * each keeps them from disagreeing about what "no history" means — the chooser
 * showing a graph for a file the panel would call empty.
 */
export function hasVersionHistory(g: VersionGraph): boolean {
  return g.lanes.length > 1 || g.nodes.some((n) => n.kind === "mark");
}

/**
 * The positions worth giving a row to, deepest first.
 *
 * ⚠⚠ **A row per POSITION would be unreadable and this is why.** Depth counts
 * deltas, and an afternoon's drafting is hundreds of them — a graph a row tall
 * for each would be a mostly empty column thousands of pixels long with four
 * dots in it. Only positions where something happens get a row: a mark, a fork,
 * a branch's tip, and the root.
 *
 * ⚠ **Deepest first, matching the History panel it sits beside.** That panel is
 * read from "now" backwards because that is the direction a drafter thinks in
 * when they want to go back, and two histories in one panel disagreeing about
 * which way time runs is worse than either choice.
 *
 * ⚠ **Shared rather than done in each renderer** for the same reason the layout
 * is: two surfaces that compressed differently would put a fork on different
 * rows and one of them would be wrong about which mark it came after.
 */
export function graphRows(g: VersionGraph): number[] {
  const at = new Set<number>([0]);
  for (const n of g.nodes) at.add(n.at);
  for (const l of g.lanes) {
    at.add(l.tip);
    if (l.from !== null) at.add(l.forkAt);
  }
  return [...at].sort((a, b) => b - a);
}

/**
 * Which row a position sits on.
 *
 * ⚠ **Snaps DOWN to the deepest row at or below it**, never up. A spine passing
 * a position with no row of its own must be drawn as still below the mark above
 * it; rounding the other way would draw a branch as reaching a version it has
 * not reached.
 */
export function rowOf(rows: readonly number[], at: number): number {
  for (let i = 0; i < rows.length; i++) if (rows[i] <= at) return i;
  return Math.max(0, rows.length - 1);
}

/** What one row of the graph says. */
export interface GraphRow {
  readonly at: number;
  /** Every mark named at this position, oldest first. */
  readonly marks: readonly GraphNode[];
  /** The node the row's dot belongs to when nothing was named here. */
  readonly node: GraphNode | null;
  /** When this state was named, if it was. */
  readonly time: number | null;
  /**
   * Whether this row prints its date.
   *
   * ⚠⚠ **A date on every row is what squeezed the names out of the chooser.**
   * The preview is a fixed column beside a file list, and an afternoon's marks
   * all carry the same day — so eight rows spent 45px each repeating "Aug 11"
   * while the NAMES beside them ellipsised away. Reading downwards, only the
   * first row of each day says which day it is; the rest inherit it, the way a
   * dated list is read anyway.
   *
   * ⚠ **Decided HERE rather than in the renderer**, so both surfaces print the
   * same dates. Two surfaces that each decided this would be one fact stated in
   * two places, which is this repo's oldest defect class.
   */
  readonly showTime: boolean;
}

/**
 * The date a version was named — a version is recognised by its day, not its
 * second.
 *
 * ⚠ **The visibility rule above and the string printed come from ONE
 * function.** A rule that hid "the same day as the row above" while the label
 * was formatted somewhere else could hide a date that would have printed
 * differently.
 */
export const markDate = (ms: number) =>
  formatDateOnly(ms, { day: "numeric", month: "short" });

/**
 * The rows, each carrying EVERY mark at its position.
 *
 * ⚠⚠ **Two marks can share a position, and a row that showed one would silently
 * lose the other.** §18 is explicit that a mark is identified by its POSITION and
 * that names are neither unique nor identifiers — so naming a version, drawing
 * nothing, and naming it again is ordinary and produces two marks at one step.
 * **Found by driving the app**: a drawing marked "first" and "issued" at step 1
 * drew one dot labelled "first", and "issued" was nowhere. Nothing failed; the
 * version was simply not on screen.
 *
 * ⚠ **One DOT, several names — not one row each.** The two marks are two names
 * for one state, and stacking them on separate rows would draw a history with a
 * step between them that the drawing does not have.
 */
export function graphRowDetail(g: VersionGraph): GraphRow[] {
  const rows = graphRows(g).map((at) => {
    const here = g.nodes.filter((n) => n.at === at);
    const marks = here.filter((n) => n.kind === "mark");
    /* The oldest name at this position dates it. The marks share a state, so
       any of their times describes it; taking the first keeps two surfaces
       from disagreeing about which. */
    const time = marks.reduce<number | null>((acc, m) => acc ?? m.time, null);
    return { at, marks, node: marks.length ? null : (here[0] ?? null), time };
  });

  // Deepest first, so this runs newest to oldest — the direction it is read.
  let printed: string | null = null;
  return rows.map((r) => {
    const day = r.time === null ? null : markDate(r.time);
    const showTime = day !== null && day !== printed;
    if (day !== null) printed = day;
    return { ...r, showTime };
  });
}
