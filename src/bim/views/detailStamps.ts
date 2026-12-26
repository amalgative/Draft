import { DEFAULT_APPEARANCE, type Entity, type EntityId } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";

export const DETAIL_STAMP_KINDS = ["breakline", "insulation", "sectionMark"] as const;
export type DetailStampKind = (typeof DETAIL_STAMP_KINDS)[number];

/**
 * Generate clean architectural detail drafting stamp entities (`breakline`,
 * `insulation` batt zigzag, or `sectionMark` directional cut flag) scaled by
 * the detail view ratio so stamps remain crisp on sheets and in detail views.
 */
export function buildDetailStampEntities(
  kind: DetailStampKind,
  origin: Point,
  length: number,
  scale: number,
  nextId: () => EntityId,
  layerId = "0",
): Entity[] {
  const s = Math.max(1, scale);
  const len = Math.max(s * 8, length);
  const amp = Math.max(s * 1.4, len * 0.08);
  const out: Entity[] = [];

  if (kind === "breakline") {
    const mid = origin.x + len * 0.5;
    const jog = Math.min(len * 0.12, amp * 1.1);
    out.push({
      id: nextId(),
      type: "polyline",
      layerId,
      ...DEFAULT_APPEARANCE,
      closed: false,
      vertices: [
        { x: origin.x, y: origin.y, bulge: 0 },
        { x: mid - jog, y: origin.y, bulge: 0 },
        { x: mid - jog * 0.35, y: origin.y + amp, bulge: 0 },
        { x: mid + jog * 0.35, y: origin.y - amp, bulge: 0 },
        { x: mid + jog, y: origin.y, bulge: 0 },
        { x: origin.x + len, y: origin.y, bulge: 0 },
      ],
    });
    return out;
  }

  if (kind === "insulation") {
    const pitch = Math.max(s * 2.2, amp * 1.35);
    const cycles = Math.max(4, Math.floor(len / pitch));
    const step = len / cycles;
    const verts: { x: number; y: number; bulge: number }[] = [];
    for (let i = 0; i <= cycles; i++) {
      const x = origin.x + i * step;
      const y = origin.y + (i % 2 === 0 ? -amp : amp);
      verts.push({ x, y, bulge: 0 });
    }
    out.push({
      id: nextId(),
      type: "polyline",
      layerId,
      ...DEFAULT_APPEARANCE,
      closed: false,
      vertices: verts,
    });
    return out;
  }

  // sectionMark: directional cut line + perpendicular flag + reference arrow
  const r = amp * 1.3;
  out.push({
    id: nextId(),
    type: "line",
    layerId,
    ...DEFAULT_APPEARANCE,
    a: { x: origin.x, y: origin.y },
    b: { x: origin.x + len, y: origin.y },
  });
  out.push({
    id: nextId(),
    type: "circle",
    layerId,
    ...DEFAULT_APPEARANCE,
    center: { x: origin.x - r, y: origin.y },
    radius: r,
  });
  out.push({
    id: nextId(),
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    closed: true,
    vertices: [
      { x: origin.x + len, y: origin.y, bulge: 0 },
      { x: origin.x + len - r * 0.7, y: origin.y + r * 0.9, bulge: 0 },
      { x: origin.x + len + r * 0.7, y: origin.y, bulge: 0 },
    ],
  });
  return out;
}
