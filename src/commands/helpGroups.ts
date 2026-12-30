import { registry } from "./registry";
import { categoryOf } from "./categories";
import { menuBar } from "../ui/menu";
import type { CommandDef } from "./types";
import type { MenuItem } from "../ui/menu";
import type { StringKey } from "../i18n/catalog";

/**
 * **Every command in exactly one group — what HELP's list is built on.**
 *
 * ⚠⚠ **The reason this file exists is an OMISSION, not a naming problem.**
 * `commandsByCategory()` groups by `categoryOf`, which returns null for every
 * app namespace, and its consumer drops the nulls:
 *
 * ```
 * if (c) out.get(c)!.push(def);
 * ```
 *
 * **`uncategorised()` cannot see them either** — it excludes `APP_NAMESPACES` on
 * purpose, because there null means *"no menu wants this"*. Both functions are
 * correct for their own question and **between them nothing enumerates the
 * remainder**. Measured: **73 of 311 commands are in no menu at all** — 63
 * `settings.*`, 8 `file.*` import/export formats, 2 `view.*`.
 *
 * ⚠⚠ **So a reference grouped by category alone would have said "311 commands in
 * 5 categories" while giving a drafter no route to SAVE-AS-DXF or to any
 * drafting setting.** *That is a false claim arriving by omission rather than by
 * staleness*, and it is worse than a stale one because nothing about it looks
 * wrong.
 *
 * ⚠ **`helpGroupOf` is TOTAL — it cannot return null**, which is the whole
 * design. A partial function here would rebuild the same hole one layer up.
 */

export interface HelpGroup {
  /** Stable id, used for ordering and by the guard. */
  readonly id: string;
  /** The group's name, translated. */
  readonly titleKey: StringKey;
}

/**
 * ⚠ **The five categories come first** — they are the drawing's own vocabulary,
 * and a drafter looking up a drawing command should not read past the
 * application's menus to reach them. The rest follow the menu bar's own order.
 */
export const HELP_GROUPS: readonly HelpGroup[] = [
  { id: "Draw", titleKey: "category.Draw" },
  { id: "Modify", titleKey: "category.Modify" },
  { id: "Annotate", titleKey: "category.Annotate" },
  { id: "Structure", titleKey: "category.Structure" },
  { id: "Model", titleKey: "category.Model" },
  { id: "Surfaces", titleKey: "category.Surfaces" },
  { id: "Parametric", titleKey: "category.Parametric" },
  { id: "Output", titleKey: "category.Output" },
  { id: "Visualize", titleKey: "category.Visualize" },
  { id: "CAM", titleKey: "category.CAM" },
  { id: "BIM", titleKey: "category.BIM" },
  { id: "menu:File", titleKey: "menu.file" },
  { id: "menu:Edit", titleKey: "menu.edit" },
  { id: "menu:View", titleKey: "menu.view" },
  { id: "menu:Tools", titleKey: "menu.tools" },
  { id: "menu:Window", titleKey: "menu.window" },
  { id: "menu:Help", titleKey: "menu.help" },
  { id: "Settings", titleKey: "settings.title" },
];

/**
 * The residual rule: a command in NO menu falls back to its namespace.
 *
 * ⚠⚠ **This is the hand-maintained part, and it is stated rather than hidden.**
 * It is three entries because the measurement said three — `settings`, `file`
 * and `view` are the only namespaces with commands outside every menu.
 *
 * ⚠ **It cannot silently omit**, which is the property that makes a small table
 * acceptable here: `helpGroups.test.ts` asserts every registered command lands
 * in exactly one group and FAILS NAMING the orphans, so a new namespace with no
 * entry turns the suite red rather than vanishing from the reference.
 */
const RESIDUAL_NAMESPACE_GROUP: Record<string, string> = {
  settings: "Settings",
  file: "menu:File",
  version: "menu:File",
  view: "menu:View",
  help: "menu:Help",
};

/**
 * Every command id, against the group the MENU BAR actually shows it under.
 *
 * ⚠⚠ **Descending into a `category.*` submenu REPLACES the group**, and this is
 * not a tidy-up — it was the fix for a disagreement the coverage guard found.
 * The Commands menu is generated from `COMMAND_GROUPS` in `groups.ts`, while
 * `categoryOf` read `NAMESPACE_CATEGORY`, and the two disagreed on five ids.
 * **Since the ruling on review Q15 (2026-10-03) `categoryOf` reads
 * `groups.ts` first**, so they cannot (`groupsAgree.test.ts`); the submenu rule
 * stays because it is still what the drafter SEES.
 *
 * ⚠ **Taking the submenu means HELP says what the drafter sees.** Taking the
 * top-level title instead would file a submenu's commands under a "Commands"
 * group that appears nowhere in the interface.
 */
function menuOfCommand(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (items: readonly MenuItem[], group: string): void => {
    for (const i of items) {
      const here = i.labelKey?.startsWith("category.")
        ? i.labelKey.slice("category.".length)
        : group;
      if (i.children) walk(i.children, here);
      // ⚠ FIRST menu wins, so the mapping is stable when an id is authored into
      // two menus — which is not a defect worth refusing, just one worth pinning.
      else if (i.command && !out.has(i.command)) out.set(i.command, here);
    }
  };
  for (const m of menuBar()) walk(m.items, `menu:${m.title}`);
  return out;
}

/**
 * Which group a command belongs to. **Total: every command gets one.**
 *
 * ⚠ Precedence is deliberate. **A category wins over a menu**, because
 * `layout.plot` sits in the File menu while being a Structure command — and a
 * drafter looking up PLOT is looking for what it does to the drawing, not for
 * where the menu bar happens to keep it.
 */
export function helpGroupOf(def: CommandDef, menus = menuOfCommand()): string {
  const category = categoryOf(def);
  if (category) return category;
  const menu = menus.get(def.id);
  if (menu) return menu;
  return RESIDUAL_NAMESPACE_GROUP[def.id.split(".")[0]!] ?? "";
}

/**
 * Every registered command, grouped and sorted by title.
 *
 * ⚠ Read at call time rather than built once, for `commandsByCategory`'s reason:
 * §12's plugins register during activation, so a map built at module load would
 * miss every one of them.
 */
export function commandsByHelpGroup(): Map<string, CommandDef[]> {
  const menus = menuOfCommand();
  const out = new Map<string, CommandDef[]>();
  for (const g of HELP_GROUPS) out.set(g.id, []);
  for (const def of registry.all()) {
    const g = helpGroupOf(def, menus);
    // ⚠ An unknown group is DROPPED here and CAUGHT by the guard, rather than
    // being given a bucket of its own at render time. A silent extra group in
    // the UI is how the omission this file exists to fix would come back.
    out.get(g)?.push(def);
  }
  for (const list of out.values()) list.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

/** Commands that reached no group at all — what the guard reports. */
export function ungrouped(): string[] {
  const menus = menuOfCommand();
  return registry
    .all()
    .filter((d) => !HELP_GROUPS.some((g) => g.id === helpGroupOf(d, menus)))
    .map((d) => d.id);
}
