/**
 * Massing (spec.md §3.6, plan.md B16).
 *
 * **NEW in Build.** §3.6 was `[OPEN]` until 2026-07-29 and is a **Phase 1** addition
 * rather than a Phase 3 one, for the reason `plan.md` §8 gives: *massing is the entry
 * gesture — it is what the first ten minutes look like.* A product claiming direct-modeling's
 * directness with no way to mass is missing its front door.
 *
 * ⚠ **A mass is the ONE element whose geometry is authored rather than derived, and that
 * is not a hole in §0.2 — it is what §0.2 is protecting.** B16 draws the line and
 * `category.ts`'s `AUTHORED_GEOMETRY` is where it is enforced. The rule §0.2 states is
 * that a gesture must not produce *a shape that no longer knows what it is*, and **a mass
 * never claimed to be a building.** It claims to be a shape, at the stage of the work
 * where having no semantics yet is the honest state. So a mass:
 *
 * - has no join (§4.3 is for walls),
 * - hosts nothing (§1.5),
 * - bounds no room (§9.1),
 * - appears in no door schedule — `schedulesAsBuildingElement` excludes it,
 * - schedules only as gross volume and area.
 *
 * **The moment it makes a claim is the moment a face becomes a wall, and that wall is an
 * ordinary element** — it joins, hosts, bounds and schedules like any other, because its
 * association to a mass face is about *where it came from*, not *what it is*.
 *
 * ⚠ **What is NOT built here, stated rather than left to be discovered:**
 * - **Boolean combination.** §3.6 says a mass may be cut, added to and subtracted from by
 *   other masses. Not built. A mass here is one extruded footprint. The reason it is not
 *   guessed at: a boolean between two masses has to decide *which mass survives* and *what
 *   the parametric record of the cut is*, and neither is written down. Doing it as a
 *   one-way solid operation would produce authored geometry with no way back to the two
 *   shapes that made it — which is the mesh-wearing-a-name failure §0.2 exists to refuse.
 * - **Non-prismatic masses.** `massFloorAreas` returns the footprint's area at every level
 *   it spans, which is exact for an extrusion and would be wrong for a tapered form.
 *   Asserted in the tests so the day a taper lands, the failure is a red test rather than a
 *   quietly wrong feasibility study.
 * - **Hiding masses per view.** §3.6 wants them hidden by default in plans, sections and
 *   elevations and shown in 3D. That is a §11.3 view filter and **views are Phase 3**, so
 *   a mass currently draws its footprint in the plan alongside the walls made from it.
 */

import { tPlural } from "../../i18n/t";
import type { Point } from "../../engine/viewport/camera";
import type { Element, ElementCurve, MassAssociation } from "./element";
import type { Issue } from "./issue";
import type { ElementModel } from "./model";
import type { Level } from "./datum/level";

/** The parameter carrying an authored mass's height. §3.6's "push and pull it". */
export const MASS_HEIGHT_PARAMETER = "height";

/**
 * The parameter carrying a target gross area to compare against (§3.6).
 *
 * ⚠ **Optional, and its absence means "no target" rather than zero.** A feasibility study
 * with no brief yet is a real state; reporting "0 m² over" against a target nobody set
 * would be a confident wrong number, which is the exact failure §3.6 says mass floors
 * exist to avoid.
 */
export const MASS_TARGET_AREA_PARAMETER = "targetArea";

/** One vertical face of a mass — the extrusion of one footprint edge. */
export interface MassFace {
  readonly index: number;
  readonly start: Point;
  readonly end: Point;
}

/**
 * A mass's footprint, or null if it has none.
 *
 * ⚠ **A boundary of fewer than three points is not a footprint**, and it is rejected here
 * rather than downstream: two points enclose no area, so every area, volume and face this
 * module derives would be a well-formed answer to a question that has none.
 */
export function massFootprint(element: Element): readonly Point[] | null {
  const loc = element.location;
  if (!loc || loc.kind !== "boundary") return null;
  return loc.points.length >= 3 ? loc.points : null;
}

/**
 * A mass's height, or null when it has no usable one.
 *
 * ⚠ **Null rather than a default, and that is the difference from a wall.** A wall with no
 * explicit height measures level-to-level (§4.1) because a wall is *derived* and the model
 * knows what it should be. A mass's geometry is **authored** (B16) — nothing in the model
 * implies how tall a shape somebody drew is meant to be, so inventing 3000 would author a
 * building on the user's behalf.
 */
export function massHeight(element: Element): number | null {
  const raw = element.parameters[MASS_HEIGHT_PARAMETER];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : null;
}

/** The target gross area, or null when none is set. */
export function massTargetArea(element: Element): number | null {
  const raw = element.parameters[MASS_TARGET_AREA_PARAMETER];
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : null;
}

/**
 * The signed-area magnitude of a closed polygon (the shoelace formula).
 *
 * ⚠ **Absolute, so a footprint drawn clockwise measures the same as one drawn
 * anticlockwise.** Winding is a drafting accident — nobody decides it — and a gross floor
 * area that changed sign with the direction somebody happened to pick would be the
 * confident wrong number §3.6 is written against.
 */
export function polygonArea(points: readonly Point[]): number {
  if (points.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice / 2);
}

/**
 * A mass's vertical faces, in footprint order.
 *
 * The footprint is a closed loop, so face `i` spans point `i` to point `i+1` and the last
 * face closes back to the first. **Face indices are the association's key** — see
 * `MassAssociation.faceCount` for what keeps that honest when the footprint changes.
 */
export function massFaces(element: Element): MassFace[] {
  const points = massFootprint(element);
  if (!points) return [];
  return points.map((start, index) => ({
    index,
    start,
    end: points[(index + 1) % points.length],
  }));
}

/** The levels a mass spans — those whose elevation falls within its extrusion. */
function levelsSpanned(model: ElementModel, element: Element, height: number): Level[] {
  const base = model.level(element.level);
  if (!base) return [];
  const top = base.elevation + height;
  // ⚠ Half-open [base, top): a level exactly at the top of a mass is the level ABOVE it,
  // and counting it would add a storey of floor area to every mass in the project.
  return model.levels().filter((l) => l.elevation >= base.elevation && l.elevation < top);
}

/** One level's share of a mass's gross floor area (§3.6). */
export interface MassFloor {
  readonly levelId: string;
  readonly levelName: string;
  readonly elevation: number;
  readonly area: number;
}

/** What §3.6's mass floors answer. */
export interface MassFloorReport {
  readonly floors: MassFloor[];
  readonly total: number;
  /** The target, and the difference from it — both null when no target is set. */
  readonly target: number | null;
  readonly difference: number | null;
  /** Why there is nothing to report, when there is nothing. */
  readonly refusal: string | null;
}

/**
 * §3.6's mass floors — **the part that earns its keep.**
 *
 * > *"Intersect a mass with the project's levels and get gross floor area per level, a
 * > total, and a comparison against a target area. This is what a feasibility study is
 * > for, and it is the difference between massing and sketching: a shape you cannot
 * > measure per storey answers no question anyone is asking at that stage."*
 *
 * ⚠ **Exact for an extrusion and wrong for a taper**, which is why `mass.ts`'s header says
 * so and a test pins it. A prism's horizontal section is its footprint at every height, so
 * every spanned level gets the same area. The day a mass can taper, this function is the
 * one that has to change, and a test that asserted only "the total is positive" would let
 * it ship silently wrong.
 */
export function massFloorAreas(model: ElementModel, element: Element): MassFloorReport {
  const empty = {
    floors: [] as MassFloor[],
    total: 0,
    target: null,
    difference: null,
  };
  const points = massFootprint(element);
  if (!points) {
    return { ...empty, refusal: `Mass ${element.id} has no footprint to measure` };
  }
  const height = massHeight(element);
  if (height === null) {
    return {
      ...empty,
      refusal:
        `Mass ${element.id} has no height, so it spans no levels. A mass's geometry is ` +
        `authored — set its height rather than letting one be assumed.`,
    };
  }
  const area = polygonArea(points);
  const floors = levelsSpanned(model, element, height).map((l) => ({
    levelId: l.id,
    levelName: l.name,
    elevation: l.elevation,
    area,
  }));
  const total = floors.reduce((sum, f) => sum + f.area, 0);
  const target = massTargetArea(element);
  return {
    floors,
    total,
    target,
    difference: target === null ? null : total - target,
    refusal: null,
  };
}

/** The gross volume and surface area a mass schedules as (§3.6). */
export function massQuantities(
  element: Element,
): { volume: number; footprintArea: number; surfaceArea: number } | null {
  const points = massFootprint(element);
  const height = massHeight(element);
  if (!points || height === null) return null;
  const footprintArea = polygonArea(points);
  let perimeter = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    perimeter += Math.hypot(q.x - p.x, q.y - p.y);
  }
  return {
    volume: footprintArea * height,
    footprintArea,
    // Both caps plus the sides. A mass is a closed prism, so the underside counts.
    surfaceArea: footprintArea * 2 + perimeter * height,
  };
}

/**
 * The location line an associated element should have, or why it cannot follow.
 *
 * ⚠ **This returns the face line itself and applies no offset, and that is a decision that
 * needed no deciding.** §4.1 already says a wall's location line has an *alignment*
 * parameter — wall centre, core face exterior, finish face exterior and three more — so
 * where the wall body sits relative to this line is a property of its type, already
 * specified and already built (`wallType.ts`). Offsetting here as well would be a second
 * opinion about the same question, and the two would disagree the first time somebody
 * changed the type's alignment.
 */
export function followedLocation(
  model: ElementModel,
  element: Element,
): { location: ElementCurve } | { broken: string } {
  const link = element.massAssociation;
  if (!link) return { broken: `${element.id} follows no mass face` };

  const mass = model.element(link.massId);
  if (!mass) {
    return {
      broken:
        `The mass "${link.massId}" this ${element.category} was made from is gone, so ` +
        `there is no face to follow. It keeps the geometry it had.`,
    };
  }
  const faces = massFaces(mass);
  if (!faces.length) {
    return {
      broken:
        `Mass "${link.massId}" no longer has a footprint, so ${element.id} has no face to ` +
        `follow. It keeps the geometry it had.`,
    };
  }
  // ⚠ **The topology check, and it is the whole reason `faceCount` is stored.** Points
  // moving is a mass being designed and the element follows. Points being ADDED or REMOVED
  // renumbers every face after the change, so face `i` is a different face from the one
  // somebody picked — and following it silently would move a wall to a place nobody chose.
  if (faces.length !== link.faceCount) {
    return {
      broken:
        `Mass "${link.massId}" had ${link.faceCount} faces when this ${element.category} ` +
        `was made from face ${link.faceIndex + 1} and now has ${faces.length}, so that face ` +
        `is not the same face. It keeps the geometry it had — re-make it from the face you ` +
        `want, or detach it.`,
    };
  }
  const face = faces[link.faceIndex];
  if (!face) {
    return {
      broken:
        `Mass "${link.massId}" has no face ${link.faceIndex + 1}. ${element.id} keeps the ` +
        `geometry it had.`,
    };
  }
  return { location: { kind: "line", start: face.start, end: face.end } };
}

/**
 * Make every mass-associated element follow its face, and report the ones that cannot.
 *
 * ⚠ **This WRITES to the model during a solve, which nothing else in `solve.ts` does.**
 * It is the same exemption `sync.ts` takes and for the same reason: *this is the
 * generator*, and a generator is the one party entitled to author its own output. The
 * alternative — computing the followed location on the fly and never storing it — cannot
 * express §3.6's *"the element keeps its last good geometry"*, because there would be no
 * last good geometry to keep. **The stored `location` IS the last good geometry**, and a
 * broken association is expressed by declining to overwrite it.
 *
 * ⚠ **Idempotent, which is what keeps invariant 11 true.** Running it twice writes the same
 * location the second time, so a regeneration is still a pure function of the model's
 * content. There is a test.
 */
export function resolveMassAssociations(model: ElementModel): Issue[] {
  const issues: Issue[] = [];
  for (const element of model.elements()) {
    if (!element.massAssociation) continue;
    const followed = followedLocation(model, element);
    if ("broken" in followed) {
      // ⚠ §3.6: reported AND the element keeps its last good geometry. Both halves matter —
      // *"silently deleting the wall loses work, and silently producing something arbitrary
      // produces a building nobody authored."* So nothing is written here.
      issues.push({
        kind: "massAssociationBroken",
        subject: element.id,
        category: element.category,
        message: followed.broken,
        ...(element.location?.kind === "line" ? { at: element.location.start } : {}),
      });
      continue;
    }
    element.location = followed.location;
  }
  return issues;
}

/**
 * Break an element's association with a mass, keeping the element (spec.md §3.6).
 *
 * ⚠ **This is a THIRD detach and it is not §3.5's**, exactly as §1.7's assembly detach is
 * not. The family now has three, and telling them apart is what stops one being
 * implemented as another:
 *
 * | Detach | Turns | Into |
 * |---|---|---|
 * | §3.5 (Draft's, vendored) | a generated **entity** | plain geometry that no longer regenerates |
 * | §1.7 | an **assembly instance** | its parts, still walls and doors |
 * | §3.6 — **this one** | a **mass-associated element** | the same element, no longer following |
 *
 * §3.6's wording is unambiguous about the result: *"leaves an ordinary wall that no longer
 * follows the mass — permanent, one undo step, visible."* A wall that came out of §3.5's
 * detach would not be a wall at all, which is the opposite of what this promises.
 *
 * ⚠ **`derivedFrom` survives**, so a properties palette can still say where the wall came
 * from. See `element.ts`'s table.
 */
export function detachFromMass(element: Element): boolean {
  if (!element.massAssociation) return false;
  delete element.massAssociation;
  return true;
}

/**
 * §3.6's face-to-element conversion — **where a mass becomes a building.**
 *
 * > *"Pick a mass face and create a wall, floor, roof or curtain wall of a chosen type
 * > from it. The created element is **associated** to the face: change the mass, and the
 * > element follows."*
 *
 * ⚠ **Walls only, and that is `plan.md` §8's scope rather than a shortcut:** *"§3.6's mass
 * element — mass forms, mass floors, and face-to-element conversion **for walls only**,
 * since walls are the only target that exists yet. Floors and roofs gain their conversion
 * at Phase 4 as they land."* A conversion to a category with no element behind it would be
 * a command that mints something nothing can draw.
 *
 * ⚠ **The created element is ORDINARY.** It joins (§4.3), hosts (§5.1), bounds rooms (§9.1)
 * and schedules, because *"their association to a mass face is about where they came from,
 * not what they are"*. Nothing downstream of this function treats it specially — the only
 * two marks it carries are `derivedFrom` and `massAssociation`, and neither changes what it
 * IS.
 */
export function convertFaceToWall(
  model: ElementModel,
  massId: string,
  faceIndex: number,
  typeId: string,
): { element: Element } | { refused: string } {
  const mass = model.element(massId);
  if (!mass) return { refused: `No element "${massId}"` };
  if (mass.category !== "mass") {
    return {
      refused:
        `"${massId}" is a ${mass.category}, not a mass. Face-to-element conversion is a ` +
        `massing gesture — an ordinary element's faces are already its own.`,
    };
  }
  const faces = massFaces(mass);
  if (!faces.length) return { refused: `Mass "${massId}" has no footprint, so it has no faces` };
  const face = faces[faceIndex];
  if (!face) {
    return {
      refused: tPlural("bim.refuse.massFaceCount", faces.length, {
        id: massId,
        index: String(faceIndex + 1),
      }),
    };
  }
  const type = model.type(typeId);
  if (!type) return { refused: `No type "${typeId}" to build the wall with` };
  if (type.category !== "wall") {
    return {
      refused:
        `"${type.name}" is a ${type.category} type. Only walls can be made from a mass face ` +
        `yet — floors and roofs arrive with the elements themselves.`,
    };
  }

  const element: Element = {
    id: model.mint(),
    category: "wall",
    typeId,
    // ⚠ Hosted on the mass's LEVEL, not on the mass. §1.5's host is what positions a thing,
    // and a wall made from a mass face is positioned by its level exactly as a drawn one is
    // — the mass supplies its line, which is a different relationship and is the field
    // below. Hosting on the mass would also make §5.4 delete the wall with it, and §3.6
    // says a broken association keeps the element rather than losing it.
    host: { kind: "level", id: mass.level },
    level: mass.level,
    location: { kind: "line", start: face.start, end: face.end },
    parameters: {},
    derivedFrom: massId,
    massAssociation: { massId, faceIndex, faceCount: faces.length },
  };
  const refusal = model.addElement(element);
  return refusal ? { refused: refusal } : { element };
}

/**
 * Whether an element's geometry is owned by a mass, and so may not be edited directly.
 *
 * ⚠ **Used to REFUSE a direct gesture rather than to let it be silently undone.** Dragging
 * an associated wall's end would write a location that the very next regeneration
 * overwrites from the mass — an edit that vanishes when an unrelated thing changes, which
 * B3 calls out as *worse than a refusal*. So §3.3's gesture refuses and names detaching,
 * which is §0.2's grammar applied to a case §0.2 did not anticipate.
 */
export function massOwnsGeometry(element: Element): MassAssociation | null {
  return element.massAssociation ?? null;
}
