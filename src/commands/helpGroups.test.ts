import { describe, expect, it } from "vitest";
import { HELP_GROUPS, commandsByHelpGroup, helpGroupOf, ungrouped } from "./helpGroups";
import { registry } from "./registry";
import { CATALOG } from "../i18n/catalog";

/**
 * **The coverage guard for HELP's list.**
 *
 * ⚠⚠ **Not "the counts add up".** A partition can balance perfectly while every
 * member sits in the wrong bucket, so these assert MEMBERSHIP — every id,
 * exactly once — and every failure NAMES what fell through. *A guard that
 * reports "12 ≠ 11" tells you nothing about which command a drafter can no
 * longer find.*
 */
describe("every command reaches exactly one HELP group", () => {
  /**
   * ⚠⚠ **THE ONE THAT MAKES THE SENTENCE TRUE.** `help.echo.categories` says
   * "{count} commands in {categories} categories". If a single command reaches
   * no group, that sentence becomes a claim the reference cannot honour — the
   * same failure as grouping by category alone, arrived at by a different route.
   */
  it("leaves NOTHING ungrouped, and names anything that falls through", () => {
    expect(ungrouped(), "these commands would appear in no HELP group").toEqual([]);
  });

  it("puts every registered command in exactly one group", () => {
    const grouped = commandsByHelpGroup();
    const seen = new Map<string, number>();
    for (const list of grouped.values()) {
      for (const d of list) seen.set(d.id, (seen.get(d.id) ?? 0) + 1);
    }
    const twice = [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    expect(twice, "these commands appear in more than one group").toEqual([]);

    const missing = registry
      .all()
      .map((d) => d.id)
      .filter((id) => !seen.has(id));
    expect(missing, "these commands appear in no group").toEqual([]);
  });

  /**
   * ⚠ **Non-vacuity, and it is the assertion this file would be worthless
   * without.** Every check above passes trivially against an empty registry, and
   * an import cycle or a load-order change is exactly how `registry.all()` comes
   * back empty. The floor is deliberately far below the real figure so a genuine
   * removal does not trip it.
   */
  it("is measured against a registry that actually has commands in it", () => {
    expect(registry.all().length).toBeGreaterThan(250);
  });

  /**
   * ⚠⚠ **The residual namespaces are the point of the guard, so they are named
   * here.** 63 `settings.*`, 8 `file.*` and 2 `view.*` commands are in no menu —
   * they are reached through the Settings panel and the Import/Export dialogs.
   * **Grouping by category or by menu ALONE would have dropped all of them**,
   * which is what this whole file exists to prevent. If these ever fall to zero,
   * the residual table is dead code and should go.
   */
  it("actually routes commands through the residual rule", () => {
    const menuless = registry.all().filter((d) => {
      const ns = d.id.split(".")[0]!;
      return ["settings", "file", "view"].includes(ns) && helpGroupOf(d) !== "";
    });
    expect(menuless.length).toBeGreaterThan(50);
  });

  it("every group has a name in the catalogue", () => {
    for (const g of HELP_GROUPS) {
      expect(g.titleKey in CATALOG, `${g.id} has no title key`).toBe(true);
    }
  });

  /**
   * ⚠ Group ids must be unique or `commandsByHelpGroup`'s map would silently
   * merge two groups into one and still satisfy every count above.
   */
  it("has no duplicate group ids", () => {
    const ids = HELP_GROUPS.map((g) => g.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  /**
   * ⚠ An EMPTY group would render as a heading with nothing under it, which
   * reads as "there are no drawing commands" rather than as a table defect.
   */
  it("has no empty group", () => {
    const grouped = commandsByHelpGroup();
    const empty = [...grouped.entries()].filter(([, v]) => v.length === 0).map(([k]) => k);
    expect(empty, "these groups would render as an empty heading").toEqual([]);
  });
});
