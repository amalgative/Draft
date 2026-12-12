import { describe, expect, it } from "vitest";
import { registry } from "../commands/registry";
import { VISIBLE_PANELS } from "../commands/panels";
import { DRAFTING_TOGGLES } from "../commands/settings/toggleCommands";
import { NO_PANEL_LEVEL_MENU, PANEL_LEVEL_MENU } from "./panels/panelLevelMenu";
import { DOCUMENT_TAB_MENU } from "./documentTabMenu";
import { STATUS_WIDGET_MENU } from "./statusWidgetMenu";

/**
 * The three right-click TABLES, after the ruling that *right-click should be
 * panel-specific* was finished on the document tabs and the status bar.
 *
 * ⚠⚠ **`panelMenu.test.ts`'s sweep cannot see any of this, and that is why this
 * file exists.** That sweep matches `commandItem(session, "some.id")` in source
 * — the literal call. These menus are built from TABLES, so their ids never
 * appear at a call site and the old sweep walked straight past them. It is the
 * codebase's own rule turned on itself: *anchor a source sweep on the CALL, not
 * the name* — and a refactor that moves ids off the call site silently narrows
 * what the sweep covers, without any test going red.
 */

const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});
const find = (re: RegExp): string => {
  const hit = Object.entries(SOURCES).find(([p]) => re.test(p));
  if (!hit) throw new Error(`no source matched ${re}`);
  return hit[1];
};

/** Every command id any of the three tables names. */
const allIds = (): string[] => [
  ...Object.values(PANEL_LEVEL_MENU).flatMap((entries) => entries.map((e) => e.id)),
  ...DOCUMENT_TAB_MENU.map((e) => e.id),
  ...Object.values(STATUS_WIDGET_MENU).flatMap((w) => [w.toggle, ...(w.extras ?? [])]),
];

describe("the right-click tables name real commands", () => {
  it("every id in every table resolves", () => {
    const dead = allIds().filter((id) => !registry.get(id));
    expect(dead, "a menu row that resolves to nothing renders DISABLED — visibly broken rather than loudly broken").toEqual([]);
  });

  it("⚠ the check can actually fail — a bogus id is detected", () => {
    // POSITIVE CONTROL. Without it, a `registry` that resolved everything (or a
    // table that had become empty) would pass the test above by checking nothing.
    expect(registry.get("file.thisDoesNotExist")).toBeFalsy();
    expect(allIds().length, "the tables are empty, so the sweep above proved nothing").toBeGreaterThan(15);
  });
});

describe("every §11.4 panel's tab answers, or says why not", () => {
  it("is wired or excused IN WRITING", () => {
    const unexplained = VISIBLE_PANELS.filter(
      (p) => !PANEL_LEVEL_MENU[p.id] && !NO_PANEL_LEVEL_MENU[p.id],
    ).map((p) => p.id);
    expect(
      unexplained,
      "a panel whose TAB answers a right-click with nothing, and no reason recorded",
    ).toEqual([]);
  });

  it("⚠ no panel is BOTH wired and excused", () => {
    // The excuse list is the half that stops this becoming a table somebody
    // trims to make the test pass — so an entry in both is a contradiction, and
    // whichever a reader trusts, the other is a lie.
    const both = Object.keys(NO_PANEL_LEVEL_MENU).filter((id) => PANEL_LEVEL_MENU[id]);
    expect(both).toEqual([]);
  });

  it("⚠ the sweep sees a real panel list", () => {
    // POSITIVE CONTROL, for `panelMenu.test.ts`'s own lesson: its panel loop
    // once matched zero files and passed.
    expect(VISIBLE_PANELS.length).toBeGreaterThan(5);
    expect(VISIBLE_PANELS.map((p) => p.id)).toContain("properties");
  });
});

describe("the status bar answers per WIDGET", () => {
  it("every widget's toggle is a real drafting toggle, not just a command", () => {
    // ⚠ `registry.get` is not enough: the ticked row reads its state through
    // `DRAFTING_TOGGLES`, so an id that is a command but NOT a toggle would
    // render a row whose tick never moves.
    const ids = new Set(DRAFTING_TOGGLES.map((t) => t.id));
    const notToggles = Object.values(STATUS_WIDGET_MENU)
      .map((w) => w.toggle)
      .filter((id) => !ids.has(id));
    expect(notToggles).toEqual([]);
  });

  it("⚠⚠ every widget the bar OPENS a menu for has a table entry, and vice versa", () => {
    // ⚠ Anchored on the CALL — `openWidget("SNAP")` — not on the label text,
    // which also appears in the button and in tooltips. Both directions,
    // because a guard scoped to one is scoped to the wrong thing: a new Toggle
    // with no entry pops an EMPTY menu, and an entry no widget uses is dead
    // weight that reads as covered.
    // ⛔ fix/125: the toggles became ENTRIES built by one helper, `chip(label, …)`,
    //   which opens `openWidget(label)` for every chip — so the labels are read from
    //   the `chip("…")` calls, and the helper is held to passing its label through.
    //   (Re-aimed, not loosened: the old anchor, `openWidget("SNAP")`, no longer
    //   exists as a literal, and a guard blind to the new call form reads as zero.)
    const bar = find(/StatusBar\.tsx$/);
    expect(bar, "the chip helper opens its own label's widget menu").toMatch(/onContextMenu=\{\{?openWidget\(label\)\}/);
    const opened = new Set([...bar.matchAll(/(?:openWidget|chip)\(\s*"([A-Z0-9]+)"/g)].map((m) => m[1]));
    expect(opened.size, "the sweep found no widget menus at all").toBeGreaterThan(5);

    const inTable = new Set(Object.keys(STATUS_WIDGET_MENU));
    expect([...opened].filter((l) => !inTable.has(l)), "widgets that would pop an EMPTY menu").toEqual([]);
    expect([...inTable].filter((l) => !opened.has(l)), "table entries no widget opens").toEqual([]);
  });

  it("⚠ the widget menu STOPS the event reaching the bar's background", () => {
    // Proved by driving on 2026-08-20: with `stopPropagation` removed,
    // right-clicking OSNAP showed the CHROME menu instead of the OSNAP one —
    // the widget menu was built and immediately replaced.
    const bar = find(/StatusBar\.tsx$/);
    const handler = bar.slice(bar.indexOf("const openWidget"), bar.indexOf("const openWidget") + 400);
    expect(handler, "without this every widget menu is replaced by the chrome menu").toContain(
      "stopPropagation",
    );
  });
});

describe("the document tab menu", () => {
  it("offers the way OUT of the close guard", () => {
    // ⚠ `closeGuard` REFUSES a dirty tab's ✕ and names CLOSE as the deliberate
    // gesture that asks first. A tab menu without it would leave the refusal
    // with no answer on the very surface the refusal appears on.
    expect(DOCUMENT_TAB_MENU.map((e) => e.id)).toContain("file.close");
  });

  it("⚠ closing rows are SEPARATED from the saving rows", () => {
    // The rows above keep work and the rows below can lose it. A menu where
    // "Save As…" sits flush against "Close All" is one slip — the reasoning
    // `SpaceTabs` records for putting a separator above its own Delete.
    const ids = DOCUMENT_TAB_MENU.map((e) => e.id);
    const close = DOCUMENT_TAB_MENU.find((e) => e.id === "file.close");
    expect(close?.separatorBefore, "nothing divides saving from closing").toBe(true);
    expect(ids.indexOf("file.save")).toBeLessThan(ids.indexOf("file.close"));
  });
});

describe("the tab menu is wired through dockview's own API", () => {
  it("⚠⚠ returns [] so dockview shows NOTHING and Draft renders its own menu", () => {
    // Two menu widgets in one app is what this avoids. ⚠ Anchored on the option
    // dockview actually reads: `getTabContextMenuItems` is what `tab.ts` calls,
    // and returning a non-empty array would pop dockview's `dv-context-menu`
    // beside Draft's own.
    const app = find(/App\.tsx$/);
    // ⚠⚠ Anchored on the JSX PROP, not the word. The first mention of
    // `getTabContextMenuItems` in this file is inside a comment explaining the
    // choice — and that is what this assertion matched on its first run, which
    // is precisely the trap the codebase already names: anchor a sweep on the
    // CALL. A comment cannot render a menu.
    const at = app.indexOf("getTabContextMenuItems={");
    expect(at, "the option dockview reads is not passed at all").toBeGreaterThan(-1);
    const body = app.slice(at, at + 700);
    expect(body, "dockview would render its own popup as well").toContain("return [];");
    expect(body, "the document/panel split is what makes it panel-specific").toContain("documentId");
  });
});
