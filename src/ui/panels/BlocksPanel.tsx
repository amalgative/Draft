import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import { registry } from "../../commands/registry";
import { actionItem, commandItem, PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { PanelToolbar } from "./PanelToolbar";
import { preselectBlock, purgeBlock } from "../../commands/block/blockCommands";
import { preselectBlockToEdit } from "../../commands/block/blockEditCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { blockRenameRefusal, RenameBlockCommand } from "../../engine/commands/renameCommands";
import { BlockThumbnail } from "../BlockThumbnail";
import { CommandIcon } from "../commandIcons";
import { RemoveIcon } from "../icons";
import type { CommandSession } from "../../commands/session";

/**
 * The Blocks panel (spec.md §7.4, §11.4).
 *
 * §11.4's inventory says what it is for in one line: "insert by picking rather
 * than by typing a name". That is the whole case for it — INSERT asks for a name
 * before it asks for a point, and a name is the one thing a drafter with twenty
 * door symbols cannot remember.
 *
 * **Clicking a row PRESELECTS the block and runs INSERT**, rather than
 * inserting. §3.4's noun-verb rule applied to blocks: the definition is chosen,
 * the insertion point is not, and only a command can ask for a point — with the
 * live preview of the whole symbol that makes placement judgeable. So the panel
 * chooses and the command places, which is also what keeps this an action with
 * an id rather than a click that reaches into the drawing.
 *
 * **The ✕ calls `purgeBlock`, the same function PURGE calls**, the arrangement
 * §16.4's panel makes for restore. One path, one refusal, one sentence.
 */
export function BlocksPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  /**
   * ⚠ Subscribes this panel to the language — dockview mounts it outside App's
   * React tree, so it would keep its last render after a switch.
   */
  useLanguage();
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  /**
   * §11.4's right-click, which this panel did not have.
   *
   * ⚠ The row it was opened ON is held with the anchor. A menu that acted on
   * "the selected block" would need a selection this panel does not have, and
   * acting on the last-clicked row instead is how a context menu ends up
   * purging something the drafter was not pointing at.
   */
  const menu = usePanelMenu();
  const [target, setTarget] = useState<string | null>(null);
  /**
   * The row whose name is being edited, and the text so far.
   *
   * ⚠ Held as `{ id, text }` rather than as two pieces of state: "which row has
   * the box" and "what is in it" have exactly one answer between them, and two
   * fields could disagree about it — the same argument `LayersPanel`'s editor
   * makes for its own sentinel.
   */
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "blocks" | "components" | "xrefs">("all");

  const blocks = drawing.blocks();
  const usage = drawing.blockUsage();
  const q = query.trim().toLowerCase();
  const filtered = blocks.filter((b) => {
    if (q && !b.name.toLowerCase().includes(q)) return false;
    const isXref = b.source !== undefined;
    const isComp = !isXref && (Boolean(b.graph) || Object.keys(b.params ?? {}).length > 0);
    if (kindFilter === "xrefs") return isXref;
    if (kindFilter === "components") return isComp;
    if (kindFilter === "blocks") return !isXref && !isComp;
    return true;
  });

  /** Run a command by id, with an optional preselection — §3.4's noun first. */
  const run = (id: string, before?: () => void) => {
    const def = registry.get(id);
    if (!def) return;
    before?.();
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  /** Purge one definition, saying why when it will not go. */
  const purge = (id: string, name: string) => {
    const why = purgeBlock(drawing, id, historyFor(drawing));
    session.echo(why ?? t("blocksPanel.echo.purged", { name }), why ? "error" : "info");
  };

  /**
   * Commit the name in the box, or keep the box open with the reason.
   *
   * ⚠ Blur commits rather than cancels, matching `LayersPanel`: a drafter who
   * types a name and clicks away means the name. An invalid one keeps the box,
   * which is what stops that rule losing work.
   */
  const commitRename = () => {
    const e = renaming;
    if (!e) return;
    const def = drawing.block(e.id);
    if (!def) return setRenaming(null);
    if (e.text.trim() === def.name) return setRenaming(null);
    const why = blockRenameRefusal(drawing, e.id, e.text);
    if (why) {
      session.echo(t("blocks.tip.renameRefused", { name: def.name, reason: why }), "error");
      return;
    }
    historyFor(drawing).execute(new RenameBlockCommand(drawing, e.id, e.text));
    setRenaming(null);
  };

  /**
   * The footer strip, and the argument for it is `LayersPanel`'s own: **a note
   * naming the command a drafter should have typed is not a door.**
   *
   * ⚠⚠ **Rendered by BOTH branches, and it was not at first.** The empty state
   * returns early, so this lived only in the populated panel — absent at exactly
   * the moment it is the only thing that can help. The empty text reads "No
   * block definitions yet. Use BLOCK", so the one panel state that NAMED the
   * command was the one with no button to run it. Found by opening the panel and
   * looking; no test noticed, because a test asks a panel that has rows.
   */
  /**
   * ⚠ Only what acts on a DEFINITION. `EXPLODE`, `ATTEDIT` and `ATTEXT` are
   * block commands and are deliberately absent: they act on a reference
   * selected in the DRAWING, so a button here would act on something this panel
   * is not showing. The right-click menu and the command line still reach them.
   */
  const toolbar = (
    <PanelToolbar
      session={session}
      items={[
        { command: "block.define" },
        { command: "block.compnew" },
        { command: "block.wblock" },
        { command: "block.purge" },
        { command: "block.library", separatorBefore: true },
      ]}
    />
  );

  const footer = (
    <div
      style={{
        marginTop: "auto",
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 6px",
        borderTop: "1px solid var(--border)",
      }}
    >
      {/*
        ⚠⚠ **`+ New` WAS HERE and has gone, which is a correction rather than a
        loss.** The toolbar above runs `block.define` too, and two controls for
        one command in one panel is the clutter the toolbar was added to remove.
        The panel's actions live in ONE place now; this strip keeps the sentence
        that says where the rest of them are.
      */}
      <span
        style={{
          color: "var(--text-dim)",
          fontSize: 11,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {t("blocksPanel.tip.rightClick")}
      </span>
    </div>
  );

  if (!blocks.length) {
    return (
      <div className="views-panel" onContextMenu={menu.open}>
        {toolbar}
        <div className="palette-empty">
        {/* ⚠ BLOCK is a TYPED command — canonical. Only the sentence around it
            translates. */}
        {t("blocksPanel.empty.before")} <code>BLOCK</code> {t("blocksPanel.empty.after")}
        {/*
          ⚠ The EMPTY panel gets a menu too, offering the one command that fills
          it. Right-clicking an empty panel used to reach the webview's own
          menu; suppressing that left it answering nothing at all, which is
          better and still not an answer. The command it offers is the same one
          the sentence above names.
        */}
        </div>
        {footer}
        <PanelMenu
          anchor={menu.anchor}
          onClose={menu.close}
          items={panelLevelItems(session, "blocks")}
        />
      </div>
    );
  }

  return (
    <div
      className="views-panel"
      /**
       * ⚠ The panel BACKGROUND answers too, not only a row — the same gap
       * `LayersPanel` records finding. Once a drawing HAS definitions the empty
       * state is gone, so `.palette-empty`'s menu goes with it and the space
       * beside the rows fell through to nothing. Views and Xrefs already wired
       * this; Blocks was the one left.
       */
      onContextMenu={(e) => {
        // ⚠⚠ CLEARS the target first. `target` is whatever row was opened last,
        // and reusing it here would answer a right-click on empty space with
        // some block's Purge — which is precisely the "purging something the
        // drafter was not pointing at" this panel's own comment warns about.
        setTarget(null);
        menu.open(e);
      }}
    >
      {toolbar}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          padding: "4px 6px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <input
          type="text"
          data-testid="blocks-panel-search"
          value={query}
          placeholder={t("blocksPanel.searchPlaceholder")}
          aria-label={t("blocksPanel.searchPlaceholder")}
          onChange={(e) => setQuery(e.target.value)}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            color: "var(--text)",
            fontSize: 11,
          }}
        />
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
          {(
            [
              ["all", t("blocksPanel.filter.all")],
              ["blocks", t("blocksPanel.filter.blocks")],
              ["components", t("blocksPanel.filter.components")],
              ["xrefs", t("blocksPanel.filter.xrefs")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={["blocks-filter", id].join("-")}
              aria-pressed={kindFilter === id}
              onClick={() => setKindFilter(id)}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: kindFilter === id ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: kindFilter === id ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent",
                color: kindFilter === id ? "var(--accent)" : "var(--text-dim)",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {filtered.length === 0 && (
        <div style={{ padding: "8px 10px", fontSize: 11, color: "var(--text-dim)" }}>
          {t("blocksPanel.noMatches")}
        </div>
      )}
      {filtered.map((b) => {
        const used = usage.get(b.id) ?? 0;
        const src = b.source;
        return (
          <div
            className="views-row"
            key={b.id}
            onContextMenu={(e) => {
              setTarget(b.id);
              menu.open(e);
            }}
          >
            {/*
              ⚠⚠ **The editor REPLACES the row button rather than sitting inside
              it.** The row is a `<button>` whose job is INSERT; an `<input>`
              nested in one is invalid markup, and every click meant for the text
              box would place a block instead. So renaming swaps the control out,
              keeping the thumbnail beside it so the row does not jump.
            */}
            {renaming?.id === b.id ? (
              <span className="views-restore has-thumb" style={{ cursor: "default" }}>
                <BlockThumbnail definition={b} lookup={(id) => drawing.block(id)} />
                <input
                  autoFocus
                  aria-label={t("blocksPanel.aria.renameBlock")}
                  value={renaming.text}
                  onChange={(ev) => setRenaming({ id: b.id, text: ev.target.value })}
                  onKeyDown={(ev) => {
                    // ⚠ Stopped from PROPAGATING, both. Escape is routed at the
                    // window (§10.2's double-cancel) and would reach the command
                    // line; Enter in a panel must not become a command-line Enter.
                    if (ev.key === "Enter") {
                      ev.preventDefault();
                      ev.stopPropagation();
                      commitRename();
                    } else if (ev.key === "Escape") {
                      ev.preventDefault();
                      ev.stopPropagation();
                      setRenaming(null);
                    }
                  }}
                  onBlur={commitRename}
                  style={{
                    font: "inherit",
                    flex: 1,
                    minWidth: 0,
                    // ⚠ NO `background` — the stylesheet owns it. An inline
                    // `var(--bg)` is what made `LayersPanel`'s box transparent:
                    // there is no such token, and an unresolved var() still
                    // outranks the themed rule while resolving to `transparent`.
                    color: "var(--text)",
                    border: "1px solid var(--accent)",
                    padding: "0 2px",
                  }}
                />
              </span>
            ) : (
            <button
              type="button"
              className="views-restore has-thumb"
              title={
                src
                  ? t("blocks.tip.placeAnother", { name: b.name, source: src.path })
                  : `Insert "${b.name}"`
              }
              onClick={() => run("block.insert", () => preselectBlock(b.id))}
            >
              {/*
                ⚠ The SHAPE leads the row, because that is what §11.4's "insert by
                picking rather than by typing a name" actually asks for — a name
                is only half of picking, and twenty door symbols are told apart by
                what they look like.
                ⚠ `drawing.block` and not a closure over `blocks`: the lookup
                expands NESTED definitions, and a stale array would draw a block
                built from other blocks as an empty box.
              */}
              <BlockThumbnail definition={b} lookup={(id) => drawing.block(id)} />
              <span className="views-text">
                <span className="views-name">{b.name}</span>
                <span className="views-detail">
                  {describeUse(
                    used,
                    b.entities.length,
                    src !== undefined,
                    Object.keys(b.params ?? {}).length,
                  )}
                </span>
              </span>
            </button>
            )}
            {/*
              ⚠ EDIT as a button, not only as a right-click item. §7.4a's editor
              is the surface that redefinition lives on, and a drafter who wants
              to change a symbol should not have to know that a right-click is
              where the door is — the same argument `LayersPanel`'s footer strip
              makes about a note naming a command.
              ⚠ An XREF is not edited here: its geometry belongs to another file,
              which is what §7.5 makes it. Disabled with the reason rather than
              absent.
            */}
            <button
              type="button"
              className="views-delete"
              aria-label={t("blocksPanel.aria.edit", { name: b.name })}
              disabled={src !== undefined}
              title={
                src
                  ? t("blocks.refuse.renameXref", { name: b.name })
                  : t("blocksPanel.tip.edit", { name: b.name })
              }
              onClick={() => run("block.edit", () => preselectBlockToEdit(b.name))}
            >
              {/*
                ⚠ The house glyph, not a dingbat. `block.edit` already HAS an
                icon in `commandIcons.tsx` — the button and the ribbon entry for
                the same command should be the same picture, and a text symbol
                here would repeat the emoji-beside-SVG mismatch the Layers panel
                was fixed for this morning.
              */}
              <CommandIcon id="block.edit" size={13} />
            </button>
            <button
              type="button"
              className="views-delete"
              aria-label={t("blocksPanel.aria.purge", { name: b.name })}
              // A definition in use cannot go, and the tooltip says so rather
              // than the button vanishing: a drafter wondering why they cannot
              // delete something needs the count, not an absence.
              disabled={used > 0}
              title={
                used > 0
                  ? tPlural("blocks.refuse.inUse", used, { name: b.name })
                  : t("blocksPanel.tip.purge", { name: b.name })
              }
              onClick={() => purge(b.id, b.name)}
            >
              <RemoveIcon />
            </button>
          </div>
        );
      })}
      {(() => {
        const b = blocks.find((x) => x.id === target);
        // ⚠ No row in play — this was opened on the panel's own background, so
        // it gets the PANEL-level menu rather than nothing. Returning null here
        // is what made the populated panel silent while the empty one answered.
        if (!b)
          return (
            <PanelMenu
              anchor={menu.anchor}
              onClose={menu.close}
              items={panelLevelItems(session, "blocks")}
            />
          );
        const used = usage.get(b.id) ?? 0;
        return (
          <PanelMenu
            anchor={menu.anchor}
            onClose={menu.close}
            items={[
              commandItem(session, "block.insert", {
                label: `Insert "${b.name}"`,
                // The same preselection clicking the row makes — §3.4's noun.
                before: () => preselectBlock(b.id),
              }),
              /**
               * ⚠⚠ **This pointed at `block.define` and was a DEAD END.** BLOCK
               * refuses a name already in use — *"redefining an existing block
               * is not supported yet"* — so the menu offered Redefine and the
               * command said no. §7.4a's editor is the surface that refusal was
               * waiting for, and this is now it.
               */
              commandItem(session, "block.edit", {
                label: `Edit "${b.name}"…`,
                before: () => preselectBlockToEdit(b.name),
              }),
              /**
               * ⚠ RENAME, which had no door at all before 2026-08-31 — not in
               * this menu, not on the row, and not as a command: blocks are not
               * a `RenameKind`, so REN could not reach them either. The refusal
               * is computed on the CURRENT name so an xref's row explains itself
               * rather than offering an item that would be reverted by the next
               * reload.
               */
              actionItem(
                t("blocks.menu.rename", { name: b.name }),
                "opens the row's own name box; the same `RenameBlockCommand` and " +
                  "the same refusal the box uses, so there is one rule",
                () => {
                  setRenaming({ id: b.id, text: b.name });
                  menu.close();
                },
                { disabled: blockRenameRefusal(drawing, b.id, b.name) !== null },
              ),
              commandItem(session, "block.attdef", { separatorBefore: true }),
              actionItem(
                t("blocksPanel.tip.purge", { name: b.name }),
                "the ✕ on this row already calls `purgeBlock` for this definition; " +
                  "the PURGE command asks WHICH, and a right-click has answered that",
                () => {
                  const why = purgeBlock(drawing, b.id, historyFor(drawing));
                  session.echo(
                    why ?? t("blocksPanel.echo.purged", { name: b.name }),
                    why ? "error" : "info",
                  );
                  menu.close();
                },
                {
                  separatorBefore: true,
                  // Disabled rather than absent, for the reason the ✕ is: a
                  // drafter wondering why they cannot delete something needs the
                  // count, and an item that vanishes teaches nothing.
                  disabled: used > 0,
                },
              ),
            ]}
          />
        );
      })()}

      {footer}
    </div>
  );
}


/**
 * What a row says under the name: how many references, and how big.
 *
 * The COUNT first, because it is the thing that decides whether a definition can
 * be purged and the thing that tells a drafter whether a block is load-bearing.
 * "Unused" is spelled out rather than shown as `0`, since it is the state that
 * means something.
 *
 * ⚠ **"External reference" comes FIRST for an xref, and this was found by
 * looking rather than by testing.** §7.5's references are block definitions
 * (§7.4), so they appear here — correctly, since PURGE is how one is removed —
 * and the row read `site · 1 reference · 3 objects`, identical to a door symbol.
 * Clicking it places another copy of somebody else's entire drawing, and nothing
 * on the row said the geometry was not this drawing's to edit. An xref belongs
 * in this panel; being indistinguishable in it does not.
 *
 * ⚠⚠ **And §17.6's COMPONENT says so, for the same reason.** A component is a
 * block definition, so it appears here — correctly, since PURGE is how one is
 * removed and clicking a row is how one is placed — and clicking it starts an
 * INSERT that asks questions an ordinary block never asks. A row that read
 * identically to a door symbol would make those prompts arrive from nowhere.
 * The parameter COUNT rather than the word alone, because it is the thing that
 * says how much the drafter is about to be asked.
 */
export function describeUse(
  used: number,
  entities: number,
  xref = false,
  parameters = 0,
): string {
  // ⚠ `tPlural`, not `used === 1`. English and French disagree at ZERO, and the
  // rule belongs to the LANGUAGE — see the doc block in `t.ts`.
  const refs = used === 0 ? t("blocks.use.unused") : tPlural("blocks.use.refs", used);
  // ⚠ The separator stays in code and the PARTS are keyed. Baking " · " into a
  // translated value would make it a thing a translator can get wrong, and rule
  // 3 wants an optional part as its own key rather than punctuation in a value.
  const kind = xref
    ? `${t("blocks.use.externalPrefix")} · `
    : parameters
      ? `${tPlural("blocks.use.componentPrefix", parameters)} · `
      : "";
  return `${kind}${refs} · ${tPlural("blocks.use.objects", entities)}`;
}
