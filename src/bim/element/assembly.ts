/**
 * Assemblies (spec.md §1.7, plan.md B15) — **Phase 4.**
 *
 * > *"There is ONE reuse mechanism, and it is the type. An assembly is a type whose definition is
 * > a **set of elements** rather than a stack of layers (§4.2) or a grid of panels (§8). Placing
 * > it makes an instance, exactly like placing a wall."*
 *
 * ⚠⚠ **B15 is the decision this file exists to obey: there is no second, group-shaped concept.**
 * So an assembly is `ElementType.members` — a field on the type that already existed — and NOT a
 * parallel table with its own lifecycle. Conventional BIM tools ship both groups and types, and the difference
 * between them is the single thing its users most reliably get wrong, because it decides whether
 * an edit changes one thing or forty and nothing on screen says which.
 *
 * ⚠ **An instance is its PARTS — real elements of real categories — not an element of its own.**
 * §1.1's category set has no `assembly`, deliberately, and §1.7 requires that *"an assembly's
 * parts schedule individually AND the assembly counts as a type"*. Parts that were not real
 * elements could not appear in a door schedule; an instance that was an element would need a
 * category §1.1 refuses to grow. So a placement creates ordinary elements, each carrying a link
 * back to the type and the placement it came from.
 *
 * ⚠ **The link is what makes it reuse rather than copy/paste**, and §1.7 admits the cost out
 * loud: *"just copy these three walls together"* has no lightweight home, and the answer is
 * ordinary copy and paste, which creates no relationship at all.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { ElementType } from "./elementType";
import type { Point } from "../../engine/viewport/camera";
import type { ElementId, TypeId } from "./ids";
import { isAssembly } from "./elementType";

/**
 * Which assembly placement an element belongs to.
 *
 * ⚠ **The PLACEMENT is stored here, not derived from the parts' geometry.** Re-deriving it
 * (by comparing a part against the definition) would be reading back an answer that the first
 * direct edit to any part makes wrong — and the whole point of the field is to survive that.
 */
export interface AssemblyMembership {
  readonly typeId: TypeId;
  /**
   * Which placement. Two instances of one assembly share `typeId` and differ here.
   *
   * ⚠ **This is what `§1.2`'s count counts.** *"This will change 40 assemblies"* is the number of
   * distinct `instanceId`s, not the number of parts — a drafter warned about 240 walls when they
   * changed a bathroom pod would learn nothing.
   */
  readonly instanceId: string;
  /** Where the definition's origin landed. */
  readonly at: Point;
  /** Radians, counter-clockwise about `at`. */
  readonly rotation: number;
}

/** Every element belonging to one placement, in a stable order. */
export function partsOf(model: ElementModel, instanceId: string): Element[] {
  return model.elements().filter((e) => e.assembly?.instanceId === instanceId);
}

/** Every distinct placement of an assembly type. */
export function instancesOf(model: ElementModel, typeId: TypeId): string[] {
  const seen = new Set<string>();
  for (const e of model.elements()) {
    if (e.assembly?.typeId === typeId) seen.add(e.assembly.instanceId);
  }
  return [...seen].sort();
}

/**
 * §1.7's *"assemblies nest, and a cycle is reported naming the cycle"*.
 *
 * ⚠ **Named in order, not merely detected** — §1.3's discipline for a cyclic formula, applied
 * here because §1.7 asks for it explicitly. *"There is a cycle"* leaves a drafter to find it;
 * *"Pod → Bathroom block → Pod"* is the fix.
 *
 * ⚠ **The walk is over TYPES, not over placements.** A cycle is a property of the definitions —
 * an assembly whose definition contains an instance of itself — and it is unplaceable however few
 * times anything has been placed. Walking instances would find it only after somebody had
 * already made one.
 */
export function assemblyCycle(
  model: ElementModel,
  typeId: TypeId,
  wouldContain: readonly ElementId[] = [],
): string | null {
  const nameOf = (id: TypeId): string => model.type(id)?.name ?? id;
  const path: TypeId[] = [];
  const seen = new Set<TypeId>();

  const walk = (current: TypeId, members: readonly ElementId[]): boolean => {
    if (seen.has(current)) {
      path.push(current);
      return true;
    }
    seen.add(current);
    path.push(current);
    for (const memberId of members) {
      const member = model.element(memberId);
      // A member that is itself part of an assembly placement takes us into that assembly.
      const inner = member?.assembly?.typeId;
      if (!inner) continue;
      const innerType = model.type(inner);
      if (!innerType || !isAssembly(innerType)) continue;
      if (walk(inner, innerType.members ?? [])) return true;
    }
    path.pop();
    seen.delete(current);
    return false;
  };

  const start = model.type(typeId);
  const members = wouldContain.length ? wouldContain : (start?.members ?? []);
  if (!walk(typeId, members)) return null;
  return (
    `"${nameOf(typeId)}" would contain itself: ${path.map(nameOf).join(" → ")} ` +
    `. An assembly that contains itself can never be placed.`
  );
}

/** Rotate `p` about `origin` by `radians`, then translate so `origin` lands on `to`. */
export function placePoint(p: Point, origin: Point, to: Point, radians: number): Point {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return { x: to.x + dx * c - dy * s, y: to.y + dx * s + dy * c };
}

/**
 * A copy of `source`'s geometry, placed.
 *
 * ⚠ **Only the LOCATION is transformed.** Every parameter, the type and the level come across
 * untouched — a placed pod is the same doors and the same wall types in a different place, which
 * is what makes it one type rather than forty.
 */
export function placedLocation(
  source: Element,
  origin: Point,
  to: Point,
  radians: number,
): Element["location"] {
  const loc = source.location;
  if (!loc) return undefined;
  const move = (p: Point) => placePoint(p, origin, to, radians);
  switch (loc.kind) {
    case "line":
      return { kind: "line", start: move(loc.start), end: move(loc.end) };
    case "boundary":
      return { kind: "boundary", points: loc.points.map(move) };
    case "polyline":
      return { kind: "polyline", points: loc.points.map(move) };
    case "arc":
      return {
        kind: "arc",
        center: move(loc.center),
        radius: loc.radius,
        // ⚠ The sweep turns with the placement. Leaving the angles alone would rotate the arc's
        // centre and not its ends, which is an arc nobody drew.
        startAngle: loc.startAngle + radians,
        endAngle: loc.endAngle + radians,
      };
  }
}

/**
 * The origin a definition is measured from.
 *
 * ⚠ **The first member's first point, NOT the world origin and NOT a centroid.** A definition
 * placed relative to the world origin would land forty pods wherever the originals happened to
 * be drawn; a centroid moves when a member is added, so every existing placement would shift.
 * The first member's first point is arbitrary but **stable**, which is the property that matters.
 */
export function definitionOrigin(model: ElementModel, type: ElementType): Point | null {
  for (const id of type.members ?? []) {
    const loc = model.element(id)?.location;
    if (!loc) continue;
    if (loc.kind === "line") return loc.start;
    if (loc.kind === "boundary" || loc.kind === "polyline") return loc.points[0] ?? null;
    if (loc.kind === "arc") return loc.center;
  }
  return null;
}

/** Why these elements cannot become an assembly definition, or null. */
export function assemblyRefusal(model: ElementModel, memberIds: readonly ElementId[]): string | null {
  if (memberIds.length < 1) {
    return "An assembly needs at least one element.";
  }
  for (const id of memberIds) {
    const e = model.element(id);
    if (!e) return `There is no element "${id}" to put in an assembly.`;
    // ⚠ §1.7's hosting rule, checked at DEFINITION time as well as at add time. `model.ts`
    // enforces it when an element joins an assembly; this catches the same fault at the moment
    // a drafter selects a wall and the door in the wall next to it.
    if (e.host.kind === "element" && !memberIds.includes(e.host.id)) {
      const host = model.element(e.host.id);
      return (
        `"${e.id}" (${e.category}) is hosted by ${host ? `a ${host.category}` : "an element"} ` +
        `outside the selection. an element inside an assembly may not host on something ` +
        `outside it — placing the assembly twice would need that host twice.`
      );
    }
  }
  return null;
}
