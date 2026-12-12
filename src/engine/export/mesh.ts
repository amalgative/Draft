import type { Drawing } from "../scene/drawing";
import { solidFacesOf, type SolidEntity } from "../scene/entity";
import { PRODUCT_NAME } from "../../product";
import type { Point3 } from "../scene/solid";
import { t } from "../../i18n/t";

/**
 * STL and OBJ export (spec.md §16.16).
 *
 * "Nearly free once solids are meshes, and they are what a user with a 3D
 * printer or a renderer actually asks for." Both formats are triangle soup or
 * close to it, so what little judgement there is goes into the losses — and
 * §13.2's rule applies here as it does to DXF: a loss is REPORTED, once, when it
 * happens.
 *
 * Text for both. Binary STL is smaller and neither faster to write nor easier to
 * check; a drafter who suspects a bad export can open an ASCII file and read it,
 * which is worth more than the bytes.
 */

export interface MeshExportReport {
  /** Bodies written. */
  solids: number;
  /** Triangles written, which is what a printer or renderer counts. */
  triangles: number;
  /** §13.2's lossy-degradation notes, one line each. */
  degraded: string[];
}

export interface MeshExport {
  text: string;
  report: MeshExportReport;
}

/**
 * How finely curves are tessellated for export.
 *
 * Finer than the 3D pane's working tolerance, and for the same reason FLATSHOT
 * is: a file is not a display. It leaves Draft and is measured, printed or
 * rendered somewhere else, where nobody can re-tessellate it — §16.9's promise
 * that a solid can be regenerated finer later ends at the export.
 */
const TOLERANCE = 0.005;

/** Every visible solid in model space, with its faces in world coordinates. */
/**
 * **Which solids a mesh export would write — the SELECTION, without the meshing.**
 *
 * ⚠⚠ Its own function so `hasMeshBodies` can answer "is there anything to
 * export?" **without tessellating the model**, and without a second copy of the
 * condition. A hand-written `type === "solid"` check beside this one is the
 * defect this file exists to avoid: the refusal and the writer would then be
 * answering slightly different questions about the same drawing.
 */
function meshableSolids(drawing: Drawing): SolidEntity[] {
  const out: SolidEntity[] = [];
  for (const e of drawing.modelSpace().all()) {
    if (e.type !== "solid" || !drawing.visible(e)) continue;
    out.push(e);
  }
  return out;
}

/**
 * Is there anything for STL or OBJ to write?
 *
 * ⚠ Cheap on purpose: it is asked BEFORE the save dialog, so a drafter with no
 * solids is told so without first being made to choose where to put nothing.
 */
export const hasMeshBodies = (drawing: Drawing): boolean => meshableSolids(drawing).length > 0;

function bodies(drawing: Drawing): { entity: SolidEntity; faces: Point3[][] }[] {
  return meshableSolids(drawing).map((entity) => ({
    entity,
    faces: solidFacesOf(entity, TOLERANCE),
  }));
}

/** The losses both formats share, so the two cannot report them differently. */
function sharedLosses(): string[] {
  return [
    // The same sentence DXF's 3DFACE export makes, for the same reason: what
    // leaves is six quads, not a box the receiving program can re-dimension.
    t("export.mesh.parametricLost"),
    // §8.1: storage is unit-agnostic and units are display only. Neither format
    // records one, so the numbers in the file are drawing units and the receiving
    // program will assume whatever it assumes.
    t("export.mesh.noUnits"),
  ];
}

/** Triangles of a face, fanned from its first corner. */
function* fan(face: readonly Point3[]): Generator<[Point3, Point3, Point3]> {
  for (let i = 1; i + 1 < face.length; i++) yield [face[0], face[i], face[i + 1]];
}

/** The unit normal of a triangle wound counter-clockwise seen from outside. */
/** ⚠ `tri`, not `t` — the translator is imported in this file now, and a
 *  parameter called `t` makes a `t(...)` call impossible to write inside it.
 *  `noShadowedT` caught this the moment the import landed; `svgImport.ts`
 *  bound `t` as a curve parameter for the same innocent reason. */
function normalOf(tri: readonly [Point3, Point3, Point3]): Point3 {
  const ux = tri[1].x - tri[0].x;
  const uy = tri[1].y - tri[0].y;
  const uz = tri[1].z - tri[0].z;
  const vx = tri[2].x - tri[0].x;
  const vy = tri[2].y - tri[0].y;
  const vz = tri[2].z - tri[0].z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

/** Enough digits that a millimetre part survives, without pages of noise. */
const num = (v: number): string => {
  const r = Number(v.toFixed(6));
  return Object.is(r, -0) ? "0" : String(r);
};

/**
 * ASCII STL (spec.md §16.16).
 *
 * One `solid` block for the whole drawing rather than one per body: STL has no
 * concept of separate objects, and readers that see several `solid` blocks in one
 * file disagree about what to do with them. A printer wants one mesh.
 *
 * **The facet normal is written even though it is redundant.** The format
 * requires it, and most readers ignore it in favour of the winding — but a reader
 * that trusts it and finds zeroes shades the model inside out, and the normal is
 * free here because `solidFaces` guarantees the winding it comes from.
 */
/**
 * ⛔⛔ **THE DEFAULT IS THE DRAWING'S OWN NAME, and that is a fix rather than a
 * convenience.** It used to be the literal `"amalgative"`, so a caller who
 * omitted the argument silently produced a file naming the PRODUCT instead of
 * the drawing — and one did: Save As called `exportStl(drawing)` while `STLOUT`
 * called `exportStl(drawing, drawing.name)`, **the same act writing different
 * bytes**, under a comment promising the two routes could not drift.
 *
 * ⚠⚠ Making the default correct removes the class, not the instance: forgetting
 * the argument is now HARMLESS, so no future route can reintroduce it. The
 * fallback survives for a drawing with no name, where `solid ` would be
 * malformed.
 */
export function exportStl(drawing: Drawing, name = drawing.name || "amalgative"): MeshExport {
  const parts = bodies(drawing);
  const lines: string[] = [`solid ${name}`];
  let triangles = 0;

  for (const { faces } of parts) {
    for (const face of faces) {
      for (const tri of fan(face)) {
        const n = normalOf(tri);
        lines.push(`  facet normal ${num(n.x)} ${num(n.y)} ${num(n.z)}`, "    outer loop");
        for (const v of tri) lines.push(`      vertex ${num(v.x)} ${num(v.y)} ${num(v.z)}`);
        lines.push("    endloop", "  endfacet");
        triangles++;
      }
    }
  }
  lines.push(`endsolid ${name}`, "");

  return {
    text: lines.join("\n"),
    report: { solids: parts.length, triangles, degraded: parts.length ? sharedLosses() : [] },
  };
}

/**
 * Wavefront OBJ (spec.md §16.16).
 *
 * **Vertices are WELDED and faces keep their own shape**, which is where OBJ
 * differs from STL and why it is worth having as well. STL is soup: every
 * triangle carries its own three vertices and nothing knows two faces meet. OBJ
 * indexes into a shared vertex list, so a renderer can tell a continuous surface
 * from a pile of triangles — and it takes polygons, so a box leaves as six quads
 * rather than twelve triangles.
 *
 * ⚠ **Welded on the WRITTEN coordinate, and this comment used to claim exact
 * equality.** It does not weld on the bits: the key is the same `num()` text the
 * file carries, so two corners closer together than the written precision become
 * one vertex. **That is not a tolerance smuggled in, it is the only defensible
 * rule** — the file cannot express the difference between them, so a reader that
 * parsed two vertices there would be inventing a distinction the bytes do not
 * make, and welding on the bits would emit two `v` lines with identical numbers
 * and faces that a renderer sees as a crack.
 *
 * The old note argued that "a tolerance would silently join two vertices a thin
 * wall keeps apart", and the real answer to that is the same sentence read one
 * step further: a wall thinner than the written precision is not in the file at
 * all, whatever this map does. **`num()`'s six decimals ARE the export's
 * resolution**, and that is the number to change if a body ever needs finer.
 */
/** ⚠ Same default as `exportStl`, for the reason recorded there. */
export function exportObj(drawing: Drawing, name = drawing.name || "amalgative"): MeshExport {
  const parts = bodies(drawing);
  const lines: string[] = [`# ${name} — exported from ${PRODUCT_NAME}`];
  const index = new Map<string, number>();
  const verts: string[] = [];
  const faceLines: string[] = [];
  let triangles = 0;

  const vertexAt = (p: Point3): number => {
    const key = `${num(p.x)} ${num(p.y)} ${num(p.z)}`;
    const found = index.get(key);
    if (found !== undefined) return found;
    // OBJ indices are ONE-based, and a zero would silently address the last
    // vertex in readers that wrap negatives.
    const id = verts.length + 1;
    verts.push(`v ${key}`);
    index.set(key, id);
    return id;
  };

  for (const { entity, faces } of parts) {
    // One group per body, named by its handle, so a reader can tell them apart
    // and a drafter can find the one they meant.
    faceLines.push(`o solid-${entity.id}`);
    for (const face of faces) {
      if (face.length < 3) continue;
      faceLines.push(`f ${face.map(vertexAt).join(" ")}`);
      triangles += face.length - 2;
    }
  }

  lines.push(...verts, ...faceLines, "");
  return {
    text: lines.join("\n"),
    report: { solids: parts.length, triangles, degraded: parts.length ? sharedLosses() : [] },
  };
}
