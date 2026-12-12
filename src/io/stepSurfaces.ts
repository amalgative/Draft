import { unitScaleFactor, type BaseUnit } from "../engine/units/units";
import { scaleStepSurface } from "@amalgative/geometry-kernel";
import type { StepContext, StepFile, StepSurface } from "@amalgative/geometry-kernel";
import {
  concatMeshes,
  meshFace,
  parseStepFile,
  readContext,
  readFaceRings,
  tolerance,
} from "@amalgative/geometry-kernel";
import { STEP_TOLERANCE, stepBodiesOf, stepUnitFactor, type StepBodies, type StepKernelBody } from "./stepImport";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import type { Point3 } from "../engine/geometry/plane";

/**
 * ⚠⚠ **THE EXACT SURFACES A STEP FILE STATES, WHICH DRAFT HAS ALWAYS THROWN
 * AWAY.**
 *
 * `importStep` gives back a triangle mesh and its report — nothing else. The
 * kernel READS the B-rep to build that mesh and discards it at the boundary, so
 * `step.lost.exactSurfaces` ("curved faces are approximated by triangles, not
 * held as exact surfaces") has been true of every import Draft has ever done.
 *
 * ⚠ **It was never a kernel limitation.** `parseStepFile`, `readContext`,
 * `readSurface`, `meshFace` and `readFaceRings` are all exported; only the
 * AGGREGATED result drops them. Measured on `nist-ftc-06-inch.stp`: 144 of 144
 * surfaces read, 144 of 144 faces meshed, totals identical to `importStep`'s
 * own. **Two sessions each believed the other's work was the prerequisite.**
 *
 * ## ⚠⚠ Why TWO calls and not one
 *
 * ```
 * readFaceRings   the exact surface AND its trimming boundary, together
 * meshFace        triangles, plus how far they sit from that surface
 * ```
 *
 * ⚠ **`readSurface` is deliberately NOT used**: it takes a SURFACE entity id,
 * not a face id, so handing it a face refuses every one. The surface a face lies
 * on is not separately addressable from the face, and `readFaceRings` returns
 * the pair — which is the right shape anyway, since a surface without its
 * trimming is not a face.
 *
 * ⚠⚠ **`meshFace` USED TO return an `edges` field that read exactly like the
 * boundary and was always an empty `Map`** — `new Map()` at all four return
 * sites, never written, and not in its declared type. Measured 0 populated of
 * 150 faces. **The kernel deleted it at `164967b` once it was reported**, so a
 * reader of a later pin will not find it and should not conclude this note is
 * wrong: the reason `readFaceRings` supplies the boundary is not that `edges`
 * vanished, but that it never carried one.
 *
 * ⚠ Written in the past tense deliberately. A note recording a change reads,
 * later, as a description of the state before it.
 */

/** How far a face's triangles may sit from the surface they stand in for. */
const TESSELLATION = STEP_TOLERANCE.tessellation;

/**
 * One face of a solid: the surface it lies on, and what stands in for it.
 *
 * ⚠ Every field here is something Draft cannot recompute from the others, which
 * is the test for whether it belongs on the entity at all.
 */
export interface StepFace {
  /** The entity id in the file, so a report traces back to a line. */
  readonly faceId: number;
  /**
   * The exact surface, verbatim from the file.
   *
   * ⚠⚠ **Held opaquely on purpose.** Draft must not re-derive a cylinder from
   * its triangles or a plane from three of its points: the file states the
   * surface and the mesh only approximates it, so any Draft-side reconstruction
   * is a worse answer to a question already answered.
   */
  readonly surface: unknown;
  /** Triangles standing in for the surface, already trimmed to the face. */
  readonly mesh: { readonly verts: number[]; readonly tris: number[] };
  /**
   * The trimming rings, outer first, in world space.
   *
   * ⚠⚠ **NOT RECOVERABLE FROM `mesh`, and this comment is here because that is
   * exactly where a future refactor would drop it.** A triangulation of a face
   * with a hole in it does not say which of its boundary edges is the hole; the
   * rings do. Snapping to an edge and drawing a silhouette both need them, and
   * both would silently degrade rather than fail if this were removed.
   *
   * ⚠ Measured on `nist-ftc-06-inch.stp`: 144 faces carry **221 rings**, so 77
   * of them are inner. A shape that assumed one ring per face would lose every
   * hole in the part.
   */
  readonly rings: readonly (readonly Point3[])[];
  /** The largest distance found between the surface and its triangles. */
  readonly worstDeviation: number;
  /**
   * The face is drawn further from the model than asked, and refining cannot fix
   * it — the BOUNDARY is too coarse.
   *
   * ⚠⚠ **Two states share the symptom "over tolerance" and want opposite
   * advice.** Boundary-limited will not improve at a finer tolerance: a drafter
   * told to increase quality gets a slower import and the same picture. The
   * other cause — hitting the iteration cap — does improve. **Distinguishing
   * them is the whole reason this field is carried rather than folded into a
   * deviation number.**
   *
   * ⚠⚠ **AND `worstDeviation` BESIDE IT MEASURES THE SURFACE, NOT THE OUTLINE.**
   * It is the distance from the triangles to the FACE; **a boundary chord that
   * cuts a corner stays close to the surface while departing from the true
   * EDGE**, so a face can meet its tolerance over an outline that quietly
   * misses its own trim curve and this number would agree it had been met.
   *
   * ⚠ Nothing is wrong today: the kernel measured it on 2026-09-07 across 76
   * corpus imports and **0 exceeded, worst 0.9999×**. It is recorded here
   * because `worstDeviation` alone **cannot distinguish "the outline is right"
   * from "the outline was never checked"**, and this file is where somebody
   * would look.
   *
   * ⚠⚠ When the kernel pin moves, `ImportReport` carries `worstEdgeDeviation`
   * and it belongs beside this one. **It is SAMPLED — three points per chord —
   * so it is a LOWER BOUND**: over tolerance is real and worth acting on, under
   * tolerance is good evidence and not a proof. *Anything that displays it must
   * not present it as a guarantee.*
   */
  readonly boundaryLimited: boolean;
}

/**
 * One body of a file, and whether it encloses anything.
 *
 * ⚠⚠ **`closed` is the whole reason this grouping exists.** A `CLOSED_SHELL`
 * bounds a volume and becomes a solid; an `OPEN_SHELL` does not and becomes a
 * SURFACE. Handing both to the same entity kind would make a sheet body into a
 * solid with a defect, which is the thing the ruling exists to prevent.
 */
export interface StepBody {
  /** The `MANIFOLD_SOLID_BREP` or `SHELL_BASED_SURFACE_MODEL` entity id. */
  readonly id: number;
  readonly closed: boolean;
  readonly faces: readonly StepFace[];
}

/** What a file's faces came to, and what was lost getting there. */
export interface StepFaces {
  readonly faces: readonly StepFace[];
  /**
   * The faces grouped by the body that owns them.
   *
   * ⚠ Parsed from the file's own `BREP -> SHELL -> faces` chain rather than
   * assumed. **Every fixture in this repository is a single body**, so "all the
   * faces belong to the only body" would pass every test here and be wrong on
   * the first assembly a supplier sends — which is precisely the fixture that
   * cannot distinguish. The chain is two regexes and it is not worth guessing.
   */
  readonly bodies: readonly StepBody[];
  readonly report: {
    readonly facesInFile: number;
    readonly facesRefused: number;
    /**
     * Faces whose triangles sit further from the surface than was asked.
     *
     * ⚠ Counted rather than assumed absent: `meshFace` REFUSES a face it could
     * still refine — *"never a best-effort answer presented as exact"* — so a
     * face that arrives over tolerance is boundary-limited by construction, and
     * that is a fact about the file rather than about the request.
     */
    readonly facesOverTolerance: number;
    readonly ringsWithoutBoundary: number;
  };
}

/** The kernel's `{x,y,z}[]` as the flat arrays Draft stores. */
function flatten(mesh: {
  readonly positions: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly triangles: readonly (readonly [number, number, number])[];
}): { verts: number[]; tris: number[] } {
  const verts: number[] = [];
  for (const p of mesh.positions) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const t of mesh.triangles) tris.push(t[0], t[1], t[2]);
  return { verts, tris };
}

/**
 * Read a STEP file's faces, each with the exact surface it lies on.
 *
 * ⚠⚠ **ALL OR NOTHING, on the same rule `importStep` applies.** If any face
 * refuses, this returns no faces at all. **Per-face there is no protection: the
 * kernel withholds an incomplete BODY, and a caller assembling faces itself can
 * build one with holes in it and be told nothing.** A shell with a hole is not a
 * lesser solid — it has no inside — so a partial answer here would be the
 * silently-wrong-subset shape, which is the one thing §13.2 does not tolerate.
 */
export function readStepFaces(
  text: string,
  /** In millimetres; see `readStepBodies`'s parameter of the same name. */
  tessellation: number = TESSELLATION,
): { ok: true; value: StepFaces } | { ok: false; refusal: unknown } {
  const tol = tolerance(STEP_TOLERANCE.modelling, tessellation);
  if (!tol.ok) return { ok: false, refusal: tol.refusal };
  const parsed = parseStepFile(text);
  if (!parsed.ok) return { ok: false, refusal: parsed.refusal };
  const context = readContext(parsed.value, tol.value);
  if (!context.ok) return { ok: false, refusal: context.refusal };
  const read = facesOf(parsed.value, text, context.value, tessellation);
  return { ok: true, value: read.value };
}

/** A face's kernel mesh, kept so `readStepOnce` can build its body from it. */
type KernelFaceMesh = Extract<ReturnType<typeof meshFace>, { ok: true }>["value"]["mesh"];

/**
 * `readStepFaces` after its parse — every face meshed ONCE, at `context`, and
 * read for its rings — plus each face's kernel mesh and each body's face list,
 * which `readStepOnce` assembles bodies from.
 */
function facesOf(
  parsed: StepFile,
  text: string,
  context: StepContext,
  tessellation: number,
): {
  value: StepFaces;
  /** Every face that MESHED, by id — whether or not its rings read. */
  kernelMeshes: Map<number, { mesh: KernelFaceMesh; worstDeviation: number }>;
  /** Faces whose `meshFace` refused, as opposed to whose rings did not read. */
  meshRefused: number;
  bodyShells: readonly { id: number; closed: boolean; shells: number[] }[];
  shellFaces: ReadonlyMap<number, number[]>;
} {
  // ⚠ The face ids come from the file's own text rather than from a kernel
  // helper, because none is exported that lists them. Stated so the next reader
  // knows it is a gap in the API and not a preference.
  const faceIds = [...text.matchAll(/#(\d+)\s*=\s*ADVANCED_FACE/g)].map((m) => Number(m[1]));

  /**
   * ⚠ `#15 = MANIFOLD_SOLID_BREP('',#16)` and `#16 = CLOSED_SHELL('',(#17,…))`.
   * A `SHELL_BASED_SURFACE_MODEL` names a LIST of shells rather than one, so
   * both spellings are read here and neither is assumed.
   */
  const shellFaces = new Map<number, number[]>();
  for (const m of text.matchAll(/#(\d+)\s*=\s*(?:CLOSED_SHELL|OPEN_SHELL)\s*\([^,]*,\s*\(([^)]*)\)/g)) {
    shellFaces.set(
      Number(m[1]),
      [...m[2].matchAll(/#(\d+)/g)].map((r) => Number(r[1])),
    );
  }
  const bodyShells: { id: number; closed: boolean; shells: number[] }[] = [];
  for (const m of text.matchAll(/#(\d+)\s*=\s*MANIFOLD_SOLID_BREP\s*\([^,]*,\s*#(\d+)/g)) {
    bodyShells.push({ id: Number(m[1]), closed: true, shells: [Number(m[2])] });
  }
  for (const m of text.matchAll(/#(\d+)\s*=\s*SHELL_BASED_SURFACE_MODEL\s*\([^,]*,\s*\(([^)]*)\)/g)) {
    // ⚠⚠ **ONE BODY PER SHELL, KEYED BY THE SHELL** — and this is not symmetry
    // with the solid case above, which is keyed by the BREP record. Measured
    // against the kernel on `sheet-open-shell.step`: it reports the body's id as
    // **16, the OPEN_SHELL**, where the surface-model record is 15. Keying this
    // by the record id matched nothing and the surface arrived with no faces.
    //
    // ⚠ It is also the better reading: a surface model naming three shells is
    // three sheet bodies, not one body with three parts — an open shell is the
    // thing that has no inside, so it is the thing that is a body.
    for (const shell of [...m[2].matchAll(/#(\d+)/g)].map((r) => Number(r[1]))) {
      bodyShells.push({ id: shell, closed: false, shells: [shell] });
    }
  }

  const faces: StepFace[] = [];
  let facesRefused = 0;
  let meshRefused = 0;
  let facesOverTolerance = 0;
  let ringsWithoutBoundary = 0;
  const kernelMeshes = new Map<number, { mesh: KernelFaceMesh; worstDeviation: number }>();

  for (const faceId of faceIds) {
    // ⚠⚠ TWO calls, not three, and `readSurface` is NOT one of them: it takes a
    // SURFACE entity id, not a face id, so passing the face refuses every time.
    // `readFaceRings` returns the surface AND its trimming rings together, which
    // is the pairing a face actually has — the surface a face lies on is not
    // separately addressable from the face.
    const geometry = readFaceRings(parsed, faceId, context);
    const meshed = meshFace(parsed, faceId, context);
    if (meshed.ok) kernelMeshes.set(faceId, { mesh: meshed.value.mesh, worstDeviation: meshed.value.worstDeviation });
    else meshRefused++;
    if (!geometry.ok || !meshed.ok) {
      facesRefused++;
      continue;
    }
    const rings = geometry;
    if (!rings.value.rings.length) ringsWithoutBoundary++;

    // ⚠ The comparison is Draft's to make: `meshFace` reports the deviation and
    // does not precompute the verdict.
    const over = meshed.value.worstDeviation > tessellation;
    if (over) facesOverTolerance++;

    faces.push({
      faceId,
      surface: geometry.value.surface,
      mesh: flatten(meshed.value.mesh as never),
      rings: rings.value.rings.map((r) => r.xyz.map((p) => ({ x: p.x, y: p.y, z: p.z }))),
      worstDeviation: meshed.value.worstDeviation,
      boundaryLimited: meshed.value.boundaryLimited,
    });
  }

  const byId = new Map(faces.map((f) => [f.faceId, f]));
  const bodies: StepBody[] = bodyShells.map((b) => ({
    id: b.id,
    closed: b.closed,
    faces: b.shells.flatMap((sh) => (shellFaces.get(sh) ?? []).flatMap((id) => {
      const face = byId.get(id);
      return face ? [face] : [];
    })),
  }));

  return {
    value: {
      // ⚠⚠ The all-or-nothing rule. A body assembled from a subset of its faces
      // is a shell with holes, and nothing downstream would say so.
      faces: facesRefused > 0 ? [] : faces,
      bodies: facesRefused > 0 ? [] : bodies,
      report: {
        facesInFile: faceIds.length,
        facesRefused,
        facesOverTolerance,
        ringsWithoutBoundary,
      },
    },
    kernelMeshes,
    meshRefused,
    bodyShells,
    shellFaces,
  };
}

/**
 * ⛔⛔ **A STEP text read ONCE: one parse, and every face meshed ONCE** — the
 * bodies `readStepBodies` gives and the faces `readStepFaces` gives, from one
 * read. For the text `acisBrep.ts` writes for a DWG or DXF solid (S2 in
 * `docs/formats/DWG_SOLIDS_SCOPE.md`).
 *
 * ## ⚠⚠ What it replaced, measured
 *
 * Every ACIS model was parsed TWICE and every face meshed TWICE: once by the
 * kernel's `importStep` for the body, once by `readStepFaces` for the exact
 * faces, each throwing the other's work away. Measured on the library
 * model (839 models, `library-final-model-AC1032.dwg`): the two reads
 * were 25.7 s and 14.7 s of CPU, and `importStep` spent ~6 s of its own on
 * edges, curves and defect scans that Draft never reads.
 *
 * ## ⚠⚠ Why the bodies come out IDENTICAL, and when they would not
 *
 * The kernel builds a body (`importSolid`) by meshing each face of its shell
 * with `meshFace` and concatenating the meshes in the shell's order
 * (`concatMeshes`). It does exactly that here, from the meshes `facesOf`
 * already made, with three conditions that make it the same computation:
 *
 * 1. **The file is in millimetres** — `importStep` converts every length to
 *    millimetres afterwards, and `readStepFaces` never does. `acisBrep.ts`
 *    always declares `MILLI METRE`.
 * 2. **Nothing is placed** — no `REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION`,
 *    so the kernel's `placementOf` is the identity. `acisBrep.ts` writes none.
 * 3. **The same tolerance** — `importStepFile` coarsens the modelling tolerance
 *    to what the file's largest coordinate can express (its "representation
 *    floor"). That floor is applied HERE too, by the kernel's formula, so the
 *    face meshes are made at the tolerance the body is. ⚠ The formula is not
 *    exported; `dwgSolidsOneRead.test.ts` holds this read to `importStep`'s
 *    body at a coordinate of 1e9, where the floor bites.
 *
 * Any other file returns `null`, and the caller reads it the two-read way.
 *
 * ⚠ `report.lost` is the subset of the kernel's keys this read can state
 * without the edge analysis it no longer runs: the cracked-shell and
 * loose-geometry keys are never set here. No caller of this path reads `lost`.
 */
export function readStepOnce(
  text: string,
  file: string,
  /** In millimetres, as `readStepBodies`' parameter of the same name. */
  tessellation: number,
): { ok: true; value: { bodies: StepBodies; faces: StepFaces } } | { ok: false; refusal: unknown } | null {
  if (/REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION/.test(text)) return null;
  const tol = tolerance(STEP_TOLERANCE.modelling, tessellation);
  if (!tol.ok) return { ok: false, refusal: tol.refusal };
  const parsed = parseStepFile(text);
  if (!parsed.ok) return { ok: false, refusal: parsed.refusal };
  const context = readContext(parsed.value, tol.value);
  if (!context.ok) return { ok: false, refusal: context.refusal };
  if (context.value.lengthUnit.millimetres !== 1) return null;

  // ⚠ The kernel's representation floor (`importStepFile`): the modelling
  // tolerance is coarsened to 8 ulps of the largest coordinate.
  const extent = coordinateExtent(parsed.value);
  const floor = extent === 0 ? 0 : 2 ** (Math.floor(Math.log2(extent)) - 52) * 8;
  let working = context.value.tolerance;
  if (floor > working.modelling) {
    const coarsened = tolerance(floor, working.tessellation);
    if (coarsened.ok) working = coarsened.value;
  }
  const read = facesOf(parsed.value, text, { ...context.value, tolerance: working }, tessellation);

  let facesMeshed = 0;
  let worst = 0;
  const solids: StepKernelBody[] = [];
  for (const b of read.bodyShells) {
    const meshes: KernelFaceMesh[] = [];
    let refused = 0;
    let bodyWorst = 0;
    for (const id of b.shells.flatMap((sh) => read.shellFaces.get(sh) ?? [])) {
      const m = read.kernelMeshes.get(id);
      if (!m) {
        refused++;
        continue;
      }
      meshes.push(m.mesh);
      bodyWorst = Math.max(bodyWorst, m.worstDeviation);
    }
    facesMeshed += meshes.length;
    worst = Math.max(worst, bodyWorst);
    // ⚠ The kernel's rule, `partialBodies: "withhold"`: a body with a refused
    // face arrives with no mesh at all, and `stepBodiesOf` drops it.
    const mesh = refused === 0 ? concatMeshes(meshes) : { positions: [], triangles: [] };
    solids.push({ id: b.id, name: "", closed: b.closed, mesh, worstDeviation: bodyWorst });
  }
  const facesRefused = read.meshRefused;
  const lost: string[] = [];
  if (solids.length > 0) lost.push("step.lost.parametricHistory", "step.lost.exactSurfaces");
  if (solids.some((s) => !s.closed)) lost.push("step.lost.openShellHasNoVolume");
  if (facesRefused > 0) lost.push("step.lost.refusedFaces");
  if (facesRefused > 0 && facesMeshed === 0) lost.push("step.lost.nothingMeshed");
  if (facesRefused > 0 && facesMeshed > 0) lost.push("step.lost.incompleteBodyWithheld");
  const bodies = stepBodiesOf(
    solids,
    {
      lengthUnit: context.value.lengthUnit,
      statedUncertainty: context.value.statedUncertainty,
      tolerance: working,
      metRequestedTolerance: worst <= tol.value.tessellation,
      worstSurfaceDeviation: worst,
      facesMeshed,
      facesRefused,
      lost,
    },
    tol.value.tessellation,
    file,
  );
  return { ok: true, value: { bodies, faces: read.value } };
}

/**
 * The largest coordinate magnitude of any 3-component `CARTESIAN_POINT` — the
 * kernel's `coordinateExtent`, which it does not export. Two-component points
 * are parameter-space positions and say nothing about where the model sits.
 */
function coordinateExtent(file: StepFile): number {
  let worst = 0;
  for (const inst of file.instances.values()) {
    for (const record of inst.records) {
      if (record.name !== "CARTESIAN_POINT") continue;
      const list = record.params[1];
      if (list === undefined || list.kind !== "list" || list.items.length !== 3) continue;
      for (const item of list.items) {
        if (item.kind === "real" || item.kind === "integer") worst = Math.max(worst, Math.abs(item.value));
      }
    }
  }
  return worst;
}

/**
 * A STEP file as the entities a drawing holds — the door onto everything above.
 *
 * ⚠⚠ **ONE ENTRY POINT, because the two readers have to agree.** `readStepBodies`
 * gives the meshes and `readStepFaces` gives the exact surfaces, and a caller
 * wiring them itself could attach one body's faces to another, or produce a
 * SOLID for an open shell. **Neither mistake would fail anything** — the drawing
 * would simply be wrong about what it holds.
 *
 * ## ⚠⚠ Which entity a body becomes
 *
 * ```
 * CLOSED_SHELL              -> a SOLID, carrying its exact faces
 * SHELL_BASED_SURFACE_MODEL -> a SURFACE, which has no inside
 * ```
 *
 * ⚠ **Read from the record's own TYPE**, not inferred from geometry — and the
 * kernel agrees independently: on `sheet-open-shell.step` it returns
 * `closed: false` and adds `step.lost.openShellHasNoVolume` to its own report,
 * against a regex here that never sees its answer.
 *
 * ⚠ **A body whose faces could not be read still becomes a solid**, with its
 * mesh and no `faces`. The mesh is what draws; losing the exact surfaces is a
 * degradation the report already names, and refusing the whole import over it
 * would be worse than the thing it prevents.
 */
export function stepEntitiesFor(
  /**
   * The bodies the import ALREADY read, with `readStepBodies`.
   *
   * ## ⛔⛔ PASSED IN, NOT READ HERE — THIS FUNCTION USED TO READ THE FILE AGAIN
   *
   * It took only the text and called `readStepBodies` itself, so the STEP row
   * — which had just called it to decide what to say — ran the kernel's whole
   * `importStep` a second time: every face parsed and meshed twice, and the
   * second result thrown away but for its bodies. `stepImportSingleRead.test.ts`
   * counts the kernel's imports and compares the whole result against the
   * two-read path on every fixture.
   *
   * ⚠ It is also the more honest wiring: the report a drafter is told and the
   * bodies that are placed now come from ONE read, where before they came from
   * two that merely happened to agree.
   */
  bodies: StepBodies,
  text: string,
  file: string,
  nextId: () => string,
  layerId: string,
  /**
   * The DRAWING's own base unit, so the geometry arrives in the units a drafter
   * measures in.
   *
   * ## ⛔⛔ NOT AN OPTIONAL EXTRA — `factor !== 1` IS THE DEFAULT CASE
   *
   * `DEFAULT_UNITS.baseUnit` is **inches** and most STEP files are millimetres,
   * so on a stock install almost every import takes the conversion path. ⚠ A 10
   * mm part used to arrive as 10 in a drawing whose units are inches.
   *
   * ⚠ This is the consistency `dxfImport` already has: model geometry ends up
   * in the drawing's units, and `unitScaleFactor` appears exactly once there.
   */
  drawingUnit: BaseUnit,
  /**
   * In millimetres, and the SAME figure `bodies` was read at — ⚠ the faces are
   * meshed a second time here, and a face meshed finer than its body is a
   * picture that disagrees with its own solid.
   */
  tessellation: number = TESSELLATION,
  /**
   * The faces, when the caller already read them with `bodies` (`readStepOnce`).
   * Omitted, they are read here.
   */
  alreadyRead?: StepFaces,
): {
  entities: Entity[];
  exactFaces: number;
  surfaces: number;
  /**
   * Bodies that were placed WITHOUT their exact surfaces.
   *
   * ⚠⚠ The import says one of two different things and this is what decides
   * which. *"The exact surfaces are kept"* is false if any body missed them, and
   * *"they are not held as exact surfaces"* is false if every body has them —
   * so a count of zero is not enough on its own; it has to be zero out of a
   * non-zero total.
   */
  bodiesWithoutFaces: number;
} {
  /**
   * ⚠ The one read this function still makes for itself, and it is NOT the
   * duplicate `bodies` replaced. `readStepFaces` meshes each face unplaced, in
   * the FILE's units and at the context's own tolerance; `importStep` places,
   * converts to millimetres and may coarsen to the representation floor. So
   * the kernel's meshes cannot stand in for these without changing them, and
   * the kernel has no import that takes an already-parsed file.
   *
   * ⚠ Unless `alreadyRead` is given: `readStepOnce` read them in the SAME read as
   * `bodies`, and reading them again is the double read S2 removed.
   */
  const exact: { ok: true; value: StepFaces } | { ok: false } = alreadyRead
    ? { ok: true, value: alreadyRead }
    : readStepFaces(text, tessellation);

  /**
   * ⚠⚠ ONE factor, applied to everything, because both readers now agree on
   * their frame: `stepImport` brings the body mesh back into the FILE's units
   * and `readStepFaces` was never anything else. **Two factors here would be
   * the defect `84fe0afc` removed, re-introduced one layer up.**
   *
   * ⚠ `unitless` has no conversion — `unitScaleFactor` says so with `null` —
   * and `?? 1` makes it a no-op rather than a guess, which is what `dxfImport`
   * does with the same call.
   */
  const perFileUnit = stepUnitFactor(bodies.report.lengthUnit) ?? 1;
  const k = perFileUnit * (unitScaleFactor("millimeters", drawingUnit) ?? 1);
  const scalePoint = (p: { x: number; y: number; z: number }) => ({
    x: p.x * k,
    y: p.y * k,
    z: p.z * k,
  });
  // ⚠ Keyed by the body's own entity id, which both readers carry — matching by
  // ORDER would silently pair the wrong faces with the wrong body the first time
  // a file listed them differently.
  const byBody = new Map<number, StepBody>();
  if (exact.ok) for (const b of exact.value.bodies) byBody.set(b.id, b);

  const entities: Entity[] = [];
  let exactFaces = 0;
  let surfaces = 0;
  let bodiesWithoutFaces = 0;
  for (const body of bodies.solids) {
    const match = body.sourceId === undefined ? undefined : byBody.get(body.sourceId);
    /**
     * ⚠⚠ The DESCRIPTOR travels with its geometry. Scaling a face's mesh and
     * rings while leaving `surface` in the old frame breaks the invariant that
     * ties them — *every point of a cylindrical face sits at the declared radius
     * from the declared axis* — which `stepSurfaces.test.ts` holds and which
     * refused exactly that mistake once already.
     */
    const faces = (match?.faces ?? []).map((face) =>
      k === 1
        ? face
        : {
            ...face,
            surface: scaleStepSurface(face.surface as StepSurface, k),
            mesh: { verts: face.mesh.verts.map((v) => v * k), tris: face.mesh.tris },
            rings: face.rings.map((ring) => ring.map(scalePoint)),
            // ⚠ A length, so it converts with the geometry it measures.
            worstDeviation: face.worstDeviation * k,
          },
    );
    exactFaces += faces.length;
    if (!faces.length) bodiesWithoutFaces++;
    // ⚠⚠ `closed` from the KERNEL, which read the record type itself. The map
    // above agrees, and where they disagree the kernel is the one that also
    // built the mesh being drawn.
    if (!body.closed) {
      surfaces++;
      entities.push({
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        type: "surface",
        at: { x: 0, y: 0 },
        rotation: 0,
        file,
        name: body.name,
        faces: [...faces],
      } as unknown as Entity);
      continue;
    }
    /**
     * ⚠⚠ **THE BODY MOVES WITH ITS FACES OR NOT AT ALL.** Scaling the faces and
     * leaving the mesh is the same defect as scaling the mesh and leaving the
     * faces — which is what `84fe0afc` fixed, and it would arrive back here one
     * layer up if this were forgotten.
     */
    const placed =
      k === 1
        ? body
        : {
            ...body,
            mesh: { ...body.mesh, verts: body.mesh.verts.map((v) => v * k) },
            plan: body.plan.map((loop) => loop.map((p) => ({ x: p.x * k, y: p.y * k }))),
          };
    entities.push({
      id: nextId(),
      layerId,
      ...DEFAULT_APPEARANCE,
      type: "solid",
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: faces.length ? { ...placed, faces } : placed,
    } as unknown as Entity);
  }
  return { entities, exactFaces, surfaces, bodiesWithoutFaces };
}
