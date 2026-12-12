import { t } from "../i18n/t";
import { formatAngle, formatLength } from "../engine/units/units";
import { useSettingsStore } from "../state/settingsStore";

/**
 * Formatting helpers for prompts and echoes (spec.md §8.1).
 *
 * Commands show lengths in the drawing's units, so a `<default>` in a prompt is a
 * string the user can retype verbatim — `Specify height <0'-2 1/2">` rather than
 * `<2.5>` in a drawing where nothing else is decimal.
 *
 * Deliberately NOT used for millimetre lineweights or the unitless LTSCALE
 * factor: those are not drawing lengths, and formatting them as feet and inches
 * would be actively wrong.
 */
export const fmtLen = (n: number): string =>
  formatLength(n, useSettingsStore.getState().units);

/**
 * A coordinate triple, in the drawing's length units.
 *
 * ⚠ **Format, not prose** (§6.12) — the separator is a comma and a space in
 * every language, which is why this is one string here rather than a catalogue
 * entry per locale.
 *
 * ONE of these rather than one per caller: `ucsCommand` wrote it twice inline
 * and §6.12's MASSPROP would have been a third and fourth. Three readings of a
 * point that a drafter compares on screen must not be able to disagree about how
 * many decimals a point has.
 */
export const fmtPoint3 = (p: { x: number; y: number; z: number }): string =>
  `${fmtLen(p.x)}, ${fmtLen(p.y)}, ${fmtLen(p.z)}`;

export const fmtAng = (radians: number): string =>
  formatAngle(radians, useSettingsStore.getState().units);

/**
 * The prompt for an on/off setting (spec.md §10.2).
 *
 * Two rules, and every toggle in the app had broken one of them:
 *
 * **The keyword list is NOT written here.** The session appends `[ON/OFf]` from
 * `keywords`, so a prompt carrying its own renders it twice — which every
 * drafting toggle did, reading `Ortho [ON/OFf] <OFF, Enter toggles> [ON/OFf]:`
 * in the app. Nothing asserted a prompt string, which is why it survived; the
 * toggle tests assert the count now.
 *
 * **A prompt that offers a key must say what the key DOES.** "Enter 1 or 0" is
 * a menu with the labels removed: a drafter reading it has to guess which of
 * the two shows the ribbon, and guessing wrong at a settings prompt is exactly
 * the case where nothing on screen explains what just happened.
 *
 * Both end with ", or" and no default of their own, because the trailing "or"
 * is what the appended list continues — the house style §10.2 settled on.
 */

/**
 * ⚠⚠ **THE VERBS HANG OFF `ON` AND `OFf`, NOT OFF `1` AND `0` — and the rule
 * above is what got this wrong.** "Enter 1 to show it or 0 to hide it" satisfies
 * the letter of "say what the key does" and still names two keys the prompt is
 * not offering: the list the session appends reads `[ON/OFf]`, so the drafter
 * was told about one pair of answers and shown another. **Two vocabularies for
 * the same question is the labelless menu one level up** — you can now read the
 * whole line and still not know that `ON` is the same answer as `1`.
 *
 * **1 and 0 are still ACCEPTED**, which is the half worth keeping: these are
 * `getValue` requests, `0` is falsy and everything else is not, so a drafter who
 * knows the conventional `MENUBAR 1` types it and it works. What changed is which pair
 * the prompt *teaches*, and it teaches the pair it offers.
 */

/**
 * A toggle whose only numeric answer is "flip it" — §2's drafting aids, where
 * Enter matches what the F-key and the status-bar button do.
 */
export const flipPrompt = (subject: string, current: boolean): string =>
  // ⚠ Branch on the KEY. ON/OFF are TYPED words and stay canonical inside the
  // sentence; the sentence around them is not. ⚠ A LABEL, not a clause: two
  // of the three subjects are plural ("Recovery copies"), so "is ON" was wrong.
  t(current ? "flip.prompt.on" : "flip.prompt.off", { subject });

/**
 * A toggle where the two answers mean different things — §11's chrome, where
 * the verbs differ per surface ("show it"/"hide it", "warn"/"sever silently")
 * and so are the caller's to supply.
 *
 * **Enter is named beside the keyword it takes** rather than in a clause of its
 * own. An empty Enter FLIPS the setting (`defaultValue: current ? 0 : 1` at
 * every call site), so its effect is always exactly one of the two verbs — and
 * writing "Enter or OFf to hide it" costs three words where a separate "Enter
 * turns it off" would repeat the verb and leave a reader to notice they match.
 */
export const onOffPrompt = (
  subject: string,
  current: boolean,
  on: string,
  off: string,
): string =>
  // ⚠⚠ The ASSEMBLER is keyed, so all nine callers translate at once — and
  // BOTH languages say "{subject}: ON", because a verb or an adjective would
  // have to agree with a subject that is a placeholder. English said "is ON"
  // until 2026-09-23 and read "Toolbars is ON". ON and OFf are typed keywords
  // and carry the state without agreeing anything.
  t(current ? "onoff.prompt.on" : "onoff.prompt.off", { subject, on, off });

/* ── Aligned command output ─────────────────────────────────────────────── */

/**
 * The width a column needs, measured from everything that goes in it.
 *
 * ⚠⚠ **Every hand-typed column width in this codebase has been wrong or was
 * about to be.** `LAYER`'s table used `padEnd(15/15/9)` against a hand-spaced
 * header and had been misaligned since it shipped: layer `0`'s default colour is
 * `ByBackground`, twelve characters into nine. `padEnd` does nothing past its
 * width, so every column to the right shifts.
 *
 * ⚠ The two style listings pad user-supplied NAMES to 14 and 12 with no limit on
 * the name — so they misalign the first time somebody names a style something
 * long, which is a matter of when.
 *
 * ⚠ Translation makes it certain rather than likely, but **it is not the cause**:
 * a fixed number cannot bound unbounded content in any language.
 *
 * ⚠ Include the HEADER in `values` when there is one — a translated header
 * longer than every value in its column still has to fit.
 */
export function columnWidth(values: Iterable<string>): number {
  let w = 0;
  for (const v of values) w = Math.max(w, v.length);
  return w;
}

/**
 * One row of a grid, padded to `widths`.
 *
 * ⚠ The LAST cell is never padded. Trailing spaces on every line are invisible
 * until something copies the output into a diff or a bug report.
 */
export function gridRow(cells: readonly string[], widths: readonly number[]): string {
  return cells
    .map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i] ?? 0)))
    .join(" ");
}

/**
 * Widths for a whole grid, header included.
 *
 * ⚠ One source per column, which is the actual fix. `LAYER` previously kept its
 * widths in TWO places — a literal with typed spaces and three `padEnd` calls —
 * that had to agree and silently did not.
 */
export function gridWidths(rows: readonly (readonly string[])[]): number[] {
  const n = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: n }, (_, i) => columnWidth(rows.map((r) => r[i] ?? "")));
}
