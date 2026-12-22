import type { ContextMenuItem } from "../common/ContextMenu";
import { commandItem } from "./panelMenu";
import type { CommandSession } from "../../commands/session";

/**
 * The PANEL-LEVEL right-click menu for each §11.4 panel — the one a drafter
 * gets from the panel's background, its empty state, **and now its TAB**.
 *
 * ⚠⚠ **One table, because a tab menu and a body menu are the same question
 * asked at two pixels.** The ruling — *right-click should be panel
 * specific* — was already answered on the panel BODY by six panels, each
 * holding its item list inline. Giving the TAB the same answer by copying those
 * lists would have made every panel two implementations of one menu, which is
 * the §11.1 rule this codebase states out loud and the exact shape of the
 * `panels.ts` defect: *"the Window menu held one hand-written entry"* while a
 * comment claimed both surfaces read the same array.
 *
 * ⚠ **Panel-level, NOT row-level.** Blocks, Xrefs and Layers also answer a
 * right-click on a ROW, with items naming that row — `Clip "site-plan"…`. A tab
 * has no row under the cursor, so it gets the menu the panel's own background
 * gets. Those row menus stay where they are and are not part of this table.
 *
 * ⚠ Every entry is a registry command id, never a callback: §11.1, and the
 * reason `commandItem` exists. `menuTables.test.ts` asserts every id here
 * resolves, so a renamed command fails a test rather than quietly shortening a
 * menu.
 */
export interface PanelLevelEntry {
  /** A registry command id. */
  readonly id: string;
  /** Overrides the command's own title, where the panel's word for it differs. */
  readonly label?: string;
  readonly separatorBefore?: boolean;
}

export const PANEL_LEVEL_MENU: Record<string, readonly PanelLevelEntry[]> = {
  layers: [
    // ⚠ Layers had NO panel-level menu before its tab needed one — only a row
    // menu, so a right-click on its background answered with nothing while
    // `panelMenu.test.ts` counted it as wired (it matches `onContextMenu`
    // anywhere in the file, and the row handler satisfied that).
    { id: "layer.manage" },
    { id: "layer.assign", separatorBefore: true },
  ],
  history: [{ id: "edit.undo" }, { id: "edit.redo" }],
  /**
   * ⚠ The two commands §7.3's panel is a face for, and `UNDO` because the panel
   * exists next to a mechanism whose whole safety property is that a proposal
   * can be taken back. **Nothing here is reachable only by clicking** — these
   * are the commands a drafter types.
   */
  assistant: [
    { id: "settings.assistant" },
    { id: "settings.aikey" },
    { id: "edit.undo", separatorBefore: true },
  ],
  libraries: [
    { id: "block.library" },
    { id: "settings.alias", separatorBefore: true },
    { id: "settings.keybind" },
  ],
  blocks: [{ id: "block.define" }],
  xrefs: [{ id: "xref.manage" }],
  // §7.5b. ATTACH first, which is the order a drafter does them in and the
  // order the References ribbon group uses.
  underlays: [{ id: "underlay.attach" }, { id: "underlay.extract" }],
  // §7.5a. LIBRARY owns adding, removing and opening one, so the panel's
  // background offers the command that can change what the panel is showing.
  blocklibrary: [{ id: "block.library" }],
  views: [{ id: "view.preset", label: "Named views…" }],
  // `docs/internal/MATERIALS_SCOPE.md` §9: the typed door onto the panel's own Assign.
  materials: [{ id: "material.assign" }],
  // *System Definition Spec* §3.3 and §6: the typed doors onto what the panel
  // does — FLEX is its value field — and the two it cannot: test and save.
  parameters: [
    { id: "system.param" },
    { id: "system.flex", separatorBefore: true },
    { id: "system.flexTest" },
    { id: "system.namedConfig" },
  ],
  // Paper space's panel (added 2026-10-06): the typed doors onto what its
  // three sections do — the viewports, their layers, and the sheet's paper.
  sheet: [
    { id: "layout.mview" },
    { id: "layout.vpscale" },
    { id: "layout.vplayer" },
    { id: "layout.pagesetup", separatorBefore: true },
    { id: "layout.plotstyle" },
  ],
  filter: [
    { id: "modify.filter" },
    { id: "modify.qselect", separatorBefore: true },
    { id: "modify.selectsimilar" },
  ],
  collab: [
    { id: "version.draftspace" },
    { id: "version.share" },
    { id: "version.branches", separatorBefore: true },
    { id: "version.compact" },
  ],
  bim: [
    { id: "file.newBim" },
    { id: "view.workspacemode", separatorBefore: true },
  ],
  cam: [
    { id: "cam.profilecheck" },
    { id: "cam.preview" },
    { id: "cam.gcodeout", separatorBefore: true },
    { id: "cam.nest2d" },
  ],
  render: [
    { id: "view.render" },
    { id: "view.lighting" },
    { id: "panel.materials", separatorBefore: true },
    { id: "panel.views" },
  ],
  coordination: [
    { id: "view.workspacemode" },
    { id: "edit.undo", separatorBefore: true },
  ],
  millwork: [
    { id: "cam.nest2d" },
    { id: "view.workspacemode", separatorBefore: true },
  ],
  site: [
    { id: "view.workspacemode" },
    { id: "edit.undo", separatorBefore: true },
  ],
  mep: [
    { id: "view.workspacemode" },
    { id: "edit.undo", separatorBefore: true },
  ],
  specs: [
    { id: "view.workspacemode" },
    { id: "edit.undo", separatorBefore: true },
  ],
};

/**
 * Panels that answer a right-click with NOTHING, and why — in writing, for the
 * same reason `panelMenu.test.ts` requires it: a list somebody can trim to make
 * a test pass is not a decision.
 */
export const NO_PANEL_LEVEL_MENU: Record<string, string> = {
  properties:
    "every row IS an editable field, where the native Cut/Copy/Paste menu is " +
    "the right answer and `EDITABLE_SELECTOR` already exempts it",
  nodegraph: "not built — `stage: planned`, and the rail shows it disabled",
};

/**
 * The panel's own menu, as `ContextMenu` items.
 *
 * Returns `[]` for a panel that is deliberately silent — and `ContextMenu` is
 * never rendered for an empty list, which is the same rule the canvas menu
 * follows: **nothing at all when there is nothing to say.**
 */
export function panelLevelItems(session: CommandSession, panelId: string): ContextMenuItem[] {
  const entries = PANEL_LEVEL_MENU[panelId];
  if (!entries) return [];
  return entries.map((e) =>
    commandItem(session, e.id, {
      ...(e.label ? { label: e.label } : {}),
      ...(e.separatorBefore ? { separatorBefore: true } : {}),
    }),
  );
}
