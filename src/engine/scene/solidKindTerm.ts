import type { SolidPrimitive } from "./solid";

/**
 * Which kind of solid a sentence names — the primitive's `kind`, made more
 * precise where the kind alone says too little.
 *
 * ⚠⚠ **A TERM, not a word.** `kind` is `"extrusion"` in every language: it is
 * serialised into `.amdr` and switched on throughout. This is what a refusal
 * CARRIES, and `commands/draw3d/solidKindName.ts` turns it into the drafter's word at the
 * moment it is said — as `entityTypeName` does for an entity's type.
 *
 * ⚠ Before this existed the kind went into the sentence raw, so a tapered
 * extrusion was refused as *"A extrusion cannot be filleted yet…"* — an internal
 * id, the wrong article, the English word in every language, and less than the
 * kernel itself had said (its refusal named a *tapered* extrusion). Found writing
 * spec §16.13a, 2026-10-18.
 */
export type SolidKindTerm = SolidPrimitive["kind"] | "taperedExtrusion" | "shearedExtrusion";

/**
 * The term for `p`.
 *
 * ⚠ A TAPERED or SHEARED extrusion is named as one, by the kernel's own rule
 * (`extrusionBody`: a taper wins over a slide) — that is the whole reason FILLET
 * and CHAMFER refuse it while they take a straight one, so the kind alone would
 * name the one thing the refusal is NOT about.
 */
export function solidKindTermOf(p: SolidPrimitive): SolidKindTerm {
  if (p.kind === "extrusion") {
    if (p.taper !== undefined) return "taperedExtrusion";
    if (p.slide !== undefined) return "shearedExtrusion";
  }
  return p.kind;
}
