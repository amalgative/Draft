import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { SETTINGS_TREE } from "./settingsSchema";
import { tIn } from "../../i18n/t";
import { LANGUAGES } from "../../i18n/locales";

/**
 * ⛔⛔ **EVERY SETTINGS TAB ON SCREEN, AND NOTHING SCROLLING SIDEWAYS** (fix/107,
 * seen in the app on 2026-10-30): Drawing's sub-tab strip ran past the pane —
 * "Recovery" cut off at the right — and the pane grew a horizontal scrollbar.
 *
 * Measured in WebKitGTK 2.54 against the app's own page, every page of every
 * category in eight languages (176 pages) at the default window, before the
 * fix: **64 scrolled sideways, for two causes.**
 *
 * 1. **The strip.** One unbreakable flex row. Drawing's seven tabs need 735px in
 *    English, 749 in French and 881 in German; the pane gives 654 (633 in
 *    French, whose longer category names widen the rail). Every Drawing page,
 *    every language. Remedy: the strip WRAPS (`flex-wrap: wrap`); a label never
 *    breaks inside itself (`white-space: nowrap` on `.subtab`).
 * 2. **The scrollbar's 10px.** The styled scrollbar takes layout width, and
 *    WebKitGTK does not lay a page out again when it APPEARS: from a short page
 *    to a tall one (Ortho & Polar → Object snap) the rows kept the 654px they
 *    had without it, in a 644px box — 10px of sideways scroll on Object snap in
 *    every language. Remedy: the settings pane's scrollbar place is permanent
 *    (`overflow-y: scroll`). Nine other CSS remedies were tried and measured to
 *    leave it; `tokens.css` lists them.
 *
 * After: 0 of 176 at 1280×800 and 0 of 176 at the 800×600 minimum window, the
 * strip on at most two lines.
 *
 * ⚠ jsdom has no layout, so the rules are pinned as TEXT and the fit as a
 * census over label lengths with a per-character width MEASURED in that run:
 * the widest seen was 9.0px a character (*Maus*, 64px with its 28 of padding);
 * long labels run nearer 7 (*Wiederherstellung*, 150px). 9 is the budget, so
 * the census errs wide.
 */

const css = (readFileSync("src/theme/tokens.css", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8") as string);

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
}

/** A `prop: <n>px` read out of a rule, so the census follows the stylesheet. */
function px(selector: string, prop: string): number {
  const m = new RegExp(`(?:^|[\\s;{])${prop}:\\s*(\\d+)px`).exec(rule(selector));
  expect(m, `${selector} has no ${prop} in px`).not.toBeNull();
  return Number(m![1]);
}

/** Horizontal padding of a `padding: <v>px <h>px` rule, both sides. */
function padX(selector: string): number {
  const m = /padding:\s*\d+px\s+(\d+)px/.exec(rule(selector));
  expect(m, `${selector} has no two-value padding`).not.toBeNull();
  return 2 * Number(m![1]);
}

/** Measured in WebKitGTK at the panel's 13px: the widest a label character drew. */
const PX_PER_CHAR = 9;
/** The styled scrollbar (`::-webkit-scrollbar { width: 10px }`), always reserved in the pane. */
const SCROLLBAR = 10;
const chars = (s: string) => [...s].length;

const groups = SETTINGS_TREE.filter((g) => g.subs.length > 1);
const label = (tag: (typeof LANGUAGES)[number]["tag"], key: Parameters<typeof tIn>[1] | undefined, fallback: string) =>
  key ? tIn(tag, key) : fallback;

/** The strip's width at a window `w` px wide, in language `tag`: the modal less the rail, the pane's padding and its scrollbar. */
function stripWidth(w: number, tag: (typeof LANGUAGES)[number]["tag"]): number {
  const modal = Math.min(px(".modal-wide", "width"), Math.floor((w * 92) / 100)) - 2; // max-width: 92vw, 1px border each side
  const longestGroup = Math.max(...SETTINGS_TREE.map((g) => chars(label(tag, g.groupKey, g.group))));
  // the rail: its own padding, a tab's padding and its 2px accent border, then the 1px rule on its right
  const rail = Math.max(px(".tabbar-v", "min-width"), 16 + padX(".tab") + 2 + longestGroup * PX_PER_CHAR) + 1;
  return modal - rail - 2 * 16 - SCROLLBAR;
}

/** A sub-tab's width: its label plus `.subtab`'s padding. */
const tabWidth = (text: string) => chars(text) * PX_PER_CHAR + padX(".subtab");

describe("⛔ the Settings sub-tab strip shows every tab without sideways scroll", () => {
  it("⛔ the strip wraps between tabs, and a tab's own label never breaks", () => {
    expect(rule(".subtabbar")).toMatch(/display:\s*flex;/);
    expect(rule(".subtabbar")).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule(".subtab")).toMatch(/white-space:\s*nowrap;/);
  });

  it("⛔ the settings pane always keeps its scrollbar's place, so the rows never sit 10px too wide", () => {
    expect(rule(".modal-body.settings-body")).toMatch(/overflow-y:\s*scroll;/);
    expect(px("::-webkit-scrollbar", "width"), "the census reserves this much").toBe(SCROLLBAR);
    // ⚠ never `overflow-x: hidden` there: it hides the bar and CLIPS the toggles at the right edge
    expect(rule(".modal-body.settings-body")).not.toMatch(/overflow-x/);
  });

  it("⚠ the panel puts the class on its pane — the markup, read as source", () => {
    const panel = readFileSync("src/ui/SettingsPanel.tsx", "utf8") as string;
    expect(panel).toContain('<div className="modal-body settings-body">');
    expect(panel).toContain('<nav className="subtabbar" role="tablist"');
  });

  it("⚠ the census reads a real window: the default and the minimum from tauri.conf.json", () => {
    const win = conf.app.windows[0];
    expect(win.width).toBeGreaterThan(win.minWidth);
    expect(win.minWidth).toBeGreaterThan(0);
  });

  it("⚠ wrapping is load-bearing: at the DEFAULT window some strip does not fit on one line", () => {
    const w = conf.app.windows[0].width as number;
    const over: string[] = [];
    for (const L of LANGUAGES) {
      for (const g of groups) {
        const row = g.subs.reduce((sum, s) => sum + tabWidth(label(L.tag, s.subKey, s.sub)) + 2, -2);
        if (row > stripWidth(w, L.tag)) over.push(`${L.tag} ${g.group}`);
      }
    }
    // Drawing's seven tabs, in English among others: the defect as it was seen.
    expect(over).toContain("en-US Drawing");
  });

  it("⛔ every tab, in every language, fits the strip alone at the MINIMUM window — so wrapping can always place it", () => {
    const w = conf.app.windows[0].minWidth as number;
    const over: string[] = [];
    for (const L of LANGUAGES) {
      const strip = stripWidth(w, L.tag);
      for (const g of groups) {
        for (const s of g.subs) {
          const text = label(L.tag, s.subKey, s.sub);
          if (tabWidth(text) > strip) over.push(`${L.tag} ${g.group} › "${text}" ${tabWidth(text)}px in ${strip}px`);
        }
      }
    }
    expect(over).toEqual([]);
  });

  it("⚠ and the census is not vacuous: it walks every multi-tab category in every language", () => {
    expect(groups.map((g) => g.group)).toEqual(
      expect.arrayContaining(["Drafting", "Drawing", "Interface", "Customize", "3D", "License"]),
    );
    expect(LANGUAGES.length).toBeGreaterThanOrEqual(8);
    // the narrowest strip it computes sits under the narrowest WebKitGTK measured (539px, French, 800×600)
    const narrowest = Math.min(...LANGUAGES.map((L) => stripWidth(conf.app.windows[0].minWidth, L.tag)));
    expect(narrowest).toBeLessThanOrEqual(539);
    expect(narrowest).toBeGreaterThan(300);
  });
});
