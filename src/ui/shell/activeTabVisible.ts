import type { DockviewApi } from "dockview-react";

/**
 * ⛔ **The ACTIVE tab stays visible in its strip** (DRIVE ND1).
 *
 * At the 280 px floor, after widening a side column and narrowing it again, the
 * active Materials tab went into the strip's `⌄ 2` overflow while its content was on
 * screen — the panel a drafter is reading, with no tab saying which it is.
 *
 * ⚠⚠ **dockview scrolls a strip to its active tab only when a tab is ACTIVATED**
 * (`Tabs.setActivePanel`, 7.0.4), and nothing re-asks when the strip changes width.
 * Measured in WebKitGTK with five tabs at 280 px:
 *
 * - widened to 900 the strip stops overflowing and its scroll resets to 0; narrowed
 *   to 280 again it stays at 0, and the active tab (335–429 px into the strip) is
 *   wholly in the overflow;
 * - and even with no resize at all, activating the last tab scrolled the strip
 *   while it was 280 wide — then dockview's own `⌄` control appeared and took 38 px,
 *   leaving that tab 38 px clipped.
 *
 * Both are the strip changing WIDTH after the scroll was decided, so this watches
 * each strip's width and, when it changes, scrolls the least that shows the active
 * tab whole. dockview's own `scroll` listener then recomputes the overflow list, so
 * the `⌄ N` count agrees with what is on screen. ⚠ It has no option for any of this
 * (`options.d.ts`: `scrollbars` only), hence a shell helper rather than a setting.
 */

/** The strip's dockview class — the element that scrolls, and whose width changes. */
export const TAB_STRIP = ".dv-tabs-container";
const ACTIVE_TAB = ".dv-tab.dv-active-tab";

/**
 * The scroll offset that shows `[start, end)` (strip coordinates) whole, moving as
 * little as possible — or null when it is already whole. A tab wider than the strip
 * is shown from its START, where its title begins.
 */
export function scrollToShow(start: number, end: number, scrollLeft: number, width: number): number | null {
  if (start < scrollLeft || end - start > width) return start === scrollLeft ? null : start;
  if (end > scrollLeft + width) return end - width;
  return null;
}

/** Scroll one strip so its active tab is whole. True when it moved. */
export function keepActiveTabVisible(strip: HTMLElement): boolean {
  const tab = strip.querySelector<HTMLElement>(ACTIVE_TAB);
  if (!tab || strip.clientWidth <= 0) return false;
  const s = strip.getBoundingClientRect();
  const r = tab.getBoundingClientRect();
  const start = r.left - s.left + strip.scrollLeft;
  const to = scrollToShow(start, start + r.width, strip.scrollLeft, strip.clientWidth);
  if (to === null) return false;
  strip.scrollLeft = to;
  return true;
}

/**
 * Watch every group's tab strip, now and as groups come and go. Returns the
 * unsubscribe.
 *
 * ⚠ A group's strip is found in the group's own element, so a group added later
 * (a split, a restore, a reopened panel in a new column) is watched too.
 */
export function keepActiveTabsVisible(api: DockviewApi): () => void {
  const watched = new Map<object, HTMLElement>();
  const observer = new ResizeObserver((entries) => {
    for (const e of entries) keepActiveTabVisible(e.target as HTMLElement);
  });
  const watch = (group: { element: HTMLElement }) => {
    if (watched.has(group)) return;
    const strip = group.element.querySelector<HTMLElement>(TAB_STRIP);
    if (!strip) return;
    watched.set(group, strip);
    observer.observe(strip);
  };
  const watchAll = () => api.groups.forEach(watch);
  watchAll();
  const subs = [
    api.onDidAddGroup(watch),
    api.onDidLayoutFromJSON(watchAll),
    api.onDidRemoveGroup((group) => {
      const strip = watched.get(group);
      if (strip) observer.unobserve(strip);
      watched.delete(group);
    }),
  ];
  return () => {
    for (const s of subs) s.dispose();
    observer.disconnect();
    watched.clear();
  };
}
