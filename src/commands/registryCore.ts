import type { CommandDef } from "./types";
import { effectiveAliases } from "./aliases";
import { commandTitle, searchTitles } from "./commandTitle";

/**
 * The command registry (spec.md §11.1).
 *
 * Every executable action registers here under a unique id, with typed aliases.
 * The command line, the palette, the ribbon and the keybinding resolver all read
 * this one table — plan.md §3.12 requires that they be data rather than three
 * hardcoded lists that drift apart.
 *
 * Plugins register into this same table at runtime (spec.md §12), which is why
 * registration is a function rather than a static object literal.
 */
class CommandRegistry {
  private readonly byId = new Map<string, CommandDef>();
  private readonly byAlias = new Map<string, CommandDef>();

  register(def: CommandDef): void {
    if (this.byId.has(def.id)) {
      throw new Error(`Duplicate command id: ${def.id}`);
    }
    this.byId.set(def.id, def);
    for (const a of def.aliases) {
      const key = a.toLowerCase();
      const existing = this.byAlias.get(key);
      // Last-registered wins, matching the settings-cascade conflict rule
      // (spec.md §11.1), but never silently — a shadowed core alias is a bug.
      if (existing) {
        console.warn(
          `Alias "${a}" reassigned from ${existing.id} to ${def.id}`,
        );
      }
      this.byAlias.set(key, def);
    }
  }

  /**
   * Remove every command whose id begins with `prefix`. Returns how many went.
   *
   * ⚠⚠ **FOR PLUGINS, AND IT IS WHY THE `plugin.<id>.` PREFIX EXISTS.** A
   * command that outlives the worker that answers it is reachable and dead —
   * the built-and-unreachable shape inverted, and worse, because the command
   * line, the ribbon, macros and the bridge would all still offer it.
   * **Commands are not stage-gated: a stale registration is live in every
   * channel at once.**
   *
   * ⚠ A PREFIX rather than a list of ids, so withdrawal cannot drift from
   * registration. A plugin that registered five and is remembered as having
   * registered four leaves one behind; a prefix sweep cannot.
   *
   * ⚠ Aliases go with them. An alias left pointing at a removed def is the same
   * defect wearing the drafter's own keystroke.
   */
  unregisterPrefix(prefix: string): number {
    let gone = 0;
    for (const [id, def] of [...this.byId]) {
      if (!id.startsWith(prefix)) continue;
      this.byId.delete(id);
      gone++;
      for (const a of def.aliases) {
        const key = a.toLowerCase();
        // ⚠ Only if it still points HERE. A core command that reclaimed the
        // alias must not be unregistered by a plugin's withdrawal.
        if (this.byAlias.get(key) === def) this.byAlias.delete(key);
      }
    }
    return gone;
  }

  get(id: string): CommandDef | undefined {
    return this.byId.get(id);
  }

  /**
   * Resolve typed command-line text to a command, honouring §11.1's user
   * overrides.
   *
   * The override map is consulted FIRST, so a drafter who has mapped `c` to COPY
   * gets COPY even though CIRCLE registered `c` as a built-in. `effectiveAliases`
   * is what makes that a reassignment rather than an ambiguity — it takes the
   * alias away from CIRCLE at the same time.
   */
  resolve(input: string): CommandDef | undefined {
    const key = input.trim().toLowerCase();
    const override = this.overrides[key];
    // An overridden alias answers ONLY to its new owner — which is what makes a
    // reassignment a reassignment rather than an ambiguity: `c` mapped to COPY
    // stops finding CIRCLE at the same moment, instead of both claiming it and
    // lookup order deciding. An override naming a command that does not exist
    // resolves to nothing rather than falling back, because falling back would
    // make a typo silently keep the old binding.
    if (override !== undefined) return this.byId.get(override);
    return this.byAlias.get(key);
  }

  /**
   * §11.1's user alias overrides, pushed in by the shell.
   *
   * The registry holds them rather than reading the settings store itself, for
   * the reason every other engine module here gives: `registry.ts` must stay
   * usable from a test with no store in the room.
   */
  private overrides: Readonly<Record<string, string>> = {};

  setAliasOverrides(next: Readonly<Record<string, string>>): void {
    this.overrides = { ...next };
  }

  aliasOverrides(): Readonly<Record<string, string>> {
    return this.overrides;
  }

  all(): CommandDef[] {
    return [...this.byId.values()];
  }

  /**
   * Fuzzy match for the autocomplete list (spec.md §10.3). Matches against both
   * the title and the aliases, so "zm" can reach "Zoom Extents".
   *
   * ⚠ **It scores the EFFECTIVE aliases, and scoring the built-in ones defeated
   * §11.1's overrides completely.** `resolve` has always honoured them; this did
   * not — so with `c` mapped to COPY, the list still scored CIRCLE's built-in
   * `c` as an exact match and put it first, and §10.3's Enter submits the
   * HIGHLIGHTED suggestion. Typing `c` ran CIRCLE, two lines under the app's own
   * "Circle no longer answers to it".
   *
   * `effectiveAliases` already did both halves of the job — it adds the alias an
   * override points here and removes one an override has taken away — and was
   * used by the menus and by nothing that a drafter types into. The sixth
   * mechanism this project has found built, correct and unreached.
   */
  search(query: string, limit = 20): CommandDef[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored: { def: CommandDef; score: number }[] = [];
    for (const def of this.byId.values()) {
      const aliases = effectiveAliases(def, this.overrides).map((a) => a.toLowerCase());
      /**
       * ⚠⚠ **Both forms of the title, and matching only ever WIDENS.**
       *
       * The title is displayed AND scored against, and §10.3 submits the
       * highlighted suggestion on Enter — so translating it without touching
       * this would show a French drafter *"Cercle"* and then find nothing when
       * they typed it. That is the `Center`/`Center` defect exactly.
       *
       * ⚠ `searchTitles` returns the canonical alone when the two are the same,
       * so an unmigrated command is scored once, not twice.
       */
      const titles = searchTitles(def).map((x) => x.toLowerCase());
      let score = -1;
      // An EXACT alias must be tested against every alias, not just the first
      // one that happens to share a prefix. `aliases.find(a => a.startsWith(q))`
      // returned "pline" for the query "pl" and scored PLINE as a mere prefix
      // match, letting PLOT — whose only match is also a prefix — win on the
      // alphabetical tie-break. Typing `pl` and pressing Enter ran PLOT. The
      // same shape made `c` run CHAMFER, `m` run MIRROR and `s` run SAVE: every
      // bare-letter alias in §15 lost to a longer command that shared its first
      // letter, which is precisely the set a drafter types most.
      if (aliases.includes(q)) score = 0;
      else if (aliases.some((a) => a.startsWith(q))) score = 1;
      else if (titles.some((x) => x.startsWith(q))) score = 2;
      else if (titles.some((x) => x.includes(q)) || aliases.some((a) => a.includes(q))) score = 3;
      if (score >= 0) scored.push({ def, score });
    }
    /**
     * ⚠ The alphabetical tie-break uses the SHOWN title, not the canonical one.
     * Sorting a translated list by an English word puts it in an order the
     * drafter cannot account for — the rows would look shuffled.
     */
    scored.sort(
      (a, b) => a.score - b.score || commandTitle(a.def).localeCompare(commandTitle(b.def)),
    );
    return scored.slice(0, limit).map((s) => s.def);
  }
}

export const registry = new CommandRegistry();

/**
 * A command id's DISPLAY title, falling back to the id itself.
 *
 * ⚠ Lives HERE rather than beside `commandTitle` because it needs the registry,
 * and `commandTitle.ts` must not import it: `registryCore` imports
 * `commandTitle`, so the arrow the other way would rebuild the import cycle
 * this module was split out to break.
 *
 * ⚠ The `?? id` fallback is deliberate and pre-existing: every caller is
 * printing a list built from stored ids — a palette, an alias map, a keybinding
 * file — and an id that no longer resolves is a stale entry a drafter should see
 * rather than a blank.
 */
export function titleOf(id: string): string {
  const def = registry.get(id);
  return def ? commandTitle(def) : id;
}
