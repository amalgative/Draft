import { t, tPlural } from "../../i18n/t";
import type { Entity } from "./entity";

/**
 * Generated geometry (spec.md §17.3–§17.4).
 *
 * §17 specifies a parametric node graph, and **the graph is not built.** What is
 * built is the half of it that has nothing to do with nodes: the contract between a
 * *generator* and the entities it produces. That contract is worth having on its own,
 * and separating it out is what §17.1's own claim implies — the graph is §3.10's
 * graph, so "generated" is a property of an entity rather than a feature of a node.
 *
 * Three rules, all from §17.3–§17.4:
 *
 * 1. **A generated entity is REAL.** It draws, snaps, plots, exports and selects.
 *    Nothing downstream of the drawing learns that a generator exists — which is why
 *    there is no `visible`/`selectable` change here, unlike `consumedBy`'s.
 * 2. **Editing one is REFUSED, with a reason.** Not silently allowed: the next
 *    evaluation would discard the edit, and *an edit that vanishes when an unrelated
 *    number changes is the worst of the three outcomes.* Not silently overridden
 *    either, because a per-entity override table is a second source of truth for the
 *    same geometry.
 * 3. **`DETACH` is the way out**, and it is deliberately explicit and deliberately
 *    not automatic.
 *
 * ⚠ **The one thing this module must never do is interpret the key past its
 * namespace.** `generatedBy` is opaque (see the field's own note). A helper here that
 * knew what an `element:` was would put another product's semantics into this engine,
 * and every consumer would follow it.
 */

/** Is this entity the output of some generator? */
export function isGenerated(e: Entity): boolean {
  return e.generatedBy !== undefined;
}

/** The generator's graph key, or null for ordinary geometry. */
export function generatorOf(e: Entity): string | null {
  return e.generatedBy ?? null;
}

/**
 * The namespace half of a graph key — `node`, or whatever a product built on this
 * engine registers beside it (§17.1).
 *
 * ⚠ **This is the ONLY thing in `engine/` that looks inside the key**, and it looks
 * only at the prefix. It exists so a refusal can say "a node" rather than
 * "node:7C", which is a handle a drafter never sees.
 */
export function generatorNamespace(e: Entity): string | null {
  const key = e.generatedBy;
  if (!key) return null;
  const at = key.indexOf(":");
  return at > 0 ? key.slice(0, at) : key;
}

/**
 * A noun for the thing that generated this, in the drafter's words.
 *
 * Falls back to "something else in this drawing" for a namespace this engine does not
 * know — which is the honest answer rather than a wrong guess, and is what a product
 * adding its own namespace gets until it supplies a better message of its own.
 */
export function generatorLabel(e: Entity): string {
  switch (generatorNamespace(e)) {
    case "node":
      return t("generated.by.node");
    case "block":
      return t("generated.by.block");
    default:
      return t("generated.by.other");
  }
}

/**
 * What the caller is trying to do, as a KIND rather than as English.
 *
 * ⚠ The pronoun is deliberately absent: *"editing them"* hard-codes both the
 * English word order and the plural, and French wants *"les modifier"*.
 */
export type GeneratedVerb = "editing" | "erasing" | "moving";

/** The generated entities in a list, and the ordinary ones, in one pass. */
export function partitionGenerated(entities: readonly Entity[]): {
  generated: Entity[];
  ordinary: Entity[];
} {
  const generated: Entity[] = [];
  const ordinary: Entity[] = [];
  for (const e of entities) (isGenerated(e) ? generated : ordinary).push(e);
  return { generated, ordinary };
}

/**
 * `DETACH` (spec.md §17.4): the same entity, no longer owned by its generator.
 *
 * ⚠ **The field is DELETED rather than set to undefined**, and the difference is not
 * pedantry: `{...e, generatedBy: undefined}` leaves the key present, so
 * `JSON.stringify` writes `"generatedBy": undefined` → dropped, but `Object.keys`
 * and every equality check in the test suite see a field that a never-generated
 * entity does not have. Sparse means absent (see the field's note), and a detached
 * entity must be indistinguishable from one that was drawn by hand.
 */
export function detach<T extends Entity>(e: T): T {
  if (e.generatedBy === undefined) return e;
  const copy = { ...e };
  delete copy.generatedBy;
  return copy;
}

/**
 * The message §17.4 owes a drafter who tried to edit generated geometry.
 *
 * Named by COUNT rather than by id, matching `planeGuard`'s reasoning: an id is a
 * handle a drafter never sees, and the actionable fact is how much of the selection
 * is not theirs to edit.
 *
 * `verb` is the thing they tried to do, in their words — "move", "erase" — so one
 * message serves every command rather than each writing its own.
 */
/**
 * ⚠⚠⚠ **ONE WHOLE SENTENCE PER CASE, NOT A SENTENCE ASSEMBLED FROM FRAGMENTS.**
 *
 * This used to concatenate five pieces — *"That object was"* / *"Those objects
 * were"*, the generator noun, the caller's verb, and `it`/`them` twice. Every
 * one of those was English word ORDER and English AGREEMENT baked into code, so
 * translating the pieces would have produced French that is individually
 * correct and jointly wrong.
 *
 * ⚠ `verb` is a KIND now, not a string. Callers passed `"editing them"` — English
 * prose, with the pronoun inside it. French puts the pronoun before the verb
 * (*"les modifier"*), so the pronoun cannot be the caller's business; it belongs
 * to the sentence, and `tPlural` picks the form.
 */
export function refusalMessage(
  generated: readonly Entity[],
  total: number,
  verb: GeneratedVerb,
): string {
  // One label when they agree, the vaguer plural when a selection spans generators.
  const labels = new Set(generated.map(generatorLabel));
  const by = labels.size === 1 ? [...labels][0]! : t("generated.by.many");
  const n = generated.length;
  const said = tPlural(`generated.verb.${verb}`, n);
  if (n !== total) return t("generated.refuse.some", { count: n, by, verb: said });
  return n === 1
    ? t("generated.refuse.one", { by, verb: said })
    : t("generated.refuse.all", { by, verb: said });
}
