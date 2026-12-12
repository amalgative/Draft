import type { Point } from "../engine/geometry/vec";

/**
 * The point Ortho and Polar measure FROM (spec.md §2.4, §6.11).
 *
 * ⚠ **Ortho and Polar did nothing at all during a grip edit**, and this function
 * exists because that was a one-line decision buried in a React component where
 * no test could reach it. Both constraints are RELATIVE: Ortho locks the cursor
 * to the axes through a base, Polar to increments of angle from it. The only base
 * the pane offered was the one an active COMMAND is measuring from — and a grip
 * drag has no active command, so the base was null, the pipeline had nothing to
 * constrain against, and Ortho looked broken because it was inert. Reported in
 * use.
 *
 * ⚠ **The hot grip WINS over a command's base**, though in practice they never
 * both exist: grips are only live when no command is running (§6.11), and a
 * command's own prompt is what supplies a base otherwise. It is written in that
 * order anyway, because if the two ever DID coexist the grip is the thing the
 * drafter has hold of.
 */
export function constraintBase(
  /** Where the hot grip was when it went hot, if a grip is being edited. */
  gripBase: Point | null | undefined,
  /** The point an active command is measuring from, if one is (§4.3). */
  pendingBase: Point | null,
): Point | null {
  return gripBase ?? pendingBase;
}
