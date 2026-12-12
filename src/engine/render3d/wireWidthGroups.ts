import { lineweightToPixels } from "../scene/linetype";
import type { Wireframe } from "./wireframe";

/**
 * §16.7's lineweight in the 3D pane, as DATA rather than as branches in the
 * renderer.
 *
 * ## ⛔⛔ WHY GROUPING, AND NOT A WIDER LINE
 *
 * WebGL ignores `gl.lineWidth` on every desktop driver that matters, so a
 * `LineSegments` edge is one pixel whatever LWT says. The fix is edges drawn as
 * screen-space quads — three.js's `LineSegments2` — and **`LineMaterial.linewidth`
 * is a single uniform.** One material cannot draw two weights.
 *
 * ⚠⚠ **That, not the bundle, is what actually made this hard**, and §16.7's own
 * note named the bundle. `LineSegments2` and `LineMaterial` ship inside the three
 * version already installed; nothing new is added to `package.json`. What the note
 * missed is that lineweight varies per ENTITY while the material has one width.
 *
 * ▶ So the drawing is split into one batch per distinct width. The alternative —
 * a per-vertex width attribute — means patching `LineMaterial`'s shader, which is
 * a fork of a library file that upgrades would silently undo.
 *
 * ⚠ The count is bounded and small: `STANDARD_LINEWEIGHTS` is a closed set of ~24,
 * a real drawing uses two or three, and **LWT off collapses every segment to one
 * pixel and therefore to ONE batch** — which is exactly the geometry the pane
 * built before this existed.
 */
export interface WireWidthGroup {
  /**
   * Width in SCREEN PIXELS, already through `lineweightToPixels`.
   *
   * ⚠ Screen space, not world space, by §7.3's rule — a 0.5 mm lineweight keeps
   * its apparent thickness at every zoom. Conflating it with a polyline's global
   * width, which IS world-space, is the classic lineweight bug.
   */
  widthPx: number;
  /** Flat XYZ triples, two vertices per segment — `LineSegmentsGeometry`'s layout. */
  positions: Float32Array;
  /** Flat RGB triples, parallel to `positions`. */
  colors: Float32Array;
  segmentCount: number;
}

/**
 * Split a wireframe into one batch per screen width.
 *
 * ⚠⚠ **Keyed on the PIXEL width, not the millimetre one.** Every weight at or
 * below the hairline floor — 0.00 mm, 0.05 mm, and everything else under about a
 * quarter of a millimetre — converts to the same single pixel, and batching those
 * separately would be several draw calls that produce identical output. It also
 * makes the LWT-off case fall out rather than needing its own branch: every
 * segment converts to 1, so there is one batch.
 *
 * Ascending width, so the result is stable to assert against and the heaviest
 * lines draw last.
 */
export function groupByWidth(
  wire: Wireframe,
  showLineweights: boolean,
): WireWidthGroup[] {
  if (wire.segmentCount === 0) return [];

  // ⚠ A segment with no recorded width is hairline, not zero-width: `widths` is
  // absent entirely for callers that never passed `widthOf`.
  const widths = wire.widths;
  const counts = new Map<number, number>();
  const pxOf = (i: number): number =>
    lineweightToPixels(i < widths.length ? widths[i] : 0, showLineweights);

  for (let i = 0; i < wire.segmentCount; i++) {
    const px = pxOf(i);
    counts.set(px, (counts.get(px) ?? 0) + 1);
  }

  const order = [...counts.keys()].sort((a, b) => a - b);
  const out: WireWidthGroup[] = [];
  const cursors = new Map<number, number>();

  for (const px of order) {
    const n = counts.get(px)!;
    out.push({
      widthPx: px,
      positions: new Float32Array(n * 6),
      colors: new Float32Array(n * 6),
      segmentCount: n,
    });
    cursors.set(px, 0);
  }
  const byPx = new Map(out.map((g) => [g.widthPx, g]));

  for (let i = 0; i < wire.segmentCount; i++) {
    const px = pxOf(i);
    const g = byPx.get(px)!;
    const at = cursors.get(px)!;
    // ⚠ Copied rather than sliced per segment: `subarray` would keep the whole
    // source buffer alive behind every batch, and these are uploaded to the GPU
    // and then held for the life of the mesh.
    g.positions.set(wire.positions.subarray(i * 6, i * 6 + 6), at * 6);
    g.colors.set(wire.colors.subarray(i * 6, i * 6 + 6), at * 6);
    cursors.set(px, at + 1);
  }

  return out;
}
