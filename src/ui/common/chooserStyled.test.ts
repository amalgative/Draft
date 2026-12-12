import { expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **EVERY `filedlg-` CLASS THE APP EMITS MUST HAVE A RULE.**
 *
 * **This gate exists because the defect it catches was live, here, for a day.**
 * `ChooserThumbnail.tsx` was back-ported byte-identical on 2026-08-13, pinned by
 * `chooserDrift.test.ts`, and DRIVEN — and **not one of its eight class names
 * had a rule in `tokens.css`.** `filedlg-thumbwrap`, `filedlg-thumbscroll`,
 * `filedlg-thumbbars`, `filedlg-thumbpager`, `filedlg-thumbcount`,
 * `filedlg-thumb`, `filedlg-thumb--empty`, `filedlg-zoom`: all eight absent.
 *
 * ⚠ **It is the SAME failure travelling the other way.** When the chooser went
 * out to `amalgative_editor`, that port forgot the stylesheet and every row
 * rendered as run-together text **with five green gates saying nothing**. This
 * repo then recorded, on 2026-08-12, that the bug was "NOT latent here — all 29
 * `.filedlg-*` selectors have rules". That was TRUE when written and **a day
 * older than the port that broke it**, because it was a hand check and a hand
 * check does not run again.
 *
 * ⚠⚠ **DRIVING DOES NOT CATCH IT, WHICH IS THE WHOLE PROBLEM.** An `<img>` with
 * no rules still shows the picture. What goes missing is the scroll box, the
 * height cap, the pager's row and the slider's — so the preview looks broadly
 * right in a screenshot and has nothing bounding it. **Nothing in either repo
 * renders CSS**, so the rule has to be checked as a rule, exactly as
 * `chooserBackdropStacks.test.ts` argues for the stacking order.
 *
 * ⚠ **Read out of STRING LITERALS, not out of the file text.** A class named in
 * a comment is prose; a class in a quoted string is something React will put on
 * an element. A sweep whose first run is mostly false positives teaches everyone
 * to ignore it — this repo rejected a file-reference sweep for exactly that.
 */

const HERE = decodeURIComponent(new URL(".", import.meta.url).pathname);
const UI = decodeURIComponent(new URL("../", import.meta.url).pathname);
/**
 * The stylesheet **with its comments stripped**.
 *
 * ⚠⚠ **A TEETH CHECK THAT PASSED IS WHAT FOUND THIS**, and it took two goes to
 * say why. Deleting `.btn-primary`'s rule left this file green; the first
 * explanation — "it is matching the comment" — was a guess, and the real reason
 * was that a SECOND rule (`:hover`) still mentioned the class. **Measured
 * properly**: with both rules gone and the comment left standing, this gate
 * passes without the strip below and fails with it. So the comment WAS evidence
 * enough on its own, and a text search cannot tell a rule from a sentence about
 * a rule. ⚠ The first reading was right about the mechanism and wrong about what
 * had demonstrated it — which is the difference between a finding and a hunch.
 *
 * ⚠ Comments are stripped rather than the search being tightened, because the
 * same trap is waiting for every future prefix: any rule whose absence is worth
 * explaining will be explained IN this file, next to where it used to be.
 */
const CSS = (
  readFileSync(
    decodeURIComponent(new URL("../../theme/tokens.css", import.meta.url).pathname),
    "utf8",
  ) as string
).replace(/\/\*[\s\S]*?\*\//g, " ");

/**
 * The class prefixes this gate owns.
 *
 * ⚠ **`plotdlg-` joined on the day the plot dialog took the chooser's shape**
 * (2026-08-13). The same host, the same stylesheet, the same portable folder and
 * therefore the same way to get it wrong — and the plot surface is the one about
 * to be ported into two other applications.
 *
 * ⚠⚠ **`btn-` joined the same day, and it found one immediately.**
 * `.btn-primary` was written NINE times across three files and had no rule
 * anywhere, so every dialog in Draft rendered its one important action
 * identically to Cancel — the chooser's Open, the New Drawing dialog's, the plot
 * dialog's Plot…. **A class that styles nothing is invisible to every gate that
 * does not read the stylesheet**, which was all of them.
 */
const PREFIXES = ["filedlg", "plotdlg", "btn"];
/**
 * ⚠⚠ **A LOOKBEHIND, not `\b` — the first run was a false positive.** A hyphen
 * is a word boundary, so `\bbtn-` matched INSIDE `ribbon-btn-label` and this gate
 * demanded a rule for a class nobody writes. **A sweep whose first run is mostly
 * false positives teaches everyone to ignore it**, which is why this repo threw
 * out a file-reference sweep with 22 of them. The token has to START the class.
 */
const TOKEN = new RegExp(`(?<![a-zA-Z0-9_-])(?:${PREFIXES.join("|")})-[a-zA-Z0-9-]+`, "g");

/** Every prefixed token inside a quoted string in `source`. */
function emittedClasses(source: string): string[] {
  const out = new Set<string>();
  for (const [, , body] of source.matchAll(/(["'`])([^"'`\n]*)\1/g)) {
    for (const [token] of (body ?? "").matchAll(TOKEN)) out.add(token);
  }
  return [...out];
}

/** Does `tokens.css` carry a rule whose selector mentions this class? */
function hasRule(cls: string): boolean {
  // ⚠ The next character must not continue the name, or `filedlg-thumb` would
  // be satisfied by `.filedlg-thumbwrap` — which is how a missing rule hides
  // behind a longer one that happens to share a prefix.
  return new RegExp(`\\.${cls}(?![a-zA-Z0-9_-])`).test(CSS);
}

const FILES = [
  ...(readdirSync(HERE) as string[])
    .filter((f) => /\.tsx$/.test(f) && !f.includes(".test."))
    .map((f) => `${HERE}${f}`),
  ...(readdirSync(UI) as string[])
    .filter((f) => /\.tsx$/.test(f) && !f.includes(".test."))
    .map((f) => `${UI}${f}`),
];

test("⚠⚠ every filedlg-/plotdlg- class a dialog emits has a rule in tokens.css", () => {
  const emitted = new Set<string>();
  for (const file of FILES) {
    for (const cls of emittedClasses(readFileSync(file, "utf8") as string)) emitted.add(cls);
  }
  /**
   * ⚠ The vacuity guard, and it is not decoration: every assertion below is
   * over a set, and an empty set satisfies all of them. A refactor that renamed
   * the class prefix would otherwise turn this file green and blind on the same
   * day.
   */
  expect(emitted.size, "found no dialog classes at all — has a prefix changed?").toBeGreaterThan(
    20,
  );

  const unstyled = [...emitted].filter((c) => !hasRule(c)).sort();
  expect(
    unstyled,
    "these are rendered by a component and styled by nothing. A ported component " +
      "carries its markup and NOT its stylesheet, and the result renders — badly — " +
      "with every gate green. Port the rules BY SELECTOR from the repo they came from",
  ).toEqual([]);
});

/**
 * ⚠ The mirror: a rule for a class nothing renders.
 *
 * **Reported, not failed.** A dead rule costs a few bytes and no correctness,
 * and the chooser's stylesheet is legitimately shared with hosts that render
 * their own preview node into it. This is here so the count is visible when
 * somebody deletes a component, not to stop a commit.
 */
test("⚠ the stylesheet's own dialog classes are known to somebody", () => {
  const styled = new Set<string>();
  for (const [, token] of CSS.matchAll(/\.((?:filedlg|plotdlg|btn)-[a-zA-Z0-9-]+)/g)) styled.add(token!);
  expect(styled.size, "read no dialog rules — has tokens.css moved?").toBeGreaterThan(20);
});
