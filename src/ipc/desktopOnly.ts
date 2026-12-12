import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";

/**
 * The refusal a browser build gives for something only the desktop app can do.
 *
 * ⛔⛔ **ONE FUNCTION, so the wording cannot drift.** Redline's design and the
 * reason it matters: a second phrasing of *"this needs the app"* is the
 * two-vocabularies defect, and refusals are exactly where it creeps in because
 * each one is written at the moment it is needed.
 *
 * ⚠⚠ **A LAST RESORT.** The ruled scope is browser native where it can be
 * (2026-09-14), so a call a browser API can serve **must be served** — this
 * sentence is only for what is genuinely impossible in a tab: spawning the
 * converter sidecar, closing an OS window, asking how the app was installed.
 * Reaching for it first would build the visible-but-disabled product that was
 * not asked for.
 *
 * ⚠ **Takes a catalogue KEY, not a string**, because `{what}` is the SUBJECT of
 * the sentence in both languages and must be a noun phrase. A caller passing
 * prose would compose in English and fail in French, and a translator would see
 * the frame without the subject.
 *
 * ⛔ **Returns an Error rather than throwing it**, so the caller decides. A READ
 * with an honest empty answer may prefer to return empty — `installSource()`
 * already narrows an unknown answer to `"unknown"`, which is the value that
 * withholds the update button, and that is a correct browser answer rather than
 * a refusal. **WRITES throw.**
 */
export function desktopOnly(what: StringKey): Error {
  return new Error(t("desktop.only", { what: t(what) }));
}
