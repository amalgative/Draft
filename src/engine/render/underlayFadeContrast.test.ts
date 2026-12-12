import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { DEFAULT_UNDERLAY_FADE } from "../scene/underlay";

/**
 * §7.5b's fade must not make the drafter's own linework invisible.
 *
 * ⚠⚠ **THIS FILE EXISTS BECAUSE A PREDICTION WAS BACKWARDS.** Before the driving
 * pass I predicted that `globalAlpha = 0.5` would be **too dark** on the model
 * canvas — that the page would land as mid-grey with its own linework collapsing
 * into the ground — and that the default should be raised toward 0.7–0.8.
 *
 * **The arithmetic says the opposite, and says it sharply.** Fading a white page
 * toward `#14161a` moves the page's white DOWN through the whole tonal range,
 * and on the way it passes exactly through the colour of the drafter's own
 * strokes. **At alpha 0.90 the faded page white and `--text` have a contrast
 * ratio of 1.00:1** — identical luminance. **A drafter's line drawn on the page
 * is then literally invisible.**
 *
 * ⚠ **So raising the fade toward 0.8, which is what I was about to recommend, is
 * the one change that must never be made.** The band where a line falls below
 * 1.5:1 against the page runs from **0.73 to 1.00**; the shipped 0.5 sits well
 * clear of it at 2.80:1.
 *
 * ⚠ **There is a real tension here and it is why a single number needed
 * checking**: raising the fade IMPROVES the page's own internal contrast
 * (5.7:1 at 0.5, 21:1 at 1.0) while DESTROYING the contrast a tracer needs. The
 * default has to sit where both are usable, and nothing said so until now.
 *
 * ⚠⚠ **The tokens are READ, not hardcoded.** If the canvas is darkened or
 * `--text` lightened, the collision moves — so this computes the band from
 * `theme/tokens.css` and fails if the shipped default drifts into it, rather
 * than pinning a number that would silently stop describing the theme.
 */

const TOKENS = readFileSync("src/theme/tokens.css", "utf8");

/** The first definition of a CSS custom property, as an `#rrggbb` triple. */
function token(name: string): [number, number, number] {
  const m = new RegExp(`--${name}\\s*:\\s*#([0-9a-fA-F]{6})`).exec(TOKENS);
  if (!m) throw new Error(`--${name} is not an #rrggbb token — re-aim this test`);
  const hex = m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

type Rgb = [number, number, number];

const relativeLuminance = ([r, g, b]: Rgb): number => {
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** `source-over`, which is what `globalAlpha` does when the page is blitted. */
const over = (src: Rgb, dst: Rgb, alpha: number): Rgb =>
  src.map((s, i) => s * alpha + dst[i] * (1 - alpha)) as Rgb;

const CANVAS = token("canvas-bg");
const INK = token("text");
const PAGE_WHITE: Rgb = [255, 255, 255];
const PAGE_BLACK: Rgb = [0, 0, 0];

/** A drafter's line against the faded page, at this fade. */
const inkOnPage = (alpha: number): number => contrast(INK, over(PAGE_WHITE, CANVAS, alpha));

describe("§7.5b the fade a page is drawn at", () => {
  it("⚠⚠ leaves a drafter's own line visible ON the page they are tracing", () => {
    // The contrast that actually matters for tracing, and the one the original
    // reasoning never considered. 1.5:1 is not a WCAG threshold — it is the
    // point below which two greys stop reading as two things.
    expect(inkOnPage(DEFAULT_UNDERLAY_FADE)).toBeGreaterThan(1.5);
  });

  it("⚠⚠ and is BELOW the band where the page swallows that line", () => {
    // Scanned rather than asserted against a literal, so the band tracks the
    // theme. The failure message names the whole band, because a maintainer who
    // has just raised the default needs to know where it may go.
    const danger = Array.from({ length: 100 }, (_, i) => (i + 1) / 100).filter(
      (a) => inkOnPage(a) < 1.5,
    );
    const lowest = Math.min(...danger);
    expect(
      DEFAULT_UNDERLAY_FADE,
      `a fade of ${lowest.toFixed(2)} or more makes a drafter's line vanish into the page ` +
        `(band ${lowest.toFixed(2)}-${Math.max(...danger).toFixed(2)})`,
    ).toBeLessThan(lowest);
  });

  it("⚠⚠ the band is real: somewhere in it the line is EXACTLY invisible", () => {
    // The fixture's own control. If no fade produced a collision, the two tests
    // above would pass on any default at all and prove nothing — so this asserts
    // the hazard exists before the others assert we are clear of it.
    const worst = Array.from({ length: 100 }, (_, i) => (i + 1) / 100).reduce((a, b) =>
      inkOnPage(a) < inkOnPage(b) ? a : b,
    );
    expect(inkOnPage(worst), "no fade collides with --text; re-derive this file").toBeLessThan(1.05);
  });

  it("⚠ the page's own content stays legible at the shipped fade", () => {
    // The half the original reasoning DID consider, checked so that a future
    // change cannot fix the tracing contrast by making the page unreadable.
    // 4.5:1 is WCAG's floor for body text.
    const page = contrast(
      over(PAGE_WHITE, CANVAS, DEFAULT_UNDERLAY_FADE),
      over(PAGE_BLACK, CANVAS, DEFAULT_UNDERLAY_FADE),
    );
    expect(page).toBeGreaterThan(4.5);
  });
});
