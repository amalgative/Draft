import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **THE GATE'S LANGUAGE CHOOSER MUST BE OPENABLE.**
 *
 * `Select` portals its list to `document.body`, so it competes in the ROOT
 * stacking context with whatever opened it. The licence gate is
 * `position: fixed; inset: 0; z-index: 9999` with an OPAQUE background — so a
 * list at 300 opened, stayed in the DOM, and painted entirely behind it. The
 * trigger focused, nothing appeared, and it read as a dead control.
 *
 * ⚠⚠ **It is the ONE control a reader who does not read English can reach
 * before accepting a legal agreement.** `LicenseGate` wraps the whole
 * application, so a chooser that cannot be opened is a consent problem rather
 * than a cosmetic one — and it is the SECOND defect found on that control in a
 * day. The first was it displaying *"Select…"* for a withdrawn language.
 *
 * ## ⚠ Why a test that reads CSS, which is not something this repo does often
 *
 * There is no DOM test environment here, so nothing can render the gate and
 * measure it. What CAN be checked mechanically is the root cause: **two files
 * choosing z-indexes with no shared scale.** One is Draft's own
 * `theme/tokens.css`; the other is VENDORED from `amalgative-support/licence`
 * and cannot be edited here. Reading both and comparing is the only check that
 * fails when either side moves.
 *
 * ⚠ A shared token would make this test unnecessary, and that is the better
 * fix. It was not taken because the gate's value lives in the vendored module,
 * so the token has to be readable from there — a change to the shared licence
 * module rather than to Draft. Recorded so the reason is not re-derived.
 */

/**
 * ⛔⛔ **WHAT THIS GUARD CANNOT SEE, AND IT SAT GREEN OVER THE DEFECT.**
 *
 * It reads STYLESHEETS. **An inline style is not in a stylesheet**, and an
 * inline style beats a class. `ContextMenu.tsx` carried
 * `className="uisel-popup"` with an inline `zIndex: 321`, so the computed value
 * was 321 while this file compared 10000 against 9999 and passed — green about
 * an element three orders of magnitude below where it claimed to be.
 *
 * Proved rather than asserted: restoring the inline 321 turns five assertions
 * in `inlineZIndex.test.ts` red and leaves all five here GREEN.
 *
 * ⚠⚠ **A guard blind in the direction it is pointed is worse than none, because
 * it answers the question people stop asking.** Found by the Sequence session
 * in its own tree, and the class-level version of the point is the Redline
 * session's. `inlineZIndex.test.ts` covers the inline half; this file is still
 * the right instrument for the two-files-picking-numbers problem it was
 * written for, and is kept for that.
 */

/**
 * ⚠⚠ **COMMENTS STRIPPED FIRST, and the first version of this did not.**
 *
 * The `.uisel-popup` rule now carries a long comment that QUOTES the gate's
 * `z-index: 9999` while explaining why the number moved. The first draft read
 * that quote and reported the popup as 9999 — the guard measured my own prose
 * and failed a correct fix. `sourceScan.ts` exists in this repo for the same
 * class of mistake, and the rule it teaches is the one applied here: a scanner
 * that can be fooled by a comment needs a case that PROVES it is not.
 */
const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

const NUMBER_OF = (rawCss: string, selector: string): number => {
  const css = stripComments(rawCss);
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} is gone — this guard is aimed at nothing`).toBeGreaterThan(-1);
  const block = css.slice(at, css.indexOf("}", at));
  const m = /z-index:\s*(-?\d+)/.exec(block);
  expect(m, `${selector} no longer declares a z-index`).not.toBeNull();
  return Number(m![1]);
};

const TOKENS = readFileSync(new URL("../theme/tokens.css", import.meta.url), "utf8") as string;
const GATE_CSS = readFileSync(
  new URL("../licensing/ui/licensing.css", import.meta.url),
  "utf8",
) as string;

describe("⚠⚠ a dropdown opened on the licence gate is visible", () => {
  it("⚠⚠ the reader is not fooled by a z-index quoted in a COMMENT", () => {
    // The exact shape that broke the first draft: prose naming another layer's
    // number, inside the rule being measured.
    const fixture = `
      .thing {
        /* ⚠ It was z-index: 300, and the gate is z-index: 9999. */
        z-index: 10000;
      }`;
    expect(NUMBER_OF(fixture, ".thing")).toBe(10000);
  });

  it("⚠ both files are being read, and both still declare what we compare", () => {
    expect(TOKENS.length, "tokens.css read as nothing").toBeGreaterThan(1000);
    expect(GATE_CSS.length, "licensing.css read as nothing").toBeGreaterThan(500);
    expect(GATE_CSS, "the gate is no longer a full-bleed overlay").toContain("position: fixed");
  });

  it("⛔ .uisel-popup out-stacks the gate overlay", () => {
    const popup = NUMBER_OF(TOKENS, ".uisel-popup");
    const gate = NUMBER_OF(GATE_CSS, ".lic-overlay");
    expect(
      popup,
      `.uisel-popup is ${popup} and .lic-overlay is ${gate} — a Select opened on the ` +
        "licence gate renders BEHIND it, which is the one control a reader who does " +
        "not read English must use before accepting the agreement",
    ).toBeGreaterThan(gate);
  });

  it("⚠ and above the tooltip layer — a menu you opened beats a hover hint", () => {
    expect(NUMBER_OF(TOKENS, ".uisel-popup")).toBeGreaterThan(NUMBER_OF(TOKENS, ".tooltip"));
  });

  /**
   * ⚠ The gate's number is VENDORED. If it rises above the popup's, this fails
   * here rather than in a screenshot nobody takes — and the fix belongs
   * upstream in `amalgative-support/licence`, not in Draft.
   */
  it("⚠ the gate's own value is where we think, so a change upstream is felt", () => {
    expect(NUMBER_OF(GATE_CSS, ".lic-overlay")).toBe(9999);
  });
});
