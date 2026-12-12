import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { SETTINGS_TREE, type FieldWidth, type SettingRow, type SettingSub } from "./settingsSchema";
import { tIn } from "../../i18n/t";
import { LANGUAGES } from "../../i18n/locales";
import type { StringKey } from "../../i18n/catalog";

/**
 * ⛔⛔ **ONE FIELD WIDTH PER SETTINGS SECTION** (fix/106, the owner's requests of
 * 2026-10-30): within a section every number field, text field and dropdown is
 * one width, wide enough for the longest option in every language.
 *
 * In a `.frow` a field SHRANK against its hint, so one page drew five fields at
 * five widths (measured on :98: 120, 120, 123, 116, 110 px). A sub now names
 * its width (`fieldWidth`) and its section carries `.settings-w-<width>`.
 *
 * ⚠ **Per section, not one for the window**: the longest option anywhere is a
 * language's own name, and its width would double every number field.
 *
 * ⚠ jsdom has no layout, so the CSS is pinned as TEXT and an option's fit as a
 * character budget per width. Measured in WebKitGTK on :98 (fix/106's drive):
 * the panel's text runs at about 6 px a character — *Português (Brasil) —
 * versão preliminar* (38) drew 223 px whole in a 320 px field, *Cercle avec une
 * croix* (21) and *Ombreggiato con spigoli* (23) whole in 220 px — and a field
 * keeps about 40 px for its padding and caret. The budgets sit under that:
 * 16, 24 and 40 characters for 160, 220 and 320 px.
 */

/** What a field shows, so is a FIELD: number, text, and a dropdown (not the segmented rows). */
const isField = (r: SettingRow) =>
  r.control.kind === "number" ||
  r.control.kind === "text" ||
  (r.control.kind === "choice" && r.control.segmented !== true);

const subs: SettingSub[] = SETTINGS_TREE.flatMap((g) => g.subs);

/** The longest option a dropdown can show, in any language. */
function longestOption(r: SettingRow): string {
  if (r.control.kind !== "choice") return "";
  const c = r.control as { options: readonly string[]; optionKeys?: readonly StringKey[]; labels?: readonly string[] };
  let best = "";
  for (const L of LANGUAGES) {
    c.options.forEach((o, i) => {
      const label = c.optionKeys?.[i] ? tIn(L.tag, c.optionKeys[i]!) : (c.labels?.[i] ?? o);
      if ([...label].length > [...best].length) best = label;
    });
  }
  return best;
}

/** Characters each width shows whole — measured in WebKitGTK at the panel's 13px. */
const BUDGET: Record<FieldWidth, number> = { m: 16, l: 24, xl: 40 };
const PX: Record<FieldWidth, number> = { m: 160, l: 220, xl: 320 };

const css = (readFileSync("src/theme/tokens.css", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");

describe("⛔ every settings section with a field names ONE width for all of them", () => {
  it("⚠ the walk finds fields at all — and toggles are not counted as fields", () => {
    const fields = subs.flatMap((s) => s.rows).filter(isField);
    expect(fields.length).toBeGreaterThan(30);
    expect(subs.flatMap((s) => s.rows).some((r) => r.control.kind === "toggle" && isField(r))).toBe(false);
  });

  it("⛔ every sub that has a field declares its width", () => {
    const missing = subs.filter((s) => s.rows.some(isField) && !s.fieldWidth).map((s) => s.sub);
    expect(missing, "a section whose fields would each take their own width").toEqual([]);
  });

  it("⛔ each section's longest option, in every language, fits its width", () => {
    const over: string[] = [];
    for (const s of subs) {
      if (!s.fieldWidth) continue;
      for (const r of s.rows.filter(isField)) {
        const long = longestOption(r);
        if ([...long].length > BUDGET[s.fieldWidth]) over.push(`${s.sub} ${r.key}: "${long}" in ${s.fieldWidth}`);
      }
    }
    expect(over).toEqual([]);
  });

  it("⚠ and no section is wider than it needs: one step down would clip something there", () => {
    const steps: FieldWidth[] = ["m", "l", "xl"];
    const loose: string[] = [];
    for (const s of subs) {
      if (!s.fieldWidth || s.fieldWidth === "m") continue;
      const down = steps[steps.indexOf(s.fieldWidth) - 1]!;
      const fields = s.rows.filter(isField);
      const longest = Math.max(...fields.map((r) => [...longestOption(r)].length));
      // ⚠ A section of free TEXT (paths, a URL, a font stack) is wide for what is typed there, not for an option.
      const hasText = fields.some((r) => r.control.kind === "text");
      if (longest <= BUDGET[down] && !hasText) loose.push(`${s.sub} could be ${down}`);
    }
    expect(loose).toEqual([]);
  });

  it("⛔ each width class fixes number, text and dropdown fields at one width, none shrinking", () => {
    for (const w of ["m", "l", "xl"] as const) {
      const sel = `.settings-w-${w} .frow input[type="number"],\n.settings-w-${w} .frow input[type="text"],\n.settings-w-${w} .frow .uisel {`;
      const at = css.indexOf(sel);
      expect(at, `no rule for .settings-w-${w}`).toBeGreaterThanOrEqual(0);
      const rule = css.slice(at, css.indexOf("}", at));
      expect(/flex:\s*0 0 (\d+)px/.exec(rule)?.[1], `.settings-w-${w} may shrink`).toBe(String(PX[w]));
      expect(/[^-]width:\s*(\d+)px/.exec(rule)?.[1]).toBe(String(PX[w]));
    }
  });

  it("⚠ the panel puts the class on the section — the markup, read as source", () => {
    const panel = readFileSync("src/ui/SettingsPanel.tsx", "utf8") as string;
    expect(panel).toContain("className={subDef.fieldWidth ? `settings-w-${subDef.fieldWidth}` : undefined}");
  });
});
