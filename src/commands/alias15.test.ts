import { expect, it } from "vitest";
import { registry } from "./registry";
// Vite's `?raw` rather than `node:fs`, and not by preference: `npm run build`
// runs `tsc` over `src` INCLUDING the tests, and the app's tsconfig has no Node
// types — correctly, since nothing in a browser app should be able to read a
// file. `?raw` is declared by `vite/client` (see `vite-env.d.ts`) and inlines
// the document at build time, which is also what makes this test work in a
// browser-based runner.
import { runUnless } from "../testing/privateFixtures";
// spec.md is internal (2026-10-27): a glob yields nothing in a copy without it, where a static import would fail to load.
const specMd: string = Object.values(import.meta.glob("../../spec.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0] ?? "";

/**
 * §15's alias table, checked against what the registry actually answers.
 *
 * **This is a sweep turned into a gate.** Three documented aliases have now been
 * found answering a DIFFERENT command: `3R` ran ROTATE3D where §15 assigns it to
 * 3DROTATE, `OS` ran the master OSNAP toggle where §15 says "OSNAP settings",
 * and `PR` — documented as PROPERTIES — ran PLOT. All three by PREFIX, and a
 * prefix match is worse than a missing command, because pressing Enter runs the
 * highlighted suggestion and something happens.
 *
 * **The table is read from `spec.md` rather than copied here**, which is the
 * whole point: a copy is a second source of truth that drifts, and the drift is
 * exactly what this is for. Adding a row to §15 makes this test ask for it.
 *
 * **What it asserts is EXACTNESS, not existence.** An alias that resolves by
 * fuzzy search is not implemented — it is a coincidence of ranking that changes
 * whenever a command is added. `PO` and `POL` began matching `POLARANG` the day
 * it was registered.
 */

/** Every alias §15 promises, lowercased, with what the table says it means. */
function documentedAliases(): { alias: string; meaning: string }[] {
  const spec = specMd;
  const from = spec.indexOf("# 15.");
  const to = spec.indexOf("# 16. Three dimensions");
  const section = spec.slice(from, to);
  const seen = new Set<string>();
  const out: { alias: string; meaning: string }[] = [];
  for (const [, lhs, rhs] of section.matchAll(/^\|\s*(`[^|]+?)\s*\|\s*([^|]+?)\s*\|/gm)) {
    if (lhs.includes("---")) continue;
    for (const [, alias] of lhs.matchAll(/`([^`]+)`/g)) {
      const key = alias.trim().toLowerCase();
      if (!key || key.startsWith("§") || seen.has(key)) continue;
      seen.add(key);
      // The meaning column often carries an em-dash aside; the command name is
      // what comes before it.
      out.push({ alias: key, meaning: rhs.split("—")[0].trim() });
    }
  }
  return out;
}

/**
 * The rows §15 promises that nothing implements, each with why.
 *
 * **A deliberately explicit list, not a filter.** Every entry here is a command a
 * drafter can read about in the spec and cannot run, which is worth being
 * uncomfortable to look at — and adding one is a decision rather than a
 * side effect of the test going green.
 *
 * ⚠ **It is down to ONE**, and the fourteen that left did so by taking §15's
 * other way out. A sweep of the spec BODY found that every one of them appears
 * in §15's table and in §15's note and NOWHERE ELSE, so "build the command" was
 * never available — there was no behaviour to build. They are refusals now
 * (`unbuilt.ts`), which takes their aliases back from the fuzzy matches that
 * had them: `LI` started a LINE, `W` drew a WEDGE, `G` toggled the grid, `MA`
 * and `DI` placed an aligned dimension.
 *
 * `ds` remains because §15 gives it two honest ways out and ONE OF THEM REMOVES
 * THE ALIAS. A refusal stub would prejudge a decision that is still open.
 */
/**
 * Aliases §15 documents that nothing registers, each with the reason.
 *
 * ⚠ **EMPTY as of 2026-07-29.** `ds` was the last entry and stood here for
 * months as a genuine spec decision: §0.1 strikes the bundled DSETTINGS dialog
 * the alias names in other CAD programs. It is decided — `DS` opens §11.1's Settings
 * surface on its Drafting group, which is not a second form of anything because
 * that surface is a VIEW over the same store every drafting command writes.
 *
 * An empty list is the point of this gate, not a reason to delete it: the next
 * alias §15 gains without a command has nowhere to hide.
 */
const NOT_BUILT: Record<string, string> = {};

runUnless(!specMd && "the design documents (spec.md, plan.md) are internal and not in this copy").describe("§15's alias table", () => {
  const rows = documentedAliases();

  it("parses, which a silent zero would otherwise hide", () => {
    // A formatting change that broke the parse would make every assertion below
    // vacuously true.
    expect(rows.length).toBeGreaterThan(80);
    expect(rows.map((r) => r.alias)).toContain("l");
  });

  it("gives every documented alias to a command EXACTLY, or records why not", () => {
    const exact = new Set<string>();
    for (const c of registry.all()) for (const a of c.aliases) exact.add(a.toLowerCase());

    const unexplained = rows
      .filter((r) => !exact.has(r.alias) && !(r.alias in NOT_BUILT))
      .map((r) => `${r.alias} (${r.meaning})`);
    expect(unexplained, "§15 promises these and nothing registers them").toEqual([]);
  });

  it("keeps NOT_BUILT honest — an entry that gets built must leave the list", () => {
    const exact = new Set<string>();
    for (const c of registry.all()) for (const a of c.aliases) exact.add(a.toLowerCase());
    const stale = Object.keys(NOT_BUILT).filter((a) => exact.has(a));
    expect(stale, "these are registered now and should come off the list").toEqual([]);
  });

  it("keeps NOT_BUILT tied to the TABLE — an entry §15 drops must leave too", () => {
    const documented = new Set(rows.map((r) => r.alias));
    const orphans = Object.keys(NOT_BUILT).filter((a) => !documented.has(a));
    expect(orphans, "these are no longer in §15's table").toEqual([]);
  });

  it("holds the three aliases that were answering a different command", () => {
    // The regression this file exists for, named rather than left implicit.
    expect(registry.search("3r")[0].id).toBe("draw3d.threedrotate");
    expect(registry.search("os")[0].id).toBe("settings.osnaps");
    expect(registry.search("pr")[0].id).toBe("modify.properties");
    expect(registry.search("uc")[0].id).toBe("view.ucs");
    expect(registry.search("3do")[0].id).toBe("view.orbit");
  });
});

/**
 * ⚠ **`unbuilt.ts` IS DELETED, and the guards that lived here went with it.**
 *
 * Twelve commands refused by name so that a documented alias could not run
 * something else, and this file carried four rules about them: each took its
 * alias back exactly, none outlived its row in §15's table, none shadowed a real
 * command, and none was offered by a menu. All twelve have been BUILT — the last
 * two through §8.11 — so there is nothing left for those rules to be about.
 *
 * What remains is the rule that covers the same ground for real commands: every
 * alias §15 documents resolves EXACTLY, with an empty `NOT_BUILT`. That is the
 * assertion above, and it is now the only one needed.
 */
