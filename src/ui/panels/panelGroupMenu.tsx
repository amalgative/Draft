import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview";
import type { ContextMenuItem } from "../common/ContextMenu";
import { isPanelEnabled, panelCommandId, VISIBLE_PANELS, type ActivityPanelDef } from "../../commands/panels";
import type { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { panelShownLabel } from "../shellText";
import { commandItem } from "./panelMenu";
import { START_PANEL } from "../shell/documentArea";

/**
 * ⛔⛔ **The docked panels' own right-click menu — fix/122, 2026-10-31.** The owner
 * right-clicked the TAB ROW of a panel group (Layers | Block libraries | Blocks |
 * Assistant) — what he calls the activity bar — and got nothing (the empty part
 * of the row) or a two-line command menu (a tab). His ruling: the bars' menu, for
 * panels — and *"the existing right click options should show above the new"*.
 *
 * The rows, in order:
 *   · **This panel** (on a tab, or anywhere in its body): Close, Close others,
 *     Close all — the panels of THIS group, never a drawing — then Position
 *     (Left / Right / Bottom / Floating, the current one lit) and Default place.
 *   · **Every panel**, Closed / Open — the rail's own inventory (`VISIBLE_PANELS`
 *     and the rail's `isPanelEnabled`), built by `panelOpenRow`, the one row the
 *     rail's menu uses too, so no surface keeps a second list.
 *   · ~~The toolbars~~ — removed 2026-10-31 by the owner's ruling: a surface's menu lists
 *     only that surface's own options, and toolbar rows belong to the toolbars.
 *   · **Reset workspace** — `WSRESET`, through its command.
 *
 * ⚠ A panel's EXISTING menu — its tab's panel commands, a Layers row's menu —
 * comes FIRST, unchanged: these rows reach those menus through
 * `ContextMenuTailContext` (`ui/SurfaceMenu.tsx`), never by a panel listing them itself.
 */

/** The panel being asked about: a dockview panel that is a §11.4 panel, not a drawing. */
const isDocument = (p: IDockviewPanel): boolean =>
  p.id === START_PANEL || !!(p.params as { documentId?: string } | undefined)?.documentId;

/** The document area's group — the drawings (or the start panel). */
const documentGroup = (api: DockviewApi): DockviewGroupPanel | undefined =>
  api.groups.find((g) => g.panels.some(isDocument));

export type PanelSide = "left" | "right" | "bottom" | "float";
const SIDES: readonly PanelSide[] = ["left", "right", "bottom", "float"];
const SIDE_LABEL: Record<PanelSide, StringKey> = {
  left: "interface.dock.left",
  right: "interface.dock.right",
  bottom: "interface.dock.bottom",
  float: "interface.dock.float",
};

/**
 * Which side of the drawing a group sits on, from where it is DRAWN — or `null`
 * when that cannot be told (no layout yet, or the group is the drawing's).
 *
 * ⚠ Rects, not the grid tree: dockview's tree says what is nested in what, and a
 * group two branches away can still be the one at the left. The rects answer the
 * question a drafter asks, "is it left of the drawing".
 */
export function sideOf(group: DockviewGroupPanel, api: DockviewApi): PanelSide | null {
  if (group.api.location.type === "floating") return "float";
  const doc = documentGroup(api);
  if (!doc || doc === group) return null;
  const g = group.element.getBoundingClientRect();
  const d = doc.element.getBoundingClientRect();
  if (g.width === 0 && g.height === 0) return null;
  if (g.top >= d.bottom - 1) return "bottom";
  if (g.right <= d.left + 1) return "left";
  if (g.left >= d.right - 1) return "right";
  return null;
}

/** The size a group split off for a moved panel starts at — about a side panel's. */
const NEW_GROUP_PX = { width: 320, height: 240 } as const;

/** A grid group already on `side` (not `except`), to tab into rather than split again. */
function groupOn(side: PanelSide, api: DockviewApi, except: DockviewGroupPanel): DockviewGroupPanel | undefined {
  return api.groups.find(
    (g) => g !== except && g.api.location.type === "grid" && !g.panels.some(isDocument) && sideOf(g, api) === side,
  );
}

/**
 * Move `panel` to `side` of the layout: into a group already there, or a new one
 * split off the DRAWING's group on that side — beside the drawing, which is what
 * "left" means to a drafter. Floating puts it in a dockview floating group over
 * the layout (the same one a Shift-drag of its tab makes).
 */
export function movePanel(api: DockviewApi, panel: IDockviewPanel, side: PanelSide): void {
  if (side === "float") {
    api.addFloatingGroup(panel, { width: 320, height: 420 });
    return;
  }
  const there = groupOn(side, api, panel.group);
  if (there) {
    panel.api.moveTo({ group: there });
    return;
  }
  const doc = documentGroup(api);
  if (doc) {
    panel.api.moveTo({ group: doc, position: side });
    // ⚠ Driven: a fresh split takes HALF the drawing's width, which squeezed the
    //   drawing to a strip. A panel's width (a bottom panel's height) instead.
    //   ⚠ A frame LATER: set in the same tick, dockview's own layout of the new
    //   split overwrote it (driven).
    const group = panel.group;
    const size = side === "bottom" ? { height: NEW_GROUP_PX.height } : { width: NEW_GROUP_PX.width };
    group.api.setSize(size);
    requestAnimationFrame(() => group.api.setSize(size));
  } else {
    // No drawing area to be beside (it should not happen): a new group at that edge.
    const g = api.addGroup({ direction: side === "bottom" ? "below" : side });
    panel.api.moveTo({ group: g });
  }
}

/** The reference panels a §11.4 panel opens beside — the shell's `showPanel` rule. */
const REFERENCE_HOSTS = ["layers", "properties", "history"] as const;

/** The group a panel's DEFAULT place is: beside the first reference panel that is not itself. */
function defaultGroup(api: DockviewApi, panelId: string): DockviewGroupPanel | undefined {
  for (const id of REFERENCE_HOSTS) {
    if (id === panelId) continue;
    const p = api.getPanel(id);
    if (p) return p.group;
  }
  return undefined;
}

/**
 * Is the panel already at its default place? A REFERENCE panel (Layers,
 * Properties, History) is itself what others open beside, so its default is
 * simply "right of the drawing"; any other panel's is its reference host's group.
 * ⚠ Driven: without the first rule, Layers' "default place" was Properties' group.
 */
function atDefault(api: DockviewApi, panel: IDockviewPanel): boolean {
  if ((REFERENCE_HOSTS as readonly string[]).includes(panel.id)) return sideOf(panel.group, api) === "right";
  const host = defaultGroup(api, panel.id);
  return !!host && host === panel.group;
}

/** Back to where opening it from the rail puts it. */
export function returnToDefault(api: DockviewApi, panel: IDockviewPanel): void {
  if ((REFERENCE_HOSTS as readonly string[]).includes(panel.id)) {
    movePanel(api, panel, "right");
    return;
  }
  const host = defaultGroup(api, panel.id);
  if (host) {
    if (host !== panel.group) panel.api.moveTo({ group: host });
    return;
  }
  // Nothing to sit beside: the right of the drawing, as the rail's first open does.
  const doc = documentGroup(api);
  if (doc) panel.api.moveTo({ group: doc, position: "right" });
}

/**
 * ONE panel's Closed / Open row — the rail's menu and this inventory both build
 * it here. Open through the panel's own COMMAND (the rail button's door); Closed
 * by asking the shell (`panel:close`), never `panel:toggle`, which brings a
 * panel open BEHIND forward instead of closing it.
 */
export function panelOpenRow(p: ActivityPanelDef, open: boolean, runCommand: (id: string) => void): ContextMenuItem {
  return {
    label: panelShownLabel(p),
    onClick: () => {},
    choices: [false, true].map((want) => ({
      label: t(want ? "rail.menu.open" : "rail.menu.closed"),
      checked: want === open,
      onClick: () => {
        if (want === open) return;
        if (want) runCommand(panelCommandId(p.id));
        else bus.emit("panel:close", p.id);
      },
    })),
  };
}

/** The panels a drafter can open — the RAIL's inventory, in the rail's order. */
export const inventoryPanels = (): ActivityPanelDef[] => VISIBLE_PANELS.filter(isPanelEnabled);

export interface PanelGroupMenuArgs {
  readonly api: DockviewApi;
  readonly session: CommandSession;
  /** The panel right-clicked (its tab or its body) — absent for the empty part of a tab row. */
  readonly panelId?: string;
}

/** The rows for a panel group — see the module note for what and why. */
export function panelGroupItems({ api, session, panelId }: PanelGroupMenuArgs): ContextMenuItem[] {
  // ⚠ Through `commandItem`'s own run, not a new `void session.run` site:
  //   `floatingPromises.test.ts` counts those, and one door is enough.
  const runCommand = (id: string) => commandItem(session, id).onClick();
  const rows: ContextMenuItem[] = [];
  const panel = panelId ? api.getPanel(panelId) : undefined;
  if (panel && !isDocument(panel)) {
    const group = panel.group;
    const others = group.panels.filter((p) => p !== panel && !isDocument(p));
    const side = sideOf(group, api);
    rows.push(
      { label: t("panelTab.menu.close"), onClick: () => panel.api.close() },
      {
        label: t("panelTab.menu.closeOthers"),
        disabled: others.length === 0,
        onClick: () => others.forEach((p) => p.api.close()),
      },
      {
        label: t("panelTab.menu.closeAll"),
        onClick: () => [panel, ...others].forEach((p) => p.api.close()),
      },
      {
        label: t("window.menu.position"),
        separatorBefore: true,
        onClick: () => {},
        choices: SIDES.map((s) => ({
          label: t(SIDE_LABEL[s]),
          checked: s === side,
          onClick: () => {
            if (s !== side) movePanel(api, panel, s);
          },
        })),
      },
      {
        label: t("panelTab.menu.defaultPlace"),
        disabled: atDefault(api, panel),
        onClick: () => returnToDefault(api, panel),
      },
    );
  }
  inventoryPanels().forEach((p, i) => {
    const row = panelOpenRow(p, api.getPanel(p.id) !== undefined, runCommand);
    rows.push(i === 0 ? { ...row, separatorBefore: true } : row);
  });
  // ⛔ No toolbar rows (the owner's ruling, 2026-10-31): a panel's menu is the panels'.
  rows.push(commandItem(session, "settings.wsreset", { separatorBefore: true }));
  return rows;
}
