// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import { registry } from "../commands/registry";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { ALL_SETTING_ROWS } from "../ui/settings/settingsSchema";
import { write } from "../ui/settings/settingPath";
import { THEME_CHOICES, presetFor, themeChoice, useSystemPrefersDark } from "./themeChoice";
import { THEME_PRESETS } from "./themes";

/**
 * ⛔⛔ fix/125 — the owner's four themes: Dark · Light · OLED · System, Dark by
 * default. The engine had the three palettes and NO door: `setTheme` had no caller
 * and the settings file never held a theme, so every drafter got Dark.
 */
const initial = useSettingsStore.getInitialState().drafting;
let roots: Root[] = [];
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({ uiTheme: initial.uiTheme });
  delete (window as { matchMedia?: unknown }).matchMedia;
});

/** A desktop whose preference can be flipped, as `matchMedia` reports it. */
function fakeDesktop(dark: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    get matches() {
      return dark;
    },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  };
  (window as { matchMedia?: unknown }).matchMedia = () => mql;
  return {
    flip(next: boolean) {
      dark = next;
      listeners.forEach((f) => f());
    },
  };
}

describe("the choice and the palette it draws with", () => {
  it("Dark by default — nothing changes until a drafter picks", () => {
    expect(initial.uiTheme).toBe("dark");
  });
  it("Dark, Light and OLED are themselves; System is Dark or Light by the desktop", () => {
    expect(presetFor("dark", false)).toBe("dark");
    expect(presetFor("light", true)).toBe("light");
    expect(presetFor("oled", false)).toBe("oled");
    expect(presetFor("system", true)).toBe("dark");
    expect(presetFor("system", false)).toBe("light");
    for (const c of THEME_CHOICES) expect(THEME_PRESETS[presetFor(c, true)], c).toBeDefined();
  });
  it("a value it does not know is Dark (a settings file is editable by hand)", () => {
    expect(themeChoice("sepia")).toBe("dark");
    expect(themeChoice(undefined)).toBe("dark");
  });

  it("⛔ System follows the desktop LIVE when the webview reports a change", () => {
    const desktop = fakeDesktop(true);
    let seen: boolean[] = [];
    function Probe() {
      seen.push(useSystemPrefersDark());
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const r = createRoot(host);
    roots.push(r);
    act(() => r.render(<Probe />));
    expect(seen[seen.length - 1]).toBe(true);
    act(() => desktop.flip(false));
    expect(seen[seen.length - 1]).toBe(false);
    seen = [];
  });
});

describe("⛔ every door writes the ONE setting", () => {
  it("Settings ▸ Interface ▸ Theme: a segmented Dark · Light · OLED · System, naming THEME", () => {
    const row = ALL_SETTING_ROWS.find((r) => r.key === "uiTheme")!;
    expect(row.command).toBe("THEME");
    expect(row.control.kind).toBe("choice");
    if (row.control.kind !== "choice") return;
    expect(row.control.segmented).toBe(true);
    expect(row.control.options).toEqual(["dark", "light", "oled", "system"]);
    const st = useSettingsStore.getState();
    act(() => st.setDrafting(write(st.drafting, "uiTheme", "light")));
    expect(useSettingsStore.getState().drafting.uiTheme).toBe("light");
  });

  it("THEME: names its four once; OLED writes oled; System says what it resolved to", async () => {
    fakeDesktop(false);
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const echoes: string[] = [];
    const s = new CommandSession(new Drawing("d", "D"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: (e) => echoes.push(e) });
    const def = registry.get("settings.theme") as CommandDef;
    const run = async (answer: string) => {
      const running = s.run(def);
      await settle();
      const prompt = s.prompt;
      s.submitText(answer);
      await settle();
      await running;
      return prompt;
    };
    const p = await run("OLED");
    expect(p.split("[Dark/Light/OLED/System]").length - 1, p).toBe(1);
    expect(useSettingsStore.getState().drafting.uiTheme).toBe("oled");
    await run("S");
    expect(useSettingsStore.getState().drafting.uiTheme).toBe("system");
    expect(echoes[echoes.length - 1]).toBe(t("theme.echo.system", { preset: t("interface.theme.light") }));
  });
});

describe("⛔ App draws with the chosen palette, through the engine's own setter", () => {
  it("App resolves uiTheme (System via the desktop) and hands it to setTheme", () => {
    const src = (readFileSync("src/ui/App.tsx", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).toMatch(/presetFor\(themeChoice\(drafting\.uiTheme\), prefersDark\)/);
    expect(src).toMatch(/useSystemPrefersDark\(\)/);
    expect(src).toMatch(/setTheme\(\{ preset: wantedPreset \}\)/);
    expect(src).toMatch(/applyTheme\(resolveTheme\(theme\)\)/);
  });
});
