import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **A PLAIN JSX TEXT CHILD — the hole that hid an entire dialog.**
 *
 * `<strong>New Drawing</strong>` reaches every drafter who opens the dialog, and
 * on 2026-08-27 **nothing in this repository could see it**. Measured with
 * `censusOf` itself:
 *
 * | shape | census rows |
 * |---|---|
 * | `const msg = "That name is far too long."` | 1 |
 * | `<button aria-label="Close the 3D view" />` | 1 |
 * | `<strong>New Drawing here now</strong>` | **0** |
 *
 * `censusOf("src/ui/NewFileDialog.tsx", …)` returned **ZERO ROWS** for a file
 * holding about **thirty** drafter-facing strings — every heading, label, hint
 * and button in the New Drawing dialog — because a dialog is built out of text
 * children. **A whole surface was invisible while the census reported a number
 * that looked like the truth.**
 *
 * ⚠ **PROVEN, not argued.** Putting `BlocksPanel`'s empty state back to prose
 * fails the case below naming `ui/panels/BlocksPanel.tsx:65`. Restored, green.
 *
 * This closes that half. `literalRenderedAttrs.test.ts` closes the attribute
 * half; the two together are why `ui/` can now be measured at all.
 *
 * ## ⚠⚠ TWO SHAPES THESE THREE GUARDS STILL DO NOT COVER — measured, not feared
 *
 * Found by DRIVING on 2026-08-27, after all three guards were green:
 *
 * | shape | example | why no guard sees it |
 * |---|---|---|
 * | a literal in a JSX EXPRESSION CONTAINER | `{has ? \`${n} selected\` : "Current"}` in `PropertiesBar` | not an attribute, not a `>text<` child. It read *"Current"* beside a French *Échelle* |
 * | a DOM assignment | `host.textContent = "3D view unavailable…"` in `View3D` | React never renders it, so no JSX shape matches |
 *
 * ⚠ **Both were then swept by hand and the tail is nearly empty**: every prose
 * literal in `ui/*.tsx` was listed, minus the ones that are arguments to `t(`
 * and the two shapes above already guarded. **424 candidates, of which exactly
 * THREE were real** — the two above and one more — and the rest are event names
 * (`layout:changed`), CSS values (`var(--text-dim)`, `1px solid`), key names
 * (`Escape`, `Tab`) and UNDO LABELS.
 *
 * ⚠⚠ **A guard was NOT written for them, deliberately.** At three real strings
 * in 424 candidates the exemption list would be the guard, and this repository's
 * own rule is that every entry on such a list is a hole. **The sweep is recorded
 * here instead so the next reader knows it was done and what it cost** — and if
 * the ratio ever changes, the scan is four lines of `sourceLiterals`.
 *
 * ## ⚠ Three exemptions, and each is a real case rather than a convenience
 *
 * | exempt | why |
 * |---|---|
 * | an ALL-CAPS run — `VERSION`, `MSPACE`, `DXF`, `TOOLPALETTE Add` | a TYPED command name or a file format. Canonical in every language; translating one would name a word the parser rejects |
 * | `commandIcons.tsx` | `<text …>DXF</text>` inside SVG icons — format names, and the census excludes this file for the same reason |
 * | a line that is TypeScript, not JSX | `q.x >= rect.minX && q.x <= rect.maxX` reads as `>…<` to any regex. Excluded by requiring the `>` to close a TAG |
 *
 * ## ⚠⚠ What it cannot see, written down beside it
 *
 * - **`src/ui/` only**, and not `ui/common` — that is PORTABLE and may import
 *   nothing outside itself (`docs/internal/SHARED_UI_I18N.md`).
 * - **One line at a time.** A sentence wrapped across lines with no tag between
 *   is seen as its fragments; each fragment is still judged, so prose is still
 *   caught — but the QUOTED text in a failure may be a fragment.
 * - **Nothing about the KEY.** `{t("nope.nope")}` passes here; `i18n.test.ts`
 *   owns whether a key exists.
 */

/**
 * A text child, in the TWO places one appears.
 *
 * ⚠ The second pattern is not a refinement — it is a whole case the first cannot
 * reach. A sentence wrapped across lines continues at the START of a line with
 * no preceding `>` at all: `        No versions yet. <b>VERSION</b>`. Written
 * only as "after a `>`", this guard would have been silent on `HistoryPanel`,
 * which is one of the two files it exists to have caught.
 */
const AFTER_TAG = /(?<=[A-Za-z0-9"'}\s\/])>([^<>{}=]*[A-Za-z]{2}[^<>{}=]*)</g;
/**
 * ⚠⚠ **The first version of this was `^\s*([A-Za-z][^<>{}=]*)<` and it listed 53
 * offenders, EVERY ONE TypeScript**: `let timer: ReturnType<`,
 * `chrome: Partial<`, `const KIND_COLOR: Record<`. A generic parameter opens
 * with `<` exactly like a tag does.
 *
 * So the `<` has to be shown to open an INLINE TAG. That is the whole difference
 * between a guard and a list of false positives, and it took the guard's own
 * first run against the real tree to find it.
 */
const LINE_START = /^\s*([A-Z][^<>{}=:()]*?)\s*<(?:b|i|em|code|strong|span|a)[ >]/g;

/** ALL-CAPS runs are typed command names and file formats — canonical. */
const CANONICAL = /^[A-Z][A-Z0-9]*(?:\s+[A-Za-z0-9]+)*$/;

function drafterFacing(value: string): boolean {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < 3) return false;
  if (!/[A-Za-z]{2}/.test(text)) return false;
  // A lone lower-case token is a css class or an attribute value.
  if (/^[a-z0-9-]+$/.test(text)) return false;
  if (CANONICAL.test(text)) return false;
  // ⚠ An operator means this was a comparison, not a tag.
  if (/[=&|]/.test(value)) return false;
  // ⚠⚠ And BRACKETS mean it was code. `(drafting as Record<string, unknown>)[head]
  // as Record<…>` reads as `>)[head] as Record<` to any regex and carries no
  // operator inside the capture — it slipped the line above on the first run.
  if (/[[\];]/.test(value)) return false;
  /**
   * ⚠⚠ **A capture that OPENS with a closing bracket is the tail of a type
   * annotation, never a text child.** `async function f(install: () =>
   * Promise<void>): Promise<void> {` reads as `>): Promise<` to any regex: the
   * `>` closes a generic, the `<` opens the next one, and the text between
   * carries no operator and no square bracket, so it slipped every rule above.
   *
   * ⚠ **Found by WIDENING the root to `src/updater/`, not by looking again** —
   * `src/ui/` happens to contain no such signature. A detector's clean run is a
   * fact about what it was pointed at.
   *
   * ⚠ Parentheses are NOT banned outright, deliberately: *Fit (best)* and
   * *Layers (3)* are real labels, and the square-bracket rule above is already
   * as broad as this class can safely be.
   */
  if (/^\s*[)\]}]/.test(value)) return false;
  return true;
}

/**
 * ⚠⚠⚠ **A CHILD ALONE ON ITS LINE — the shape the two patterns above cannot
 * reach, and the header used to claim they could.**
 *
 * The note above said a wrapped sentence *"is seen as its fragments; each
 * fragment is still judged, so prose is still caught"*. **That is false when the
 * fragment IS the whole child**, which is what happens the moment a tag's
 * attributes wrap:
 *
 * ```
 * <button className="btn" onClick={onClose}>
 *   Close
 * </button>
 * ```
 *
 * `Close` carries no `>` before it and no inline tag after it, so `AFTER_TAG`
 * and `LINE_START` both pass over it in silence. It is the ORDINARY formatting
 * of any button with more than one attribute, and it hid `Close` and
 * `Apply to Layout` in the plot dialog's footer — **read in English off a French
 * screen on 2026-08-28**, with `t()` calls on the lines either side of them.
 *
 * ⚠ **The previous line must CLOSE A TAG.** That is what says this is JSX and
 * not an array element, an enum member or a wrapped argument — all of which are
 * also a capitalised word alone on a line. Without it the first run listed type
 * members and object keys.
 *
 * ⚠⚠ **`/>` COUNTS, and excluding it was this guard's own first-run bug.** The
 * reasoning that a self-closing tag has no children is true and beside the
 * point: the text is the child of the ENCLOSING element, and the sibling above
 * it merely happens to close itself. Written as `[^/]>$` this missed
 * `ColorField`'s `None`, which sits under a `<span … />` swatch — **and `/>` is
 * the one line-ending in this repository that cannot be anything but JSX**, so
 * it is the safest of the three to admit, not the one to exclude.
 *
 * ⚠ `=>` is excluded, and for the opposite reason: an arrow function whose body
 * begins on the next line is not JSX at all.
 */
const WHOLE_LINE = /^[A-Z][A-Za-z0-9 ,.'’!?&/()—…«»–{}-]*$/;

/** Both single-line patterns, over one line. */
const childrenOf = (line: string): string[] => [
  ...[...line.matchAll(AFTER_TAG)].map((m) => m[1]),
  ...[...line.matchAll(LINE_START)].map((m) => m[1]),
];

/**
 * The third shape, which needs the line BEFORE it and so cannot join the two
 * above. ⚠ `prev` is the previous line, trimmed.
 */
/**
 * ✅ **EMPTY, and it stays declared.** It held `ColorField.tsx`'s `None` and
 * `Custom…` until 2026-08-28, when both moved onto a required `ColorFieldText`
 * prop — `ui/common`'s standing contract of *required, no English default,
 * parameterised ones as FUNCTIONS* — and Redline's half landed with them.
 *
 * ⚠⚠ **The blast radius was FOURTEEN call sites across four Redline files, and
 * the note here said "four Redline call sites".** It meant four FILES. Nothing
 * checks a number written in prose, so it read as settled for a day and made
 * the job look a third of its actual size. **Count it, do not recall it:**
 * `grep -rc '<ColorField' src/ui/ --include=*.tsx | grep -v ':0'` in Redline.
 *
 * ⚠⚠ **A portable component's blast radius is its CALLERS, and an UNGATED file
 * is not therefore a free one.** `ColorField.tsx` is held byte-identical by no
 * drift test at all — the copy to Redline is discipline, not a gate — so
 * nothing would have TOLD anyone. That is the lesson worth keeping, and it is
 * why this comment survives the entries it used to explain.
 *
 * ⚠⚠ **`Custom…` was found by WIDENING the punctuation class, not by looking
 * again.** The first class allowed `.`, `,` and `'` but not `…` or an em dash,
 * so a label ending in an ellipsis — which is most of the labels that open
 * something — fell straight through. **Check a character class against the
 * PUNCTUATION this repo actually writes**, the same way `canonicalIsUS` had to
 * be checked against the suffix forms of the words it lists.
 *
 * ⚠ Entries are keyed by path and LINE, never by file name, so an exemption
 * cannot spread to a second string that happens to share a file.
 */
const BLOCKED = new Map<string, string>([]);

/**
 * ⚠⚠ **A LEADING GLYPH hid two more.** `+ New` and `− Delete` are the Layers
 * panel's own buttons, each with a `t()` call in its `title` on the line above
 * — and anchoring the pattern at `[A-Z]` meant the `+` and the `−` made both
 * invisible. **A label that opens with an icon character is a label.**
 *
 * ⚠⚠ **A NAMED set of glyphs, and a required space after it.** The first draft
 * stripped every leading non-alphanumeric and listed **46 offenders, 40 of them
 * `<DockviewReact` and `{/* a comment`** — because `<` and `{` are also
 * non-alphanumeric, and stripping them turns a tag and a comment into a
 * sentence. **Widening a pattern is not the same as widening what it means**;
 * this one names the six characters a BUTTON puts before a word.
 *
 * ⚠ Stripped rather than added to the class so the REPORT still quotes the line
 * as written.
 */
const withoutLeadingGlyph = (text: string): string => text.replace(/^[+\-−×·•]\s+/, "");

const aloneOnLine = (line: string, prev: string): string[] => {
  /**
   * ⚠⚠ **An `{expression}` inside the sentence hid it.** `WHOLE_LINE` has no
   * brace in its class, so `Nothing here matching {format.label}.` — the file
   * chooser's empty listing, English in every language — matched no shape here
   * and was found by reading, 2026-10-03. Each balanced `{…}` is folded to a
   * placeholder before judging, so the WORDS around it are what is asked about.
   * ⚠ Only a BALANCED pair, and only inside a line that still opens with a
   * capital: `{/* a comment` and `{t("x")}` alone on a line stay invisible.
   */
  const text = line.trim().replace(/\{[^{}]*\}/g, "{…}");
  if (!WHOLE_LINE.test(withoutLeadingGlyph(text))) return [];
  // ⚠ Any tag close — `>`, an attribute list ending in one, or a self-closing
  // `/>` sibling — but never `=>`, which is a function body, not a child.
  if (!/>$/.test(prev) || /=>$/.test(prev)) return [];
  return [text];
};

/**
 * ⚠⚠ **`ui/common` IS COVERED — except the twelve BYTE-IDENTITY GATED files.**
 *
 * It was excluded wholesale until 2026-08-27, and that gap cost 23 strings: the
 * file chooser's every button label and both of its confirmation dialogs were
 * migrated through the attribute and field shapes while its TEXT CHILDREN were
 * missed entirely — **found by driving, not by any guard, because the only guard
 * that could see them did not look here.**
 *
 * ⚠ The gated files are excluded by NAME rather than by directory, so a new
 * portable file is covered by default. `chooserDrift` and `plotDrift` hold each
 * of these byte-identical to Redline's copy, so changing one is a two-repo
 * change in the same sitting — specified in `docs/internal/SHARED_UI_I18N.md`, not a slice.
 * **They still hold English, knowingly, and the count is in that document.**
 */
const GATED = new Set([
  "ChooserThumbnail.tsx",
  "Fieldset.tsx",
  "PlotAreaControls.tsx",
  "PlotInkControls.tsx",
  "PlotOffsetControls.tsx",
  "PlotPreviewSurface.tsx",
  "PlotPrintControls.tsx",
  "PlotScaleControls.tsx",
  "PlotSectionRail.tsx",
  "PlotSetupControls.tsx",
  "PlotSheetsControl.tsx",
  "PlotStampControls.tsx",
]);

/**
 * ⚠⚠⚠ **TWO ROOTS, and the second was invisible for weeks.** This walked
 * `src/ui/` alone, and `src/updater/ui/` is not under it — so the update panel
 * and its settings read-out were never scanned by this guard, nor by
 * `literalRenderedAttrs`, nor by `jsxChildExpressions`, which share this shape,
 * nor by `drafterFacingCensus`, which excluded `src/updater/` by path.
 * **Four instruments, one blind spot, ~40 strings.**
 *
 * ⚠ A ROOT LIST is a denylist wearing the other hat: it cannot see a directory
 * invented tomorrow. The vacuity case below asserts BOTH roots are producing
 * files, so a third one going missing fails here rather than reading as clean.
 */
const ROOTS: readonly [string, string][] = [
  ["../ui/", "ui/"],
  ["../updater/", "updater/"],
];

/**
 * ⚠⚠⚠ **COMMENTS BLANKED BEFORE SCANNING — this guard read documentation as
 * rendered code until 2026-08-29.**
 *
 * Proved by planting: a JSDoc block containing `>Plant a whole sentence here<`
 * and `aria-label="Plant an attribute sentence"` was reported as an offender in
 * a file that renders neither. **A false POSITIVE, which is the failure mode
 * this repository has written down three times as the one people learn to
 * ignore** — and an exemption added to quiet one is a permanent hole a real
 * string later hides in.
 *
 * ⚠⚠ **LINE COUNT PRESERVED, not deleted.** Every finding here is reported as
 * `file:LINE`; removing a comment block would shift every line beneath it and
 * the guard would name the wrong one. Comment characters become spaces.
 *
 * ⚠ **CONSERVATIVE ON PURPOSE.** Block comments go, and `//` only when it is
 * the first thing on a line. A `//` mid-line can sit inside a string literal —
 * `title="before // after"` — and blanking that would hide a REAL finding,
 * turning a false positive into a false negative, which is the strictly worse
 * trade.
 *
 * ⚠ This was one of FIVE instances found in one day across four instruments:
 * a union sweep blind to a type because a JSDoc ended its match, a vendor sync
 * reader that scraped its own file's prose twice, and a peer repository's class
 * guard that read a comment as a CSS definition and reported the defect it
 * exists for as fixed.
 */
const blankComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^([ \t]*)\/\/[^\n]*/gm, (m, indent) => indent + " ".repeat(m.length - indent.length));

const walk = (dir: URL, prefix: string, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), prefix, `${base}${e.name}/`)
        : e.name.endsWith(".tsx") && !e.name.includes(".test.") && e.name !== "commandIcons.tsx" && !GATED.has(e.name)
          ? [
              {
                path: `${prefix}${base}${e.name}`,
                text: blankComments(readFileSync(new URL(e.name, dir), "utf8") as string),
              },
            ]
          : [],
  );

/** Every scanned file, from every root. */
const walkAll = (): { path: string; text: string }[] =>
  ROOTS.flatMap(([root, prefix]) => walk(new URL(root, import.meta.url), prefix));

const offenders = (): string[] => {
  const out: string[] = [];
  for (const file of walkAll()) {
    const lines = file.text.split("\n");
    lines.forEach((line, i) => {
      if (BLOCKED.has(`${file.path}:${i + 1}`)) return;
      for (const child of [...childrenOf(line), ...aloneOnLine(line, (lines[i - 1] ?? "").trim())]) {
        if (drafterFacing(child)) out.push(`${file.path}:${i + 1} >${child.trim()}<`);
      }
    });
  }
  return out.sort();
};

describe("⚠⚠ no JSX text child in ui/ or updater/ is English prose", () => {
  /**
   * ⚠ The vacuity half asks the DETECTOR, not the size of a remaining list.
   * Every shape below is one this actually met on 2026-08-27.
   */
  it("⚠ the detector really discriminates", () => {
    expect(walkAll().length, "the walk found nothing").toBeGreaterThan(20);
    /**
     * ⚠⚠⚠ **NAMED LITERALLY, not iterated from `ROOTS` — and the first version
     * of this DID iterate it.** Written as `for (const [, prefix] of ROOTS)`
     * it looked thorough and was worthless: deleting the `../updater/` entry
     * deleted its own check along with it, and all three guards stayed green
     * through exactly the mutation they were added to catch. **Proved by making
     * that deletion and watching 8 tests pass.**
     *
     * ⚠ **A vacuity check must not be derived from the thing it is checking.**
     * That is the same shape as a detector that cannot see its own call form,
     * and as a floor that is crossed by success.
     */
    for (const prefix of ["ui/", "updater/"]) {
      expect(
        walkAll().filter((f) => f.path.startsWith(prefix)).length,
        `the root "${prefix}" produced no files — it is gone, renamed, or dropped from ROOTS`,
      ).toBeGreaterThan(0);
    }
    const hits = (line: string): number => childrenOf(line).filter(drafterFacing).length;

    // ⚠ Prose it MUST catch — the New Drawing dialog was built out of these.
    expect(hits("        <strong>New Drawing</strong>")).toBe(1);
    expect(hits('        <h3 className="newfile-head">Start from</h3>')).toBe(1);
    expect(hits("          No versions yet. <b>X</b>")).toBe(1);
    expect(hits("            <th style={th}>Name here</th>")).toBe(1);

    // ⛔ Canonical: a typed command name or a file format.
    expect(hits("      <code>MSPACE</code>"), "a typed command").toBe(0);
    expect(hits("      <code>TOOLPALETTE Add</code>"), "a typed command form").toBe(0);
    expect(hits("      <b>VBRANCH</b>"), "a typed command").toBe(0);

    // ⛔ TypeScript that merely looks like JSX to a regex. Both are real lines.
    expect(
      hits("              return q.x >= rect.minX && q.x <= rect.maxX && q.y >= rect.minY;"),
      "a comparison, not a tag",
    ).toBe(0);
    expect(
      hits("  const nested = (drafting as unknown as Record<string, unknown>)[head] as Record<string, unknown>;"),
      "a generic, not a tag",
    ).toBe(0);

    // ⛔ A GENERIC opens with `<` exactly like a tag. All three were listed as
    // offenders by this guard's first draft against the real tree.
    expect(hits("      let timer: ReturnType<typeof setTimeout>;"), "a generic").toBe(0);
    expect(hits("      chrome: Partial<ChromeState>;"), "a generic").toBe(0);
    expect(hits("  const KIND_COLOR: Record<string, string> = {};"), "a generic").toBe(0);

    // ⛔ Already resolved, and a css token.
    expect(hits('        <div className="palette-empty">{t("x.y")}</div>')).toBe(0);
  });

  /**
   * ⚠⚠ **The THIRD shape needs the line above it, so it is asked separately.**
   * Every case below is one this actually met on 2026-08-28: the first four
   * were real offenders in the tree, and the last four are the false positives
   * the first drafts of the rule produced.
   */
  /**
   * ⚠⚠ **An exemption pinned to a LINE NUMBER rots in silence** — the file
   * shifts by one and it starts excusing whatever moved into the slot while the
   * string it was written for goes unguarded. So the entry is asked to still be
   * the string it names. **If this fails, the exemption has moved, not gone.**
   */
  /**
   * ⚠ **This loop runs ZERO times today** — `BLOCKED` is empty and that is the
   * finished state, not a gap. It is kept because an exemption added later
   * needs it on the same tick it is written, and it is deliberately NOT given a
   * floor: a threshold under the number of exemptions left would be crossed by
   * emptying the list, which is the outcome it would be guarding against.
   *
   * ⚠ Its name used to say *"the one blocked string"* while the list held TWO.
   */
  it("⛔ every blocked string is still exactly where it says it is", () => {
    const files = walkAll();
    for (const [entry, expected] of BLOCKED) {
      const [path, line] = entry.split(":");
      const file = files.find((f) => f.path === path);
      expect(file, `${path} is gone — remove or re-aim this exemption`).toBeDefined();
      expect(
        file!.text.split("\n")[Number(line) - 1]?.trim(),
        `${entry} no longer holds the string it excuses`,
      ).toBe(expected);
    }
  });

  it("⚠⚠ a child ALONE on its line is caught, and only when it is one", () => {
    const alone = (line: string, prev: string): number =>
      aloneOnLine(line, prev.trim()).filter(drafterFacing).length;

    // ⚠ Prose it MUST catch. The plot dialog's whole footer was these two.
    expect(alone("            Close", '          <button className="btn" onClick={onClose}>')).toBe(1);
    // ⚠ The same string under a WRAPPED attribute list, where the previous line
    // is the lone `>` that closes it. That is the commoner of the two shapes.
    expect(alone("            Apply to Layout", "          >")).toBe(1);
    // ⚠⚠ `/>` is a SIBLING that closes itself; the text is still the parent's
    // child. Excluding it was this rule's own first-run bug — it hid `None`.
    expect(alone("                None", '                <span className="sw" aria-hidden="true" />')).toBe(1);
    // ⚠⚠ A leading ICON GLYPH. Both are real Layers-panel buttons, and both were
    // invisible while the pattern was anchored at a capital letter.
    expect(alone("          + New", "        <button style={toolBtn}>")).toBe(1);
    expect(alone("          − Delete", "        >")).toBe(1);

    // ⛔ But `<` and `{` are non-alphanumeric too, and stripping THOSE turned a
    // tag and a comment into a sentence — 40 false positives on the first run.
    expect(alone("            <DockviewReact", "          >"), "a wrapped tag").toBe(0);
    expect(alone("        {/* Draft's own Open and Save, mounted once", "      >"), "a comment").toBe(0);

    // ⛔ Not JSX at all: an arrow function body, an array element, an object
    // value and a wrapped argument all put a capitalised word alone on a line.
    expect(alone("  Something", "const f = (x) =>"), "an arrow body").toBe(0);
    expect(alone("  Alpha,", "const NAMES = ["), "an array element").toBe(0);
    expect(alone("  Beta,", "  Alpha,"), "an array element").toBe(0);
    expect(alone('  "a wrapped string",', "  join("), "an argument").toBe(0);
    // ⛔ A typed command name stays canonical wherever it appears.
    expect(alone("        MSPACE", "        <code>"), "a typed command").toBe(0);

    // ⚠⚠ A sentence with an EXPRESSION in it is still a sentence — the file
    // chooser's empty listing was this, and nothing saw it until 2026-10-03.
    expect(alone("                Nothing here matching {format.label}.", '              <p className="filedlg-empty">')).toBe(1);
    // ⚠ And whatever the expression holds — quotes, a colon, a call — which is
    // why each `{…}` is FOLDED rather than braces merely added to the class.
    expect(alone('                Nothing here matching {labelOf("dxf", n ? a : b)}.', "              <p>")).toBe(1);
    // ⛔ …but an expression alone, or a comment opening, is not.
    expect(alone('                {t("chooser.files")}', "              <p>"), "an expression child").toBe(0);
    expect(alone("                {/* Nothing here {x} */}", "              <p>"), "a comment").toBe(0);
  });

  it("⚠⚠ and no file under EITHER root holds one — a NEW one fails here", () => {
    expect(
      offenders(),
      "these render English in every language. ⚠ The AST census cannot see a JSX text child AT " +
        "ALL — it returned zero rows for a dialog holding thirty of them — so this is the only " +
        "guard that will ever name them",
    ).toEqual([]);
  });
});
