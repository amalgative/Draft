import type { Entity } from "../engine/scene/entity";
import { readSab, type AcisModel } from "./acisSab";
import { readSat } from "./acisSat";
import { acisToStep } from "./acisBrep";
import { readStepBodies, STEP_TOLERANCE } from "./stepImport";
import { readStepOnce, stepEntitiesFor } from "./stepSurfaces";
import { signedVolume } from "./threeDmBrep";

/**
 * A DWG's 3D solids and surfaces as Draft solids and surfaces — the ACIS model
 * each one is (`dwgAcDs.ts` finds it, `acisSab.ts` reads it, `acisBrep.ts`
 * states it as STEP), placed through the STEP door's own mesher and entity
 * builder.
 *
 * ## ⚠⚠ Why a refused solid is COUNTED BY REASON, never silently dropped
 *
 * A building imported without some of its columns looks like a building. The
 * drafter is told how many, and why, in one of these words:
 *
 * - `surfaces` — a face lies on a surface this reader does not read yet (a
 *   spline, an elliptic or pointed cone), or one read by an unwitnessed rule
 *   that its own vertices or the meshed body contradict (`acisBrep.ts`);
 * - `curves` — an edge runs along a curve it does not read yet;
 * - `structure` — the model is built in a way it does not read yet (a void, a
 *   subshell, a reflecting transform) or is damaged;
 * - `notStored` — the drawing holds no model for it where this reader looks.
 *   An R2013+ drawing keeps them in the data storage section; an older one
 *   keeps them inside the object (`readDwgInlineAcis`), as SAB from R2004 and
 *   as enciphered SAT text in R2000;
 * - `mesh` — the model read, and the geometry kernel would not mesh it.
 */
export type DwgSolidRefusal = "surfaces" | "curves" | "structure" | "notStored" | "mesh";

/**
 * The chord tolerance, as a fraction of the largest radius in the body.
 *
 * ⚠⚠ **A building is not a machined part.** The STEP door's 0.05 mm gave the
 * library model **2,281,178 triangles in 47 s**, almost all on 302 columns and
 * 44 spheres whose smoothness at that tolerance nobody can see. Measured on the
 * same file, whole import (`importDwg`), 2026-09-24:
 *
 * ```
 * fraction   facets per circle   triangles   import
 * 0.002      ~50                 500,932     17.5 s   (spheres 431,200 of it)
 * 0.005      ~31                 219,706     10.0 s
 * ```
 *
 * 0.005 is taken: about thirty facets around any circle whatever its size,
 * which reads as round at a building's scale, for less than half the
 * triangles. The STEP figure is kept as the FLOOR, so a small hole is no
 * coarser than it would be from a STEP file. ⚠ A tuning, not a finding —
 * the scope document carries both rows so the choice can be revisited.
 */
const CHORD_PER_RADIUS = 0.005;

export interface DwgSolidPlaced {
  readonly entities: Entity[];
  readonly triangles: number;
}

/**
 * One ACIS model as the entities it becomes, or the reason it does not.
 *
 * `mmPerUnit` is the drawing's own unit in millimetres, or `null` when it
 * declares none — used ONLY to state the STEP floor in the drawing's numbers.
 * The geometry is not scaled: every other DWG entity arrives in the file's own
 * numbers, and the solids have to sit on the same site plan.
 */
/**
 * An ACIS model as a DWG stores it: SAB bytes (R2004 on, inline or in the data
 * storage section), or SAT TEXT already deciphered (R2000's §20.4.41 version
 * 1; `acisSat.ts`'s `decodeSatCipher`). `readSat` returns the same records as
 * `readSab`, so everything after the read is one path.
 */
export type DwgAcisModel = Uint8Array | { readonly satText: string };

export function dwgSolidEntities(
  model: DwgAcisModel,
  file: string,
  layerId: string,
  nextId: () => string,
  mmPerUnit: number | null,
): { ok: true; value: DwgSolidPlaced } | { ok: false; refusal: DwgSolidRefusal } {
  const read = model instanceof Uint8Array ? readSab(model) : readSat(model.satText);
  if (!read.ok) return { ok: false, refusal: read.refusal === "notSab" ? "notStored" : "structure" };
  return acisModelEntities(read.value, file, layerId, nextId, mmPerUnit);
}

/**
 * The drawing unit a DWG or DXF header's `INSUNITS` names, in millimetres, or
 * `null` when it names none this reader converts — for `mmPerUnit` above.
 */
export function mmPerInsUnit(code: number): number | null {
  return ({ 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 } as Record<number, number>)[code] ?? null;
}

/**
 * An ACIS model ALREADY READ — from SAB (`readSab`, a DWG's data storage or a
 * DXF R2013+'s `ACDSDATA`) or from SAT text (`readSat`, a DXF R2000–R2010's
 * group 1/3 lines) — as the entities it becomes. `dwgSolidEntities` is this
 * after `readSab`; the DXF door calls it after either reader.
 */
export function acisModelEntities(
  model: AcisModel,
  file: string,
  layerId: string,
  nextId: () => string,
  mmPerUnit: number | null,
): { ok: true; value: DwgSolidPlaced } | { ok: false; refusal: DwgSolidRefusal } {
  const step = acisToStep(model);
  if (!step.ok) {
    const kind = step.refusal.kind;
    return { ok: false, refusal: kind === "surface" ? "surfaces" : kind === "curve" ? "curves" : "structure" };
  }
  const floor = STEP_TOLERANCE.tessellation / (mmPerUnit ?? 1);
  /**
   * ⚠⚠ A torus is sized by its TUBE as well: 0.5% of the largest radius on a
   * thin, wide ring would be a chord wider than the tube itself. And never
   * finer than `torusChord`, which caps one torus at `TORUS_TRIANGLES` — a
   * mesh tolerance is a safety property, not only a look.
   */
  const radius =
    step.value.smallestTube === null
      ? step.value.largestRadius
      : Math.min(step.value.largestRadius, step.value.smallestTube);
  const tessellation = Math.max(floor, CHORD_PER_RADIUS * radius, step.value.torusChord);
  /**
   * ⛔⛔ **ONE read: one parse, every face meshed once** (S2). The text above
   * always qualifies (millimetres, nothing placed), so the two-read fallback
   * is for a text `acisToStep` does not write — kept so a change there costs
   * time, never geometry.
   */
  const once = readStepOnce(step.value.text, file, tessellation);
  const bodies =
    once === null
      ? readStepBodies(step.value.text, file, tessellation)
      : once.ok
        ? { ok: true as const, value: once.value.bodies }
        : once;
  if (!bodies.ok || bodies.value.solids.length === 0) return { ok: false, refusal: "mesh" };
  /**
   * ⚠⚠ **A face the kernel refused is a hole in the body.** All or nothing
   * here, on `readStepFaces`' rule: a solid with a missing face has no inside.
   *
   * ⚠ **Redundant with the kernel today, and kept on purpose.** Mutation-tested
   * 2026-09-24: deleting this line fails nothing, because the kernel itself
   * withholds a body whose face it refused, so `solids` is already empty (the
   * displaced-plane case in `dwgSolids.test.ts`). This line is what still holds
   * if a kernel pin ever places the partial body instead.
   */
  if (Number(bodies.value.report.facesRefused) > 0) return { ok: false, refusal: "mesh" };
  // ⚠ "millimeters" both sides: the STEP text declares millimetres for the
  // model's own numbers (see `AcisStep.text`), so the factor is exactly 1.
  const built = stepEntitiesFor(
    bodies.value,
    step.value.text,
    file,
    nextId,
    layerId,
    "millimeters",
    tessellation,
    once?.ok ? once.value.faces : undefined,
  );
  /**
   * ⛔⛔ **A face read by an unwitnessed convention must still close its body
   * the right way out.** `acisToStep` checks every such face's vertices lie on
   * the surface it wrote; what a vertex cannot show is which way the face's
   * NORMAL points. A face turned the wrong way runs every edge it shares in
   * the SAME direction as its neighbour, so the welded mesh holds a directed
   * edge twice — and the body is refused rather than placed inside out.
   * Measured on the two witness walls (`30C98`, `30CA4`): consistent with the
   * negative cosine read, a doubled edge with it ignored.
   */
  if (step.value.inferred) {
    for (const s of bodies.value.solids) {
      if (s.closed && !closesOutward(s.mesh)) return { ok: false, refusal: "surfaces" };
    }
  }
  let triangles = 0;
  for (const s of bodies.value.solids) triangles += s.mesh.tris.length / 3;
  return { ok: true, value: { entities: built.entities, triangles } };
}

/**
 * Whether a closed body's mesh is consistently oriented and encloses a
 * positive volume: welded on EXACT positions, no directed edge may appear
 * twice, and the signed volume must be positive.
 *
 * ⚠ Exact welding is right here: the kernel meshes a shared edge once per
 * face from the same curve, and its own `weldToSolidMesh` merges only
 * bit-identical positions for the same reason (`stepImport.ts`).
 */
export function closesOutward(mesh: { readonly verts: readonly number[]; readonly tris: readonly number[] }): boolean {
  const ids = new Map<string, number>();
  const weld: number[] = [];
  for (let i = 0; i + 2 < mesh.verts.length; i += 3) {
    const key = `${mesh.verts[i]},${mesh.verts[i + 1]},${mesh.verts[i + 2]}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    weld.push(id);
  }
  const directed = new Set<number>();
  const n = ids.size;
  for (let i = 0; i + 2 < mesh.tris.length; i += 3) {
    const t = [weld[mesh.tris[i]!]!, weld[mesh.tris[i + 1]!]!, weld[mesh.tris[i + 2]!]!];
    for (let k = 0; k < 3; k++) {
      const a = t[k]!;
      const b = t[(k + 1) % 3]!;
      if (a === b) continue;
      const key = a * n + b;
      if (directed.has(key)) return false;
      directed.add(key);
    }
  }
  return signedVolume(mesh) > 0;
}
