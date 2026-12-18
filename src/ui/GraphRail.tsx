import { registry } from "../commands/registry";
import { CommandIcon } from "./commandIcons";
import { Tooltip } from "./common/Tooltip";
import { preselectBlockToEdit } from "../commands/block/blockEditCommands";
import { t, tPlural } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";

/**
 * The graphs in this drawing, down the side of the node editor (added
 * 2026-09-02).
 *
 * ⚠⚠ **Every row and button is a DOOR onto a command that already exists** —
 * `BEDIT` to open a component, `NODEPROMOTE` to make one, `RENAME`, `PURGE`.
 * That is `BlocksPanel`'s own shape (`run(id, before)` with a preselection), and
 * it is the rule §11.1 asks for: a panel is a way of INVOKING a command, never a
 * second way of doing what the command does. A rail that spliced a definition
 * out of the block table itself would skip the cycle refusal, the undo step and
 * the version-log entry, and would look identical until the day it did not.
 *
 * ⚠ **The list is READ from the block table**, not kept beside it. §17's scope
 * decision is that a drawing carries ONE loose graph and everything reusable is
 * a component; this rail is that sentence drawn. A second registry of named
 * graphs would be a second answer to what a saved graph is.
 *
 * ⚠ Selecting a component OPENS A TAB, because that is how §7.4a edits a
 * definition and the reason is its own: a definition's geometry is not in the
 * drawing's entity table, so an in-place editor would have to inject it into the
 * host and then exclude it from save, plot, selection, snapping and every sweep.
 * The tab is jarring for one click and correct for every other reason.
 */
/**
 * The four things this rail can do to a graph, and what each needs to be usable.
 *
 * ⚠ A table rather than four hand-written buttons, so the row is one shape
 * repeated: it was four blocks of near-identical JSX, and the only differences
 * were these fields. ⚠⚠ The catalogue keys are spelled out as LITERALS — built
 * as `` `graphRail.tip.${a}` `` they would be invisible to §11's orphan-key
 * sweep and to anyone grepping for them, which is exactly what the node
 * palette's shelf headings had to be fixed for on the same day.
 *
 * ⚠ `labelKey`/`tipKey`, not `label`/`tip`. `renderedFieldsHaveKeys` reads a
 * `label` field in `src/ui/` as English prose that will never be translated, and
 * it flagged all four — correctly on its own terms, since it cannot tell a
 * catalogue key from a sentence. The `*Key` suffix is the escape that guard's own
 * message documents, and it is also just the truer name for a field holding a
 * key. Renaming to satisfy a detector is only honest when the new name is more
 * accurate than the old one; here it is.
 */
const RAIL_ACTIONS = [
  /**
   * ⚠ "New" is `NODEPROMOTE`, which turns the graph in front of the drafter into
   * a named component — not an empty graph waiting to be filled. A rail that made
   * a blank one would need somewhere to put it, and §17's scope decision says a
   * drawing has ONE loose graph to build in.
   */
  {
    command: "block.compnew",
    labelKey: "graphRail.new",
    tipKey: "graphRail.tip.new",
    needs: "always",
  },
  /**
   * ⚠⚠ **PROMOTE is kept beside New because the two answer different needs, not
   * because one is a legacy of the other** (decided 2026-09-02): *a drafter may need to
   * see what the thing does in the actual drawing*.
   *
   * A component's edit tab shows its geometry against nothing — no walls to sit
   * against, no grid of the right scale, nothing already drawn to judge it by.
   * Building loose in the drawing and promoting afterwards is the only route that
   * lets a drafter SEE the thing in context while they get it right. New is for
   * when they already know the shape and want it kept out of the drawing; Promote
   * is for when the drawing is what tells them whether it is right.
   */
  {
    command: "graph.nodePromote",
    labelKey: "graphRail.promote",
    tipKey: "graphRail.tip.promote",
    needs: "loose",
  },
  {
    command: "layer.rename",
    labelKey: "graphRail.rename",
    tipKey: "graphRail.tip.rename",
    needs: "components",
  },
  /**
   * ⚠ Delete is PURGE, which refuses a definition still in use and says so. A
   * rail button that removed one anyway would leave every reference to it drawing
   * nothing — §7.4 keeps the reference and its placement precisely so re-supplying
   * the definition restores it, and a silent break is the one outcome that cannot
   * be undone by putting the block back.
   */
  {
    command: "block.purge",
    labelKey: "graphRail.delete",
    tipKey: "graphRail.tip.delete",
    needs: "components",
  },
] as const;

export function GraphRail({
  drawing,
  session,
  version,
  collapsed = false,
  onToggleCollapse,
}: {
  drawing: Drawing;
  session: CommandSession;
  /** Bumped by the pane when the drawing changes, so the list re-reads. */
  version: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  useLanguage();
  void version;

  const run = (id: string, before?: () => void) => {
    const def = registry.get(id);
    if (!def) return;
    before?.();
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  if (collapsed) {
    return (
      <div
        style={{
          width: 26,
          flex: "0 0 auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingTop: 6,
          borderRight: "1px solid var(--border, #2a2d33)",
          background: "var(--bg-panel)",
        }}
      >
        {onToggleCollapse && (
          <button
            type="button"
            aria-label={t("graphRail.collapse")}
            title={t("graphRail.collapse")}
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
            ›
          </button>
        )}
      </div>
    );
  }

  // ⚠ Only definitions that HAVE a graph. An ordinary §7.4 block belongs in the
  // Blocks panel; listing it here would say it is something the node editor can
  // open, and opening it would show an empty graph beside geometry this tab
  // cannot usefully change.
  const components = drawing.blocks().filter((b) => b.graph);
  const loose = drawing.nodeGraph().nodes.length;

  const row = {
    display: "block",
    width: "100%",
    textAlign: "left",
    font: "12px system-ui, sans-serif",
    padding: "5px 8px",
    border: "none",
    background: "transparent",
    color: "var(--text, #e4e9ee)",
    cursor: "pointer",
  } as const;

  const iconButton = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    // ⚠ Square and equal-width, sharing the row: four of them fit any rail width
    // the list itself is usable at, and they stay put when the language changes.
    flex: "1 1 0",
    height: 26,
    padding: 0,
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    border: "1px solid var(--border, #2a2d33)",
    cursor: "pointer",
  } as const;

  return (
    <div
      style={{
        width: 168,
        flex: "0 0 auto",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        borderRight: "1px solid var(--border, #2a2d33)",
        background: "var(--bg-panel)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "6px 8px 4px",
        }}
      >
        <span
          style={{
            font: "10.5px system-ui, sans-serif",
            letterSpacing: "0.09em",
            textTransform: "uppercase",
            color: "var(--text-dim, #9aa0a6)",
          }}
        >
          {t("graphRail.title")}
        </span>
        {onToggleCollapse && (
          <button
            type="button"
            aria-label={t("graphRail.collapse")}
            title={t("graphRail.collapse")}
            onClick={onToggleCollapse}
            style={{
              width: 18,
              height: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "transparent",
              color: "var(--text-dim, #9aa0a6)",
              border: "none",
              cursor: "pointer",
              padding: 0,
            }}
          >
            ‹
          </button>
        )}
      </div>

      <div style={{ overflowY: "auto", flex: "1 1 auto", minHeight: 0 }}>
        {/*
          ⚠ The drawing's own graph is a ROW like any other, and named for what
          it is rather than left implicit. A rail that listed only components
          would leave a drafter wondering where the thing in front of them went.
        */}
        <div style={{ ...row, color: "var(--text-dim, #9aa0a6)", cursor: "default" }}>
          {tPlural("graphRail.thisDrawing", loose)}
        </div>
        {components.map((b) => (
          <button
            key={b.id}
            type="button"
            style={row}
            title={t("graphRail.tip.edit", { name: b.name })}
            onClick={() => run("block.edit", () => preselectBlockToEdit(b.name))}
          >
            {b.name}
          </button>
        ))}
        {!components.length && (
          <div style={{ ...row, color: "var(--text-dim, #9aa0a6)", cursor: "default" }}>
            {t("graphRail.noComponents")}
          </div>
        )}
      </div>

      {/*
        ⚠⚠ **ICONS, because the words did not fit** (decided 2026-09-04). Four
        text buttons — New, Promote, Rename, Delete — ran past the right edge of
        a 168px rail, so the last of them was clipped and the row could not be
        read. Shrinking the type or the padding would have bought one word and
        lost it again the first time a language was longer than English; French
        already renders these as *Nouveau*, *Promouvoir*, *Renommer* and
        *Supprimer*, which is wider still.

        ⚠ The glyphs are `commandIcons.tsx`'s OWN, keyed by the command each
        button runs. Not a second icon set for this rail: the ribbon draws the
        same mark for `block.purge` that this does, so a drafter who has learnt
        one has learnt the other, and there is one place to change it.

        ⚠⚠ The NAME moves into the tooltip rather than being dropped, and it is
        a separate element from the description rather than joined to it with a
        dash. Punctuation between two pieces of text belongs to the language
        (§10.4), and a `${name} — ${tip}` here would have hardcoded an em dash
        into every locale.
      */}
      <div
        style={{
          display: "flex",
          gap: 4,
          padding: 6,
          borderTop: "1px solid var(--border, #2a2d33)",
          flex: "0 0 auto",
        }}
      >
        {RAIL_ACTIONS.map((a) => {
          const disabled =
            a.needs === "components" ? !components.length : a.needs === "loose" ? !loose : false;
          return (
            <Tooltip
              key={a.command}
              content={
                <>
                  <div style={{ fontWeight: 600 }}>{t(a.labelKey)}</div>
                  <div>{t(a.tipKey)}</div>
                </>
              }
            >
              <button
                type="button"
                // ⚠ The visible name is gone, so the accessible one has to be
                // stated. A button whose only content is an aria-hidden glyph
                // reads as blank to a screen reader.
                aria-label={t(a.labelKey)}
                style={{ ...iconButton, opacity: disabled ? 0.4 : 1 }}
                disabled={disabled}
                onClick={() => run(a.command)}
              >
                <CommandIcon id={a.command} size={16} />
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
