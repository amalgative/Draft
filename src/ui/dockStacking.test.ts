import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⛔ **Nothing in the dock paints over a menu, dropdown or popup** (drive of 2026-10-19).
 *
 * The Sheet panel's Add… menu was crossed by a 3 px grey line where the Sheet panel met the
 * Properties pane. It was reported as the dock's SPLITTER drawn over the dropdown. Reproduced in
 * WebKitGTK — the engine Draft ships on — with the real `dockview.css`, the real `tokens.css` and
 * the real `Select`, it was TWO things, and this file pins both:
 *
 * 1. **The line itself was the panel's GTK OVERLAY SCROLLBAR.** WebKitGTK paints overlay
 *    scrollbars in a pass after the page, so they land on top of everything — the menu is
 *    portalled to `<body>` at 10200 and was still crossed. Seven remedies were tried in the
 *    engine and none moved it: `isolation: isolate` on the dock, and on every `.dv-view`;
 *    `position: relative; z-index: 0` on the dock; `contain: paint`; `will-change: transform`
 *    and `translateZ(0)` on the menu; `z-index: 0` on every view. What does: a STYLED scrollbar
 *    (`::-webkit-scrollbar`), which is not an overlay, takes its pixels of layout, and is
 *    painted in stacking order. So `tokens.css` styles every scrollbar, from the theme's tokens.
 * 2. **The splitter WAS a hazard, for a different surface.** dockview stacks its sashes at 99,
 *    its floating groups at 999 and its drop overlay at 9999, and nothing round the dock made a
 *    stacking context — so those numbers competed in the ROOT with the app's own. The menu bar
 *    is 50 and holds its menus, so a menu dropped over a splitter lost the pointer to it
 *    (`elementFromPoint` answered `dv-sash` inside an open menu). `.dockroot` now isolates.
 *
 * ⚠ jsdom lays nothing out, paints nothing and resolves no `var()`, so this reads the stylesheets
 * and resolves the stack itself, as `eulaSaveChooserStacking.test.ts` does. It cannot see the
 * overlay-scrollbar pass at all — that half is a rule whose ABSENCE was measured to fail, so the
 * test asserts the rule.
 */

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule as `[selector, body]`, comments stripped, in file order. */
function rules(rawCss: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of stripComments(rawCss).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out.push([(m[1] ?? "").trim().replace(/\s+/g, " "), m[2] ?? ""]);
  }
  return out;
}

const decl = (body: string, prop: string): string | undefined =>
  new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+?)\\s*(?:;|$)`).exec(body)?.[1];

/** A z-index as a number: a literal, or `var(--x, n)` / `calc(var(--x) - k)` with dockview's 999 default. */
function zNumber(raw: string, sheets: readonly string[]): number {
  const lookup = (name: string): number | undefined => {
    let found: string | undefined;
    for (const s of sheets) {
      for (const [sel, body] of rules(s)) {
        const v = decl(body, name);
        if (v !== undefined && /^-?\d+$/.test(v) && (sel === ":root" || sel.startsWith(".dock"))) found = v;
      }
    }
    return found === undefined ? undefined : Number(found);
  };
  const v = /var\(\s*(--[\w-]+)\s*(?:,\s*(-?\d+)\s*)?\)/.exec(raw);
  if (!v) return Number(raw);
  const base = lookup(v[1]!) ?? Number(v[2]);
  const minus = /-\s*(\d+)\s*\)\s*$/.exec(raw);
  return raw.startsWith("calc(") && minus ? base - Number(minus[1]) : base;
}

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8") as string;
const TOKENS = read("../theme/tokens.css");
const DOCKVIEW = read("../../node_modules/dockview-react/dist/styles/dockview.css");
const SHEETS = [DOCKVIEW, TOKENS] as const;

const zOf = (selector: string): number => {
  const rule = rules(TOKENS).find(([sel, body]) => sel === selector && decl(body, "z-index") !== undefined);
  expect(rule, `${selector} no longer declares a z-index in tokens.css`).toBeDefined();
  return zNumber(decl(rule![1], "z-index")!, SHEETS);
};

/** Every z-index dockview's stylesheet gives something INSIDE the dock. */
const dockInternalZ = (): { selector: string; z: number }[] =>
  rules(DOCKVIEW)
    .filter(([sel, body]) => /(^|[\s,>])\.dv-/.test(sel) && decl(body, "z-index") !== undefined)
    .map(([selector, body]) => ({ selector, z: zNumber(decl(body, "z-index")!, SHEETS) }));

/**
 * What the dock paints at in the ROOT stacking context: 0 when `.dockroot` makes its own
 * context, else — with nothing round it making one — as high as its highest internal z-index.
 */
function dockRootZ(tokens: string): number {
  const isolates = rules(tokens).some(([sel, body]) => sel === ".dockroot" && decl(body, "isolation") === "isolate");
  return isolates ? 0 : Math.max(...dockInternalZ().map((d) => d.z));
}

/**
 * The app's own surfaces that open OVER the dock, with the z-index each competes at in the root:
 * a menu inside the menu bar competes at the BAR's. ⚠ The portalled ones (`Select`, `SizeSelect`,
 * `ColorField`, `Tooltip`) are what every dropdown in a docked panel opens as — none renders an
 * in-place list a docked panel's own overflow could clip.
 */
const OVER_THE_DOCK: { what: string; selector: string }[] = [
  { what: "the menu bar's menus (`.menu-dropdown` and `.menu-submenu` sit inside it)", selector: ".menubar" },
  { what: "every Select / SizeSelect list, portalled to <body>", selector: ".uisel-popup" },
  { what: "the colour picker, portalled", selector: ".colorfield-pop" },
  { what: "tooltips, portalled", selector: ".tooltip" },
  { what: "the ribbon's flyout", selector: ".ribbon-flyout" },
  { what: "the properties bar's flyout", selector: ".propbar.propbar-flyout" },
  { what: "the tool hint", selector: ".tool-hint" },
  { what: "modal dialogs", selector: ".modal-backdrop" },
  { what: "the file chooser", selector: ".filedlg-backdrop" },
];

describe("⛔ the dock's z-indexes stay inside the dock", () => {
  it("⚠ the reader finds rules, skips comments, and resolves dockview's var()/calc() forms", () => {
    const [[sel, body]] = rules(".a { /* z-index: 1 */ z-index: 2; }") as [[string, string]];
    expect([sel, decl(body, "z-index")]).toEqual([".a", "2"]);
    expect(zNumber("var(--dv-overlay-z-index, 999)", [":root { }"])).toBe(999);
    expect(zNumber("calc(var(--dv-overlay-z-index) - 2)", [".dockroot { --dv-overlay-z-index: 999; }"])).toBe(997);
  });

  it("⚠ the control: dockview's own sheet stacks things inside the dock ABOVE the menu bar", () => {
    // Without this the isolation below protects against nothing; with it, the hazard is real.
    const sash = dockInternalZ().find((d) => /\.dv-sash$/.test(d.selector));
    expect(sash, "dockview's sash no longer declares a z-index").toBeDefined();
    expect(sash!.z, "the splitter").toBeGreaterThan(zOf(".menubar"));
    expect(Math.max(...dockInternalZ().map((d) => d.z))).toBeGreaterThanOrEqual(9999);
  });

  it("⛔ `.dockroot` makes its own stacking context", () => {
    expect(dockRootZ(TOKENS), "`.dockroot` lost `isolation: isolate`: dockview's 99/999/9999 compete with the app's menus again").toBe(0);
  });

  for (const { what, selector } of OVER_THE_DOCK) {
    it(`⛔ ${what} (${selector}) is above everything in the dock`, () => {
      const dock = dockRootZ(TOKENS);
      expect(
        zOf(selector),
        `${selector} resolves to ${zOf(selector)} and the dock paints at ${dock} in the root`,
      ).toBeGreaterThan(dock);
    });
  }
});

describe("⛔ scrollbars are painted in order, not as GTK overlays over every menu", () => {
  it("a GLOBAL `::-webkit-scrollbar` gives every scrollbar a size of its own", () => {
    const bar = rules(TOKENS).find(([sel]) => sel === "::-webkit-scrollbar");
    expect(bar, "tokens.css no longer styles `::-webkit-scrollbar`: a panel's overlay scrollbar paints over open menus again").toBeDefined();
    for (const p of ["width", "height"]) {
      const v = decl(bar![1], p);
      expect(v, `\`::-webkit-scrollbar\` has no ${p} — a zero-size bar is no bar, and the engine's overlay returns`).toMatch(/^\d+px$/);
      expect(Number.parseInt(v!, 10)).toBeGreaterThan(0);
    }
  });

  it("the thumb is drawn from the theme's tokens, so it follows light and dark", () => {
    const thumb = rules(TOKENS).find(([sel]) => sel === "::-webkit-scrollbar-thumb");
    expect(thumb, "no `::-webkit-scrollbar-thumb` rule: a styled bar with no thumb cannot be dragged or seen").toBeDefined();
    expect(decl(thumb![1], "background-color"), "the thumb's colour is not drawn from a theme token").toMatch(/var\(--[\w-]+\)/);
    expect(decl(thumb![1], "background-color")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
