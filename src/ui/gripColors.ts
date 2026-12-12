import { useSettingsStore } from "../state/settingsStore";
import { cssVar } from "./common/cssVar";

/**
 * The three GRIP colours the canvas paints with (spec.md §6.11): the drafter's
 * `GRIPCOLOR` choice where there is one, otherwise the theme's grip token.
 *
 * ⚠⚠ **ONE resolver, and every grip-painting site goes through it.** Until
 * 2026-09-28 `DrawingView` built its grip colours twice — once per paint layer —
 * and both copies read `--accent` and `--danger`, so the theme's `--grip` token
 * had a label and no reader. A second copy is where the next one drifts;
 * `gripTokens.test.ts` sweeps for grip colours picked anywhere else.
 *
 * ⚠ The fallbacks are the DARK preset's values, used only when `:root` carries
 * no token at all (before `applyTheme` has run).
 */
export function gripColors(): { grip: string; gripHot: string; gripHover: string } {
  const d = useSettingsStore.getState().drafting;
  return {
    grip: d.gripColor || cssVar("--grip", "#00a2ff"),
    gripHot: d.gripHotColor || cssVar("--grip-hot", "#ff5c5c"),
    gripHover: d.gripHoverColor || cssVar("--grip-hover", "#ff5c5c"),
  };
}
