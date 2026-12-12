import type { Entity, SolidEntity } from "./entity";
import { profileLoop } from "./profile";
import { sectionOf } from "./revolve";
import { toLocal } from "./solid";
import { intoSolidFrame, sweepSectionOf } from "./solidOnPlane";
import { pathOf } from "./sweep";
import { filletSolidMesh } from "./fillet";
import { chamferAgain, chamferPlan } from "./chamfer";

/**
 * An operation solid's caches re-read from its SOURCES — EXTRUDE's profile,
 * REVOLVE's, SWEEP's profile and path, LOFT's sections (spec.md §16.11), and
 * FILLETSOLID's and CHAMFERSOLID's source solid (§16.13a, §16.13b) — or null
 * when there is nothing to re-read, which keeps the last good body.
 *
 * ⚠⚠ **One function for §3.10's regenerate (`Drawing.propagate`) and the
 * repair OPEN makes (`profileSolidRepair.ts`).** A repair that rebuilt a body
 * one way and a regenerate that re-read it another would hand the drafter a
 * body that moved on their first edit. A region extrusion is not here: it is
 * re-FOUND by a search only the drawing can run.
 *
 * Every cache is re-derived in the solid's LOCAL frame, so a solid moved or
 * turned since it was made stays where it was put; and a source's coordinates
 * are read through the solid's frame (`intoSolidFrame`), not as its plan.
 */
export function rederivedFromSources(e: SolidEntity, get: (id: string) => Entity | undefined): SolidEntity | null {
  const p = e.primitive;
  if (p.kind === "fillet") {
    /**
     * ⚠⚠ **FILLETSOLID's body, rounded again from its SOURCE at its own radius**
     * — what the command builds (`filletSolidMesh`) and what OPEN's repair
     * rebuilds with (`rebuildOldFillets`). The fillet registered no dependency
     * on its source until 2026-10-20, so SOURCE (§16.11) opened the consumed box
     * for editing and nothing the drafter did there reached the rounded body.
     *
     * ⚠ The source's SHAPE in its own local frame, which is the fillet's: the
     * mesh is cached unturned and the fillet's `at`, `rotation`, `elevation` and
     * `tilt` place it. So a fillet 3DROTATEd on its own since stays where it was
     * put, as an extrusion moved off its profile does. A source edited into one
     * the kernel refuses — the radius no longer fits — keeps the last good body,
     * the rule every operation solid here follows.
     */
    const source = get(p.sourceId);
    if (!source || source.type !== "solid") return null;
    const again = filletSolidMesh(source.primitive, p.radius);
    if (!again.ok) return null;
    return { ...e, primitive: { ...p, mesh: again.mesh, plan: chamferPlan(again.mesh) } };
  }
  if (p.kind === "chamfer") {
    /**
     * ⚠⚠ CHAMFERSOLID's body, bevelled again on its SOURCE (decided
     * 2026-10-20) — the fillet's rule, in the same frame, with one more
     * refusal: the edges are the kernel's NAMES, so the bevel is made again
     * only while the source has the faces they were true of (`chamferAgain`).
     * An edit that adds or removes a side keeps the last body rather than
     * bevelling whatever edge now answers to the name; so does a chamfer with
     * no record, made before there was one. SOURCECLOSE says which.
     */
    const source = get(p.sourceId);
    if (!source || source.type !== "solid") return null;
    const again = chamferAgain(p, source.primitive);
    if (again.kind !== "follows") return null;
    return { ...e, primitive: { ...p, mesh: again.mesh, plan: chamferPlan(again.mesh) } };
  }
  if (p.kind === "sweep") {
    const profile = get(p.profileId);
    const prof = profileLoop(profile);
    const pathEntity = get(p.pathId);
    const route = pathOf(pathEntity);
    if (!prof || !route || !pathEntity || !profile) return null;
    // ⚠ Read by the function SWEEP reads it with at creation, in the solid's
    // frame and turned by its roll (`sweepSectionOf`); the base point keeps its
    // stored offset, which is in the section's own frame already.
    const { section } = sweepSectionOf(e, profile, pathEntity, prof);
    return {
      ...e,
      primitive: {
        ...p,
        section,
        path: toLocal(e.at, e.rotation, intoSolidFrame(e, pathEntity, route.points)),
        pathClosed: route.closed,
      },
    };
  }
  if (p.kind === "loft") {
    // Each section re-derived from its OWN source, and independently: one
    // whose source has gone keeps its cached outline while the rest follow,
    // rather than the whole stack freezing because of one missing input.
    const sections = p.sections.map((s) => {
      const source = get(s.id);
      const loop = profileLoop(source);
      return loop && source ? { ...s, loop: toLocal(e.at, e.rotation, intoSolidFrame(e, source, loop)) } : s;
    });
    return { ...e, primitive: { ...p, sections } };
  }
  if ((p.kind !== "extrusion" || p.region) && p.kind !== "revolution") return null;
  const profile = get(p.profileId);
  const planLoop = profileLoop(profile);
  // A missing or no-longer-closed profile leaves the last good section in
  // place, the way a dimension keeps its last measurement when a reference
  // goes. A solid that emptied itself would be unselectable and so unfixable.
  if (!planLoop || !profile) return null;
  const loop = intoSolidFrame(e, profile, planLoop);
  if (p.kind === "extrusion") return { ...e, primitive: { ...p, loop: toLocal(e.at, e.rotation, loop) } };
  // A revolve re-derives against its own AXIS, which `at` and `rotation` are.
  // An edit that pushes the profile across that axis is refused the same way it
  // was at creation, and the last good section stays.
  const section = sectionOf(loop, e.at, e.rotation);
  return section ? { ...e, primitive: { ...p, section } } : null;
}
