import { describe, expect, it } from "vitest";
import { SETTINGS_TREE, type SettingRow } from "../ui/settings/settingsSchema";
import { CATALOG, type StringKey } from "./catalog";

/**
 * ⚠⚠⚠ **A SETTINGS DROPDOWN NEVER SHOWS THE STORED TOKEN.**
 *
 * `SettingsPanel` renders a choice's options as
 * `optionKeys?.[i] ? t(…) : (labels?.[i] ?? pretty(value))`, and `pretty()` is
 * `value.replace(/-/g, " ")` with the first letter upper-cased. It is a fallback
 * that was quietly doing all the work: **seven of the nine choice controls had
 * neither `optionKeys` nor `labels`.**
 *
 * ## ⚠⚠ It was wrong in ENGLISH, which is why no i18n guard was ever going to find it
 *
 * `pretty()` expands hyphens and title-cases one letter. A camelCase token comes
 * through untouched, so the visual-style list read **`ShadedEdges`** and
 * **`Xray`**, and the ViewCube's home list read **`Sw`, `Se`, `Ne`, `Nw`** — while
 * `VISUAL_STYLE_LABELS` and `PRESET_LABELS`, two files away, said *"Shaded with
 * Edges"* and *"SW Isometric"*. **The display halves existed, with
 * `visualStyleLabel()` and `presetLabel()` beside them, and nothing in the
 * settings panel called either.**
 *
 * > That is the third time in one day: a correct display helper existed, was
 * > not convenient at the call site, and the identity table got rendered
 * > instead. See `unitIsNotRendered.test.ts` for the same story about units.
 *
 * ## ⛔ What this does NOT say
 *
 * **The stored VALUE is still the token and must stay one.** It is persisted in
 * `settings.json`, and the matching command parses it: `RIBBONDOCK` really does
 * take `Top`, and `parseVisualStyle` really does match `wireframe`. This guard
 * is about the word beside it, not the value under it — the same split
 * `snap.center.label` settled, where translating a label that was also a prompt
 * keyword made British offer *"Centre"* and then refuse `Center`.
 */

const rowsOf = (): SettingRow[] =>
  SETTINGS_TREE.flatMap((g) => g.subs.flatMap((sub) => sub.rows));

describe("⚠⚠ every settings dropdown NAMES its options", () => {
  it("⚠ the schema really is being walked", () => {
    const rows = rowsOf();
    expect(rows.length, "the walk found nothing").toBeGreaterThan(50);
    expect(
      rows.filter((r) => r.control.kind === "choice").length,
      "no choice controls found — the walk or the shape has changed",
    ).toBeGreaterThanOrEqual(9);
  });

  it("⚠⚠ no choice falls back to pretty(value) — a NEW one fails here", () => {
    const offenders = rowsOf()
      .filter((r) => r.control.kind === "choice")
      .filter((r) => {
        const c = r.control as { optionKeys?: readonly StringKey[]; labels?: readonly string[] };
        return !c.optionKeys && !c.labels;
      })
      .map((r) => r.key);
    expect(
      offenders,
      "these render the STORED TOKEN title-cased — `ShadedEdges`, `Sw`. Give the control " +
        "`optionKeys` (resolved at render, so it follows the language) or, only when the text is " +
        "identical in every language the way an endonym is, `labels`",
    ).toEqual([]);
  });

  it("⚠ and every option key it names is one the catalogue has", () => {
    const missing: string[] = [];
    for (const r of rowsOf()) {
      if (r.control.kind !== "choice") continue;
      const c = r.control as { optionKeys?: readonly StringKey[]; options: readonly string[] };
      if (!c.optionKeys) continue;
      /**
       * ⚠⚠ **One key PER OPTION, in the same order.** They are matched by INDEX
       * at render, so a list one short does not fail — it silently drops the
       * last option back to `pretty()`, which is the exact defect this file
       * exists to stop, reappearing as an off-by-one.
       */
      if (c.optionKeys.length !== c.options.length) {
        missing.push(`${r.key}: ${c.optionKeys.length} keys for ${c.options.length} options`);
        continue;
      }
      for (const k of c.optionKeys) if (CATALOG[k] === undefined) missing.push(`${r.key}: ${k}`);
    }
    expect(missing, "an option key that resolves to nothing renders blank").toEqual([]);
  });
});
