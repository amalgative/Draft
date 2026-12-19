import { DwgBits } from "./convert/dwgBits";
import type { DwgBitWriter } from "./convert/dwgBitWriter";
import {
  dwgDataStreamEnd,
  readDwgCommonEntity,
  readDwgEntityHandles,
  type DwgCommonEntity,
  type DwgFormatArg,
} from "./convert/dwg";
import type { Point3 } from "../engine/scene/solid";

/**
 * §20.4.33's POLYFACE MESH — a 3D solid as a DWG can hold it without ACIS.
 *
 * ## ⛔⛔ WHY A MESH, AND NOT A 3DSOLID
 *
 * A DWG 3DSOLID is an ACIS model. From R2013 the model is not even in the
 * record: it is SAB in `AcDb:AcDsPrototype_1b`, keyed by the entity's handle
 * (`docs/formats/DWG_SOLIDS_SCOPE.md` §1). Writing one means writing that section's
 * container AND an ACIS body the reference application's modeller accepts —
 * and **nothing here can check the second half**: no reference application, no
 * third-party converter, no ACIS kernel, and Draft's own SAB reader agreeing
 * with a Draft SAB writer would be Draft agreeing with Draft. An ACIS body the
 * reader rejects is a solid that vanishes,
 * or a file that will not open; a mesh is a shape that arrives. So a Draft
 * solid goes out as the faces Draft draws, and the save SAYS it stopped being
 * a solid (`dwgExport.degraded.solidMesh`).
 *
 * ## The three records, and what they are held to
 *
 * | record | type | fields after §20.4.1 | handles after §20.4.2 |
 * |---|---|---|---|
 * | POLYLINE (PFACE) | `0x1D` | numverts `BS`, numfaces `BS`, R2004+ owned count `BL` | each VERTEX, then the SEQEND |
 * | VERTEX (PFACE) | `0x0D` | flags `EC`, point `3BD` | — |
 * | VERTEX (PFACE FACE) | `0x0E` | four indices `BS` | — |
 *
 * ⛔ **No DWG on this machine holds one** — 0 polyface meshes, polygon
 * meshes, MESHes or 3DFACEs in 37 drawings (the fixtures, the library model, the
 * corpus; counted 2026-10-02). What stands behind the layout instead:
 *
 * - **Reference R13 bytes for all three**, printed in the specification's
 *   examples (§20.4.33.1, §20.4.14.1, §20.4.15.1): decoded field by field each
 *   lands EXACTLY on its handle stream, and reads a tetrahedron's 4 vertices and
 *   3 faces, a location vertex's flags **192** (64 | 128) and point (1, 2, 3),
 *   and a triangle's indices **1, 3, 2, 0** — 1-based, a zero ending a
 *   triangle (`dwgPolyface.test.ts`).
 * - **The R2004+ owned list**, measured on its sibling: every one of
 *   `basement.dwg`'s 38 2D POLYLINEs lists its VERTEXes then its SEQEND as
 *   CODE 3 hard owners (§20.4.33 says soft pointers — 84 of 84 say otherwise),
 *   each VERTEX entmode 0, owned by the polyline in `dwgHandleRefTo`'s
 *   spelling, on the polyline's layer.
 * - **The DXF reference's VERTEX flags** — 64 a polyface vertex, 128 a 3D
 *   mesh vertex, 192 a location — the same flags `dxfMesh.ts` reads.
 *
 * ⚠ What none of it settles is in `docs/formats/DWG_WRITER_GAPS.md` item 14's checklist.
 */

/** §20.3's codes. */
export const DWG_TYPE_POLYFACE = 0x1d;
export const DWG_TYPE_PFACE_VERTEX = 0x0d;
export const DWG_TYPE_PFACE_FACE = 0x0e;

/** A location VERTEX's flags: 64 (polyface) | 128 (3D mesh) — the specification's R13 example, and the DXF's. */
export const DWG_PFACE_VERTEX_FLAGS = 192;

/**
 * ⛔ The most a polyface can index. Every count and index is a signed `BS`, and
 * a NEGATIVE index is how an edge is hidden — so 32,767 vertices and 32,767
 * face records, and a body past either is refused rather than split: two
 * meshes would be two objects where the drafter drew one.
 */
export const DWG_PFACE_MAX = 32767;

/** A body as a polyface: shared positions and 1-based face records of three or four. */
export interface DwgPolyface {
  readonly vertices: readonly (readonly [number, number, number])[];
  /**
   * Each record's indices, 1-based. ⚠ A NEGATIVE index hides the edge that
   * STARTS at that corner; a triangle has three, and the writer pads the fourth
   * with 0.
   */
  readonly faces: readonly (readonly number[])[];
}

/** Why a body could not become a polyface. */
export type DwgPolyfaceRefusal = "empty" | "tooLarge";

/**
 * A body's faces — `solidFacesOf`'s convex polygons — as a polyface.
 *
 * ⚠⚠ **Welded on the EXACT coordinate**, never a tolerance: two corners at the
 * same doubles become one vertex, and nothing moves. A tolerance would join a
 * thin wall's two sides, which the file would then hold as one.
 *
 * ⚠ A face of three or four corners is ONE record, as Draft holds it — a
 * quad stays a quad. A longer one is FANNED from its first corner into
 * triangles whose shared edges are hidden (negative), so it still looks like
 * one face; `solidFacesOf` produces convex faces, which is what makes a fan
 * correct (`mesh.ts` and the 3DM writer fan the same faces).
 */
export function dwgPolyfaceOf(faces: readonly (readonly Point3[])[]): DwgPolyface | DwgPolyfaceRefusal {
  const vertices: [number, number, number][] = [];
  const index = new Map<number, Map<number, Map<number, number>>>();
  const at = (p: Point3): number => {
    let my = index.get(p.x);
    if (!my) {
      my = new Map();
      index.set(p.x, my);
    }
    let mz = my.get(p.y);
    if (!mz) {
      mz = new Map();
      my.set(p.y, mz);
    }
    const found = mz.get(p.z);
    if (found !== undefined) return found;
    vertices.push([p.x, p.y, p.z]);
    mz.set(p.z, vertices.length);
    return vertices.length;
  };
  const records: number[][] = [];
  for (const face of faces) {
    if (face.length < 3) continue;
    const ids = face.map(at);
    if (ids.length <= 4) {
      records.push(ids);
      continue;
    }
    const n = ids.length;
    for (let i = 1; i + 1 < n; i++) {
      // Edges a→b, b→c, c→a: the first and last are interior to the fan unless
      // they are the polygon's own first and last edges.
      records.push([i > 1 ? -ids[0]! : ids[0]!, ids[i]!, i + 1 < n - 1 ? -ids[i + 1]! : ids[i + 1]!]);
    }
  }
  if (records.length === 0) return "empty";
  if (vertices.length > DWG_PFACE_MAX || records.length > DWG_PFACE_MAX) return "tooLarge";
  return { vertices, faces: records };
}

/* ------------------------------------------------------------------ *
 * The three bodies
 * ------------------------------------------------------------------ */

/** POLYLINE (PFACE)'s fields after the common data. */
export function writeDwgPolyfaceBody(w: DwgBitWriter, numVertices: number, numFaces: number, owned: number): void {
  w.bs(numVertices);
  w.bs(numFaces);
  // R2004+ — the VERTEX handles the handle stream then lists.
  w.bl(owned);
}

/** VERTEX (PFACE)'s fields after the common data — the §20.4.12 3D vertex. */
export function writeDwgPfaceVertexBody(w: DwgBitWriter, flags: number, point: readonly [number, number, number]): void {
  w.rc(flags);
  w.bd3(point);
}

/** VERTEX (PFACE FACE)'s four indices. ⛔ Three or four given; a triangle's fourth is 0. */
export function writeDwgPfaceFaceBody(w: DwgBitWriter, indices: readonly number[]): void {
  if (indices.length < 3 || indices.length > 4) {
    throw new Error(`a polyface face record holds three or four corners, not ${indices.length}`);
  }
  for (let k = 0; k < 4; k++) w.bs(indices[k] ?? 0);
}

/* ------------------------------------------------------------------ *
 * Reading them back
 * ------------------------------------------------------------------ */

/** A read POLYLINE (PFACE). */
export interface DwgPolyfaceRead {
  common: DwgCommonEntity;
  layer: number;
  numVertices: number;
  numFaces: number;
  /** The owned VERTEX handles, in order — locations, then faces as written. */
  owned: number[];
  seqend: number;
}

/**
 * Reads §20.4.33's POLYLINE (PFACE), R2004+. Null unless every field is read
 * and the read ends EXACTLY on the data stream — the completeness boundary.
 */
export function readDwgPolyface(data: Uint8Array, fmt: DwgFormatArg, r2013Plus: boolean): DwgPolyfaceRead | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== DWG_TYPE_POLYFACE) return null;
  const numVertices = bits.bs();
  const numFaces = bits.bs();
  const ownedCount = bits.bl();
  if (ownedCount < 0 || ownedCount > 1 << 20) return null;
  if (bits.position !== dwgDataStreamEnd(data, fmt)) return null;
  const handles = readDwgEntityHandles(data, fmt, common);
  if (!handles) return null;
  const owned: number[] = [];
  for (let i = 0; i < ownedCount; i++) owned.push(handles.bits.handle().value);
  const seqend = handles.bits.handle().value;
  if (handles.bits.exhausted) return null;
  return { common, layer: handles.layer, numVertices, numFaces, owned, seqend };
}

/** A read VERTEX (PFACE) or VERTEX (PFACE FACE). */
export type DwgPfaceVertexRead =
  | { kind: "location"; flags: number; point: [number, number, number] }
  | { kind: "face"; indices: [number, number, number, number] };

/** Reads either polyface VERTEX, whole, or null. */
export function readDwgPfaceVertex(data: Uint8Array, fmt: DwgFormatArg, r2013Plus: boolean): DwgPfaceVertexRead | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  let out: DwgPfaceVertexRead;
  if (common.type === DWG_TYPE_PFACE_VERTEX) {
    const flags = bits.rc();
    out = { kind: "location", flags, point: bits.bd3() };
  } else if (common.type === DWG_TYPE_PFACE_FACE) {
    out = { kind: "face", indices: [bits.bs(), bits.bs(), bits.bs(), bits.bs()] };
  } else {
    return null;
  }
  return bits.position === dwgDataStreamEnd(data, fmt) ? out : null;
}
