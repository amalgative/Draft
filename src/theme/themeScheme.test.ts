import { describe, expect, it } from "vitest";
import { THEME_PRESETS, contrastColor, isDarkSurface, resolveTheme } from "./themes";

/**
 * Which surfaces are DARK — the decision behind both the auto-contrasting text
 * colour and the `color-scheme` that native controls are painted with.
 *
 * ⚠⚠ **The bug this guards is invisible to every other test AND to the browser
 * preview.** A number input's spinner, a search field, a select popup and the
 * scrollbars are painted by the engine rather than by our CSS, so with no
 * `color-scheme` declared they come out styled for a light page — white boxes in
 * the middle of a dark settings panel. It was reported from the Linux build,
 * and a developer whose own OS is already dark never sees it in a browser.
 *
 * The DOM write itself is one line in `applyTheme` and there is no DOM in this
 * suite; what is worth pinning is the DECISION, which is shared and can drift.
 */

describe("dark and light surfaces", () => {
  it("classifies every shipped preset the way its name promises", () => {
    expect(isDarkSurface(THEME_PRESETS.dark.bgPanel)).toBe(true);
    expect(isDarkSurface(THEME_PRESETS.oled.bgPanel)).toBe(true);
    expect(isDarkSurface(THEME_PRESETS.light.bgPanel)).toBe(false);
  });

  it("⚠ never disagrees with the text colour drawn on the same surface", () => {
    // The reason `isDarkSurface` was extracted rather than a second threshold
    // written next to it. A surface with light text and light native controls
    // is the exact failure being fixed, arriving from the other direction.
    for (const colors of Object.values(THEME_PRESETS)) {
      for (const bg of [colors.bgApp, colors.bgPanel, colors.bgElev, colors.accent]) {
        const wantsLightText = contrastColor(bg) === "#f5f7fa";
        expect(isDarkSurface(bg), `${bg} disagreed with its own text colour`).toBe(wantsLightText);
      }
    }
  });

  it("follows an OVERRIDDEN background rather than the preset's name", () => {
    // §11.1's cascade lets a drafter override any token, so "the dark preset
    // with a light panel" is a real state. Keying off the preset name would
    // give that drafter dark spinners on a white panel — the same bug with the
    // colours swapped.
    const overridden = resolveTheme({ preset: "dark", colors: { bgPanel: "#ffffff" } });
    expect(overridden.bgPanel).toBe("#ffffff");
    expect(isDarkSurface(overridden.bgPanel)).toBe(false);

    const darkened = resolveTheme({ preset: "light", colors: { bgPanel: "#101216" } });
    expect(isDarkSurface(darkened.bgPanel)).toBe(true);
  });

  it("still answers the extremes the obvious way", () => {
    expect(isDarkSurface("#000000")).toBe(true);
    expect(isDarkSurface("#ffffff")).toBe(false);
  });

  it("keeps `contrastColor`'s existing answers exactly", () => {
    // The extraction must not have moved the threshold: these are the values
    // every accent-filled control was already being drawn with.
    expect(contrastColor("#ffffff")).toBe("#0a0a0a");
    expect(contrastColor("#000000")).toBe("#f5f7fa");
    expect(contrastColor(THEME_PRESETS.dark.accent)).toBe(contrastColor("#a78bfa"));
  });

  it("defaults built-in themes to Draft purple accents", () => {
    expect(THEME_PRESETS.dark.accent).toBe("#a78bfa");
    expect(THEME_PRESETS.oled.accent).toBe("#a78bfa");
    expect(THEME_PRESETS.light.accent).toBe("#7c3aed");
  });
});
