import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { isPanelEnabled, panelCommandId, panelUnavailableKey, panelsForMode } from "../../commands/panels";
import { activeWorkspaceMode, subscribeWorkspaceMode } from "../../state/documents";
import type { DockviewApi } from "dockview";
import { bus } from "../../ipc/bus";
import { registry } from "../../commands/registry";
import type { CommandSession } from "../../commands/session";
import { LibraryIcon, PanelIcon } from "../icons";
import { useSettingsStore } from "../../state/settingsStore";
import { splitForActivityBar } from "../../engine/scene/blockLibrary";
import { preselectLibrary } from "../../commands/block/libraryCommands";
import { ContextMenu, type ContextMenuItem } from "../common/ContextMenu";
import { panelOpenRow } from "./panelGroupMenu";
import { ACTIVITY_BAR_POSITIONS, RAIL_POSITION_LABEL, RAIL_TIP_SIDE, isHorizontalRail, railPosition } from "./railPlacement";
import type { ActivityPanelDef } from "../../commands/panels";
import { VISIBLE_PANELS } from "../../commands/panels";
import { t } from "../../i18n/t";
import { panelLabel, panelPurpose, panelShownLabel } from "../shellText";

/**
 * The activity bar (spec.md §11.4).
 *
 * **It exists because a closed panel is otherwise unreachable.** §11.4 says so:
 * "a drafter who closes Properties has to know the command name to get it back,
 * and the rail is what makes the panel inventory visible rather than
 * remembered."
 *
 * A rail of launchers down one edge. Clicking one opens its panel or brings it
 * forward; clicking the panel that is already in front closes it, which is the
 * gesture every rail of this shape uses and the only way to get the space back
 * without hunting for a tab's ✕.
 *
 * **Stub panels are shown DISABLED rather than hidden**, so the five §11.4 names
 * and has not built are visible as a roadmap rather than absent as a mystery —
 * the editor's own convention, and the reason its rail lists more than it opens.
 */
/**
 * How a `graph:window` event moves the rail's open marker for §17's window.
 *
 * ⚠⚠ **Extracted so it can be TESTED.** Both rules below are invisible to every
 * harness this project has: the rail is React, the window is not a dockview
 * panel, and nothing in 7306 tests presses this button. A listener written
 * inline would have been checked by reading it and by nothing else.
 *
 * `open` is `boolean | "toggle"` and `NODEWINDOW` sends `"toggle"` — read as a
 * boolean it is truthy, so the marker would latch on at the first press and
 * never go out again. And the event is PER-DRAWING: two drawings open side by
 * side each toggle their own, so an unfiltered rail lights its icon for a
 * window belonging to the drawing the drafter is not looking at.
 */
export const nextGraphOpen = (
  was: boolean,
  e: { documentId: string; open: boolean | "toggle" },
  currentId: string,
): boolean => (e.documentId !== currentId ? was : e.open === "toggle" ? !was : e.open);

/** fix/124: one of the rail's buttons, and what it is as a menu row when it does not fit. */
interface RailEntry {
  readonly key: string;
  readonly node: ReactNode;
  readonly items: ContextMenuItem[];
}

export function ActivityBar({
  api,
  session,
  maxButtons,
}: {
  api: DockviewApi | null;
  session: CommandSession;
  /**
   * ⛔ fix/124: in a ROW (Top / Bottom), how many buttons fit in the slot the bar
   * measured (`RailSlot`, `placeRail`); the rest go behind a `»`, last first.
   * Absent: every button, as the vertical rail has always shown them.
   */
  maxButtons?: number;
}) {
  const position = railPosition(useSettingsStore((s) => s.drafting.activityBarPosition));
  const horizontal = isHorizontalRail(position);
  const activeMode = useSyncExternalStore(
    subscribeWorkspaceMode,
    activeWorkspaceMode,
    activeWorkspaceMode,
  );
  const showAllPanels = useSettingsStore((s) => s.drafting.showAllActivityPanels);
  const modePanels = panelsForMode(activeMode, showAllPanels);
  // Repaint when a panel opens or closes, so the rail says what the workspace is
  // SHOWING rather than only what it could show. Without this the open marker is
  // set once and then lies for the rest of the session.
  const [, bump] = useState(0);
  useEffect(() => bus.on("layout:changed", () => bump((n) => n + 1)), []);

  /**
   * Whether §17's graph window is on screen. It is NOT a dockview panel, so
   * the `api.getPanel` check every other icon uses cannot see it.
   *
   * ⚠⚠ **Filtered by document, like `Corner3D`'s listener.** `graph:window`
   * is per-drawing — two drawings open side by side each toggle their own —
   * and a rail that ignored the id would light its icon for a window
   * belonging to the drawing the drafter is not looking at.
   *
   * ⚠ `currentDrawing()` is READ INSIDE the handler rather than captured in
   * the closure, because the session reassigns that field when a drawing is
   * opened in place; a captured id would filter against the previous drawing
   * for the rest of the session. That is the reason it is a reader at all.
   *
   * ⚠ `"toggle"` is a real value of `open`, and `NODEWINDOW` sends it. Read
   * as a boolean it is truthy, so the icon would latch on at the first press
   * and never go out again.
   */
  const [graphOpen, setGraphOpen] = useState(false);
  useEffect(
    () =>
      bus.on("graph:window", (e) =>
        setGraphOpen((was) => nextGraphOpen(was, e, session.currentDrawing().id)),
      ),
    [session],
  );

  /**
   * §7.5a's block libraries, each with its own button (added 2026-08-31).
   *
   * ⚠⚠ **Capped, with the remainder behind one overflow button.** The rail
   * already holds eight panels; libraries add to it, and a strip that grows
   * without bound stops being navigable. `splitForActivityBar` owns the rule —
   * including that at exactly one over the cap NOTHING is collapsed, because the
   * overflow button would occupy the slot it saved.
   */
  const libraries = useSettingsStore((s) => s.drafting.libraries);
  const { shown, overflow } = splitForActivityBar(libraries);
  const [overflowAt, setOverflowAt] = useState<{ x: number; y: number } | null>(null);
  /**
   * ⛔⛔ **The rail's right-click menu — fix/116, 2026-10-31.** The owner: *"you
   * should also give the activity bar and popout window similar right click menu
   * to the toolbar etc"*. Anywhere on the rail: its own row (shown, Off / On —
   * the rail has no edge or size setting to offer, and none was invented) and
   * the bars-and-toolbars block every bar's menu ends with. On a PANEL's button,
   * that panel's rows come first: Closed / Open, and for the node graph its
   * window too — the choice this rail's right-click used to offer alone, now
   * folded into the one menu rather than a second one.
   *
   * ⚠ Its own state rather than sharing `overflowAt`: they hold different items
   * and one variable for two menus is how a click on one opens the other.
   */
  /** fix/124: the `»` of a row too narrow for every button. */
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);
  const [railMenu, setRailMenu] = useState<{ x: number; y: number; panel: string | null } | null>(null);

  /**
   * ⚠⚠ **ONE site where a command is run, for both of this rail's doors.** The
   * panel buttons and the graph's right-click menu both come through here, so the
   * `void` and its guarantor are written once instead of once per gesture — and
   * `tools/floatingPromises.test.ts` counts sites, so two copies of this would be
   * two things to keep annotated.
   */
  const runCommand = (id: string) => {
    const def = registry.get(id);
    if (def) void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  /**
   * ⚠ Through the COMMAND, exactly as the panel buttons above go through the
   * registry. The rail used to reach into dockview directly and that made nine
   * actions with no id; a library button doing so would make one more. `LIBRARY`
   * owns libraries, so the id is preselected and the command opens the panel.
   */
  const openLibrary = (id: string) => {
    const def = registry.get("block.library");
    if (!def) return;
    preselectLibrary(id);
    void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
  };

  const isOpen = (id: string) => api?.getPanel(id) !== undefined;

  /** A panel button's own rows, at the top of the rail's menu. */
  const panelItems = (p: ActivityPanelDef): ContextMenuItem[] => {
    return [
      // ⛔ fix/122: the SAME row the docked panels' menu lists for every panel
      //   (`panelOpenRow`) — open through the panel's command, close through the
      //   shell. Open means DOCKED here, as before; the graph's window has its own row.
      panelOpenRow(p, isOpen(p.id), runCommand),
      // ⚠ The node graph's second place, folded in: the SAME command the Window
      //   menu's "Node Graph Window" runs, and the same string.
      ...(p.id === "nodegraph"
        ? [
            {
              label: t("menuItem.graph.nodeWindow"),
              onClick: () => {},
              choices: [false, true].map((want) => ({
                label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
                checked: want === graphOpen,
                onClick: () => {
                  if (want !== graphOpen) runCommand("graph.nodeWindow");
                },
              })),
            },
          ]
        : []),
    ];
  };

  const railItems = (panelId: string | null): ContextMenuItem[] => {
    const p = panelId ? VISIBLE_PANELS.find((x) => x.id === panelId && isPanelEnabled(x)) : undefined;
    return [
      ...(p ? panelItems(p) : []),
      {
        label: t("interface.showActivityBar.label"),
        separatorBefore: !!p,
        onClick: () => {},
        choices: [false, true].map((want) => ({
          label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
          checked: want,
          onClick: () => {
            if (!want) useSettingsStore.getState().setDrafting({ showActivityBar: false });
          },
        })),
      },
      // ⛔ fix/124: where the rail sits — the same one setting Settings and
      //   `ACTIVITYBAR` write, the current place lit.
      {
        label: t("window.menu.position"),
        onClick: () => {},
        choices: ACTIVITY_BAR_POSITIONS.map((at) => ({
          label: t(RAIL_POSITION_LABEL[at]),
          checked: at === position,
          onClick: () => {
            if (at !== position) useSettingsStore.getState().setDrafting({ activityBarPosition: at });
          },
        })),
      },
      {
        label: t("activityBar.showAllPanels"),
        separatorBefore: true,
        onClick: () => {},
        choices: [false, true].map((want) => ({
          label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
          checked: want === showAllPanels,
          onClick: () => {
            if (want !== showAllPanels) {
              useSettingsStore.getState().setDrafting({ showAllActivityPanels: want });
            }
          },
        })),
      },
      // ⛔ No toolbar rows here any more — the owner, 2026-10-31: "right clicking on non toolbar items shouldn't bring up toolbar items … right click on activity bar should bring up activity bar options".
      //   The rail's menu is the rail's: on/off, position, and a button's panel.
    ];
  };

  const panelEntries: RailEntry[] = modePanels.map((p) => {
        const panel = api?.getPanel(p.id);
        /**
         * ⚠ `getPanel` asks DOCKVIEW, and the graph WINDOW is not in it — so that
         * half is tracked from the bus instead. Without it the button would read
         * "closed" while the graph is on screen, the same lie the
         * `layout:changed` bump above exists to prevent.
         *
         * ⛔⛔ **EITHER, since 2026-09-10.** The graph has a dock as well as a
         * window, so consulting only `graphOpen` would leave the button reading
         * "closed" with the panel plainly docked — which is this comment's own
         * defect reintroduced from the other side.
         */
        const open = p.id === "nodegraph" ? graphOpen || panel !== undefined : panel !== undefined;
        return (
          {
            key: p.id,
            items: [
              {
                label: panelShownLabel(p),
                disabled: !isPanelEnabled(p),
                onClick: () => runCommand(panelCommandId(p.id)),
              },
            ],
            node: (
          <button
            key={p.id}
            type="button"
            data-panel={p.id}
            // ⚠ `panelShownLabel`, so a PREVIEW panel says so here as on its tab
            // and in the Window menu (DRIVE ND1).
            aria-label={panelShownLabel(p)}
            aria-pressed={open}
            disabled={!isPanelEnabled(p)}
            className={`activity-btn${open ? " open" : ""}`}
            title={
              isPanelEnabled(p)
                ? t("shell.panel.tooltip", {
                    label: panelShownLabel(p),
                    purpose: panelPurpose(p),
                  })
                : // Keyed by STAGE: `preview` and `internal` are BUILT, and
                  // telling a drafter otherwise is the failure §16.3's own
                  // refusals made twice. See `panelUnavailableKey`.
                  t(panelUnavailableKey(p).rail, { label: panelLabel(p) })
            }
            // Through the REGISTRY, not into dockview. The rail used to open
            // panels by reaching into the grid itself, which made nine
            // executable actions with no id (§11.1) — untypeable, unbindable,
            // and invisible to anything driving Draft that is not a hand. The
            // open/front/close logic moved to the shell, where the menu and a
            // typed `LAYERSPANEL` reach the same three intentions.
            onClick={() => {
              /**
               * ⚠⚠ **THIS USED TO SAY "the node graph is a WINDOW, not a dockview
               * panel", and it stopped being true on 2026-09-10.** The graph
               * docks now, so `panelCommandId` returns `panel.nodegraph` here
               * like every other entry and there is no exception left.
               *
               * ⛔ **The window is on the RIGHT-CLICK**, and that is the whole of
               * the compatibility story: a drafter who has used this icon for
               * eight days to open a floating window will get a panel from a
               * left-click tomorrow. **The habit change is accepted, not hidden**
               * (decided 2026-09-10) — the alternative made the graph the only rail
               * entry whose left-click is not its panel, which is the
               * inconsistency the dock exists to remove.
               *
               * ⚠ Still THROUGH THE REGISTRY, which is this rail's whole rule:
               * reaching into the graph's state here would make an executable
               * action with no id — untypeable, unbindable, and one of the nine
               * this file was rewritten to remove.
               */
              runCommand(panelCommandId(p.id));
            }}
            /*
              ~~Only the graph has a second position to offer, so only the graph
              gets a menu.~~ fix/116: every button opens the rail's menu (on the
              rail, above), with its own Closed / Open row on top — and the
              graph's window row, which was this button's whole menu.
            */
          >
            <PanelIcon id={p.icon} />
          </button>
            ),
          }
        );
      });

  const libEntries: RailEntry[] = shown.map((lib) => ({
    key: `library:${lib.id}`,
    items: [{ label: lib.name, onClick: () => openLibrary(lib.id) }],
    node: (
        <button
          key={lib.id}
          type="button"
          aria-label={lib.name}
          aria-pressed={api?.getPanel(`library:${lib.id}`) !== undefined}
          className={`activity-btn${api?.getPanel(`library:${lib.id}`) ? " open" : ""}`}
          title={t("shell.panel.tooltip", { label: lib.name, purpose: lib.folder })}
          onClick={() => openLibrary(lib.id)}
        >
          <LibraryIcon id={lib.icon} />
        </button>
    ),
  }));

  const libMoreEntry: RailEntry[] =
    overflow.length > 0
      ? [
          {
            key: "library:more",
            items: overflow.map((lib) => ({ label: lib.name, onClick: () => openLibrary(lib.id) })),
            node: (
        <button
          key="library:more"
          type="button"
          aria-label={t("library.overflow.title")}
          className="activity-btn"
          title={t("library.overflow.title")}
          onClick={(e) => setOverflowAt({ x: e.clientX, y: e.clientY })}
        >
          {/* The same stacked-sheets glyph the generic library uses — this
              button IS more libraries, so it should not invent a symbol. */}
          <LibraryIcon id="library" />
        </button>
            ),
          },
        ]
      : [];


  /**
   * ⛔ fix/124: ALL of the rail's buttons in its order — panels, libraries, the
   * libraries' own overflow. A ROW shows the first `maxButtons`; the rest go
   * behind `»`, whose menu lists them by name (a library's overflow, its libraries).
   */
  const entries = [...panelEntries, ...libEntries, ...libMoreEntry];
  const visible = horizontal && maxButtons !== undefined ? entries.slice(0, Math.max(0, maxButtons)) : entries;
  const hidden = entries.slice(visible.length);

  return (
    <div
      className={`activitybar activitybar-${position}`}
      data-position={position}
      // Hints open toward the drawing, away from the edge (`TooltipLayer`).
      data-tip-side={RAIL_TIP_SIDE[position]}
      role="toolbar"
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-label={t("shell.aria.activityBar")}
      onContextMenu={(e) => {
        e.preventDefault();
        // ⚠ fix/124: in the status bar (Bottom) the bar's own root opens ITS menu on
        //   any right-click; the rail's is the one asked for, so it goes no further.
        e.stopPropagation();
        const btn = (e.target as Element).closest<HTMLElement>("[data-panel]");
        setRailMenu({ x: e.clientX, y: e.clientY, panel: btn?.dataset.panel ?? null });
      }}
    >
      {visible.map((e) => e.node)}
      {hidden.length > 0 && (
        <button
          type="button"
          data-rail-more
          aria-label={t("rail.more")}
          title={t("rail.more")}
          className="activity-btn activity-more"
          onClick={(e) => setMoreAt({ x: e.clientX, y: e.clientY })}
        >
          {"\u00bb"}
        </button>
      )}

      {moreAt && (
        <ContextMenu
          x={moreAt.x}
          y={moreAt.y}
          onClose={() => setMoreAt(null)}
          items={hidden.flatMap((e) => e.items)}
        />
      )}

      {railMenu && (
        <ContextMenu
          x={railMenu.x}
          y={railMenu.y}
          onClose={() => setRailMenu(null)}
          items={railItems(railMenu.panel)}
        />
      )}

      {overflowAt && (
        <ContextMenu
          x={overflowAt.x}
          y={overflowAt.y}
          onClose={() => setOverflowAt(null)}
          items={overflow.map((lib) => ({
            label: lib.name,
            onClick: () => {
              openLibrary(lib.id);
              setOverflowAt(null);
            },
          }))}
        />
      )}
    </div>
  );
}
