import type { Entity } from "../scene/entity";
import type { Point } from "../geometry/vec";
import { ucsFromAxes, type Ucs } from "../scene/ucs";
import type { Projector } from "./pick3d";
import { pickSubobjects, solidTopology, subobjectAnchor } from "./subobject";

/**
 * §16.3's **Dynamic UCS**: the construction plane a hovered face would lend.
 *
 * *"While a draw command is asking for a point, hovering a planar face of a
 * solid temporarily aligns the construction plane to that face, so a circle can
 * be drawn on the side of a box without setting a UCS first."*
 *
 * **A pure function, in the engine, because the pane cannot be tested.** The 3D
 * pane owns the camera and the pointer; what crosses into the engine is a
 * `Projector` and a screen point, exactly as `paneRay.ts` and `pick3d` already
 * arrange it. Everything decidable about which face and which frame is decided
 * here, where it can be asserted.
 *
 * ⚠⚠ **It borrows `UCS Face`'s frame, deliberately, rather than deriving its
 * own.** Both answer one question — *what plane is this face?* — and two
 * derivations of one answer is how they come to differ by a sign nobody
 * notices. `subobjectAnchor` gives the centroid and `frameFromNormal`'s axes,
 * and both options hand those to the same `ucsFromAxes`. A drafter who hovers a
 * face and one who Ctrl+clicks it and types `UCS Face` get the identical plane,
 * and a test says so.
 *
 * **Nearest face wins, across every solid**, which is the same rule
 * `compareSubobjectHits` applies within one body: the drafter is pointing at
 * what they can see. Faces only — an edge or a vertex has no plane to lend, and
 * `pickSubobjects` returns those first because they are the SMALLER thing to
 * sub-select, which is the right answer to a different question.
 */
export function dynamicUcsAt(
  entities: Iterable<Entity>,
  project: Projector,
  at: Point,
  pickboxPx: number,
  tolerance: number,
): Ucs | null {
  let best: { depth: number; ucs: Ucs } | null = null;

  for (const e of entities) {
    // Only a SOLID has faces. §16.1's planar entities have a plane of their own,
    // but lending it is `UCS Object`'s job and it is asked for by name — a plane
    // that changed because the cursor crossed a line would be unusable.
    if (e.type !== "solid") continue;

    const topo = solidTopology(e, tolerance);
    const face = pickSubobjects(topo, project, at, pickboxPx).find((h) => h.kind === "face");
    if (!face) continue;
    if (best !== null && face.depth >= best.depth) continue;

    const anchor = subobjectAnchor(topo, "face", face.index);
    if (!anchor) continue;
    // `GizmoFrame` is [X, Y, Z] and for a face Z IS the normal — the same two
    // arguments `UCS Face` passes.
    const ucs = ucsFromAxes(anchor.origin, anchor.frame[0], anchor.frame[2]);
    if (ucs) best = { depth: face.depth, ucs };
  }

  return best?.ucs ?? null;
}
