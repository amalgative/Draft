/**
 * Reactive per-drawing specification book & material-to-spec assignment store
 * for CAD `.amdr` drawings (zero React imports).
 *
 * Shared between the sidebar `SpecsPanel` and the full-canvas `SpecWorkspaceViewport`.
 */

import type { Drawing } from "../engine/scene/drawing";
import type { SpecDocument } from "../bim/io/amspec";

interface CadSpecEntry {
  doc: SpecDocument | null;
  materialLinks: Record<string, string>;
  listeners: Set<() => void>;
}

const entries = new WeakMap<Drawing, CadSpecEntry>();

function entryOf(drawing: Drawing): CadSpecEntry {
  let e = entries.get(drawing);
  if (!e) {
    e = { doc: null, materialLinks: {}, listeners: new Set() };
    entries.set(drawing, e);
  }
  return e;
}

function notify(e: CadSpecEntry): void {
  for (const fn of e.listeners) fn();
}

export function getCadSpec(drawing: Drawing): SpecDocument | null {
  return entryOf(drawing).doc;
}

export function setCadSpec(drawing: Drawing, doc: SpecDocument): void {
  const e = entryOf(drawing);
  e.doc = doc;
  notify(e);
}

export function subscribeCadSpec(drawing: Drawing, fn: () => void): () => void {
  const e = entryOf(drawing);
  e.listeners.add(fn);
  return () => {
    e.listeners.delete(fn);
  };
}

export function getMaterialSpecLinks(drawing: Drawing): Readonly<Record<string, string>> {
  return entryOf(drawing).materialLinks;
}

export function assignSpecToDrawingMaterial(
  drawing: Drawing,
  materialId: string,
  specItemId: string | null,
): void {
  const e = entryOf(drawing);
  const next = { ...e.materialLinks };
  if (specItemId) {
    next[materialId] = specItemId;
  } else {
    delete next[materialId];
  }
  e.materialLinks = next;
  notify(e);
}

export function hasCadSpecState(drawing: Drawing): boolean {
  const e = entries.get(drawing);
  if (!e) return false;
  return e.doc !== null || Object.keys(e.materialLinks).length > 0;
}

export function serializeCadSpec(
  drawing: Drawing,
): { readonly doc: SpecDocument | null; readonly materialLinks: Record<string, string> } | undefined {
  const e = entries.get(drawing);
  if (!e || (e.doc === null && Object.keys(e.materialLinks).length === 0)) return undefined;
  return { doc: e.doc, materialLinks: { ...e.materialLinks } };
}

export function hydrateCadSpec(drawing: Drawing, raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  const e = entryOf(drawing);
  if ("doc" in obj) {
    e.doc = obj.doc && typeof obj.doc === "object" ? (obj.doc as SpecDocument) : null;
  }
  if (obj.materialLinks && typeof obj.materialLinks === "object" && !Array.isArray(obj.materialLinks)) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj.materialLinks as Record<string, unknown>)) {
      if (typeof v === "string") clean[k] = v;
    }
    e.materialLinks = clean;
  }
  notify(e);
  return true;
}
