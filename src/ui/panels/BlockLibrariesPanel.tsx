import { useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../../commands/registry";
import { preselectLibrary, preselectLibraryAdd } from "../../commands/block/libraryCommands";
import {
  libraryRenameRefusal,
  reorderLibrary,
  LIBRARY_BUTTON_CAP,
  LIBRARY_ICONS,
  splitForActivityBar,
  type BlockLibrary,
  type LibraryIconId,
} from "../../engine/scene/blockLibrary";
import { LibraryIcon, RemoveIcon } from "../icons";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { PanelToolbar } from "./PanelToolbar";
import type { CommandSession } from "../../commands/session";

/**
 * The block-library MANAGER (spec.md §7.5a; added 2026-08-31).
 *
 * **This panel replaced §11.8's tool palette**, on instruction, and the
 * replacement is recorded rather than quietly done: the palette's panel, its
 * `TOOLPALETTE` command, its named palettes and its settings are gone. A
 * half-retired feature — a command whose only surface has been taken away — is
 * the "unbuilt is not the same as refused" shape this repo keeps finding, so it
 * went whole or not at all.
 *
 * **What it manages is the LIST, not the symbols.** A library is a folder;
 * `BlockLibraryPanel` is what shows its contents. This is the surface for
 * setting one up: which folder, what to call it, which glyph, and whether it
 * takes a slot in the activity bar.
 *
 * ⚠⚠ **The toggle is the control and the cap is a backstop.** A library
 * switched off keeps its folder, its name and its icon, and `LIBRARY Open`
 * still opens it — being off decides ONE thing, whether it is in the strip.
 * That is why it is a flag and not a delete: tidying a rail must not throw away
 * a folder somebody chose.
 *
 * ⚠ Adding a library still goes through the COMMAND. `pickFolder` is a native
 * dialog that only a command context should be opening, and §11.1's rule is that
 * an executable action has an id — a panel button that reached the file system
 * directly would be an action nothing could type, bind or drive.
 */
/**
 * ⚠⚠ **A `…Message(` helper, and the NAME is load-bearing.**
 *
 * `echoInventory` reads the first token of a `session.echo(...)` call and treats
 * anything that is not `t(` / `tPlural(` / `…Message(` as unkeyed — deliberately,
 * so a variable that merely *might* hold a keyed string cannot buy a file off
 * the list. Written inline as a ternary, this refusal reads as English to that
 * detector and pinned the whole file to the inventory while being fully keyed.
 * `planeGuard.ts` extracted two helpers for exactly this reason and says so.
 */
function renameRefusalMessage(why: "empty" | "taken", name: string): string {
  return why === "empty"
    ? t("library.validate.needsName")
    : t("library.refuse.nameTaken", { name });
}

export function BlockLibrariesPanel({ session }: { session: CommandSession }) {
  // ⚠ dockview mounts this outside App's tree — see `readersResolveKeys`.
  useLanguage();
  const libraries = useSettingsStore((s) => s.drafting.libraries);
  const setDrafting = useSettingsStore((s) => s.setDrafting);
  const menu = usePanelMenu();
  /** The row whose icon grid is open, if any. */
  const [picking, setPicking] = useState<string | null>(null);
  /** The row being renamed, and the text so far — one piece of state, one answer. */
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  /**
   * The drag in progress, and the row it is over.
   *
   * ⚠⚠ **The ORDER is the drafter's, and until 2026-08-31 nothing could set
   * it.** `BlockLibrary`'s own comment said a LIST was used "because the ORDER
   * is the drafter's" while `LIBRARY` offered only Add/Remove/Open/List — a
   * claim the code made and did not honour. The drag is the gesture §11.8's
   * retired tool palette had; `LIBRARY Up`/`Down` is the half a command line can
   * express, and both exist for that reason.
   */
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const write = (next: BlockLibrary[]) => setDrafting({ libraries: next });
  const patch = (id: string, over: Partial<BlockLibrary>) =>
    write(libraries.map((l) => (l.id === id ? { ...l, ...over } : l)));

  const run = (id: string, before?: () => void) => {
    const def = registry.get(id);
    if (!def) return;
    before?.();
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  /**
   * How many switched-on libraries the rail is actually showing, so the panel
   * can say when the cap has started collapsing them.
   *
   * ⚠ Read through `splitForActivityBar` rather than recomputed here — two
   * places deciding what the rail shows is how the panel comes to disagree with
   * the strip beside it.
   */
  const { overflow } = splitForActivityBar(libraries);

  /** Commit the name in the box, or keep it open with the reason. */
  const commitRename = () => {
    const e = renaming;
    if (!e) return;
    const lib = libraries.find((l) => l.id === e.id);
    if (!lib) return setRenaming(null);
    if (e.text.trim() === lib.name) return setRenaming(null);
    const why = libraryRenameRefusal(libraries, e.id, e.text);
    if (why) {
      // ⚠ The box stays open with the reason, rather than closing and losing
      // what was typed — `LayersPanel`'s rule, and what makes blur-commits safe.
      session.echo(renameRefusalMessage(why, e.text.trim()), "error");
      return;
    }
    patch(e.id, { name: e.text.trim() });
    setRenaming(null);
  };

  /** Drop `dragging` where `onto` sits. */
  const drop = (onto: string) => {
    const to = libraries.findIndex((l) => l.id === onto);
    if (dragging && to >= 0) write(reorderLibrary(libraries, dragging, to));
    setDragging(null);
    setOver(null);
  };

  const toolbar = (
    <PanelToolbar
      session={session}
      items={[{ command: "block.library", before: preselectLibraryAdd }]}
    />
  );

  const body =
    libraries.length === 0 ? (
      <div className="palette-empty">
        {/* ⚠ LIBRARY is a TYPED command — canonical. Only the sentence translates. */}
        {t("librariesPanel.empty.before")} <code>LIBRARY</code>{" "}
        {t("librariesPanel.empty.after")}
      </div>
    ) : (
      <>
        {libraries.map((l) => (
          <div
            className={`views-row${over === l.id && dragging !== l.id ? " dragover" : ""}`}
            key={l.id}
            // ⚠ Not draggable WHILE renaming: a drag started on the text box
            // would steal the selection gesture a drafter is making inside it.
            draggable={renaming?.id !== l.id}
            onDragStart={() => setDragging(l.id)}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
            onDragOver={(e) => {
              // Without preventDefault the browser refuses the drop and the
              // whole gesture ends in the cursor snapping back.
              e.preventDefault();
              setOver(l.id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop(l.id);
            }}
          >
            {/*
              ⚠ The ICON is the button that opens the icon grid, because that is
              where a drafter's eye already is when they want to change it.
            */}
            <button
              type="button"
              className="views-delete"
              aria-label={t("librariesPanel.aria.chooseIcon", { name: l.name })}
              title={t("librariesPanel.tip.chooseIcon")}
              onClick={() => setPicking(picking === l.id ? null : l.id)}
            >
              <LibraryIcon id={l.icon} size={16} />
            </button>

            {renaming?.id === l.id ? (
              <span className="views-restore" style={{ cursor: "default" }}>
                <input
                  autoFocus
                  aria-label={t("librariesPanel.aria.rename", { name: l.name })}
                  value={renaming.text}
                  onChange={(ev) => setRenaming({ id: l.id, text: ev.target.value })}
                  onKeyDown={(ev) => {
                    // ⚠ Both stopped from PROPAGATING: Escape is routed at the
                    // window (§10.2's double-cancel) and Enter in a panel must
                    // not become a command-line Enter.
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
                    width: "100%",
                    minWidth: 0,
                    // ⚠ NO `background` — the stylesheet owns it. An inline
                    // `var(--bg)` is the unresolved-token bug this app has had.
                    color: "var(--text)",
                    border: "1px solid var(--accent)",
                    padding: "0 2px",
                  }}
                />
              </span>
            ) : (
              <button
                type="button"
                className="views-restore"
                title={t("librariesPanel.tip.open", { name: l.name, folder: l.folder })}
                onClick={() => run("block.library", () => preselectLibrary(l.id))}
                // ⚠ A SECOND click on the name renames, the way a file manager
                // does — the row's single click already means "open", and a
                // rename that needed the right-click menu would be the door
                // problem this panel was built to fix.
                onDoubleClick={() => setRenaming({ id: l.id, text: l.name })}
              >
                <span className="views-name">{l.name}</span>
                <span className="views-detail">{l.folder}</span>
              </button>
            )}

            {/*
              ⚠ The rail toggle, and it says which STATE it is in rather than
              which action it performs — the rule the layer toggles keep: the
              control shows the world, the tooltip offers the change.
            */}
            <button
              type="button"
              className="views-delete"
              aria-label={t("librariesPanel.aria.showInRail", { name: l.name })}
              title={
                l.showInRail
                  ? t("librariesPanel.tip.hideFromRail", { name: l.name })
                  : t("librariesPanel.tip.showInRail", { name: l.name })
              }
              style={{ opacity: l.showInRail ? 1 : 0.4 }}
              onClick={() => patch(l.id, { showInRail: !l.showInRail })}
            >
              <LibraryIcon id="library" size={13} />
            </button>

            <button
              type="button"
              className="views-delete"
              aria-label={t("librariesPanel.aria.forget", { name: l.name })}
              title={t("librariesPanel.tip.forget", { name: l.name })}
              onClick={() => write(libraries.filter((x) => x.id !== l.id))}
            >
              <RemoveIcon />
            </button>

            {picking === l.id && (
              <div className="library-icons" role="group" aria-label={t("librariesPanel.tip.chooseIcon")}>
                {LIBRARY_ICONS.map((icon) => (
                  <button
                    key={icon}
                    type="button"
                    aria-label={icon}
                    aria-pressed={icon === l.icon}
                    className={`library-icon${icon === l.icon ? " on" : ""}`}
                    onClick={() => {
                      patch(l.id, { icon: icon as LibraryIconId });
                      setPicking(null);
                    }}
                  >
                    <LibraryIcon id={icon} size={18} />
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {/*
          ⚠ Said only when it is TRUE, and it names the number. A cap that
          silently swallowed two libraries would be exactly the "no silent caps"
          fault — a drafter who switched one on and saw nothing appear needs to
          be told why, not left to count buttons.
        */}
        {overflow.length > 0 && (
          <div className="palette-empty" style={{ padding: "6px 8px" }}>
            {t("librariesPanel.capped", { cap: LIBRARY_BUTTON_CAP, count: overflow.length })}
          </div>
        )}
      </>
    );

  return (
    <div className="views-panel" onContextMenu={menu.open}>
      {toolbar}
      {body}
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
        <button
          type="button"
          title={t("librariesPanel.tip.add")}
          onClick={() => run("block.library", preselectLibraryAdd)}
          style={{
            font: "inherit",
            background: "none",
            color: "inherit",
            border: "1px solid var(--border)",
            borderRadius: 2,
            padding: "1px 6px",
            cursor: "pointer",
          }}
        >
          + {t("librariesPanel.btn.add")}
        </button>
        <span
          style={{
            color: "var(--text-dim)",
            fontSize: 11,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {t("librariesPanel.hint")}
        </span>
      </div>
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "libraries")}
      />
    </div>
  );
}
