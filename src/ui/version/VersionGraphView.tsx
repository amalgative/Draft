import { t } from "../../i18n/t";
import {
  graphRowDetail,
  graphRows,
  hasVersionHistory,
  markDate,
  rowOf,
  type VersionGraph,
} from "./versionGraph";

/**
 * A version history, drawn (`spec.md` §18).
 *
 * ⚠⚠ **The ONE renderer, and it takes a laid-out graph rather than a log.** The
 * History panel feeds it the open drawing's `VersionLog`; the file chooser feeds
 * it a summary read without opening a file. Neither shape reaches this
 * component — `versionGraph` turns both into the same thing — which is what lets
 * the chooser stay portable and what stops the two drawings from drifting.
 *
 * ⚠ **Drawn deepest-first**, so it runs the same direction as the command
 * history it shares a panel with. `graphRows` decides that once, for both.
 */

/**
 * ⚠⚠ **Compact is not merely "shorter rows" — the GUTTER is what the chooser
 * cannot afford.** The gutter grows by one lane-width per branch, and it grows
 * out of the same fixed column the names are written in: at 16px a lane, a
 * drawing with six branches spent 104px of a 210px preview on the graph and
 * every name beside it ellipsised to "option …". Two branches' marks read
 * identically. **Found by driving the chooser for the first time** — the panel,
 * which is wide, showed the same graph in full and nothing failed.
 */
const ROW = 26;
const COMPACT_ROW = 20;
const LANE = 16;
const COMPACT_LANE = 11;
const LEFT = 12;
const COMPACT_LEFT = 8;
const DOT = 4;
/** ⚠ Tightened WITH the lane. A 5px radius on an 11px pitch touches its
    neighbour, which draws two branches as one thick line. */
const COMPACT_DOT = 3;

export function VersionGraphView({
  graph,
  onPick,
  compact,
}: {
  graph: VersionGraph;
  /** Clicking a named version, when the host can do something with one. */
  onPick?: (mark: string, branch: string) => void;
  /** Tighter, for the chooser's preview beside a file list. */
  compact?: boolean;
}) {
  if (!hasVersionHistory(graph)) return null;

  const rows = graphRows(graph);
  const detail = graphRowDetail(graph);
  const rowH = compact ? COMPACT_ROW : ROW;
  const laneW = compact ? COMPACT_LANE : LANE;
  const left = compact ? COMPACT_LEFT : LEFT;
  const dot = compact ? COMPACT_DOT : DOT;
  const y = (at: number) => rowOf(rows, at) * rowH + rowH / 2;
  const x = (lane: number) => left + lane * laneW;
  const gutter = x(graph.lanes.length - 1) + left;
  /** One lane is one branch, and that branch is the one being recorded into. */
  const branchesNamed = graph.lanes.length > 1;
  const height = rows.length * rowH;

  return (
    <div style={{ position: "relative", font: `${compact ? 11 : 12}px/1.4 system-ui, sans-serif` }}>
      <svg
        width={gutter}
        height={height}
        style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}
        aria-hidden
      >
        {graph.edges.map((e, i) =>
          e.kind === "spine" ? (
            <line
              key={i}
              x1={x(e.fromLane)}
              y1={y(e.fromAt)}
              x2={x(e.toLane)}
              y2={y(e.toAt)}
              stroke={laneColour(e.fromLane)}
              strokeWidth={2}
            />
          ) : (
            /* A fork is drawn as a curve into the parent's lane rather than a
               straight diagonal: at one row's height a diagonal reads as a lane
               that moved sideways, which is the opposite of what a fork means. */
            <path
              key={i}
              d={`M ${x(e.toLane)} ${y(e.toAt)} C ${x(e.toLane)} ${y(e.toAt) + rowH * 0.5}, ${x(
                e.fromLane,
              )} ${y(e.fromAt)}, ${x(e.fromLane)} ${y(e.fromAt) + rowH * 0.5}`}
              fill="none"
              stroke={laneColour(e.toLane)}
              strokeWidth={2}
              opacity={0.8}
            />
          ),
        )}
        {/* ⚠ ONE dot per (lane, position), not per node. Two marks at one
            position are two NAMES for one state — drawing two circles stacks
            them exactly on top of each other, which is invisible until the day
            it is not. The filled "mark" node wins so a named state still reads
            as named. */}
        {dedupeDots(graph.nodes).map((n, i) => (
          <circle
            key={i}
            cx={x(n.lane)}
            cy={y(n.at)}
            r={n.kind === "mark" ? dot + 1 : dot - 1}
            /* A mark is filled; a tip or root is hollow. The difference a
               drafter needs at a glance is "named" versus "just where it is". */
            fill={n.kind === "mark" ? laneColour(n.lane) : "var(--bg-panel)"}
            stroke={laneColour(n.lane)}
            strokeWidth={2}
          />
        ))}
      </svg>

      <div style={{ marginLeft: gutter, height }}>
        {detail.map((row, r) => {
          /* ⚠ EVERY mark at this position, not the first. Two names for one
             state is ordinary (§18) and showing one silently loses the other —
             which is exactly what this did until it was driven. */
          const named = row.marks.length > 0;
          const lead = row.marks[0] ?? row.node;
          if (!lead) return <div key={r} style={{ height: rowH }} />;
          const pick = named && onPick ? () => onPick(lead.label, lead.branch) : undefined;
          return (
            <div
              key={r}
              onClick={pick}
              /**
               * ⚠⚠ Three English strings lived in this tooltip, and no
               * instrument saw any of them: a `title=` attribute built from
               * template literals is not a call form the echo inventory reads,
               * and the census does not reach a template literal here.
               */
              title={
                named
                  ? `${row.marks
                      .map((m) =>
                        t("version.graph.markOnBranch", { mark: m.label, branch: m.branch }),
                      )
                      .join("\n")}${pick ? `\n${t("version.graph.clickToOpen")}` : ""}`
                  : t("version.graph.branchIsHere", { branch: lead.branch })
              }
              style={{
                height: rowH,
                display: "flex",
                alignItems: "center",
                gap: 6,
                cursor: pick ? "pointer" : "default",
                color: named ? "var(--text)" : "var(--text-dim)",
                overflow: "hidden",
                whiteSpace: "nowrap",
              }}
            >
              {/* ⚠⚠ **Each mark carries its OWN branch.** A row gathers every mark
                  at a position and those can be on DIFFERENT branches — a fork
                  point is exactly where that happens — so one branch name beside
                  the group attributes somebody's branch work to the trunk.
                  Found by driving: "revised stair core" was cut on `wip` and the
                  row said `main`. */}
              <span style={{ textOverflow: "ellipsis", overflow: "hidden" }}>
                {named
                  ? row.marks.map((m, k) => (
                      <span key={k}>
                        {k > 0 && ", "}
                        {m.label}
                        {/* ⚠⚠ **Every mark is named, or none is — and which one
                            depends on the GRAPH, not on the mark.** The reason
                            for hiding a branch name is that "main" beside every
                            row of a drawing that has only ever had one branch is
                            a word a drafter stops reading; that reason expires
                            the moment there are two lanes. Hiding it on the
                            CURRENT branch instead left the file chooser drawing
                            two rows labelled `main`, one labelled nothing, and
                            the word `wip` nowhere on a drawing standing on it —
                            where absence reads as "the same as the others".
                            ⚠ The panel could get away with it because the branch
                            you are recording into is on screen elsewhere; the
                            chooser shows a drawing you have NOT opened, and its
                            branch is precisely what you do not know. Found by
                            driving the chooser for the first time. */}
                        {branchesNamed && (
                          /* ⚠ The branch being recorded into is the ACCENT one.
                             "Which branch is this drawing on" is the question a
                             chooser is asked about a file nobody has opened, and
                             the answer belongs on the lane rather than only in a
                             line of prose under the list. Same source as that
                             line — one summary, one hop — so the two cannot
                             disagree. */
                          <span
                            style={{
                              color: m.current ? "var(--accent)" : "var(--text-dim)",
                              fontSize: 11,
                            }}
                          >
                            {" "}
                            {m.branch}
                          </span>
                        )}
                      </span>
                    ))
                  : lead.branch}
              </span>
              {/* ⚠ The date is `flex: 0 0 auto` and the NAME is what shrinks —
                  but only on the rows that print one. `graphRowDetail` decides
                  which, once, for both surfaces. */}
              {row.showTime && row.time !== null && (
                <span
                  style={{
                    marginLeft: "auto",
                    flex: "0 0 auto",
                    color: "var(--text-dim)",
                    fontSize: 11,
                  }}
                >
                  {markDate(row.time)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * One node per (lane, position) — a filled mark in preference to a hollow tip.
 */
function dedupeDots(nodes: VersionGraph["nodes"]): VersionGraph["nodes"] {
  const best = new Map<string, VersionGraph["nodes"][number]>();
  for (const n of nodes) {
    const key = `${n.lane}:${n.at}`;
    const seen = best.get(key);
    if (!seen || (seen.kind !== "mark" && n.kind === "mark")) best.set(key, n);
  }
  return [...best.values()];
}

/**
 * ⚠ **Lane colours come from the theme, not from a palette of literals**, so a
 * graph drawn in the chooser and one drawn in the panel are the same colours,
 * and both follow the dark-mode work done on 2026-08-11.
 */
function laneColour(lane: number): string {
  return lane === 0 ? "var(--accent)" : `var(--lane-${(lane % 4) + 1}, var(--text-dim))`;
}
