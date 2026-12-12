/**
 * Right-mouse-button behaviour on the CANVAS (spec.md §4.6).
 *
 * ⚠⚠ **The global setting is gone — the ruling of 2026-08-19: right-click is
 * per SURFACE.** It used to be one `drafting.rightClick` mode (Enter / Cancel /
 * Menu) applied to the canvas, defaulting to Enter — which meant the canvas
 * answered right-click with *nothing a drafter could see*, while every panel
 * beside it opened a real menu. As reported: right-click should be panel
 * specific, and currently there is nothing.
 *
 * ⚠ **Enter did not lose anything, and that was the condition.** The button's
 * value is ending a step without leaving the mouse, and the menu leads with
 * `Enter` whenever a command is running — so the gesture becomes right-click,
 * click, and the muscle memory still lands on the first item.
 *
 * This module holds the part that can be reasoned about without a DOM: given the
 * session's state, WHAT should the menu contain. The event wiring lives in
 * DrawingView; the decision lives here so it can be tested.
 */

/**
 * What a right-click menu item does. Deliberately not a click handler: the
 * builder is pure, and DrawingView turns these into handlers.
 *
 * - `submit` sends text to the session exactly as if it had been typed, which is
 *   how a keyword item works. Empty text is Enter.
 * - `cancel` is Esc.
 * - `command` runs a registered command by id — the selection items.
 * - `deselect` clears the selection.
 *
 * ⚠ This list used to name a fifth, `setting`, which "opens the RIGHTCLICK
 * command". Both went when §4.6's global mode did (2026-08-19) — there is no
 * such variant in the union below and `settings.rightclick` is not registered.
 * Nothing emitted it, so no dead row could ever render; the comment simply
 * outlived its subject and would send the next reader hunting for a command
 * that was deliberately removed.
 */
import { t } from "../i18n/t";

export type RightClickItem =
  | { kind: "submit"; label: string; text: string; separatorBefore?: boolean }
  | { kind: "cancel"; label: string; separatorBefore?: boolean }
  /** Run a registered command by id — the selection items. */
  | { kind: "command"; label: string; id: string; separatorBefore?: boolean }
  | { kind: "deselect"; label: string; separatorBefore?: boolean };

export interface RightClickMenuState {
  /** Is a command running and waiting for input? */
  busy: boolean;
  /** The active request's keywords, e.g. ["Close", "Undo"]. */
  keywords: readonly string[];
  /** Title of the last root command, for the idle Repeat item. */
  lastCommandTitle: string | null;
  /**
   * How many objects are selected.
   *
   * ⚠ A COUNT rather than the ids: what the menu offers depends on whether
   * there is a selection at all, not on what is in it, and passing the ids
   * would tempt this builder into knowing about entity kinds.
   */
  selectionCount: number;
}

/**
 * What the canvas offers a drafter who right-clicks with a selection.
 *
 * ⚠ The four §6 modify commands that act on an existing selection and need no
 * further setup beyond a point or two. TRIM, FILLET and the rest are left out on
 * purpose: a context menu that lists everything is a toolbar, and this codebase
 * argues against menus that teach nothing.
 */
const SELECTION_COMMANDS: readonly { id: string; label: string }[] = [
  { id: "modify.erase", label: "Erase" },
  { id: "modify.move", label: "Move" },
  { id: "modify.copy", label: "Copy" },
  { id: "modify.rotate", label: "Rotate" },
];

/**
 * Build the canvas right-click menu.
 *
 * The keyword items are the reason this menu is worth having at all: `plan.md`
 * §4 requires prompts and keywords to be declarative so that the command line,
 * the dynamic input tooltip and this menu all render from ONE descriptor. A
 * drafter mid-PLINE gets Arc, Close and Undo as clickable items without PLINE
 * knowing a menu exists.
 */
export function rightClickMenu(state: RightClickMenuState): RightClickItem[] {
  const items: RightClickItem[] = [];

  if (state.busy) {
    // Enter first: it is what the button used to do outright, so the menu that
    // replaced that mode must not reorder the muscle memory.
    items.push({ kind: "submit", label: t("rightClick.enter"), text: "" });
    for (const kw of state.keywords) {
      items.push({ kind: "submit", label: kw, text: kw });
    }
    items.push({ kind: "cancel", label: t("rightClick.cancel"), separatorBefore: true });
    return items;
  }

  if (state.selectionCount > 0) {
    for (const c of SELECTION_COMMANDS) {
      items.push({ kind: "command", label: c.label, id: c.id });
    }
    items.push({ kind: "deselect", label: t("rightClick.deselect"), separatorBefore: true });
    return items;
  }

  if (state.lastCommandTitle) {
    // ⚠ `{name}`, not a template literal: a translation reorders the parts.
    items.push({
      kind: "submit",
      label: t("rightClick.repeat", { name: state.lastCommandTitle }),
      text: "",
    });
  }

  /**
   * ⚠⚠ **An empty list means NO MENU, and that is deliberate.** On a drawing
   * where nothing is selected and no command has run yet there is nothing
   * contextual to say, and a menu that opens to show one greyed line teaches
   * less than not opening. ⚠ It is also the reported state — so if this returns
   * empty anywhere a drafter would expect help, that is the bug, not the popup.
   */
  return items;
}
