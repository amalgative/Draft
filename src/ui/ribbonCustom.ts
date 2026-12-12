import { COMMAND_GROUPS, type CommandGroup } from "../commands/groups";
import type { CommandCategory } from "../commands/categories";

/**
 * Hiding ribbon tools and panels (spec.md §11.3).
 *
 * §11.3, in as many words: "sections and individual tools can be hidden via
 * right-click, persisted to the user's settings." Two hundred commands is more
 * than any one drafter uses, and a ribbon is the surface where that shows —
 * every unused button is width taken from one they do reach for.
 *
 * **Headless and pure**, like `aliases.ts` and `keybindings.ts`: the rules take
 * their state as an argument, so the same functions serve the right-click menu
 * and the `RIBBONTOOLS` command. That is what keeps this off §11.4's list of
 * things reachable only by clicking.
 *
 * **A GROUP is keyed by category and title**, not by title alone. Nothing shares
 * a title today, and keying on one would mean the first collision silently hid
 * two panels at once — a bug that could sit for a year before someone added a
 * second "Edit".
 */
export interface HiddenRibbon {
  /** Command ids. */
  readonly tools: readonly string[];
  /** `groupKey` values. */
  readonly groups: readonly string[];
}

export const NOTHING_HIDDEN: HiddenRibbon = { tools: [], groups: [] };

export const groupKey = (category: CommandCategory, title: string): string =>
  `${category}/${title}`;

/** Split a key back into its parts, for reporting what a drafter has hidden. */
export const groupTitle = (key: string): string => key.slice(key.indexOf("/") + 1);

const toggle = (list: readonly string[], value: string, hide: boolean): string[] =>
  hide ? (list.includes(value) ? [...list] : [...list, value]) : list.filter((v) => v !== value);

export function hideTool(h: HiddenRibbon, id: string, hide = true): HiddenRibbon {
  return { ...h, tools: toggle(h.tools, id, hide) };
}

export function hideGroup(h: HiddenRibbon, key: string, hide = true): HiddenRibbon {
  return { ...h, groups: toggle(h.groups, key, hide) };
}

/** Everything back. The way out, which a customisation without one is a trap. */
export const showEverything = (): HiddenRibbon => NOTHING_HIDDEN;

export const hiddenCount = (h: HiddenRibbon): number => h.tools.length + h.groups.length;

/**
 * §11.3a's per-panel COLLAPSE, which is a different thing from hiding and is
 * deliberately not stored with it.
 *
 * ⛔⛔ **COLLAPSED IS NOT HIDDEN.** A collapsed panel is still on the strip,
 * still labelled and still one click from its tools; a hidden one is gone until
 * a drafter brings it back. **`visibleGroups` must never drop a collapsed group
 * and `hiddenCount` must never count one** — a drafter told they have "hidden 3
 * things" after collapsing three panels has been given two names for one action.
 *
 * ⚠ Both PERSIST, by the ruling of 2026-09-10: collapsing panels is a
 * deliberate arrangement of a drafter's own workspace, and losing it on restart
 * makes the gesture not worth making. **So the distinction rests entirely on
 * what the two DO**, which is why they are separate keys rather than two flags
 * on one record.
 *
 * Stored as `groupKey` values, the same identity `HiddenRibbon.groups` uses, so
 * a translated caption can never change what a drafter collapsed.
 */
export type CollapsedRibbon = readonly string[];

export const NOTHING_COLLAPSED: CollapsedRibbon = [];

export const isGroupCollapsed = (c: CollapsedRibbon, key: string): boolean => c.includes(key);

export function collapseGroup(c: CollapsedRibbon, key: string, collapse = true): CollapsedRibbon {
  return toggle(c, key, collapse);
}

/**
 * The panels a tab shows: not hidden, and not EMPTIED by hiding.
 *
 * **A group whose every tool is hidden disappears too**, rather than leaving a
 * titled panel with nothing in it. A drafter who hides all six line tools has
 * said what they meant, and an empty "Lines" panel taking width would be the
 * customisation failing to do the one thing it was for.
 */
export function visibleGroups(
  category: CommandCategory,
  h: HiddenRibbon,
  known: (id: string) => boolean,
): CommandGroup[] {
  return COMMAND_GROUPS[category].filter((g) => {
    if (h.groups.includes(groupKey(category, g.title))) return false;
    return visibleCommands(g, h, known).length > 0;
  });
}

/**
 * The commands a panel shows.
 *
 * Both filters apply at READ time and neither edits the schema — the same rule
 * §11.8's palettes follow, and for the same reason: a command that comes back,
 * because a §12 plugin was re-enabled or a build restored it, must reappear
 * where it was rather than staying gone.
 */
export function visibleCommands(
  group: CommandGroup,
  h: HiddenRibbon,
  known: (id: string) => boolean,
): string[] {
  return group.commands.filter((id) => known(id) && !h.tools.includes(id));
}
