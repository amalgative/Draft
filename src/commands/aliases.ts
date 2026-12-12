import { t } from "../i18n/t";
import type { CommandDef } from "./types";

/**
 * User alias overrides — the conventional `.pgp`, as §11.1 specifies it (spec.md §0.1,
 * §11.1; `plan.md` §3.12).
 *
 * §0.1's table already promised this: "`.pgp` / `.cuix` customization → VS
 * Code-style JSON: `settings.json`, `keybindings.json`". Aliases are DATA, and a
 * drafter who has typed `C` for COPY for twenty years must be able to have it,
 * whatever Draft ships as a default.
 *
 * **Headless and pure**, taking the override map as an argument rather than
 * reading the settings store, so every rule below is testable without an app.
 * The store is consulted by one thin accessor at the edge.
 */

/** `alias` (lower case) → command id. */
export type AliasOverrides = Readonly<Record<string, string>>;

/**
 * The aliases a command actually answers to, given the user's overrides.
 *
 * Two rules, and the second is the one that makes reassignment WORK rather than
 * merely add:
 *
 * 1. An override pointing at this command ADDS its alias.
 * 2. A built-in alias claimed by an override pointing at a DIFFERENT command is
 *    REMOVED. Without this, mapping `c` to COPY would leave CIRCLE still
 *    claiming `c`, and which one answered would depend on lookup order — the
 *    same last-registered-wins ambiguity the registry's own duplicate-alias test
 *    exists to prevent.
 *
 * Order is preserved so the FIRST entry is still the canonical name, which
 * §15 and every prompt depend on.
 */
export function effectiveAliases(def: CommandDef, overrides: AliasOverrides): string[] {
  const kept = def.aliases.filter((a) => {
    const claimed = overrides[a.toLowerCase()];
    return claimed === undefined || claimed === def.id;
  });
  const added = Object.entries(overrides)
    .filter(([alias, id]) => id === def.id && !kept.some((k) => k.toLowerCase() === alias))
    .map(([alias]) => alias);
  return [...kept, ...added];
}

/**
 * The CANONICAL name — what a prompt echoes and what the menu shows first.
 *
 * Falls back to the command's own first built-in when every one of them has been
 * given away, because a command with no name at all cannot be reported. A
 * drafter who reassigns every alias of a command has made it unreachable by
 * typing, which is their business; a menu that showed a blank column would be
 * ours.
 */
export function canonicalAlias(def: CommandDef, overrides: AliasOverrides): string {
  return effectiveAliases(def, overrides)[0] ?? def.aliases[0] ?? "";
}

/**
 * The SHORTHAND — `C` for CIRCLE, `EXT` for EXTRUDE — or "" when there is none.
 *
 * The shortest alias that is shorter than the canonical name. §15's own tables
 * are keyed on these rather than on the canonical name, and §11.5's example is
 * `Draw ▸ Circle    C`: the two-letter form is the half a drafter's hand learns,
 * so it is the half a menu most needs to teach.
 */
export function shorthandAlias(def: CommandDef, overrides: AliasOverrides): string {
  const all = effectiveAliases(def, overrides);
  const canonical = all[0] ?? "";
  const shorter = all.slice(1).filter((a) => a.length < canonical.length);
  if (!shorter.length) return "";
  return shorter.reduce((a, b) => (b.length < a.length ? b : a));
}

/**
 * Why an override cannot be made, or null when it can.
 *
 * A REASON rather than a boolean, on the terms `plan.md` Phase 6 sets: a refusal
 * that names the fix matters more for something driving Draft than for a person,
 * because a person can see that nothing happened.
 */
export function aliasRefusal(alias: string, commandId: string, known: (id: string) => boolean): string | null {
  const a = alias.trim();
  // ⚠⚠ `aliasing.`, NOT `alias.` — `i18n.test.ts` asserts that no overlay may
  // ever hold an `alias.` key, because an alias is the app's API and must not
  // translate. These are the REFUSALS, which are prose and must. Same reason
  // `commands/group` became `grouping.`.
  if (!a) return t("aliasing.refuse.empty");
  if (/\s/.test(a)) return t("aliasing.refuse.hasSpace", { alias: a });
  // A COORDINATE is not an alias. §10.1 routes typed text to the running command
  // before the registry, but at an idle prompt `10,5` must stay a point and not
  // become a command someone bound by accident.
  if (/^[-+.,@<0-9]/.test(a)) return t("aliasing.refuse.looksLikeCoordinate", { alias: a });
  if (!known(commandId)) return t("aliasing.refuse.noSuchId", { id: commandId });
  return null;
}
