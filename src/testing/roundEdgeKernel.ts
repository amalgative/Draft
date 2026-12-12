import { chamferMesh, tolerance } from "@amalgative/geometry-kernel";

/**
 * **Whether the INSTALLED geometry kernel chamfers a round edge** — asked of the kernel
 * itself, once, for the tests that need that ability or pin its absence.
 *
 * Draft is moving from its private kernel pin (`83a6704`), which refuses every rim of a
 * cylinder, cone or revolution as a gap, to the public kernel (`ea9a1c7`), which bevels
 * them. The branch that taught CHAMFERSOLID round edges merges BEFORE that switch, so its
 * suite runs against either: the round-edge assertions where the kernel can, the
 * old-kernel refusal assertions where it cannot (`runUnless`, which names the reason).
 * ⚠ After the switch `KERNEL_CHAMFERS_ROUND_EDGES` is always true, so the old-kernel
 * assertions are skipped everywhere — delete them, and this file's second reason, then.
 *
 * ⚠⚠ **Asked of the KERNEL, not through Draft.** `engine/scene/chamfer.ts` asks the same
 * question for its gap sentence (`kernelChamfersRoundEdges`); a test gated on Draft's own
 * answer would agree with any mistake in it. `chamfer.test.ts` checks the two agree.
 */
export const KERNEL_CHAMFERS_ROUND_EDGES: boolean = (() => {
  const tol = tolerance(1e-9, 1e-3);
  if (!tol.ok) throw new Error("roundEdgeKernel: the probe's tolerance was refused");
  return chamferMesh({ kind: "cylinder", radius: 2, height: 3 }, { base: "side", edges: ["-z"] }, 0.2, 0.3, tol.value).ok;
})();

/** `runUnless`'s reason for a round-edge assertion — null where the kernel can chamfer one. */
export const NEEDS_ROUND_EDGES: string | null = KERNEL_CHAMFERS_ROUND_EDGES
  ? null
  : "the installed kernel cannot chamfer round edges (83a6704); the public kernel ea9a1c7 can";

/** `runUnless`'s reason for an OLD-kernel refusal assertion — null where the kernel refuses round edges. */
export const NEEDS_FLAT_ONLY_KERNEL: string | null = KERNEL_CHAMFERS_ROUND_EDGES
  ? "the installed kernel chamfers round edges (ea9a1c7); this pins the refusal of the kernel pinned before it (83a6704)"
  : null;
