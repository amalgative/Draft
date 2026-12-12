import type { Point } from "../geometry/vec";
import type { Point3 } from "../geometry/plane";
import type { Bounds } from "../viewport/camera";
import { applyTilt, type Quaternion } from "./solid";

/**
 * ⚠⚠ **A SURFACE IS NOT A LESSER SOLID; IT IS A DIFFERENT THING.**
 *
 * It was ruled on 2026-09-07 that Draft carries BOTH — a solid's faces keep the
 * exact surfaces they lie on, **and** a standalone surface kind exists. The
 * reason is the one the geometry kernel states about `SHELL_BASED_SURFACE_MODEL`:
 *
 * > *"An open shell is not a lesser solid; it is a different thing. It has no
 * > inside, so it has no volume, and it is not watertight by definition — asking
 * > either question of it gets a meaningless answer rather than a bad one."*
 *
 * ⚠ **So this is the option where nothing has to pretend to be something it is
 * not.** A sheet body imported from STEP is not a solid with a defect; it is a
 * surface, and every question that assumes an inside must REFUSE rather than
 * answer zero. `surfaceVolume` does not exist on purpose — see `refusesVolume`.
 */

/**
 * One face: the surface it lies on, and what stands in for it on screen.
 *
 * ⚠ Every field is something Draft cannot recompute from the others, which is
 * the test for whether it belongs here at all.
 */
export interface SurfaceFace {
  /** The entity id in the source file, so a report traces back to a line. */
  readonly faceId: number;
  /**
   * The exact surface, verbatim from the file, held OPAQUELY.
   *
   * ⚠⚠ **Draft must not re-derive it.** A cylinder reconstructed from its own
   * triangles is a worse answer to a question the file already answered, and the
   * whole point of carrying this is that the mesh is an approximation and this
   * is not. It is plain JSON — placements and numbers — so it persists as-is.
   */
  readonly surface: unknown;
  /** Triangles standing in for the surface, already trimmed to the face. */
  readonly mesh: { readonly verts: number[]; readonly tris: number[] };
  /**
   * The trimming rings, in world space.
   *
   * ⚠⚠ **NOT RECOVERABLE FROM `mesh`, and this note is here because this is
   * where a refactor would drop it.** A triangulation of a face with a hole does
   * not say which of its boundary edges is the hole; the rings do.
   *
   * ⚠ Measured on `nist-ftc-06-inch.stp`: **144 faces carry 221 rings — 77 of
   * them inner.** A shape assuming one ring per face loses every hole in the
   * part, and loses them SILENTLY, because a face with only its outer ring is a
   * perfectly good face.
   */
  readonly rings: readonly (readonly Point3[])[];
  /** The largest distance found between the surface and its triangles. */
  readonly worstDeviation: number;
  /**
   * Over tolerance, and refining will not help — the BOUNDARY is too coarse.
   *
   * ⚠ Two causes share the symptom and want opposite advice: a drafter told
   * "increase quality" on a boundary-limited face gets a slower import and the
   * same picture.
   */
  readonly boundaryLimited: boolean;
}

/** The fields a standalone surface entity adds. */
export interface SurfaceEntityFields {
  readonly type: "surface";
  /**
   * Placement, as a solid's: the faces are LOCAL to this frame, and the world
   * point of a local one is `(at, elevation) + tilt·R(rotation)·p` — see
   * `surfaceWorldLoops`, which is the only place that composition is written.
   */
  at: Point;
  /** Rotation about the local Z axis, radians CCW — the plan bearing. */
  rotation: number;
  /**
   * The surface's orientation in space, about its own base point — a solid's
   * `tilt` exactly (spec.md §16.13), applied AFTER `rotation`.
   *
   * **ABSENT MEANS UPRIGHT**, and is stored sparsely for the solid's reason: a
   * drawing of upright surfaces — every file written before this field existed
   * — carries no field at all, so nothing about it changes.
   *
   * ⚠⚠ The ruling, 2026-10-06 (chosen from options): **surfaces get a
   * tilt.** Before it a surface kept only a position and a bearing, so a turn
   * about a tilted axis had nowhere to be stored — ROTATE on a tilted UCS sent
   * it through the planar re-framing, which turned its plan outline by some
   * in-plane angle and wrote a `normal` nothing read.
   */
  tilt?: Quaternion;
  faces: SurfaceFace[];
  /** Where it came from, for a report that has to name the file. */
  file: string;
  name: string;
}

/**
 * ⚠⚠ **A SURFACE HAS NO VOLUME, AND ANYTHING ASKING MUST REFUSE.**
 *
 * Not return zero. Zero is an answer, and it is the answer for an empty solid —
 * so a caller that took it would treat a sheet body as a degenerate solid rather
 * than as a different kind of object. **The refusal is the whole reason the ruling
 * chose "both" over folding surfaces into `SolidEntity`.**
 *
 * ⚠ Stated as a predicate rather than a thrown error so a caller can ask before
 * committing to a measurement, which is what MASSPROP and the properties panel
 * need — they must say "not applicable", not fail.
 */
export const refusesVolume = (e: { type: string }): boolean => e.type === "surface";

/** Every ring of every face, in the surface's OWN frame. */
export function surfaceRings(faces: readonly SurfaceFace[]): readonly (readonly Point3[])[] {
  const out: (readonly Point3[])[] = [];
  for (const f of faces) for (const r of f.rings) out.push(r);
  return out;
}

/**
 * What places a surface in the world — the fields a solid places itself by.
 *
 * ⚠ `elevation` is the entity's own (§16.1), read here and NOWHERE else for a
 * surface. Before the tilt every reader took a face's stored Z as the world Z,
 * so a surface moved up by 3DMOVE — which writes `elevation`, as it does for
 * every entity — stayed where it was in the 3D pane and in DXF, and drew flat
 * at the new height in the wireframe. It is the base point's Z, exactly as a
 * solid's is, and the tilt turns the faces about it.
 */
export interface SurfacePlacement {
  readonly at: Point;
  readonly rotation: number;
  readonly elevation?: number;
  readonly tilt?: Quaternion;
}

/**
 * Local loops placed in the world: `(at, elevation) + tilt·R(rotation)·p`.
 *
 * ⚠⚠ **The ONE place a surface's frame is composed**, and it is a solid's
 * composition, reused rather than restated: the bearing and the base point
 * first, as `solidFaces` places a primitive, then `applyTilt` about the base
 * point, as `solidFacesOf` tilts one. Every reader of a surface — the plan,
 * picking, snapping, the 3D pane, DXF — goes through here, so a reader cannot
 * honour the tilt and forget the elevation, or the reverse.
 *
 * ⚠ Upright and on the ground it is the same arithmetic the plan outline
 * always did (`at.x + p.x·cos − p.y·sin`, and Z as stored), so a drawing that
 * never tilts a surface reads byte-identical numbers.
 */
export function surfaceWorldLoops(
  s: SurfacePlacement,
  loops: readonly (readonly Point3[])[],
): Point3[][] {
  const cos = Math.cos(s.rotation);
  const sin = Math.sin(s.rotation);
  const z0 = s.elevation ?? 0;
  const placed = loops.map((loop) =>
    loop.map((p) => ({
      x: s.at.x + p.x * cos - p.y * sin,
      y: s.at.y + p.x * sin + p.y * cos,
      z: z0 + p.z,
    })),
  );
  return applyTilt(placed, s.at, z0, s.tilt);
}

/** Every trimming ring, in the WORLD — what the 3D pane draws and picks. */
export const surfaceWorldRings = (
  s: SurfacePlacement & { readonly faces: readonly SurfaceFace[] },
): Point3[][] => surfaceWorldLoops(s, surfaceRings(s.faces));

/**
 * Every mesh triangle, in the WORLD and in its stored winding — what the 3D
 * pane shades and what DXF writes as 3DFACEs.
 */
export function surfaceWorldTriangles(
  s: SurfacePlacement & { readonly faces: readonly SurfaceFace[] },
): Point3[][] {
  const tris: Point3[][] = [];
  for (const f of s.faces) {
    const { verts, tris: idx } = f.mesh;
    const v = (i: number): Point3 => ({ x: verts[3 * i], y: verts[3 * i + 1], z: verts[3 * i + 2] });
    for (let i = 0; i + 2 < idx.length; i += 3) tris.push([v(idx[i]), v(idx[i + 1]), v(idx[i + 2])]);
  }
  return surfaceWorldLoops(s, tris);
}

/**
 * The plan outline: every trimming ring placed in the world and seen from
 * above.
 *
 * ⚠ From the RINGS rather than the mesh. A silhouette drawn from triangle edges
 * would show the tessellation's own seams, which are not edges of the part —
 * and would show a hole's boundary and its outer boundary identically.
 *
 * ⚠ A TILTED surface's plan is its rings projected, which is what an upright
 * one's always was: the rings are the boundary at any orientation, and unlike
 * a solid's there is no silhouette to derive because a sheet has no sides.
 */
export function surfacePlan(
  s: SurfacePlacement & { readonly faces: readonly SurfaceFace[] },
): Point[][] {
  return surfaceWorldRings(s).map((ring) => ring.map((p) => ({ x: p.x, y: p.y })));
}

/** Bounds of the plan outline, or null when there is nothing to bound. */
export function surfaceBounds(
  s: SurfacePlacement & { readonly faces: readonly SurfaceFace[] },
): Bounds | null {
  let out: Bounds | null = null;
  for (const ring of surfacePlan(s)) {
    for (const p of ring) {
      out =
        out === null
          ? { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }
          : {
              minX: Math.min(out.minX, p.x),
              minY: Math.min(out.minY, p.y),
              maxX: Math.max(out.maxX, p.x),
              maxY: Math.max(out.maxY, p.y),
            };
    }
  }
  return out;
}

/**
 * How far a point is from the nearest ring segment, for picking.
 *
 * ⚠ To the SEGMENT and not the infinite line, and to the RINGS and not the
 * triangles: a drafter picks the edge they can see, and the tessellation's
 * interior seams are not edges of the part.
 */
export function surfaceDistance(
  p: Point,
  s: SurfacePlacement & { readonly faces: readonly SurfaceFace[] },
): number {
  let best = Infinity;
  for (const ring of surfacePlan(s)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
      best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
    }
  }
  return best;
}
