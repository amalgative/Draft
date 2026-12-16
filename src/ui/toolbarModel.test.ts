import { afterEach, describe, expect, it } from "vitest";
import { COMMAND_GROUPS } from "../commands/groups";
import { registry } from "../commands/registry";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { useSettingsStore } from "../state/settingsStore";
import { applyFiles } from "../state/settingsPersistence";
import { TOOLBAR_DEFS, TOOLBAR_IDS, toolbarCommands, toolbarGroups, toolbarsOnEdge, toolbarVisible } from "./toolbarModel";

/**
 * ⛔⛔ fix/112 (2026-10-31) — ONE TOOLBAR PER RIBBON TAB. The owner: *"you should
 * be able to turn on/off different toolbars currently it looks like it is only
 * draw and modify, you should be able to have options for annotate, structure
 * and model with the ability to have the different toolbars in different places
 * in the ui"*.
 *
 * ⛔ spec.md §11.6's rule held: a toolbar is a few of its tab's `groups.ts`
 * groups, and its buttons are DERIVED from them — never a command list of its
 * own, which would drift from the ribbon and the menu.
 */
/** The files that build the toolbars, as source — read through Vite, as `currentStateHasConsumers.test.ts` does. */
const SOURCES = import.meta.glob(["./toolbarModel.ts", "./Toolbars.tsx", "./toolbarIds.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const initial = useSettingsStore.getInitialState().drafting;
afterEach(() =>
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarIconSize: initial.toolbarIconSize,
  }),
);

describe("⛔⛔ a toolbar's buttons ARE its groups' commands", () => {
  it("⛔ one toolbar per ribbon tab, each naming that tab", () => {
    expect(TOOLBAR_IDS.map((id) => TOOLBAR_DEFS[id].category)).toEqual([...COMMAND_CATEGORIES]);
  });

  it("⛔ every group a toolbar names exists in its tab, and its buttons are exactly those groups' commands", () => {
    for (const id of TOOLBAR_IDS) {
      const def = TOOLBAR_DEFS[id];
      const tab = COMMAND_GROUPS[def.category];
      for (const g of def.groups) expect(tab.map((x) => x.title), `${id}: no group "${g}"`).toContain(g);
      const expected = tab
        .filter((g) => def.groups.includes(g.title))
        .flatMap((g) => g.commands)
        .filter((c) => registry.get(c) !== undefined);
      expect(toolbarCommands(id), id).toEqual(expected);
      expect(toolbarCommands(id).length, `${id} is empty`).toBeGreaterThan(0);
    }
  });

  it("⚠ deliberately FEW: a strip, not the whole tab", () => {
    for (const id of TOOLBAR_IDS) {
      const all = COMMAND_GROUPS[TOOLBAR_DEFS[id].category].flatMap((g) => g.commands).length;
      expect(toolbarCommands(id).length, id).toBeLessThan(all);
      expect(toolbarGroups(id).length, id).toBeLessThanOrEqual(4);
    }
  });

  /**
   * ⛔⛔ THE GUARD: no command id appears, by hand, in the files that build the
   * toolbars. A toolbar that listed one would show a button the ribbon's group
   * does not hold — the drift §11.6 forbids.
   */
  it("⛔⛔ neither toolbar file lists a command by hand", () => {
    const ids = new Set(registry.all().map((d) => d.id));
    expect(Object.keys(SOURCES).length, "the scan read no files").toBe(3);
    for (const [f, raw] of Object.entries(SOURCES)) {
      const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      const named = [...src.matchAll(/["'`]([a-z0-9]+\.[A-Za-z0-9]+)["'`]/g)].map((m) => m[1]!).filter((s) => ids.has(s));
      expect(named, `${f} names commands itself`).toEqual([]);
    }
    // Positive control: the same scan finds an id where one IS written.
    const control = `const x = "draw.line";`.matchAll(/["'`]([a-z0-9]+\.[A-Za-z0-9]+)["'`]/g);
    expect([...control].map((m) => m[1]).filter((s) => ids.has(s!))).toEqual(["draw.line"]);
  });
});

describe("⛔⛔ each toolbar on its own, at its own edge — and the old TOOLBAR 1 carried over", () => {
  it("⛔ the migration: the old single switch on shows Draw and Modify at the top, as it did", () => {
    expect(initial.showToolbars, "TOOLBAR is off by default, as before").toBe(false);
    useSettingsStore.getState().setDrafting({ showToolbars: true });
    const d = useSettingsStore.getState().drafting;
    expect(TOOLBAR_IDS.filter((id) => toolbarVisible(d, id))).toEqual(["draw", "modify"]);
    expect(toolbarsOnEdge(d, "top")).toEqual(["draw", "modify"]);
  });

  it("⛔⛔ a profile SAVED before fix/112 with TOOLBAR 1 loads with Draw and Modify at the top", () => {
    // What `settings.json` held: the diff from the shipped defaults, so only the one switch.
    const loaded = applyFiles(initial, JSON.stringify({ showToolbars: true }), null);
    useSettingsStore.getState().setDrafting(loaded);
    const d = useSettingsStore.getState().drafting;
    expect(TOOLBAR_IDS.filter((id) => toolbarVisible(d, id))).toEqual(["draw", "modify"]);
    expect(toolbarsOnEdge(d, "top")).toEqual(["draw", "modify"]);
  });

  it("⚠ turning the LAST toolbar off turns the master off, so TOOLBAR 1 means something again", () => {
    const st = useSettingsStore.getState();
    st.setDrafting({ toolbarShown: { ...st.drafting.toolbarShown, model: true } });
    expect(useSettingsStore.getState().drafting.showToolbars).toBe(true);
    st.setDrafting({ toolbarShown: { ...useSettingsStore.getState().drafting.toolbarShown, model: false } });
    expect(useSettingsStore.getState().drafting.showToolbars).toBe(false);
  });

  it("⛔ turning ONE toolbar on from any door turns the master switch on too — and only that one shows", () => {
    const st = useSettingsStore.getState();
    st.setDrafting({ toolbarShown: { ...st.drafting.toolbarShown, annotate: true } });
    const d = useSettingsStore.getState().drafting;
    expect(d.showToolbars).toBe(true);
    expect(TOOLBAR_IDS.filter((id) => toolbarVisible(d, id))).toEqual(["annotate"]);
  });

  it("⚠ several on one edge stack in the tabs' order; another edge holds its own", () => {
    const st = useSettingsStore.getState();
    st.setDrafting({
      showToolbars: true,
      toolbarShown: {
        ...st.drafting.toolbarShown,
        draw: true,
        modify: true,
        annotate: true,
        structure: true,
        model: true,
      },
      toolbarDock: {
        ...st.drafting.toolbarDock,
        draw: "top",
        modify: "left",
        annotate: "top",
        structure: "bottom",
        model: "left",
      },
    });
    const d = useSettingsStore.getState().drafting;
    expect(toolbarsOnEdge(d, "top")).toEqual(["draw", "annotate"]);
    expect(toolbarsOnEdge(d, "left")).toEqual(["modify", "model"]);
    expect(toolbarsOnEdge(d, "bottom")).toEqual(["structure"]);
    expect(toolbarsOnEdge(d, "right")).toEqual([]);
  });
});
