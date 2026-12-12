import type { BaseUnit } from "../engine/units/units";
import { importStep, tolerance, weldToSolidMesh } from "@amalgative/geometry-kernel";
import type { ImportedParams, MeshCache } from "../engine/scene/solid";
import { meshFaces } from "../engine/scene/solid";
import { planOfBody } from "../engine/scene/boolean";
import type { Point3 } from "../engine/geometry/plane";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";

/**
 * STEP files become solids a drafter can see — §16.9's first IMPORTED bodies.
 *
 * ⚠⚠ **Draft has recognised STEP and refused it since the converter shipped.**
 * `sniff.ts` names the format and maps `.step`/`.stp` to it, and `refusals.ts`
 * then fires the unsupported-format refusal, so a drafter handed a machined
 * part by a supplier could name the file and get nothing. That refusal is the
 * whole reason this exists: the kernel's `importStep` has been able to read
 * these for weeks, and Draft was the half that said no.
 *
 * ## ⚠⚠ The weld belongs at the BOUNDARY, not here
 *
 * The kernel meshes STEP faces separately, so a cube arrives as **24 vertices
 * for 8 corners** — a corner is three indices at one position, and no edge is
 * shared by exactly two triangles. `meshBoolean`, `sliceAt` and `trimByPlane`
 * need that graph property and refuse `meshNotClosed` without it.
 *
 * ⚠ **It would be wrong to weld on the way in.** The file's own vertex
 * structure is information a drafter's STEP file legitimately carries, and
 * welding at import discards it to satisfy a requirement only booleans and
 * sections impose. `bodyFor` is the seam that needs a manifold graph, and it is
 * where the weld happens. What Draft STORES is what the file said.
 *
 * ⚠ **The weld is EXACT, and that is a decision with a known edge.** It merges
 * bit-identical positions only. Across the kernel's 24-file corpus that is
 * enough, because every solid needing a merge had exact duplicates — but that is
 * a property of those files, not a theorem, and a body that still refuses
 * `meshNotClosed` after welding is either genuinely open or carries a near-miss
 * seam a few ulps wide. Those are different findings and `weldReport` exists so
 * a caller can tell them apart rather than guess.
 */

/** What `importStep` gives back, as the entity fields Draft stores. */
export interface StepBodies {
  readonly solids: readonly ImportedParams[];
  /**
   * The kernel's own account of what was lost, as catalogue keys, plus the
   * tolerance it worked at.
   *
   * ⚠ The rule is that the effective tolerance is the coarser of what was asked
   * for and the file's own `distance_accuracy_value` — a file declaring 1e-7
   * cannot be sampled at 1e-9, because the geometry was never that good. So
   * reading back what was PASSED IN would be a confident lie, which is why this
   * is carried through rather than reconstructed.
   *
   * ⚠⚠ **AND `tolerance` IS KNOWN WRONG ON A NON-MILLIMETRE FILE, as of
   * 2026-09-06.** The kernel compares the caller's tolerance (millimetres)
   * against the file's (the FILE's units) as bare numbers. On an inch file
   * asking for 1e-9 it reports `modelling: 1e-6` — the file's raw value in
   * inches, labelled millimetres — while `statedUncertainty` on the same report
   * says 2.54e-5 mm. The two disagree by exactly 25.4.
   *
   * ⚠ It errs STRICT, so no wrong geometry is expected; what is wrong is this
   * field. **Do not build a drafter-visible reading on it until the kernel's
   * fix lands**, and prefer `statedUncertainty`, which is converted.
   *
   * ⚠ It is invisible on a millimetre file, where the two frames coincide —
   * which is why 15 kernel fixtures and 1,300 tests never saw it, and why every
   * fixture in THIS repository is equally blind to it. `box-refkernel.step` is
   * `MILLI METRE`.
   */
  readonly report: {
    /**
     * The file's own length unit, and its size in millimetres.
     *
     * ⚠⚠ Carried because a STEP file is not necessarily in the drawing's units
     * — a US supplier's part is as likely to be inches as not — and a drafter
     * who is not told cannot know a body arrived 25.4x off. The kernel converts
     * the geometry; this is so the import can SAY what it converted from.
     */
    readonly lengthUnit: unknown;
    /**
     * The file's declared coordinate accuracy, already converted to millimetres.
     *
     * ⚠ Trustworthy where `tolerance` currently is not — see the note below.
     */
    readonly statedUncertainty: unknown;
    /**
     * ⛔⛔ **CONSIDERED FOR THE IMPORT MESSAGE AND REJECTED, 2026-09-07 — so
     * that the next reader knows this orphan was DECIDED and not forgotten.**
     *
     * It is correct, converted and trustworthy, and it is still the wrong
     * number to show a drafter. *"This file declares an accuracy of 0.00000254
     * mm"* is not a fact anyone can act on, and on four of six fixtures it sits
     * between `1e-7` and `2e-5` — **numbers whose only honest reading is "fine
     * enough not to matter".**
     *
     * ⚠⚠ Where it WOULD matter is when it is coarse — `nist-ftc-11-mm.stp`
     * declares **0.01 mm** — but surfacing it unconditionally teaches a drafter
     * to skip a line that is meaningless five times in six, **and then it is
     * not there on the sixth.**
     *
     * ⚠ And the deeper objection: where the declared accuracy is coarse, the
     * honest report is that the GEOMETRY is coarse. **Reporting the declared
     * figure is reporting an INPUT where the drafter cares about an OUTPUT.**
     *
     * ⚠ An orphan that was decided is a different object from an orphan that
     * was forgotten, and only a note can tell them apart.
     */
    readonly tolerance: unknown;
    /**
     * The kernel's verdict on the WHOLE file — which includes bodies it
     * withheld. ⚠ **Not what the import says to a drafter**: a withheld body's
     * accuracy is no news about anything placed. `bodiesOverTolerance` is.
     */
    readonly metRequestedTolerance: boolean;
    /**
     * The tessellation tolerance this import ASKED the kernel for, in
     * MILLIMETRES — the caller's own figure, which is what the kernel measures
     * `metRequestedTolerance` against (`asked.tessellation` in its `import.ts`).
     *
     * ⚠ Carried rather than read back from `tolerance` above, which is what was
     * WORKED at and has been wrong on a non-millimetre file before.
     */
    readonly requestedTolerance: number;
    /**
     * ⛔⛔ **PLACED bodies whose triangles stray further from their surface than
     * `requestedTolerance`** — with the kernel's own per-body worst, in
     * MILLIMETRES, and the file's name for the body (often empty).
     *
     * ⚠⚠ **Before 2026-09-23 this was carried as `metRequestedTolerance` alone
     * and nothing a drafter sees read it**, so a body delivered 0.25 off where
     * 0.05 was asked for was placed with nothing said. The kernel reports real
     * files doing exactly that. Only bodies with triangles are here: a body
     * with none is not placed, and is reported as that instead.
     *
     * ⚠ Measured per body against the same figure and by the same rule the
     * kernel's flag uses (`worst <= asked`), so a file whose every placed body
     * is inside it yields an empty list — and no sentence.
     */
    readonly bodiesOverTolerance: readonly { readonly name: string; readonly worstDeviation: number }[];
    /**
     * The worst distance, in MILLIMETRES, between the mesh and the exact
     * surface it approximates.
     *
     * ⚠⚠ **Carried across because it was sitting in the kernel's report,
     * unread, at the line that copies the field beside it.** The kernel has
     * declared it since `import.ts:259` and populates it through `toMm`; this
     * mirror declared only `metRequestedTolerance` and copied only that.
     *
     * ⛔ **NOT surfaced, and deliberately.** The tolerance report it belongs to
     * has no witness — see `plan.md`'s risk row — and a number nobody can
     * reproduce a value for is not one to build a sentence on. It is here so
     * the next person finds it already carried rather than finding an excuse.
     *
     * ⚠ **Its PER-BODY counterpart is surfaced since 2026-09-23**, through
     * `bodiesOverTolerance` below, and has a witness: `sphere-corner-r100000.step`
     * delivers one body far off where 0.05 was asked, bound by the triangle
     * budget. (`sphere-corner-r015.step`, 0.0634 off, was the witness until the
     * kernel pin move to `73ec76e` made it meet.) This whole-file
     * figure still is not — it includes bodies that were never placed.
     *
     * ⚠ **It is in millimetres, converted out of whatever the file declared**,
     * so a sentence using it must not imply the drafter's own units without
     * consulting `lengthUnit`.
     */
    readonly worstSurfaceDeviation: number;
    readonly facesMeshed: number;
    readonly facesRefused: number;
    readonly lost: readonly string[];
    /**
     * Bodies the file declared that produced NO triangles, and so are not in
     * `solids`.
     *
     * ⚠⚠ **This is not a rounding detail; it is the commonest outcome on real
     * files.** Every one of NIST's 33 published STEP parts refuses every face
     * with `stepNoParameterCurve`, giving a body with zero triangles — and a
     * body with zero triangles has an empty plan, so it draws **nothing**. Left
     * in `solids` it would be an entity a drafter can select, cannot see, and
     * was told had imported.
     *
     * ⚠ Counted rather than silently dropped: §6.3's rule is that unbuilt is
     * not the same as refused, and a caller that says "3 bodies imported" when
     * the file declared four is lying by omission.
     */
    readonly bodiesWithoutGeometry: number;
    /**
     * True when the plan outline could not be projected, because the manifold
     * kernel had not finished loading.
     *
     * ⚠⚠ **A SECOND INVISIBLE-ENTITY PATH, and it is not the same as an empty
     * body.** A body can have triangles and still have no plan — `planOfBody`
     * returns null while the wasm kernel is loading — and `solidFootprint`
     * returns that empty plan, so `entityRenderer` draws nothing. Filtering on
     * triangles alone does not catch it: the mesh is fine and the outline is
     * missing.
     *
     * ⚠ Reported rather than refused, and NOT treated as an empty body,
     * because the two need opposite handling: a body with no geometry should
     * never be committed, and a body with no plan should be committed once the
     * kernel is up. The caller's job is to load the kernel BEFORE importing;
     * this exists so that a caller which forgot is told rather than shipping
     * bodies nobody can see.
     */
    readonly planUnavailable: boolean;
  };
}

/** The kernel's `{x,y,z}[]` positions and index triples as the flat arrays an entity holds. */
export function toMeshCache(mesh: {
  readonly positions: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly triangles: readonly (readonly [number, number, number])[];
}): MeshCache {
  const verts: number[] = [];
  for (const p of mesh.positions) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const t of mesh.triangles) tris.push(t[0], t[1], t[2]);
  return { verts, tris };
}

/** A stored mesh back in the kernel's shape, so it can be welded. */
function toKernelMesh(m: MeshCache) {
  const positions: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i + 2 < m.verts.length; i += 3) {
    positions.push({ x: m.verts[i], y: m.verts[i + 1], z: m.verts[i + 2] });
  }
  const triangles: [number, number, number][] = [];
  for (let i = 0; i + 2 < m.tris.length; i += 3) {
    triangles.push([m.tris[i], m.tris[i + 1], m.tris[i + 2]]);
  }
  return { positions, triangles };
}

/**
 * An imported body as the kernel's mesh operations need it — welded.
 *
 * ⚠ Call this at every seam handing an imported solid to `meshBoolean`,
 * `sliceAt` or `trimByPlane`. Those entry points weld their own input as well,
 * so a bare hand-off would work — but the name is the point: a reader should not
 * have to know the callee welds.
 */
export function bodyFor(p: ImportedParams) {
  return weldToSolidMesh(toKernelMesh(p.mesh) as never);
}

/**
 * How much of a stored mesh is slack, for telling two failures apart.
 *
 * ⚠⚠ **A gap BEFORE welding is normal; a gap AFTER welding is the finding.**
 * Measured across the kernel's corpus: 272 of 10,337 stored positions — 2.63% —
 * are referenced by no triangle, and the weld absorbs all of them. So a body
 * that still refuses after welding is either genuinely open (a real hole, which
 * is correct and expected) or carries a near-miss seam the exact weld could not
 * merge, which nobody has yet seen and which the kernel wants evidence of.
 */
export function weldReport(p: ImportedParams): {
  stored: number;
  referenced: number;
  welded: number;
} {
  const stored = Math.floor(p.mesh.verts.length / 3);
  const referenced = new Set(p.mesh.tris).size;
  const welded = (bodyFor(p) as { vertices?: readonly unknown[] }).vertices?.length ?? 0;
  return { stored, referenced, welded };
}

/** Draft's default STEP tolerance: the fixtures' own values, and the kernel's oracle. */
export const STEP_TOLERANCE = { modelling: 1e-7, tessellation: 0.05 } as const;

/**
 * The file's length unit as one of Draft's own six, or `null`.
 *
 * ## ⛔⛔ MATCHED ON THE FACTOR, NEVER ON THE NAME
 *
 * `lengthUnit.name` is the **raw STEP token**, and it has a space in it:
 * `"MILLI METRE"`. Rendered into a message a drafter reads *"this file was
 * drawn in MILLI METRE"* — **which looks like a typo in our software rather
 * than a fact about their file** — and it is unlocalisable besides, being a
 * word out of a file in a language nobody chose. ⚠ The kernel says so itself:
 * *"As the file names it — `MILLI METRE`, `INCH`. **For the report, not for
 * maths.**"*
 *
 * ⚠⚠ `millimetres` is the reliable key, and matching on it lets the message use
 * `baseUnitName()` — **the same table the New Drawing dialog and UNITS use,
 * which exists so two spellings of one word cannot drift apart.** The dialog
 * once said *Millimetres* while the keyword table said *Millimeters*; a seventh
 * spelling arriving out of a STEP header would be that defect from a new
 * direction.
 *
 * ⚠ `null` for a unit Draft has no word for — `MICRO METRE` is legal STEP — and
 * the caller states the FACTOR instead. **A number is true in every language.**
 */
export function stepBaseUnit(lengthUnit: unknown): BaseUnit | null {
  const mm = stepUnitFactor(lengthUnit);
  if (mm === null) return null;
  // ⚠ Exact equality is right here: these are factors a STEP file STATES, not
  // measurements, and a tolerance would let 25.4 and 25.400001 both be inches
  // while hiding that the file said something odd.
  const byFactor: Record<number, BaseUnit> = {
    1: "millimeters",
    10: "centimeters",
    1000: "meters",
    25.4: "inches",
    304.8: "feet",
  };
  return byFactor[mm] ?? null;
}

/** The file's unit factor in millimetres, for the case Draft has no word for it. */
export const stepUnitFactor = (lengthUnit: unknown): number | null => {
  const mm = (lengthUnit as { millimetres?: unknown } | null)?.millimetres;
  return typeof mm === "number" && Number.isFinite(mm) ? mm : null;
};

/**
 * Read a STEP file into solids, or say why not.
 *
 * ⚠ `plan` is filled by the manifold kernel, which is asynchronous and may not
 * have loaded. A body whose plan could not be computed is returned with an empty
 * one rather than dropped — dropping it would make a slow load look like a file
 * with nothing in it, and §6.3's rule is that unbuilt is not the same as
 * refused. The caller reports the difference.
 */
export function readStepBodies(
  text: string,
  file: string,
  /**
   * How far the triangles may sit from the surfaces, in MILLIMETRES.
   *
   * ⚠ A STEP part is machined and the default is a machinist's figure. A DWG
   * solid read through this same path (`dwgSolids.ts`) is a building, where
   * 0.05 mm put **2,281,178 triangles** on the library model — so that
   * caller states its own, and every STEP import keeps this one.
   */
  tessellation: number = STEP_TOLERANCE.tessellation,
): { ok: true; value: StepBodies } | { ok: false; refusal: unknown } {
  const tol = tolerance(STEP_TOLERANCE.modelling, tessellation);
  if (!tol.ok) return { ok: false, refusal: tol.refusal };

  const read = importStep(text, tol.value);
  if (!read.ok) return { ok: false, refusal: read.refusal };
  return { ok: true, value: stepBodiesOf(read.value.solids, read.value.report, tol.value.tessellation, file) };
}

/**
 * What `stepBodiesOf` needs of one body: the kernel's `ImportedSolid`, or a body
 * assembled from that kernel's own face meshes (`readStepOnce` in
 * `stepSurfaces.ts`). Named by what is READ, so the two sources cannot drift: a
 * field this function starts to need has to be supplied by both, or neither
 * compiles.
 */
export interface StepKernelBody {
  readonly id?: number;
  readonly name: string;
  readonly closed: boolean;
  readonly mesh: {
    readonly positions: readonly { readonly x: number; readonly y: number; readonly z: number }[];
    readonly triangles: readonly (readonly [number, number, number])[];
  };
  /** In millimetres, like the kernel's. */
  readonly worstDeviation: number;
}

/** What `stepBodiesOf` needs of the kernel's `ImportReport`, field for field. */
export interface StepKernelReport {
  readonly lengthUnit: unknown;
  readonly statedUncertainty: unknown;
  readonly tolerance: unknown;
  readonly metRequestedTolerance: boolean;
  readonly worstSurfaceDeviation: number;
  readonly facesMeshed: number;
  readonly facesRefused: number;
  readonly lost: readonly string[];
}

/**
 * The kernel's bodies as the fields Draft stores — what `readStepBodies` does
 * after its `importStep`, and what `readStepOnce` does after its single read.
 *
 * `requestedTolerance` is the caller's tessellation in millimetres, which
 * `bodiesOverTolerance` is measured against.
 */
export function stepBodiesOf(
  kernelSolids: readonly StepKernelBody[],
  r: StepKernelReport,
  requestedTolerance: number,
  file: string,
): StepBodies {
  const origin: Point3 = { x: 0, y: 0, z: 0 };
  /**
   * ⛔⛔ **THE MESH COMES BACK IN MILLIMETRES AND THE EXACT FACES DO NOT.**
   *
   * `importStep` converts the geometry with `toMm`. **`readStepFaces` parses the
   * STEP text directly and never converts** — so on `box-refkernel-inch.step` the
   * solid's mesh spanned **762** while its own exact faces spanned **30**,
   * twenty-five point four apart, inside one entity. ⚠ Two independent readers
   * of one file, each correct alone, disagreeing about what a number means —
   * **and invisible on a millimetre file, which is every fixture that existed
   * when this was written.**
   *
   * ⚠ It reached output: `engine/export/dxf.ts` writes `face.mesh`, so a DXF
   * export of an imported inch part carried face geometry 25.4× smaller than
   * the solid drawn beside it.
   *
   * ## ⚠⚠ CONVERTED THIS WAY ROUND, AND THE FIRST ATTEMPT WENT THE OTHER
   *
   * Scaling the FACES into millimetres looked equivalent and is not. **A face's
   * `surface` is held OPAQUELY and its header forbids re-deriving it** — so
   * scaling the face mesh while leaving the descriptor breaks the one invariant
   * that ties them: *every point of a cylindrical face sits at the declared
   * radius from the declared axis.* **`stepSurfaces.test.ts` caught it at a
   * worst radial error of 226**, which is the test doing exactly its job.
   *
   * ⚠ So the body mesh moves instead. **The file's own units are where the rest
   * of this path already lives** — the kernel's `StepContext.tolerance` is
   * deliberately in them, *"because every consumer measures against coordinates
   * taken straight from the file"* — and the body mesh was the outlier.
   *
   * ⚠⚠ **The REPORT's lengths remain in millimetres** — `statedUncertainty` and
   * `worstSurfaceDeviation` are converted by the kernel and stay converted.
   * Geometry is in the file's units; the report is in millimetres. **Stated
   * because the two frames now differ and nothing else says so.**
   */
  const mmPerUnit = stepUnitFactor(r.lengthUnit) ?? 1;
  const built = kernelSolids.map((s): ImportedParams => {
    const mesh = toMeshCache(s.mesh as never);
    // ⚠ BEFORE `planOfBody`, so the outline is derived in the same frame rather
    // than being converted separately and drifting from the mesh it came from.
    if (mmPerUnit !== 1)
      for (let i = 0; i < mesh.verts.length; i++) mesh.verts[i] = mesh.verts[i] / mmPerUnit;
    // ⚠ The plan is projected from the body as STORED, at the identity
    // placement, because that is the frame `plan` is defined in — `solidFootprint`
    // maps it to the world with `toWorld` on every draw.
    const plan = planOfBody(meshFaces(mesh, { x: 0, y: 0 }, 0, 0), origin) ?? [];
    // ⚠ `sourceId` carried so the exact surfaces can be matched to THIS body
    // rather than to whichever one happens to sit at the same index.
    return {
      kind: "imported",
      mesh,
      plan,
      file,
      name: s.name,
      closed: s.closed,
      ...(typeof (s as { id?: number }).id === "number" ? { sourceId: (s as { id: number }).id } : {}),
    };
  });

  // ⚠⚠ A BODY WITH NO TRIANGLES IS NOT A BODY. Its plan is empty, so it draws
  // nothing — and this repository has shipped an invisible entity twice. Every
  // NIST part produces exactly this, so it is the common case rather than a
  // corner, and it is dropped HERE rather than left for each caller to remember.
  const solids = built.filter((b) => b.mesh.tris.length > 0);
  // ⚠ Paired with `built` BY INDEX, before the filter above could shift one
  // against the other — the same map produced both.
  const bodiesOverTolerance = kernelSolids.flatMap((s, i) =>
    built[i].mesh.tris.length > 0 && s.worstDeviation > requestedTolerance
      ? [{ name: s.name, worstDeviation: s.worstDeviation }]
      : [],
  );
  // ⚠ A body with triangles whose plan is empty is invisible in the plan view.
  // Distinguished from a body with no geometry at all, which is dropped above.
  const planUnavailable = solids.some((b) => b.plan.length === 0);

  return {
    solids,
    report: {
      lengthUnit: r.lengthUnit,
      statedUncertainty: r.statedUncertainty,
      tolerance: r.tolerance,
      metRequestedTolerance: r.metRequestedTolerance,
      requestedTolerance,
      bodiesOverTolerance,
      worstSurfaceDeviation: r.worstSurfaceDeviation,
      facesMeshed: r.facesMeshed,
      facesRefused: r.facesRefused,
      lost: r.lost,
      bodiesWithoutGeometry: built.length - solids.length,
      planUnavailable,
    },
  };
}

/**
 * The bodies as entities a drawing can hold.
 *
 * ⚠ **At the FILE's own coordinates.** `at` is the origin and the mesh carries
 * the file's numbers, so a part exported at (300, 40) in its own model lands
 * there — which is what an assembly needs, and what the DXF path already does.
 * Placing bodies at a picked point instead would silently discard the one piece
 * of positional information a STEP file carries.
 *
 * ⚠ **No echo, no commit.** This turns data into entities and nothing more, so
 * the import row and any future command cannot disagree about what an imported
 * body IS — only about what they say afterwards.
 */
export function entitiesFor(
  bodies: readonly ImportedParams[],
  nextId: () => string,
  layerId: string,
): SolidEntity[] {
  return bodies.map(
    (primitive) =>
      ({
        id: nextId(),
        type: "solid",
        layerId,
        ...DEFAULT_APPEARANCE,
        at: { x: 0, y: 0 },
        rotation: 0,
        primitive,
      }) as SolidEntity,
  );
}
