import type { Entity, SolidEntity } from "./entity";
import { filletSolidMesh, fromKernelFrame } from "./fillet";
import { chamferPlan } from "./chamfer";
import { isUpright, type FilletParams, type MeshCache, type SolidPrimitive } from "./solid";

/**
 * Rebuilding, on OPEN, the filleted solids an earlier build saved wrongly
 * (decided 2026-10-03: rebuild on open).
 *
 * Until 2026-10-03 FILLET on a solid stored three defects in the file — its
 * `mesh` and `plan` are CACHED, not derived on load, so fixing the command did
 * not fix a single saved drawing:
 *
 * - **frame**: a wedge's mesh sat (L/2, W/2) off the wedge, and a revolution's
 *   stood upright where the revolution lies along local +X (`fromKernelFrame`);
 * - **plan**: the plan was cut from the already-TURNED world faces, so
 *   `solidFootprint` turned it a second time;
 * - **tilt**: the result was built field by field, without `tilt`.
 *
 * ## ⚠⚠ The detector is written to have NO false positives, and that decided its shape
 *
 * A rebuild of a CORRECT fillet is not harmless: it marks the drawing modified
 * and, worse, would restore fields from a source the drafter may have moved
 * away from. So each check reads the DEFECT's own signature, in a frame no
 * later edit can disturb — and the comparison the PM suggested first, the
 * fillet's world bounds against its source's, was rejected for that reason:
 * 3DROTATE, PROPERTIES and the grips move a fillet WITHOUT its consumed source
 * (only MOVE, ROTATE, SCALE, MIRROR and ALIGN carry it), so a correct fillet
 * turned in 3D sits nowhere near its source and would be "rebuilt" back onto it.
 *
 * - **frame** compares the fillet's LOCAL mesh with its source's LOCAL shape —
 *   both untouched by moving, turning or tilting either entity, and both scaled
 *   together by SCALE. A fillet only ever REMOVES material from these convex
 *   kinds, so every vertex of a correct one lies within its source; a wedge
 *   cornered at the origin reaches y = W where its source stops at W/2, and an
 *   upright revolution reaches past its own radius. Checked only for the two
 *   kinds that were ever misplaced.
 *
 *   ⚠ A build before fix/066-mirror-solids MIRRORED a fillet without flipping
 *   its mesh (it flipped only an extrusion's loop), so such a build could save
 *   an extrusion fillet whose mesh lies outside its own mirrored source. This
 *   detector does NOT see it — the extrusion is not checked here — and the
 *   census pins that. It was not widened to, because FILLET refused every
 *   extrusion EXTRUDE made until fix/066-extrude-closed-loop (the loop is
 *   stored closed, and the kernel read the repeated point as a zero-length
 *   side; `kernelLoop` in `fillet.ts` now drops it). ⚠ Reconsidered with that
 *   fix, and still not widened: a mis-mirrored extrusion fillet needs ONE
 *   build that both fillets an EXTRUDE extrusion and mirrors without flipping
 *   the mesh, and the fix branched from a main that already carried
 *   fix/066-mirror-solids — so no build has both. Every producer of an
 *   extrusion (EXTRUDE, PRESSPULL's `regionSolid`, the graph's extrude, a
 *   profile edit's recompute) stores the loop closed, and at the kernel pin
 *   of 2026-10-03 every fillet AND every chamfer of a closed loop was refused
 *   (measured: 0 of 48 rectangle and 0 of 60 pentagon chamfer selections).
 * - **plan** needs no source at all: a correct plan is cut from the mesh, so
 *   every plan vertex IS a mesh vertex seen from above. A twice-turned plan's
 *   vertices are the mesh's turned, and land on none — unless the turn is a
 *   symmetry of the mesh, when the drawn outline is the right one anyway.
 * - **tilt** is the old builder's own signature: it never wrote the key. A
 *   fillet with NO `tilt` beside a source that HAS one. 3DROTATE always writes
 *   one, and ALIGN clears both together, so no later edit produces the pair.
 */

export type FilletDefect = "frame" | "plan" | "tilt";

/** Kinds whose fillet was ever stored outside its source's frame. */
const MISPLACED_KINDS: readonly SolidPrimitive["kind"][] = ["wedge", "revolution"];

/**
 * What the pre-2026-10-03 builder copied from the source, field by field —
 * read off `filletCommand.ts` at 7c7676b3. Everything else it dropped.
 */
const OLD_BUILDER_COPIED: ReadonlySet<string> = new Set([
  "type",
  "layerId",
  "color",
  "linetype",
  "lineweight",
  "elevation",
  "at",
  "rotation",
]);

/** Relative to the body's size: floating noise, not geometry. */
const REL = 1e-6;

function vertsOf(m: MeshCache): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i + 2 < m.verts.length; i += 3) out.push({ x: m.verts[i], y: m.verts[i + 1], z: m.verts[i + 2] });
  return out;
}

/** Does every vertex of `mesh` lie within the source `p`, in the local frame both share? */
function withinSource(mesh: MeshCache, p: SolidPrimitive): boolean {
  const vs = vertsOf(mesh);
  if (p.kind === "wedge") {
    const s = REL * Math.max(p.length, p.width, Math.abs(p.height));
    const [hl, hw] = [p.length / 2, p.width / 2];
    // ⚠ Between the base and the top, whichever way the wedge was built: since
    // fix/066-extrude-tilted a wedge with a negative height fillets (it is
    // rounded as its upright twin, mirrored), and a correct downward fillet
    // read as `0 <= z <= height` would be "rebuilt" on every open.
    const [lo, hi] = [Math.min(0, p.height), Math.max(0, p.height)];
    return vs.every(
      (q) => Math.abs(q.x) <= hl + s && Math.abs(q.y) <= hw + s && q.z >= lo - s && q.z <= hi + s,
    );
  }
  if (p.kind === "revolution") {
    if (!Array.isArray(p.section) || !p.section.length) return true;
    const ts = p.section.map((q) => q.t as number);
    const [minT, maxT] = [Math.min(...ts), Math.max(...ts)];
    const maxR = Math.max(...p.section.map((q) => q.r as number));
    const s = REL * Math.max(maxT - minT, maxR);
    // Along local +X is along the axis; out from it is the distance from X.
    return vs.every((q) => q.x >= minT - s && q.x <= maxT + s && Math.hypot(q.y, q.z) <= maxR + s);
  }
  return true;
}

/** Is every plan vertex the plan view of some mesh vertex? */
function planOnMesh(p: FilletParams): boolean {
  const vs = vertsOf(p.mesh);
  if (!vs.length) return true;
  const xs = vs.map((q) => q.x);
  const ys = vs.map((q) => q.y);
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const tol = REL * Math.max(extent, Number.MIN_VALUE);
  // A grid of cell `tol`, searched with its neighbours, so a vertex on a cell
  // boundary is still found.
  const cell = (v: number) => Math.floor(v / tol);
  const grid = new Set<string>();
  for (const q of vs) grid.add(`${cell(q.x)},${cell(q.y)}`);
  const near = (x: number, y: number) => {
    const [cx, cy] = [cell(x), cell(y)];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (grid.has(`${cx + dx},${cy + dy}`)) return true;
    return false;
  };
  return p.plan.every((loop) => loop.every((q) => near(q.x, q.y)));
}

/** What is wrong with this fillet, by the old builder's signatures — empty when nothing is. */
export function filletDefects(fillet: SolidEntity, source: SolidEntity | undefined): FilletDefect[] {
  const p = fillet.primitive;
  if (p.kind !== "fillet") return [];
  const out: FilletDefect[] = [];
  if (source?.type === "solid" && MISPLACED_KINDS.includes(source.primitive.kind) && !withinSource(p.mesh, source.primitive)) {
    out.push("frame");
  }
  if (!planOnMesh(p)) out.push("plan");
  if (source?.type === "solid" && fillet.tilt === undefined && !isUpright(source.tilt)) out.push("tilt");
  return out;
}

/** The fillet `e`, rebuilt — mesh, plan and the fields the old builder dropped. */
function rebuilt(e: SolidEntity, p: FilletParams, defects: readonly FilletDefect[], source: SolidEntity | undefined): SolidEntity {
  let mesh = p.mesh;
  if (source) {
    // ⚠ From the SOURCE and the stored radius, as the command builds it.
    const again = filletSolidMesh(source.primitive, p.radius);
    if (again.ok) mesh = again.mesh;
    else if (defects.includes("frame")) {
      // The kernel no longer accepts it: the stored mesh IS the kernel's body,
      // in the kernel's frame, so moving it into Draft's is exact.
      const v = vertsOf(p.mesh).map((q) => fromKernelFrame(source.primitive, q));
      mesh = { verts: v.flatMap((q) => [q.x, q.y, q.z]), tris: [...p.mesh.tris] };
    }
  }
  /**
   * ⚠⚠ **Only the fields the old builder DROPPED, and only where the fillet
   * still has none.** It copied `OLD_BUILDER_COPIED` from the source, so any
   * difference there since is the drafter's — an absent `elevation` is one
   * 3DROTATE wrote, not one the builder lost — and restoring it would undo an
   * edit to repair a file. Everything else it never wrote, so a value on the
   * fillet now is the drafter's too, and an absent one is the builder's loss.
   */
  const restored: Record<string, unknown> = {};
  if (source) {
    const { id: _i, primitive: _p, consumedBy: _c, hidden: _h, ...fields } = source;
    for (const [k, v] of Object.entries(fields)) {
      if (OLD_BUILDER_COPIED.has(k)) continue;
      if ((e as unknown as Record<string, unknown>)[k] === undefined) restored[k] = v;
    }
  }
  // `restored` holds only keys `e` has no value for, so it may go last.
  return { ...e, ...(restored as Partial<SolidEntity>), primitive: { ...p, mesh, plan: chamferPlan(mesh) } };
}

/**
 * Every filleted solid in `entities` that an earlier build saved wrongly,
 * rebuilt. The source is looked for in the SAME list — a fillet consumes a
 * source in its own space or block.
 */
export function rebuildOldFillets(entities: readonly Entity[]): { entities: Entity[]; rebuilt: number } {
  const byId = new Map<string, Entity>();
  for (const e of entities) if (e && typeof e === "object") byId.set(e.id, e);
  let count = 0;
  const out = entities.map((e) => {
    if (!e || e.type !== "solid" || e.primitive?.kind !== "fillet") return e;
    const p = e.primitive;
    if (!p.mesh || !Array.isArray(p.mesh.verts) || !Array.isArray(p.plan)) return e;
    const s = byId.get(p.sourceId);
    const source = s && s.type === "solid" ? s : undefined;
    const defects = filletDefects(e, source);
    if (!defects.length) return e;
    count++;
    return rebuilt(e, p, defects, source);
  });
  return { entities: out, rebuilt: count };
}
