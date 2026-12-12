import { flatten, solidFacesOf, type Entity } from "../scene/entity";
import { surfaceWorldTriangles } from "../scene/surface";
import type { Point3 } from "../scene/solid";
import { rgbOf, type Bounds3, type CompositeParts } from "./wireframe";
import type { ColouredParts } from "./partColours";

/**
 * Reducing the drawing to shaded TRIANGLES (spec.md §16.7, plan.md Phase 4.2's
 * shading half).
 *
 * The counterpart of `wireframe.ts`, and headless for the same reason: what a
 * shaded view contains — how many triangles, which way they face, what colour
 * they are — is a set of questions with answers, and none of them should need a
 * WebGL context to ask. This module returns plain typed arrays; `View3D` adds a
 * renderer and the one fixed light.
 *
 * **Solids and surfaces are built SEPARATELY**, and that is not an
 * implementation detail. §16.8 says a thickened entity is a surface with no
 * volume that shades with both sides visible, while a solid is a closed body
 * whose faces are wound outward (§16.7) and whose back faces may therefore be
 * culled. A closed polyline with thickness looks like a box in a shaded view and
 * is not one; keeping them in one bucket would be the renderer quietly agreeing
 * that they are the same thing.
 */

export interface FaceMesh {
  /** Flat XYZ triples, three vertices per triangle. */
  positions: Float32Array;
  /** Flat XYZ normals, parallel to `positions`. FLAT-shaded: one per face. */
  normals: Float32Array;
  /** Flat RGB triples, 0–1, parallel to `positions`. */
  colors: Float32Array;
  triangleCount: number;
  bounds: Bounds3 | null;
}

export interface FaceMeshes {
  /** Closed bodies. Outward-wound, so back faces may be culled. */
  solids: FaceMesh;
  /** §16.8's thickened surfaces. No volume, both sides visible. */
  surfaces: FaceMesh;
}

export interface FaceOptions {
  /** World-space tessellation tolerance for curves, as the canvas uses. */
  tolerance: number;
  /** Resolved colour per entity — ByLayer is the caller's problem, not ours. */
  colorOf: (e: Entity) => string;
  /**
   * ⚠ How a COMPOSITE expands — see `Drawing.parts3d`, and `worldPathsOf` for
   * the same argument on the wireframe side. Absent means composites shade
   * nothing, which is what this did before.
   */
  parts?: CompositeParts;
  /**
   * ⛔ A composite whose parts carry their OWN colours — a block reference, see
   * `blockPartColours`. Asked before `parts`; `null` falls through to it.
   */
  colouredParts?: ColouredParts;
}

/**
 * Does this entity contribute FACES, as opposed to only edges?
 *
 * Exported because the styles below Wireframe need it: a shaded view suppresses
 * the edges of things that have faces, but a LINE has no faces and must keep
 * drawing, or turning on shading would make a drawing's linework vanish.
 */
export const hasFaces = (e: Entity): boolean =>
  e.type === "solid" || e.type === "surface" || (e.thickness ?? 0) !== 0;

/**
 * The polygon normal by Newell's method, normalised.
 *
 * Not a cross product of the first three vertices: a torus's side quads are
 * genuinely NON-PLANAR, and three collinear-ish vertices on a finely tessellated
 * curve give a normal that is numerical noise. Newell's sums over the whole loop
 * and degrades gracefully instead.
 *
 * For a loop wound counter-clockwise seen from outside — which `solidFaces`
 * guarantees — this points OUT of the body.
 */
export function faceNormal(loop: readonly Point3[]): [number, number, number] {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const len = Math.hypot(nx, ny, nz);
  // A degenerate face has no direction to point in. +Z is arbitrary but finite;
  // NaN normals turn an entire mesh black in one draw call.
  if (!(len > 0)) return [0, 0, 1];
  return [nx / len, ny / len, nz / len];
}

/** Accumulates triangles into the flat arrays a `BufferGeometry` wants. */
class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private minX = Infinity;
  private minY = Infinity;
  private minZ = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;
  private maxZ = -Infinity;

  /** One face loop of three or more points, fanned from its first vertex. */
  face(loop: readonly Point3[], rgb: readonly [number, number, number]): void {
    if (loop.length < 3) return;
    const [nx, ny, nz] = faceNormal(loop);
    const [r, g, b] = rgb;
    for (let i = 1; i + 1 < loop.length; i++) {
      for (const q of [loop[0], loop[i], loop[i + 1]]) {
        this.pos.push(q.x, q.y, q.z);
        this.nrm.push(nx, ny, nz);
        this.col.push(r, g, b);
        if (q.x < this.minX) this.minX = q.x;
        if (q.x > this.maxX) this.maxX = q.x;
        if (q.y < this.minY) this.minY = q.y;
        if (q.y > this.maxY) this.maxY = q.y;
        if (q.z < this.minZ) this.minZ = q.z;
        if (q.z > this.maxZ) this.maxZ = q.z;
      }
    }
  }

  build(): FaceMesh {
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      colors: new Float32Array(this.col),
      triangleCount: this.pos.length / 9,
      bounds:
        this.pos.length === 0
          ? null
          : {
              minX: this.minX,
              minY: this.minY,
              minZ: this.minZ,
              maxX: this.maxX,
              maxY: this.maxY,
              maxZ: this.maxZ,
            },
    };
  }
}

/**
 * Build the shaded geometry for a set of entities.
 *
 * **This is what §16.7 was blocked on.** Every visual style below Wireframe needs
 * faces to occlude or shade, and until solids existed the 3D scene was line
 * segments — hidden-line removal with nothing to hide behind is not a reduced
 * feature, it is the wireframe.
 */
/**
 * ⛔ **A BLOCK REFERENCE'S parts shade in their OWN colours** when the caller
 * supplies `colouredParts` — the 2D pane's and the plot's §7.4 rule. The
 * parent-colour paragraph at the end of this note now describes ARRAYS only.
 * See `partColours.ts` for what it cost: 1,536 of 1,536 solid parts in the
 * library model shaded one flat grey.
 */
/**
 * ⚠⚠ **COMPOSITES SHADE, AND FOR AN HOUR THEY DID NOT WHILE THEIR EDGES DID.**
 *
 * This iterated raw entities exactly as `buildWireframe` did, so a thickened
 * line built 2 surface triangles alone and **0 inside a block reference**. When
 * `worldPathsOf` learned to expand composites and this had not, a block of
 * solids drew its EDGES in the 3D pane and showed no FACES.
 *
 * ⚠ **"It was wholly absent before, so edges-only is more than nothing" is true
 * and is not the test.** The test is whether a drafter can tell something is
 * wrong, and outlines with no surfaces look BROKEN in a way that nothing does
 * not. The two halves are one change.
 *
 * ⚠ The parent's COLOUR is carried into its parts, which is the rule
 * `entityRenderer.ts` states for the 2D pane: *"the items are not in the drawing
 * and have no layer of their own to resolve through"*. Resolving each part's own
 * appearance here would make one definition shade differently from the outline
 * drawn around it.
 */
export function buildFaces(entities: Iterable<Entity>, opts: FaceOptions): FaceMeshes {
  const solids = new MeshBuilder();
  const surfaces = new MeshBuilder();

  const emit = (e: Entity, rgb: [number, number, number], depth: number): void => {
    /**
     * ⚠ A reference can hold a reference, so this recurses — bounded, because
     * `flattenBlockRef` bounds its own depth and a cycle would otherwise shade
     * forever.
     */
    const coloured = depth < 8 ? opts.colouredParts?.(e) : null;
    if (coloured) {
      for (const { part, color } of coloured) emit(part, rgbOf(color), depth + 1);
      return;
    }
    const composite = depth < 8 ? opts.parts?.(e) : null;
    if (composite) {
      for (const part of composite) emit(part, rgb, depth + 1);
      return;
    }

    // Absent elevation means the WCS XY plane (spec.md §16.1).
    const z = e.elevation ?? 0;

    if (e.type === "solid") {
      for (const f of solidFacesOf(e, opts.tolerance)) {
        solids.face(f, rgb);
      }
      return;
    }

    /**
     * ⚠⚠ A SURFACE entity shaded NOTHING here, so a sheet body in a shaded view
     * was its trimming outline alone — the "outlines with no surfaces look
     * BROKEN" case the note above names, for the one entity whose whole content
     * is a skin. Its triangles in the world (tilt and elevation included), into
     * the SURFACE mesh: a sheet has no inside, so its back faces must not cull.
     */
    if (e.type === "surface") {
      for (const tri of surfaceWorldTriangles(e)) surfaces.face(tri, rgb);
      return;
    }

    // Thickness sweeps a planar entity along +Z into a SURFACE (spec.md §16.8).
    const th = e.thickness ?? 0;
    if (th === 0) return;
    const zTop = z + th;

    for (const path of flatten(e, opts.tolerance)) {
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i];
        const c = path[i + 1];
        // The wall panel between two consecutive vertices. No caps, ever: a
        // closed polyline with thickness is WALLS, and capping it would make it
        // the box §16.8 is explicit that it is not.
        surfaces.face(
          [
            { x: a.x, y: a.y, z },
            { x: c.x, y: c.y, z },
            { x: c.x, y: c.y, z: zTop },
            { x: a.x, y: a.y, z: zTop },
          ],
          rgb,
        );
      }
    }
  };

  for (const e of entities) emit(e, rgbOf(opts.colorOf(e)), 0);

  return { solids: solids.build(), surfaces: surfaces.build() };
}

/** The union of two extents, either of which may be absent. */
export function unionBounds3(a: Bounds3 | null, b: Bounds3 | null): Bounds3 | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    minZ: Math.min(a.minZ, b.minZ),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
    maxZ: Math.max(a.maxZ, b.maxZ),
  };
}
