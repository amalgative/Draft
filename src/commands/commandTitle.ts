import { CATALOG, type StringKey } from "../i18n/catalog";
import { t } from "../i18n/t";
import type { CommandDef } from "./types";

/**
 * A command's DISPLAY name, in the active language.
 *
 * ## ⚠⚠ The distinction this whole file exists to hold
 *
 * **A command NAME is typed and never translates. A command TITLE is read and
 * does.** `LINE` is the API — scripts, keyboard muscle memory and every
 * `plan.md` example depend on it — while *"Line"* is a word on a button.
 * Some CAD programs localise the names and have to carry an `_` escape so scripts
 * survive; that complication has no upside here. `aliases` are untouched by everything
 * below, and `i18n.test.ts` asserts no overlay may ever hold an `alias.` key.
 *
 * ## ⚠⚠ But a TITLE is not purely display, and that is the trap
 *
 * `registryCore.search()` scores the query against the title as well as the
 * aliases, and §10.3 submits the HIGHLIGHTED suggestion on Enter. So the title
 * is matched on, which is the exact shape that made a British prompt refuse
 * `Center` once already: **one string doing double duty as the thing shown and
 * the thing typed against.**
 *
 * The resolution is that matching gets WIDER, never narrower — `searchTitles`
 * returns the canonical AND the translated form, and the list shows the
 * translated one. A French drafter can type *"Cercle"* because they can see it;
 * anyone can still type *"Circle"* because it never stopped being true.
 *
 * ⚠ **This is NOT the "offer both forms" that was rejected for prompt
 * keywords**, and the difference is worth stating because the two look alike.
 * There the objection was that a French drafter would face **24 visible
 * keywords for 12 snaps** — a doubled list they have to read. Here nothing is
 * listed: the extra form is a hidden scoring target, and it costs a drafter no
 * reading at all.
 *
 * ## ⚠ Why the key is derived rather than declared on each command
 *
 * There are **506** of them — `registry.all().length`, counted, not estimated.
 * A `titleKey` field per definition would be 506 edits whose only content is the
 * id restated, and 506 chances to write the wrong one.
 *
 * ⚠ This said `~304` for one commit. That number was `title:` occurrences under
 * `src/commands/`, which counts menu and ribbon-group titles too. **Enumerate
 * the registry; do not grep for a field name.**
 *
 * ⚠ It then said **263** while the answer was 264, which is the other failure:
 * a figure that was measured correctly and went stale. Nothing gates it —
 * `commandTitle.test.ts` checks the two directions exactly and never compares a
 * number, so both files' prose drifts freely. **The count is the least
 * load-bearing thing in this comment**; if it is wrong again, the argument it
 * supports is not.
 * The key is `cmd.<id>.title`, so the definition already carries it.
 *
 * ⚠ The usual objection to a derived key is that nothing can check it. That is
 * false here and it is why this shape is safe: **the registry is enumerable**,
 * so `commandTitle.test.ts` checks BOTH directions exactly — every migrated
 * command has a key, and every `cmd.` key names a command that exists. Neither
 * an orphan nor a gap can hide, which is stronger than the "does this string
 * appear somewhere under src/" test that covers the hand-written keys.
 */
export const titleKeyFor = (id: string): string => `cmd.${id}.title`;

/** Whether this command's title has been migrated yet. */
export const hasTitleKey = (id: string): boolean => titleKeyFor(id) in CATALOG;

/**
 * ⚠⚠ **Resolved at CALL time and never captured.** A module-level
 * `const LABEL = commandTitle(def)` freezes the string at import and the
 * language toggle silently does nothing — the defect that froze `SETTINGS_TREE`,
 * which no test in this repository can see. Every caller is a render.
 */
export function commandTitle(def: Pick<CommandDef, "id" | "title">): string {
  const key = titleKeyFor(def.id);
  return key in CATALOG ? t(key as StringKey) : def.title;
}

/**
 * Every form of the title that a query may be scored against.
 *
 * ⚠ Canonical first, and DEDUPED: for an unmigrated command, and for a language
 * whose word happens to match English, both forms are the same string and
 * scoring it twice would quietly weight that command above its neighbours.
 */
export function searchTitles(def: Pick<CommandDef, "id" | "title">): string[] {
  const shown = commandTitle(def);
  return shown === def.title ? [def.title] : [def.title, shown];
}
