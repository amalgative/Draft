// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { THEME_PRESETS, applyTheme, contrastRatio, resolveTheme } from "./themes";

/**
 * ⛔⛔ fix/125 — what a contrast sweep of the LIGHT theme found, held. The theme was
 * unreachable until fix/125 gave it a door, so nothing had ever looked; the sweep
 * (every text element against its effective background, in the running app, every
 * panel, menu, dialog, window and rail position) measured these, all now fixed:
 *
 *   · the command line's keyword and number tints — dark-only literals (2.2:1, 1.8:1);
 *   · the About box — the licensing module reads `--fg` / `--fg-dim` / `--bg`, which
 *     Draft never defined, so its DARK fallbacks applied in every theme (1.02:1);
 *   · menu chords and aliases — dimmed by OPACITY on top of a colour (2.4–3.8:1);
 *   · the status bar's zoom and "Scale" — an extra 0.7 opacity (3.1:1; 4.0:1 in Dark);
 *   · the 3D view's presets — the chrome's dim text on the always-dark drawing (3.0:1).
 */
const css = readFileSync("src/theme/tokens.css", "utf8") as string;
const block = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `no ${selector} rule`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
};
const value = (rule: string, prop: string): string => new RegExp(`${prop}:\\s*([^;]+);`).exec(rule)?.[1]?.trim() ?? "";

describe("the light surface's own tints", () => {
  it("⛔ applyTheme says which surface it painted, as data-surface", () => {
    applyTheme(resolveTheme({ preset: "light" }));
    expect(document.documentElement.dataset.surface).toBe("light");
    applyTheme(resolveTheme({ preset: "oled" }));
    expect(document.documentElement.dataset.surface).toBe("dark");
  });

  it("⛔ the command line's keyword and number tints read at 4.5:1 on BOTH light surfaces", () => {
    const light = block(':root[data-surface="light"]');
    for (const prop of ["--cmd-keyword", "--cmd-number"]) {
      const v = value(light, prop);
      expect(v, prop).toMatch(/^#[0-9a-f]{6}$/i);
      for (const bg of [THEME_PRESETS.light.bgPanel, THEME_PRESETS.light.bgElev]) {
        expect(contrastRatio(v, bg), `${prop} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("the host supplies the licensing module's contract", () => {
  it("⛔ .lic-overlay defines --fg, --fg-dim and --bg from Draft's own tokens", () => {
    const lic = block(".lic-overlay");
    expect(value(lic, "--fg")).toBe("var(--text)");
    expect(value(lic, "--fg-dim")).toBe("var(--text-dim)");
    expect(value(lic, "--bg")).toBe("var(--bg-app)");
  });
});

describe("dim by TOKEN, never by opacity", () => {
  it("⛔ chords and aliases take --text-dim and carry no opacity", () => {
    expect(value(block(".menu-chord"), "color")).toBe("var(--text-dim)");
    expect(value(block(".menu-chord"), "opacity")).toBe("");
    expect(value(block(".menu-alias"), "color")).toBe("var(--text-dim)");
  });
  it("⛔ no Draft-owned chord or alias adds an inline opacity (the pinned Fieldset is outranked in CSS)", () => {
    for (const f of ["src/ui/SettingsPanel.tsx", "src/ui/PlotPreview.tsx", "src/ui/panels/panelMenu.tsx", "src/ui/StatusBar.tsx"]) {
      const src = readFileSync(f, "utf8") as string;
      expect(/className="menu-(chord|alias)"[^>]*opacity/.test(src), f).toBe(false);
    }
    expect(css).toMatch(/legend > \.menu-chord \{\s*opacity: 1 !important;/);
    const status = readFileSync("src/ui/StatusBar.tsx", "utf8") as string;
    expect(status).not.toMatch(/data-testid="status-zoom" style=\{\{ opacity/);
  });
  it("⛔ the 3D view's presets take the CANVAS's text colour — they sit on the dark drawing", () => {
    expect(value(block(".view3d-presets,\n.view3d-presets .uisel-btn,\n.view3d-presets .uisel-label"), "color")).toBe("var(--canvas-text)");
    expect(readFileSync("src/ui/View3D.tsx", "utf8") as string).toMatch(/className="view3d-presets"/);
  });
});

function rgbToHex(raw: string): string {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(raw);
  if (!m) return raw;
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
}

describe("3D ViewCube and visual-style HUD contrast", () => {
  const requiredTokens = [
    "--hud-bg",
    "--hud-border",
    "--hud-text",
    "--hud-text-dim",
    "--hud-control-bg",
    "--viewcube-face-bg",
    "--viewcube-face-border",
    "--viewcube-label",
  ];

  it("defines all ViewCube and HUD tokens in both dark (:root) and light surfaces", () => {
    const dark = block(":root");
    const light = block(':root[data-surface="light"]');
    for (const tok of requiredTokens) {
      expect(value(dark, tok), `dark ${tok}`).not.toBe("");
      expect(value(light, tok), `light ${tok}`).not.toBe("");
    }
  });

  it("clears WCAG AA (4.5:1) for ViewCube labels and HUD picker text in light and dark modes", () => {
    const dark = block(":root");
    const light = block(':root[data-surface="light"]');

    expect(contrastRatio(value(light, "--viewcube-label"), rgbToHex(value(light, "--viewcube-face-bg")))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(light, "--hud-text"), value(light, "--hud-control-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(light, "--hud-text-dim"), value(light, "--hud-control-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(light, "--hud-text"), rgbToHex(value(light, "--hud-bg")))).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(value(dark, "--viewcube-label"), rgbToHex(value(dark, "--viewcube-face-bg")))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(dark, "--hud-text"), rgbToHex(value(dark, "--hud-control-bg")))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(dark, "--hud-text-dim"), rgbToHex(value(dark, "--hud-control-bg")))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(value(dark, "--hud-text"), rgbToHex(value(dark, "--hud-bg")))).toBeGreaterThanOrEqual(4.5);
  });

  it("removes hardcoded dark rgba HUD backgrounds from View3D.tsx", () => {
    const view3d = readFileSync("src/ui/View3D.tsx", "utf8") as string;
    expect(view3d).not.toContain("rgba(20,22,26");
  });
});
