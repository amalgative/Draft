import type { VisualStyle } from "../engine/render3d/visualStyle";
import { isDarkSurface, type ThemePreset } from "./themes";

/**
 * Default viewport, grid, axis, arrow, and sheet backdrop colors per theme.
 *
 * All settings overrides default to `""` (follow the active theme), so switching
 * between Dark, Light, OLED, and System immediately gives readable viewports,
 * sheets, and linework contrast without locking users out of custom colors.
 */
export interface ThemeViewportDefaults {
  readonly bg2d: string;
  readonly bg3d: string;
  readonly sheetBackdrop: string;
  readonly gridMinor: string;
  readonly gridMajor: string;
  readonly grid3dMinor: string;
  readonly grid3dMajor: string;
  readonly axisX: string;
  readonly axisY: string;
  readonly axisZ: string;
  readonly grid3dAxisX: string;
  readonly grid3dAxisY: string;
  readonly grid3dAxisZ: string;
  readonly triadX: string;
  readonly triadY: string;
  readonly triadZ: string;
  readonly crosshair: string;
}

export const THEME_VIEWPORT_DEFAULTS: Record<ThemePreset, ThemeViewportDefaults> = {
  dark: {
    bg2d: "#14161a",
    bg3d: "#14161a",
    sheetBackdrop: "#14161a",
    gridMinor: "#232830",
    gridMajor: "#333b47",
    grid3dMinor: "#262c35",
    grid3dMajor: "#39424f",
    axisX: "#8c4444",
    axisY: "#3f8c56",
    axisZ: "#3f6f8c",
    grid3dAxisX: "#d9615f",
    grid3dAxisY: "#56c07a",
    grid3dAxisZ: "#5aa6e0",
    triadX: "#e5484d",
    triadY: "#46a758",
    triadZ: "#3b82f6",
    crosshair: "#c8cdd6",
  },
  light: {
    bg2d: "#f5f7fa",
    bg3d: "#eef2f6",
    sheetBackdrop: "#dde2e9",
    gridMinor: "#e2e6ed",
    gridMajor: "#cbd2dd",
    grid3dMinor: "#d9dfe8",
    grid3dMajor: "#bcc5d4",
    axisX: "#c84b4b",
    axisY: "#2f8a4e",
    axisZ: "#2f6fa3",
    grid3dAxisX: "#d43f3f",
    grid3dAxisY: "#2c9652",
    grid3dAxisZ: "#2b78c5",
    triadX: "#dc2626",
    triadY: "#16a34a",
    triadZ: "#2563eb",
    crosshair: "#334155",
  },
  oled: {
    bg2d: "#000000",
    bg3d: "#000000",
    sheetBackdrop: "#050608",
    gridMinor: "#181b22",
    gridMajor: "#2b303a",
    grid3dMinor: "#1a1e26",
    grid3dMajor: "#2f3642",
    axisX: "#994646",
    axisY: "#3d8f58",
    axisZ: "#3f7496",
    grid3dAxisX: "#e0605e",
    grid3dAxisY: "#54c279",
    grid3dAxisZ: "#5aa8e6",
    triadX: "#ef4444",
    triadY: "#4ade80",
    triadZ: "#60a5fa",
    crosshair: "#d1d5db",
  },
};

export interface ViewportColorOverrides {
  readonly viewportBg2d: string;
  readonly viewportBg3d: string;
  readonly sheetBackdropColor: string;
  readonly gridMinorColor: string;
  readonly gridMajorColor: string;
  readonly axisXColor: string;
  readonly axisYColor: string;
  readonly axisZColor: string;
  readonly triadXColor: string;
  readonly triadYColor: string;
  readonly triadZColor: string;
  readonly visualStyleBackgrounds: Readonly<Record<VisualStyle, string>>;
}

export const EMPTY_VISUAL_STYLE_BACKGROUNDS: Record<VisualStyle, string> = {
  wireframe: "",
  hidden: "",
  shaded: "",
  shadedEdges: "",
  xray: "",
};

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function cleanHex(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  return HEX_COLOR.test(trimmed) ? trimmed : "";
}

/** Auto-contrasting default ink (`ByBackground`) against a viewport background. */
export function resolveAutoStroke(canvasBgHex: string): string {
  return isDarkSurface(canvasBgHex) ? "#e6e8ec" : "#1b1f27";
}

/** Effective 2D model-space canvas background color. */
export function resolve2dViewportBg(
  preset: ThemePreset,
  overrides: Pick<ViewportColorOverrides, "viewportBg2d">,
): string {
  return cleanHex(overrides.viewportBg2d) || THEME_VIEWPORT_DEFAULTS[preset].bg2d;
}

/** Effective 3D viewport background color for a given visual style. */
export function resolve3dViewportBg(
  preset: ThemePreset,
  overrides: Pick<ViewportColorOverrides, "viewportBg3d" | "viewportBg2d" | "visualStyleBackgrounds">,
  style: VisualStyle,
): string {
  return (
    cleanHex(overrides.visualStyleBackgrounds?.[style]) ||
    cleanHex(overrides.viewportBg3d) ||
    cleanHex(overrides.viewportBg2d) ||
    THEME_VIEWPORT_DEFAULTS[preset].bg3d
  );
}

/** Effective Sheets (paper space) surround backdrop color. */
export function resolveSheetBackdrop(
  preset: ThemePreset,
  overrides: Pick<ViewportColorOverrides, "sheetBackdropColor">,
): string {
  return cleanHex(overrides.sheetBackdropColor) || THEME_VIEWPORT_DEFAULTS[preset].sheetBackdrop;
}

function setOrClear(root: HTMLElement, prop: string, value: string): void {
  if (value) root.style.setProperty(prop, value);
  else root.style.removeProperty(prop);
}

/**
 * Push resolved viewport, grid, axis, arrow, and sheet backdrop variables onto
 * `:root` so 2D canvas, 3D WebGL, gizmo SVG, and CSS chrome stay synchronized.
 */
export function applyViewportColors(
  preset: ThemePreset,
  overrides: ViewportColorOverrides,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const d = THEME_VIEWPORT_DEFAULTS[preset];

  const bg2d = resolve2dViewportBg(preset, overrides);
  const autoStroke = resolveAutoStroke(bg2d);
  const sheetBg = resolveSheetBackdrop(preset, overrides);

  const gridMinor = cleanHex(overrides.gridMinorColor) || d.gridMinor;
  const gridMajor = cleanHex(overrides.gridMajorColor) || d.gridMajor;
  const grid3dMinor = cleanHex(overrides.gridMinorColor) || d.grid3dMinor;
  const grid3dMajor = cleanHex(overrides.gridMajorColor) || d.grid3dMajor;

  const axisX = cleanHex(overrides.axisXColor) || d.axisX;
  const axisY = cleanHex(overrides.axisYColor) || d.axisY;
  const axisZ = cleanHex(overrides.axisZColor) || d.axisZ;
  const grid3dAxisX = cleanHex(overrides.axisXColor) || d.grid3dAxisX;
  const grid3dAxisY = cleanHex(overrides.axisYColor) || d.grid3dAxisY;
  const grid3dAxisZ = cleanHex(overrides.axisZColor) || d.grid3dAxisZ;

  const triadX = cleanHex(overrides.triadXColor) || d.triadX;
  const triadY = cleanHex(overrides.triadYColor) || d.triadY;
  const triadZ = cleanHex(overrides.triadZColor) || d.triadZ;

  setOrClear(root, "--canvas-bg", bg2d);
  setOrClear(root, "--canvas-text", autoStroke);
  setOrClear(root, "--sheet-backdrop", sheetBg);
  setOrClear(root, "--grid-minor", gridMinor);
  setOrClear(root, "--grid-major", gridMajor);
  setOrClear(root, "--grid3d-minor", grid3dMinor);
  setOrClear(root, "--grid3d-major", grid3dMajor);
  setOrClear(root, "--grid-axis-x", axisX);
  setOrClear(root, "--grid-axis-y", axisY);
  setOrClear(root, "--grid-axis-z", axisZ);
  setOrClear(root, "--grid3d-axis-x", grid3dAxisX);
  setOrClear(root, "--grid3d-axis-y", grid3dAxisY);
  setOrClear(root, "--grid3d-axis-z", grid3dAxisZ);
  setOrClear(root, "--triad-x", triadX);
  setOrClear(root, "--triad-y", triadY);
  setOrClear(root, "--triad-z", triadZ);
  setOrClear(root, "--crosshair", isDarkSurface(bg2d) ? "#c8cdd6" : "#334155");
}
