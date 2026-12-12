/**
 * ⛔⛔ **A polyline's WIDTH as Draft's polyline holds it — one rule for both
 * readers and both record forms** (fix/093).
 *
 * Draft's `PolylineEntity.width` is ONE constant world-space width. The formats
 * carry three things:
 *
 * | record | constant width | per-vertex widths |
 * |---|---|---|
 * | DXF `LWPOLYLINE` | group 43 | 40 / 41 after each vertex — *"43 is not used if variable width (40 and/or 41) is set"* |
 * | DXF `POLYLINE` | — | 40 / 41 on each VERTEX; the header's 40 / 41 are the DEFAULT a vertex without its own takes |
 * | DWG §20.4.85 `LWPOLYLINE` | `constWidth` (flag 4) | `widths` (flag 32) |
 * | DWG §20.4.16 2D `POLYLINE` | — | each VERTEX's start / end, the header's start / end as the default |
 *
 * So: per-vertex widths, where any is set, decide; every segment's start and
 * end width equal ONE value is a constant width, held exactly; anything else
 * TAPERS, which Draft cannot hold — the polyline comes in at no width (a
 * hairline along its centre line) and is counted `varying`, so the reader can
 * say so. Only the segments that exist count: an open polyline's last vertex
 * starts none, and its widths are not looked at.
 *
 * ⚠ Until fix/093 the DXF reader read neither 43 nor 40/41, and both readers
 * dropped per-vertex widths silently — a wide polyline from DXF arrived as a
 * hairline, where the same drawing's DWG kept its constant width.
 */
export interface VertexWidths {
  /** The vertex's own start width, or `undefined` where the record states none. */
  start?: number;
  /** The vertex's own end width, or `undefined` where the record states none. */
  end?: number;
}

export function polylineWidthOf(
  /** The record's constant width — LWPOLYLINE 43 or §20.4.85's; 0 where none. */
  constant: number,
  vertices: readonly VertexWidths[],
  closed: boolean,
  /** POLYLINE's header 40 / 41: what a vertex without its own widths takes. */
  defaults: { start: number; end: number } = { start: 0, end: 0 },
): { width?: number; varying: boolean } {
  const segments = closed ? vertices : vertices.slice(0, -1);
  const widths = segments.flatMap((v) => [v.start ?? defaults.start, v.end ?? defaults.end]);
  if (widths.every((w) => w === 0)) return constant > 0 ? { width: constant, varying: false } : { varying: false };
  const first = widths[0]!;
  if (widths.every((w) => w === first)) return { width: first, varying: false };
  return { varying: true };
}
