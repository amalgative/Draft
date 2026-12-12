import type { SolidKindTerm } from "../../engine/scene/solidKindTerm";
import type { StringKey } from "../../i18n/catalog";
import { t } from "../../i18n/t";

/**
 * The display noun for a kind of solid — *tapered extrusion*, *extrusion avec
 * dépouille*.
 *
 * ⚠ An explicit map, not `` t(`solid.kind.${k}`) `` — a templated key is
 * invisible to the orphan sweep — and typed by the term, so a new kind of solid
 * does not compile until it has a noun. ⚠ It lives HERE rather than beside
 * `entityTypeName` because the orphan sweep skips `i18n/` (where every key
 * would find its own definition), so literals there consume nothing.
 *
 * ⚠⚠ **Callers must not put it where a word has to AGREE with it**, for
 * `entityTypeName`'s reason: French needs *un cylindre* but *une pyramide*, and
 * no article the catalogue supplies fits both. The sentences that name a kind
 * hold it as a PARENTHETICAL — *"This solid cannot be filleted yet (tapered
 * extrusion)."*
 */
const NOUN: Record<SolidKindTerm, StringKey> = {
  box: "solid.kind.box",
  cylinder: "solid.kind.cylinder",
  cone: "solid.kind.cone",
  sphere: "solid.kind.sphere",
  torus: "solid.kind.torus",
  wedge: "solid.kind.wedge",
  pyramid: "solid.kind.pyramid",
  extrusion: "solid.kind.extrusion",
  taperedExtrusion: "solid.kind.taperedExtrusion",
  shearedExtrusion: "solid.kind.shearedExtrusion",
  revolution: "solid.kind.revolution",
  sweep: "solid.kind.sweep",
  loft: "solid.kind.loft",
  boolean: "solid.kind.boolean",
  fillet: "solid.kind.fillet",
  chamfer: "solid.kind.chamfer",
  imported: "solid.kind.imported",
};

/**
 * The noun for `term`.
 *
 * ⚠ A kind this build has no noun for is a kind it has never seen — a solid read
 * from a newer file, which the refusals file as DRIFT. Its stored token is then
 * the only name it has, and the one worth reporting, so it is said as it is.
 */
export const solidKindName = (term: SolidKindTerm): string => {
  const key = (NOUN as Partial<Record<string, StringKey>>)[term];
  return key ? t(key) : String(term);
};
