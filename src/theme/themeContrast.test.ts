import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; same directive and same reason as
// `tokensDefined.test.ts` and `net/versionDrift.test.ts`. ⚠ `node:path` is AVOIDED rather
// than suppressed — `new URL(".", import.meta.url)` needs no types.
import { readFileSync } from "node:fs";
import { strongBorder, THEME_PRESETS, type ThemeColors } from "./themes";

/**
 * **Every shipped preset must be READABLE.** WCAG 2.1 AA over the palettes themselves.
 *
 * ## ⚠⚠ Why this was needed, and where it came from
 *
 * The light palette shipped `accent: #0a84ff` at **3.05:1** on `bgElev` and
 * `danger: #d92d20` at **4.04:1**, both under AA's 4.5:1 for normal text. Nothing could
 * see it: `themeScheme.test.ts` checks which surfaces are dark, `tokensDefined.test.ts`
 * checks that every token READ is DEFINED — neither asks whether a defined token is
 * legible against the surface it lands on.
 *
 * ⚠⚠ **Found in Amalgative Redline (`@3064ed9f`) and ported.** The two palettes were
 * byte-identical, so the defect was identical. ⚠ **`themes.ts` is NOT a portable file
 * under the landing rule** — it is not byte-identical between the repos and no drift gate
 * names it, so this is an ordinary independent fix, not half of a landing.
 *
 * ## ⚠⚠ The ratio is computed HERE, deliberately duplicating `themes.ts`
 *
 * `contrastColor` is not reused: it answers a different question (which foreground to put
 * ON a fill) and importing its luminance helper would make this one instrument agreeing
 * with itself. Written from the WCAG definition instead. `CLAUDE.md`: *two instruments
 * agreeing is not coverage if both are pointed the same way.*
 *
 * ## ⚠ Which threshold applies to what
 *
 * - `text`, `textDim` → **4.5:1**, body text.
 * - `accent` → **4.5:1**, because 18 rules in `tokens.css` paint TEXT with it, four of
 *   them at 9-11px. ▶ If that ever stops being true the threshold could drop to 3:1 —
 *   but only after re-measuring `tokens.css`, which the last test in this file forces.
 * - `danger` → **4.5:1**; 8 rules paint text with it, including `.error` and
 *   `.menubar-error`, which is the worst possible place for unreadable text.
 * - `border` → 3:1 under WCAG 1.4.11, **and it FAILS (1.21-1.51) in all three presets.**
 *   Recorded and pinned at the bottom rather than asserted, because raising it repaints
 *   every panel edge and needs a decision about which borders identify a control.
 * - `border-strong` → the OTHER HALF of that decision, and it IS asserted at 3:1. ⚠⚠ **The
 *   two must be read together.** It is computed by `strongBorder()` and painted by the
 *   seven rules where a border is a control's only boundary — the colour swatches and the
 *   native colour inputs, whose fill is arbitrary; the pale `border` keeps the rest, where
 *   it is a separator, a panel edge, or a control a FILL already identifies.
 *
 * ⚠ The binding surface is `bgElev`, NOT the white panel: a dark foreground loses
 * contrast as its background darkens, so checking the lightest surface alone passes a
 * failing palette.
 */

const SURFACES = ["bgApp", "bgPanel", "bgElev"] as const;
const TEXT_TOKENS = ["text", "textDim", "accent", "danger"] as const;

/** WCAG 2.1 relative luminance, written from the definition rather than imported. */
function luminance(hex: string): number {
  const c = hex.replace("#", "");
  expect(c, `not a 6-digit hex: ${hex}`).toHaveLength(6);
  const channel = (i: number) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("theme contrast", () => {
  /** ⚠ The control: the formula must reproduce the two ratios WCAG itself fixes. */
  it("⚠⚠ THE CONTROL — the ratio formula reproduces WCAG's own endpoints", () => {
    expect(ratio("#ffffff", "#000000")).toBeCloseTo(21, 3);
    expect(ratio("#ffffff", "#ffffff")).toBeCloseTo(1, 3);
    /* ⚠ Asymmetry would make every assertion below depend on argument order. */
    expect(ratio("#0868c9", "#ffffff")).toBe(ratio("#ffffff", "#0868c9"));
  });

  for (const [name, palette] of Object.entries(THEME_PRESETS) as [string, ThemeColors][]) {
    it(`⚠⚠ ${name}: every text colour clears WCAG AA (4.5:1) on every surface`, () => {
      const failures: string[] = [];
      for (const fg of TEXT_TOKENS)
        for (const bg of SURFACES) {
          const r = ratio(palette[fg], palette[bg]);
          if (r < 4.5) failures.push(`${fg} (${palette[fg]}) on ${bg} (${palette[bg]}) = ${r.toFixed(2)}:1`);
        }
      expect(
        failures,
        "WCAG AA needs 4.5:1 for normal text and these ARE normal text — 18 rules paint the " +
          "accent at 9-11px and 8 paint errors in danger. Darken the token at constant hue until " +
          "it clears on bgElev, which is the binding surface.",
      ).toEqual([]);
    });

    /**
     * ⚠⚠ **ANTI-VACUITY.** The loop above passes trivially if either list empties or a
     * preset loses its tokens, and an empty failure list is indistinguishable from a real
     * one. Assert the POPULATION, which cannot shrink while the presets exist.
     */
    it(`⚠ ${name}: the check above actually compared 12 real pairs`, () => {
      const pairs = TEXT_TOKENS.flatMap((fg) => SURFACES.map((bg) => [palette[fg], palette[bg]]));
      expect(pairs).toHaveLength(12);
      for (const [a, b] of pairs) {
        expect(a).toMatch(/^#[0-9a-f]{6}$/);
        expect(b).toMatch(/^#[0-9a-f]{6}$/);
      }
    });
  }

  /**
   * ⚠⚠⚠ **A RECORDED FAILURE, HELD AT ITS MEASURED VALUE — not an amnesty.**
   *
   * `border` reaches 1.21-1.51 against its surfaces, against WCAG 1.4.11's 3:1. Raising
   * it is a visible redesign of every panel edge and needs a decision about which borders
   * IDENTIFY a control (most are decorative, and decorative ones are exempt).
   *
   * ▶ The band asserts the CURRENT value, so moving it in EITHER direction fails —
   * improving it is meant to be a deliberate edit with the design decision made.
   * ⚠ Written as a band rather than `< 3`, which would keep passing while somebody made
   * the contrast WORSE.
   */
  it("⚠⚠ RECORDED: `border` misses WCAG 1.4.11's 3:1 in every preset — pinned, not forgiven", () => {
    const measured: Record<string, number> = {};
    for (const [name, palette] of Object.entries(THEME_PRESETS) as [string, ThemeColors][])
      for (const bg of SURFACES) measured[`${name}.${bg}`] = Number(ratio(palette.border, palette[bg]).toFixed(2));
    expect(Object.keys(measured)).toHaveLength(9);
    for (const [where, r] of Object.entries(measured))
      expect(r, `border contrast at ${where} left the recorded band 1.15-1.60`).toBeGreaterThanOrEqual(1.15);
    for (const [where, r] of Object.entries(measured))
      expect(r, `border contrast at ${where} ROSE above the recorded band — say which borders are structural and move the band deliberately`).toBeLessThanOrEqual(1.6);
  });

  /**
   * ⚠ The 4.5:1 threshold on `accent` rests on a fact about ANOTHER file. If nothing
   * paints text in the accent any more, that threshold may be the wrong one — and nobody
   * would know to revisit it without this.
   */
  it("⚠⚠ the accent IS still used as a text colour — which is what forces 4.5:1 on it", () => {
    const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8") as string;
    expect(css.length, "tokens.css read as nothing — the assertion below would be vacuous").toBeGreaterThan(1000);
    const textUses = css.match(/(^|[;{])\s*color\s*:\s*var\(--accent\)/gm) ?? [];
    expect(
      textUses.length,
      "No rule paints text in --accent any more. That does not fail the palette — it means the " +
        "4.5:1 threshold on `accent` may now be the wrong one. Re-measure and decide; do not just delete this.",
    ).toBeGreaterThan(0);
  });

  /**
   * ⚠⚠ **THE OTHER HALF OF THE BORDER DECISION — and this one is a real 3:1 assertion.**
   *
   * The band above pins `--border` where it is. This asserts that the token the few
   * controls a border ALONE identifies now use CLEARS WCAG 1.4.11 on every surface of
   * every preset. Raising `--border` itself is still refused: a re-derived classification
   * of all 129 `var(--border)` rules in this sheet (2026-09-19, a brace-matching parse
   * rather than a line regex) put only SEVEN in that category.
   *
   * ⚠ `strongBorder` is IMPORTED but the ratio is NOT — the arithmetic here is written
   * from the WCAG definition, so what is checked is the module's OUTPUT measured by an
   * independent instrument, exactly as the preset colours above are.
   */
  it("⚠⚠⚠ `--border-strong` clears WCAG 1.4.11's 3:1 on EVERY surface of EVERY preset", () => {
    const measured: Record<string, number> = {};
    for (const [name, palette] of Object.entries(THEME_PRESETS) as [string, ThemeColors][]) {
      const strong = strongBorder(palette);
      expect(strong, `${name}: strongBorder returned something that is not a hex colour`).toMatch(
        /^#[0-9a-f]{6}$/,
      );
      for (const bg of SURFACES) measured[`${name}.${bg}`] = Number(ratio(strong, palette[bg]).toFixed(2));
    }
    expect(Object.keys(measured), "3 presets × 3 surfaces — or the sweep below is vacuous").toHaveLength(9);
    const failures = Object.entries(measured).filter(([, r]) => r < 3);
    expect(
      failures,
      "--border-strong is the ONLY boundary of the colour swatches and the native colour inputs, whose " +
        "fill is arbitrary — a white swatch on the light preset's white panel is bounded by nothing else.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **It must be STRONGER than `--border`, not merely different.** Without this the
   * assertion above would pass on a colour that cleared 3:1 while being visually
   * indistinguishable from the pale border — and the whole point is that it is visible.
   */
  it("⚠ `--border-strong` is a real improvement on `--border`, in every preset", () => {
    for (const [name, palette] of Object.entries(THEME_PRESETS) as [string, ThemeColors][]) {
      const strong = strongBorder(palette);
      expect(strong, `${name}: strongBorder returned the pale border unchanged`).not.toBe(palette.border);
      for (const bg of SURFACES)
        expect(
          ratio(strong, palette[bg]),
          `${name}: --border-strong is no better than --border against ${bg}`,
        ).toBeGreaterThan(ratio(palette.border, palette[bg]));
    }
  });

  /**
   * ⚠⚠ **The `:root` literal is a HAND-COPIED DERIVED VALUE, which is the kind that goes
   * stale in silence.** `applyTheme` overwrites it, but not before the first paint, so a
   * wrong literal is a visible flash nobody would attribute to this file. It is the dark
   * preset's value because `:root` is the dark palette throughout.
   */
  it("⚠⚠ tokens.css's `--border-strong` literal still equals `strongBorder(dark)`", () => {
    const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8") as string;
    expect(css.length, "tokens.css read as nothing — the assertion below would be vacuous").toBeGreaterThan(1000);
    const declared = css.match(/^\s*--border-strong\s*:\s*(#[0-9a-f]{6})\s*;/m)?.[1];
    expect(declared, "no `--border-strong: #rrggbb;` in tokens.css — the pre-paint fallback is gone").toBeTruthy();
    expect(
      declared,
      "the pre-paint fallback has drifted from what the theme engine computes for the dark preset",
    ).toBe(strongBorder(THEME_PRESETS.dark));
  });

  /**
   * ⚠⚠⚠ **WHICH RULES PAINT WITH IT — PINNED BY NAME, NOT COUNTED.**
   *
   * The 3:1 assertion above goes quietly vacuous the day somebody sweeps the swatches
   * back to `--border`: a token nothing reads cannot fail a contrast rule. A COUNT would
   * not catch it either — one rule reverted and one added reads as no change at all.
   *
   * ▶ So the SET is pinned, and both directions are the point: losing a rule means a
   * control is back on the pale border, GAINING one means the token is spreading onto the
   * decorative borders the band above deliberately leaves alone. Either way somebody has
   * to re-make the decision rather than re-run a sweep. (`CLAUDE.md`: name the object
   * beside the number.)
   *
   * ⛔ **`.propbar-gtoggle` joined on 2026-10-31 (fix/109), on THIS test's own criterion:**
   * the properties bar's Layer / Text / Dimension / Hatch toggles, OFF, are `--bg-elev` on
   * `--bg-panel` — 1.08:1 measured in WebKitGTK — so the border is their only boundary, and
   * the owner asked for exactly that: *a button around them*. Measured border against panel:
   * 3.27:1 dark, 3.61:1 light.
   *
   * ⚠ **The list is EIGHT here (seven before fix/109) and EIGHT in Amalgative Redline**, which is not drift:
   * Redline's `.pnl-visual-swatch` is its search panel's sampled-colour chip and this app
   * has no such control. ⚠ Five of the seven are inherited fork rules for markup Draft
   * does not render today; they are changed anyway, because leaving a forked rule behind
   * is exactly how the two sheets drifted to 44 differing selectors.
   */
  it("⚠⚠⚠ `--border-strong` is painted by exactly the rules it was classified onto", () => {
    const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8") as string;
    expect(css.length, "tokens.css read as nothing — the assertion below would be vacuous").toBeGreaterThan(1000);
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...stripped.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter((m) => m[2].includes("var(--border-strong)"))
      .map((m) => m[1].trim().replace(/\s+/g, " "))
      .sort();
    expect(
      selectors,
      "the rules painting with --border-strong have changed. It exists for controls whose FILL is " +
        "arbitrary — colour swatches and native colour inputs — so the border is their only boundary. " +
        "A rule LOST means such a control is back on the pale --border; a rule GAINED means the token " +
        "is spreading onto the decorative borders the recorded band above deliberately keeps pale.",
    ).toEqual([
      ".colorfield-none-sw",
      ".colorfield-sw",
      ".flag-color-input",
      ".flag-swatch",
      '.frow input[type="color"]',
      ".lyr-swatch",
      ".propbar-gtoggle",
      '.props-ctl input[type="color"]',
    ]);
  });
});
