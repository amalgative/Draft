import { isPreview, type LanguageMeta } from "../i18n/localeMeta";
import { tIn } from "../i18n/t";

/**
 * ⚠⚠⚠ **WHAT A LANGUAGE CHOOSER SHOWS FOR A LANGUAGE — the one place.**
 *
 * The endonym, and for a PREVIEW the endonym with its mark: *"Deutsch
 * (Vorabversion)"*, *"Español (versión preliminar)"*. The ruling of
 * 2026-10-02 offers the five machine-drafted languages *as previews*,
 * clearly marked — and a chooser that rendered `l.endonym` would offer an
 * unreviewed translation with nothing on it to say so.
 *
 * ⚠⚠ **The mark is in the PREVIEW'S OWN language, not the app's current one**
 * — `tIn(l.tag, …)`, never `t(…)`. That is the endonym's argument carried one
 * word further: the reader looking for German reads German, so the word that
 * tells them the German is a preview must be German too. It also makes the
 * label the same in every UI language, which is the condition under which
 * `settingsSchema`'s module-level `labels` are safe to freeze (see `labels`
 * there: anything language-DEPENDENT frozen into that table renders in the
 * language the app booted in).
 *
 * ⚠ Every chooser that lists previews goes through this — Settings and the
 * LANGUAGE command's list. The licence gate lists none (`GateLanguage`).
 * `languagePreview.test.ts` checks each.
 */
export function languageLabel(l: LanguageMeta): string {
  return isPreview(l) ? tIn(l.tag, "language.label.preview", { language: l.endonym }) : l.endonym;
}
