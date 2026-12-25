import type { Drawing } from "../engine/scene/drawing";
import type { CamToolPreset } from "../engine/cam/toolLibrary";
import type { CamMaterialId } from "../engine/cam/feedsAndSpeeds";

export interface CamStock {
  readonly enabled: boolean;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly origin: "bottomLeft" | "center";
}

export type CamOperationKind = "profile" | "pocket" | "drill" | "vcarve" | "chamfer";

export type CamOperationBinding =
  | { readonly kind: "all" }
  | { readonly kind: "layer"; readonly layerId: string }
  | { readonly kind: "selection"; readonly entityIds: readonly string[] };

export interface CamOperation {
  readonly id: string;
  readonly kind: CamOperationKind;
  readonly name: string;
  readonly enabled: boolean;
  readonly toolId: string;
  readonly cutDepth: number;
  readonly stepoverPct: number;
  readonly tabsCount: number;
  readonly binding?: CamOperationBinding;
  readonly cutSide?: "outside" | "inside" | "on";
  readonly direction?: "climb" | "conventional";
  readonly plungeMode?: "straight" | "ramp" | "helical";
  readonly stockToLeave?: number;
  readonly customTabFractions?: readonly number[];
  readonly startFraction?: number;
  readonly leadInMode?: "none" | "tangent" | "arc";
  readonly leadRadiusMm?: number;
  readonly vBitAngleDeg?: number;
  readonly chamferWidthMm?: number;
}

export interface CamSetupState {
  readonly stock: CamStock;
  readonly material: CamMaterialId;
  readonly activeToolId: string;
  readonly operations: readonly CamOperation[];
}

export const DEFAULT_CAM_STOCK: CamStock = {
  enabled: true,
  width: 300,
  height: 200,
  thickness: 12,
  origin: "bottomLeft",
};

const defaultState = (): CamSetupState => ({
  stock: { ...DEFAULT_CAM_STOCK },
  material: "plywood",
  activeToolId: "em-3mm",
  operations: [],
});

const setups = new WeakMap<Drawing, CamSetupState>();
let fallbackState: CamSetupState = defaultState();
const listeners = new Set<() => void>();

let opSeq = 1;

function notify(): void {
  for (const fn of listeners) fn();
}

export function subscribeCamSetup(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function hasCamSetup(drawing: Drawing | null | undefined): boolean {
  return Boolean(drawing && setups.has(drawing));
}

export function getCamSetup(drawing: Drawing | null | undefined): CamSetupState {
  if (!drawing) return fallbackState;
  let state = setups.get(drawing);
  if (!state) {
    state = defaultState();
    setups.set(drawing, state);
  }
  return state;
}

export function setCamSetup(
  drawing: Drawing | null | undefined,
  next: CamSetupState,
): CamSetupState {
  if (!drawing) fallbackState = next;
  else setups.set(drawing, next);
  notify();
  return next;
}

export function clearCamSetup(drawing: Drawing | null | undefined): void {
  if (!drawing) return;
  setups.delete(drawing);
  notify();
}

export function updateCamStock(
  drawing: Drawing | null | undefined,
  patch: Partial<CamStock>,
): CamSetupState {
  const cur = getCamSetup(drawing);
  return setCamSetup(drawing, {
    ...cur,
    stock: { ...cur.stock, ...patch },
  });
}

export function setCamMaterial(
  drawing: Drawing | null | undefined,
  material: CamMaterialId,
): CamSetupState {
  const cur = getCamSetup(drawing);
  return setCamSetup(drawing, { ...cur, material });
}

export function setActiveCamTool(
  drawing: Drawing | null | undefined,
  toolId: string,
): CamSetupState {
  const cur = getCamSetup(drawing);
  return setCamSetup(drawing, {
    ...cur,
    activeToolId: toolId,
  });
}

export function addCamOperation(
  drawing: Drawing | null | undefined,
  op: Omit<CamOperation, "id"> & { readonly id?: string },
): CamSetupState {
  const cur = getCamSetup(drawing);
  const nextOp: CamOperation = {
    ...op,
    id: op.id ?? `cam-op-${opSeq++}`,
  };
  return setCamSetup(drawing, {
    ...cur,
    operations: [...cur.operations, nextOp],
  });
}

export function updateCamOperation(
  drawing: Drawing | null | undefined,
  id: string,
  patch: Partial<Omit<CamOperation, "id">>,
): CamSetupState {
  const cur = getCamSetup(drawing);
  return setCamSetup(drawing, {
    ...cur,
    operations: cur.operations.map((o) => (o.id === id ? { ...o, ...patch } : o)),
  });
}

export function removeCamOperation(
  drawing: Drawing | null | undefined,
  id: string,
): CamSetupState {
  const cur = getCamSetup(drawing);
  return setCamSetup(drawing, {
    ...cur,
    operations: cur.operations.filter((o) => o.id !== id),
  });
}

export function moveCamOperation(
  drawing: Drawing | null | undefined,
  id: string,
  direction: "up" | "down",
): CamSetupState {
  const cur = getCamSetup(drawing);
  const idx = cur.operations.findIndex((o) => o.id === id);
  if (idx < 0) return cur;
  const target = direction === "up" ? idx - 1 : idx + 1;
  if (target < 0 || target >= cur.operations.length) return cur;
  const next = [...cur.operations];
  const [item] = next.splice(idx, 1);
  next.splice(target, 0, item!);
  return setCamSetup(drawing, { ...cur, operations: next });
}

export function duplicateCamOperation(
  drawing: Drawing | null | undefined,
  id: string,
): CamSetupState {
  const cur = getCamSetup(drawing);
  const idx = cur.operations.findIndex((o) => o.id === id);
  if (idx < 0) return cur;
  const src = cur.operations[idx]!;
  const copy: CamOperation = {
    ...src,
    id: `cam-op-${opSeq++}`,
    name: [src.name, "Copy"].join(" "),
  };
  const next = [...cur.operations];
  next.splice(idx + 1, 0, copy);
  return setCamSetup(drawing, { ...cur, operations: next });
}

export function resetCamSetupForTests(): void {
  fallbackState = defaultState();
}

export interface CamEstimateSummary {
  readonly enabledCount: number;
  readonly contourCount: number;
  readonly estimatedMinutes: number;
}

/** Estimate active CAM operation count and approximate cycle time from drawing geometry. */
export function estimateCamSummary(
  drawing: Drawing | null | undefined,
  setup: CamSetupState,
  tools: readonly CamToolPreset[],
): CamEstimateSummary {
  const enabledOps = setup.operations.filter((o) => o.enabled);
  const ents = drawing ? [...drawing.modelSpace().all()] : [];
  let pathLength = 0;
  let contourCount = 0;
  for (const e of ents) {
    if (e.type === "circle") {
      contourCount += 1;
      pathLength += 2 * Math.PI * e.radius;
    } else if (e.type === "polyline" && e.closed && e.vertices.length >= 3) {
      contourCount += 1;
      for (let i = 0; i < e.vertices.length; i++) {
        const a = e.vertices[i];
        const b = e.vertices[(i + 1) % e.vertices.length];
        pathLength += Math.hypot(b.x - a.x, b.y - a.y);
      }
    }
  }
  const basePath = Math.max(pathLength, setup.stock.width + setup.stock.height);
  let totalMinutes = 0;
  for (const op of enabledOps) {
    const tool = tools.find((t) => t.id === op.toolId) ?? tools[0];
    const stepDown = Math.max(0.2, tool?.stepDown ?? 2);
    const feed = Math.max(60, tool?.feedRate ?? 700);
    const passes = Math.max(1, Math.ceil(op.cutDepth / stepDown));
    const factor =
      op.kind === "pocket"
        ? 2.4
        : op.kind === "drill"
          ? 0.25
          : op.kind === "chamfer"
            ? 0.85
            : op.kind === "vcarve"
              ? 1.15
              : 1;
    totalMinutes += (basePath * passes * factor) / feed;
  }
  return {
    enabledCount: enabledOps.length,
    contourCount,
    estimatedMinutes: Number(totalMinutes.toFixed(1)),
  };
}
