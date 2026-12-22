import { createContext, useContext, type ComponentProps } from "react";
import { ContextMenu as BaseContextMenu, type ContextMenuItem } from "./common/ContextMenu";

/**
 * ⛔⛔ **The SURFACE's rows, appended to every menu opened inside it — fix/122.**
 * The owner: *"the existing right click options should show above the new"*. A
 * host wraps a region — a docked panel's body (`PanelFrame`), a floating window's
 * contents — in `ContextMenuTailContext`, whose value builds that region's own
 * rows (close it, move it, the panels, the toolbars…). Every menu opened inside
 * through THIS `ContextMenu` shows ITS items first, unchanged, then the surface's
 * rows after a divider: one menu, never two, and no menu inside the region has to
 * know the region exists.
 *
 * ⚠ **Here, not in `ui/common/ContextMenu.tsx`**: that file has a Redline
 * counterpart and `ui/common` may import nothing outside itself, so the shared
 * menu stays the plain widget and Draft composes around it. A menu that can open
 * inside a panel or a window imports `ContextMenu` from HERE —
 * `surfaceMenuImports.test.ts` holds that for every such file. With no provider
 * above it this is exactly the shared menu.
 *
 * ⚠ The value is a FUNCTION read at render, so the rows describe the moment the
 * menu opened (what is open, where it sits). React context crosses portals, so the
 * body-portaled menu still sees it.
 */
export const ContextMenuTailContext = createContext<(() => ContextMenuItem[]) | null>(null);

/** `items`, then the surface's `tail` after a divider (when both have rows). */
export function withTail(items: ContextMenuItem[], tail: ContextMenuItem[]): ContextMenuItem[] {
  if (tail.length === 0) return items;
  if (items.length === 0) return tail.map((r, i) => (i === 0 ? { ...r, separatorBefore: false } : r));
  return [...items, ...tail.map((r, i) => (i === 0 ? { ...r, separatorBefore: true } : r))];
}

/** The shared menu, with the surrounding surface's rows after its own. */
export function ContextMenu({
  hideTail,
  ...props
}: ComponentProps<typeof BaseContextMenu> & { hideTail?: boolean }) {
  const tail = useContext(ContextMenuTailContext);
  const items = !hideTail && tail ? withTail(props.items, tail()) : props.items;
  return <BaseContextMenu {...props} items={items} />;
}

export type { ContextMenuItem };
