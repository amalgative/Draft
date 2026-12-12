import { useSettingsStore } from "./settingsStore";
import { resolveChrome, type ChromeState } from "../engine/workspace";

/**
 * Reading the CURRENT arrangement, from outside React (spec.md §11.7).
 *
 * SAVE has to write the layout the drafter is looking at, and the layout lives
 * in dockview's api, which lives in a component. Three ways out of that, and two
 * of them are worse:
 *
 * - Read `lastLayout` from the settings store. It tracks the arrangement, but
 *   through a 400 ms debounce — so a drafter who drags a panel and immediately
 *   saves writes the layout from *before* the drag.
 * - Put the api in the store. It is a live object with subscriptions, and
 *   `plan.md` §3.12 wants the store to stay serializable data.
 * - A thin accessor the shell registers on mount, which is this. The same shape
 *   `registry.setAliasOverrides` uses, and for the same reason: one mutable
 *   edge, named, rather than UI state leaking into everything that needs it.
 *
 * `currentLayout` returns null before the shell mounts — headless callers (a
 * test, an export) genuinely have no arrangement, and null says so.
 */
let source: (() => unknown) | null = null;

export function setLayoutSource(fn: (() => unknown) | null): void {
  source = fn;
}

export function currentLayout(): unknown {
  if (!source) return null;
  try {
    return source();
  } catch {
    // A shell mid-teardown must not take a SAVE down with it. Losing the
    // arrangement from a saved file costs a drafter one re-arrange; a failed
    // save costs them the drawing.
    console.warn("The current layout could not be read; saving without one.");
    return null;
  }
}

/** Which of §11's surfaces are showing right now. */
export function currentChrome(): ChromeState {
  const d = useSettingsStore.getState().drafting;
  return resolveChrome({
    menuBar: d.showMenuBar,
    ribbon: d.showRibbon,
    toolbars: d.showToolbars,
    propertiesBar: d.showPropertiesBar,
    activityBar: d.showActivityBar,
  });
}
