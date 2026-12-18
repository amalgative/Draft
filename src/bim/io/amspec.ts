/**
 * Portable `.amspec` Project Specification & Spec Manifest wire contracts.
 *
 * Authored during Design in Draft / Draft BIM and handed cleanly to Amalgative Record
 * at construction handoff (matching the `.amqty`/`.amsts` vendored-schema discipline).
 *
 * Deterministic output with zero wall-clock timestamps (Invariant 11).
 */

import { z } from "zod";
import { t } from "../../i18n/t";

export const AMSPEC_FORMAT = "amalgative-spec";
export const AMSPEC_MANIFEST_FORMAT = "amalgative-spec-manifest";
export const AMSPEC_SCHEMA_VERSION = 1;

export const SPEC_CLASSIFICATIONS = [
  "csi-masterformat",
  "uniformat",
  "caws",
  "outline",
] as const;
export type SpecClassification = (typeof SPEC_CLASSIFICATIONS)[number];

export const SPEC_ITEM_STATUSES = ["active", "excluded", "superseded"] as const;
export type SpecItemStatus = (typeof SPEC_ITEM_STATUSES)[number];

export const SPEC_AUTHORING_MODES = ["outline", "threePart"] as const;
export type SpecAuthoringMode = (typeof SPEC_AUTHORING_MODES)[number];

export interface SpecMetadata {
  readonly manufacturer?: string;
  readonly product?: string;
  readonly fireRating?: string;
  readonly finish?: string;
  readonly unitBasis?: string;
  readonly submittals?: readonly string[];
}

export interface SpecThreePart {
  readonly general: string;
  readonly products: string;
  readonly execution: string;
}

export interface SpecItem {
  readonly id: string;
  readonly code: string;
  readonly division: string;
  readonly title: string;
  readonly keynote: string;
  readonly status: SpecItemStatus;
  readonly mode: SpecAuthoringMode;
  readonly metadata: SpecMetadata;
  readonly outlineNotes?: string;
  readonly parts?: SpecThreePart;
}

export interface SpecProjectHeader {
  readonly name: string;
  readonly number: string;
  readonly issueLabel?: string;
}

export interface SpecDocument {
  readonly format: typeof AMSPEC_FORMAT;
  readonly schemaVersion: typeof AMSPEC_SCHEMA_VERSION;
  readonly classification: SpecClassification;
  readonly project: SpecProjectHeader;
  readonly items: readonly SpecItem[];
}

export interface SpecManifestAssigned {
  readonly specItemId: string;
  readonly code: string;
  readonly title: string;
  readonly typeIds: readonly string[];
  readonly materials: readonly string[];
  readonly elementCount: number;
}

export interface SpecManifestUnassignedType {
  readonly typeId: string;
  readonly name: string;
  readonly category: string;
  readonly elementCount: number;
}

export interface SpecManifestUnassignedMaterial {
  readonly material: string;
  readonly typeIds: readonly string[];
}

export interface SpecManifestOrphan {
  readonly specItemId: string;
  readonly targetKind: "type" | "layer";
  readonly typeId: string;
  readonly label: string;
}

export interface SpecManifest {
  readonly format: typeof AMSPEC_MANIFEST_FORMAT;
  readonly schemaVersion: typeof AMSPEC_SCHEMA_VERSION;
  readonly project: {
    readonly name: string;
    readonly number: string;
  };
  readonly assigned: readonly SpecManifestAssigned[];
  readonly unassignedTypes: readonly SpecManifestUnassignedType[];
  readonly unassignedMaterials: readonly SpecManifestUnassignedMaterial[];
  readonly orphanedRefs: readonly SpecManifestOrphan[];
  readonly unusedSpecIds: readonly string[];
}

export const SpecMetadataSchema = z.object({
  manufacturer: z.string().optional(),
  product: z.string().optional(),
  fireRating: z.string().optional(),
  finish: z.string().optional(),
  unitBasis: z.string().optional(),
  submittals: z.array(z.string()).optional(),
});

export const SpecThreePartSchema = z.object({
  general: z.string(),
  products: z.string(),
  execution: z.string(),
});

export const SpecItemSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  division: z.string().min(1),
  title: z.string().min(1),
  keynote: z.string(),
  status: z.enum(SPEC_ITEM_STATUSES),
  mode: z.enum(SPEC_AUTHORING_MODES),
  metadata: SpecMetadataSchema,
  outlineNotes: z.string().optional(),
  parts: SpecThreePartSchema.optional(),
});

export const SpecDocumentSchema = z.object({
  format: z.literal(AMSPEC_FORMAT),
  schemaVersion: z.literal(AMSPEC_SCHEMA_VERSION),
  classification: z.enum(SPEC_CLASSIFICATIONS),
  project: z.object({
    name: z.string(),
    number: z.string(),
    issueLabel: z.string().optional(),
  }),
  items: z.array(SpecItemSchema),
});

export const SpecManifestSchema = z.object({
  format: z.literal(AMSPEC_MANIFEST_FORMAT),
  schemaVersion: z.literal(AMSPEC_SCHEMA_VERSION),
  project: z.object({
    name: z.string(),
    number: z.string(),
  }),
  assigned: z.array(
    z.object({
      specItemId: z.string().min(1),
      code: z.string(),
      title: z.string(),
      typeIds: z.array(z.string()),
      materials: z.array(z.string()),
      elementCount: z.number().int().nonnegative(),
    }),
  ),
  unassignedTypes: z.array(
    z.object({
      typeId: z.string().min(1),
      name: z.string(),
      category: z.string(),
      elementCount: z.number().int().nonnegative(),
    }),
  ),
  unassignedMaterials: z.array(
    z.object({
      material: z.string().min(1),
      typeIds: z.array(z.string()),
    }),
  ),
  orphanedRefs: z.array(
    z.object({
      specItemId: z.string().min(1),
      targetKind: z.enum(["type", "layer"]),
      typeId: z.string().min(1),
      label: z.string(),
    }),
  ),
  unusedSpecIds: z.array(z.string()),
});

/** Extract the leading 2-digit division from a classification code, defaulting to `"00"`. */
export function divisionFromCode(code: string): string {
  const m = /^\s*(\d{2})/.exec(code);
  return m ? m[1]! : "00";
}

function cloneSpecItem(item: SpecItem): SpecItem {
  return {
    ...item,
    division: item.division || divisionFromCode(item.code),
    metadata: {
      ...item.metadata,
      ...(item.metadata.submittals ? { submittals: [...item.metadata.submittals] } : {}),
    },
    ...(item.parts ? { parts: { ...item.parts } } : {}),
  };
}

export function cloneSpecDocument(doc: SpecDocument): SpecDocument {
  return {
    format: AMSPEC_FORMAT,
    schemaVersion: AMSPEC_SCHEMA_VERSION,
    classification: doc.classification,
    project: { ...doc.project },
    items: doc.items.map(cloneSpecItem),
  };
}

/** Sort spec items deterministically by section code then id (Invariant 11). */
export function normalizeSpecDocument(doc: SpecDocument): SpecDocument {
  const items = doc.items
    .map(cloneSpecItem)
    .sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
  return {
    format: AMSPEC_FORMAT,
    schemaVersion: AMSPEC_SCHEMA_VERSION,
    classification: doc.classification,
    project: { ...doc.project },
    items,
  };
}

/** Serialize an `.amspec` document deterministically as 2-space formatted JSON. */
export function serializeSpecDocument(doc: SpecDocument): string {
  return JSON.stringify(normalizeSpecDocument(doc), null, 2) + "\n";
}

/** Parse and validate raw JSON text as an `.amspec` SpecDocument. */
export function parseSpecDocument(raw: string): { doc: SpecDocument | null; error: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { doc: null, error: t("bim.spec.refuse.invalidJson") };
  }
  const res = SpecDocumentSchema.safeParse(parsed);
  if (!res.success) {
    return { doc: null, error: t("bim.spec.refuse.invalidFormat") };
  }
  return { doc: normalizeSpecDocument(res.data), error: null };
}

/** Return only `"active"` spec items (excluding pruned/superseded items). */
export function activeSpecItems(doc: SpecDocument): SpecItem[] {
  return doc.items.filter((item) => item.status === "active");
}

/** Serialize a Spec Manifest deterministically as 2-space formatted JSON. */
export function serializeSpecManifest(manifest: SpecManifest): string {
  return JSON.stringify(manifest, null, 2) + "\n";
}

/** Parse and validate raw JSON text as a SpecManifest. */
export function parseSpecManifest(
  raw: string,
): { manifest: SpecManifest | null; error: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { manifest: null, error: t("bim.spec.refuse.invalidJson") };
  }
  const res = SpecManifestSchema.safeParse(parsed);
  if (!res.success) {
    return { manifest: null, error: t("bim.spec.refuse.invalidFormat") };
  }
  return { manifest: res.data, error: null };
}
