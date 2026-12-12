import { expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⚠⚠ **A `fs.pathExists` OR `fs.isDir` AWAITED OUTSIDE A `try` LOSES THE DIALOG.**
 *
 * Both are bare Tauri `invoke` calls in `ipc/commands.ts`, and `invoke` REJECTS
 * when the host cannot answer — a permission, a dead network mount, a file that
 * vanished between the listing and the click. Every route into `chooseFile` and
 * `goToTyped` arrives through `void accept()`, `void activate(e)` or
 * `void goToTyped()`, so a rejection had nowhere to go: **the drafter clicked
 * Open and got no error, no change and no close.**
 *
 * That was live until 2026-09-05 and this rule is what stops it returning.
 *
 * ## ⚠ Why a source rule rather than a test that makes the call fail
 *
 * This file's behaviour is tested through its EXTRACTED MODELS —
 * `fileDialogModel`, `fileDialogAccept`, `fileDialogActivateRule` — and nothing
 * here mounts the component or mocks `fs`. Proving this one guard by execution
 * would mean a component harness **no other test in this directory uses**, built
 * to score a two-line change. The neighbours here (`chooserStyled`,
 * `chooserDrift`, `plotDrift`) are all source rules, and this is one more.
 *
 * ## ⚠⚠ WHAT THIS RULE CANNOT DO, and it is the same limit as `// void-safe:`
 *
 * **It checks POSITION, not that the handler does anything useful.** An `await`
 * inside a `try` whose `catch` swallows in silence passes this rule completely,
 * and would restore the exact defect — a click that reports nothing — while
 * leaving the gate green.
 *
 * That is the same class as `tools/floatingPromises.test.ts` counting
 * annotations it cannot read: **the structure is checkable and the intent is
 * not.** ⚠ The re-ask condition is concrete and someone meets it while working:
 * **if you are editing either `catch` below, this rule has stopped covering
 * you** — it will still pass whatever you put there.
 */

const SOURCE = readFileSync(new URL("./FileChooser.tsx", import.meta.url), "utf8") as string;

/** The calls that reject rather than returning false. */
const REJECTING = ["fs.pathExists", "fs.isDir"] as const;

/**
 * The `try { … } catch` blocks, flattened.
 *
 * ⚠ Brace-counted rather than matched by regex: a `catch` can be pages from its
 * `try`, and the awaits in question sit between them.
 */
function tryBlocks(src: string): string[] {
  const out: string[] = [];
  for (let i = src.indexOf("try {"); i >= 0; i = src.indexOf("try {", i + 1)) {
    let depth = 0;
    let j = i + 4;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    // Only count it if a `catch` actually follows the block.
    if (/^\s*catch\b/.test(src.slice(j + 1, j + 40))) out.push(src.slice(i, j + 1));
  }
  return out;
}

test("⚠ covers something, so the rule below cannot pass vacuously", () => {
  // If the calls are renamed away this rule silently guards nothing, which is
  // the failure mode every gate in this directory has had at least once.
  for (const call of REJECTING) {
    expect(SOURCE.includes(`await ${call}(`), `${call} is no longer awaited here — re-aim this rule`).toBe(true);
  }
  expect(tryBlocks(SOURCE).length).toBeGreaterThan(0);
});

test("⚠⚠ every awaited stat sits inside a try", () => {
  const guarded = tryBlocks(SOURCE).join("\n");
  const naked: string[] = [];
  for (const call of REJECTING) {
    const total = SOURCE.split(`await ${call}(`).length - 1;
    const inside = guarded.split(`await ${call}(`).length - 1;
    if (inside < total) naked.push(`${call}: ${total - inside} of ${total} awaited outside a try`);
  }
  expect(
    naked,
    "an unreadable path will reject here, and every caller arrives through a voided promise that drops it",
  ).toEqual([]);
});
