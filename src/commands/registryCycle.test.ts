import { describe, expect, it } from "vitest";
import { registry } from "./registry";
import { registry as core } from "./registryCore";

/**
 * `registry.ts` must not be imported by anything it imports.
 *
 * ⚠⚠ **The cycle was REAL but its reported symptom was NOT reproducible.** The
 * handoff recorded that `registry.ts` ↔ `settings/aliasCommand.ts` "breaks Vite
 * HMR, and the page then shows STALE code with no visible sign". Driven on
 * 2026-08-20 against the live preview, with a `window` sentinel proving no page
 * reload happened in between, HMR delivered **every** edit correctly:
 *
 *   - a value inside a cycle member (`aliasCommand.title`) — updated, no reload
 *   - the cycle ROOT itself (`registry.ts`, un-registering a command) — the row
 *     left the File menu, no reload
 *
 * So this split is justified on STRUCTURE, not on a bug it fixed, and saying so
 * is the point: *"a phrasing that CLOSES a question is worse than one that
 * admits an absence"*. Nobody should later read this file as proof the stale-code
 * report was explained. ⚠ It was intermittent when reported, and four edits not
 * reproducing it is not the same sentence as "it never happened".
 *
 * ⚠ It was also BROADER than recorded: FIVE modules closed the cycle, not one —
 * `aliasCommand`, `keybindCommand`, `paletteCommand`, `ribbonToolsCommand` and
 * `transferCommands`.
 */

const SOURCES: Record<string, string> = import.meta.glob("./**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Strip comments, so a `registry` named in prose is not read as an import. */
const stripped = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("the command registry has no import cycle", () => {
  const registrySrc = stripped(SOURCES["./registry.ts"] ?? "");

  it("⚠ the sweep is reading the real file", () => {
    // POSITIVE CONTROL first: a glob key that has silently stopped matching is
    // how `panelMenu.test.ts` once looped over zero panels and passed.
    expect(registrySrc, "registry.ts was not found by the glob").toContain(
      "registry.register(",
    );
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
  });

  it("⚠⚠ nothing registry.ts imports imports it BACK", () => {
    // ⚠ Anchored on the IMPORT SPECIFIER, not the word `registry`, which appears
    // in ~70 files legitimately. `"./registry"` / `"../registry"` — and NOT
    // `registryCore`, which is the whole point of the split.
    const importedPaths = [...registrySrc.matchAll(/from "(\.\/[^"]+)"/g)].map((m) => m[1]);
    expect(importedPaths.length, "registry.ts imports nothing — the regex missed").toBeGreaterThan(50);

    const cyclic: string[] = [];
    for (const rel of importedPaths) {
      const key = `${rel}.ts`;
      const body = SOURCES[key];
      if (!body) continue;
      if (/from "(?:\.\.\/)*registry"/.test(stripped(body))) cyclic.push(key);
    }
    expect(
      cyclic,
      "these close a cycle with registry.ts — import from ./registryCore instead, " +
        "which holds the INSTANCE and imports no commands",
    ).toEqual([]);
  });

  it("⚠ registryCore imports no command module, or the split achieved nothing", () => {
    const coreSrc = stripped(SOURCES["./registryCore.ts"] ?? "");
    expect(coreSrc, "registryCore.ts was not found").toContain("class CommandRegistry");
    const imports = [...coreSrc.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]);
    /**
     * The type module, the alias helper, and the title lookup. Anything else
     * risks re-forming the cycle one level down.
     *
     * ⚠⚠ **`./commandTitle` was ADDED to this list on 2026-08-21, and adding a
     * name to a tripwire to make your own change pass is exactly the move this
     * list exists to make you stop and justify.** The justification is the
     * assertion BELOW, which did not exist before: the list used to be trusted,
     * and is now trusted AND checked. If a later reader wants to add a fourth
     * name, the same bar applies — the second assertion has to keep passing.
     */
    expect(imports.sort()).toEqual(["./aliases", "./commandTitle", "./types"]);
  });

  it("⚠⚠ and nothing registryCore imports reaches the registry BACK", () => {
    /**
     * ⚠ This is the PROPERTY the list above was only ever standing in for. A
     * whitelist says "these three are fine" on somebody's word; this says what
     * "fine" means and checks it, so the list is a tripwire rather than the
     * whole guard.
     *
     * ⚠ One level, deliberately — each of the three imports only `i18n/` or
     * nothing, and a full transitive walk over `./**` would be a second
     * module-graph implementation living in a test. If a future import needs
     * depth, that is the moment to write the walk, not now.
     */
    const coreSrc = stripped(SOURCES["./registryCore.ts"] ?? "");
    const imports = [...coreSrc.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]);
    const reaching: string[] = [];
    for (const rel of imports) {
      const body = SOURCES[`${rel}.ts`];
      // ⚠ A missing entry is not a pass. A name that the glob does not resolve
      // is unchecked, and unchecked must not read as clean.
      expect(body, `${rel} is imported by registryCore but was not found by the glob`).toBeDefined();
      // ⚠⚠ `\.\/` as well as `\.\.\/`. The first version of this reused the
      // regex from the check above, which was written for imports made from
      // SUBDIRECTORIES and so only matched `../registry`. A sibling inside
      // `commands/` writes `./registryCore`, and the teeth check caught it
      // passing with the cycle deliberately in place.
      if (/from "\.{1,2}\/(?:\.\.\/)*registry(?:Core)?"/.test(stripped(body!))) reaching.push(rel);
    }
    expect(
      reaching,
      "these are imported BY registryCore and import it back — the cycle, one level down",
    ).toEqual([]);
  });

  it("⚠⚠ the re-export is the SAME instance, not a second empty table", () => {
    // The failure this would hide is silent and total: two registries, one
    // populated and one not, with every lookup in the five split modules
    // resolving to nothing.
    expect(registry).toBe(core);
    expect(registry.get("settings.alias"), "the shared instance is empty").toBeDefined();
    expect(registry.get("file.import")).toBeDefined();
  });
});
