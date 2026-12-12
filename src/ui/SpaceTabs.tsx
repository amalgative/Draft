import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
// ⚠ `spaceTabList`, not `spaceTabs`: a module whose name differed from this
// component's only in CASE breaks the build on a case-insensitive filesystem,
// which is every Mac. TypeScript said so; git would have said it later and worse.
import { spaceTabs } from "./spaceTabList";
import { addSheet, defaultSheetNameFor, removeSheet, setSpace, sheetAddedMessage } from "../commands/layout/spaces";
import { historyFor } from "../engine/commands/historyFor";
import {
  layoutRenameRefusal,
  RenameLayoutCommand,
} from "../engine/commands/layoutCommands";
import { MODEL_SPACE } from "../engine/scene/layout";
import { bus } from "../ipc/bus";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { registry } from "../commands/registry";
import type { CommandSession } from "../commands/session";
import type { Drawing } from "../engine/scene/drawing";

/**
 * The MODEL and SHEET tabs (spec.md §9, §11.4).
 *
 * ⚠ **Paper space was complete and invisible.** Everything §9 specifies was
 * built — layouts, viewports, scales, per-viewport cameras and layer overrides,
 * PAGESETUP, plotting — and the only door to it was knowing that `LAYOUT Set`
 * exists. This is the discoverable one, and it is the conventional arrangement.
 *
 * ⚠ **Every click goes through the same function the COMMAND goes through**
 * (`setSpace`, `addSheet`), which is §11.4's rule and the arrangement the Views
 * and Blocks panels already make. A strip calling `drawing.setActiveSpace` itself
 * would be the defect §11.1 records for the activity rail, and it would drop the
 * ZOOM EXTENTS that makes a sheet arrive framed rather than off screen.
 *
 * ⚠ **It is NOT a §11.4 panel and must not become one.** That inventory is
 * dockable palettes ABOUT the drawing; this is the drawing's own spaces, and a
 * closable panel would make the sheets unreachable the moment somebody closed it.
 * It belongs to the drawing pane, at its foot, where every CAD tool puts it.
 */
export function SpaceTabs({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  // ⚠ dockview mounts this outside App's tree — see `readersResolveKeys`.
  useLanguage();
  /**
   * Re-render when the DRAWING changes, not when React feels like it.
   *
   * `drawing.subscribe` is the same signal the renderer uses, so a sheet added by
   * a typed `LAYOUT New` shows up here without the command knowing this exists —
   * which is the whole point of the strip being a view.
   */
  const tabs = useSyncExternalStore(
    (cb) => drawing.subscribe(cb),
    () => tabsKey(drawing),
  );
  const list = JSON.parse(tabs) as ReturnType<typeof spaceTabs>;

  const echo = (text: string) => bus.emit("cli:output", { text, kind: "info" });

  const [menu, setMenu] = useState<{ x: number; y: number; space: string } | null>(null);
  /** The tab whose name is being typed, as a space id. */
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), [renaming?.id]);

  const commitRename = () => {
    if (!renaming) return;
    if (layoutRenameRefusal(drawing, renaming.id, renaming.text)) return;
    const name = renaming.text.trim();
    const layout = drawing.layout(renaming.id);
    if (layout && layout.name !== name) {
      historyFor(drawing).execute(new RenameLayoutCommand(drawing, renaming.id, name));
    }
    setRenaming(null);
  };

  /**
   * A sheet's own menu. MODEL gets a shorter one, because it is not a sheet:
   * it cannot be renamed, deleted or paged, and offering four greyed items would
   * say the opposite of what is true.
   *
   * ⚠ **`Delete` is here, which is why sheet deletion had to become UNDOABLE
   * first.** `LAYOUT Delete` destroyed a sheet and everything on it permanently —
   * the one mutation in the application outside the history engine. Typing four
   * answers is deliberate; a menu item beside "Rename" is one slip. **The gesture
   * did not create the defect, it made it certain.**
   */
  const menuItems = (space: string): ContextMenuItem[] => {
    const run = (id: string) => {
      const def = registry.get(id);
      if (def) void session.run(def);
    };
    if (space === MODEL_SPACE) {
      return [
        { label: t("spaceTabs.menu.newSheet"), onClick: () => echo(sheetAddedMessage(drawing, addSheet(drawing))) },
        { label: t("spaceTabs.menu.fit"), onClick: () => run("layout.manage") },
      ];
    }
    const layout = drawing.layout(space);
    if (!layout) return [];
    return [
      {
        label: t("spaceTabs.menu.rename", { name: layout.name }),
        onClick: () => {
          // Switched to first, so the tab being renamed is the one on screen —
          // renaming a tab you are not looking at reads as renaming this one.
          if (drawing.activeSpace !== space) echo(setSpace(drawing, space));
          setRenaming({ id: space, text: layout.name });
        },
      },
      { label: t("spaceTabs.menu.newSheet"), onClick: () => echo(sheetAddedMessage(drawing, addSheet(drawing))) },
      {
        label: t("spaceTabs.menu.delete", { name: layout.name }),
        onClick: () => echo(removeSheet(drawing, space)),
      },
      {
        label: t("spaceTabs.menu.pageSetup"),
        separatorBefore: true,
        onClick: () => {
          if (drawing.activeSpace !== space) echo(setSpace(drawing, space));
          run("layout.pagesetup");
        },
      },
      {
        label: t("spaceTabs.menu.plot"),
        onClick: () => {
          if (drawing.activeSpace !== space) echo(setSpace(drawing, space));
          run("layout.plot");
        },
      },
    ];
  };

  return (
    <div
      role="tablist"
      aria-label={t("spaceTabs.aria.strip")}
      style={{
        display: "flex",
        alignItems: "stretch",
        gap: 1,
        height: 24,
        flex: "0 0 auto",
        borderTop: "1px solid var(--border, #2a2d33)",
        // ⛔ fix/119: the docked panels' `--bg-panel`, the token `--panel-bg` never
        //   was; `--fg` / `--fg-dim` below were never tokens either. The ACTIVE tab
        //   is the canvas continuing into the strip, so it keeps the canvas's colours.
        background: "var(--bg-panel)",
        overflowX: "auto",
        fontSize: 11,
      }}
    >
      {/* ⚠ `tab`, not `t` — `t` is the translator, which this file resolves now. */}
      {list.map((tab) =>
        renaming?.id === tab.space ? (
          <input
            key={tab.space}
            ref={inputRef}
            autoFocus
            aria-label={t("spaceTabs.aria.rename")}
            value={renaming.text}
            title={layoutRenameRefusal(drawing, renaming.id, renaming.text) ?? ""}
            onChange={(e) => setRenaming({ ...renaming, text: e.target.value })}
            onKeyDown={(e) => {
              // Both stopped from propagating: Escape is routed at the window
              // (§10.2's double-cancel) and Enter must not reach the command line.
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                commitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setRenaming(null);
              }
            }}
            // Blur COMMITS, as the Layers panel's does: a drafter who types a
            // name and clicks the drawing means the name. An invalid one keeps
            // the box, so nothing can be lost this way.
            onBlur={commitRename}
            style={{
              font: "inherit",
              width: `${Math.max(6, renaming.text.length + 1)}ch`,
              margin: "2px 4px",
              background: "var(--canvas-bg, #14161a)",
              color: "var(--canvas-text)",
              border: `1px solid ${
                layoutRenameRefusal(drawing, renaming.id, renaming.text)
                  ? "var(--danger, #d05)"
                  : "var(--accent, #4f9bd9)"
              }`,
              padding: "0 4px",
            }}
          />
        ) : (
        <button
          key={tab.space}
          role="tab"
          aria-selected={tab.active}
          title={
            tab.space === "model"
              ? t("spaceTabs.tip.model")
              : t("spaceTabs.tip.sheet", { name: tab.label })
          }
          onClick={() => {
            if (!tab.active) echo(setSpace(drawing, tab.space));
          }}
          onDoubleClick={() => {
            // The gesture every tab strip in every application has. It is a
            // SHORTCUT to the menu item, not a second implementation.
            if (tab.space !== "model") setRenaming({ id: tab.space, text: tab.label });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, space: tab.space });
          }}
          style={{
            border: "none",
            borderTop: tab.active ? "2px solid var(--accent, #4f9bd9)" : "2px solid transparent",
            padding: "0 10px",
            cursor: "pointer",
            whiteSpace: "nowrap",
            background: tab.active ? "var(--canvas-bg, #14161a)" : "transparent",
            color: tab.active ? "var(--canvas-text)" : "var(--text-dim)",
            font: "inherit",
          }}
        >
          {tab.labelKey ? t(tab.labelKey) : tab.label}
        </button>
        ),
      )}
      {/*
        The `+`. It asks nothing — PAGESETUP changes the size and §13.1a's own
        default is ARCH-D, ISO A1 on a metric drawing — because a button that opened two prompts is one a
        drafter stops using. `LAYOUT New` is still the way to name a sheet and
        choose its size, and the title says so.
      */}
      <button
        title={t("spaceTabs.tip.add", { paper: defaultSheetNameFor(drawing) })}
        aria-label={t("spaceTabs.aria.add")}
        onClick={() => echo(sheetAddedMessage(drawing, addSheet(drawing)))}
        style={{
          border: "none",
          background: "transparent",
          color: "var(--text-dim)",
          cursor: "pointer",
          padding: "0 10px",
          font: "inherit",
        }}
      >
        +
      </button>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.space)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * The tabs as a STRING, because `useSyncExternalStore` compares snapshots by
 * identity and `spaceTabs` builds a new array every call — which would re-render
 * for ever. Serialising is the cheap honest way to make the snapshot stable.
 */
function tabsKey(drawing: Drawing): string {
  return JSON.stringify(spaceTabs(drawing));
}
