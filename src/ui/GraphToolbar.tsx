import { nodeAddCommand, nodeDeleteCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { groupKey, paletteShelves } from "./nodePalette";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { CommandSession } from "../commands/session";

/**
 * §17.7's node palette — a button per node type (added 2026-09-02), down the
 * RIGHT side of the node editor in shelves of two (decided 2026-09-04).
 *
 * ⚠⚠ **Every button runs `NODEADD` with the type filled in**, which is the same
 * rule the pane's gestures follow and the same shape `Toolbars.tsx` already uses
 * for the ribbon: a button is a way of INVOKING a command, never a second way of
 * doing what the command does. A palette that spliced a node into the graph
 * itself would skip the refusals and the undo step.
 *
 * ⚠ **The list comes from `NODE_TYPES`**, not from a list written here. A
 * palette enumerating its own types would be a second catalogue, and it would be
 * wrong the first time a node type was added — which is exactly what happened to
 * the node set, going from five to six. The SHELVES are the same rule applied
 * once further: `nodePalette.ts` derives them from each node's own sockets, so
 * there is no membership table here to fall behind either.
 *
 * ⚠⚠ **It was a single row across the top and the row could not hold it.** At 26
 * types the `Delete` button was already cut off in the floating window at a
 * comfortable width, and narrower still it drops node types — the worst version
 * of the failure, because a button that is not there does not look broken, it
 * looks like something Draft cannot do. Vertical is the axis with room: two
 * columns puts 26 buttons in 13 rows, and the SHELVES scroll rather than
 * truncate when even that does not fit. `Delete node` is pinned below them and
 * does not scroll away with the list.
 *
 * ⚠ On the RIGHT, opposite `GraphRail`'s list of graphs. They are different
 * questions — which graph am I editing, and what can I add to it — and putting
 * both down one side would make the answer to neither easy to find.
 */
/**
 * The palette's width, in px — exported because something else must keep CLEAR
 * of it: the pane-mode button `Corner3D` floats over the bottom-right of the
 * pane, and over a graph pane that corner is this palette's `Delete node`.
 */
export const GRAPH_TOOLBAR_WIDTH = 158;

export function GraphToolbar({
  session,
  selected,
}: {
  session: CommandSession;
  /** The node the pane has selected, so Delete knows what it would remove. */
  selected: string | null;
}) {
  useLanguage();

  const button = {
    font: "11px system-ui, sans-serif",
    padding: "3px 4px",
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    cursor: "pointer",
    // ⚠ Ellipsis rather than wrap: a button that grows to two lines makes its
    // row taller than the one beside it, and a shelf of ragged buttons reads as
    // a rendering fault. The full name is in the tooltip either way.
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } as const;

  return (
    <div
      role="toolbar"
      aria-label={t("graphToolbar.aria")}
      style={{
        display: "flex",
        flexDirection: "column",
        width: GRAPH_TOOLBAR_WIDTH,
        flex: "0 0 auto",
        borderLeft: "1px solid var(--border, #2a2d33)",
        // ⚠ The RAIL does not scroll — the shelves inside it do (decided
        // 2026-09-04). Scrolling the whole rail carried `Delete node` off the
        // bottom with the shelves, which is the wrong thing to lose: adding a
        // node is a choice among 26 and a drafter is already looking down the
        // list for it, but deleting one is a thing they came to this rail to do
        // with the node they have selected. It stays put.
        minHeight: 0,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "6px 6px 8px",
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
          overflowX: "hidden",
        }}
      >
      {paletteShelves().map(({ group, types }) => (
        <div key={group} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <div
            style={{
              font: "10px system-ui, sans-serif",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "var(--text-dim, #9aa0a6)",
            }}
          >
            {t(groupKey(group))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3 }}>
            {types.map((d) => (
              <button
                key={d.type}
                type="button"
                style={button}
                title={t("graphToolbar.tip.add", { type: d.type })}
                onClick={() => void runGesture(session, nodeAddCommand, [d.type])}
              >
                {d.type}
              </button>
            ))}
          </div>
        </div>
      ))}

      </div>
      <div
        style={{
          flex: "0 0 auto",
          padding: "6px",
          borderTop: "1px solid var(--border, #2a2d33)",
        }}
      >
      <button
        type="button"
        style={{ ...button, padding: "4px 8px", width: "100%" }}
        // ⚠ Disabled rather than hidden when nothing is selected: a button that
        // came and went as the selection changed would make a drafter hunt, and
        // §16.5's corner menu already settled that argument for this pane.
        disabled={!selected}
        title={t("graphToolbar.tip.delete")}
        onClick={() => selected && void runGesture(session, nodeDeleteCommand, [selected])}
      >
        {t("graphToolbar.deleteNode")}
      </button>
      </div>
    </div>
  );
}
