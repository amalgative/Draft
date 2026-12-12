import { test } from "vitest";
import { writeFileSync } from "node:fs";
import { registry } from "../src/commands/registry";
import { VISIBLE_PANELS } from "../src/commands/panels";
import { ALL_SETTING_ROWS } from "../src/ui/settings/settingsSchema";
import { SCHEMA_VERSION } from "../src/io/amdr";
import { countLiteralLists, promptKeywordCensus } from "../src/commands/promptKeywords";

/**
 * The PUBLIC SURFACE census — what a drafter's hands and files depend on.
 *
 * ⚠⚠ **"Breaking change" is meaningless for a CAD app until you say breaking
 * WHAT.** It is not TypeScript exports — nobody imports these. It is the command
 * names, THE ALIASES, the settings keys and the `.amdr` format: a drafter who has
 * typed `C` for twenty years depends on that alias in a way no API consumer ever
 * did. `tools/release.mjs` diffs this and REFUSES a patch release that moves it.
 *
 * ⚠⚠ **A VITEST FILE RATHER THAN A PLAIN SCRIPT, and not by preference.**
 * `registry.ts` transitively imports `manifold-3d`, whose `.wasm` Node cannot
 * resolve — a plain `node --import tsx` run dies before reading a single
 * command. Vitest already has Vite's resolution, so this needs no new dependency
 * and no alias hackery. Its siblings use `tsx` because they can.
 *
 * ⚠ Aliases are recorded WITH their command, not as a bare list, because a
 * REBOUND alias — same name, different command — is the change most likely to be
 * shipped as a patch and the one a drafter notices fastest.
 *
 * Run by `npm run surface`, which writes `surface.json`.
 */
test("write the public surface census", () => {
  const sorted = (xs: string[]) => [...new Set(xs)].sort();

  // ⚠ The anti-vacuity check, inline because this file writes rather than
  // asserts: if the source sweep stops matching — a renamed method, a
  // reformatted call — `promptKeywords` silently empties and the census reports
  // "nothing removed" for every keyword in the product.
  if (countLiteralLists() < 20) {
    throw new Error(
      `only ${countLiteralLists()} literal keyword lists found — the source sweep has stopped seeing them`,
    );
  }

  const aliases: Record<string, string> = {};
  for (const def of registry.all()) {
    for (const a of def.aliases ?? []) aliases[a.toLowerCase()] = def.id;
  }

  writeFileSync(
    "surface.json",
    JSON.stringify(
      {
        commands: sorted(registry.all().map((d) => d.id)),
        aliases: Object.fromEntries(Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b))),
        panels: sorted(VISIBLE_PANELS.map((p) => p.id)),
        settings: sorted(ALL_SETTING_ROWS.map((r) => r.key)),
        /**
         * ⚠⚠ **Added 2026-08-21, after five of them changed and this census
         * passed CLEAN.** `Colour` → `Color` at QSELECT, PLOT, LAYOUT and
         * PROPERTIES and `Centre` → `Center` at RIBBONALIGN broke any macro
         * holding the old word, and `release.mjs` would have allowed it as a
         * PATCH — the one thing this file exists to stop.
         *
         * A keyword is typed input in exactly the way an alias is. It was
         * missing because keywords live inside `run()` bodies rather than on
         * the registry, so recording them meant reading source; see
         * `promptKeywords.ts` for why that was the right call and what it
         * cannot see.
         */
        promptKeywords: promptKeywordCensus(),
        formats: { amdr: SCHEMA_VERSION },
      },
      null,
      2,
    ) + "\n",
  );
});
