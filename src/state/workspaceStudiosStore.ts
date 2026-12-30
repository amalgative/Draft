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
import type { LightingRigState } from "../engine/render3d/lightingRig";
import type { RenderQueueItem } from "../engine/render3d/renderQueue";
import type { VisualStyle } from "../engine/render3d/visualStyle";
import { DEFAULT_FDM_SETTINGS, type FdmPrintSettings } from "../engine/cam/fdmDefaults";
import { CABINET_PRESETS, type CabinetSpec } from "../engine/workspaces/millwork";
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
  readonly show3dPreview: boolean;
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
  readonly padMinXFrac: number;
  readonly padMaxXFrac: number;
  readonly padMinYFrac: number;
  readonly padMaxYFrac: number;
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
  readonly runItems: readonly CabinetSpec[];
}

export interface CamFdmStudioState {
  readonly mode: "fdm" | "cnc";
  readonly fdm: FdmPrintSettings;
  readonly partOverrides: Readonly<
    Record<string, { readonly infillPct?: number; readonly layerHeightMm?: number }>
  >;
}

export interface RenderStudioState {
  readonly visualStyle: VisualStyle;
  readonly resId: string;
  readonly turntableDeg: number;
  readonly lighting?: LightingRigState;
  readonly pathTraceSamples?: number;
  readonly pathTraceBounces?: number;
  readonly pathTraceDenoise?: boolean;
  readonly renderQueue?: readonly RenderQueueItem[];
}

export interface ScheduleFilterPreset {
  readonly id: string;
  readonly name: string;
  readonly presetId: string;
  readonly search: string;
  readonly itemize: boolean;
}

export interface SchedulesStudioState {
  readonly bimPresetId: string;
  readonly cadPresetId: string;
  readonly itemize: boolean;
  readonly hiddenCols: readonly string[];
  readonly savedFilters?: readonly ScheduleFilterPreset[];
}

export interface SheetsStudioState {
  readonly subView: "grid" | "sheet";
  readonly activeId: string;
}

export type WorksetAssignmentStatus = "open" | "checkedOut" | "review";

export interface WorksetAssignment {
  readonly id: string;
  readonly area: string;
  readonly assignee: string;
  readonly status: WorksetAssignmentStatus;
}

export interface WorkspaceStudiosSnapshot {
  readonly version: 1;
  readonly mep: MepStudioState;
  readonly coordination: CoordinationStudioState;
  readonly site: SiteStudioState;
  readonly millwork: MillworkStudioState;
  readonly camFdm?: CamFdmStudioState;
  readonly render?: RenderStudioState;
  readonly schedules?: SchedulesStudioState;
  readonly sheets?: SheetsStudioState;
  readonly worksetAssignments?: readonly WorksetAssignment[];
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
    show3dPreview: false,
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
    padMinXFrac: 0.25,
    padMaxXFrac: 0.75,
    padMinYFrac: 0.25,
    padMaxYFrac: 0.75,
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
    runItems: [],
  };
}

function defaultCamFdm(): CamFdmStudioState {
  return {
    mode: "fdm",
    fdm: { ...DEFAULT_FDM_SETTINGS },
    partOverrides: {},
  };
}

function defaultRender(): RenderStudioState {
  return {
    visualStyle: "shaded",
    resId: "fhd",
    turntableDeg: 45,
  };
}

function defaultSchedules(): SchedulesStudioState {
  return {
    bimPresetId: "doors",
    cadPresetId: "layers",
    itemize: true,
    hiddenCols: [],
    savedFilters: [],
  };
}

function defaultSheets(): SheetsStudioState {
  return {
    subView: "grid",
    activeId: "",
  };
}

interface StoreEntry {
  mep: MepStudioState;
  coordination: CoordinationStudioState;
  site: SiteStudioState;
  millwork: MillworkStudioState;
  camFdm: CamFdmStudioState;
  render: RenderStudioState;
  schedules: SchedulesStudioState;
  sheets: SheetsStudioState;
  worksetAssignments: readonly WorksetAssignment[];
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
      camFdm: defaultCamFdm(),
      render: defaultRender(),
      schedules: defaultSchedules(),
      sheets: defaultSheets(),
      worksetAssignments: [],
      listeners: new Set(),
    };
    entries.set(drawing, e);
  }
  return e;
}

function notify(e: StoreEntry): void {
  for (const fn of e.listeners) fn();
}

export function hasWorkspaceStudiosState(drawing: Drawing): boolean {
  return entries.has(drawing);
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

export function getCamFdmStudioState(drawing: Drawing): CamFdmStudioState {
  return entryOf(drawing).camFdm;
}

export function updateCamFdmStudioState(
  drawing: Drawing,
  patch: Partial<CamFdmStudioState> | ((prev: CamFdmStudioState) => Partial<CamFdmStudioState>),
): CamFdmStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.camFdm) : patch;
  e.camFdm = { ...e.camFdm, ...delta };
  notify(e);
  return e.camFdm;
}

export function getRenderStudioState(drawing: Drawing): RenderStudioState {
  return entryOf(drawing).render;
}

export function updateRenderStudioState(
  drawing: Drawing,
  patch: Partial<RenderStudioState> | ((prev: RenderStudioState) => Partial<RenderStudioState>),
): RenderStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.render) : patch;
  e.render = { ...e.render, ...delta };
  notify(e);
  return e.render;
}

export function getSchedulesStudioState(drawing: Drawing): SchedulesStudioState {
  return entryOf(drawing).schedules;
}

export function updateSchedulesStudioState(
  drawing: Drawing,
  patch: Partial<SchedulesStudioState> | ((prev: SchedulesStudioState) => Partial<SchedulesStudioState>),
): SchedulesStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.schedules) : patch;
  e.schedules = { ...e.schedules, ...delta };
  notify(e);
  return e.schedules;
}

export function getSheetsStudioState(drawing: Drawing): SheetsStudioState {
  return entryOf(drawing).sheets;
}

export function updateSheetsStudioState(
  drawing: Drawing,
  patch: Partial<SheetsStudioState> | ((prev: SheetsStudioState) => Partial<SheetsStudioState>),
): SheetsStudioState {
  const e = entryOf(drawing);
  const delta = typeof patch === "function" ? patch(e.sheets) : patch;
  e.sheets = { ...e.sheets, ...delta };
  notify(e);
  return e.sheets;
}

export function getWorksetAssignments(drawing: Drawing): readonly WorksetAssignment[] {
  return entryOf(drawing).worksetAssignments;
}

export function setWorksetAssignments(
  drawing: Drawing,
  next: readonly WorksetAssignment[],
): readonly WorksetAssignment[] {
  const e = entryOf(drawing);
  e.worksetAssignments = [...next];
  notify(e);
  return e.worksetAssignments;
}

export function serializeWorkspaceStudios(drawing: Drawing): WorkspaceStudiosSnapshot {
  const e = entryOf(drawing);
  return {
    version: 1,
    mep: e.mep,
    coordination: e.coordination,
    site: e.site,
    millwork: e.millwork,
    camFdm: e.camFdm,
    render: e.render,
    schedules: e.schedules,
    sheets: e.sheets,
    worksetAssignments: e.worksetAssignments,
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
  if (obj.camFdm && typeof obj.camFdm === "object") {
    e.camFdm = { ...defaultCamFdm(), ...(obj.camFdm as Partial<CamFdmStudioState>) };
  }
  if (obj.render && typeof obj.render === "object") {
    e.render = { ...defaultRender(), ...(obj.render as Partial<RenderStudioState>) };
  }
  if (obj.schedules && typeof obj.schedules === "object") {
    e.schedules = { ...defaultSchedules(), ...(obj.schedules as Partial<SchedulesStudioState>) };
  }
  if (obj.sheets && typeof obj.sheets === "object") {
    e.sheets = { ...defaultSheets(), ...(obj.sheets as Partial<SheetsStudioState>) };
  }
  if (Array.isArray(obj.worksetAssignments)) {
    e.worksetAssignments = (obj.worksetAssignments as unknown[]).filter(
      (w): w is WorksetAssignment =>
        Boolean(
          w &&
            typeof w === "object" &&
            typeof (w as WorksetAssignment).id === "string" &&
            typeof (w as WorksetAssignment).area === "string" &&
            typeof (w as WorksetAssignment).assignee === "string" &&
            ((w as WorksetAssignment).status === "open" ||
              (w as WorksetAssignment).status === "checkedOut" ||
              (w as WorksetAssignment).status === "review"),
        ),
    );
  }
  notify(e);
  return true;
}
