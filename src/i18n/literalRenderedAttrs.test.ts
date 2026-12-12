import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **A LITERAL IN A RENDERED ATTRIBUTE — the class that NOTHING here saw.**
 *
 * `aria-label="Close the 3D view"` reaches a drafter through a screen reader and
 * `title="Open XREF"` reaches every drafter through a tooltip. Until 2026-08-27
 * both were invisible to every instrument in this repository:
 *
 * | instrument | why it missed them |
 * |---|---|
 * | `readersResolveKeys`'s `RAW_RENDER` | matches `aria-label={row.label}` — a raw IDENTITY read. A plain string is not an identity read |
 * | the AST census | needs three runs of 3+ letters to call something prose, so *"Layer"*, *"Color"*, *"Palette"* and *"Home view"* are all under the bar |
 * | the echo and prompt inventories | scoped to `ctx.echo` and `prompt:`. An attribute is neither |
 *
 * It found **13 across 6 files**, every one drafter-facing, and one of them —
 * `NewFileDialog` — turned out to hold thirty more strings in JSX text that no
 * measurement had ever counted either.
 *
 * ⚠ **PROVEN, not argued.** Putting `ViewCube`'s `aria-label` back to a
 * literal fails the case below naming `ui/ViewCube.tsx:246`. Restored, and
 * green.
 *
 * ## ⚠ It is COVERAGE, not a record of what was done
 *
 * The UI-literal ratchet this repo already has is *"a list of files somebody
 * migrated"*, and its own header admits that is **not coverage**. This asks the
 * general question instead — *does any rendered attribute in `src/ui/` hold a
 * literal?* — so a new one fails on the first run rather than at the next
 * render-and-look. There is no exemption list, and there should not be one: a
 * rendered attribute either translates or it is a defect.
 *
 * ## ⚠⚠ What it cannot see, written down beside it
 *
 * - **`src/ui/` only.** `ui/common` is PORTABLE and may import nothing outside
 *   itself; `licensing` is vendored. Their strings are a cross-repo contract
 *   change, specified in `docs/internal/SHARED_UI_I18N.md`.
 * - **These five attribute names.** A component that renders text through a prop
 *   of its own — `ariaLabel` is caught, `helpText` would not be — is invisible.
 *   The list is the same shape as the echo inventory's call forms, and has the
 *   same weakness: **a detector scoped to a NAME cannot see a new name.**
 * - **Nothing about the KEY.** `aria-label={t("nope.nope")}` passes here;
 *   `i18n.test.ts` owns whether a key exists.
 */
/**
 * ⚠⚠ **NO SPACES AROUND THE `=`, and that is not cosmetic.**
 *
 * `placeholder = "Select…"` with spaces is a DESTRUCTURING DEFAULT in a function
 * signature, not a rendered attribute — a JSX attribute is always written
 * `placeholder="…"`. The first version allowed `\s*=\s*` and reported
 * `Select.tsx`'s default as an offender, which was a real string but not one
 * THIS guard is entitled to name.
 *
 * ⚠⚠ **The fixture below deliberately keeps a string the tree no longer holds.**
 * `Select.tsx`'s default became an em dash on 2026-08-28, and `—` is exempt
 * here as punctuation — so a fixture updated to match the source would pass
 * for the WRONG REASON and stop testing the `\s*=\s*` discrimination at all.
 * **A fixture proves a shape; it is not a mirror of the tree.**
 *
 * ⚠ Tightening a detector is the edit that can silently blind it, so the cases
 * below cover both: every shape it must still catch, and this one it must not.
 */
const ATTR = /\b(aria-label|title|placeholder|alt|ariaLabel)=(?:"([^"]*)"|\{\s*`([^`]*)`\s*\})/g;

/**
 * Not drafter-facing: a CSS token, an id, a number, a pure interpolation.
 *
 * ⚠ `title="—"` and `placeholder="—"` are punctuation and mean *"nothing here"*
 * in every language. Requiring two letters keeps them out without an exemption.
 */
/**
 * ⛔ **The ONE lower-case placeholder that is a value rather than a word.**
 *
 * `main` is a branch NAME — the trunk, and what a drafter types to mean it. Every
 * other placeholder in this tree is prose describing what happens if the box is
 * left blank. Listed rather than pattern-matched, because the pattern would be
 * "lower-case", which is the exemption that hid the other two.
 */
const IDENTITY_PLACEHOLDERS = new Set(["main"]);

/**
 * ⚠⚠ **THE LOWER-CASE EXEMPTION DOES NOT APPLY TO A `placeholder`, and that is
 * what hid `minted` and `none` in the New Drawing dialog until 2026-08-28.**
 *
 * *"A single lower-case token is a css class or a prop value, never a sentence"*
 * is true of `title`, `alt` and `aria-label`, which routinely carry ids and
 * tokens. **A `placeholder` carries nothing else.** It exists to be read by a
 * person and is never matched, parsed or stored — so a lower-case word in one is
 * a word, and `minted` and `none` are English words telling a French drafter
 * what happens if they leave the box empty.
 *
 * ⚠ Found by DRIVING, with this guard green. It is the same shape as every other
 * finding this week: the exemption was written for the general case and was
 * wrong for the one attribute where the general case does not hold.
 */
function drafterFacing(value: string, attr = ""): boolean {
  const text = value.replace(/\$\{[^}]*\}/g, " ").trim();
  if (!text) return false;
  if (!/[A-Za-z]{2}/.test(text)) return false;
  if (attr === "placeholder") {
    return !IDENTITY_PLACEHOLDERS.has(text) && !/^\d/.test(text);
  }
  // A single lower-case token is a css class or a prop value, never a sentence.
  if (/^[a-z0-9-]+$/.test(text)) return false;
  if (/^\d/.test(text)) return false;
  return true;
}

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
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") && !GATED.has(e.name)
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
    file.text.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(ATTR)) {
        const value = m[2] ?? m[3] ?? "";
        if (drafterFacing(value, m[1])) out.push(`${file.path}:${i + 1} ${m[1]}="${value}"`);
      }
    });
  }
  return out.sort();
};

describe("⚠⚠ no rendered attribute in ui/ or updater/ holds an English literal", () => {
  /**
   * ⚠ The vacuity half asks the DETECTOR, not the size of a remaining list —
   * the shape `promptKeywordSweep`'s was cured of this week. A floor under
   * remaining work is crossed by the work finishing.
   */
  it("⚠ the detector really discriminates", () => {
    expect(walkAll().length, "the walk found nothing").toBeGreaterThan(30);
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

    const hits = (src: string): number =>
      [...src.matchAll(ATTR)].filter((m) => drafterFacing(m[2] ?? m[3] ?? "", m[1])).length;

    // ⚠ Every shape below is one this actually found on 2026-08-27.
    expect(hits('<button aria-label="Home view" />')).toBe(1);
    expect(hits('<Select ariaLabel="Annotation scale" />')).toBe(1);
    expect(hits('<button title="Open XREF" />')).toBe(1);
    expect(hits("<button aria-label={`Purge ${b.name}`} />")).toBe(1);
    expect(hits('<input placeholder="Type a name" />')).toBe(1);

    // ⚠ And it must NOT fire on these, or `ui/` could never go green.
    expect(hits('<button aria-label={t("viewCube.aria.home")} />')).toBe(0);
    expect(hits('<div title="—" />'), "punctuation is not prose").toBe(0);
    expect(hits('<div className="views-name" title="tooltip-anchor" />'), "a css token").toBe(0);
    expect(hits("<button aria-label={`${panelLabel(p)}`} />"), "pure interpolation").toBe(0);
    // ⛔ A DESTRUCTURING DEFAULT, which is not a rendered attribute at all.
    expect(hits('  placeholder = "Select…",'), "a default, not an attribute").toBe(0);

    // ⚠⚠ A LOWER-CASE placeholder is still a WORD. The general exemption —
    // "a single lower-case token is a css class" — is true of every attribute
    // except this one, and it hid `minted` and `none` in the New Drawing dialog
    // until they were read off a French screen on 2026-08-28.
    expect(hits('<input placeholder="minted" />'), "a word, not a class").toBe(1);
    expect(hits('<input placeholder="none" />'), "a word, not a class").toBe(1);
    // ⛔ …but `main` is a branch NAME, typed rather than read.
    expect(hits('<input placeholder="main" />'), "an identity placeholder").toBe(0);
    // ⛔ And the exemption still holds everywhere else.
    expect(hits('<div title="tooltip" />'), "a lower-case token elsewhere").toBe(0);
    // ⚠ …while the attribute form of the same prop must still be caught.
    expect(hits('<Select placeholder="Type a name" />'), "the attribute form").toBe(1);
  });

  it("⚠⚠ and no file under EITHER root holds one — a NEW one fails here", () => {
    expect(
      offenders(),
      "these render English in every language, and no other guard in this repo can see them — " +
        "resolve them through the catalogue",
    ).toEqual([]);
  });
});
