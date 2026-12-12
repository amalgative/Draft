import type { CommandContext } from "./types";

/**
 * The world-space slack a COMMAND allows when it picks an entity at a point.
 *
 * ⚠ **This is not §3.1's pickbox**, and the difference is why it exists. The
 * pointer's pickbox is a screen-space radius the VIEW converts through the
 * current zoom — a command has no camera, so it cannot ask that question. What
 * it has is the drawing, and a fraction of the drawing's own extent is the
 * scale-free answer: forgiving on a site plan, tight on a detail, and identical
 * whatever the window happens to be showing.
 *
 * Lived as a private helper inside `divideCommands.ts` until §8.12's cell edit
 * needed the same number. It is here rather than copied because a second copy of
 * a rule is this project's most reliable source of drift — the two grip-point
 * lists had gone unchecked for as long as they had both existed.
 */
export function pickTolerance(ctx: CommandContext): number {
  const b = ctx.drawing.extents();
  // An EMPTY drawing has no extent to take a fraction of. A tenth of a unit is
  // small enough not to grab anything and large enough that the first pick in a
  // fresh drawing is not a coordinate-exact demand.
  if (!b) return 0.1;
  return Math.max(Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.005, 1e-6);
}
