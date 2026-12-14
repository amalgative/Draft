import {
  effectiveLanguage,
  ensureLanguageLoaded,
  isLanguageLoaded,
  isPreview,
  languageMeta,
  type LanguageTag,
} from "../i18n/localeMeta";
import { tIn } from "../i18n/t";
import { appendLog, logLines, subscribeLog } from "../state/commandLog";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⚠⚠⚠ **CHOOSING A PREVIEW LANGUAGE SAYS SO — ONCE, ON THE COMMAND LINE.**
 *
 * The ruling of 2026-10-02 offers the five machine-drafted languages as
 * marked previews, *with fixes made as testers report them*. The mark in
 * the chooser says WHAT it is; this says it plainly and asks for the reports,
 * at the one moment a drafter is certainly looking: just after choosing.
 *
 * ⚠ **The app's pattern for "a fact the drafter should hear once"** is an
 * `info` line on the command line: `ensureShippedTemplates` reports that way,
 * and the missing-dictionary notice in `DrawingView` is latched on the
 * language exactly as this is. A second kind of message would be a second
 * place to look.
 *
 * ⚠⚠ **It watches the SETTING, not a surface** — `spellHost.ts`'s lesson,
 * which Redline learned by pushing state from one dialog's open handler. Two
 * doors reach a preview today (Settings, LANGUAGE — the licence gate lists
 * none), and a third would be silent if each door had to remember to say this.
 *
 * ⚠ **"Once" means once per CHOICE.** It fires when the language IN USE moves
 * to a preview — not at every launch with one already stored (a drafter who
 * chose German last week does not need telling every morning), and not when
 * an unrelated setting changes while a preview is in use.
 *
 * ⚠ **In the language just chosen** (`tIn`, not `t`), so it never depends on
 * the order in which the language source and this listener see the change.
 */
export function previewNotice(before: LanguageTag, after: LanguageTag): string | null {
  if (before === after) return null;
  const def = languageMeta(after);
  if (def.tag !== after || !isPreview(def)) return null;
  return tIn(after, "language.echo.preview", { language: def.endonym });
}

/**
 * Put a line on the command line — or, before there IS one, hold it.
 *
 * ⚠⚠ **Before `App` has seeded the log, appending would lose the greeting**
 * — it is seeded only into an EMPTY log (`App.tsx`) — and leave the notice as
 * the first line of a session. Holding the line until the log has content
 * puts it straight after the greeting instead.
 *
 * ⚠ Written for the licence gate, which sits in front of `App`, and no longer
 * reachable from it: since the ruling of 2026-10-02 the gate lists no
 * preview. Kept because the cost of the case is one branch and the failure it
 * prevents — a session that opens on this line with no greeting — would arrive
 * silently through whatever door is added next.
 */
let held: string | null = null;
let stopWaiting: (() => void) | null = null;

function say(text: string): void {
  if (logLines().length) {
    appendLog({ text, kind: "info" });
    return;
  }
  held = text; // ⚠ the LATEST choice wins: two picks at the gate, one notice
  stopWaiting ??= subscribeLog(() => {
    if (!held || !logLines().length) return;
    const line = held;
    held = null;
    stopWaiting?.();
    stopWaiting = null;
    appendLog({ text: line, kind: "info" });
  });
}

/**
 * Watch the language setting for the life of the process.
 *
 * ⚠ Installed AFTER settings have loaded (`main.tsx`), so a preview already
 * stored is the starting point rather than a change.
 *
 * ⚠ Deferred a microtask so the LANGUAGE command's own *"Language: …"* echo,
 * written synchronously right after the store changes, comes first and this
 * explains it — rather than the explanation arriving before the thing.
 *
 * ⚠ Returns an unsubscriber that production never calls, like
 * `initSpellChecking`; the tests do.
 */
export function initLanguagePreviewNotice(): () => void {
  let before = effectiveLanguage(useSettingsStore.getState().drafting.language);
  return useSettingsStore.subscribe((state) => {
    const prev = before;
    const after = effectiveLanguage(state.drafting.language);
    before = after;
    if (isLanguageLoaded(after)) {
      const text = previewNotice(prev, after);
      if (text) queueMicrotask(() => say(text));
      return;
    }
    void ensureLanguageLoaded(after)
      .then(() => {
        const text = previewNotice(prev, after);
        if (text) say(text);
      })
      .catch((err: unknown) => {
        console.error("Failed to load preview language overlay:", err);
      });
  });
}
