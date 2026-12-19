import type { TitleblockLayout } from "./titleblockBuilder";

export const TITLEBLOCK_PRESET_EXT = ".amtb";
export const TITLEBLOCK_PRESET_VERSION = 1;

export interface TitleblockPreset {
  readonly version: typeof TITLEBLOCK_PRESET_VERSION;
  readonly id: string;
  readonly name: string;
  readonly layout: TitleblockLayout;
  readonly paperWidth: number;
  readonly paperHeight: number;
  readonly margin?: number;
  readonly showRevisionSchedule: boolean;
  readonly showZoneGrid?: boolean;
  readonly showNorthArrow?: boolean;
  readonly showScaleBar?: boolean;
  readonly defaultProjectName?: string;
  readonly defaultClientName?: string;
  readonly defaultDrawnBy?: string;
}

export const BUILTIN_TITLEBLOCK_PRESETS: readonly TitleblockPreset[] = [
  {
    version: TITLEBLOCK_PRESET_VERSION,
    id: "arch-d-right",
    name: "ARCH-D Right",
    layout: "right",
    paperWidth: 914,
    paperHeight: 610,
    showRevisionSchedule: true,
  },
  {
    version: TITLEBLOCK_PRESET_VERSION,
    id: "arch-d-bottom",
    name: "ARCH-D Bottom",
    layout: "bottom",
    paperWidth: 914,
    paperHeight: 610,
    showRevisionSchedule: true,
  },
  {
    version: TITLEBLOCK_PRESET_VERSION,
    id: "iso-a1-right",
    name: "ISO-A1 Right",
    layout: "right",
    paperWidth: 841,
    paperHeight: 594,
    showRevisionSchedule: true,
  },
  {
    version: TITLEBLOCK_PRESET_VERSION,
    id: "iso-a3-minimal",
    name: "ISO-A3 Minimal",
    layout: "bottom",
    paperWidth: 420,
    paperHeight: 297,
    showRevisionSchedule: false,
  },
];

export function serializeTitleblockPreset(preset: TitleblockPreset): string {
  return JSON.stringify(
    {
      version: TITLEBLOCK_PRESET_VERSION,
      id: preset.id,
      name: preset.name,
      layout: preset.layout,
      paperWidth: preset.paperWidth,
      paperHeight: preset.paperHeight,
      ...(preset.margin !== undefined ? { margin: preset.margin } : {}),
      showRevisionSchedule: preset.showRevisionSchedule,
      ...(preset.showZoneGrid ? { showZoneGrid: true } : {}),
      ...(preset.showNorthArrow ? { showNorthArrow: true } : {}),
      ...(preset.showScaleBar ? { showScaleBar: true } : {}),
      ...(preset.defaultProjectName !== undefined ? { defaultProjectName: preset.defaultProjectName } : {}),
      ...(preset.defaultClientName !== undefined ? { defaultClientName: preset.defaultClientName } : {}),
      ...(preset.defaultDrawnBy !== undefined ? { defaultDrawnBy: preset.defaultDrawnBy } : {}),
    },
    null,
    2,
  );
}

export function parseTitleblockPreset(
  raw: string,
): { ok: true; preset: TitleblockPreset } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "invalid_object" };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== TITLEBLOCK_PRESET_VERSION) {
    return { ok: false, error: "unsupported_version" };
  }
  if (typeof obj.id !== "string" || !obj.id.trim()) {
    return { ok: false, error: "missing_id" };
  }
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    return { ok: false, error: "missing_name" };
  }
  if (obj.layout !== "right" && obj.layout !== "bottom") {
    return { ok: false, error: "invalid_layout" };
  }
  if (typeof obj.paperWidth !== "number" || !Number.isFinite(obj.paperWidth) || obj.paperWidth <= 0) {
    return { ok: false, error: "invalid_paper_width" };
  }
  if (typeof obj.paperHeight !== "number" || !Number.isFinite(obj.paperHeight) || obj.paperHeight <= 0) {
    return { ok: false, error: "invalid_paper_height" };
  }
  if (obj.margin !== undefined && (typeof obj.margin !== "number" || !Number.isFinite(obj.margin) || obj.margin < 0)) {
    return { ok: false, error: "invalid_margin" };
  }
  return {
    ok: true,
    preset: {
      version: TITLEBLOCK_PRESET_VERSION,
      id: obj.id.trim(),
      name: obj.name.trim(),
      layout: obj.layout,
      paperWidth: obj.paperWidth,
      paperHeight: obj.paperHeight,
      ...(typeof obj.margin === "number" ? { margin: obj.margin } : {}),
      showRevisionSchedule: obj.showRevisionSchedule !== false,
      ...(obj.showZoneGrid === true ? { showZoneGrid: true } : {}),
      ...(obj.showNorthArrow === true ? { showNorthArrow: true } : {}),
      ...(obj.showScaleBar === true ? { showScaleBar: true } : {}),
      ...(typeof obj.defaultProjectName === "string" ? { defaultProjectName: obj.defaultProjectName } : {}),
      ...(typeof obj.defaultClientName === "string" ? { defaultClientName: obj.defaultClientName } : {}),
      ...(typeof obj.defaultDrawnBy === "string" ? { defaultDrawnBy: obj.defaultDrawnBy } : {}),
    },
  };
}
