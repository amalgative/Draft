import { OFFERED_LANGUAGES, effectiveLanguage, isPreview, reviewedLanguage } from "../i18n/localeMeta";
import { useLanguage } from "../i18n/useLanguage";
import { useSettingsStore } from "../state/settingsStore";
import { Select } from "./common/Select";
import { tIn } from "../i18n/t";

/**
 * ⚠⚠⚠ **THE LANGUAGE CONTROL ON THE LICENCE GATE — the only one reachable
 * before the agreement is accepted.**
 *
 * `LicenseGate` wraps the whole application in `main.tsx`, so Settings, and the
 * language chooser in it, are BEHIND the gate. Until 2026-08-28 a reader who did
 * not read English met a legal agreement with no way to change the language
 * before accepting it — which is a consent problem rather than a convenience
 * one.
 *
 * ⚠ **It is a CORRECTION, not a question**, which is why it sits quietly in the
 * header rather than as a step of its own. `systemLanguage()` already defaults
 * to the machine's language when we offer it, so most readers never touch this;
 * making everyone answer a question the machine can answer is the shape of a
 * setup wizard nobody wants.
 *
 * ⚠ **ENDONYMS, not translated names.** *Français* is *Français* in every
 * language, so a reader looking for their own language finds it whatever the
 * app is currently showing — the same reason the Settings chooser uses them.
 *
 * ⚠ Writing `drafting.language` is all it does: the store re-renders the gate,
 * and `effectiveLanguage` decides from what is stored exactly as it does
 * everywhere else. There is no second path for the pre-acceptance case.
 *
 * ⚠⚠⚠ **THE VALUE SHOWN IS `effectiveLanguage(stored)`, NOT THE STORED TAG.**
 * This chooser lists only OFFERED languages, so a stored tag that is no longer
 * offered matches no option — and `Select` then falls back to its
 * `placeholder`, which read *"Select…"* when this was found and is an em dash
 * since. That is the withdrawn-language bug
 * `effectiveLanguage` was written for, and it is worse HERE than in Settings:
 * this is the one control a reader who does not read English can reach before
 * accepting a legal agreement, so the failure lands in English on exactly the
 * reader who cannot read it.
 *
 * ⛔⛔ **NO PREVIEW IS LISTED HERE** (ruled 2026-10-02): the agreement is
 * offered only in fully reviewed languages — en-US, en-GB and fr-FR today. A
 * drafter who has chosen a preview in Settings sees this chooser, its label
 * and the whole gate in ENGLISH (`reviewedLanguage`), and the stored choice is
 * left alone, so the app is in their preview again once they are past it.
 * Everything here is `reviewedLanguage(effectiveLanguage(…))` for that reason:
 * a preview tag matches no option, and the value has to be one that does.
 *
 * ⚠ It shows WHAT THE APP IS SPEAKING rather than what is recorded — the same
 * choice `SettingsPanel`'s chooser makes, and for the same reason. The stored
 * value is deliberately not rewritten, so a withdrawn language that is later
 * restored comes back.
 */
export function GateLanguage() {
  useLanguage();
  const language = useSettingsStore((s) => s.drafting.language);
  const setDrafting = useSettingsStore((s) => s.setDrafting);
  // ⚠ One language offered is not a choice, it is a label. Render nothing.
  const shown = reviewedLanguage(effectiveLanguage(language));
  if (OFFERED_LANGUAGES.filter((l) => !isPreview(l)).length < 2) return null;
  return (
    <Select
      ariaLabel={tIn(shown, "settings.language.label")}
      value={reviewedLanguage(effectiveLanguage(language))}
      options={OFFERED_LANGUAGES.filter((l) => !isPreview(l)).map((l) => ({ value: l.tag, label: l.endonym }))}
      onChange={(tag: string) => setDrafting({ language: tag as typeof language })}
    />
  );
}
