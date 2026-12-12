import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LinetypeSwatch, SWATCH_H, SWATCH_PX_PER_UNIT, SWATCH_W } from "./LayersPanel";
import { STANDARD_LINETYPES, dashArrayFor, linetypeByName } from "../../engine/scene/linetype";

/**
 * The Layers panel's linetype column draws a DASH rather than writing a name,
 * because the panel is scanned down twenty rows where `Center` and `Phantom` as
 * words are unreadable. This asserts the swatch actually draws the pattern.
 *
 * ⚠ Uses `renderToStaticMarkup`, the instrument
 * `src/ui/settings/snapDiagramAria.test.tsx` established — no DOM, no new
 * dependency. Its limit is the same: presentational output only, which is all a
 * swatch has.
 *
 * ⛔⛔ **THIS TESTS THE WIRING, NOT THE INGREDIENTS.** `dashArrayFor` has its own
 * tests; what is untested without this is whether the swatch PASSES IT THE RIGHT
 * SCALE and sets the round cap the dot depends on. A test that recomputed
 * `dashArrayFor` and compared it to itself would pass with the component
 * rendering nothing at all.
 */
const markup = (name: string) => renderToStaticMarkup(<LinetypeSwatch name={name} />);
const dashOf = (m: string) => /stroke-dasharray="([^"]*)"/.exec(m)?.[1] ?? null;

/**
 * ⛔⛔ **A TRIPWIRE, AND LABELLED AS ONE.** It catches the inline size being
 * DELETED. It cannot catch it being WRONG, and it cannot see the stylesheet at
 * all — which is the whole reason the defect it guards reached `main`.
 *
 * ⚠⚠ **`renderToStaticMarkup` has no CSS.** `tokens.css`'s `.uisel-label svg`
 * sized this swatch to 15x15 while the test below asserting `width={46}` sat
 * green, because **the attribute it reads is the one the stylesheet discards**. A
 * markup test proves INTENT; it is structurally incapable of proving OUTCOME.
 *
 * ⛔ **The real verification is the measured render** — the dash measured 15 px
 * in the shipped build. **Report the measured number, never the attribute.**
 * This exists so a tidy-up that folds the inline style into a class goes red
 * rather than silent; it is not evidence the swatch is right on screen.
 *
 * ⚠ It is `chooserStyled.test.ts`'s recorded failure one level over — "a class
 * can have a rule and still leave the control unthemed" becomes "a style can be
 * present and still be overridden".
 */
describe("⛔ tripwire: the swatch carries its size INLINE", () => {
  it("⛔ keeps an inline width and height, which is what beats `.uisel-label svg`", () => {
    const style = /style="([^"]*)"/.exec(renderToStaticMarkup(<LinetypeSwatch name="Dashed" />))?.[1] ?? "";
    expect(
      style,
      "the inline width is gone, so `.uisel-label svg` crushes this to 15px — " +
        "and no test in this suite can see that happen",
    ).toContain(`width:${SWATCH_W}px`);
    expect(style, "the inline height is gone: same cascade, same silence").toContain(
      `height:${SWATCH_H}px`,
    );
  });
});

describe("the linetype swatch draws the pattern", () => {
  it("⚠ draws Continuous as a SOLID line, with no dash array at all", () => {
    expect(dashOf(markup("Continuous")), "Continuous grew a dash pattern").toBe(null);
  });

  it("⚠ draws a patterned linetype with a dash array", () => {
    const dashes = dashOf(markup("Dashed"));
    expect(dashes, "Dashed rendered solid — the pattern never reached the SVG").not.toBe(null);
    expect(dashes!.split(" ").map(Number).every((n) => n > 0)).toBe(true);
  });

  /**
   * ⛔ A DOT IS STORED AS ZERO LENGTH and SVG, like Canvas, paints nothing for a
   * zero-length dash. `dashArrayFor` turns it into a hairline and the ROUND CAP
   * is what makes it a dot — so the cap is load-bearing, not styling, and
   * dropping it would silently blank every dotted row.
   */
  it("⛔ gives Dot a paintable hairline AND the round cap that paints it", () => {
    const m = markup("Dot");
    expect(dashOf(m), "the dot's hairline is missing").toContain("0.01");
    expect(m, "without a round cap the zero-length dash paints NOTHING").toContain(
      'stroke-linecap="round"',
    );
  });

  /**
   * ⚠ The scale is a DESIGN CLAIM: 18 px per unit was chosen so the longest
   * standard pattern fits once across the swatch. If someone changes either
   * constant, this is what says the longest linetype stopped fitting.
   */
  it("⚠ is scaled so the LONGEST standard pattern fits once across", () => {
    const longest = STANDARD_LINETYPES.reduce((a, b) =>
      dashArrayFor(b.pattern, 1, SWATCH_PX_PER_UNIT).reduce((x, y) => x + y, 0) >
      dashArrayFor(a.pattern, 1, SWATCH_PX_PER_UNIT).reduce((x, y) => x + y, 0)
        ? b
        : a,
    );
    const span = dashArrayFor(longest.pattern, 1, SWATCH_PX_PER_UNIT).reduce((a, b) => a + b, 0);
    expect(span, `${longest.name} no longer fits in the swatch`).toBeLessThanOrEqual(SWATCH_W);
    expect(span, `${longest.name} leaves the swatch mostly empty`).toBeGreaterThan(SWATCH_W * 0.8);
  });

  /** ⚠ A drawing may name a linetype Draft does not have; §7.2 draws those solid. */
  it("⚠ draws an unknown linetype solid rather than throwing", () => {
    expect(linetypeByName("NoSuchLinetype"), "the fixture names a REAL linetype").toBeUndefined();
    expect(dashOf(markup("NoSuchLinetype"))).toBe(null);
  });

  it("⚠ renders every standard linetype without throwing", () => {
    for (const lt of STANDARD_LINETYPES) expect(markup(lt.name)).toContain("<svg");
  });
});
