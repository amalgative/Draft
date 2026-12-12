import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { ALL_SETTING_ROWS } from "./settingsSchema";
import { LANGUAGES, type LanguageTag } from "../../i18n/locales";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE SETTINGS SEARCH MUST MATCH WHAT THE ROW SHOWS — this was live in a
 * SHIPPED language.**
 *
 * The panel renders `row.labelKey ? t(row.labelKey) : row.label`, and the search
 * matched `row.label` alone. In `en-GB` — offered, not a probe — two rows
 * displayed a word the index did not contain:
 *
 * | the row showed | the index held |
 * |---|---|
 * | `Centre` | `Center` |
 * | `Marker colour` | `Marker color` |
 *
 * So a British drafter read *Centre*, typed *Centre*, and the panel said
 * nothing matched — while *Center*, a word not on the row, found it. In French
 * it was twenty-four rows.
 *
 * ⚠ This is the third surface to meet the same fault: `osnapTypesCommand`
 * offered `Centre` and refused `Center`; `commandTitle`'s `searchTitles()` was
 * built so a translated title WIDENS what is accepted. **A searchable string
 * that gets translated must widen, never narrow** — a drafter who knows the
 * English word, or read it in the docs, must still find the row.
 *
 * ## ⚠ What this cannot see
 *
 * It checks the ROWS against the catalogue, not the panel's filter expression.
 * A future edit that stops feeding the translated text into the index would
 * pass here — so there is a second, source-level case below anchored on the
 * filter itself. Between them: this one says the data is searchable, that one
 * says the code still searches it.
 */
describe("⚠⚠ every settings row is findable by the words it DISPLAYS", () => {
  const tags = LANGUAGES.map((l) => l.tag as LanguageTag);

  const indexOf = (r: (typeof ALL_SETTING_ROWS)[number]): string =>
    [
      r.labelKey ? t(r.labelKey) : "",
      r.hintKey ? t(r.hintKey) : "",
      r.label,
      r.hint,
      r.command,
      r.key,
    ]
      .join(" ")
      .toLowerCase();

  it("covers something, so this cannot pass vacuously", () => {
    expect(ALL_SETTING_ROWS.length).toBeGreaterThan(40);
    expect(ALL_SETTING_ROWS.filter((r) => r.labelKey).length).toBeGreaterThan(10);
  });

  it.each(tags)("%s — the displayed label is in the row's own search text", (tag) => {
    setLanguageSource(() => tag);
    const missed = ALL_SETTING_ROWS.filter((r) => r.labelKey)
      .filter((r) => !indexOf(r).includes(t(r.labelKey!).toLowerCase()))
      .map((r) => `${r.key}: shows "${t(r.labelKey!)}"`);
    expect(missed, `${tag} rows a drafter cannot find by the word they can see`).toEqual([]);
  });

  /**
   * ⚠ The other direction, and it is what stops a "fix" that only searches the
   * TRANSLATION: the canonical English must stay findable too, or a drafter
   * following the docs in a French app finds nothing.
   */
  it.each(tags)("%s — and the CANONICAL English still matches", (tag) => {
    setLanguageSource(() => tag);
    const missed = ALL_SETTING_ROWS.filter((r) => !indexOf(r).includes(r.label.toLowerCase())).map(
      (r) => r.key,
    );
    expect(missed, "translating must WIDEN what is accepted, never narrow it").toEqual([]);
  });

  /**
   * ⚠⚠ **Anchored on the FILTER, because the case above reads the data and this
   * defect was in the code.** The panel could stop feeding translated text into
   * its index and every case above would still pass.
   */
  it("⚠ and the panel's filter still feeds the translated text in", () => {
    const src = readFileSync(new URL("../SettingsPanel.tsx", import.meta.url), "utf8") as string;
    const filter = /const hits = useMemo\(\(\) => \{[\s\S]*?\}, \[([^\]]*)\]\);/.exec(src);
    expect(filter, "the search memo has moved — re-anchor this case").not.toBeNull();
    expect(filter![0], "the filter no longer resolves labelKey — it is matching canonical only").
      toMatch(/labelKey \? t\(/);
    /**
     * ⚠⚠ **And the canonical fields, which the data cases above CANNOT see.**
     * Proven by teeth check: dropping `r.label`/`r.hint` from the filter — so
     * search matched the translation ONLY — left every other case in this file
     * green. A row is still "findable by what it shows"; it just stopped being
     * findable by the English a drafter read in the docs. **Narrowing is the
     * failure mode a widening rule is most likely to be "fixed" into.**
     */
    /**
     * ⚠ Anchored on the INTERPOLATION `${r.label}`, not on `r.label` — which
     * matches `r.labelKey` as a substring and so passed while the canonical text
     * was gone. Caught by running the teeth check twice; the first assertion I
     * wrote here was green against the very edit it was written to refuse.
     */
    expect(filter![0], "the filter dropped the canonical text — translating must WIDEN").toMatch(
      /\$\{r\.label\}/,
    );
    expect(filter![0], "the filter dropped the canonical hint").toMatch(/\$\{r\.hint\}/);
    expect(filter![1], "the memo must recompute when the language changes").toMatch(/language/);
  });
});
