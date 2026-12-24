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
