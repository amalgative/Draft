import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⚠⚠ **FOLDER MODE MAY NEVER ANSWER WITH A FILE, AND THE LOCATION BAR USED TO.**
 *
 * `fileDialogAccept.ts` gets this right and is byte-identical to the Editor's
 * copy: in folder mode `accept()` returns `{ kind: "folder", dir }` and cannot
 * express a file at all. **But the accept button is not the only route to an
 * answer.** Typing a path and pressing Enter goes through `goToTyped`, which had
 * its own rule — a path that exists and is not a directory fell through to
 * `chooseFile`, and outside save mode `chooseFile` is `finish([path])`.
 *
 * So `pickFolder` resolved with a FILE. Draft's two callers are `TEMPLATEFOLDER`
 * and `WORKFOLDER` (`commands/settings/`), and **neither validates what it is
 * given**: the file path would be stored in `drafting.workingFolder`, persisted,
 * and every chooser afterwards would try to start inside it. ⚠ That is quieter
 * than the Editor's own symptom for the same defect — theirs reported `Not a
 * directory (os error 20)` at the point of use, which at least said something.
 *
 * ⚠ **The same shape as the Open button handing back a directory**, fixed on
 * 2026-08-13: one route into an answer learned the rule and the others did not.
 * The fix here is the Editor's, taken VERBATIM rather than re-derived — they
 * found it by driving, and `fs.parentDir` is a host call that knows what a root
 * is where slicing on the last `/` only looks as though it does.
 *
 * ## ⚠⚠ Why this is a test about SOURCE TEXT
 *
 * `FileChooser` has no DOM in either repo's suite, so nothing here can call
 * `goToTyped` and read what it resolves. Same reason `chooserBackdropStacks`
 * reads a stylesheet: the rule has to be checked as a rule. **What it can catch
 * is the guard being removed or moved below the fallthrough it exists to
 * prevent** — which is exactly how the defect existed in the first place.
 * ⚠ It is NOT evidence that the behaviour is right; the drive is.
 */

const SOURCE = decodeURIComponent(new URL("./FileChooser.tsx", import.meta.url).pathname);

/** `goToTyped`'s body — the routes a typed path can take, and nothing else. */
function goToTypedBody(): string {
  const tsx = readFileSync(SOURCE, "utf8") as string;
  const from = tsx.indexOf("const goToTyped");
  expect(from).toBeGreaterThan(-1);
  const to = tsx.indexOf("const doRename", from);
  expect(to).toBeGreaterThan(from);
  return tsx.slice(from, to);
}

describe("a typed path in FOLDER mode", () => {
  test("⚠⚠ is guarded BEFORE the route that answers with the file itself", () => {
    const body = goToTypedBody();
    const guard = body.indexOf("if (isFolder)");
    const answersWithTheFile = body.indexOf("await chooseFile(target)");
    // Both must be present: the first is the fix, the second is what it stands
    // in front of. Asserting only that the guard exists would pass with it
    // sitting harmlessly after the return that beats it.
    expect(guard).toBeGreaterThan(-1);
    expect(answersWithTheFile).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(answersWithTheFile);
  });

  test("⚠ goes to the folder that HOLDS it rather than refusing outright", () => {
    // A pasted file path says where the drafter wants to be, precisely — the
    // same reading the line above the guard already takes for open mode. What
    // it may not do is return the file.
    expect(goToTypedBody()).toContain("fs.parentDir(target)");
  });

  test("⚠ and says so when there is no folder above it", () => {
    // `parentDir` answers null at a root. Navigating nowhere in silence would
    // look exactly like Enter doing nothing, which is the complaint that got
    // the refresh route built.
    //
    // ⚠⚠ This read `toContain("Not a folder:")` — the LITERAL — until 2026-08-27,
    // when the chooser's words moved to the host through `ChooserText`. **A test
    // that asserts an English string is a test that fails the day that string is
    // translated**, and it named a real property while doing it: that this branch
    // reports rather than navigating in silence. It asserts the CALL now, which
    // is the property, and survives the words changing in any language.
    expect(goToTypedBody()).toContain("text.notAFolder(target)");
  });

  test("⚠ the accept button's own rule still cannot express a file here", () => {
    // The control: this is the half that was always right, and the fix above
    // must not have been "fixed" by loosening it.
    const accept = readFileSync(
      decodeURIComponent(new URL("./fileDialogAccept.ts", import.meta.url).pathname),
      "utf8",
    ) as string;
    expect(accept).toContain('if (state.mode === "folder") return { kind: "folder", dir: state.dir };');
  });
});
