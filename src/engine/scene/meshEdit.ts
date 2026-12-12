import type { SolidEntity } from "./entity";
import { featureEdges, type Point3 } from "./solid";
import type { Point } from "../geometry/vec";
import type { SolidTopology } from "../render3d/subobject";

/**
 * Editing a solid as a MESH — what every subobject edit is (spec.md §16.13,
 * §16.9).
 *
 * §16.13's subobject paragraph ends with the sentence this module exists for:
 * "Every one of these severs the parametric history for that solid (§16.9)."
 * §16.9 says why — "there is no way to re-derive a hand-moved vertex from a
 * box's length" — and what a body becomes when it happens.
 *
 * **A severed body is a boolean with NO OPERANDS**, which is not a new primitive
 * kind but the one §16.12's INTERFERE already invented for its clash snapshots:
 * a cached mesh, a cached plan, and an empty operand list that §3.10's graph
 * gives no edges, so nothing can ever dirty it. Reusing that shape means none of
 * §16.10's exhaustive switches learns about severing, and a severed body still
 * moves, turns, scales, mirrors, exports and saves exactly as a boolean result
 * does — because it IS one.
 *
 * **Severing BAKES the frame**, and that is the one decision worth arguing.
 * `rotation` is a plan bearing and `tilt` an orientation, both applied to
 * geometry generated from parameters — and a severed body has no parameters
 * left to generate. Keeping them would mean every edit had to be carried back
 * through the inverse of a quaternion to reach the stored vertices, for two
 * fields that no longer describe anything. Folded into the vertices they cost
 * nothing, and MOVE, ROTATE3D and MIRROR all still work on the result: they set
 * a tilt on a body whose own is the identity, which is where every solid starts.
 *
 * **The sources stay CONSUMED.** An extrusion's profile and a boolean's operands
 * are hidden because they are part of the body (§16.11); severing stops the body
 * FOLLOWING them, which is a different thing from handing them back. A plan
 * whose walls reappeared on top of the massing the moment a face was pushed
 * would be the more surprising of the two.
 */

/**
 * Does editing this body throw a definition away?
 *
 * Everything except a mesh that is already free-standing does: a box's history
 * is its length, width and height as much as an extrusion's is its profile
 * (§16.9 — "a primitive kind with parameters, OR an operation with inputs").
 * A body that has been severed once has nothing left to lose, so a second edit
 * asks nothing.
 */
export const hasHistory = (e: SolidEntity): boolean =>
  !(e.primitive.kind === "boolean" && e.primitive.operandIds.length === 0);

/**
 * The body rebuilt as a mesh, with some of its points moved.
 *
 * ONE function for severing and for editing, because they are one operation: a
 * sever with nothing selected moves no points, and an edit of an already-severed
 * body rebuilds a mesh it already was. Two functions would be two places for
 * "what happens to the plan outline" to be got wrong.
 *
 * `targets` are indices into `topo.points`; `move` is applied to those and to
 * nothing else. Every polygon that USES a moved point follows it — which is the
 * whole of why a pushed face takes the sides of the box with it rather than
 * detaching and floating away, and why the topology welds in the first place.
 */
export function meshEdit(
  e: SolidEntity,
  topo: SolidTopology,
  targets: ReadonlySet<number>,
  move: (p: Point3) => Point3,
): SolidEntity {
  const moved = topo.points.map((p, i) => (targets.has(i) ? move(p) : p));
  return meshSolid(e, moved, topo.faces.flatMap((f) => f.polys));
}

/**
 * A free-standing MESH body — the shape `meshEdit` severs a body into — from
 * world points and polygons indexing them (outward winding), taking its
 * appearance, layer and base point from `e`.
 *
 * ⚠ Exported for §6.11's EXTRUDE FACE grip mode, which makes a new body from one
 * face of another: the same shape, built the same way, so it saves, moves,
 * booleans and draws as every severed body does. Not a kernel — a prism is its
 * face, its face moved, and a quad per boundary edge.
 */
export function meshSolid(
  e: SolidEntity,
  moved: readonly Point3[],
  polys: readonly (readonly number[])[],
): SolidEntity {
  const base: Point3 = { x: e.at.x, y: e.at.y, z: e.elevation ?? 0 };

  const verts: number[] = [];
  for (const p of moved) verts.push(p.x - base.x, p.y - base.y, p.z - base.z);

  // Fanned from each polygon's first corner, which is how `faces.ts` triangulates
  // for the shaded view — a face that is convex, as every one a primitive or a
  // kernel produces is.
  const tris: number[] = [];
  const world: Point3[][] = [];
  for (const poly of polys) {
    world.push(poly.map((i) => moved[i]));
    for (let i = 1; i + 1 < poly.length; i++) {
      tris.push(poly[0], poly[i], poly[i + 1]);
    }
  }

  return {
    ...e,
    // Baked: see the note above. Absent rather than zero for `tilt`, which is how
    // §16.13 stores "upright" everywhere else.
    rotation: 0,
    tilt: undefined,
    primitive: {
      kind: "boolean",
      // Never read: §3.10 gives an operand-less body no edges, so the recompute
      // pass never reaches it. Union is the one whose name is a lie about
      // nothing — it is what a single body already is.
      op: "union",
      operandIds: [],
      targets: 0,
      mesh: { verts, tris },
      plan: planOf(world, base),
    },
  };
}

/**
 * The plan outline of an edited body, in its own local frame.
 *
 * The SILHOUETTE from above plus its creases, which is exactly what `entity.ts`
 * already derives for a TILTED body and for the same reason: once geometry stops
 * being a primitive's parameter, the only place its plan outline exists is in
 * the faces. Segments rather than closed loops — a silhouette is a set of edges,
 * and joining them into rings would be inventing a topology to look tidy.
 */
function planOf(faces: readonly Point3[][], base: Point3): Point[][] {
  return featureEdges(faces, { x: 0, y: 0, z: 1 }).map((edge) =>
    edge.map((p) => ({ x: p.x - base.x, y: p.y - base.y })),
  );
}
