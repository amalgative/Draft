/**
 * Theme engine. A theme is a small set of color tokens applied at runtime as CSS
 * custom properties on :root (which tokens.css and the dockview var bindings both
 * read). Presets ship built-in; "custom" stores user-edited colors in settings.
 */
export interface ThemeColors {
  bgApp: string;
  bgPanel: string;
  bgElev: string;
  border: string;
  text: string;
  textDim: string;
  accent: string;
  selection: string;
  /**
   * ⚠⚠ **The three GRIP tokens are the canvas's grab points (spec.md §6.11), and
   * until 2026-09-28 `grip` was DEAD** — labelled in this table, set on `:root`,
   * and read by nothing: `DrawingView` painted grips from `--accent` (cold) and
   * `--danger` (hot and the hover ring), so recolouring the grip changed nothing
   * and recolouring the accent moved every grip with it. Owner-approved that day:
   * grips are independently settable.
   *
   * ⚠ Each preset's grip values EQUAL its accent / danger, so the split changed
   * nothing on screen until someone edits one. Those equalities are pinned in
   * `gripTokens.test.ts` — that is the "defaults equal today's look" promise.
   *
   * ⚠ `gripHot` and `gripHover` are NEW keys. A stored `theme.colors` written
   * before them simply lacks them, and `resolveTheme` merges overrides OVER the
   * preset, so the preset's value fills the gap. Nothing to migrate.
   */
  grip: string;
  /** The hot grip — the one a click has made active (§6.11), filled solid. */
  gripHot: string;
  /** The ring drawn around a HOVERED grip. The grip inside it keeps `grip`. */
  gripHover: string;
  danger: string;
}

export type ThemePreset = "dark" | "light" | "oled";

export const THEME_PRESETS: Record<ThemePreset, ThemeColors> = {
  dark: {
    bgApp: "#0f1013",
    bgPanel: "#16181d",
    bgElev: "#1c1f26",
    border: "#2a2e37",
    text: "#e6e8ec",
    textDim: "#9aa0ab",
    accent: "#00a2ff",
    selection: "#00a2ff",
    grip: "#00a2ff",
    gripHot: "#ff5c5c",
    gripHover: "#ff5c5c",
    danger: "#ff5c5c",
  },
  /**
   * ⚠⚠ **The accent and danger here are DARKER than the obvious iOS-blue/red, and that
   * is deliberate — `themeContrast.test.ts` fails if they are lightened back.**
   *
   * Measured 2026-09-19: `#0a84ff` reached only **3.05:1** against `bgElev` and
   * `#d92d20` only **4.04:1**, both under WCAG AA's 4.5:1 for normal text. Not a
   * theoretical reading — **18 rules in `tokens.css` set `color: var(--accent)`** and
   * **8 set `color: var(--danger)`**; the sized accent rules are **9px, 10px, 11px and
   * 0.85em** (`.mk-sort-caret`, `.pnl-link`, `.profile-active`, `.pnl-linkbtn`), far
   * below the large-text threshold that would have allowed 3:1.
   *
   * ⚠ **The binding surface is `bgElev` (#e7ebf1), NOT white.** A dark foreground loses
   * contrast as the background darkens, so the panel white is the EASIEST of the three
   * and checking against it alone passes a failing palette. That is how this shipped.
   *
   * ⚠ Hue and saturation preserved (210° and 4°); only value moved, to the first step
   * clearing 4.5:1 on all three surfaces rather than to a round number.
   * ⚠⚠ **A VISIBLE change beyond the hue:** `contrastColor` flips on the darker accent,
   * so accent-filled controls now carry light text (5.10:1) instead of near-black.
   *
   * ⚠⚠ **FOUND IN REDLINE FIRST and ported here** (`amalgative_redline@3064ed9f`). The
   * palettes were byte-identical, so the defect was too — but this is a SEPARATE repo
   * with its own gate, not a shared file, and Sequence carries a THIRD copy whose accent
   * is never painted as text. Do not treat the three as one change.
   */
  light: {
    bgApp: "#eef1f5",
    bgPanel: "#ffffff",
    bgElev: "#e7ebf1",
    border: "#ccd3dd",
    text: "#1b1f27",
    textDim: "#5b636f",
    accent: "#0868c9",
    selection: "#0868c9",
    grip: "#0868c9",
    gripHot: "#c92a1e",
    gripHover: "#c92a1e",
    danger: "#c92a1e",
  },
  oled: {
    bgApp: "#000000",
    bgPanel: "#000000",
    bgElev: "#131417",
    border: "#26282e",
    text: "#e6e8ec",
    textDim: "#8b909a",
    accent: "#00a2ff",
    selection: "#00a2ff",
    grip: "#00a2ff",
    gripHot: "#ff5c5c",
    gripHover: "#ff5c5c",
    danger: "#ff5c5c",
  },
};

/** Interface size presets (chrome scale multiplier; the PDF canvas is separate). */
/**
 * ⚠⚠ **NOT RENDERED ANYWHERE — checked 2026-08-27**, and that is why it still
 * holds English. Nothing outside this file reads `UI_SCALES`.
 *
 * ⚠ It is listed in `renderedFieldsHaveKeys.test.ts` for that reason. **A
 * `labelKey` was added here and then REVERTED**: it satisfied that guard while
 * changing nothing a drafter sees, and left four catalogue keys no `t()` call
 * resolves. **Adding a key to silence a guard is the exact failure
 * `a-key-existing-is-not-a-string-rendering` records — a key existing is not a
 * string rendering.** If this table gains a reader, it needs keys AND a reader
 * that uses them.
 */
export const UI_SCALES: { value: string; label: string; scale: number }[] = [
  { value: "0.9", label: "Compact", scale: 0.9 },
  { value: "1", label: "Normal", scale: 1 },
  { value: "1.15", label: "Large", scale: 1.15 },
  { value: "1.3", label: "Extra large", scale: 1.3 },
];

/** Ordered token → CSS variable map (drives both apply and the settings editor). */
export const THEME_TOKENS: { key: keyof ThemeColors; cssVar: string; label: string }[] = [
  { key: "bgApp", cssVar: "--bg-app", label: "App background" },
  { key: "bgPanel", cssVar: "--bg-panel", label: "Panel" },
  { key: "bgElev", cssVar: "--bg-elev", label: "Elevated / controls" },
  { key: "border", cssVar: "--border", label: "Borders" },
  { key: "text", cssVar: "--text", label: "Text" },
  { key: "textDim", cssVar: "--text-dim", label: "Dim text" },
  { key: "accent", cssVar: "--accent", label: "Accent" },
  { key: "selection", cssVar: "--selection", label: "Selected item" },
  // ⚠ The rest label said OUTLINE until 2026-09-28, and the renderer FILLS a grip.
  // Only the hover state has an outline, and it has its own token below.
  { key: "grip", cssVar: "--grip", label: "Grab point" },
  { key: "gripHot", cssVar: "--grip-hot", label: "Grab point (active)" },
  { key: "gripHover", cssVar: "--grip-hover", label: "Grab point (hover outline)" },
  { key: "danger", cssVar: "--danger", label: "Danger" },
];

export interface ThemeSettingsLike {
  /** The base palette. Always a real preset — there is no "custom" preset. */
  preset: ThemePreset;
  /** Per-token overrides on top of the preset. Absent = use the preset as-is. */
  colors?: Partial<ThemeColors>;
}

/**
 * The effective colors: the preset's palette with any per-token overrides merged
 * over it.
 *
 * Customization is *overrides on a base*, not a detached full palette — so a
 * user who recolours the accent still tracks the preset for everything else, and
 * switching preset keeps their edits. This is the settings-cascade shape from
 * spec.md §11.1 applied to colour.
 */
export function resolveTheme(theme: ThemeSettingsLike): ThemeColors {
  const base = THEME_PRESETS[theme.preset];
  return theme.colors ? { ...base, ...theme.colors } : base;
}

function relLuminance(hex: string): number {
  const c = hex.replace("#", "");
  if (c.length < 6) return 0;
  const lin = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/**
 * Is `bg` a DARK surface — one that light text reads better on?
 *
 * ⚠ **Extracted so `contrastColor` and `color-scheme` cannot disagree.** They are
 * two answers to one question, and a second threshold written beside this one is
 * exactly the shape this project keeps finding: both halves right, nothing
 * comparing them, and the surface that drifts is the one nobody re-checks.
 */
export function isDarkSurface(bg: string): boolean {
  const l = relLuminance(bg);
  const onWhite = (1 + 0.05) / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onBlack < onWhite;
}

/** Best-contrast foreground (near-black or near-white) for text on `bg`. */
export function contrastColor(bg: string): string {
  return isDarkSurface(bg) ? "#f5f7fa" : "#0a0a0a";
}

/** 6-digit hex → its three channel bytes. */
function channels(hex: string): number[] {
  const c = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
}

/** Three channel bytes → 6-digit hex, clamped and rounded. */
function toHex(ch: number[]): string {
  return "#" + ch.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

/** WCAG 2.1 contrast ratio between two colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * ⚠⚠ **A SECOND border, for the handful of controls whose ONLY boundary it is.**
 *
 * `--border` reaches **1.21-1.51** against its surfaces in every preset, against WCAG
 * 1.4.11's 3:1, and it is **deliberately not raised** — `themeContrast.test.ts` pins it
 * at that band in both directions. A re-derived classification of all 106 `var(--border)`
 * rules (2026-09-19, brace-matching parse rather than a line regex) found only EIGHT
 * where the border is what identifies the thing: the colour swatches and the native
 * colour inputs. Those carry an ARBITRARY fill and are bounded by nothing else —
 * `ColorField`'s preset list contains `#ffffff`, so on the light preset, whose
 * `bgPanel` is also `#ffffff`, that swatch is literally invisible but for its border.
 * Every other use is a separator, a panel edge, or a control a FILL already identifies;
 * all exempt, and raising them would repaint the whole app.
 *
 * ⚠ **COMPUTED, not authored — the `--accent-fg` precedent.** It is deliberately NOT in
 * `THEME_TOKENS`, so it gains no settings control and no stored-custom-theme field that
 * an older settings file could be missing. A user who picks a pale custom border still
 * gets swatch boundaries they can see.
 *
 * ⚠ **The hue is preserved EXACTLY.** A linear mix toward white or black scales every
 * channel DIFFERENCE by the same factor, so the max/mid/min ordering and their ratios —
 * which is all HSL hue is — survive it untouched. Saturation moves, and has to: value is
 * the only axis that can reach a contrast target.
 *
 * ⚠ The direction comes from the SURFACES, not from the border: lighten on a dark
 * palette, darken on a light one. The step is 1/256 and the FIRST one clearing 3:1
 * against ALL THREE surfaces wins — the smallest visible change that does the job, the
 * same discipline the accent fix used to reach 4.5:1.
 *
 * ⚠ A custom palette whose surfaces straddle light and dark may admit no colour clearing
 * 3:1 on all three, so the loop returns the best it found rather than throwing — a
 * best-effort border is strictly better than the pale one. Only the three SHIPPED
 * presets are asserted, and they are, on every surface (`themeContrast.test.ts`).
 */
export function strongBorder(colors: ThemeColors): string {
  const surfaces = [colors.bgApp, colors.bgPanel, colors.bgElev];
  const worst = (c: string) => Math.min(...surfaces.map((s) => contrastRatio(c, s)));
  const toward = surfaces.reduce((a, s) => a + relLuminance(s), 0) / surfaces.length < 0.5 ? 255 : 0;
  const base = channels(colors.border);
  let best = colors.border;
  let bestWorst = worst(best);
  for (let i = 1; i <= 256; i++) {
    const candidate = toHex(base.map((v) => v + (toward - v) * (i / 256)));
    const w = worst(candidate);
    if (w >= 3) return candidate;
    if (w > bestWorst) [best, bestWorst] = [candidate, w];
  }
  return best;
}

/** Apply theme colors as CSS variables on :root (live). */
export function applyTheme(colors: ThemeColors): void {
  const root = document.documentElement;
  for (const { key, cssVar } of THEME_TOKENS) root.style.setProperty(cssVar, colors[key]);
  // Foreground used on accent-filled controls (auto-contrasting).
  root.style.setProperty("--accent-fg", contrastColor(colors.accent));
  // ⚠ The 3:1 boundary for the few controls a border ALONE identifies — see `strongBorder`.
  root.style.setProperty("--border-strong", strongBorder(colors));
  /**
   * ⚠⚠ **`color-scheme`, or every NATIVE control stays light on a dark theme.**
   * A number input's spinner, a search field, a select's popup and the
   * scrollbars are painted by the engine, not by our CSS — and with no
   * `color-scheme` declared the engine paints them for a light page. On the
   * Linux build that is a white box with white spin arrows sitting in the middle
   * of the dark settings panel; it was reported from there, and the browser
   * preview hides it whenever the developer's own OS is already dark.
   *
   * ⚠ **Derived from the drawing's own background, NOT from the preset name and
   * NOT from the system.** `theme.colors` lets a drafter override any token, so
   * a "dark" preset carrying a light `bgApp` is a real state — keying off the
   * name would leave that drafter with dark controls on a white panel, which is
   * the same bug with the colours swapped. And the app's theme is the app's:
   * following `prefers-color-scheme` would make a drafter who chose Light on a
   * dark desktop get dark spinners.
   */
  root.style.colorScheme = isDarkSurface(colors.bgPanel) ? "dark" : "light";
  /**
   * ⛔ fix/125: the same answer as an ATTRIBUTE, for the few tokens a palette does not
   * carry but whose readable value depends on the surface — the command line's
   * keyword and number tints (`tokens.css`, `:root[data-surface="light"]`).
   */
  root.dataset.surface = isDarkSurface(colors.bgPanel) ? "dark" : "light";
}
