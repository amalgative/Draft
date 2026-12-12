import { t } from "../../i18n/t";
import { useCallback, useState, type MouseEvent, type ReactNode } from "react";
import { type ContextMenuItem } from "../common/ContextMenu";
import { ContextMenu } from "../SurfaceMenu";
import { registry } from "../../commands/registry";
import { canonicalAlias } from "../../commands/aliases";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandSession } from "../../commands/session";
import { commandTitle } from "../../commands/commandTitle";

/**
 * The one way a §11.4 panel gets a right-click menu.
 *
 * ⚠⚠ **Built because seven of the nine panels had none**, and an unhandled
 * right-click fell through to the webview's own back/forward/stop/reload menu
 * (`nativeContextMenu.ts`). Suppressing that menu is half the repair; the other
 * half is that a drafter who right-clicks a block, an xref or a named view has
 * asked a reasonable question and deserves an answer.
 *
 * ⚠ **Every item is a REGISTRY COMMAND, never a callback**, which is §11.1's
 * rule and the same one `menu.ts`'s type enforces for the menu bar. A panel menu
 * built from closures would be a set of executable actions with no id —
 * untypeable, unbindable, and invisible to anything driving Draft. `commandItem`
 * is what makes that the path of least resistance; `actionItem` exists for the
 * few things that genuinely are not commands, and names why at each call.
 */

export interface PanelMenuAnchor {
  readonly x: number;
  readonly y: number;
}

/**
 * Open-at-cursor state for a panel menu.
 *
 * ⚠ `preventDefault` is called HERE rather than left to each caller. The global
 * suppressor already stops the native menu, so forgetting it would not show
 * back/forward any more — it would do nothing visible at all, which is a much
 * quieter way to get it wrong.
 */
export function usePanelMenu(): {
  anchor: PanelMenuAnchor | null;
  open: (e: MouseEvent) => void;
  close: () => void;
} {
  const [anchor, setAnchor] = useState<PanelMenuAnchor | null>(null);
  const open = useCallback((e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setAnchor({ x: e.clientX, y: e.clientY });
  }, []);
  const close = useCallback(() => setAnchor(null), []);
  return { anchor, open, close };
}

/**
 * A row: the label, and the command's own alias dimmed beside it.
 *
 * The alias rides in the LABEL rather than a tooltip, which is the arrangement
 * the status bar's gear menu already uses and for its reason — a context menu is
 * where a drafter finds out the command exists at all, and `ContextMenu` has no
 * hint field.
 */
function row(text: ReactNode, alias: string): ReactNode {
  return (
    <>
      {text}
      {alias && <span className="menu-alias">{alias.toUpperCase()}</span>}
    </>
  );
}

/**
 * A menu item that RUNS a registry command.
 *
 * ⚠ A command that does not resolve produces a DISABLED row naming the id,
 * rather than being dropped. A menu that silently loses an entry when a command
 * is renamed is a menu that quietly gets shorter; `panelMenu.test.ts` asserts
 * every id these panels name is real, so the disabled row should never be seen —
 * it is there so that if it ever is, it says what broke.
 */
export function commandItem(
  session: CommandSession,
  id: string,
  opts: {
    label?: string;
    disabled?: boolean;
    separatorBefore?: boolean;
    /**
     * Run before the command, for the PRESELECTION some commands read.
     *
     * ⚠ `INSERT` is the case this exists for. §3.4's noun-verb rule means the
     * panel chooses the definition and the command asks for the point — so the
     * row has to hand the command its noun, exactly as clicking the row already
     * does. Without this the menu's Insert would ask "which block?" of somebody
     * who had just right-clicked one.
     */
    before?: () => void;
  } = {},
): ContextMenuItem {
  const def = registry.get(id);
  const overrides = useSettingsStore.getState().drafting.aliasOverrides;
  if (!def) {
    return {
      label: t("panelMenu.missingCommand", { label: opts.label ?? id, id }),
      onClick: () => {},
      disabled: true,
      ...(opts.separatorBefore ? { separatorBefore: true } : {}),
    };
  }
  return {
    label: row(opts.label ?? commandTitle(def), canonicalAlias(def, overrides)),
    // ⚠ Through the SESSION, exactly as the ribbon, the menu bar and the
    // activity rail do. A panel that called the command's `run` itself would
    // bypass the prompt loop and the command log.
    onClick: () => {
      opts.before?.();
      void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
    },
    ...(opts.disabled ? { disabled: true } : {}),
    ...(opts.separatorBefore ? { separatorBefore: true } : {}),
  };
}

/**
 * A menu item that is NOT a command, for the few that genuinely are not.
 *
 * ⚠ `why` is required and is not decoration: §11.1's rule is that an executable
 * action has an id, and every use of this is an exception to it. Making the
 * caller write the reason down is what stops this becoming the easy way to avoid
 * registering a command.
 */
export function actionItem(
  label: ReactNode,
  why: string,
  onClick: () => void,
  opts: { disabled?: boolean; separatorBefore?: boolean } = {},
): ContextMenuItem {
  void why;
  return {
    label,
    onClick,
    ...(opts.disabled ? { disabled: true } : {}),
    ...(opts.separatorBefore ? { separatorBefore: true } : {}),
  };
}

/** Renders the menu when it is open, and nothing when it is not. */
export function PanelMenu({
  anchor,
  items,
  onClose,
}: {
  anchor: PanelMenuAnchor | null;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  if (!anchor) return null;
  return <ContextMenu x={anchor.x} y={anchor.y} items={items} onClose={onClose} />;
}
