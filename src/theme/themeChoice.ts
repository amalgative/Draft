import { useSyncExternalStore } from "react";
import type { ThemePreset } from "./themes";

/**
 * ⛔⛔ **The drafter's theme — fix/125, 2026-10-31.** The engine (`THEME_PRESETS`,
 * `resolveTheme`, `applyTheme`, the store's `setTheme`) existed with Dark, Light and
 * OLED palettes and NOTHING to choose one: `setTheme` had no caller and the settings
 * file never held a theme, so the app was dark for everyone, always. The owner
 * chose four: **Dark · Light · OLED · System**, Dark by default so nothing changes
 * until a drafter picks.
 *
 * **System** follows the desktop's light / dark preference as the webview reports it
 * (`prefers-color-scheme`), and follows it LIVE where the webview does. ⚠ On Linux the
 * webview's answer is GTK's, which is fixed when Draft starts (`GTK_THEME`, set by
 * the AppImage's hook and corrected in `src-tauri/src/lib.rs`), so a desktop flip
 * reaches Draft at its next start there — measured, see spec §11.2.
 *
 * ⚠ The DRAWING stays dark in every theme (`--canvas-bg` / `--canvas-text`): a
 * drafter's linework colours are chosen against it, and a light canvas would quietly
 * change what every "white" line means.
 */
export const THEME_CHOICES = ["dark", "light", "oled", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** The stored choice, or Dark for anything it does not know (a settings file is editable by hand). */
export function themeChoice(stored: unknown): ThemeChoice {
  return (THEME_CHOICES as readonly unknown[]).includes(stored) ? (stored as ThemeChoice) : "dark";
}

/** The palette a choice draws with: System is Dark or Light by the desktop's preference. */
export function presetFor(choice: ThemeChoice, systemPrefersDark: boolean): ThemePreset {
  if (choice === "system") return systemPrefersDark ? "dark" : "light";
  return choice;
}

const QUERY = "(prefers-color-scheme: dark)";
const media = (): MediaQueryList | null =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;

/** What the webview says the desktop prefers — Dark when it cannot say. */
export function systemPrefersDark(): boolean {
  return media()?.matches ?? true;
}

function subscribe(onChange: () => void): () => void {
  const m = media();
  if (!m) return () => {};
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}

/** The desktop's preference, re-read whenever the webview reports a change. */
export function useSystemPrefersDark(): boolean {
  return useSyncExternalStore(subscribe, systemPrefersDark, () => true);
}
