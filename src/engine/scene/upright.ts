import type { SolidPrimitive } from "./solid";

/**
 * A solid built DOWNWARD, as the same body built upward and mirrored in its
 * base plane — for the kernel seam and for FILLET's radius limit.
 *
 * ⚠⚠ **Why a downward body exists, and why the kernel never sees one.** Every
 * height prompt takes a signed answer (§16.10 refuses only zero), so EXTRUDE
 * `-12`, BOX `… -12` and the rest build from the base plane DOWN: base at local
 * z 0, top at z = height < 0. The kernel builds only `height > 0`, and FILLET's
 * own limit read the negative height as "no size": EXTRUDE −12 then FILLET
 * told the drafter *"This solid has no size in at least one direction"* about a
 * 100 × 50 × 12 slab (pinned by fix/066-extrude-closed-loop).
 *
 * The mirror is EXACT for every kind here, and that is checked kind by kind
 * rather than assumed: each is a base outline at z 0 and a top at z = height
 * whose shape does not depend on the height's sign — a box, cylinder, cone and
 * pyramid's top ring is scaled about the same centre, a wedge's ridge stands
 * over the same local −X edge, an extrusion's top is slid by the same `slide`
 * and inset by `taperInset`, which reads `Math.abs(height)`. So the downward
 * body is its upright twin with z negated, point for point.
 *
 * ⚠ A mirror reverses orientation: whatever comes back from the kernel for the
 * upright twin must have z negated AND every triangle's winding reversed, or the
 * body is inside out (`mirroredMesh` in `fillet.ts`).
 */
export function uprightTwin(p: SolidPrimitive): { primitive: SolidPrimitive; mirrored: boolean } {
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "wedge":
    case "extrusion":
      return p.height < 0 ? { primitive: { ...p, height: -p.height }, mirrored: true } : { primitive: p, mirrored: false };
    default:
      return { primitive: p, mirrored: false };
  }
}
