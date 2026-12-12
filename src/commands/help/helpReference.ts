import { t } from "../../i18n/t";
/**
 * ⚠⚠ **`registryCore`, NOT `registry`.** `registry.ts` POPULATES the instance,
 * and it registers this file's command — so importing it here is a cycle, and
 * the cycle is not theoretical: it threw `Cannot read properties of undefined`
 * at module load, because `registry.ts` reached `register(helpReferenceCommand)`
 * before this module had finished evaluating. `registryCore` holds the instance
 * and populates nothing, so the edge disappears.
 *
 * ⚠ Every read below happens INSIDE a function, at call time, when the registry
 * is fully populated. A module-level read would be empty here whatever it
 * imported.
 */
import { registry } from "../registryCore";
import { commandTitle } from "../commandTitle";
import { canonicalAlias, effectiveAliases } from "../aliases";
import type { CommandDef } from "../types";
import type { StringKey } from "../../i18n/catalog";

/**
 * **What HELP says — generated from the registry, never from a written list.**
 *
 * ⚠⚠ The property this file exists to hold: *it cannot claim a command does
 * something it does not, and it cannot go stale about what a command IS.* Every
 * title, alias and grouping below is read from the registry at call time, so a
 * command added tomorrow appears here with nothing edited — **and one removed
 * disappears, which is the half a written manual gets wrong silently.**
 *
 * ⚠ **Command NAMES are never translated.** `HELP` stays `HELP` in every
 * language, and so does every alias listed here: they are what a drafter TYPES,
 * and a translated keyword is an instruction to type a word the parser rejects.
 * Only the sentences around them are translated.
 */

/**
 * Command names are shown UPPERCASE, as the menu bar, ribbon and status bar all
 * show them (`aliasOf`, `Ribbon.tsx`, `StatusBar.tsx` all `.toUpperCase()`).
 *
 * ⚠ A DISPLAY convention only — the parser is case-insensitive, so this changes
 * what a drafter reads and not what they may type.
 */
const upper = (names: readonly string[]): string[] => names.map((n) => n.toUpperCase());

/** How many suggestions "did you mean" offers. Three fits one line. */
const SUGGESTION_LIMIT = 3;

/**
 * One command, described.
 *
 * ⚠ The TITLE is translated and the ALIASES are not, in the same sentence, and
 * that asymmetry is the point rather than an oversight — the title says what the
 * command does, the aliases say what to type.
 */
export function describeLines(def: CommandDef): string[] {
  return [
    t("help.echo.command", {
      title: commandTitle(def),
      // ⚠ ALL of them, not just the canonical one. A drafter who learned `L`
      // from another program should find it here; showing only `LINE` would
      // make the reference say `L` does not exist.
      //
      // ⚠⚠ **`effectiveAliases`, NOT `def.aliases`** — a drafter can rebind a
      // command's name (`registry.setAliasOverrides`), and the built-in list
      // would then print a name their build does not answer to while omitting
      // the one it does. *A reference that tells you to type a word the parser
      // rejects is the exact defect that keeps HELP untranslated.*
      aliases: upper(effectiveAliases(def, registry.aliasOverrides())).join(", "),
    }),
  ];
}

/**
 * The refusal for a name nothing answers to — **two sentences, not one with an
 * empty slot.**
 *
 * ⚠⚠ *"Did you mean ?"* with nothing after it is worse than not asking: it is a
 * dangling question mark that reads as a bug and offers the drafter nothing. So
 * the no-guess case is its own key rather than the same sentence with an empty
 * `{suggestions}`.
 */
export function unknownCommandLine(name: string): string {
  const guesses = registry
    .search(name, SUGGESTION_LIMIT)
    // ⚠ The CANONICAL alias, because a suggestion a drafter cannot type is not
    // a suggestion — and taken through the OVERRIDES, so a rebound command is
    // suggested under the name this drafter actually has.
    .map((d) => canonicalAlias(d, registry.aliasOverrides()).toUpperCase());
  if (!guesses.length) return t("help.refuse.noSuchCommandNoGuess", { name });
  return t("help.refuse.noSuchCommand", { name, suggestions: guesses.join(", ") });
}

/**
 * The orientation line shown when a drafter types HELP and presses Enter.
 *
 * ⚠⚠ **The two figures are read, never written.** `{count}` is the registry's
 * own size and `{categories}` is the number of groups — and `helpGroups.test.ts`
 * asserts every command reaches exactly one of them, which is what makes this
 * sentence TRUE rather than merely well-formed. Grouped by category alone it
 * would have claimed 311 commands live in 5 categories while 73 of them lived
 * in none.
 */
export async function overviewLines(): Promise<string[]> {
  // ⚠⚠ **A DEFERRED import, and it is load-bearing rather than stylistic.**
  // `helpGroups` reaches `ui/menu`, which reaches `registry.ts` — the module
  // that REGISTERS this command. Statically that is a cycle, and it threw at
  // module load. **Importing `registryCore` in the shared files instead was the
  // first fix and it was WRONG**: it removed the side effect that POPULATES the
  // registry, so `menuBar()` returned nothing and five suites failed — each
  // caught by its own non-vacuity assertion rather than by a wrong answer.
  //
  // ⚠ Deferring to call time is the honest fix: HELP is the only thing that
  // needs the grouping, and it needs it when a drafter asks, not at load.
  const { HELP_GROUPS, commandsByHelpGroup } = await import("../helpGroups");
  const grouped = commandsByHelpGroup();
  return [
    t("help.reference.title"),
    t("help.echo.categories", {
      count: registry.all().length,
      categories: grouped.size,
    }),
    // ⚠ The one thing a line can do that no command name says: a leading
    // backtick asks the Assistant (`askPrefix.ts`). Here because this is where a
    // drafter asks "what can I type?".
    t("help.echo.askPrefix"),
    ...groupLines(grouped, HELP_GROUPS),
  ];
}

/**
 * One line per group: the group's translated name, then the commands to type.
 *
 * ⚠⚠ **The colon lives in `help.echo.group`, not at this call site.** French
 * puts a space before it, so a hardcoded `": "` would be wrong in every French
 * build — **and invisible to every i18n guard, because the key it would need
 * never existed to be checked.** *That is the shape a fluent-looking string
 * defect takes here.*
 *
 * ⚠ Groups are emitted in `HELP_GROUPS` order rather than sorted, so the five
 * categories — the drawing's own vocabulary — come before the application's
 * menus. A drafter looking up a drawing command should not read past File and
 * Edit to reach Draw.
 */
function groupLines(
  grouped: ReadonlyMap<string, readonly CommandDef[]>,
  HELP_GROUPS: readonly { id: string; titleKey: StringKey }[],
): string[] {
  const out: string[] = [];
  for (const g of HELP_GROUPS) {
    const list = grouped.get(g.id);
    // ⚠ An empty group is SKIPPED rather than printed as a bare heading, which
    // would read as "there are no drawing commands". `helpGroups.test.ts`
    // asserts none is empty today, so this is a guard against a future removal
    // rather than a case that fires now.
    if (!list?.length) continue;
    out.push(
      t("help.echo.group", {
        group: t(g.titleKey),
        commands: list
          .map((d) => canonicalAlias(d, registry.aliasOverrides()).toUpperCase())
          .join(", "),
      }),
    );
  }
  return out;
}

/**
 * **HELP — the command reference, generated.**
 *
 * ⚠ `?` as well as `HELP`, and it does not collide with the `?` that already
 * means *"list the choices"* at a prompt (`plotStyleCommand`, `filterCommand`):
 * a `?` typed while a command is running goes to that command's prompt, which
 * is how a command line works. **Same meaning, different context.**
 *
 * ⚠⚠ **Enter with no name is not a cancel** — it is the request for the list,
 * which is why this reads `value.trim()` rather than treating empty as a
 * refusal. A drafter who types HELP and presses Enter is asking *"what is
 * there?"*, the commonest question a reference answers.
 */
export const helpReferenceCommand: CommandDef = {
  id: "help.reference",
  title: "Command reference",
  aliases: ["help", "?"],
  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("help.prompt.which"),
      defaultValue: "",
    });
    if (res.kind === "cancelled") return;
    const name = res.kind === "string" ? res.value.trim() : "";
    if (!name) {
      for (const line of await overviewLines()) ctx.echo(line);
      return;
    }
    // ⚠ `resolve` rather than an alias lookup: it is the SAME function the
    // command line uses to run a command, so anything a drafter can type is
    // something HELP can describe. A second matcher here would drift from it,
    // and the drift would show up as "there is no command X" for an X that runs.
    const def = registry.resolve(name);
    if (!def) {
      ctx.echo(unknownCommandLine(name), "error");
      return;
    }
    for (const line of describeLines(def)) ctx.echo(line);
  },
};
