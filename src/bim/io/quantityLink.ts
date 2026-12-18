/**
 * §14.4 / §18.3's link out to Manage — **the DOCUMENT that crosses. Phase 5, slice 3.**
 *
 * > §18.3: *"A quantity becomes a schedule row… the link is live and non-destructive. When the
 * > model changes, the row is **flagged out of date** and shows old versus new. It is never
 * > silently rewritten."*
 *
 * ⚠⚠ **BUILD OWNS THIS SHAPE AND MANAGE VENDORS IT** (the user's call, 2026-07-31), on the
 * discipline every vendored coupling in this family already runs: **the product that AUTHORS a
 * shape owns it, and the consumer validates the invariants and passes the value through.** §18.3's
 * own clause fixes the direction — *"Build owns the quantity, because it is derived from geometry;
 * Manage owns the duration and the cost"* — so a change to this file starts HERE and arrives in
 * Manage afterwards. Adding a field on Manage's side produces a client validating documents
 * nobody writes.
 *
 * ⚠⚠ **This is the family's FIRST coupling between two PRODUCTS.** The other six all have
 * `amalgative_editor_servers` on one end. See `FAMILY_LOG.md`.
 *
 * ⚠ **And no longer the only one: `scheduleStatus.ts` beside this file is the SECOND**, landed
 * 2026-08-04 and running the other way — Manage authors §18.3's schedule status and this repo
 * vendors it. Read the two together before changing either; they are the same seam in opposite
 * directions, and the ownership rule is what decides which repo a fix belongs in.
 *
 * ⚠⚠ **It is NOT the element schema `CLAUDE.md`'s coupling (3) blocks**, and the two would be
 * confused by anybody reading only the pending table. That block is on *element sync* — element
 * ops needing a merge model that Build's open decision D3 has not answered. This carries **an
 * identity and a number, one way, and never an edit.** No merge model is implied and none is
 * needed.
 *
 * ⚠⚠ **§14.3's clause is enforced STRUCTURALLY here rather than documented**: an exported quantity
 * carries `basisText` in the same object as its value, so **a consumer cannot obtain the number
 * without the sentence that says what it measures.** A takeoff that does not say which of the
 * three bases it used *"is not usable for pricing"* — and a cost row is the most expensive place
 * in the family for that to be true.
 *
 * ⚠ **No timestamp, anywhere.** Invariant 11: the same model exports byte-identically, so a
 * re-export that differs is a model that changed and `diff` over two exports is a meaningful
 * question. Staleness is decided by comparing the VALUE and the BASIS, never by asking which file
 * is newer — a timestamp would make every export differ and give a reader a way to believe a
 * number moved when it had not.
 */

import { z } from "zod";
import { AREA_BASIS_TEXT, wallQuantities } from "../element/quantity";
import {
  LINK_MEASURES,
  MEASURE_UNITS,
  type LinkMeasure,
  type QuantityLink,
} from "../element/quantityLink";
import type { ElementModel } from "../element/model";
import { phasesOf } from "../element/phase";

/** One link's answer, ready to cross (§18.3). */
export interface ExportedLink {
  readonly id: string;
  readonly name: string;
  readonly measure: LinkMeasure;
  readonly value: number;
  readonly unit: string;
  /**
   * §14.3's sentence, travelling **in the same object as the number**.
   *
   * ⚠ Empty for `count` alone, which measures nothing. Every other measure carries it.
   */
  readonly basisText: string;
  /**
   * How many elements the number stands for.
   *
   * ⚠ **The elements that still EXIST, not the ids stored.** A link whose walls were deleted must
   * report the number it can actually stand behind, and a count that dropped from 3 to 0 is what
   * makes that visible in Manage instead of a quantity quietly becoming zero.
   */
  readonly elementCount: number;
  /**
   * §15.1's phase, **as a NAME and nothing else**.
   *
   * ⚠⚠ `FAMILY_LOG.md`: *"What crosses is the NAME, and nothing else."* A Build phase id is
   * client-prefixed (B14) and means nothing in Manage; the order is Build's own sequence.
   * ⚠ `null` when the elements disagree about their phase, rather than picking one — a cost row
   * labelled with the phase of whichever wall happened to sort first is worse than an unlabelled
   * one.
   */
  readonly phase: string | null;
}

/** The document that crosses the boundary. */
export interface QuantityLinkDocument {
  readonly schemaVersion: number;
  readonly project: { readonly name: string; readonly number: string };
  readonly links: readonly ExportedLink[];
}

/**
 * ⚠ **Bumped only when a change would make Build and Manage disagree about what a link MEANS**,
 * never for a field a consumer can ignore — the rule `SCHEMA_VERSION` and `SHEET_SCHEMA_VERSION`
 * already carry in `amalgative_editor_servers`.
 */
export const QUANTITY_LINK_SCHEMA_VERSION = 1;

export const ExportedLinkSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  measure: z.enum(LINK_MEASURES),
  value: z.number().finite(),
  unit: z.string(),
  basisText: z.string(),
  elementCount: z.number().int().nonnegative(),
  phase: z.string().nullable(),
});

export const QuantityLinkDocumentSchema = z.object({
  schemaVersion: z.number().int().positive(),
  project: z.object({ name: z.string(), number: z.string() }),
  links: z.array(ExportedLinkSchema),
});

/** Millimetres to the unit a cost row is priced in. */
const TO_METRES = { length: 1e3, area: 1e6, volume: 1e9 } as const;

/**
 * Resolve one link against the model (§18.3).
 *
 * ⚠ **Read every time, never stored** — see `QuantityLink`. The whole promise of the link is that
 * it re-measures, and a cached number is a link that has quietly stopped being one.
 */
export function resolveLink(model: ElementModel, link: QuantityLink): ExportedLink {
  const elements = link.elementIds
    .map((id) => model.element(id))
    .filter((e): e is NonNullable<typeof e> => !!e);

  let value = 0;
  if (link.measure === "count") {
    value = elements.length;
  } else {
    const basis = link.basis ?? "centreLine";
    for (const element of elements) {
      for (const q of wallQuantities(model, element, basis)) {
        value += q[link.measure] / TO_METRES[link.measure];
      }
    }
  }

  // §15.1's phase name — only when every element agrees. See `ExportedLink.phase`.
  const names = new Set(
    elements.map((e) => {
      const created = phasesOf(e).created;
      return created ? (model.phase(created)?.name ?? null) : null;
    }),
  );
  const phase = names.size === 1 ? [...names][0] : null;

  return {
    id: link.id,
    name: link.name,
    measure: link.measure,
    value,
    unit: MEASURE_UNITS[link.measure],
    basisText: link.measure === "count" ? "" : AREA_BASIS_TEXT[link.basis ?? "centreLine"],
    elementCount: elements.length,
    phase,
  };
}

/**
 * The whole document (§18.3).
 *
 * ⚠ **Sorted by id — invariant 11.** See the header: determinism is what makes a re-export
 * comparable, and comparison is how Manage decides a row is out of date.
 */
export function exportLinks(
  model: ElementModel,
  links: readonly QuantityLink[],
): QuantityLinkDocument {
  return {
    schemaVersion: QUANTITY_LINK_SCHEMA_VERSION,
    project: { name: model.project.name, number: model.project.number },
    links: [...links].sort((a, b) => a.id.localeCompare(b.id)).map((l) => resolveLink(model, l)),
  };
}

/** The document as it is written to disk. ⚠ Two-space JSON, so a human can read a diff of it. */
export function serializeLinks(document: QuantityLinkDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
