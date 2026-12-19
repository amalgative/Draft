/**
 * Record Handoff Package (.zip) & Non-Destructive Incoming `.amspec` Reconciliation.
 *
 * Bridges Draft BIM design specifications cleanly to Amalgative Record at construction
 * handoff without timestamps or silent clause deletion.
 */

import { t } from "../../i18n/t";
import { zipStore } from "../../io/zipStore";
import { auditModelSpecs, buildSpecTakeoff } from "../element/specLink";
import type { ElementModel } from "../element/model";
import {
  normalizeSpecDocument,
  parseSpecDocument,
  serializeSpecDocument,
  serializeSpecManifest,
  type SpecDocument,
  type SpecItem,
} from "./amspec";
import { createStarterSpecDocument } from "./csiStarter";

const utf8 = new TextEncoder();

export interface RecordReconcileSummary {
  readonly added: number;
  readonly updated: number;
  readonly superseded: number;
  readonly unchanged: number;
  readonly preserved: number;
  readonly protectedIds: readonly string[];
}

export interface RecordReconcileResult {
  readonly merged: SpecDocument | null;
  readonly summary: RecordReconcileSummary | null;
  readonly error: string | null;
}

export type SpecDiffKind =
  | "added"
  | "updated"
  | "superseded"
  | "protected"
  | "preserved"
  | "unchanged";

export interface SpecFieldChange {
  readonly field: "code" | "title" | "keynote" | "status" | "prose" | "metadata";
  readonly before: string;
  readonly after: string;
}

export interface SpecDiffEntry {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly kind: SpecDiffKind;
  readonly beforeItem?: SpecItem;
  readonly afterItem: SpecItem;
  readonly changedFields: readonly SpecFieldChange[];
  readonly usedInModel: boolean;
}

export interface SpecDiffPreview {
  readonly incomingDoc: SpecDocument | null;
  readonly entries: readonly SpecDiffEntry[];
  readonly error: string | null;
}

function summarizeProse(item: SpecItem): string {
  if (!item.parts) return "";
  const p = item.parts;
  return [p.general, p.products, p.execution].filter(Boolean).join(" | ").slice(0, 80);
}

function computeFieldChanges(before: SpecItem, after: SpecItem): SpecFieldChange[] {
  const out: SpecFieldChange[] = [];
  if (before.code !== after.code) {
    out.push({ field: "code", before: before.code, after: after.code });
  }
  if (before.title !== after.title) {
    out.push({ field: "title", before: before.title, after: after.title });
  }
  if ((before.keynote ?? "") !== (after.keynote ?? "")) {
    out.push({ field: "keynote", before: before.keynote ?? "", after: after.keynote ?? "" });
  }
  if (before.status !== after.status) {
    out.push({ field: "status", before: before.status, after: after.status });
  }
  if (JSON.stringify(before.parts ?? null) !== JSON.stringify(after.parts ?? null)) {
    out.push({ field: "prose", before: summarizeProse(before), after: summarizeProse(after) });
  }
  if (JSON.stringify(before.metadata ?? null) !== JSON.stringify(after.metadata ?? null)) {
    out.push({
      field: "metadata",
      before: JSON.stringify(before.metadata ?? {}),
      after: JSON.stringify(after.metadata ?? {}),
    });
  }
  return out;
}

/** Build a non-destructive field-level diff preview before merging an incoming Record `.amspec`. */
export function computeRecordSpecDiff(
  currentSpec: SpecDocument | null,
  incomingInput: string | SpecDocument,
  usedSpecIds: ReadonlySet<string> = new Set(),
): SpecDiffPreview {
  const incoming =
    typeof incomingInput === "string"
      ? parseSpecDocument(incomingInput)
      : { doc: normalizeSpecDocument(incomingInput), error: null };
  if (!incoming.doc) {
    return {
      incomingDoc: null,
      entries: [],
      error: incoming.error ?? t("bim.spec.refuse.invalidFormat"),
    };
  }
  const incDoc = incoming.doc;
  const currentById = new Map<string, SpecItem>(
    (currentSpec?.items ?? []).map((item) => [item.id, item]),
  );
  const seenIds = new Set<string>();
  const entries: SpecDiffEntry[] = [];

  for (const incItem of incDoc.items) {
    seenIds.add(incItem.id);
    const curItem = currentById.get(incItem.id);
    const usedInModel = usedSpecIds.has(incItem.id);
    if (!curItem) {
      entries.push({
        id: incItem.id,
        code: incItem.code,
        title: incItem.title,
        kind: "added",
        afterItem: incItem,
        changedFields: [],
        usedInModel,
      });
      continue;
    }
    if (incItem.status === "excluded" && usedInModel) {
      entries.push({
        id: incItem.id,
        code: incItem.code,
        title: incItem.title,
        kind: "protected",
        beforeItem: curItem,
        afterItem: { ...incItem, status: "active" },
        changedFields: computeFieldChanges(curItem, { ...incItem, status: "active" }),
        usedInModel: true,
      });
      continue;
    }
    const changedFields = computeFieldChanges(curItem, incItem);
    if (JSON.stringify(curItem) === JSON.stringify(incItem) && changedFields.length === 0) {
      entries.push({
        id: incItem.id,
        code: incItem.code,
        title: incItem.title,
        kind: "unchanged",
        beforeItem: curItem,
        afterItem: incItem,
        changedFields: [],
        usedInModel,
      });
    } else if (incItem.status === "superseded" && curItem.status !== "superseded") {
      entries.push({
        id: incItem.id,
        code: incItem.code,
        title: incItem.title,
        kind: "superseded",
        beforeItem: curItem,
        afterItem: incItem,
        changedFields,
        usedInModel,
      });
    } else {
      entries.push({
        id: incItem.id,
        code: incItem.code,
        title: incItem.title,
        kind: "updated",
        beforeItem: curItem,
        afterItem: incItem,
        changedFields,
        usedInModel,
      });
    }
  }

  for (const curItem of currentSpec?.items ?? []) {
    if (seenIds.has(curItem.id)) continue;
    entries.push({
      id: curItem.id,
      code: curItem.code,
      title: curItem.title,
      kind: "preserved",
      beforeItem: curItem,
      afterItem: curItem,
      changedFields: [],
      usedInModel: usedSpecIds.has(curItem.id),
    });
  }

  return { incomingDoc: incDoc, entries, error: null };
}

/** Apply only the user-selected entries from a `SpecDiffPreview` non-destructively. */
export function applyRecordSpecDiff(
  currentSpec: SpecDocument | null,
  preview: SpecDiffPreview,
  acceptedIds: ReadonlySet<string>,
): { merged: SpecDocument; summary: RecordReconcileSummary } {
  const baseDoc = preview.incomingDoc ?? currentSpec;
  const mergedItems: SpecItem[] = [];
  const protectedIds: string[] = [];
  let added = 0;
  let updated = 0;
  let superseded = 0;
  let unchanged = 0;
  let preserved = 0;

  for (const entry of preview.entries) {
    if (entry.kind === "preserved") {
      preserved += 1;
      if (entry.usedInModel) protectedIds.push(entry.id);
      mergedItems.push(entry.afterItem);
      continue;
    }
    if (entry.kind === "unchanged") {
      unchanged += 1;
      mergedItems.push(entry.afterItem);
      continue;
    }
    if (!acceptedIds.has(entry.id)) {
      if (entry.beforeItem) {
        preserved += 1;
        mergedItems.push(entry.beforeItem);
      }
      continue;
    }
    if (entry.kind === "added") {
      added += 1;
      mergedItems.push(entry.afterItem);
    } else if (entry.kind === "protected") {
      protectedIds.push(entry.id);
      updated += 1;
      mergedItems.push(entry.afterItem);
    } else if (entry.kind === "superseded") {
      superseded += 1;
      mergedItems.push(entry.afterItem);
    } else {
      updated += 1;
      mergedItems.push(entry.afterItem);
    }
  }

  const merged = normalizeSpecDocument({
    ...(baseDoc ?? {
      format: "amalgative-spec",
      schemaVersion: 1,
      classification: "csi-masterformat",
      project: { name: "", number: "" },
    }),
    items: mergedItems,
  });

  return {
    merged,
    summary: { added, updated, superseded, unchanged, preserved, protectedIds },
  };
}

/** Build a deterministic store-only `.zip` handoff package for Amalgative Record. */
export function buildRecordHandoffZip(
  model: ElementModel,
  spec: SpecDocument | null = model.spec(),
): Uint8Array {
  const effectiveSpec =
    spec ?? createStarterSpecDocument(model.project.name, model.project.number);
  const { manifest, findings } = auditModelSpecs(model);
  const takeoff = buildSpecTakeoff(model);
  const quantitiesDoc = {
    format: "amalgative-spec-quantities" as const,
    schemaVersion: 1 as const,
    project: { name: model.project.name, number: model.project.number },
    takeoff,
  };

  const readmeText =
    t("bim.spec.handoff.readme", {
      projectName: model.project.name || t("bim.spec.handoff.untitled"),
      projectNumber: model.project.number || "—",
      classification: effectiveSpec.classification,
      specCount: String(effectiveSpec.items.length),
      assignedCount: String(manifest.assigned.length),
      unassignedTypes: String(manifest.unassignedTypes.length),
      unassignedMaterials: String(manifest.unassignedMaterials.length),
      unusedSpec: String(manifest.unusedSpecIds.length),
      orphanedRefs: String(manifest.orphanedRefs.length),
      findingsCount: String(findings.length),
    }) + "\n";

  return zipStore([
    { name: "spec.amspec.json", bytes: utf8.encode(serializeSpecDocument(effectiveSpec)) },
    { name: "manifest.json", bytes: utf8.encode(serializeSpecManifest(manifest)) },
    { name: "quantities.amqty.json", bytes: utf8.encode(JSON.stringify(quantitiesDoc, null, 2) + "\n") },
    { name: "README.txt", bytes: utf8.encode(readmeText) },
  ]);
}

/**
 * Reconcile an incoming Record `.amspec` into `currentSpec` non-destructively.
 *
 * - Adds new items from incoming.
 * - Updates changed items (tracking `superseded` transitions separately).
 * - Never silently deletes clauses present in `currentSpec` that are omitted in
 *   incoming; protects clauses referenced in the BIM model (`usedSpecIds`).
 */
export function reconcileIncomingRecordSpec(
  currentSpec: SpecDocument | null,
  incomingInput: string | SpecDocument,
  usedSpecIds: ReadonlySet<string> = new Set(),
): RecordReconcileResult {
  const incoming =
    typeof incomingInput === "string"
      ? parseSpecDocument(incomingInput)
      : { doc: normalizeSpecDocument(incomingInput), error: null };

  if (!incoming.doc) {
    return { merged: currentSpec, summary: null, error: incoming.error ?? t("bim.spec.refuse.invalidFormat") };
  }

  const incDoc = incoming.doc;
  const currentById = new Map<string, SpecItem>(
    (currentSpec?.items ?? []).map((item) => [item.id, item]),
  );

  let added = 0;
  let updated = 0;
  let superseded = 0;
  let unchanged = 0;
  let preserved = 0;
  const protectedIds: string[] = [];
  const mergedItems: SpecItem[] = [];
  const seenIds = new Set<string>();

  for (const incItem of incDoc.items) {
    seenIds.add(incItem.id);
    const curItem = currentById.get(incItem.id);
    if (!curItem) {
      added += 1;
      mergedItems.push(incItem);
      continue;
    }
    if (incItem.status === "excluded" && usedSpecIds.has(incItem.id)) {
      protectedIds.push(incItem.id);
      mergedItems.push({ ...incItem, status: "active" });
      updated += 1;
      continue;
    }
    if (JSON.stringify(curItem) === JSON.stringify(incItem)) {
      unchanged += 1;
      mergedItems.push(incItem);
    } else if (incItem.status === "superseded" && curItem.status !== "superseded") {
      superseded += 1;
      mergedItems.push(incItem);
    } else {
      updated += 1;
      mergedItems.push(incItem);
    }
  }

  // Non-destructive retention of clauses omitted in the incoming package.
  for (const curItem of currentSpec?.items ?? []) {
    if (seenIds.has(curItem.id)) continue;
    preserved += 1;
    if (usedSpecIds.has(curItem.id)) {
      protectedIds.push(curItem.id);
    }
    mergedItems.push(curItem);
  }

  const merged = normalizeSpecDocument({
    ...incDoc,
    items: mergedItems,
  });

  return {
    merged,
    summary: {
      added,
      updated,
      superseded,
      unchanged,
      preserved,
      protectedIds,
    },
    error: null,
  };
}
