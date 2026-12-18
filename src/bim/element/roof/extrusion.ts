/**
 * §6.2's **roof by extrusion** — *"a profile swept along a line, for a barrel or a mono-pitch."*
 *
 * **NEW in Build, Phase 4.** The second of §6.2's two constructions, and the simpler one: where a
 * footprint roof has to *solve* for its hips and valleys, an extrusion roof is told its section
 * outright and swept.
 *
 * ⚠ **The two shapes this offers are the two §6.2 NAMES**, and no others. A general
 * profile editor is a bigger feature than §6.2 asks for and there is no clause specifying how a
 * profile would be authored — so offering `mono` and `barrel` is building what is written, while
 * an arbitrary-polyline editor would be building what is not.
 *
 * ⚠ **A barrel is FACETED and says so**, per §0.4: *"Build's geometry is planar-faceted;
 * curvature is approximated and says so."* B5 keeps the kernel polyhedral, so an arc is a
 * polyline and the only honest question is how many segments — not whether.
 */

import type { Point } from "../../../engine/viewport/camera";

/** §6.2's two named sections. */
export const EXTRUSION_PROFILES = ["mono", "barrel"] as const;

export type ExtrusionProfile = (typeof EXTRUSION_PROFILES)[number];

/**
 * How many facets a barrel's arc is drawn with.
 *
 * ⚠ **Sixteen, and it is a DECISION rather than a default.** §0.4 says curvature is approximated
 * and says so; what it does not say is how coarsely. Sixteen segments over a half-barrel puts the
 * chord error under 1% of the rise, which is below what a 1:50 section can show — and doubling it
 * doubles the facet count of every roof in the model for something nobody can see. ⚠ A drafter
 * who needs a true arc needs a kernel Build does not have (B5), not a bigger number here.
 */
export const BARREL_FACETS = 16;

/**
 * The section, as a closed polygon in the roof's own plane: **x across the span, y up.**
 *
 * The outer surface runs left to right; the inner surface comes back under it, offset by the
 * thickness along the surface's own normal.
 *
 * ⚠ **The thickness is PERPENDICULAR to the surface, not vertical.** A vertical offset is easier
 * and is wrong: it makes a 30° roof 15% thinner than it says it is, and the error grows with the
 * pitch. §14.3's quantities read this.
 */
export function extrusionSection(
  profile: ExtrusionProfile,
  span: number,
  rise: number,
  thickness: number,
): Point[] {
  if (!(span > 0) || !(thickness > 0)) return [];
  const outer = profile === "mono" ? monoOuter(span, rise) : barrelOuter(span, rise);
  if (outer.length < 2) return [];

  const inner: Point[] = [];
  for (let i = outer.length - 1; i >= 0; i--) {
    // The surface normal at this point, from the neighbouring segment(s).
    const prev = outer[Math.max(0, i - 1)];
    const next = outer[Math.min(outer.length - 1, i + 1)];
    const d = { x: next.x - prev.x, y: next.y - prev.y };
    const len = Math.hypot(d.x, d.y);
    if (!(len > 0)) continue;
    // Downward normal — into the building, which is where a roof's thickness goes.
    const n = { x: d.y / len, y: -d.x / len };
    inner.push({ x: outer[i].x + n.x * thickness, y: outer[i].y + n.y * thickness });
  }
  return [...outer, ...inner];
}

/** A single slope from one springing to the other. */
function monoOuter(span: number, rise: number): Point[] {
  return [
    { x: 0, y: 0 },
    { x: span, y: rise },
  ];
}

/**
 * A circular arc through both springings and the crown.
 *
 * ⚠ **Refuses to become a straight line silently.** A barrel with no rise is a flat roof, and
 * the arc's centre runs off to infinity — so it degenerates to the mono case rather than
 * producing coordinates nobody can use.
 */
function barrelOuter(span: number, rise: number): Point[] {
  if (!(rise > 1e-9)) return monoOuter(span, 0);
  // The circle through (0,0), (span/2, rise) and (span, 0).
  const half = span / 2;
  const radius = (half * half + rise * rise) / (2 * rise);
  const cy = rise - radius;
  const out: Point[] = [];
  const startAngle = Math.atan2(0 - cy, 0 - half);
  const endAngle = Math.atan2(0 - cy, span - half);
  for (let i = 0; i <= BARREL_FACETS; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / BARREL_FACETS;
    out.push({ x: half + radius * Math.cos(a), y: cy + radius * Math.sin(a) });
  }
  return out;
}
