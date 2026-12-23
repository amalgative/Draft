import { describe, expect, it } from "vitest";
import { registry } from "./registry";
import { COMMAND_CATEGORIES, categoryOf, type CommandCategory } from "./categories";
import { helpGroupOf } from "./helpGroups";
import { menuBar, type MenuItem } from "../ui/menu";
import { NOTHING_HIDDEN, visibleGroups } from "../ui/ribbonCustom";

/**
 * ⛔ **ONE answer to "which group is this command in", wherever it is asked** —
 * the ruling on review Q15 (2026-10-03): `groups.ts` rules.
 *
 * Until then two tables answered it. `COMMAND_GROUPS` (`groups.ts`) built the
 * Commands menu and the ribbon's panels; `categoryOf` read a NAMESPACE table
 * plus a list of overrides, and fed HELP's groups and the bridge's discovery.
 * They disagreed on five ids — `edit.cutclip` and `edit.pasteblock` (Modify
 * against none), `annotate.mask` (Draw against Annotate), `modify.tableedit` and
 * `modify.tablecell` (Draw against Modify) — and nothing compared them, so the
 * disagreement was found only when HELP tried to partition the registry.
 *
 * ⚠⚠ **No exceptions list, by design.** An allow-list here is how a sixth
 * disagreement would be absorbed instead of reported. Every registered command
 * is checked, against what each surface actually RENDERS: the menu bar as
 * `menuBar()` builds it, the ribbon as `visibleGroups` hands its tabs their
 * panels with nothing hidden, `categoryOf`, and HELP's group.
 */

type Place = `${CommandCategory} / ${string}`;

/** Where the menu bar's Commands submenus put each id: category and heading. */
function menuPlaces(): Map<string, Place> {
  const out = new Map<string, Place>();
  const commands = menuBar().find((m) => m.title === "Commands");
  for (const sub of commands?.items ?? []) {
    const category = sub.labelKey?.replace(/^category\./, "") as CommandCategory;
    let heading = "";
    for (const i of sub.children ?? ([] as MenuItem[])) {
      if (i.header) heading = i.label ?? "";
      else if (i.children) {
        const subHeading = i.label ?? "";
        for (const leaf of i.children) {
          if (leaf.command) out.set(leaf.command, `${category} / ${subHeading}`);
        }
      } else if (i.command) out.set(i.command, `${category} / ${heading}`);
    }
  }
  return out;
}

/** Where the ribbon puts each id: the tab, and the panel it sits in. */
function ribbonPlaces(): Map<string, Place> {
  const out = new Map<string, Place>();
  const known = (id: string) => registry.get(id) !== undefined;
  for (const tab of COMMAND_CATEGORIES) {
    for (const g of visibleGroups(tab, NOTHING_HIDDEN, known)) {
      for (const id of g.commands) if (known(id)) out.set(id, `${tab} / ${g.title}`);
    }
  }
  return out;
}

describe("Q15 — the ribbon, the menu, categoryOf and HELP agree on every command", () => {
  const menu = menuPlaces();
  const ribbon = ribbonPlaces();

  it("is measured against surfaces that actually hold commands", () => {
    // Non-vacuity: every check below passes against two empty maps.
    expect(menu.size).toBeGreaterThan(150);
    expect(ribbon.size).toBeGreaterThan(150);
    expect(registry.all().length).toBeGreaterThan(250);
  });

  it("puts every command in the SAME category and group on the ribbon as in the menu", () => {
    const disagree: string[] = [];
    for (const def of registry.all()) {
      const m = menu.get(def.id);
      const r = ribbon.get(def.id);
      if (m !== r) disagree.push(`${def.id}: ribbon ${r ?? "none"}, menu ${m ?? "none"}`);
    }
    expect(disagree).toEqual([]);
  });

  it("has categoryOf answer what both surfaces show — for every command, no exceptions", () => {
    const disagree: string[] = [];
    for (const def of registry.all()) {
      const shown = menu.get(def.id)?.split(" / ")[0] ?? null;
      const said = categoryOf(def);
      if (said !== shown) disagree.push(`${def.id}: categoryOf ${said ?? "none"}, shown under ${shown ?? "none"}`);
    }
    expect(disagree).toEqual([]);
  });

  it("files every categorised command in HELP under the category the surfaces show", () => {
    const disagree: string[] = [];
    for (const def of registry.all()) {
      const shown = menu.get(def.id)?.split(" / ")[0];
      if (shown && helpGroupOf(def) !== shown) disagree.push(`${def.id}: HELP ${helpGroupOf(def)}, shown ${shown}`);
    }
    expect(disagree).toEqual([]);
  });

  it("files the five that were ruled on where groups.ts puts them", () => {
    const place = (id: string) => [menu.get(id), ribbon.get(id), categoryOf(registry.get(id)!)];
    expect(place("edit.cutclip")).toEqual(["Modify / Clipboard", "Modify / Clipboard", "Modify"]);
    expect(place("edit.pasteblock")).toEqual(["Modify / Clipboard", "Modify / Clipboard", "Modify"]);
    expect(place("annotate.mask")).toEqual(["Draw / Fill and text", "Draw / Fill and text", "Draw"]);
    expect(place("modify.tableedit")).toEqual(["Draw / Fill and text", "Draw / Fill and text", "Draw"]);
    expect(place("modify.tablecell")).toEqual(["Draw / Fill and text", "Draw / Fill and text", "Draw"]);
  });
});
