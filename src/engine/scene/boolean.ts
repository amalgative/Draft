import { t } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { ManifoldToplevel } from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { Entity } from "./entity";
import type { Point } from "../geometry/vec";
import type { BooleanOp, CutPlane, MeshCache, Point3 } from "./solid";

/**
 * Mesh booleans (spec.md §16.12).
 *
 * Its own module for the reason `profile.ts`, `revolve.ts`, `sweep.ts` and
 * `loft.ts` are: the command evaluates a boolean with it and §3.10's recompute
 * pass re-evaluates one with it, so the two cannot disagree about what a boolean
 * IS or about which inputs it refuses.
 *
 * **The kernel is `manifold` (Apache-2.0), and it is WebAssembly**, which makes
 * this the first geometry in Draft that cannot simply be computed. Everything
 * about the module below — the lazy load, the resident singleton, the refusal
 * when it is not there yet — exists to keep that fact from leaking into the
 * synchronous recompute pass that undo depends on (`plan.md` §3.10).
 */

/**
 * What a boolean produced. Every case here is a sentence of §16.12 — the failure
 * modes of a mesh boolean are real, and the section specifies each one because
 * "producing a plausible-looking wrong result is how a 3D tool loses trust".
 */
export type BooleanOutcome =
  | { kind: "solid"; mesh: MeshCache; plan: Point[][] }
  /** The operation removed everything. It is not silently a no-op. */
  | { kind: "empty" }
  /** The operands do not overlap, so there is nothing to do to them. */
  | { kind: "noop" }
  | { kind: "refused"; reason: string };

// --- the kernel ------------------------------------------------------------

let resident: ManifoldToplevel | null = null;
let loading: Promise<ManifoldToplevel> | null = null;

/**
 * The kernel, if it is already in memory — otherwise null.
 *
 * **Synchronous, deliberately.** `Drawing.propagate` runs inside the mutation so
 * that undo needs no bookkeeping of its own, and it cannot await anything. A
 * boolean whose kernel is not resident keeps its cached mesh, which is the same
 * rule an extrusion follows when its profile has gone: the last good geometry
 * stays rather than the solid emptying itself.
 */
export const kernel = (): ManifoldToplevel | null => resident;

/**
 * Load the kernel, once. Commands await this before they evaluate anything, so
 * by the time a drawing contains a boolean at all, `kernel()` answers.
 *
 * **Imported DYNAMICALLY**, the way the 3D pane imports three.js: this module is
 * reached from `Drawing` itself, so a static import would put the kernel's glue
 * into the main bundle for every drawing that never makes a boolean. A drafter
 * who only draws in 2D should not pay for a mesh kernel.
 *
 * The `.wasm` is fetched by URL in the browser and found next to its own JS in
 * Node — emscripten resolves it relative to the module, which is right until a
 * bundler moves the module, which is exactly what Vite does.
 */
export async function loadKernel(): Promise<ManifoldToplevel> {
  if (resident) return resident;
  loading ??= import("manifold-3d")
    .then(({ default: Module }) =>
      Module(typeof document === "undefined" ? undefined : { locateFile: () => wasmUrl }),
    )
    .then((m) => {
      m.setup();
      resident = m;
      return m;
    });
  return loading;
}

// --- what may be an operand ------------------------------------------------

/**
 * Why an entity cannot be a boolean operand, or null if it can.
 *
 * A REASON rather than a boolean, as `profileRefusal` is. §16.12 singles out
 * SURFACES because they are the case a drafter will actually hit: a thickened
 * entity (§16.8) looks solid in a shaded view and has no volume at all.
 */
export function operandRefusal(e: Entity): string | null {
  if (e.type === "solid") return null;
  if (e.thickness !== undefined && e.thickness !== 0) {
    return t("boolean.refuse.thickened");
  }
  // ⚠ The type is a PARENTHETICAL now, not "a ${type}" — French needs *un
  // solide* but *une polyligne*, and no article in the catalogue fits both.
  // The ruling: reword the English so the noun stops governing agreement.
  return t("boolean.refuse.notSolid", { type: entityTypeName(e.type) });
}

// --- conversion ------------------------------------------------------------

/**
 * Draft's faces as an indexed mesh in a local frame, with coincident corners
 * WELDED.
 *
 * Welding is not an optimisation — it is what makes the mesh manifold. The
 * kernel defines an edge by the vertex INDICES it joins, so two faces that meet
 * along an edge have to name the same two vertices; `solidFaces` emits
 * independent loops, whose shared corners are equal in value and separate in
 * identity. Unwelded, every solid Draft can build is a cloud of loose triangles
 * with no inside, and every boolean refuses.
 *
 * Welding on EXACT equality, which sounds fragile and is not: the generators
 * compute each shared corner from the same expression, so the bits agree. A
 * tolerance would be the fragile choice — it would silently weld two vertices
 * that a thin wall keeps apart, and produce a body with a hole where the wall
 * was. Anything that fails to weld shows up as a non-manifold refusal naming the
 * solid, which is §16.12's specified behaviour rather than a wrong answer.
 *
 * The frame matters too: `vertProperties` is FLOAT32, so a body at survey
 * coordinates would lose about a tenth of a unit to rounding before the boolean
 * even ran. Subtracting the origin first keeps the numbers small, and the result
 * is stored in that same frame — which is where every other operation solid
 * keeps its cache anyway.
 */
function toMesh(
  wasm: ManifoldToplevel,
  faces: readonly Point3[][],
  origin: Point3,
): InstanceType<ManifoldToplevel["Mesh"]> {
  const index = new Map<string, number>();
  const verts: number[] = [];
  const tris: number[] = [];

  const vertexAt = (p: Point3): number => {
    const x = p.x - origin.x;
    const y = p.y - origin.y;
    const z = p.z - origin.z;
    const key = `${x},${y},${z}`;
    const found = index.get(key);
    if (found !== undefined) return found;
    const id = verts.length / 3;
    verts.push(x, y, z);
    index.set(key, id);
    return id;
  };

  for (const f of faces) {
    if (f.length < 3) continue;
    const corners = f.map(vertexAt);
    // Fanned from the first corner, which is how every other consumer of these
    // faces triangulates them — `solidFaces` promises convex loops of 3 or 4.
    for (let i = 1; i + 1 < corners.length; i++) {
      tris.push(corners[0], corners[i], corners[i + 1]);
    }
  }

  return new wasm.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(verts),
    triVerts: new Uint32Array(tris),
  });
}

/** The kernel's mesh as the plain arrays an entity can hold and a file can carry. */
function fromManifold(m: { getMesh: () => { vertProperties: Float32Array; triVerts: Uint32Array } }): MeshCache {
  const mesh = m.getMesh();
  return { verts: [...mesh.vertProperties], tris: [...mesh.triVerts] };
}

/**
 * The result's plan outline, as loops — the kernel's own projection rather than
 * anything derived from the mesh here.
 *
 * §16.12's results are the first solids whose plan silhouette is not a curve
 * anybody wrote down: a cut cylinder's outline is neither of its operands'. The
 * kernel projects the body exactly, and a projection is a set of LOOPS, which is
 * the shape `solidFootprint` has taken since the torus.
 */
function planOf(section: { toPolygons: () => [number, number][][] }): Point[][] {
  return section.toPolygons().map((poly) => {
    const loop = poly.map(([x, y]) => ({ x, y }));
    // Closed explicitly, as every other footprint is: the consumers walk i, i+1.
    if (loop.length) loop.push({ ...loop[0] });
    return loop;
  });
}

// --- the operation ---------------------------------------------------------

/**
 * Volumes closer than this FRACTION of the body are the same volume.
 *
 * ⚠⚠ **This was an absolute `1e-6`, and an absolute epsilon has a unit it never
 * stated.** Draft stores unitless drawing units; what `1e-6` means physically
 * depends entirely on `$INSUNITS`. In a millimetre drawing it is a millionth of a
 * cubic millimetre and irrelevant. In a METRE drawing it is a cubic millimetre —
 * and volume scales as the cube, so the exposure is severe.
 *
 * Measured before this was relative: **a cube 0.012 units across, subtracted in
 * half, came back as a no-op** — the drafter told "the solids do not overlap,
 * both left as they were", which is false. In a metre drawing that is a 12 mm
 * feature: a bolt hole, a chamfer, a service penetration.
 *
 * ⚠ Found by running a geometry-kernel report against Draft rather than agreeing
 * with it. That session had found the same shape in its STEP reader — a
 * tessellation tolerance silently applied in the file's own unit — and named the
 * general form: **a number is only meaningful with its frame, and the frame is
 * the part that goes unsaid.**
 */
const SAME_VOLUME_RELATIVE = 1e-9;

/** The volume below which a change to `body` is not a change at all. */
const sameVolumeAs = (body: number): number => Math.abs(body) * SAME_VOLUME_RELATIVE;

/**
 * Evaluate a boolean over the operands' world-space faces, in the frame of
 * `origin`.
 *
 * Every outcome is one of §16.12's sentences, decided here rather than in the
 * command, so that the command and the recompute pass cannot come to different
 * conclusions about the same geometry.
 */
export function evaluateBoolean(
  /** SLICE is not one of these: it takes a plane rather than operands, and has
   * `evaluateSlice` to itself. Excluded in the type so the split cannot be
   * forgotten at a call site. */
  op: Exclude<BooleanOp, "slice">,
  operands: readonly (readonly Point3[][])[],
  origin: Point3,
  /**
   * For SUBTRACT: how many leading operands form the body being cut INTO. §16.12
   * prompts for both sides in the plural, so each side is a group that is unioned
   * before the cut — three walls with one opening taken out of all of them is one
   * result, not three. Union and intersection ignore it.
   */
  targets = 1,
): BooleanOutcome {
  const wasm = resident;
  if (!wasm) return { kind: "refused", reason: t("boolean.refuse.kernelLoading") };
  if (operands.length < 2) {
    return { kind: "refused", reason: t("boolean.refuse.needTwo") };
  }

  // **The kernel THROWS on a bad body**, rather than handing one back for
  // `status()` to be asked about. That matters more here than it would in a
  // command: this function is also called from inside `Drawing.propagate`, which
  // runs within the mutation, so an escaping error would abandon a half-applied
  // edit. Every path out of here is a value.
  try {
    const bodies: InstanceType<ManifoldToplevel["Manifold"]>[] = [];
    for (const faces of operands) {
      const body = wasm.Manifold.ofMesh(toMesh(wasm, faces, origin));
      const status = body.status();
      if (status !== "NoError") return { kind: "refused", reason: reasonFor(status) };
      bodies.push(body);
    }

    // The body a SUBTRACT is cutting into, which is what the no-op test below
    // compares against — and for the other two, simply the first operand.
    const split = Math.max(1, Math.min(targets, bodies.length - 1));
    const first = op === "subtract" ? wasm.Manifold.union(bodies.slice(0, split)) : bodies[0];
    const result =
      op === "union"
        ? wasm.Manifold.union(bodies)
        : op === "intersect"
          ? wasm.Manifold.intersection(bodies)
          : wasm.Manifold.difference([first, wasm.Manifold.union(bodies.slice(split))]);

    if (result.status() !== "NoError") {
      return { kind: "refused", reason: reasonFor(result.status()) };
    }

    // §16.12 distinguishes these two, and the difference is what the drafter has
    // to do next. Nothing left because it was all cut away is a RESULT; nothing
    // to cut in the first place is a no-op that must leave the operands alone.
    if (untouched(op, first, result)) return { kind: "noop" };
    if (result.isEmpty()) return { kind: "empty" };

    return { kind: "solid", mesh: fromManifold(result), plan: planOf(result.project()) };
  } catch (err) {
    return { kind: "refused", reason: reasonFor(String((err as Error)?.message ?? err)) };
  }
}

/**
 * One body's plan outline, projected by the kernel.
 *
 * ⚠⚠ **This is what makes an IMPORTED solid visible.** §7.5b's renderer draws a
 * solid by walking its footprint loops, and a mesh body's footprint is the
 * cached `plan` — so a body that arrives without one is drawn as nothing at all,
 * with every test green. `BooleanParams.plan` says why nothing downstream can
 * recover it: a mesh body's outline is not any operand's curve, and the only
 * thing that knows it is the kernel, which is asynchronous.
 *
 * ⚠ **Here rather than in the importer, because this file is the one place that
 * touches the wasm kernel.** An importer reaching for `resident` directly would
 * be a second place that has to know whether the kernel has loaded.
 *
 * ⚠ **`null` is "could not", not "empty".** A caller cannot tell a body with no
 * outline from a kernel that has not loaded if both come back as `[]`, and the
 * two need different handling — one is a defect and the other is a wait.
 */
export function planOfBody(faces: readonly Point3[][], origin: Point3): Point[][] | null {
  const wasm = resident;
  if (!wasm) return null;
  try {
    const body = wasm.Manifold.ofMesh(toMesh(wasm, faces, origin));
    if (body.status() !== "NoError") return null;
    return planOf(body.project());
  } catch {
    // A throw here is a body the kernel would not build. The caller reports it
    // as a refusal; it is not this function's place to phrase one.
    return null;
  }
}

/**
 * Cut a body with a plane and keep the side its normal points into — §16.13's
 * SLICE, which is an intersection with a half-space and so is evaluated here
 * beside the other three.
 *
 * The plane is given in the same frame as `origin`, which is the result's own,
 * so a body that has been moved since it was sliced re-cuts along the same plane
 * rather than along one that has stayed behind in world space.
 */
export function evaluateSlice(
  faces: readonly Point3[][],
  origin: Point3,
  plane: CutPlane,
): BooleanOutcome {
  const wasm = resident;
  if (!wasm) return { kind: "refused", reason: t("boolean.refuse.kernelLoading") };

  try {
    const body = wasm.Manifold.ofMesh(toMesh(wasm, faces, origin));
    if (body.status() !== "NoError") {
      return { kind: "refused", reason: reasonFor(body.status()) };
    }
    const n = plane.normal;
    const result = body.trimByPlane([n.x, n.y, n.z], plane.offset);
    if (result.status() !== "NoError") {
      return { kind: "refused", reason: reasonFor(result.status()) };
    }
    // The two ends of §16.13's cut, told apart the way §16.12 tells its own
    // apart: a plane that misses the body entirely leaves it untouched, and one
    // that passes wholly outside on the other side removes all of it. Neither is
    // an error, and neither is a solid.
    if (Math.abs(result.volume() - body.volume()) < sameVolumeAs(body.volume()))
      return { kind: "noop" };
    if (result.isEmpty()) return { kind: "empty" };
    return { kind: "solid", mesh: fromManifold(result), plan: planOf(result.project()) };
  } catch (err) {
    return { kind: "refused", reason: reasonFor(String((err as Error)?.message ?? err)) };
  }
}

/** One pair of bodies that overlap, and the overlap itself. */
export interface Clash {
  /** Indices into the array `interferences` was given. */
  a: number;
  b: number;
  /** How much solid the two share. The number that says how bad it is. */
  volume: number;
  mesh: MeshCache;
  plan: Point[][];
}

/**
 * Every overlapping PAIR among the given bodies — §16.12's INTERFERE.
 *
 * Pairwise and not an n-way intersection, and that is the whole content of the
 * command: a duct clashing with two separate beams is TWO problems for two
 * trades, and the volume common to all three is usually nothing at all. Asking
 * for the n-way answer would report "no interference" on a model full of them.
 *
 * `checkWithin` decides whether the first `split` bodies are checked against
 * EACH OTHER or only against the rest. Two selection sets is how a drafter asks
 * "does any of the structure hit any of the services" without being told that the
 * structure hits itself at every joint, which is true and not a clash.
 *
 * Nothing here modifies anything: the caller gets meshes and volumes and decides
 * what to do with them, which is what "non-destructive" means (§16.12).
 */
export function interferences(
  operands: readonly (readonly Point3[][])[],
  origin: Point3,
  split = operands.length,
  checkWithin = true,
): Clash[] | { refused: string } {
  const wasm = resident;
  if (!wasm) return { refused: t("boolean.refuse.kernelLoading") };
  if (operands.length < 2) return { refused: t("boolean.refuse.clashNeedTwo") };

  try {
    const bodies = operands.map((faces) => wasm.Manifold.ofMesh(toMesh(wasm, faces, origin)));
    for (const body of bodies) {
      if (body.status() !== "NoError") return { refused: reasonFor(body.status()) };
    }

    const clashes: Clash[] = [];
    for (let i = 0; i < bodies.length; i++) {
      // With two sets, `i` runs over the first and `j` over the second only. With
      // one set, every unordered pair exactly once — a clash of A with B is the
      // same clash as B with A, and reporting it twice doubles the count a
      // coordinator is trying to drive to zero.
      if (!checkWithin && i >= split) break;
      const from = checkWithin ? i + 1 : split;
      for (let j = from; j < bodies.length; j++) {
        const shared = wasm.Manifold.intersection([bodies[i], bodies[j]]);
        if (shared.status() !== "NoError" || shared.isEmpty()) continue;
        const volume = shared.volume();
        // Bodies that merely TOUCH share a face and no volume, and a wall sitting
        // on a slab touches it everywhere. Reporting that as a clash would bury
        // the real ones, so contact is not interference.
        // ⚠ Relative to the SMALLER body, not to an absolute figure: a shared
        // volume matters in proportion to the things sharing it, and a fixed
        // epsilon calls a real clash between two small parts "contact".
          if (volume <= sameVolumeAs(Math.min(bodies[i]!.volume(), bodies[j]!.volume())))
            continue;
        clashes.push({
          a: i,
          b: j,
          volume,
          mesh: fromManifold(shared),
          plan: planOf(shared.project()),
        });
      }
    }
    // Worst first: a coordination list is worked from the top, and the biggest
    // overlap is both the most likely to be a real modelling error and the most
    // expensive to leave in.
    return clashes.sort((x, y) => y.volume - x.volume);
  } catch (err) {
    return { refused: reasonFor(String((err as Error)?.message ?? err)) };
  }
}

/**
 * The outline where a HORIZONTAL plane cuts a body — §16.13's SECTION.
 *
 * Horizontal, and not by omission. §16.1 made every 2D entity planar with an
 * elevation, so a curve lying in a vertical plane is not expressible as Draft
 * geometry at all; the section of a body at a LEVEL is, and it is the one a
 * drafter wants most, being a floor plan cut through the model.
 *
 * Returns loops in world XY, or null when the plane misses the body — an empty
 * cut is not an error, it is the answer.
 */
export function sectionAt(
  faces: readonly Point3[][],
  origin: Point3,
  level: number,
): Point[][] | null {
  const wasm = resident;
  if (!wasm) return null;
  try {
    const body = wasm.Manifold.ofMesh(toMesh(wasm, faces, origin));
    if (body.status() !== "NoError") return null;
    const loops = planOf(body.slice(level - origin.z));
    if (!loops.length) return null;
    // Back into world XY: the cut was taken in the body's own frame, for the
    // same single-precision reason everything else here is.
    return loops.map((loop) => loop.map((q) => ({ x: q.x + origin.x, y: q.y + origin.y })));
  } catch {
    return null;
  }
}

/**
 * §16.12's refusal wording for whatever the kernel said.
 *
 * "Non-manifold input is refused, with the reason" — and the reason has to be
 * one a drafter can act on, so it says what is wrong with the body rather than
 * quoting an error code at them.
 */
function reasonFor(status: string): string {
  return /manifold/i.test(status)
    ? t("boolean.refuse.notClosed")
    : t("boolean.refuse.kernelFailed", { status });
}

/**
 * Did a SUBTRACT or an INTERSECT leave its target exactly as it was?
 *
 * That is §16.12's no-overlap case, and it is reported rather than committed:
 * consuming two solids into a result identical to one of them leaves the drafter
 * with an undo to work out. A union always changes something, so it never
 * applies there.
 */
function untouched(
  op: Exclude<BooleanOp, "slice">,
  first: { volume: () => number },
  result: { volume: () => number },
): boolean {
  // A switch rather than two early returns, so each operation's answer is
  // decided rather than inherited from whichever test happens to fall through —
  // and so a fourth operation cannot be added without one.
  switch (op) {
    case "union":
      // A union always changes something. Even one solid entirely inside
      // another has become part of a single body, which is a real result and
      // must not be reported as nothing having happened.
      return false;
    case "subtract":
      return Math.abs(result.volume() - first.volume()) < sameVolumeAs(first.volume());
    case "intersect":
      // Nothing in common. An intersection that returns the WHOLE of its target
      // is not a no-op — the target really does lie inside the others.
      return result.volume() < sameVolumeAs(first.volume());
  }
}
