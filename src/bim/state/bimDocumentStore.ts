import type { Drawing } from "../../engine/scene/drawing";
import type { ScheduleStatusDocument } from "../io/scheduleStatus";
import { defaultLevels } from "../element/datum/level";
import { IdMinter } from "../element/ids";
import type { Issue, IssueMute } from "../element/issue";
import type { BimClash } from "../element/clash";
import type { SpecAuditFinding } from "../element/specLink";
import { ElementModel, type ModelSnapshot } from "../element/model";
import { useSettingsStore } from "../../state/settingsStore";

export const DEFAULT_BIM_CLIENT_PREFIX = "local";

export interface BimDocumentState {
  model: ElementModel;
  lastSnapshot: ModelSnapshot | null;
  issues: Issue[];
  clashes: BimClash[];
  specAudit: SpecAuditFinding[];
  scheduleStatus: ScheduleStatusDocument | null;
  scrubDate: string | null;
  colourUnknown: boolean;
  readonly listeners: Set<() => void>;
}

const states = new WeakMap<Drawing, BimDocumentState>();
const drawingListeners = new WeakMap<Drawing, Set<() => void>>();
const globalListeners = new Set<() => void>();

/** Create a fresh BIM ElementModel with the default architectural levels. */
export function newBimModel(prefix = DEFAULT_BIM_CLIENT_PREFIX): ElementModel {
  const model = new ElementModel(new IdMinter(prefix));
  model.project.cutPocheDefault = useSettingsStore.getState().drafting.bimDefaultPoche;
  for (const level of defaultLevels(() => model.mint())) {
    model.addLevel(level);
  }
  return model;
}

/** True when `drawing` owns an attached BIM `ElementModel`. */
export function hasBimState(drawing: Drawing | null | undefined): boolean {
  return drawing ? states.has(drawing) : false;
}

/** Read the attached per-document BIM state, or `null` for plain CAD drawings. */
export function getBimState(drawing: Drawing | null | undefined): BimDocumentState | null {
  return drawing ? (states.get(drawing) ?? null) : null;
}

/**
 * Attach or initialize BIM state on `drawing` without replacing an existing model
 * unless `model` is omitted and no state exists yet.
 */
export function ensureBimState(drawing: Drawing, model?: ElementModel): BimDocumentState {
  const existing = states.get(drawing);
  if (existing) {
    if (model && existing.model !== model) {
      existing.model = model;
    }
    return existing;
  }
  const created: BimDocumentState = {
    model: model ?? newBimModel(),
    lastSnapshot: null,
    issues: [],
    clashes: [],
    specAudit: [],
    scheduleStatus: null,
    scrubDate: null,
    colourUnknown: false,
    listeners: new Set(),
  };
  states.set(drawing, created);
  return created;
}

/**
 * Replace the BIM model bound to `drawing` (on New / Open `.ambd`) and snapshot
 * it as the initial undo baseline so the first edit after open undoes cleanly.
 */
export function setBimState(drawing: Drawing, model: ElementModel): BimDocumentState {
  const existing = states.get(drawing);
  if (existing) {
    existing.model = model;
    existing.lastSnapshot = model.snapshot();
    existing.issues = [];
    existing.clashes = [];
    existing.specAudit = [];
    notifyBimState(drawing);
    return existing;
  }
  const created: BimDocumentState = {
    model,
    lastSnapshot: model.snapshot(),
    issues: [],
    clashes: [],
    specAudit: [],
    scheduleStatus: null,
    scrubDate: null,
    colourUnknown: false,
    listeners: new Set(),
  };
  states.set(drawing, created);
  notifyBimState(drawing);
  return created;
}

export function clearBimState(drawing: Drawing): void {
  states.delete(drawing);
  notifyBimState(drawing);
}

export function resetDrawingSyncBaseline(drawing: Drawing, model?: ElementModel): void {
  const state = ensureBimState(drawing, model);
  state.lastSnapshot = (model ?? state.model).snapshot();
}

export function notifyBimState(drawing: Drawing): void {
  const state = states.get(drawing);
  if (state) {
    for (const fn of state.listeners) fn();
  }
  const perDrawing = drawingListeners.get(drawing);
  if (perDrawing) {
    for (const fn of perDrawing) fn();
  }
  notifyBimListeners();
}

function notifyBimListeners(): void {
  for (const fn of globalListeners) fn();
}

export function subscribeBimState(drawing: Drawing, fn: () => void): () => void {
  let listeners = drawingListeners.get(drawing);
  if (!listeners) {
    listeners = new Set();
    drawingListeners.set(drawing, listeners);
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function subscribeAnyBimState(fn: () => void): () => void {
  globalListeners.add(fn);
  return () => {
    globalListeners.delete(fn);
  };
}

export function setScheduleStatusDocument(
  drawing: Drawing,
  next: ScheduleStatusDocument | null,
): void {
  const state = ensureBimState(drawing);
  state.scheduleStatus = next;
  state.scrubDate = null;
  notifyBimState(drawing);
}

export function setScheduleScrubDate(drawing: Drawing, date: string | null): void {
  const state = ensureBimState(drawing);
  state.scrubDate = date;
  notifyBimState(drawing);
}

export function setScheduleColourUnknown(drawing: Drawing, on: boolean): void {
  const state = ensureBimState(drawing);
  state.colourUnknown = on;
  notifyBimState(drawing);
}

export function scheduleDateRangeForDoc(
  doc: ScheduleStatusDocument | null,
): { first: string; last: string } | null {
  if (!doc) return null;
  const dates: string[] = [];
  for (const entry of doc.entries) {
    for (const d of [entry.start, entry.finish, entry.actualStart, entry.actualFinish]) {
      if (typeof d === "string") dates.push(d);
    }
  }
  if (doc.dataDate) dates.push(doc.dataDate);
  if (dates.length === 0) return null;
  dates.sort();
  return { first: dates[0], last: dates[dates.length - 1] };
}

export function muteBimIssue(
  drawing: Drawing,
  issue: Pick<Issue, "kind" | "subject">,
  note?: string,
): void {
  const state = getBimState(drawing);
  if (!state) return;
  const mute: IssueMute = { kind: issue.kind, subject: issue.subject, note };
  state.model.addMute(mute);
  notifyBimState(drawing);
}

export function unmuteBimIssue(
  drawing: Drawing,
  issue: Pick<Issue, "kind" | "subject">,
): void {
  const state = getBimState(drawing);
  if (!state) return;
  state.model.removeMute({ kind: issue.kind, subject: issue.subject });
  notifyBimState(drawing);
}

export function setBimClashes(drawing: Drawing, clashes: readonly BimClash[]): void {
  const state = ensureBimState(drawing);
  state.clashes = [...clashes];
  notifyBimState(drawing);
}

export function clearBimClashes(drawing: Drawing): void {
  const state = getBimState(drawing);
  if (!state || state.clashes.length === 0) return;
  state.clashes = [];
  notifyBimState(drawing);
}

export function setBimSpecAudit(drawing: Drawing, findings: readonly SpecAuditFinding[]): void {
  const state = ensureBimState(drawing);
  state.specAudit = [...findings];
  notifyBimState(drawing);
}

export function clearBimSpecAudit(drawing: Drawing): void {
  const state = getBimState(drawing);
  if (!state || state.specAudit.length === 0) return;
  state.specAudit = [];
  notifyBimState(drawing);
}
