import { isWorldNormal, sameNormal, type Point3 } from "../geometry/plane";
import { normalOf, type Entity, type SolidEntity } from "./entity";
import { profileBase, profileLoop } from "./profile";
import { rederivedFromSources } from "./rederive";
import { isUpright, type MeshCache, type ProfilePoint } from "./solid";
import { farSideSectionBefore066 } from "./revolve";
import { chamferPlan } from "./chamfer";
import { intoSolidFrame, solidOnPlane } from "./solidOnPlane";
import { pathOf } from "./sweep";

/**
 * Rebuilding, on OPEN, the solids an earlier build made UPRIGHT from an outline
 * on a TILTED plane (decided 2026-10-06: rebuild on open, as old fillets are).
 *
 * Until fix/066-extrude-tilted, EXTRUDE, REVOLVE, SWEEP, LOFT and PRESSPULL of
 * an outline drawn on a tilted UCS built the body standing straight up in
 * plan, at the outline's IN-PLANE coordinates, with the outline's elevation —
 * the right body in the plane's own terms, never put on the plane.
 *
 * ## The signature, and why it has no false positives
 *
 * **An operation solid that is UPRIGHT, whose source plane is TILTED** — the
 * profile it consumes (EXTRUDE, REVOLVE), the first section it consumes (LOFT),
 * or the path it follows (SWEEP: the body goes on the PATH's plane). Today's
 * builders put every such body on that plane, so it carries a tilt; and every
 * edit that carries the sources turns both together (MOVE, ROTATE, MIRROR,
 * SCALE, COPY — and 3DROTATE and ALIGN refuse an operation solid whose outline
 * they would turn out of its plane), so no later edit makes the pair either. The census in
 * `profileSolidRebuildOnOpen.test.ts` is the proof, kind by kind, frame by frame.
 *
 * ⚠ A source that is gone, or no longer consumed by THIS solid, names nothing:
 * the solid is detached and keeps what it is.
 *
 * ## The rebuild
 *
 * From the KEPT sources, as today's builder builds: the base point from the
 * outline (EXTRUDE, LOFT) or the path (SWEEP), or the stored axis origin
 * (REVOLVE, which no outline names), put on the source's plane at its
 * elevation (`solidOnPlane`), and every cache re-read through the regenerate's
 * own function (`rederivedFromSources`). Every other field — layer, colour,
 * material, the height, the slide and taper, the bearing — is the solid's own
 * and is kept.
 *
 * A FILLET or CHAMFER built on such a solid copied its placement, and its mesh
 * lies in the source's local frame, which the rebuild does not change — so one
 * still sitting exactly where its source sat is moved with it and counted.
 */

/** The plane an old builder should have put `e` on, and the level along its normal — or null. */
function sourcePlane(e: SolidEntity, get: (id: string) => Entity | undefined): { normal: Point3; level: number } | null {
  const p = e.primitive;
  const consumed = (id: string) => {
    const s = get(id);
    return s && s.type !== "solid" && s.consumedBy === e.id ? s : undefined;
  };
  if ((p.kind === "extrusion" && !p.region) || p.kind === "revolution") {
    const profile = consumed(p.profileId);
    return profile ? { normal: normalOf(profile), level: profile.elevation ?? 0 } : null;
  }
  if (p.kind === "loft") {
    const first = p.sections[0] && consumed(p.sections[0].id);
    return first ? { normal: normalOf(first), level: first.elevation ?? 0 } : null;
  }
  if (p.kind === "sweep") {
    const profile = consumed(p.profileId);
    const path = get(p.pathId);
    if (!profile || !path || path.type === "solid") return null;
    // The level `sweepFrom` takes: the profile's when the two are parallel.
    const level = sameNormal(normalOf(profile), normalOf(path)) ? profile.elevation : path.elevation;
    return { normal: normalOf(path), level: level ?? 0 };
  }
  return null;
}

/** Is `e` a body an earlier build stood upright from an outline on a tilted plane? */
export function isOldUprightProfileSolid(e: Entity, get: (id: string) => Entity | undefined): e is SolidEntity {
  if (!e || e.type !== "solid" || !e.primitive || !isUpright(e.tilt)) return false;
  const plane = sourcePlane(e, get);
  return !!plane && !isWorldNormal(plane.normal);
}

/** `e` rebuilt from its kept sources on their plane — today's body. */
function rebuiltFromSources(e: SolidEntity, get: (id: string) => Entity | undefined): SolidEntity {
  const plane = sourcePlane(e, get)!;
  const p = e.primitive;
  // ⚠ For EXTRUDE and LOFT `at` is only the frame's origin: the re-derived
  // cache is the outline relative to it, so the body lands on the outline
  // whatever `at` is — keeping the old one is an EQUIVALENT mutant for the
  // geometry (measured). It is taken from the outline so the solid's grips and
  // the centre ROTATE and SCALE offer are where today's builder puts them.
  let at = e.at;
  if (p.kind === "extrusion") {
    const loop = profileLoop(get(p.profileId));
    if (loop) at = profileBase(loop);
  } else if (p.kind === "loft") {
    const loop = profileLoop(get(p.sections[0]!.id));
    if (loop) at = profileBase(loop);
  } else if (p.kind === "sweep") {
    const route = pathOf(get(p.pathId));
    if (route) at = { ...route.points[0]! };
  }
  const { tilt: _t, ...rest } = e;
  const placed = solidOnPlane({ ...rest, at, elevation: plane.level }, plane.normal, plane.level);
  return rederivedFromSources(placed, get) ?? placed;
}

/** Same placement, field for field — so a consumer that has not moved since is recognised. */
const samePlacement = (a: SolidEntity, b: SolidEntity): boolean =>
  a.at.x === b.at.x &&
  a.at.y === b.at.y &&
  (a.elevation ?? 0) === (b.elevation ?? 0) &&
  a.rotation === b.rotation &&
  isUpright(a.tilt) === isUpright(b.tilt);

/**
 * Every old upright profile solid in `entities` rebuilt on its source's plane,
 * and every fillet or chamfer still sitting on one moved with it. The sources
 * are looked for in the SAME list — a solid consumes sources in its own space
 * or block.
 *
 * ⚠ Run AFTER `rebuildOldFillets` (`deserialize` says why): a fillet moved off
 * its source and left here would otherwise read to that repair as one that
 * lost its source's tilt.
 */
export function rebuildOldProfileSolids(entities: readonly Entity[]): { entities: Entity[]; rebuilt: number } {
  const byId = new Map<string, Entity>();
  for (const e of entities) if (e && typeof e === "object") byId.set(e.id, e);
  const get = (id: string) => byId.get(id);
  const replaced = new Map<string, { before: SolidEntity; after: SolidEntity }>();
  for (const e of entities) {
    if (!isOldUprightProfileSolid(e, get)) continue;
    replaced.set(e.id, { before: e, after: rebuiltFromSources(e, get) });
  }
  if (!replaced.size) return { entities: entities as Entity[], rebuilt: 0 };
  let count = replaced.size;
  const out = entities.map((e) => {
    const r = replaced.get(e?.id);
    if (r) return r.after;
    if (!e || e.type !== "solid" || (e.primitive?.kind !== "fillet" && e.primitive?.kind !== "chamfer")) return e;
    const src = replaced.get(e.primitive.sourceId);
    if (!src || !samePlacement(e, src.before)) return e;
    count++;
    const { tilt: _t, ...rest } = e;
    const { at, elevation, rotation, tilt } = src.after;
    const moved: SolidEntity = { ...rest, at: { ...at }, rotation, ...(tilt ? { tilt } : {}) };
    if (elevation === undefined) delete moved.elevation;
    else moved.elevation = elevation;
    return moved;
  });
  return { entities: out, rebuilt: count };
}

// ── REVOLVE flipped end for end (decided 2026-10-06: rebuild on open) ───────

/**
 * Until fix/066-tilted-followups, REVOLVE of a profile on the RIGHT of its axis
 * stored its section by the old far-side rule (`farSideSectionBefore066`): `t`
 * measured along the axis turned round, the body built along the axis it had —
 * so the solid stood flipped end for end along its axis, not through its own
 * profile. Every regenerate re-read it by the same rule, so a file saved by
 * those builds holds that section for whatever its profile is now.
 *
 * ## The signature
 *
 * **A revolution whose CONSUMED profile, read as the regenerate reads it, gives
 * the old rule's far-side section — and whose stored section IS that one.**
 * Today's `sectionOf` stores the far side as `(t, −r)` in reversed order; the
 * old rule's `(−t, −r)` in the profile's order is a different list, so no
 * revolve this build makes matches — the census in
 * `revolveRebuildOnOpen.test.ts` is the proof. A profile on the near side gives
 * no old section at all, and the two rules agree there.
 *
 * ⚠ A body the old rule happened to get right — a profile symmetric along the
 * axis about the axis origin, whose flip is itself — is NOT named: its two
 * sections are one set of points, and rebuilding it would mark a drawing
 * modified for nothing.
 *
 * ⚠ A revolution whose profile is gone is detached and cannot be told: its
 * section names no profile to compare it with. It keeps what it is.
 */

/** Relative to the section's size: floating noise, not geometry. */
const REL = 1e-9;

function sizeOf(section: readonly ProfilePoint[]): number {
  return Math.max(1, ...section.map((q) => Math.max(Math.abs(q.t), Math.abs(q.r))));
}

/** Are two sections the same list of points? */
const sameList = (a: readonly ProfilePoint[], b: readonly ProfilePoint[], tol: number): boolean =>
  a.length === b.length && a.every((q, i) => Math.abs(q.t - b[i]!.t) <= tol && Math.abs(q.r - b[i]!.r) <= tol);

/** Are two sections the same SET of points — one body of revolution, whatever the order? */
const sameSet = (a: readonly ProfilePoint[], b: readonly ProfilePoint[], tol: number): boolean =>
  a.length === b.length && a.every((q) => b.some((r) => Math.abs(q.t - r.t) <= tol && Math.abs(q.r - r.r) <= tol));

/** The old rule's section for `e`'s consumed profile, or null when it has none. */
function oldRuleSection(e: SolidEntity, get: (id: string) => Entity | undefined): ProfilePoint[] | null {
  const p = e.primitive;
  if (p.kind !== "revolution" || !Array.isArray(p.section)) return null;
  const profile = get(p.profileId);
  if (!profile || profile.type === "solid" || profile.consumedBy !== e.id) return null;
  const loop = profileLoop(profile);
  if (!loop) return null;
  return farSideSectionBefore066(intoSolidFrame(e, profile, loop), e.at, e.rotation);
}

/** Is `e` a REVOLVE an earlier build stored flipped end for end along its axis? */
export function isOldFlippedRevolve(e: Entity, get: (id: string) => Entity | undefined): e is SolidEntity {
  if (!e || e.type !== "solid" || e.primitive?.kind !== "revolution") return false;
  const old = oldRuleSection(e, get);
  if (!old) return false;
  const stored = e.primitive.section;
  const tol = REL * sizeOf(stored);
  if (!sameList(stored, old, tol)) return false;
  // The body today's rule makes — the same set of points is the same body.
  const today = rederivedFromSources(e, get);
  return !!today && today.primitive.kind === "revolution" && !sameSet(today.primitive.section, stored, tol);
}

/** The local x range of a mesh — along a revolution's axis. */
function xRange(m: MeshCache): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < m.verts.length; i += 3) {
    lo = Math.min(lo, m.verts[i]!);
    hi = Math.max(hi, m.verts[i]!);
  }
  return [lo, hi];
}

/** A mesh mirrored in its local x — along a revolution's axis — still facing out. */
function flippedAlongAxis(m: MeshCache): MeshCache {
  const verts = m.verts.map((v, i) => (i % 3 === 0 ? -v : v));
  const tris: number[] = [];
  for (let t = 0; t + 2 < m.tris.length; t += 3) tris.push(m.tris[t]!, m.tris[t + 2]!, m.tris[t + 1]!);
  return { verts, tris };
}

/**
 * Every old flipped REVOLVE in `entities` rebuilt by today's rule
 * (`rederivedFromSources`), and every FILLET of one flipped with it.
 *
 * ⚠ A fillet's mesh is in its source's local frame, with the axis along local
 * x through the origin, and the old body is today's mirrored in that x — so the
 * fillet of the one is the fillet of the other mirrored the same way, exactly,
 * with no kernel run. It is flipped only when its mesh lies along the OLD
 * body's extent and not along today's: a fillet made from a correct source is
 * left alone. It is flipped wherever it stands, because its SHAPE is in its own
 * frame. (A chamfer cannot be on a revolution: CHAMFERSOLID refuses one.)
 *
 * ⚠ Run after the other two repairs: a revolution stood upright on a tilted
 * plane AND flipped is rebuilt whole by `rebuildOldProfileSolids`, through
 * today's rule, and is not named here again.
 */
export function rebuildOldFlippedRevolves(entities: readonly Entity[]): { entities: Entity[]; rebuilt: number } {
  const byId = new Map<string, Entity>();
  for (const e of entities) if (e && typeof e === "object") byId.set(e.id, e);
  const get = (id: string) => byId.get(id);
  const replaced = new Map<string, { before: SolidEntity; after: SolidEntity }>();
  for (const e of entities) {
    if (!isOldFlippedRevolve(e, get)) continue;
    const after = rederivedFromSources(e, get);
    if (after) replaced.set(e.id, { before: e, after });
  }
  if (!replaced.size) return { entities: entities as Entity[], rebuilt: 0 };
  let count = replaced.size;
  const within = (m: MeshCache, section: readonly ProfilePoint[]) => {
    const ts = section.map((q) => q.t);
    const s = REL * sizeOf(section) * 1e3;
    const [lo, hi] = xRange(m);
    return lo >= Math.min(...ts) - s && hi <= Math.max(...ts) + s;
  };
  const out = entities.map((e) => {
    const r = replaced.get(e?.id);
    if (r) return r.after;
    if (!e || e.type !== "solid" || e.primitive?.kind !== "fillet") return e;
    const src = replaced.get(e.primitive.sourceId);
    if (!src || src.before.primitive.kind !== "revolution" || src.after.primitive.kind !== "revolution") return e;
    const mesh = e.primitive.mesh;
    if (!mesh || !Array.isArray(mesh.verts)) return e;
    // ⚠ An EQUIVALENT mutant while `rebuildOldFillets` runs first (measured):
    // it rebuilds any revolution fillet lying outside its source from that
    // source, so every fillet reaching here spans the old body. Kept for the
    // one mesh that repair leaves alone — the kernel refusing the rebuild.
    if (!within(mesh, src.before.primitive.section) || within(mesh, src.after.primitive.section)) return e;
    count++;
    const flipped = flippedAlongAxis(mesh);
    return { ...e, primitive: { ...e.primitive, mesh: flipped, plan: chamferPlan(flipped) } };
  });
  return { entities: out, rebuilt: count };
}
