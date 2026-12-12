import { describe, expect, it } from "vitest";

/**
 * `src/ui/common/` is PORTABLE — it may not import Amalgative Draft.
 *
 * ⚠⚠ **The whole point of the split, and nothing else can enforce it.** The
 * file chooser is meant to be usable by Editor and Manage; it was written
 * importing Draft's `ipc/commands` and settings store, which made it Draft's
 * forever. It takes adapters now — but a single convenient import tomorrow
 * quietly un-does that, the build stays green, and nobody finds out until
 * another app tries to copy the folder and drags half of Draft with it.
 *
 * ⚠ **A test rather than a comment**, because this repo has recorded, more than
 * once, that a note naming a rule is not the rule. Anything genuinely shared
 * comes IN as a prop.
 */

/**
 * This folder's own sources, read through Vite rather than `node:fs`.
 *
 * ⚠⚠ **A `node:` import would break `npm run build`** and the suite would not
 * notice: `tsconfig.json` is a DOM app config with no `@types/node`, so `tsc`
 * typechecks this file and cannot resolve `node:fs`. `instructionsNameRealCommands.test.ts`
 * records exactly this, having been written that way first — and this file was
 * ALSO written that way first, by the session that had just read that note.
 * Twice is a trap; `import.meta.glob` is Vite's own and needs no suppression.
 */
const SOURCES: Record<string, string> = import.meta.glob("./*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** What a portable component must never reach for. */
const FORBIDDEN = [
  "../ipc/",
  "../../ipc/",
  "../state/",
  "../../state/",
  "../commands/",
  "../../commands/",
  "../engine/",
  "../../engine/",
];

function sourceFiles(): [string, string][] {
  return Object.entries(SOURCES)
    .map(([path, text]) => [path.replace("./", ""), text] as [string, string])
    .filter(([name]) => !name.endsWith(".test.ts"));
}

/** Import specifiers only — prose in a comment may mention anything. */
function importsOf(text: string): string[] {
  return [...text.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
}

describe("the shared UI folder does not depend on this application", () => {
  it("⚠ the sweep is actually reading something", () => {
    // The vacuity guard every sweep in this repo needs: a glob that matched
    // nothing would make the test below pass by finding no files at all.
    const files = sourceFiles();
    expect(files.length, "no files scanned").toBeGreaterThan(3);
    expect(
      files.some(([n]) => n === "FileChooser.tsx"),
      "the chooser is the reason this test exists",
    ).toBe(true);
  });

  it("imports nothing from Draft's IPC, state, commands or engine", () => {
    const offenders: string[] = [];
    for (const [name, text] of sourceFiles()) {
      for (const spec of importsOf(text)) {
        if (FORBIDDEN.some((bad) => spec.startsWith(bad))) offenders.push(`${name} → ${spec}`);
      }
    }
    expect(offenders, "a portable component reached back into the app").toEqual([]);
  });

  it("reaches outside its own folder only for types it cannot own", () => {
    // Anything else it needs must arrive as a prop — that is what `ChooserFs`
    // and `ChooserPrefs` are for.
    const outside: string[] = [];
    for (const [name, text] of sourceFiles()) {
      for (const spec of importsOf(text)) {
        if (spec.startsWith("../")) outside.push(`${name} → ${spec}`);
      }
    }
    expect(outside, "a relative import escaping ui/common").toEqual([]);
  });
});
