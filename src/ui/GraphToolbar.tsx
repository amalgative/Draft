import { useMemo, useState } from "react";
import { nodeAddCommand, nodeDeleteCommand, nodeTextCommand } from "../commands/graph/nodeCommands";
import { GRAPH_RECIPES } from "../engine/graph/recipes";
import { runGesture } from "../commands/gesture";
import { groupKey, nodeLabelKey, paletteShelves } from "./nodePalette";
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
  collapsed = false,
  onToggleCollapse,
}: {
  session: CommandSession;
  /** The node the pane has selected, so Delete knows what it would remove. */
  selected: string | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  useLanguage();
  const [query, setQuery] = useState("");
  const [recipesOpen, setRecipesOpen] = useState(false);

  const shelves = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = paletteShelves();
    if (!q) return all;
    return all
      .map((s) => {
        const groupMatches = t(groupKey(s.group)).toLowerCase().includes(q);
        return {
          ...s,
          types: groupMatches
            ? s.types
            : s.types.filter((d) => {
                if (d.type.toLowerCase().includes(q)) return true;
                const lk = nodeLabelKey(d.type);
                return lk !== undefined && t(lk).toLowerCase().includes(q);
              }),
        };
      })
      .filter((s) => s.types.length > 0);
  }, [query]);

  if (collapsed) {
    return (
      <div
        role="toolbar"
        aria-label={t("graphToolbar.aria")}
        style={{
          width: 26,
          flex: "0 0 auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingTop: 6,
          borderLeft: "1px solid var(--border, #2a2d33)",
          background: "var(--bg-panel)",
        }}
      >
        {onToggleCollapse && (
          <button
            type="button"
            aria-label={t("graphToolbar.collapse")}
            title={t("graphToolbar.collapse")}
            onClick={onToggleCollapse}
            style={{
              width: 20,
              height: 22,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "transparent",
              color: "var(--text-dim, #9aa0a6)",
              border: "1px solid var(--border, #2a2d33)",
              borderRadius: 3,
              cursor: "pointer",
              padding: 0,
            }}
          >
            ‹
          </button>
        )}
      </div>
    );
  }

  const button = {
    font: "11px system-ui, sans-serif",
    padding: "3px 4px",
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    borderRadius: 3,
    cursor: "pointer",
    // ⚠ Ellipsis rather than wrap: a button that grows to two lines makes its
    // row taller than the one beside it, and a shelf of ragged buttons reads as
    // a rendering fault. The full name is in the tooltip either way.
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } as const;

  const firstMatch = shelves[0]?.types[0];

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
        background: "var(--bg-panel)",
        minHeight: 0,
      }}
    >
      <div
        style={{
          padding: "5px 6px 0",
          flex: "0 0 auto",
          display: "flex",
          flexDirection: "column",
          gap: 4,
        }}
      >
        <button
          type="button"
          data-testid="graph-toolbar-recipes-btn"
          style={{ ...button, width: "100%", fontWeight: 600 }}
          onClick={() => setRecipesOpen((v) => !v)}
        >
          {t("graphRecipe.button")}
        </button>
        {recipesOpen && (
          <div
            data-testid="graph-toolbar-recipes-list"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 3,
              padding: 4,
              borderRadius: 3,
              border: "1px solid var(--border, #2a2d33)",
              background: "var(--bg)",
            }}
          >
            {GRAPH_RECIPES.map((rec) => (
              <button
                key={rec.id}
                type="button"
                title={t(rec.descKey)}
                style={{ ...button, textAlign: "left", fontSize: 10.5 }}
                onClick={() => {
                  void runGesture(session, nodeTextCommand, [rec.code]).catch(() => {});
                  setRecipesOpen(false);
                }}
              >
                {t(rec.titleKey)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "6px 6px 4px",
          borderBottom: "1px solid var(--border, #2a2d33)",
          flex: "0 0 auto",
        }}
      >
        <input
          type="search"
          value={query}
          aria-label={t("graphToolbar.searchPlaceholder")}
          placeholder={t("graphToolbar.searchPlaceholder")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && firstMatch) {
              e.preventDefault();
              void runGesture(session, nodeAddCommand, [firstMatch.type]).catch(() => {});
              setQuery("");
            } else if (e.key === "Escape") {
              setQuery("");
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            height: 22,
            padding: "2px 6px",
            borderRadius: 3,
            border: "1px solid var(--border, #2a2d33)",
            background: "var(--bg)",
            color: "var(--text, #e4e9ee)",
            font: "11px system-ui, sans-serif",
            outline: "none",
          }}
        />
        {onToggleCollapse && (
          <button
            type="button"
            aria-label={t("graphToolbar.collapse")}
            title={t("graphToolbar.collapse")}
            onClick={onToggleCollapse}
            style={{
              width: 18,
              height: 22,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "transparent",
              color: "var(--text-dim, #9aa0a6)",
              border: "none",
              cursor: "pointer",
              padding: 0,
              flexShrink: 0,
            }}
          >
            ›
          </button>
        )}
      </div>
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
      {shelves.map(({ group, types }) => (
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
            {types.map((d) => {
              const lk = nodeLabelKey(d.type);
              const tipType = lk ? `${d.type} (${t(lk)})` : d.type;
              return (
                <button
                  key={d.type}
                  type="button"
                  style={button}
                  title={t("graphToolbar.tip.add", { type: tipType })}
                  onClick={() => void runGesture(session, nodeAddCommand, [d.type]).catch(() => {})}
                >
                  {d.type}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {shelves.length === 0 && (
        <div style={{ fontSize: 11, color: "var(--text-dim, #9aa0a6)", padding: "4px 2px" }}>
          {t("graphToolbar.noMatches")}
        </div>
      )}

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
        onClick={() => selected && void runGesture(session, nodeDeleteCommand, [selected]).catch(() => {})}
      >
        {t("graphToolbar.deleteNode")}
      </button>
      </div>
    </div>
  );
}
