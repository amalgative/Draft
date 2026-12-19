import type { PolyVertex } from "../scene/entity";

export type CornerOvercutMode = "dogbone" | "tbone";

export interface CornerOvercutOptions {
  readonly toolRadius: number;
  readonly mode: CornerOvercutMode;
  readonly minAngleDeg?: number;
  readonly maxAngleDeg?: number;
}

export interface CornerOvercutResult {
  readonly vertices: PolyVertex[];
  readonly overcutCount: number;
}

function signedArea(verts: readonly PolyVertex[]): number {
  let sum = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % verts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/**
 * Insert dogbone or T-bone CNC corner overcut reliefs on concave interior corners
 * so square tenons / slot-and-tab parts seat flush with a round endmill.
 */
export function applyCornerOvercuts(
  vertices: readonly PolyVertex[],
  closed: boolean,
  opts: CornerOvercutOptions,
): CornerOvercutResult {
  const r = opts.toolRadius;
  if (!closed || vertices.length < 4 || !Number.isFinite(r) || r <= 1e-6) {
    return { vertices: vertices.map((v) => ({ ...v })), overcutCount: 0 };
  }

  const minRad = ((opts.minAngleDeg ?? 55) * Math.PI) / 180;
  const maxRad = ((opts.maxAngleDeg ?? 130) * Math.PI) / 180;
  const area = signedArea(vertices);
  if (Math.abs(area) <= 1e-9) {
    return { vertices: vertices.map((v) => ({ ...v })), overcutCount: 0 };
  }
  const ccw = area > 0;
  const out: PolyVertex[] = [];
  let overcutCount = 0;

  for (let i = 0; i < vertices.length; i++) {
    const prev = vertices[(i - 1 + vertices.length) % vertices.length]!;
    const curr = vertices[i]!;
    const next = vertices[(i + 1) % vertices.length]!;

    // Vectors pointing away from the corner along incoming & outgoing edges
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < r * 1.2 || len2 < r * 1.2 || Math.abs(curr.bulge) > 1e-6 || Math.abs(prev.bulge) > 1e-6) {
      out.push({ ...curr });
      continue;
    }

    const u1x = v1x / len1;
    const u1y = v1y / len1;
    const u2x = v2x / len2;
    const u2y = v2y / len2;
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y));
    const angle = Math.acos(dot);

    // Interior pocket corner check (concave / reflex relative to outward winding)
    // Cross product of (curr - prev) x (next - curr)
    const cross = -u1x * u2y + u1y * u2x;
    const isInteriorPocketCorner = ccw ? cross < -1e-5 : cross > 1e-5;

    if (!isInteriorPocketCorner || angle < minRad || angle > maxRad) {
      out.push({ ...curr });
      continue;
    }

    const half = angle * 0.5;
    const sinHalf = Math.sin(half);
    if (sinHalf < 0.15) {
      out.push({ ...curr });
      continue;
    }

    if (opts.mode === "dogbone") {
      // Relief goes outward along the opposite of the interior bisector
      const bx = u1x + u2x;
      const by = u1y + u2y;
      const blen = Math.hypot(bx, by);
      if (blen <= 1e-6) {
        out.push({ ...curr });
        continue;
      }
      const depth = r / sinHalf - r;
      const ox = -bx / blen;
      const oy = -by / blen;
      const tipX = curr.x + ox * (depth + r * 0.45);
      const tipY = curr.y + oy * (depth + r * 0.45);
      out.push({ x: curr.x, y: curr.y, bulge: 0 });
      out.push({ x: tipX, y: tipY, bulge: 0 });
      out.push({ x: curr.x, y: curr.y, bulge: curr.bulge });
      overcutCount += 1;
    } else {
      // T-bone: overcut along the longer adjacent edge extension
      const useEdge1 = len1 >= len2;
      const tx = useEdge1 ? -u2x : -u1x;
      const ty = useEdge1 ? -u2y : -u1y;
      const notch = Math.min(r * 1.15, Math.min(len1, len2) * 0.35);
      const tipX = curr.x + tx * notch;
      const tipY = curr.y + ty * notch;
      out.push({ x: curr.x, y: curr.y, bulge: 0 });
      out.push({ x: tipX, y: tipY, bulge: 0 });
      out.push({ x: curr.x, y: curr.y, bulge: curr.bulge });
      overcutCount += 1;
    }
  }

  return { vertices: out, overcutCount };
}
