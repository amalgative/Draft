import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SnapDiagram } from "./SnapDiagram";
import { DEFAULT_SNAPS, type SnapKind } from "../../engine/snap/snap";
import { resetLanguageSource, setLanguageSource, tIn } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

/**
 * ⛔⛔ **THE FIRST ASSERTION IN THIS REPOSITORY ABOUT RENDERED OUTPUT — and it
 * needed NO new dependency.**
 *
 * On 2026-09-09 I keyed `SnapDiagram`'s `aria-label`, which had interpolated the
 * raw `SnapKind` (*"endpoint snap"* — an English frame around an untranslated
 * enum value, in every language), and then found I could not verify it. All
 * three routes to the DOM were closed: the vite preview is **licence-gated**
 * (accepting a EULA on the owner's behalf is not ours to do), the Tauri window
 * has no DOM bridge, and there is no component-render harness. I wrote that up
 * as a standing gap and proposed adding `jsdom` + `@testing-library`.
 *
 * ⚠⚠ **The gap was smaller than the report.** `react-dom` is ALREADY a
 * dependency, and `renderToStaticMarkup` returns the markup as a STRING — no
 * DOM, no environment, no install. *The instrument was in the tree the whole
 * time; what was missing was the idea.* Before asking for a dependency, ask what
 * the existing ones already do.
 *
 * ⚠ Its limit, stated: static rendering runs no effects, no state and no events,
 * so this reaches presentational output only. That is exactly the class
 * `aria-label`, `title` and `alt` live in — the class with no other instrument.
 */

const KINDS = Object.keys(DEFAULT_SNAPS) as SnapKind[];
const ariaOf = (markup: string): string | null =>
  /aria-label="([^"]*)"/.exec(markup)?.[1] ?? null;
const render = (kind: SnapKind, tag: string): string => {
  setLanguageSource(() => tag as never);
  return renderToStaticMarkup(<SnapDiagram kind={kind} />);
};

afterEach(resetLanguageSource);

describe("⛔ the snap diagram tells a screen reader something translated", () => {
  it("the kind list is real — the control", () => {
    // Without this, an empty list would make every case below vacuous.
    expect(KINDS.length).toBeGreaterThan(8);
    expect(KINDS).toContain("endpoint");
  });

  it.each(KINDS)("⚠ %s renders an aria-label at all", (kind) => {
    const aria = ariaOf(render(kind, "en-US"));
    expect(aria, `${kind}'s diagram has no aria-label — a screen reader says "image"`).toBeTruthy();
  });

  /**
   * ⛔⛔ **THE PROPERTY, and the one the old code failed.** An `aria-label` built
   * by interpolating the enum reads identically in every language. Two languages
   * producing the SAME string means it never reached the catalogue.
   */
  it.each(KINDS)("⛔⛔ %s says something DIFFERENT in French", (kind) => {
    const en = ariaOf(render(kind, "en-US"));
    const fr = ariaOf(render(kind, "fr-FR"));
    expect(
      fr,
      `${kind}'s aria-label is identical in English and French (${en}) — ` +
        `it is not going through the catalogue`,
    ).not.toBe(en);
  });

  /**
   * ⚠ And it carries the ROW'S OWN noun, in that language — the whole reason the
   * label exists is so a screen reader is not told the picture is "an image and
   * nothing more". A frame with the wrong noun in it would pass the case above.
   */
  it.each(KINDS)("⚠ %s carries the snap's own translated name", (kind) => {
    const key = `snap.${kind}.label` as StringKey;
    for (const tag of ["en-US", "fr-FR"]) {
      const aria = ariaOf(render(kind, tag)) ?? "";
      expect(aria, `${kind} in ${tag}: "${aria}" omits "${tIn(tag as never, key)}"`).toContain(
        tIn(tag as never, key),
      );
    }
  });

  /**
   * ⚠⚠ **Teeth — and this case failed on its first run, as the TEST rather than
   * the code.** A plain `not.toContain(kind)` reported `apparent` leaking into
   * the French *"Intersection apparente"*, where the token is a SUBSTRING of a
   * correctly translated word. **Word boundaries are the fix and they keep the
   * teeth**: the defect form was `` `${kind} snap` `` — "apparent snap" — where
   * a space follows the token, so `\bapparent\b` still catches it while
   * "apparente" no longer matches.
   *
   * ⚠ Several English labels also contain the word capitalised (`center` →
   * "Center"), which is why this is asserted case-sensitively against the
   * lower-case kind and read in French, where the frame cannot help it pass.
   */
  it.each(KINDS)("⛔ %s never leaks the raw enum token", (kind) => {
    const aria = ariaOf(render(kind, "fr-FR")) ?? "";
    const bare = new RegExp(`\\b${kind}\\b`);
    expect(bare.test(aria), `"${aria}" contains the raw SnapKind "${kind}"`).toBe(false);
    // ⚠ And not the exact shape it used to be, which is the defect itself.
    expect(aria).not.toBe(`${kind} snap`);
  });
});
