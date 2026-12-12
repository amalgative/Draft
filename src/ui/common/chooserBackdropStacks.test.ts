import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⚠⚠ **THE FILE CHOOSER MUST STACK ABOVE THE DIALOG THAT OPENED IT.**
 *
 * Every modal in the app shares `.modal-backdrop`, which carries ONE `z-index`.
 * Among equals the DOM order decides — and `App` mounts `FileDialog` at line
 * 1212, before `NewFileDialog` and `PlotPreview`. **So a dialog that opened the
 * chooser covered it.** Driven on `:98` 2026-08-13 while checking font
 * embedding: pressing `Plot…` left the save chooser visible only as a sliver
 * down the left edge, still taking keystrokes, looking exactly as though the
 * button had done nothing. The PDF was written by typing a name blind.
 *
 * A file dialog is always a NESTED request — something else asked for it — so it
 * belongs above whatever asked.
 *
 * ## Why this is a test about a STYLESHEET
 *
 * ⚠⚠ **Nothing in either repo renders CSS.** `FileChooser` has no DOM in this
 * suite, so no assertion here can observe a stacking order; and the Editor's
 * first port of this component forgot the stylesheet altogether, rendering every
 * row as run-together text **with five green gates saying nothing**. The rule
 * therefore has to be checked as a rule.
 *
 * ⚠ It reads `tokens.css` as text rather than parsing it, which is crude and
 * honest: what it can catch is the rule going missing or falling below the
 * layer it must beat, which is what actually happened.
 */

const CSS = decodeURIComponent(new URL("../../theme/tokens.css", import.meta.url).pathname);

function zIndexOf(selector: string): number | null {
  const css = readFileSync(CSS, "utf8") as string;
  // The first `z-index` inside the rule block for this exact selector.
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return null;
  const end = css.indexOf("}", at);
  const block = css.slice(at, end);
  const m = block.match(/z-index:\s*(-?\d+)/);
  return m ? Number(m[1]) : null;
}

describe("the chooser's backdrop", () => {
  test("⚠ has a rule at all — the Editor's port once shipped without the stylesheet", () => {
    expect(zIndexOf(".filedlg-backdrop")).not.toBeNull();
  });

  test("⚠⚠ stacks ABOVE the plain modal backdrop it would otherwise tie with", () => {
    const chooser = zIndexOf(".filedlg-backdrop");
    const modal = zIndexOf(".modal-backdrop");
    expect(modal).not.toBeNull();
    // A TIE is the defect: among equals the DOM order decides, and the chooser
    // is mounted first.
    expect(chooser!).toBeGreaterThan(modal!);
  });

  test("⚠ and still BELOW the tooltip layer, which must stay over everything", () => {
    const chooser = zIndexOf(".filedlg-backdrop");
    const tooltip = zIndexOf(".tooltip");
    expect(tooltip).not.toBeNull();
    expect(chooser!).toBeLessThan(tooltip!);
  });

  test("⚠ the component names the hook the rule targets", () => {
    // The two halves live in different files and neither compiles the other, so
    // a rename on one side is silent. This is the seam.
    const tsx = readFileSync(
      decodeURIComponent(new URL("./FileChooser.tsx", import.meta.url).pathname),
      "utf8",
    ) as string;
    expect(tsx).toContain("filedlg-backdrop");
  });
});
