import { CATALOG, type StringKey } from "../i18n/catalog";
import { t } from "../i18n/t";
import type { CommandCategory } from "../commands/categories";
import { ACTIVITY_PANELS, isPanelBadged, type ActivityPanelDef } from "../commands/panels";

/**
 * DISPLAY names for the app shell — the menu bar, the activity panels and the
 * ribbon tabs.
 *
 * ## ⚠⚠ Every one of these has an IDENTITY twin that must not translate
 *
 * | shown | and the same string is also… |
 * |---|---|
 * | a menu title | the open-state key — `MenuBar` does `open === m.title` |
 * | a panel label | keyed by its `id`, which is what settings store |
 * | a ribbon tab | **PERSISTED**, inside `hiddenRibbon`'s `groupKey(tab, …)` |
 *
 * So none of them is translated in place. This module is the lookup beside the
 * identity, exactly as `groupKey`/`subKey` are beside a settings group's `group`
 * and `sub` — a split this repository has now needed four times, and learned the
 * first time by translating `snap.*.label` and making a British prompt refuse
 * `Center`.
 *
 * ⚠⚠ **A persisted one is the worst of the three.** Translating a ribbon tab in
 * place would not merely mislabel it: `hiddenRibbon` holds `groupKey(tab, …)`
 * strings written on an earlier run, so every panel a drafter had hidden would
 * silently come back the moment they changed language, and hiding one again
 * would write a second entry that the other language could not see.
 *
 * ## ⚠ Resolved at CALL time
 *
 * Never captured into a module-level constant. `SETTINGS_TREE` froze its strings
 * at import and the language toggle silently did nothing; it was found by
 * switching the language and looking.
 *
 * ⚠⚠ **This paragraph said "no test in this repository catches that", and that
 * has not been true since `shellText.test.ts` gained *"the canonical fallback
 * must stay English"*.** Corrected because a warning that UNDERSTATES its own
 * protection sends the next reader hand-checking something a gate already holds
 * — the mirror of a stale comment, and just as expensive.
 *
 * ⚠ It is corrected by someone that test caught: removing the panel table's dead
 * English fallbacks, I replaced one with `panelLabel(p)`, which resolves at BUILD
 * time — so a menu built under `fr-FR` would have carried *Propriétés* as its
 * canonical fallback for the session. **The hazard is described two screens above
 * the line I changed. Proximity to a warning is not protection**, which is why
 * `panelLabelCanonical` exists and says so at its own definition.
 */

/** ⚠ Derived, and checked BOTH ways against `ACTIVITY_PANELS` in the tests. */
export const panelLabelKey = (id: string): string => `panel.${id}.label`;

/**
 * ⚠⚠ **Takes an ID, and there is no inline fallback any more.** Both accessors
 * used to end `: panel.label`, falling back to an English string carried on the
 * `ActivityPanelDef` — **and `shellText.test.ts` asserts every panel HAS its
 * key, so that branch could never run.** Ten panels carried twenty dead English
 * strings which nothing could reach and which the drafter-facing census counted,
 * pushing a ceiling that is supposed to fall.
 *
 * The bargain is `cmd.<id>.title`'s, unchanged: the key is built from the id so
 * the orphan sweep cannot see it, and `shellText.test.ts` holds both directions
 * instead — every panel has a key, and every `panel.` key names a panel.
 */
export function panelLabel(panel: { id: string }): string {
  return t(panelLabelKey(panel.id) as StringKey);
}

/**
 * A panel's label in the CANONICAL language, for a tree that is cached.
 *
 * ⚠⚠ **Not `panelLabel`, and the difference is the whole reason this exists.**
 * `menu.ts` builds its items with a resolved string AND its key: the key is what
 * re-resolves when the language changes, and the string is the canonical
 * fallback frozen beside it. **Resolving it through `t()` at build time caches
 * whatever language happened to be active** — a menu built under `fr-FR` would
 * carry *Propriétés* as its "canonical" fallback for the rest of the session.
 *
 * ⚠ That is `SETTINGS_TREE`'s defect, which this module's own header records:
 * strings frozen at import while the toggle silently did nothing. **I
 * reintroduced it by replacing an inline English field with `panelLabel(p)`, and
 * `shellText.test.ts`'s "the canonical fallback must stay English" caught it.**
 */
export function panelLabelCanonical(panel: { id: string }): string {
  const key = panelLabelKey(panel.id);
  return key in CATALOG ? CATALOG[key as StringKey] : panel.id;
}

export const panelPurposeKey = (id: string): string => `panel.${id}.purpose`;

/**
 * A panel's one-line PURPOSE — the ActivityBar's tooltip.
 *
 * ⚠ Same derived-key bargain as `panelLabel` and `cmd.<id>.title`: the key is
 * built from the id, so the orphan sweep cannot see it and `shellText.test.ts`
 * holds both directions instead. That check's strip was widened to cover
 * `.purpose` when this landed, and re-proven with a key naming no panel.
 */
export function panelPurpose(panel: { id: string }): string {
  return t(panelPurposeKey(panel.id) as StringKey);
}

/**
 * ⚠ The five categories serve the ribbon tabs AND the generated command menus
 * from one schema (`categories.ts`), so translating here reaches both — which is
 * the property §11.3 and §11.5 were built for and the reason there is no second
 * table to keep in step.
 */
export function categoryTitle(category: CommandCategory): string {
  const key = `category.${category}`;
  return key in CATALOG ? t(key as StringKey) : category;
}

/** The menu bar's seven, by their canonical title. */
const MENU_KEYS: Record<string, StringKey> = {
  File: "menu.file",
  Edit: "menu.edit",
  Commands: "menu.commands",
  View: "menu.view",
  Tools: "menu.tools",
  Window: "menu.window",
  Help: "menu.help",
};

export function menuTitle(title: string): string {
  const key = MENU_KEYS[title];
  return key ? t(key) : title;
}

/** ⚠ For the test that asserts every menu the bar renders has a key. */
export const menuTitleHasKey = (title: string): boolean => title in MENU_KEYS;

/**
 * A ribbon panel's caption, and the same string as a menu section heading.
 *
 * ⚠⚠ **The FOURTH surface owned by no container, found the same way as the
 * other three — by looking at what the app RENDERS.** `COMMAND_GROUPS`'
 * 25 titles are drawn twice: uppercased under every ribbon panel
 * (`LINES`, `SETTING OUT`, …) and as the `menu-header` above each section of a
 * generated command menu. They belong to no settings group, no command prefix
 * and no command file, so no ratchet could see them, and the app booted in
 * French with five English captions across the Draw tab alone.
 *
 * ⚠⚠ **And this one is PERSISTED, which makes it the worst kind.**
 * `hiddenRibbon` stores `groupKey(category, title)` — `"Draw/Lines"` — written
 * on an earlier run. Translating `title` in place would not merely mislabel the
 * caption: every panel a drafter had hidden would come back the moment they
 * changed language, and hiding it again would write a second entry the other
 * language could not see. So the title stays canonical and this is the lookup
 * beside it, exactly as `groupKey`/`subKey` sit beside a settings group.
 *
 * ⚠ The key carries the CATEGORY as well as the title, mirroring `groupKey`'s
 * two parts, because the title alone is not unique: `Edit` is a group in both
 * Modify and Model. They translate the same today; a key that could not tell
 * them apart would make that a fact about the code rather than a choice.
 */
export const commandGroupTitleKey = (category: CommandCategory, title: string): string =>
  `group.${category}.${title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;

export function commandGroupTitle(category: CommandCategory, title: string): string {
  const key = commandGroupTitleKey(category, title);
  return key in CATALOG ? t(key as StringKey) : title;
}

/**
 * The same caption, from the PERSISTED `groupKey` — `"Draw/Lines"`.
 *
 * ⚠⚠ `ribbonCustom`'s `groupTitle` splits that key too, and it is the IDENTITY
 * half: it returns the canonical English because that is what `hiddenRibbon`
 * stores. `RIBBONTOOLS List` was reporting hidden panels through it and so read
 * English in French — the reader gap this repository has now met four times,
 * with a correct key sitting beside the surface that did not use it.
 */
export function groupKeyTitle(key: string): string {
  const at = key.indexOf("/");
  return commandGroupTitle(key.slice(0, at) as CommandCategory, key.slice(at + 1));
}

/**
 * A panel's display label from its ID ALONE — which is what a dock tab has.
 *
 * ⚠⚠ **The dock tab is a SECOND reader of `panel.<id>.label`, and it was the
 * one nobody checked.** `ActivityBar` and the Window menu both went through
 * `panelLabel` when the shell slice landed, and the shell guard — which
 * compares `ACTIVITY_PANELS` against the catalogue, both ways — stayed green.
 * But the guard reads LIVE OBJECTS, so it never saw `App.tsx` building its
 * default layout with `title: "Layers"` written out as a literal. **The
 * catalogue was complete and the gap was in the reader**, which is the failure
 * this repository has now met for §-citations, for command titles, and here.
 *
 * ⚠ Falls back to the id rather than to a blank tab: an unknown id means a
 * panel that is not in `ACTIVITY_PANELS` at all — a drawing, or a viewport
 * preset — and those carry their own titles.
 */
export function panelTitleById(id: string): string {
  const def = ACTIVITY_PANELS.find((p) => p.id === id);
  return def ? panelShownLabel(def) : id;
}

/**
 * A panel's label as a surface that LISTS it shows it — its tab, its rail button and
 * the rail's hint, the Window menu — marked "(preview)" when its stage is badged on
 * this channel (`isPanelBadged`).
 *
 * ⛔ **ONE function for every such surface** (DRIVE ND1): the mark was missing from
 * all three at once, and three separate decisions are how one of them would lose it
 * again. `panelLabel` stays the bare NAME, for sentences that name the panel.
 */
export function panelShownLabel(panel: ActivityPanelDef): string {
  const label = panelLabel(panel);
  return isPanelBadged(panel) ? t("shell.panel.preview", { label }) : label;
}

/** ⚠ Whether a dock tab's title is ours to set — a drawing's is NOT. */
export const isActivityPanelId = (id: string): boolean =>
  ACTIVITY_PANELS.some((p) => p.id === id);
