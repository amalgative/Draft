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
