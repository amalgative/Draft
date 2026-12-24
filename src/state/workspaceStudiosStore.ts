/**
 * Reactive per-drawing workspace studio state store (zero React imports).
 *
 * Keeps MEP, Coordination, Site & Civil, and Millwork studio inputs, triage
 * lists, and view toggles alive when switching between Model view and Studios
 * on the same drawing, with safe JSON serialize/hydrate helpers.
 */

import type { Drawing } from "../engine/scene/drawing";
import type { ClashStatus, CoordinationClash } from "../engine/workspaces/coordination";
import type {
  MepClearanceIssue,
  MepRun,
  MepSizingResult,
  MepSystemKind,
} from "../engine/workspaces/mepSystems";
import { CABINET_PRESETS } from "../engine/workspaces/millwork";
import { SAMPLE_TOPO_POINTS } from "../engine/workspaces/siteCivil";

export const DEFAULT_SITE_SURVEY_CSV = SAMPLE_TOPO_POINTS.map((p) =>
  p.label ? [p.x, p.y, p.z, p.label].join(",") : [p.x, p.y, p.z].join(","),
).join("\n");

export interface MepStudioState {
  readonly system: MepSystemKind;
  readonly sizeRaw: string;
  readonly elevRaw: string;
  readonly flowRaw: string;
  readonly slopeRaw: string;
  readonly sizing: MepSizingResult | null;
  readonly runs: readonly MepRun[];
  readonly clashes: readonly MepClearanceIssue[];
  readonly tab: "riser" | "runs" | "equipment";
}

export interface CoordinationStudioState {
  readonly clearanceRaw: string;
  readonly includeSame: boolean;
  readonly statusFilter: ClashStatus | "all";
  readonly clashes: readonly CoordinationClash[];
}

export interface SiteStudioState {
  readonly csvText: string;
  readonly intervalRaw: string;
  readonly padElevRaw: string;
  readonly sbFront: string;
  readonly sbBack: string;
  readonly sbLeft: string;
  readonly sbRight: string;
  readonly showContours: boolean;
  readonly showSetbacks: boolean;
  readonly showDrainage: boolean;
  readonly showSlopeHeatmap: boolean;
  readonly include3dMesh: boolean;
  readonly show3dPreview: boolean;
}

export interface MillworkStudioState {
  readonly presetId: string;
  readonly widthRaw: string;
  readonly depthRaw: string;
  readonly heightRaw: string;
  readonly shelvesRaw: string;
  readonly doorsRaw: string;
  readonly drawersRaw: string;
  readonly sheetW: string;
  readonly sheetH: string;
  readonly overcut: "none" | "dogbone" | "tbone";
  readonly tab: "nesting" | "elevation" | "bom";
  readonly activeSheet: number;
  readonly show3dPreview: boolean;
}

export interface WorkspaceStudiosSnapshot {
  readonly version: 1;
  readonly mep: MepStudioState;
  readonly coordination: CoordinationStudioState;
  readonly site: SiteStudioState;
  readonly millwork: MillworkStudioState;
}

function defaultMep(): MepStudioState {
  return {
    system: "supplyAir",
    sizeRaw: "300",
    elevRaw: "2750",
    flowRaw: "250",
    slopeRaw: "0",
    sizing: null,
    runs: [],
    clashes: [],
    tab: "riser",
  };
}

function defaultCoordination(): CoordinationStudioState {
  return {
    clearanceRaw: "25",
    includeSame: false,
    statusFilter: "all",
    clashes: [],
  };
}

function defaultSite(): SiteStudioState {
  return {
    csvText: DEFAULT_SITE_SURVEY_CSV,
    intervalRaw: "0.5",
    padElevRaw: "101.8",
    sbFront: "6000",
    sbBack: "3000",
    sbLeft: "2000",
    sbRight: "2000",
    showContours: true,
    showSetbacks: true,
    showDrainage: true,
    showSlopeHeatmap: false,
    include3dMesh: true,
    show3dPreview: false,
  };
}

function defaultMillwork(): MillworkStudioState {
  const p = CABINET_PRESETS[0]!;
  return {
    presetId: p.id,
    widthRaw: String(p.width),
    depthRaw: String(p.depth),
    heightRaw: String(p.height),
    shelvesRaw: String(p.shelfCount),
    doorsRaw: String(p.doorCount),
    drawersRaw: String(p.drawerCount ?? 0),
    sheetW: "2440",
    sheetH: "1220",
    overcut: "none",
    tab: "nesting",
    activeSheet: 0,
    show3dPreview: false,
  };
}

interface StoreEntry {
  mep: MepStudioState;
  coordination: CoordinationStudioState;
  site: SiteStudioState;
  millwork: MillworkStudioState;
  listeners: Set<() => void>;
}

const entries = new WeakMap<Drawing, StoreEntry>();

function entryOf(drawing: Drawing): StoreEntry {
  let e = entries.get(drawing);
  if (!e) {
    e = {
      mep: defaultMep(),
      coordination: defaultCoordination(),
      site: defaultSite(),
      millwork: defaultMillwork(),
      listeners: new Set(),
    };
    entries.set(drawing, e);
  }
  return e;
}

function notify(e: StoreEntry): void {
  for (const fn of e.listeners) fn();
}

export function subscribeWorkspaceStudios(drawing: Drawing, fn: () => void): () => void {
  const e = entryOf(drawing);
  e.listeners.add(fn);
  return () => {
    e.listeners.delete(fn);
  };
}

export function getMepStudioState(drawing: Drawing): MepStudioState {
  return entryOf(drawing).mep;
}

export function updateMepStudioState(
  drawing: Drawing,
  patch: Partial<MepStudioState> | ((prev: MepStudioState) => Partial<MepStudioState>),
): MepStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.mep) : patch;
  e.mep = { ...e.mep, ...delta };
  notify(e);
  return e.mep;
}

export function getCoordinationStudioState(drawing: Drawing): CoordinationStudioState {
  return entryOf(drawing).coordination;
}

export function updateCoordinationStudioState(
  drawing: Drawing,
  patch:
    | Partial<CoordinationStudioState>
    | ((prev: CoordinationStudioState) => Partial<CoordinationStudioState>),
): CoordinationStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.coordination) : patch;
  e.coordination = { ...e.coordination, ...delta };
  notify(e);
  return e.coordination;
}

export function getSiteStudioState(drawing: Drawing): SiteStudioState {
  return entryOf(drawing).site;
}

export function updateSiteStudioState(
  drawing: Drawing,
  patch: Partial<SiteStudioState> | ((prev: SiteStudioState) => Partial<SiteStudioState>),
): SiteStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.site) : patch;
  e.site = { ...e.site, ...delta };
  notify(e);
  return e.site;
}

export function getMillworkStudioState(drawing: Drawing): MillworkStudioState {
  return entryOf(drawing).millwork;
}

export function updateMillworkStudioState(
  drawing: Drawing,
  patch: Partial<MillworkStudioState> | ((prev: MillworkStudioState) => Partial<MillworkStudioState>),
): MillworkStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.millwork) : patch;
  e.millwork = { ...e.millwork, ...delta };
  notify(e);
  return e.millwork;
}

export function serializeWorkspaceStudios(drawing: Drawing): WorkspaceStudiosSnapshot {
  const e = entryOf(drawing);
  return {
    version: 1,
    mep: e.mep,
    coordination: e.coordination,
    site: e.site,
    millwork: e.millwork,
  };
}

export function hydrateWorkspaceStudios(drawing: Drawing, raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return false;
  const e = entryOf(drawing);
  if (obj.mep && typeof obj.mep === "object") {
    e.mep = { ...defaultMep(), ...(obj.mep as Partial<MepStudioState>) };
  }
  if (obj.coordination && typeof obj.coordination === "object") {
    e.coordination = {
      ...defaultCoordination(),
      ...(obj.coordination as Partial<CoordinationStudioState>),
    };
  }
  if (obj.site && typeof obj.site === "object") {
    e.site = { ...defaultSite(), ...(obj.site as Partial<SiteStudioState>) };
  }
  if (obj.millwork && typeof obj.millwork === "object") {
    e.millwork = { ...defaultMillwork(), ...(obj.millwork as Partial<MillworkStudioState>) };
  }
  notify(e);
  return true;
}
