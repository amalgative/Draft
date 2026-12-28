import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "../i18n/catalog";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { ACTIVITY_PANELS } from "../commands/panels";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { COMMAND_GROUPS } from "../commands/groups";
import { groupKey } from "./ribbonCustom";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { menuBar, labelOf, type MenuItem } from "./menu";
import {
  categoryTitle,
  commandGroupTitle,
  commandGroupTitleKey,
  menuTitle,
  menuTitleHasKey,
  panelLabel,
  panelLabelKey,
} from "./shellText";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE THIRD TIME THIS CATEGORY HAS BEEN FOUND, and the reason it keeps
 * being found is structural rather than careless.**
 *
 * Every ratchet built so far is scoped to a CONTAINER — a settings group, a
 * command prefix, a command file — so each can only ever see what its container
 * owns. These strings are owned by nothing: the menu bar, the activity panels,
 * the ribbon tabs, the startup banner, and the idle `Command: ` prompt.
 *
 * > **A fully migrated app by those ratchets would still have BOOTED IN
 * > ENGLISH.**
 *
 * ⚠ It was found by asking *what does this file RENDER?* across `src/ui/`, which
 * is the same question that found the settings panel's chrome and the group's
 * own tabs. That question, not a guard, is what has found all three.
 */
describe("⚠⚠ the app shell — strings owned by no group and no command", () => {
  it("every activity panel has a label key", () => {
    const missing = ACTIVITY_PANELS.filter((p) => !(panelLabelKey(p.id) in CATALOG)).map(
      (p) => p.id,
    );
    expect(missing, "these panels render an inline English label").toEqual([]);
  });

  /**
   * ⚠⚠ **The other direction, which is what makes a DERIVED key safe.**
   *
   * `panel.<id>.label` is built rather than written, so `i18n.test.ts`'s
   * orphan check cannot see it and the prefix has to be declared there. A
   * declared prefix normally means those keys stop being checked at all — the
   * exact failure that guard was rewritten to avoid. It does not here, because
   * `ACTIVITY_PANELS` is enumerable and this is exact.
   *
   * ⚠ Same bargain as `cmd.<id>.title`. **If this test is deleted, the
   * `panel.` exemption over there becomes a hole.**
   */
  it("⚠⚠ and every panel.* key names a panel that EXISTS", () => {
    const ids = new Set(ACTIVITY_PANELS.map((p) => p.id));
    const strays = Object.keys(CATALOG)
      .filter((k) => k.startsWith("panel."))
      // ⚠⚠ WIDENED 2026-08-27 for `panel.<id>.purpose`, the ActivityBar's
      // tooltip. Widening a strip is the edit that silently turns this into a
      // guard that passes on anything — so it is re-proven below with a key
      // naming no panel, in BOTH suffixes.
      .map((k) => k.replace(/^panel\.|\.(label|purpose)$/g, ""))
      .filter((id) => !ids.has(id));
    expect(strays, "these label keys name no registered panel").toEqual([]);
  });

  it("every ribbon tab / command menu category has a key, and vice versa", () => {
    const missing = COMMAND_CATEGORIES.filter((c) => !(`category.${c}` in CATALOG));
    expect(missing, "these categories render inline").toEqual([]);
    const known = new Set<string>(COMMAND_CATEGORIES);
    const strays = Object.keys(CATALOG)
      .filter((k) => k.startsWith("category."))
      .map((k) => k.slice("category.".length))
      .filter((c) => !known.has(c));
    expect(strays, "these category keys name nothing").toEqual([]);
  });

  it("⚠ every menu the bar actually renders has a key", () => {
    // Drawn from `menuBar()` rather than from a list here, so a menu added
    // later is covered without anybody remembering this test exists.
    const titles = menuBar().map((m) => m.title);
    expect(titles.length, "menuBar() returned nothing — the check is vacuous").toBeGreaterThan(3);
    expect(titles.filter((x) => !menuTitleHasKey(x))).toEqual([]);
  });
});

describe("⚠⚠ the identity twin is never translated", () => {
  /**
   * ⚠⚠ **A PERSISTED identity is the worst of the three, and the ribbon tab is
   * one.** `hiddenRibbon` stores `groupKey(tab, …)` strings written on an
   * earlier run. Translating the tab in place would not merely mislabel it —
   * every panel a drafter had hidden would come back the moment they changed
   * language, and hiding one again would write an entry the other language
   * could not see.
   */
  it("COMMAND_CATEGORIES stay canonical — they are persisted inside groupKey", () => {
    setLanguageSource(() => "fr-FR");
    expect([...COMMAND_CATEGORIES]).toEqual([
      "Draw",
      "Modify",
      "Annotate",
      "Structure",
      "Model",
      "Surfaces",
      "Parametric",
      "Output",
      "Visualize",
      "CAM",
      "BIM",
    ]);
    // …while the DISPLAY follows the language.
    expect(categoryTitle("Draw")).toBe("Dessiner");
  });

  it("a menu's title stays canonical — it is MenuBar's open-state key", () => {
    setLanguageSource(() => "fr-FR");
    const titles = menuBar().map((m) => m.title);
    expect(titles).toContain("File");
    expect(menuTitle("File")).toBe("Fichier");
  });

  it("a panel's id stays canonical — it is what settings store", () => {
    setLanguageSource(() => "fr-FR");
    const properties = ACTIVITY_PANELS.find((p) => p.id === "properties")!;
    expect(properties.id).toBe("properties");
    expect(panelLabel(properties)).toBe("Propriétés");
  });
});

/**
 * ⚠⚠ **THE MOUNT-TIME FREEZE — the `SETTINGS_TREE` defect in a new costume.**
 *
 * `MenuBar` holds the tree in `useState(() => menuBar())` and rebuilds it only
 * on `layout:changed`. So a `t(...)` called while BUILDING an item is frozen for
 * the life of the mount and the language toggle silently does nothing. It is not
 * module load this time; it is a component cache, which reads as perfectly
 * ordinary React.
 *
 * The tree therefore stays canonical and carries `labelKey`, which `labelOf`
 * resolves on every render.
 */
describe("⚠⚠ a cached menu tree still follows the language", () => {
  const panelItem = () => {
    const window = menuBar().find((m) => m.title === "Window")!;
    return window.items.find((i) => i.command === "panel.properties")!;
  };

  it("the built item holds a KEY, not a resolved string", () => {
    // ⚠ The load-bearing assertion. If a future edit calls `t(...)` while
    // building, this goes green-to-red — which is the only warning anyone gets,
    // because the app looks correct until the language is switched at runtime.
    setLanguageSource(() => "fr-FR");
    const built = panelItem();
    expect(built.labelKey).toBe("panel.properties.label");
    expect(built.label, "the canonical fallback must stay English").toBe("Properties");
  });

  it("⚠ and the same cached item renders differently after the language changes", () => {
    // Built ONCE, read TWICE — which is exactly what the mount-time cache does.
    resetLanguageSource();
    const built = panelItem();
    expect(labelOf(built)).toBe("Properties");
    setLanguageSource(() => "fr-FR");
    expect(labelOf(built)).toBe("Propriétés");
  });
});

/**
 * ⚠⚠ **THE FOURTH BLIND SPOT, and it arrived in the shape this file predicted.**
 *
 * The block at the top of this file says every ratchet is scoped to a CONTAINER
 * and can only see what its container owns. The guards above are scoped to a
 * different thing and have the same limit: **they read LIVE OBJECTS.**
 * `ACTIVITY_PANELS` against the catalogue, `COMMAND_CATEGORIES` against the
 * catalogue — both ways, exact, and green throughout while:
 *
 * - `App.tsx` built its default layout with `title: "Layers"` written out as a
 *   literal, so the dock TAB — the one place a drafter reads a panel's name as
 *   text — was English in a French app. **The catalogue was complete and the
 *   gap was in the READER.**
 * - `COMMAND_GROUPS`' 25 titles were drawn under every ribbon panel and above
 *   every menu section, owned by no group, no prefix and no file.
 *
 * ⚠ Found the same way as the other three: by looking at what the app RENDERS
 * — here by starting it in French and reading the screen. Not by a guard.
 *
 * ⚠⚠ **So what can THESE not see?** The two below are still live-object checks
 * and still cannot see JSX. `noInlinePanelTitle` is the source-level half, and
 * it is deliberately narrow: it reads `App.tsx` only, and only `title:` on an
 * `addPanel` argument. **A panel title set anywhere else — a new shell file, a
 * `setTitle` call with a literal — is invisible to it.**
 */
describe("⚠⚠ the ribbon panel captions and menu section headings", () => {
  const everyGroup = () =>
    COMMAND_CATEGORIES.flatMap((c) => COMMAND_GROUPS[c].map((g) => ({ category: c, ...g })));

  it("the check covers something, so none of this passes vacuously", () => {
    expect(everyGroup().length).toBeGreaterThan(20);
  });

  it("every command group's title has a key", () => {
    const missing = everyGroup()
      .filter((g) => !(commandGroupTitleKey(g.category, g.title) in CATALOG))
      .map((g) => `${g.category}/${g.title}`);
    expect(missing, "these render an inline English caption").toEqual([]);
  });

  /** ⚠ The other direction, exact because `COMMAND_GROUPS` is enumerable. */
  it("⚠⚠ and every group.* key names a group that EXISTS", () => {
    const known = new Set(everyGroup().map((g) => commandGroupTitleKey(g.category, g.title)));
    const strays = Object.keys(CATALOG).filter((k) => k.startsWith("group.") && !known.has(k));
    expect(strays, "these caption keys name no command group").toEqual([]);
  });

  /**
   * ⚠⚠ The identity half. `hiddenRibbon` persists `groupKey(category, title)`,
   * so the title on the object must stay canonical in every language — see the
   * note on `COMMAND_CATEGORIES` above, which is the same hazard.
   */
  it("a group's title stays canonical — it is persisted inside groupKey", () => {
    setLanguageSource(() => "fr-FR");
    const lines = COMMAND_GROUPS.Draw.find((g) => g.commands.includes("draw.line"))!;
    expect(lines.title).toBe("Lines");
    expect(groupKey("Draw", lines.title)).toBe("Draw/Lines");
    // …while the DISPLAY follows the language.
    expect(commandGroupTitle("Draw", lines.title)).toBe("Lignes");
  });
});

/**
 * ⚠⚠ **A SOURCE-level guard, because the live-object ones could not fail here.**
 *
 * The defect was `title: "Layers"` in `buildDefaultLayout` — a string that no
 * enumerable object holds, so nothing above could reach it. This reads the file
 * instead, which is the only instrument that can see a literal in JSX-adjacent
 * code.
 *
 * ⚠ **What it cannot see, written down beside it as the house rule asks:**
 * only `src/ui/App.tsx`, and only the `title:` property. A dock title set by a
 * later `setTitle("…")`, or an `addPanel` in a file added next month, passes
 * this test while being exactly the same defect.
 */
describe("⚠ the dock tab titles are derived, not written", () => {
  it("App.tsx passes no literal string as a panel title", () => {
    const src = readFileSync(new URL("./App.tsx", import.meta.url), "utf8") as string;
    const offenders = src
      .split("\n")
      .filter((l) => /^\s*title:\s*"/.test(l))
      .map((l) => l.trim());
    expect(
      offenders,
      "a dock tab built from a literal is English in every language",
    ).toEqual([]);
  });
});

const stripSrcComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const walkUi = (dir: URL = new URL("./", import.meta.url)): { name: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walkUi(new URL(`${e.name}/`, dir))
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ name: e.name, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

/**
 * ⚠⚠ **THE SHADOWING GUARD MOVED to `src/i18n/noShadowedT.test.ts`.**
 *
 * It lived here, scoped to `src/ui/`, and that scope let a real one through the
 * same day: `filletCommands.ts` bound a `Point` named `t` in a destructuring
 * loop — a shape this version had no pattern for, in a directory it did not
 * walk. **A guard scoped to one directory has decided where the next mistake
 * will be.**
 *
 * ⚠ Moved rather than copied. Two guards for one rule is how the snap-name
 * lists drifted.
 */
describe("⚠⚠ the raw category is never rendered", () => {
  /**
   * ⚠⚠ **And the DIRECT half, because the shadowing guard alone was not enough.**
   *
   * Proven by reverting only the fix — putting `aria-label={bar.category}` back
   * while leaving the parameter renamed — and watching the suite stay GREEN. The
   * shadowing check catches the CAUSE; this catches the DEFECT, and a future one
   * that arrives without the cause.
   *
   * ⚠ `.category` as a lookup (`COMMAND_GROUPS[bar.category]`) and as a React
   * `key` is IDENTITY and stays raw — only a rendered attribute is wrong.
   *
   * ⚠ **What it cannot see:** a category rendered as JSX text rather than an
   * attribute, and any of this in a file outside `src/ui/`.
   */
  it("⚠⚠ no rendered attribute reads a raw `.category`", () => {
    const offenders: string[] = [];
    for (const f of walkUi()) {
      for (const [i, line] of stripSrcComments(f.text).split("\n").entries()) {
        // ⚠ The first version of this flagged the CORRECT code:
        // `aria-label={categoryTitle(bar.category)}` matches "an attribute
        // containing .category" perfectly well. The value has to be looked at,
        // not just found — a guard that fires on its own fix is no guard.
        for (const m of line.matchAll(
          /(?:aria-label|title|placeholder)=\{([^}]*\.category\b[^}]*)\}?/g,
        )) {
          const exprWithoutStrings = m[1].replace(/"[^"]*"|'[^']*'/g, "");
          if (/\.\bcategory\b/.test(exprWithoutStrings) && !m[1].includes("categoryTitle")) {
            offenders.push(`${f.name}:${i + 1} ${line.trim()}`);
          }
        }
      }
    }
    expect(offenders, "these render an untranslated category — use categoryTitle()").toEqual([]);
  });
});

/**
 * ⚠⚠ **A MENU ITEM THAT CARRIES A LABEL MUST CARRY A KEY.**
 *
 * `labelOf` prefers `labelKey`, then the raw `label`, then `commandTitle(def)`.
 * So an English `label` override **shadows the keyed title** — and 48 of the
 * bar's 58 items had one while none passed a key. File, View, Window and Help
 * were English in every language; Edit and about ten others translated, because
 * they happened to pass no override.
 *
 * ⚠ That is the dock-tab failure at menu scale: the catalogue was complete and
 * the READER did not use it. Same shape, third surface.
 *
 * ⚠ The items keep their `label` as the canonical fallback, and their keys are
 * their OWN (`menuItem.*`) rather than `cmd.<id>.title`: a menu says *Close*
 * where the palette says *Close Drawing*, because the File menu supplies the
 * noun. That difference must survive translation, so the two cannot share a key.
 *
 * ⚠ **What this cannot see:** an item with NO label — it falls through to
 * `commandTitle`, which is keyed, so that is correct and not checked here.
 */
describe("⚠⚠ no menu item shadows a keyed title with an English literal", () => {
  const authored = () => {
    const out: { menu: string; label: string; hasKey: boolean }[] = [];
    const walk = (menu: string, items: readonly MenuItem[]): void => {
      for (const i of items) {
        if (i.label !== undefined) out.push({ menu, label: i.label, hasKey: i.labelKey !== undefined });
        if (i.children) walk(menu, i.children);
      }
    };
    for (const m of menuBar()) walk(m.title, m.items);
    return out;
  };

  it("covers something, so this cannot pass vacuously", () => {
    expect(authored().length).toBeGreaterThan(40);
  });

  it("every item with a label also has a labelKey", () => {
    const bare = authored()
      .filter((i) => !i.hasKey)
      .map((i) => `${i.menu} ▸ ${i.label}`);
    expect(bare, "these render English in every language — pass a menuItem.* key").toEqual([]);
  });
});
