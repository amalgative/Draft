import {
  areaBoolean,
  tolerance,
  type Area,
  type AreaOp,
  type Tolerance,
} from "@amalgative/geometry-kernel";
import type { PolyVertex } from "./entity";
import { fromKernelArea, originFor, regionNetArea, toKernelArea, toleranceFor, orientedForKernel } from "./regionArea";

/**
 * §5.14's area booleans — UNION, SUBTRACT and INTERSECT on regions.
 *
 * The 2D counterpart of §16.12's solid booleans, and deliberately the same
 * shape: one function, three verbs, shared failure modes. Writing them three
 * times is how one ends up reporting something different from the others.
 *
 * ⚠⚠ **ONE ENTITY IS ONE CONNECTED AREA** (§5.14). A union of two shapes that do
 * not touch produces TWO regions, not one entity with two faces — *"the drafter
 * can select and move them independently, which is what they would expect of two
 * separate things."* So this returns a LIST, and the kernel returns a list for
 * the same reason.
 */

/** A region's loops: outer boundary first, then holes. */
export type RegionLoops = readonly (readonly PolyVertex[])[];

export type RegionRefusal =
  | { readonly key: "regionBoolean.refuse.needsTwo" }
  | { readonly key: "regionBoolean.refuse.notAnArea" }
  /**
   * ⚠⚠ **The drawing is FINE and the tolerance is wrong for it.** Every other
   * refusal here means the geometry is bad; this one means a feature is smaller
   * than the arithmetic can resolve, on a region that opens, renders and hatches
   * perfectly. Told apart because the advice differs completely: "your boundary
   * crosses itself" sends a drafter to fix something that is not broken.
   */
  | { readonly key: "regionBoolean.refuse.tooFine" }
  /**
   * ⚠⚠ An OPERAND crosses itself. `REGION` refuses this at creation since
   * 2026-09-04 — but a region saved before that guard existed reaches a boolean
   * unchecked, so this is the door for drawings older than the check rather than
   * dead defence.
   */
  | { readonly key: "regionBoolean.refuse.operandCrosses" }
  /** An operand carries a coordinate that is not a real number. */
  | { readonly key: "regionBoolean.refuse.operandNotFinite" }
  /**
   * ⚠⚠ Arrived with the kernel bump to c0a8308. The kernel raises
   * `areaLoopTooLargeToMeasure` when a loop's area overflows a double, and
   * without its own key it would inherit "your boundary crosses itself" —
   * FALSE about a drawing whose only fault is being enormous.
   *
   * ⚠ Its sentence deliberately echoes `inquiry.refuse.tooLargeToMeasure`,
   * which AREA says for the same fact reached from the other side.
   */
  | { readonly key: "regionBoolean.refuse.operandTooLarge" }
  | { readonly key: "regionBoolean.refuse.kernel"; readonly reason: string };

export type RegionOutcome =
  /** One entry per resulting region. Empty means the operation removed everything. */
  | { readonly ok: true; readonly regions: readonly PolyVertex[][][] }
  /**
   * ⚠⚠ **The operation changed nothing, which is NOT the same as removing
   * everything** — and the region path had only the second for both. §16.12's
   * ruling, made for solids and applying here unchanged: *"report the no-op and
   * leave the operands untouched, rather than consuming them into a result
   * identical to one of them — which the drafter would then have to undo to
   * escape."*
   *
   * Measured before this existed: INTERSECT of two disjoint regions erased both
   * and reported "nothing left", and SUBTRACT of a region that does not touch
   * its target consumed both and committed a copy of the target. The solid
   * sibling reports each and leaves the drawing alone. Same three commands, two
   * behaviours, and the argument against the region one was already written in
   * the file next door.
   */
  | { readonly ok: true; readonly noop: true }
  | { readonly ok: false; readonly refusal: RegionRefusal };

/**
 * Did a SUBTRACT or an INTERSECT leave its target exactly as it was?
 *
 * ⚠ A switch rather than early returns, mirroring `boolean.ts`'s `untouched` so
 * the two cannot drift: each operation's answer is DECIDED rather than inherited
 * from whichever test happens to fall through, and a fourth operation cannot be
 * added without one.
 */
function untouched(op: AreaOp, targetArea: number, resultArea: number): boolean {
  const same = Math.abs(targetArea) * SAME_AREA_RELATIVE;
  switch (op) {
    case "union":
      // A union always changes something — even a region entirely inside
      // another has become part of one area, which is a real result.
      return false;
    case "subtract":
      return Math.abs(resultArea - targetArea) < same;
    case "intersect":
      // Nothing in common. An intersection returning the WHOLE of its target is
      // NOT a no-op: the target really does lie inside the others.
      return resultArea < same;
  }
}

/**
 * ⚠⚠ **RELATIVE to the operand, because an absolute epsilon has a unit and this
 * one never said which.** Draft stores unitless drawing units; what `1e-6` means
 * physically depends entirely on `$INSUNITS`. In a millimetre drawing it is a
 * millionth of a millimetre and irrelevant; in a METRE drawing it is a square
 * millimetre, and a boolean that removed a real feature reported that nothing had
 * happened.
 *
 * Measured, before this was relative: subtracting half of a 0.001-unit square —
 * an area of 5e-7 — came back as a no-op, so the drafter was told the two regions
 * did not overlap. They did.
 *
 * ⚠ It was absolute because it was **matched to `boolean.ts`'s `SAME_VOLUME` so
 * that a region and a solid would agree about what "unchanged" means.** They
 * agreed, and both were wrong the same way; the solid path is worse, since a
 * 0.001-unit cube has a volume of 1e-9 and every boolean on it read as a no-op.
 * Consistency with a defect is not a justification, and the comment that argued it
 * is the kind this project keeps having to delete.
 *
 * Scaled by the TARGET's own area, which is the only quantity in the operation
 * that is guaranteed non-zero — zero-area operands are refused earlier.
 *
 * ⚠ **What the tests pin, and what they do not.** A mutant setting this to `1e-1`
 * dies; one setting it to `1e-3` survives. So the suite establishes that the
 * comparison is RELATIVE and that the factor is well below a tenth — it does not
 * establish `1e-9` over `1e-3`. That figure is a judgement, not a measurement:
 * `1e-9` is aimed at floating-point noise, and any removal a drafter could have
 * intended is orders of magnitude above it. Stated rather than implied, because a
 * constant with a confident-looking comment and no test behind it is how the
 * absolute version survived in the first place.
 */
const SAME_AREA_RELATIVE = 1e-9;

/**
 * ⚠⚠ **ONE origin and ONE tolerance for the whole operation, computed from every
 * operand together.**
 *
 * Localising each operand to its own bounding box would move them relative to
 * each other, and two regions that overlap would come back as two that do not —
 * a plausible answer to a question nobody asked. Measured consequences of not
 * localising at all are in `regionArea.ts`: a union of two squares a kilometre
 * from the origin returns ZERO area, silently.
 */
function frame(sets: readonly RegionLoops[]): { origin: { x: number; y: number }; tol: number } {
  const origin = originFor(...sets);
  let tol = Infinity;
  for (const s of sets) tol = Math.min(tol, toleranceFor(s));
  return { origin, tol: Number.isFinite(tol) && tol > 0 ? tol : 1e-9 };
}

/**
 * Union one area into an accumulated list, merging whatever it touches.
 *
 * ⚠ A new shape can bridge two areas that were previously disjoint, so this
 * cannot simply append: each accumulated area that merges is absorbed, and only
 * those that stay separate are kept. Appending would leave two overlapping
 * regions where the drafter asked for one.
 */
function absorb(
  acc: readonly Area[],
  next: Area,
  tol: Tolerance,
): { ok: true; value: Area[] } | { ok: false; refusal: { key: string } } {
  let merged = next;
  const separate: Area[] = [];
  for (const a of acc) {
    const r = areaBoolean(a, merged, "union", tol);
    // ⚠ The refusal is CARRIED rather than flattened to null. Returning null
    // here is what made the caller invent `"union"` as a reason.
    if (!r.ok) return { ok: false, refusal: r.refusal as { key: string } };
    if (r.value.length === 1) merged = r.value[0]!;
    else separate.push(a);
  }
  return { ok: true, value: [...separate, merged] };
}

export function evaluateRegionBoolean(
  op: AreaOp,
  operands: readonly RegionLoops[],
  /** How many LEADING operands form the body being cut into. SUBTRACT only. */
  targets = 1,
): RegionOutcome {
  if (operands.length < 2) return { ok: false, refusal: { key: "regionBoolean.refuse.needsTwo" } };

  const { origin, tol: modelling } = frame(operands);
  const t = tolerance(modelling, modelling * 1e6);
  if (!t.ok) {
    return { ok: false, refusal: { key: "regionBoolean.refuse.kernel", reason: t.refusal.key } };
  }

  const areas: Area[] = [];
  for (const loops of operands) {
    // ⚠⚠ Wound to the kernel's convention here — outer counter-clockwise, holes
    // clockwise — because Draft's entity promises neither and a region drawn
    // CLOCKWISE was otherwise refused wherever the operands genuinely crossed.
    // See `orientedForKernel` for the swept measurement and why this normalises
    // rather than refusing.
    const a = toKernelArea(orientedForKernel(loops), modelling, origin);
    if (!a) return { ok: false, refusal: { key: "regionBoolean.refuse.notAnArea" } };
    areas.push(a);
  }

  /**
   * ⚠⚠ **Carries the KERNEL'S refusal key, not the operation's name.**
   *
   * This took the string `"union"` until 2026-09-04, so a drafter whose region
   * had one hair-thin edge was told *"the areas could not be combined, check
   * that each boundary does not cross itself"* — advice about a defect they did
   * not have, while the kernel's actual reason was discarded at this line.
   *
   * ⚠ The wrapper was written to give Draft a sentence of its own. It did, and
   * threw away the only information that could have chosen WHICH sentence.
   */
  /**
   * ⚠ A TABLE rather than a chain, because `regionRefusalCoverage.test.ts`
   * requires a decision per kernel key and a chain of ternaries hides which
   * ones have been read. Anything absent falls to the kernel sentence, which
   * carries the raw reason rather than inventing advice.
   */
  const OWN: Record<string, RegionRefusal["key"]> = {
    "geometry.refuse.areaFeatureBelowTolerance": "regionBoolean.refuse.tooFine",
    "geometry.refuse.areaLoopSelfIntersects": "regionBoolean.refuse.operandCrosses",
    "geometry.refuse.areaCoordinateNotFinite": "regionBoolean.refuse.operandNotFinite",
    "geometry.refuse.areaLoopTooLargeToMeasure": "regionBoolean.refuse.operandTooLarge",
  };
  const fail = (r: { key: string }): RegionOutcome => {
    const own = OWN[r.key];
    return own
      ? { ok: false, refusal: { key: own } as RegionRefusal }
      : { ok: false, refusal: { key: "regionBoolean.refuse.kernel", reason: r.key } };
  };

  let result: Area[];
  if (op === "union") {
    let acc: Area[] = [areas[0]!];
    for (const next of areas.slice(1)) {
      const merged = absorb(acc, next, t.value);
      if (!merged.ok) return fail(merged.refusal);
      acc = merged.value;
    }
    result = acc;
  } else if (op === "intersect") {
    // ⚠ Folded, and the intermediate may already be several areas — two shapes
    // can meet in two places. Every piece is intersected with the next operand
    // and the surviving pieces collected.
    let acc: Area[] = [areas[0]!];
    for (const next of areas.slice(1)) {
      const out: Area[] = [];
      for (const a of acc) {
        const r = areaBoolean(a, next, "intersect", t.value);
        if (!r.ok) return fail(r.refusal as { key: string });
        out.push(...r.value);
      }
      acc = out;
      if (!acc.length) break; // nothing left to intersect with
    }
    result = acc;
  } else {
    // ⚠ SUBTRACT: the leading `targets` operands are unioned into the body being
    // cut, then each tool removes from every surviving piece. §16.12 prompts for
    // both sides plural for the same reason, and a cut can split one area in two.
    let acc: Area[] = [areas[0]!];
    for (const next of areas.slice(1, targets)) {
      const merged = absorb(acc, next, t.value);
      if (!merged.ok) return fail(merged.refusal);
      acc = merged.value;
    }
    for (const tool of areas.slice(targets)) {
      const out: Area[] = [];
      for (const a of acc) {
        const r = areaBoolean(a, tool, "subtract", t.value);
        if (!r.ok) return fail(r.refusal as { key: string });
        out.push(...r.value);
      }
      acc = out;
      if (!acc.length) break;
    }
    result = acc;
  }

  const regions = result.map((a) => fromKernelArea(a, origin)).filter((l) => l.length > 0);

  /**
   * ⚠⚠ Measured on the loops the caller GAVE, not on the kernel's areas — the
   * question is whether the drafter's drawing would change, and `operands[0]` is
   * that drawing. `exactLoopArea` includes the arcs, so a circle drawn as two
   * bulged semicircles is not read as a zero-area polygon and mistaken for a
   * no-op.
   */
  const targetArea = regionNetArea(operands[0]!);
  const resultArea = regions.reduce((sum, loops) => sum + regionNetArea(loops), 0);
  if (untouched(op, targetArea, resultArea)) return { ok: true, noop: true };

  return { ok: true, regions };
}
