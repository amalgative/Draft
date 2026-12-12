import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **THE FOURTH SHAPE: a literal inside a JSX EXPRESSION CONTAINER, in
 * CHILD POSITION.** `{busy === "print" ? "Sending…" : "Print"}` is a button's
 * whole label and no other guard in this folder can see it.
 *
 * | guard | what it reads | why it is blind to this |
 * |---|---|---|
 * | `literalRenderedAttrs` | `aria-label="Home view"` | not an attribute |
 * | `jsxTextChildren` | `>Close<`, and a child alone on its line | the `{…}` makes it an expression, not text |
 * | `renderedFieldsHaveKeys` | `{ label: "Page setup…" }` | not an object field |
 *
 * ## ⚠⚠ WHY THIS EXISTS NOW WHEN IT WAS DELIBERATELY NOT WRITTEN BEFORE
 *
 * `jsxTextChildren`'s header records the decision not to guard this shape, and
 * records the measurement behind it: **424 candidates across `ui/*.tsx`, of
 * which exactly THREE were real.** At that ratio the exemption list would BE the
 * guard, and this repository's rule is that every entry on such a list is a
 * hole. That reasoning was sound and the header said to re-check it *"if the
 * ratio ever changes"*.
 *
 * ⚠⚠ **IT CHANGED, AND THE MEASUREMENT WAS ALSO WRONG.** Driving the plot
 * dialog in French on 2026-08-28 read `Print` and `PDF…` in English off the
 * footer of an otherwise-French dialog; `Sending…`, `Writing…`, `Reset`,
 * `Theme` and three `FilterPanel` section headings came out of the same sweep.
 * **Ten real, not three** — and the four in `PlotPreview.tsx` are top-level
 * `src/ui/`, squarely inside the range the earlier sweep says it covered.
 *
 * ⚠ **What changed is not the tree, it is the SHAPE ASKED FOR.** The 424 came
 * from listing every prose literal in a file. Asking instead for *a literal in
 * an expression container that is a **child*** — the position where a string
 * becomes something a drafter reads — gives **79 candidates, and after removing
 * `t()`'s own arguments and CSS values there is almost nothing left that is not
 * real.** A shape narrow enough to be a guard was available the whole time.
 *
 * > **A ratio is a property of the QUESTION, not of the codebase.** "Too many
 * > false positives to guard" can mean the net is wrong rather than the catch.
 *
 * ## ⚠ What it cannot see, written down beside it
 *
 * - **Child position only.** A literal in an expression passed as a PROP —
 *   `title={x ? "a" : "b"}` — is `literalRenderedAttrs`' half.
 * - **One line at a time**, like its two siblings. A ternary wrapped across
 *   lines is judged by its fragments.
 * - **Nothing about the KEY.** `{t("nope.nope")}` passes here; `i18n.test.ts`
 *   owns whether a key exists.
 */

/** ⚠ `t(` and `tPlural(` arguments are the ANSWER, not the offence. */
const TRANSLATED = /\bt(?:Plural)?\(\s*"[^"]*"/g;
/** A CSS custom property is a token, not a word. */
const CSS_VAR = /var\(--[^)]*\)/g;

/** ALL-CAPS runs are typed command names and file formats — canonical. */
const CANONICAL = /^[A-Z][A-Z0-9]*(?:\s+[A-Za-z0-9]+)*$/;

/**
 * ⚠⚠ **The twelve BYTE-IDENTITY GATED files, excluded by NAME.** `plotDrift`
 * and `chooserDrift` hold each of these identical to `amalgative_redline`'s
 * copy, so changing one is a two-repo change in the same sitting. Excluded by
 * name rather than by directory, so a NEW portable file is covered by default.
 *
 * ⛔ **They hold English knowingly and it is counted** — `PlotAreaControls`'
 * three pick-button labels, `PlotPreviewSurface`'s `Drawing the preview…` and
 * `PlotPrintControls`' `No printers found.` are this guard's own five, and they
 * are five of about forty. See `docs/internal/SHARED_UI_I18N.md`.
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
 * A line whose content sits in CHILD position — the whole trimmed line is an
 * expression container, or one is closed by a tag on the same line.
 *
 * ⚠ `>{…}<` matters as much as `{…}` alone: a one-line `<span>{x ? "a" : "b"}</span>`
 * is the same offence with less whitespace.
 *
 * ⚠⚠ **ONE LEVEL OF NESTING, because `[^{}]*` could not see past an ARGUMENT.**
 * Written that way this missed
 * `<strong>{layout ? t("plot.title", { name: layout.name }) : "Plot"}</strong>` —
 * the plot dialog's own heading, whose fallback read `Plot` in English — because
 * the substitution object `{ name: … }` is a brace inside the container. **A
 * literal that shares a line with a `t()` call is exactly the one worth
 * catching**, and a `t()` call with substitutions always has braces in it.
 */
const inChildPosition = (trimmed: string): boolean =>
  /^\{.*\}$/.test(trimmed) || />\{(?:[^{}]|\{[^{}]*\})*\}</.test(trimmed);

/**
 * ⛔⛔ **A COMMENT IS NOT A CHILD EXPRESSION, and this guard used to read one.**
 * A docblock explaining the very defect — *"`<div>{"some.key"}</div>` renders the
 * key itself"* — matched `inChildPosition` and was reported as an offender.
 * **True about the form, false about the code**, because nothing in a comment
 * renders in any language.
 *
 * ⚠ Found 2026-09-11 by the first person who tried to DOCUMENT this guard's own
 * subject, which is the worst case to punish: it makes the guard hostile to the
 * explanation of itself. This repo already carries two copies of a
 * `stripComments` helper — `promptKeywordSweep.test.ts`, `ownFolderName.test.ts`
 * — so scanning comments as code is a recurring shape here rather than a one-off.
 *
 * ⚠ Line-level rather than a full strip, because this scanner is line-based: a
 * JSDoc continuation, a `//` and a block opener all start the trimmed line. A
 * trailing comment after real code still gets scanned, which is the right way
 * round — the code on that line is still code.
 */
const isComment = (trimmed: string): boolean =>
  trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*");

function offendingLiterals(line: string): string[] {
  const trimmed = line.trim();
  if (isComment(trimmed)) return [];
  if (!inChildPosition(trimmed)) return [];
  const rest = trimmed.replace(TRANSLATED, "").replace(CSS_VAR, "");
  const out: string[] = [];
  /**
   * ⚠⚠ **`{2,}` INSIDE the quotes loses the pairing, and that was this guard's
   * own first-run bug.** Written as `"([^"]{2,})"` the scanner skips a literal
   * too short to match and then pairs that literal's CLOSING quote with the
   * next literal's OPENING one, reporting the CODE BETWEEN THEM as a string:
   * `{dir.split("/").pop() || "/"}` was listed as `").pop() || "`. So every
   * literal is consumed, however short, and the length is judged after.
   */
  for (const m of rest.matchAll(/"([^"\\]*)"/g)) {
    const v = m[1];
    if (v.length < 2) continue;
    // Two letters running is what separates a word from a separator or a glyph.
    if (!/[A-Za-z]{2}/.test(v)) continue;
    // A lone lower-case token is a key fragment, a css value or a field name.
    if (/^[a-z0-9.\-_:]+$/.test(v)) continue;
    if (CANONICAL.test(v)) continue;
    out.push(v);
  }
  return out;
}

interface Source {
  readonly path: string;
  readonly text: string;
}

/**
 * ⚠⚠⚠ **TWO ROOTS, and the second was invisible for weeks.** This walked
 * `src/ui/` alone, and `src/updater/ui/` is not under it — so the update panel
 * and its settings read-out were never scanned by this guard, nor by the other
 * two that share this shape, nor by `drafterFacingCensus`, which excluded
 * `src/updater/` by path. **Four instruments, one blind spot, ~40 strings.**
 *
 * ⚠ A ROOT LIST is a denylist wearing the other hat: it cannot see a directory
 * invented tomorrow. The vacuity case below asserts BOTH roots are producing
 * files, so a third one going missing fails here rather than reading as clean.
 */
const ROOTS: readonly [string, string][] = [
  ["../ui/", "ui/"],
  ["../updater/", "updater/"],
];

const walk = (dir: URL, prefix: string, base = ""): Source[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), prefix, `${base}${e.name}/`)
        : e.name.endsWith(".tsx") &&
            !e.name.includes(".test.") &&
            e.name !== "commandIcons.tsx" &&
            !GATED.has(e.name)
          ? [{ path: `${prefix}${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

/** Every scanned file, from every root. */
const walkAll = (): { path: string; text: string }[] =>
  ROOTS.flatMap(([root, prefix]) => walk(new URL(root, import.meta.url), prefix));

const offenders = (): string[] => {
  const out: string[] = [];
  for (const file of walkAll()) {
    file.text.split("\n").forEach((line, i) => {
      for (const v of offendingLiterals(line)) out.push(`${file.path}:${i + 1} "${v}"`);
    });
  }
  return out.sort();
};

describe("⚠⚠ no literal in a JSX child expression is English prose", () => {
  /**
   * ⚠ The vacuity half asks the DETECTOR, not the size of a remaining list.
   * Every shape below is one this actually met on 2026-08-28.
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
    const hits = (line: string): number => offendingLiterals(line).length;

    /**
     * ⛔ Both directions, because an exemption is only as good as what it
     * refuses: a comment must be ignored, and the SAME text as code must not be.
     */
    expect(
      hits('   * `<div>{"propBar.group.layer"}</div>` renders the key itself'),
      "a docblock explaining this guard's subject is not a child expression",
    ).toBe(0);
    expect(
      hits('  // <span>{"Plot"}</span> is what the old fallback did'),
      "a line comment is not code either",
    ).toBe(0);
    expect(
      hits('      <div>{"Plot"}</div>'),
      "the same shape as CODE must still be caught, or the exemption has eaten " +
        "the guard rather than its false positive",
    ).toBe(1);

    // ⚠ Prose it MUST catch. All four were read in English off a French screen.
    expect(hits('            {busy === "print" ? "Sending…" : "Print"}')).toBe(2);
    expect(hits('            {String(value) ? "Reset" : "Theme"}')).toBe(2);
    expect(hits('      {section("Type", "types", present.types)}'), "a rendered argument").toBe(1);
    expect(hits('        <span className="x">{cond ? "Yes" : "No"}</span>'), "closed on one line").toBe(2);
    // ⚠ Past a nested substitution object — the shape that hid the heading.
    expect(
      hits('  <strong>{layout ? t("plot.title", { name: layout.name }) : "Plot"}</strong>'),
      "past a nested argument",
    ).toBe(1);

    // ⛔ The answer, not the offence — `t()`'s own key is a key.
    expect(hits('                {t("newFile.action.clear")}')).toBe(0);
    expect(hits('  {has ? tPlural("propBar.selected", n) : t("propBar.scope.current")}')).toBe(0);
    // ⛔ A CSS custom property is a token.
    expect(hits('  <div style={{ color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>')).toBe(0);
    // ⛔ A path separator and a glyph carry no word.
    // ⚠⚠ Both of these were FALSE POSITIVES on this guard's first run against
    // the real tree — the code between two short literals read as a string.
    expect(hits('  {options.templatePath?.split("/").pop() ?? t("newFile.blank")}')).toBe(0);
    expect(hits('  {dir.split("/").pop() || "/"}'), "code between two short literals").toBe(0);
    expect(hits('  {collapsed ? (vertical ? "▸" : "▾") : vertical ? "◂" : "▴"}')).toBe(0);
    // ⛔ A typed command name stays canonical in every language.
    expect(hits('  {typed ? "PLOT Window" : "PLOT"}'), "a typed command form").toBe(0);
    // ⛔ Not a child at all — a prop is `literalRenderedAttrs`' half.
    expect(hits('        title={x ? "Scale it" : "Do not"}'), "an attribute").toBe(0);
  });

  it("⚠⚠ and no file under EITHER root holds one — a NEW one fails here", () => {
    expect(
      offenders(),
      "these render English in every language. ⚠ A literal in a child expression is not an " +
        "attribute, not a `>text<` child and not an object field, so it is the one shape the " +
        "other three guards all pass over",
    ).toEqual([]);
  });
});
