import { applyTilt, type Point3 } from "../scene/solid";
import type { SolidEntity } from "../scene/entity";
import type { SnapKind, SnapSettings } from "./snap";

/**
 * What a SOLID offers to snap to, taken from its PARAMETERS (spec.md §16.6).
 *
 * §16.6's table says what each snap type returns on a solid — a vertex of an edge,
 * the midpoint of an edge along its true length, "the center of a circular edge",
 * its quadrants — and then states the rule that makes all of it hard:
 *
 *   "Snapping to a tessellated circular edge must return the true circle's point,
 *    not a facet vertex. The facets are a display artefact (§16.9); a snap that
 *    exposed them would put every dimension a fraction of a sagitta out and make
 *    the faceting a correctness problem instead of a visual one."
 *
 * A MESH cannot obey that: it has lost which of its vertices are corners and which
 * are the tessellation. §16.9's parameters have not — a cylinder knows its radius —
 * so this module reads the primitive rather than the geometry. That is the whole
 * idea, and it is why this is not a walk of `solidEdgesOf`.
 *
 * **What is offered, by primitive**, and every absence is a stated one:
 *
 * - **Cylinder, cone**: the rims — a CENTRE and four QUADRANTS per circle, at the
 *   true radius. A cone with no top radius has an APEX instead of a top rim, and
 *   that is a genuine vertex.
 * - **Sphere, torus**: their CENTRE, and nothing else. Neither has an edge —
 *   §16.9's three great circles on a sphere are indicative, exactly as a
 *   cylinder's four verticals are, and snapping to a line drawn to make a shape
 *   legible would be inventing geometry.
 * - **Box, wedge, pyramid**: nothing here, because their edges are straight and
 *   `snap3d` already takes their corners and edge midpoints from the mesh — where,
 *   for a body bounded by planes, every vertex IS a corner.
 * - **Extrusion**: answered elsewhere, and not from the parameters at all. Its
 *   curves are on the PROFILE §16.11 consumed but kept, so `snap3d` reaches for
 *   that instead — see `extrusionProfileCandidates` there. This module reads
 *   §16.9's numbers; that one reads the drawing.
 * - **Revolution, loft, sweep, boolean**: nothing, and each for its own reason
 *   rather than the one they used to share. §16.6 states them.
 *
 * ⚠ **A cylinder's four verticals are NOT edges.** §16.9 draws them so a curved
 * surface reads as round; they are chosen by the VIEW-independent convention that
 * put them at the quadrants, and a drafter snapping to one would be snapping to a
 * drawing aid. The rim quadrants below sit at the same places and are real.
 */

export interface SolidSnap {
  point: Point3;
  kind: SnapKind;
}

/** A circle in space: centre, radius, and the plane it lies in (upright, pre-tilt). */
interface Rim {
  centre: Point3;
  radius: number;
}

/**
 * The rims and vertices a solid's parameters name, in WORLD space.
 *
 * Tilt is applied at the end, through the same `applyTilt` every other accessor
 * uses, so a tipped cylinder's rim centre is where the tipped cylinder's rim is.
 */
export function solidSnapPoints(e: SolidEntity, want: SnapSettings): SolidSnap[] {
  const z = e.elevation ?? 0;
  const p = e.primitive;
  const rims: Rim[] = [];
  const vertices: Point3[] = [];
  const centres: Point3[] = [];

  switch (p.kind) {
    case "cylinder":
      rims.push(
        { centre: { x: e.at.x, y: e.at.y, z }, radius: p.radius },
        { centre: { x: e.at.x, y: e.at.y, z: z + p.height }, radius: p.radius },
      );
      break;

    case "cone": {
      rims.push({ centre: { x: e.at.x, y: e.at.y, z }, radius: p.radius });
      const top = { x: e.at.x, y: e.at.y, z: z + p.height };
      // A cone that comes to a POINT has an apex, which is a vertex; a frustum has
      // a second rim. The two are the same parameter read two ways, and offering an
      // apex-sized rim would put four quadrant markers on one point.
      if (p.topRadius > 0) rims.push({ centre: top, radius: p.topRadius });
      else vertices.push(top);
      break;
    }

    case "sphere":
      // No edges at all. The CENTRE is offered anyway, and that is a deliberate
      // extension of §16.6's table rather than a reading of it: the table says
      // Center means "the center of a circular edge", and a sphere has none — but
      // its centre is the one point of a sphere a drafter ever names, and §2.5's
      // rule is satisfied, because the marker sits exactly where the centre is.
      centres.push({ x: e.at.x, y: e.at.y, z });
      break;

    case "torus":
      // The same argument as the sphere, and the same absence of edges: a torus is
      // a smooth surface, so what is offered is the point it turns about.
      centres.push({ x: e.at.x, y: e.at.y, z });
      break;

    default:
      // Box, wedge and pyramid are bounded by planes and come from the mesh, where
      // every vertex is a corner. Everything else is recorded above.
      return [];
  }

  const out: SolidSnap[] = [];
  const push = (kind: SnapKind, point: Point3) => {
    if (want[kind]) out.push({ kind, point });
  };

  for (const rim of rims) {
    push("center", { ...rim.centre });
    // The four QUADRANTS, on the true circle. `quadrant` on a circular edge is
    // §16.6's own row, and these are the points a drafter dimensions a diameter
    // between — so they have to be at exactly the radius, not a facet short of it.
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      push("quadrant", {
        x: rim.centre.x + dx * rim.radius,
        y: rim.centre.y + dy * rim.radius,
        z: rim.centre.z,
      });
    }
  }
  for (const v of vertices) push("endpoint", { ...v });
  for (const c of centres) push("center", { ...c });

  if (!out.length) return out;
  // ⚠ Tilt LAST, through the accessor every other consumer uses, so a tipped body's
  // snaps are where its drawn edges are. Wrapped as one-point paths because
  // `applyTilt` speaks loops — the alternative is a second copy of the rotation,
  // which is the second-answer mistake this project keeps naming.
  const turned = applyTilt(out.map((s) => [s.point]), e.at, z, e.tilt);
  return out.map((s, i) => ({ kind: s.kind, point: turned[i][0] }));
}

/**
 * Is this solid one whose snaps come from its PARAMETERS rather than its mesh?
 *
 * The other half of the same decision, exported so `snap3d` asks one question
 * instead of listing primitive kinds a second time — the two lists would agree
 * until somebody added a primitive.
 */
export const hasAnalyticSnaps = (e: SolidEntity): boolean =>
  e.primitive.kind === "cylinder" ||
  e.primitive.kind === "cone" ||
  e.primitive.kind === "sphere" ||
  e.primitive.kind === "torus";
