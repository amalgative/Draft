/**
 * Reactive store holding the most recent tweakable generative operation per
 * drawing (`scatter3d`, `roofGen`, `topoSite`) so drafters can adjust presets,
 * seasons, spacing, seed, or pitch live right after running a command without
 * undoing and re-typing command prompts.
 *
 * Keeps zero imports from `src/bim/` so both 2D/3D and BIM workspaces can share
 * the same lightweight HUD bar cleanly.
 */

export type GenOpKind =
  | "scatter3d"
  | "roofGen"
  | "topoSite"
  | "elevator"
  | "autoFooting"
  | "skylight"
  | "roomFitout"
  | "balcony";

export interface GenOpOption {
  readonly value: string;
  readonly chip: string;
}

export interface LastGenOpRecord {
  readonly kind: GenOpKind;
  readonly drawingId: string;
  readonly commandName: string;
  readonly summary: string;
  readonly presetValue?: string;
  readonly presetOptions?: readonly GenOpOption[];
  readonly numericLabel?: string;
  readonly numericValue?: number;
  readonly numericStep?: number;
  readonly numericMin?: number;
  readonly numericMax?: number;
  readonly numericUnit?: string;
  readonly canReseed?: boolean;
  readonly onPreset?: (next: string) => void;
  readonly onNumeric?: (next: number) => void;
  readonly onReseed?: () => void;
}

const byDrawing = new Map<string, LastGenOpRecord>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function setLastGenOp(record: LastGenOpRecord): void {
  byDrawing.set(record.drawingId, record);
  emit();
}

export function getLastGenOp(drawingId: string): LastGenOpRecord | null {
  return byDrawing.get(drawingId) ?? null;
}

export function clearLastGenOp(drawingId: string): void {
  if (byDrawing.delete(drawingId)) emit();
}

export function subscribeLastGenOp(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
