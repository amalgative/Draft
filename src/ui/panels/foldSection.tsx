import type { CSSProperties } from "react";
import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { collapseGroup, isGroupCollapsed } from "../ribbonCustom";

/**
 * A panel SECTION whose heading folds it away — shared by the Materials editor
 * (fix/069) and the Sheet panel (fix/070), the two panels that live in the
 * ~160 px top dock group (`shell/columnSplit.ts`).
 *
 * ⚠ **A button with `aria-expanded`**, as the properties bar's group labels
 * are — not a checkbox and not a switch: it shows and hides rows, it does not
 * set a value. The ▾/▸ marker is `aria-hidden`; the expanded state is what a
 * screen reader announces.
 *
 * ⚠⚠ **Remembered per DRAFTER in the settings, never in the drawing.** A fold
 * is how this person likes the panel, not a fact about the file: it marks
 * nothing modified and is no undo step. Each panel has its OWN list
 * (`FoldList`), for `collapsedPropBar`'s reason — two surfaces' section keys
 * must not collide.
 *
 * ⚠ **Here, not in `ui/common`.** It reads the settings store and the
 * catalogue, and `ui/common` may import nothing outside itself; the generic
 * helpers it uses (`collapseGroup`, `isGroupCollapsed`) are already shared.
 */

/**
 * The settings lists a fold can be kept in — one per panel.
 *
 * ⚠ A TABLE, not just a type: `useFold` writes these through a computed key
 * (`{ [list]: … }`), which `settable.test.ts`'s search for `field:` cannot
 * see, so that test reads its writers from here. A new panel's list added to
 * this table is covered there in the same step.
 */
export const FOLD_LISTS = ["collapsedMaterialSections", "collapsedSheetSections"] as const;
export type FoldList = (typeof FOLD_LISTS)[number];

/** Whether section `id` is open in `list`, and how to flip it. */
export function useFold(list: FoldList, id: string): { open: boolean; toggle: () => void } {
  const collapsed = useSettingsStore((st) => st.drafting[list]);
  const open = !isGroupCollapsed(collapsed, id);
  return {
    open,
    toggle: () => useSettingsStore.getState().setDrafting({ [list]: collapseGroup(collapsed, id, open) }),
  };
}

/**
 * The heading button alone, for a heading ROW that carries other controls too
 * (the Sheet panel's Add… menu, its Reset). ⚠ Those controls sit BESIDE this
 * button, never inside it, so using them cannot fold the section.
 */
export function FoldButton({
  open,
  name,
  onToggle,
  style,
}: {
  open: boolean;
  /** The section's name as shown — also what the tooltip names. */
  name: string;
  onToggle: () => void;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      title={t(open ? "panelSection.tip.collapse" : "panelSection.tip.expand", { section: name })}
      onClick={onToggle}
      style={{ ...foldButton, ...style }}
    >
      <span aria-hidden="true" style={{ display: "inline-block", width: 12, flex: "none" }}>
        {open ? "▾" : "▸"}
      </span>
      {name}
    </button>
  );
}

/** Reset only what makes a button read as a heading; the caller's style says how it looks. */
const foldButton: CSSProperties = {
  display: "flex",
  alignItems: "center",
  textAlign: "left",
  background: "none",
  border: "none",
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
  padding: 0,
};
