// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { applyTheme, contrastRatio, THEME_PRESETS, type ThemePreset } from "../theme/themes";
import { FloatingWindow } from "./FloatingWindow";
import { Corner3DPane } from "./Corner3D";

/**
 * ⛔⛔ fix/119 (2026-10-31) — a floating window's title strip is READABLE in every
 * theme. It was not: the frame read `var(--panel-bg, #1b1d21)` and
 * `var(--panel-header-bg, #23262c)`, which no stylesheet defines, so the window
 * stayed dark in the LIGHT theme under the theme's own dark text — 1.09:1,
 * measured in WebKitGTK. §16.5's corner 3D window drew its themed dim text
 * straight on the always-dark canvas: 2.98:1.
 *
 * ⚠ jsdom resolves no `var()`, so this resolves the strip's INLINE values
 * against the variables the theme engine set on `:root` (`applyTheme`) — and a
 * name the engine did not set FAILS rather than passing on a fallback, which is
 * the defect itself. `tokensDefined.test.ts` holds the names; this holds the
 * contrast the names produce.
 */
vi.mock("./View3D", () => ({ View3D: () => null }));

let roots: Root[] = [];
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  applyTheme(THEME_PRESETS.dark);
});
const mount = (node: React.ReactNode) => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
};

/** An inline `var(--x[, fallback])` resolved against what the theme engine set — NOT the fallback. */
const resolve = (value: string): string => {
  const m = /^var\(\s*(--[A-Za-z0-9-]+)/.exec(value.trim());
  if (!m) return value;
  const v = document.documentElement.style.getPropertyValue(m[1]!).trim();
  expect(v, `${m[1]} is not a theme token — its fallback would be drawn in every theme`).not.toBe("");
  return v;
};
const strip = () => document.querySelector<HTMLElement>("[data-window-title]")!;

const PRESETS: ThemePreset[] = ["dark", "light", "oled"];
const drawing = new Drawing("d", "T");
const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });

describe("⛔⛔ a floating window's title strip is readable in every theme", () => {
  for (const preset of PRESETS) {
    it(`⛔ FloatingWindow (node graph, Publish), ${preset}: title text on its strip ≥ 4.5:1, and the frame is the THEME's panel`, () => {
      applyTheme(THEME_PRESETS[preset]);
      mount(
        <FloatingWindow title="W" box={{ x: 0, y: 0, width: 300, height: 200 }} onChange={() => {}} onClose={() => {}} onReset={() => {}}>
          <div />
        </FloatingWindow>,
      );
      const s = strip();
      const bg = resolve(s.style.background);
      const fg = resolve(s.style.color);
      expect(contrastRatio(fg, bg), `${preset}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      // The frame follows the theme — the docked panels' own token.
      expect(resolve(s.parentElement!.style.background)).toBe(THEME_PRESETS[preset].bgPanel);
    });

    it(`⛔ the corner 3D window, ${preset}: its title strip has its OWN themed background, and the text reads on it`, () => {
      applyTheme(THEME_PRESETS[preset]);
      mount(<Corner3DPane drawing={drawing} session={session} onClose={() => {}} />);
      const s = strip();
      expect(s.style.background, "no background of its own: the dim text sat on the dark canvas").not.toBe("");
      const bg = resolve(s.style.background);
      const fg = resolve(s.style.color);
      expect(contrastRatio(fg, bg), `${preset}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    });
  }
});
