/**
 * Rooms (spec.md §9.1) — **Phase 4, slice 2.**
 *
 * **NEW in Build.** *"A room is a bounded volume with a name, a number and computed area and
 * volume."*
 *
 * ⚠ **COMPUTED, and that word is the whole section.** §9.1's warning is the sharpest in the
 * spec: an unenclosed room *"is not silently given the area of the whole floor plate — which is
 * the classic failure and it produces confident wrong numbers."* A wrong area is worse than no
 * area, because a wrong one gets scheduled, printed, and put in a lease. So: a room with no
 * closed boundary has **no area at all**, and says where the gap is.
 *
 * ⚠ **THE BOUNDARY RULE IS PROJECT-WIDE, and §9.1 says why in its own margin note:** *"area
 * schedules and lease documents depend on it and a mixed model is unmeasurable."* So it lives
 * on `ProjectInfo`, not on the room and not on the type. A per-room override would be the
 * mixed model that sentence forbids — and it would look like flexibility right up to the
 * moment two rooms on one schedule were measured differently.
 *
 * ⚠ **Whether an element bounds is a PARAMETER ON THE ELEMENT** (§9.1), not a category rule.
 * A curtain wall usually bounds, a handrail never does, a low partition depends on the
 * project. `roomBounding` is that parameter, and `bounds()` is the one place that reads it.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { Issue } from "./issue";
import { levelAbove } from "./datum/level";
import { enclosingLoopEdges, insetLoop, wallGaps } from "./enclosure";
import { coreExtent, LAYERS_PARAMETER, resolvedStack, totalThickness } from "./wallType";
import { floorArea } from "./floor";

/** §9.1's instance parameter: does this element bound a room? */
export const BOUNDING_PARAMETER = "roomBounding";

export const ROOM_NAME_PARAMETER = "name";
export const ROOM_NUMBER_PARAMETER = "number";

/**
 * §9.1's three boundary rules, project-wide.
 *
 * ⚠ **A closed set, and it is the project's, not the room's.** See the header.
 */
export const BOUNDARY_RULES = ["finishFace", "wallCentre", "coreFace"] as const;
export type BoundaryRule = (typeof BOUNDARY_RULES)[number];

export const DEFAULT_BOUNDARY_RULE: BoundaryRule = "finishFace";

/**
 * Whether an element bounds a room (§9.1).
 *
 * ⚠ **The DEFAULT differs by category, and that is not the same as the rule being categorical.**
 * A handrail defaulting to "does not bound" is a sensible default; the parameter can still say
 * otherwise, because §9.1 makes it a property of the element. What is categorical is only what
 * you get before anybody decides.
 */
export function bounds(element: Element): boolean {
  const declared = element.parameters[BOUNDING_PARAMETER];
  if (typeof declared === "boolean") return declared;
  switch (element.category) {
    case "wall":
    case "curtainWall":
      return true;
    // ⚠ A railing never bounds by default, and §9.1 names it. A room measured to its handrails
    // is a balcony reported as a room.
    default:
      return false;
  }
}

/** What a room resolved to — or did not. */
export interface RoomGeometry {
  /** The bounding loop under the project's rule, or null when it is not enclosed. */
  readonly loop: Point[] | null;
  /** Square model units. **Null when unenclosed** — never a fallback. */
  readonly area: number | null;
  /** Cubic model units, from the level above (§9.1's "volume"). Null when unenclosed. */
  readonly volume: number | null;
  /** §0.6's `unenclosedRoom` **Error**, with the marker at the gap (§9.1). */
  readonly issue: Issue | null;
}

/**
 * Resolve one room's geometry (§9.1).
 *
 * ⚠ **Returns nulls rather than zeros when it cannot answer.** Zero is a number, and a number
 * gets scheduled. `null` forces every consumer to decide what to show, which is what §9.1's
 * "confident wrong numbers" warning is asking for.
 */
export function resolveRoom(model: ElementModel, room: Element): RoomGeometry {
  const at = roomPoint(room);
  if (!at) {
    return {
      loop: null,
      area: null,
      volume: null,
      issue: {
        kind: "unenclosedRoom",
        subject: room.id,
        message: `Room ${roomLabel(room)} has no location point to measure from.`,
      },
    };
  }

  const sameLevel = (e: Element) => e.level === room.level && bounds(e);
  const found = enclosingLoopEdges(model, at, sameLevel);
  if (!found) {
    // ⚠ §9.1: *"showing where the gap is"* — a report that says only "not enclosed" leaves the
    // drafter hunting a plan for a 2 mm miss. The nearest dangling wall end is where to look.
    const gap = wallGaps(model, at, sameLevel)[0] ?? null;
    return {
      loop: null,
      area: null,
      volume: null,
      issue: {
        kind: "unenclosedRoom",
        subject: room.id,
        message:
          `Room ${roomLabel(room)} is not enclosed, so it has NO area — ` +
          (gap
            ? `the nearest gap is a wall end at ${Math.round(gap.x)}, ${Math.round(gap.y)}.`
            : `no bounding element ends near it, so it may be outside the walls entirely.`),
        ...(gap ? { at: gap } : {}),
      },
    };
  }

  const rule = model.project.boundaryRule ?? DEFAULT_BOUNDARY_RULE;
  const loop = measuredLoop(model, found, rule);
  if (!loop) {
    // ⚠ The inset ate the room — a 100 mm cupboard between two 300 mm walls has no finish-face
    // area at all. Reported rather than given the centre-line area, which would be a number
    // measured to a different rule from every other room on the schedule.
    return {
      loop: null,
      area: null,
      volume: null,
      issue: {
        kind: "unenclosedRoom",
        subject: room.id,
        message:
          `Room ${roomLabel(room)} has no area measured to ${rule} — its bounding walls are ` +
          `thicker than the space between them.`,
        at,
      },
    };
  }

  const area = floorArea(loop);
  const height = roomHeight(model, room);
  return {
    loop,
    area,
    volume: height === null ? null : area * height,
    issue: null,
  };
}

/**
 * The loop measured to the project's rule (§9.1).
 *
 * ⚠ **`wallCentre` is the loop unchanged; the other two INSET each edge by its own wall.** A
 * room with a 300 mm external wall on one side and a 100 mm partition on another insets
 * differently on those two sides, and a single offset would put the finish face in the wrong
 * place on one of them.
 *
 * ⚠ **Which side of the wall the room is on is DERIVED, not assumed.** `wallType.ts` fixes the
 * convention — the exterior is the `+perp` side, which is the left of the wall's stored
 * direction — and the loop is counter-clockwise, so the room's interior is to the left of
 * travel. If the traversal runs WITH the wall's stored direction the room lies on that wall's
 * exterior side; against it, on the interior side. That matters only for `coreFace`, whose
 * distances are asymmetric — `finishFace` is half the thickness whichever way round it is.
 * ⚠ **Pinned by a test with a deliberately lopsided core**, because it is exactly the kind of
 * claim that reads fine and ships backwards.
 */
function measuredLoop(
  model: ElementModel,
  found: { points: Point[]; walls: string[] },
  rule: BoundaryRule,
): Point[] | null {
  if (rule === "wallCentre") return found.points;

  const n = found.points.length;
  const distances = found.points.map((a, i) => {
    const b = found.points[(i + 1) % n];
    const wall = model.element(found.walls[i]);
    // ⚠ `resolvedStack`, NOT `readLayers` — an unedited wall has no authored stack and still
    // draws 100 thick. Reading the authored one alone inset by zero, and the room reported its
    // centre-line area while claiming the finish face.
    const type = wall ? model.type(wall.typeId) : undefined;
    const { layers } = resolvedStack(
      type?.values[LAYERS_PARAMETER] ?? null,
      type?.values["thickness"] ?? null,
    );
    if (!layers.length) return 0;
    const total = totalThickness(layers);
    if (rule === "finishFace") return total / 2;

    const core = coreExtent(layers);
    if (!core) return total / 2;
    const loc = wall?.location;
    if (!loc || loc.kind !== "line") return total / 2;
    // Does this edge run with the wall's stored direction?
    const withWall =
      (b.x - a.x) * (loc.end.x - loc.start.x) + (b.y - a.y) * (loc.end.y - loc.start.y) > 0;
    // Distances measured from the EXTERIOR face, which is where `coreExtent` measures from.
    return withWall ? total / 2 - core.from : core.to - total / 2;
  });

  return insetLoop(found.points, distances);
}

/**
 * The room's height — level to level (§9.1's volume).
 *
 * ⚠ **Null when there is no level above**, rather than a guessed storey height. A top-floor
 * room's volume genuinely depends on the roof, which §6.2 owns and this slice does not build.
 * A guessed 3 m would put a confident wrong number in a schedule, which is the same failure
 * §9.1 warns about wearing a different hat.
 */
export function roomHeight(model: ElementModel, room: Element): number | null {
  const level = model.level(room.level);
  if (!level) return null;
  const above = levelAbove(model.levels(), level.elevation);
  return above ? above.elevation - level.elevation : null;
}

/** Where the room is measured from — the point the user placed. */
export function roomPoint(room: Element): Point | null {
  const loc = room.location;
  if (loc?.kind === "line") return { ...loc.start };
  if (loc?.kind === "boundary" && loc.points.length) return { ...loc.points[0] };
  return null;
}

/** "101 Kitchen", "Kitchen", or the id — whatever it can actually say. */
export function roomLabel(room: Element): string {
  const number = room.parameters[ROOM_NUMBER_PARAMETER];
  const name = room.parameters[ROOM_NAME_PARAMETER];
  const parts = [number, name].filter((p) => typeof p === "string" && p.trim()).map(String);
  return parts.length ? parts.join(" ") : room.id;
}

/** Every room's geometry, and every issue they raise (§0.6, recomputed — never stored). */
export function resolveRooms(model: ElementModel): {
  byId: Map<string, RoomGeometry>;
  issues: Issue[];
} {
  const byId = new Map<string, RoomGeometry>();
  const issues: Issue[] = [];
  for (const room of model.elementsOfCategory("room")) {
    const resolved = resolveRoom(model, room);
    byId.set(room.id, resolved);
    if (resolved.issue) issues.push(resolved.issue);
  }
  return { byId, issues };
}
