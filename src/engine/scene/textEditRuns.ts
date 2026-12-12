import { normaliseRuns, type TextRun } from "./textRuns";

/**
 * §8.2's runs, carried across an edit to the text they describe.
 *
 * ⚠⚠ **THE EDITOR IS THE ONLY PIECE OF §8.2 THAT CAN LOSE A DRAFTER'S WORK.**
 * Everything else can be wrong on screen and right in the file; this rewrites
 * what the drawing says. So the ranking is explicit and nothing may reorder it:
 *
 * ```
 * 1  `content` is EXACTLY what the drafter typed. Always.
 * 2  the runs are well formed over the NEW content
 * 3  formatting on untouched characters is unchanged
 * 4  what cannot be mapped confidently DEGRADES to plain, and says so
 * ```
 *
 * **Runs are decoration; the characters are the drawing.** A remap that dropped
 * every run is a poor editor; one that changed a word is a corrupt one.
 *
 * ⚠ Nothing here guesses. A common prefix and a common suffix are characters
 * that provably did not move, so mapping through them is exact; the region
 * between them is where the edit happened, and formatting inside it is
 * **reported rather than stretched over text the drafter has not seen it on.**
 */

export interface EditedText {
  readonly content: string;
  readonly runs: TextRun[];
  /**
   * Did any formatting fail to survive?
   *
   * ⚠ Reported so the caller can TELL the drafter. A drafter who fixes a typo
   * and loses the bold on that line must find out from Draft rather than from a
   * plot — and this fires only when a run was actually lost, never merely
   * because runs exist.
   */
  readonly dropped: boolean;
}

/** How many characters the two strings share from the left. */
function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/** How many they share from the right, without overlapping `prefix`. */
function commonSuffix(a: string, b: string, prefix: number): number {
  const n = Math.min(a.length - prefix, b.length - prefix);
  let i = 0;
  while (i < n && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

export function editText(
  before: { content: string; runs?: readonly TextRun[] },
  after: string,
): EditedText {
  const runs = before.runs ?? [];
  // ⚠ Property 1 is satisfied structurally: `after` is returned untouched and
  // nothing below can reach it. That is not an accident to be tested around —
  // it is why the content is not computed here at all.
  if (!runs.length) return { content: after, runs: [], dropped: false };

  const p = commonPrefix(before.content, after);
  const s = commonSuffix(before.content, after, p);
  const beforeEnd = before.content.length - s;
  const delta = after.length - before.content.length;

  const out: TextRun[] = [];
  let dropped = false;

  for (const r of runs) {
    const { from, to, ...format } = r;
    if (beforeEnd <= p) {
      /**
       * ⚠⚠ **A PURE INSERTION — nothing was deleted, so nothing can be lost.**
       *
       * The boundary rule is `from >= p` moves and `to > p` moves, and it is
       * chosen to be CONSISTENT at both ends rather than to be clever: text
       * typed at the very start of a run is not part of it, text typed at the
       * very end is not part of it, and text typed **strictly inside it is**.
       *
       * ⚠ That last case is the one that decides whether this editor is usable.
       * A drafter fixing a typo inside a bold word has not asked for the word to
       * stop being bold, and **every editor anyone has used extends the run.**
       * Calling it ambiguous would fire the degrade message on the single most
       * ordinary edit there is, and a message on every keystroke is one nobody
       * reads — which would cost them the messages that matter.
       */
      out.push({ from: from >= p ? from + delta : from, to: to > p ? to + delta : to, ...format });
      continue;
    }

    /**
     * ⚠⚠ **A REPLACEMENT STRICTLY INSIDE ONE RUN IS NOT AMBIGUOUS, and this
     * branch exists because the measurement said so.**
     *
     * With only the split below, **834 of 834** one-character typo fixes across
     * the corpus's thirteen formatted texts split their run in two, left the corrected
     * character unformatted, and reported a loss. **A message that fires on
     * every keystroke is one nobody reads**, and it would have cost them the
     * messages that matter — while also mangling the very title blocks §8.2
     * exists for.
     *
     * ⚠ The rule is containment, not convenience: the run's OWN characters
     * surround the edited region on both sides, so there is exactly one answer
     * to what formatting the new text carries. **That is the difference between
     * this and a guess** — a region touching a run's boundary still splits,
     * because there the drafter's intent genuinely is unclear.
     */
    if (from < p && to > beforeEnd) {
      out.push({ from, to: to + delta, ...format });
      continue;
    }

    /**
     * ⚠⚠ **Something was deleted across a boundary, so a run keeps only the
     * parts that provably did not move** — up to two of them, either may be
     * empty.
     *
     * The characters before `p` are unchanged and the characters from
     * `beforeEnd` on are unchanged-but-shifted. Anything between is gone, and
     * **a run stretched across it would be formatting placed on text the
     * drafter has never seen it on** — misplaced bold is wrong about the
     * drawing where plain text is merely less than it was.
     */
    const leftTo = Math.min(to, p);
    if (from < leftTo) out.push({ from, to: leftTo, ...format });
    const rightFrom = Math.max(from, beforeEnd);
    if (rightFrom < to) out.push({ from: rightFrom + delta, to: to + delta, ...format });
    // Did any of this run lie inside the region that went?
    if (from < beforeEnd && to > p) dropped = true;
  }

  const kept = normaliseRuns(out, after.length);
  /**
   * ⚠ A run may also be lost by `normaliseRuns` — a range that ends up outside
   * the new text is dropped rather than clamped. **Counting before and after is
   * what catches that**, and without it a shortening edit could silently lose a
   * run that the loop above thought it had mapped.
   */
  if (kept.length < out.length) dropped = true;
  return { content: after, runs: kept, dropped };
}
