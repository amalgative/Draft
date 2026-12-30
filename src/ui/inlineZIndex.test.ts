import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";

/**
 * ⚠⚠⚠ **AN INLINE STYLE IS NOT IN THE STYLESHEET, SO A GUARD THAT READS THE
 * STYLESHEET IS MEASURING A NUMBER THAT IS NOT IN FORCE.**
 *
 * `uiselPopupOutstacksTheGate.test.ts` compares `.uisel-popup` (10000) against
 * the vendored licence gate (9999) by reading two CSS files. It passed — and
 * `ContextMenu.tsx` carries the class `uisel-popup` **and** an inline
 * `zIndex: 321`. Inline beats a class, so the computed value was 321, the
 * stylesheet's 10000 was never applied, and `.tooltip` at 9000 painted over a
 * menu the drafter had opened on purpose.
 *
 * ⚠ **I asserted the opposite to two other repositories.** I grepped
 * `ContextMenu.tsx` for `uisel-popup`, found the class, and reported that Draft
 * "sets no inline z-index". I had not grepped for `zIndex`. The Sequence session
 * measured all five Amalgative apps and found 320/321 in every one of them.
 *
 * ## What this file guards, and why it is a REGISTER rather than a rule
 *
 * There is no rule that says an inline z-index is wrong — `CanvasStack` computes
 * one per canvas and that is the correct design. What is wrong is an inline
 * z-index nobody DECIDED about, sitting invisibly beneath a stylesheet everyone
 * reads. So this enumerates every site and requires each to be written down.
 *
 * Adding, removing or changing one fails here, and the fix is to update the
 * register with a reason — which is the decision the last one skipped.
 *
 * ⚠ It asserts the exact SET, not a count. A count can stay right while one site
 * moves and another appears; see the handoff on counting words.
 */

/** Recursively list every source file that could carry an inline style. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) {
      sources(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

/**
 * ⚠ **Comment lines are skipped by their PREFIX, not by stripping.**
 *
 * A stripper is the obvious approach and it is the dangerous one here: eating
 * from `//` to end-of-line also eats the `//` inside a URL, and over-stripping
 * would HIDE a real site — a false green, which is the wrong direction for a
 * guard to be wrong in. Every block comment in this codebase is ` * `-prefixed,
 * so a prefix test is both sufficient and incapable of removing code.
 *
 * ⚠ This matters immediately: `ContextMenu.tsx`'s new comment says the word
 * `zIndex` while explaining the defect. A guard that could not tell prose from
 * code would find it there. Proved below on a fixture rather than assumed.
 */
const isCommentLine = (line: string): boolean => {
  const t = line.trim();
  return t.startsWith("*") || t.startsWith("//") || t.startsWith("/*");
};

interface Site {
  readonly where: string;
  readonly value: string;
}

function inlineZIndexSites(root: string): Site[] {
  const found: Site[] = [];
  for (const file of sources(root).sort()) {
    const lines = (readFileSync(file, "utf8") as string).split("\n");
    lines.forEach((line, i) => {
      if (isCommentLine(line)) return;
      const m = /\bzIndex:\s*([^,}\n]+)/.exec(line);
      if (!m) return;
      found.push({ where: `${file.replace(`${root}/`, "")}:${i + 1}`, value: m[1].trim() });
    });
  }
  return found;
}

/**
 * ⚠⚠ **THE REGISTER. Every inline z-index in `src/`, and why it is one.**
 *
 * A new entry here is not a failure — it is a decision being recorded. What the
 * guard refuses is an entry that appears without one.
 */
const REGISTER: Record<string, string> = {
  // Above `.uisel-popup` (10200), not level with it: among equal z-indexes DOM
  // order decides and nobody decided that. Inline because the backdrop has no
  // class of its own, and the menu's own class says 10200 — which is exactly
  // the trap this file exists for.
  // ⚠ Line numbers moved 2026-10-07 when the menu learnt a `choices` row (the
  // ribbon's icon size and dock); the two values did not.
  // ⛔ VALUES moved later on 2026-10-07, 10001/10002 -> 10201/10202, and the
  // lines 115/130 -> 119/134 for the comment saying so: the file chooser rose
  // above the licence gate (10000), `.tooltip` above it (10100) and
  // `.uisel-popup` to 10200, and the menu the chooser opens on a right-click
  // stays above all three.
  "ui/common/ContextMenu.tsx:121": "10201",
  "ui/common/ContextMenu.tsx:136": "10202",
  // ⚠ COMPUTED, not a literal — one per canvas in the stack (1-4). The correct
  // use of an inline z-index, and the reason this file is a register and not a
  // ban.
  "engine/render/CanvasStack.ts:53": "String(z)",
  // The command line's own internal layering, all beneath `.uisel-popup`'s 300
  // -> 10000 so a dropdown opened from it still covers it. Re-pinned
  // 286/347/462 -> 297/361/476 for the window ceiling's lines above them
  // (fix/066-small-five), and 297/361/476 -> 330/394/509 for `withoutLiveEcho`
  // above them (fix/068-drive-findings), and 330/394/509 -> 337/401/516 for the
  // log scroll following what is SHOWN (fix/082), and 337/401/516 -> 373/437/552
  // for the suggestions DERIVED at render and `enterChoice` above them
  // (fix/089), 552 -> 564 for multi-line wrapped prompt row above it, and +3
  // lines for IME composition guards in CommandLine.tsx; values are unchanged.
  "ui/CommandLine.tsx:386": "100",
  "ui/CommandLine.tsx:450": "100",
  "ui/CommandLine.tsx:577": "100",
  // The 3D corner widget, layered against the canvases it sits on: the toggle
  // button (6) above the panel (5) so a panel can never cover its own switch,
  // and the RESIZE HANDLE at 6 for the same reason as the button — it sits over
  // the panel's own edge, and at 5 the 3D canvas underneath would take the drag.
  // ⚠ Line-pinned, so a COMMENT above any of them moves all three. Re-pinned
  // 2026-09-01 when the toggle's label swapped to naming the current mode; the
  // VALUES are unchanged, which is what the diff has to show before a bump here
  // is a re-pin rather than a decision nobody wrote down. Re-pinned again in
  // DRIVE ND1 (+10: the toggle's right offset clears the graph palette), values unchanged.
  "ui/Corner3D.tsx:367": "6",
  "ui/Corner3D.tsx:549": "5",
  "ui/Corner3D.tsx:622": "6",

  /**
   * §17.7's node-graph WINDOW, which floats over the drawing and is moved by
   * hand (added 2026-09-02).
   *
   * ⚠⚠ **400, and it was 60 for about an hour.** The window began confined to
   * the drawing pane, where sitting BELOW the command line was right: a window
   * that covered the one surface every command is driven from would have made
   * the application unusable until it was moved. It is now portalled to the
   * document and floats over the whole app, and that argument stops being
   * coherent — a window a drafter can drag anywhere will sometimes be over
   * something, and the answer is that they drag it away.
   *
   * ⚠ So: above the panels (300) and the command line (100), below §11's
   * tooltips (10100) and context menus (10201), so a right-click over the window
   * still opens a menu ON it rather than behind it.
   *
   * ⛔ **And below every modal and the file chooser — which it was NOT until
   * 2026-10-06**, when `.modal-backdrop` was 100 and `.filedlg-backdrop` 110.
   * PUBLISH is one of these windows and opens choosers, and its PDF chooser
   * opened UNDERNEATH it. The modal layers rose to 500/510 rather than this
   * falling; the block at the end compares the numbers. Re-pinned 139 -> 140
   * for a comment line, value unchanged. (The chooser is 10000 since
   * 2026-10-07, above the licence gate; this window is still below it.)
   *
   * ⚠ Inline rather than in `tokens.css` because the element is positioned from
   * stored coordinates in the same style object; splitting the stacking away
   * from the placement would put one window's geometry in two files.
   */
  "ui/FloatingWindow.tsx:233": "400",
  /**
   * ⛔⛔ **10, and without it the in-place text editor is UNCLICKABLE.**
   *
   * `CanvasStack` gives its three layers `zIndex: 1, 2, 3`. The editor's
   * `<textarea>` is `position: absolute` with no z-index, so it stacked BENEATH
   * every one of them — **it received keystrokes only because `focus()` is
   * called on it in code, and every pointer event went to the interaction
   * canvas.**
   *
   * ⚠⚠ Two consequences, and the second hid the first: a drafter could not click
   * to move the caret inside their own text, and a RIGHT-click never reached the
   * textarea — so **WebKit's spelling suggestions could not appear** and the
   * pane's own handler ended the command instead, committing the edit.
   * *§358 asked for corrections on right-click and they were unreachable by
   * construction.*
   *
   * ⚠ Inline rather than in `tokens.css` for `FloatingWindow`'s reason: the
   * element is positioned from computed drawing coordinates in the same style
   * object, so splitting the stacking away from the placement would put one
   * editor's geometry in two files.
   *
   * ⚠ 10 rather than 4: above the whole canvas stack with room for a layer to be
   * added, and far below `ContextMenu`, which must still cover it.
   */
  "ui/InPlaceTextEditor.tsx:132": "10",
  /**
   * ⛔ fix/114 (2026-10-31): a FLOATING TOOLBAR's place in the pile — 1, plus its
   * rank among the palettes pressed so far, so the one pressed last is on top.
   *
   * ⚠ Inline because it is STATE — it changes on every press — and it is
   * positioned from stored fractions in the same style object, `FloatingWindow`'s
   * reason. It only orders the palettes among THEMSELVES: they live inside
   * `.toolbar-floats`, whose own z-index (90, in `tokens.css`) makes the stacking
   * context, so no rank here can lift a palette over the floating command line
   * (100) or anything outside the drawing area.
   */
  "ui/Toolbars.tsx:690": "1 + z",
  // Floating edit banners and modal backdrop positioned above docked panels (300) and
  // floating windows (400), below file chooser (10000), tooltips (10100), and context menus (10201).
  "ui/BlockEditBanner.tsx:59": "855",
  "bim/ui/BimFamilyEditBanner.tsx:107": "860",
  // Live BIM sheet tab banner floating directly beneath the tab strip, matching
  // the family/block edit banner slot so tab controls stay reachable.
  "bim/ui/BimSheetTabBanner.tsx:65": "858",
  "bim/ui/BimSheetComposerModal.tsx:345": "920",
  // Dialog-first BIM manager modals and Add Spec Sections modal sit above docked
  // panels (300), floating windows (400), and banners (860), below chooser (10000).
  "bim/ui/AddSpecSectionsModal.tsx:261": "1000",
  "bim/ui/BimCreateViewModal.tsx:249": "1000",
  "bim/ui/BimExportModal.tsx:210": "1000",
  "bim/ui/BimLevelsModal.tsx:452": "1000",
  "bim/ui/BimPhasingModal.tsx:242": "1000",
  "bim/ui/BimQuickDialogs.tsx:496": "1000",
  "ui/panels/materials/ShaderGraphEditorModal.tsx:542": "1000",
  // Shader node context menu opens above the Shader Graph modal backdrop (1000).
  "ui/panels/materials/ShaderGraphEditorModal.tsx:1614": "1100",
  // Floating on-canvas parametric HUD sits above the viewport canvas, below menus/modals.
  "ui/ParametricHudOverlay.tsx:109": "25",
  // Shortcuts cheat-sheet modal sits above dock and floating panels.
  "ui/ShortcutsCheatSheetModal.tsx:150": "1200",
  // Composition guide overlay sits over the Render Studio canvas below compare wipe.
  "ui/viewports/RenderWorkspaceViewport.tsx:4084": "4",
  // Compare A/B wipe overlay sits above composition guide inside Render Studio.
  "ui/viewports/RenderWorkspaceViewport.tsx:4107": "8",
  // Floating BIM tool options bar sits above the 2D canvas, below floating palettes.
  "bim/ui/BimToolOptionsBar.tsx:140": "60",
  // Spec Studio export dropdown popover sits above the viewport body.
  "ui/viewports/SpecWorkspaceViewport.tsx:776": "50",
};

const SITES = inlineZIndexSites("src");
const CSS = readFileSync("src/theme/tokens.css", "utf8") as string;

/** Reads a rule's z-index out of the stylesheet, comments stripped. */
const ruleZ = (selector: string): number => {
  const css = (CSS as string).replace(/\/\*[\s\S]*?\*\//g, "");
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} is gone — this guard is aimed at nothing`).toBeGreaterThan(-1);
  const m = /z-index:\s*(-?\d+)/.exec(css.slice(at, css.indexOf("}", at)));
  expect(m, `${selector} declares no z-index`).not.toBeNull();
  return Number(m![1]);
};

describe("⚠⚠ every inline z-index is one somebody decided about", () => {
  it("⚠ the reader can tell PROSE from code — proved, not assumed", () => {
    // The exact shape in ContextMenu.tsx: the word in a comment explaining the
    // defect, directly above the code it explains.
    const fixture = [
      "/**",
      " * ⚠ It was zIndex: 321, which is under the tooltip.",
      " */",
      "// zIndex: 999 was the old value",
      "  style={{ zIndex: 10002 }}",
    ];
    const code = fixture.filter((l) => !isCommentLine(l));
    expect(code).toHaveLength(1);
    expect(/\bzIndex:\s*([^,}\n]+)/.exec(code[0])![1].trim()).toBe("10002");
  });

  it("⚠ it is reading real files and finding real sites", () => {
    expect(SITES.length, "the sweep found nothing — it is aimed at nothing").toBeGreaterThan(4);
  });

  it("⛔ the SET of inline z-index sites is exactly the register", () => {
    const actual = Object.fromEntries(SITES.map((s) => [s.where, s.value]));
    expect(
      actual,
      "An inline z-index was added, moved or changed. That is not a failure — it is a " +
        "decision that has not been written down. Add it to REGISTER with the reason it " +
        "is inline, or move it into tokens.css. ⚠ An inline value BEATS the class, so a " +
        "guard reading the stylesheet cannot see it; that is how ContextMenu sat at 321 " +
        "under a 9000 tooltip while carrying a class that said 10000.",
    ).toEqual(REGISTER);
  });
});

/**
 * ⚠⚠⚠ **TAKEN FROM THE SCAN, NOT FROM `REGISTER` — and the first version of
 * this file took them from `REGISTER`.**
 *
 * `REGISTER` is a constant written in this test. Ordering assertions that read
 * it are comparing two numbers a test author typed, and they stay green while
 * `ContextMenu.tsx` says anything at all. Reverting the menu to 321 failed only
 * the SET test; every "out-stacks the tooltip" assertion passed, measuring a
 * number that was no longer in the file.
 *
 * **That is the exact mistake this whole file exists because of** — a guard
 * measuring a value that is not the one in force — reproduced inside the guard
 * written to catch it, within the hour. Found by mutation.
 *
 * ⚠ Located by FILE rather than by line, so moving the code does not silently
 * empty this.
 *
 * ⚠⚠ **IN FILE ORDER, NOT SORTED BY VALUE — and the first version sorted.**
 * Sorting names the smaller number "backdrop", which makes
 * *"the backdrop is below its own menu"* true by construction: an assertion
 * that cannot fail. It also hid a mutant. With the menu reverted to 321 the
 * sort relabelled 10001 as the menu, so *"above the licence gate"* went on
 * passing while the real menu sat at 321, under everything.
 *
 * The backdrop is rendered first, so it is the first site in the file. That is
 * a fact about the source this reads, and if the render order ever swaps, the
 * assertion below fails and asks somebody to look — which is what it is for.
 */
const CONTEXT_MENU_SITES = SITES.filter((s) => s.where.startsWith("ui/common/ContextMenu.tsx:")).map(
  (s) => Number(s.value),
);

describe("⛔ the context menu out-stacks what it must", () => {
  it("⚠ both of the context menu's own values were actually FOUND", () => {
    // Without this the two constants below could be `undefined`, and every
    // comparison after them would throw rather than report — or, worse, a
    // future assertion shape would pass on NaN.
    expect(CONTEXT_MENU_SITES, "ContextMenu.tsx no longer has two inline z-indexes").toHaveLength(2);
  });

  const [backdrop, menu] = CONTEXT_MENU_SITES;

  it("⛔ above the TOOLTIP — a menu you opened beats a hover hint", () => {
    const tooltip = ruleZ(".tooltip");
    expect(
      menu,
      `the context menu is ${menu} and .tooltip is ${tooltip} — a hover hint paints over ` +
        "a menu the drafter opened on purpose. ⚠ elementFromPoint will tell you otherwise: " +
        "the tooltip is pointer-events:none, so it answers what receives the pointer, not " +
        "what is painted. Both sit in the ROOT stacking context, so the numbers decide.",
    ).toBeGreaterThan(tooltip);
    expect(backdrop).toBeGreaterThan(tooltip);
  });

  it("⛔ above the licence gate, for the same reason `.uisel-popup` is", () => {
    const gate = /z-index:\s*(\d+)/.exec(
      (readFileSync("src/licensing/ui/licensing.css", "utf8") as string).slice(
        (readFileSync("src/licensing/ui/licensing.css", "utf8") as string).indexOf(".lic-overlay {"),
      ),
    );
    expect(menu).toBeGreaterThan(Number(gate![1]));
  });

  it("⚠ above `.uisel-popup` and NOT level with it — a tie is decided by DOM order", () => {
    const popup = ruleZ(".uisel-popup");
    expect(menu).toBeGreaterThan(popup);
    expect(backdrop).toBeGreaterThan(popup);
  });

  it("⛔ the backdrop is BELOW its own menu — a real comparison, not a sorted one", () => {
    expect(
      backdrop,
      `the backdrop is ${backdrop} and the menu it belongs to is ${menu} — the click-away ` +
        "layer would cover the menu it exists to dismiss, and every item would be dead",
    ).toBeLessThan(menu);
  });

  /**
   * ⚠⚠⚠ **THE MECHANISM, not the instance — contributed by the Redline session.**
   *
   * A register catches a NEW inline z-index, but it accepts one the moment
   * somebody writes a reason for it. That is right for `CanvasStack`, and wrong
   * for the specific case that caused all of this: **an element carrying a class
   * that declares its own z-index, and an inline value silently overriding it.**
   * There the class is dead — it says 10000, the browser uses the inline number,
   * and every later reader takes the stylesheet at its word.
   *
   * So: any file that puts an element in `.uisel-popup` must not give it an
   * inline z-index BELOW what that class declares. Aimed at the mechanism rather
   * than at 321, so it holds for the next component too.
   *
   * ⚠ Redline solved the same problem by moving its values into `tokens.css` and
   * refusing inline z-indexes on `uisel-popup` outright. That is the cleaner
   * fix. Draft keeps them inline because the backdrop has no class of its own,
   * and pays for it with this assertion.
   *
   * ⚠⚠⚠ **SELECTED BY APPLYING THE CLASS, NOT BY MENTIONING IT — and the first
   * version of this tested for the bare string.**
   *
   * Draft has four files containing `uisel-popup` and only three put it on an
   * element. `FileChooser.tsx` does `document.querySelector(".uisel-popup")` —
   * it QUERIES the class and applies nothing — so a perfectly legitimate inline
   * z-index in it would have been refused by a rule that greps for the word.
   *
   * ⚠ Nothing was failing: no file that merely queries the class has an inline
   * z-index today. It was a false positive **waiting**, and it is my own
   * sentence arriving from the other side — *a release tool whose failure mode
   * is blocking a good release is worse than the leak it stops.* The same is
   * true of a guard.
   *
   * ⚠ Caught by the Redline session tripping over it in its own port of this
   * rule. The boundary is a GREEN mutant below rather than an argument.
   */
  const APPLIES_CLASS = /className\s*=\s*[{]?["'`][^"'`]*uisel-popup/;

  it("⛔ nothing APPLYING `uisel-popup` sits BELOW what that class declares", () => {
    const popup = ruleZ(".uisel-popup");
    const offenders: string[] = [];
    for (const site of SITES) {
      const file = `src/${site.where.split(":")[0]}`;
      if (!APPLIES_CLASS.test(readFileSync(file, "utf8") as string)) continue;
      const n = Number(site.value);
      if (Number.isFinite(n) && n < popup) offenders.push(`${site.where} = ${site.value}`);
    }
    expect(
      offenders,
      `.uisel-popup declares ${popup}, and an INLINE z-index beats a class — so these ` +
        "elements carry a class whose number is never applied. The class reads as the " +
        "answer and is dead. Either raise the inline value or move it into tokens.css.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **THE BOUNDARY, AS A TEST RATHER THAN AN ARGUMENT.** The rule above must
   * fire on a file that PUTS an element in `uisel-popup`, and must not fire on
   * one that only names the selector. Both halves, because a selector tested
   * only on the positive case cannot be distinguished from `includes()`.
   */
  it("⚠ the selector tells APPLYING the class from naming it", () => {
    const applies = (src: string) => APPLIES_CLASS.test(src);
    expect(applies('<div className="uisel-popup context-menu">')).toBe(true);
    expect(applies("<div className={`uisel-popup ${extra}`}>")).toBe(true);
    // ⛔ FileChooser's real shape — it queries the class and applies nothing.
    expect(applies('if (document.querySelector(".uisel-popup")) return;')).toBe(false);
    expect(applies("// reuses the square `.uisel-popup` styling shared by Select")).toBe(false);
    expect(applies('expect(NUMBER_OF(TOKENS, ".uisel-popup")).toBeGreaterThan(0);')).toBe(false);

    // And against the real tree: exactly three files apply it, and the one that
    // only queries it is excluded.
    const of = (f: string) => applies(readFileSync(f, "utf8") as string);
    expect(of("src/ui/common/ContextMenu.tsx")).toBe(true);
    expect(of("src/ui/common/Select.tsx")).toBe(true);
    expect(of("src/ui/common/SizeSelect.tsx")).toBe(true);
    expect(of("src/ui/common/FileChooser.tsx"), "FileChooser only QUERIES the class").toBe(false);
  });

  /**
   * ⚠ The register holds STRINGS read out of the source. If someone writes
   * `zIndex: "10002"` or a template, `Number` gives NaN and every comparison
   * above silently passes — NaN fails them all as false, so `toBeGreaterThan`
   * would throw, but a future `toBeLessThan`-shaped assertion would not. Pinned.
   */
  it("⚠ the two values really are numbers, so the comparisons above mean something", () => {
    expect(Number.isFinite(backdrop)).toBe(true);
    expect(Number.isFinite(menu)).toBe(true);
  });
});

/**
 * ⛔⛔ **A CHOOSER OPENED FROM A FLOATING WINDOW RENDERED UNDERNEATH IT.**
 *
 * Found by the PM driving the built app, 2026-10-06: Publish with an unsaved
 * list opened the PDF save chooser BEHIND the Publish window — the chooser's
 * folder list and location bar hidden, only its name field, Save and Cancel
 * peeking out below. `FloatingWindow` is inline 400; `.modal-backdrop` was 100
 * and `.filedlg-backdrop` 110. `chooserBackdropStacks.test.ts` compared the
 * chooser with the modal backdrop only, so the window it never named sat over
 * both.
 *
 * ⚠ The floating window's number is taken from the SCAN, for this file's own
 * reason (see `CONTEXT_MENU_SITES`): a constant typed here would stay green
 * while `FloatingWindow.tsx` said anything at all.
 *
 * ⚠ The numbers decide because every party is in the ROOT stacking context:
 * the window is portalled to `document.body` and positioned fixed, and the
 * chooser and the modals are fixed under `#root`, which creates no context
 * (`html, body, #root` and `.app` set no z-index, transform, filter or
 * opacity). The portal is asserted below rather than assumed.
 */
const FLOATING_SITES = SITES.filter((s) => s.where.startsWith("ui/FloatingWindow.tsx:")).map((s) => Number(s.value));

describe("⛔ a chooser or modal opened from a floating window stacks ABOVE it", () => {
  it("⚠ the floating window's one inline z-index was actually FOUND, and is a number", () => {
    expect(FLOATING_SITES, "FloatingWindow.tsx no longer has one inline z-index").toHaveLength(1);
    expect(Number.isFinite(FLOATING_SITES[0])).toBe(true);
  });

  it("⛔ the FILE CHOOSER is above the floating window — Publish's PDF… / Browse… / Save As…", () => {
    const chooser = ruleZ(".filedlg-backdrop");
    const floating = FLOATING_SITES[0];
    expect(
      chooser,
      `.filedlg-backdrop is ${chooser} and FloatingWindow is ${floating} — a chooser opened ` +
        "from PUBLISH paints under the window that asked for it",
    ).toBeGreaterThan(floating);
  });

  it("⛔ every MODAL is above the floating window — a floating window is not modal, a modal is", () => {
    const modal = ruleZ(".modal-backdrop");
    expect(
      modal,
      `.modal-backdrop is ${modal} and FloatingWindow is ${FLOATING_SITES[0]} — a dialog ` +
        "opened while a floating window is up paints under it",
    ).toBeGreaterThan(FLOATING_SITES[0]);
  });

  it("⚠ the order is window < modal < chooser < tooltip, with no ties", () => {
    // The chooser is opened BY modals (Plot's PDF…), so it stays above them;
    // the tooltip names the chooser's own buttons, so it stays above that.
    const order = [FLOATING_SITES[0], ruleZ(".modal-backdrop"), ruleZ(".filedlg-backdrop"), ruleZ(".tooltip")];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size, "a TIE is decided by DOM order, which nobody decided").toBe(4);
  });

  it("⚠ the window really is in the ROOT stacking context: fixed, and portalled to document.body", () => {
    const code = (readFileSync("src/ui/FloatingWindow.tsx", "utf8") as string)
      .split("\n")
      .filter((l) => !isCommentLine(l))
      .join("\n");
    expect(code).toMatch(/return createPortal\(/);
    expect(code).toMatch(/document\.body,?\s*\)/);
    expect(code).toMatch(/position:\s*"fixed"/);
  });

  it("⚠ PUBLISH really is a floating window, and really does open choosers", () => {
    // The two facts the defect needed. If either stops being true, this block
    // is guarding a window that no longer opens anything — say so.
    const src = readFileSync("src/ui/PublishWindow.tsx", "utf8") as string;
    expect(src).toContain("<FloatingWindow");
    expect(src).toMatch(/await pickSavePdf\(/);
  });
});
