/**
 * Direct gestures as parameter edits (spec.md §3.3, §0.2) — **the hybrid hinge.**
 *
 * **NEW in Build.** `plan.md` §4.4 calls this "the direct-modeling half, and the thing most likely to
 * be got wrong":
 *
 * > **Every direct gesture is a parameter edit.** Push a wall face and the wall gets thicker —
 * > you are not pushing a mesh that resembles a wall.
 *
 * ⚠ **So nothing here moves geometry.** Every function below answers *which parameter did that
 * drag mean*, changes it, and lets `solve.ts` produce the geometry again. A gesture that edited
 * emitted geometry directly would be refused by Draft's §17.4 guard anyway — which is B3 doing
 * its job, because the refusal is what stops this file quietly becoming a mesh editor.
 *
 * ⚠ **The refusal is the feature** (§3.5, `plan.md` §4.4). A gesture that maps to no parameter
 * is refused **with the reason** and offered `DETACH`, because *"a tool that lets you push any
 * face produces a model that is a mesh wearing a wall's name, and every schedule, section and
 * quantity taken off it afterwards is fiction."*
 */

import { t } from "../../i18n/t";
import { dist, type Point } from "../../engine/geometry/vec";
import type { Entity } from "../../engine/scene/entity";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import { beamRun, END_A_PARAMETER, END_B_PARAMETER, writeEnd } from "./beam";
import { braceRun, BRACE_START_PARAMETER, BRACE_END_PARAMETER, writeBraceEnd } from "./brace";
import { massFaces, massFootprint, massOwnsGeometry, polygonArea } from "./mass";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "./opening";
import { typeEditWarning } from "./elementType";
import {
  ALIGNMENT_PARAMETER,
  LAYERS_PARAMETER,
  readLayers,
  totalThickness,
  writeLayers,
} from "./wallType";

/** What a drag on an element can mean (spec.md §3.3's table, the rows that are built). */
export type WallGrab =
  /** An endpoint of the location line — an INSTANCE edit. */
  | { readonly kind: "end"; readonly elementId: string; readonly at: "start" | "end" }
  /** A face — a TYPE edit, because thickness belongs to the type (§4.2). */
  | { readonly kind: "face"; readonly elementId: string; readonly side: 1 | -1 }
  /**
   * A **mass** face (spec.md §3.6's *"push and pull it"*).
   *
   * ⚠ **The one push that needs no confirmation, and the reason is B16.** A wall's face is
   * its type's thickness, so pushing it changes every wall of that type and §1.2 requires
   * asking first. A mass's geometry is **authored and instance-level** — pushing one mass's
   * face changes that mass and nothing else — so there is no question to ask and the drag
   * can simply apply. That asymmetry is B16 showing through in the interaction layer rather
   * than an inconsistency in it.
   */
  | { readonly kind: "massFace"; readonly elementId: string; readonly faceIndex: number }
  /** Slide a hosted door, window, or opening along its host wall centerline. */
  | { readonly kind: "openingSlide"; readonly elementId: string; readonly hostWallId: string }
  /** Drag a boundary corner vertex of a floor, roof, ceiling, or slab foundation. */
  | { readonly kind: "pointMove"; readonly elementId: string; readonly vertexIndex: number }
  /** Drag either end of a structural beam or brace. */
  | { readonly kind: "linearEnd"; readonly elementId: string; readonly at: "start" | "end" }
  /** Drag start or end angle of a curved arc wall. */
  | { readonly kind: "arcEnd"; readonly elementId: string; readonly at: "start" | "end" }
  /** Drag radius of a curved arc wall. */
  | { readonly kind: "arcRadius"; readonly elementId: string }
  /** Drag a room tag offset (adds a leader line when offset > 50 mm). */
  | { readonly kind: "roomTag"; readonly elementId: string }
  /** Drag a Level datum line/bubble vertically inside a live section or elevation view. */
  | { readonly kind: "sectionLevel"; readonly elementId: string }
  /** Drag top/head or sill height of a wall/door/window vertically inside a section/elevation view. */
  | { readonly kind: "sectionHeight"; readonly elementId: string; readonly edge: "top" | "sill" };

export type BimGrab = WallGrab;

export interface BimGripVisual {
  readonly point: Point;
  readonly kind: WallGrab["kind"];
  readonly shape: "square" | "diamond" | "circle";
  readonly elementId: string;
}

export const ROOM_TAG_OFFSET_X_PARAMETER = "tagOffsetX";
export const ROOM_TAG_OFFSET_Y_PARAMETER = "tagOffsetY";

function arcPointAt(center: Point, radius: number, angle: number): Point {
  return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
}

function projectOntoArc(
  world: Point,
  center: Point,
  startAngle: number,
  endAngle: number,
): { distAlong: number; arcLen: number; t: number; point: Point; radius?: number } {
  const sweep = endAngle - startAngle;
  const rawAngle = Math.atan2(world.y - center.y, world.x - center.x);
  const absSweep = Math.abs(sweep);
  if (absSweep < 1e-6) return { distAlong: 0, arcLen: 0, t: 0, point: center };
  // Measure positive delta in sweep direction modulo 2*PI
  let delta = sweep > 0 ? rawAngle - startAngle : startAngle - rawAngle;
  delta = ((delta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  let t: number;
  if (delta <= absSweep) {
    t = delta / absSweep;
  } else {
    const distToEnd = delta - absSweep;
    const distToStart = Math.PI * 2 - delta;
    t = distToEnd < distToStart ? 1 : 0;
  }
  const theta = startAngle + t * sweep;
  return { distAlong: t, arcLen: absSweep, t, point: { x: Math.cos(theta), y: Math.sin(theta) } };
}

function roomTagAnchor(element: Element): Point | null {
  const loc = element.location;
  let base: Point | null = null;
  if (loc?.kind === "line") base = loc.start;
  else if (loc?.kind === "boundary" && loc.points.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const p of loc.points) {
      sx += p.x;
      sy += p.y;
    }
    base = { x: sx / loc.points.length, y: sy / loc.points.length };
  }
  if (!base) return null;
  const ox = typeof element.parameters[ROOM_TAG_OFFSET_X_PARAMETER] === "number"
    ? (element.parameters[ROOM_TAG_OFFSET_X_PARAMETER] as number)
    : 0;
  const oy = typeof element.parameters[ROOM_TAG_OFFSET_Y_PARAMETER] === "number"
    ? (element.parameters[ROOM_TAG_OFFSET_Y_PARAMETER] as number)
    : 0;
  return { x: base.x + ox, y: base.y + oy };
}

function openingWorldPoint(model: ElementModel, opening: Element): { point: Point; wallId: string; centre: number; width: number; wallLen: number } | null {
  if (opening.host.kind !== "element") return null;
  const hostWall = model.element(opening.host.id);
  if (!hostWall || hostWall.category !== "wall" || !hostWall.location) return null;
  const rawW = opening.parameters[WIDTH_PARAMETER] ?? model.type(opening.typeId)?.values[WIDTH_PARAMETER];
  const width = typeof rawW === "number" && Number.isFinite(rawW) ? rawW : opening.category === "window" ? 1200 : 900;
  if (hostWall.location.kind === "line") {
    const { start, end } = hostWall.location;
    const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
    if (wallLen <= 1e-6) return null;
    const rawD = opening.parameters[DISTANCE_PARAMETER] ?? model.type(opening.typeId)?.values[DISTANCE_PARAMETER];
    const centre = typeof rawD === "number" && Number.isFinite(rawD) ? rawD : wallLen / 2;
    const paramT = Math.max(0, Math.min(1, centre / wallLen));
    return {
      point: { x: start.x + (end.x - start.x) * paramT, y: start.y + (end.y - start.y) * paramT },
      wallId: hostWall.id,
      centre,
      width,
      wallLen,
    };
  }
  if (hostWall.location.kind === "arc") {
    const { center, radius, startAngle, endAngle } = hostWall.location;
    const sweep = endAngle - startAngle;
    const wallLen = Math.abs(sweep) * radius;
    if (!(radius > 0) || wallLen <= 1e-6) return null;
    const rawD = opening.parameters[DISTANCE_PARAMETER] ?? model.type(opening.typeId)?.values[DISTANCE_PARAMETER];
    const centre = typeof rawD === "number" && Number.isFinite(rawD) ? rawD : wallLen / 2;
    const paramT = Math.max(0, Math.min(1, centre / wallLen));
    const theta = startAngle + paramT * sweep;
    return {
      point: arcPointAt(center, radius, theta),
      wallId: hostWall.id,
      centre,
      width,
      wallLen,
    };
  }
  return null;
}

/**
 * What is under the cursor, if it is something §3.3 knows how to push.
 *
 * ⚠ **An END beats a FACE when both are in range**, and the order is the behaviour: the two
 * are within a wall-thickness of each other at every corner, and dragging a wall's end is far
 * more common than changing its type. Getting this backwards would mean every attempt to
 * lengthen a wall silently proposed re-thicknessing the whole building.
 */
export function grabAt(
  model: ElementModel,
  world: Point,
  tolerance: number,
): WallGrab | null {
  let best: { grab: WallGrab; distance: number } | null = null;

  // 1. Hosted opening slide handle (door / window / opening midpoint on host wall)
  for (const element of model.elements()) {
    if (element.category !== "door" && element.category !== "window" && element.category !== "opening") continue;
    const info = openingWorldPoint(model, element);
    if (!info) continue;
    const d = dist(world, info.point);
    if (d <= tolerance && (!best || d < best.distance)) {
      best = {
        grab: { kind: "openingSlide", elementId: element.id, hostWallId: info.wallId },
        distance: d,
      };
    }
  }
  if (best) return best.grab;

  // 2. Wall endpoints (straight and arc walls) + arc wall mid-radius handle
  for (const element of model.elements()) {
    if (element.category !== "wall") continue;
    const loc = element.location;
    if (!loc) continue;
    if (loc.kind === "line") {
      for (const at of ["start", "end"] as const) {
        const d = dist(world, loc[at]);
        if (d <= tolerance && (!best || d < best.distance)) {
          best = { grab: { kind: "end", elementId: element.id, at }, distance: d };
        }
      }
      continue;
    }
    if (loc.kind === "arc") {
      const startPt = arcPointAt(loc.center, loc.radius, loc.startAngle);
      const endPt = arcPointAt(loc.center, loc.radius, loc.endAngle);
      const midPt = arcPointAt(loc.center, loc.radius, (loc.startAngle + loc.endAngle) / 2);
      const dStart = dist(world, startPt);
      if (dStart <= tolerance && (!best || dStart < best.distance)) {
        best = { grab: { kind: "arcEnd", elementId: element.id, at: "start" }, distance: dStart };
      }
      const dEnd = dist(world, endPt);
      if (dEnd <= tolerance && (!best || dEnd < best.distance)) {
        best = { grab: { kind: "arcEnd", elementId: element.id, at: "end" }, distance: dEnd };
      }
      const dMid = dist(world, midPt);
      if (dMid <= tolerance && (!best || dMid < best.distance)) {
        best = { grab: { kind: "arcRadius", elementId: element.id }, distance: dMid };
      }
    }
  }
  if (best) return best.grab;

  // 2b. Room tag drag handle
  for (const element of model.elements()) {
    if (element.category !== "room") continue;
    const tagPt = roomTagAnchor(element);
    if (!tagPt) continue;
    const d = dist(world, tagPt);
    if (d <= tolerance && (!best || d < best.distance)) {
      best = { grab: { kind: "roomTag", elementId: element.id }, distance: d };
    }
  }
  if (best) return best.grab;

  // 3. Structural beam/brace, curtainWall, stair, and railing linear endpoints
  for (const element of model.elements()) {
    if (
      element.category !== "beam" &&
      element.category !== "brace" &&
      element.category !== "curtainWall" &&
      element.category !== "stair" &&
      element.category !== "railing"
    ) {
      continue;
    }
    const run = memberEndpoints(model, element);
    if (!run) continue;
    for (const at of ["start", "end"] as const) {
      const d = dist(world, run[at]);
      if (d <= tolerance && (!best || d < best.distance)) {
        best = { grab: { kind: "linearEnd", elementId: element.id, at }, distance: d };
      }
    }
  }
  if (best) return best.grab;

  // 4. Boundary vertices on floor / slab foundation / roof / ceiling & polyline vertices on railing
  for (const element of model.elements()) {
    if (
      element.category !== "floor" &&
      element.category !== "foundation" &&
      element.category !== "roof" &&
      element.category !== "ceiling" &&
      element.category !== "railing"
    ) {
      continue;
    }
    const loc = element.location;
    if (!loc || (loc.kind !== "boundary" && !(element.category === "railing" && loc.kind === "polyline"))) continue;
    for (let i = 0; i < loc.points.length; i++) {
      const d = dist(world, loc.points[i]!);
      if (d <= tolerance && (!best || d < best.distance)) {
        best = { grab: { kind: "pointMove", elementId: element.id, vertexIndex: i }, distance: d };
      }
    }
  }
  if (best) return best.grab;

  // 5. Only if no handle is in range — wall faces.
  for (const element of model.elements()) {
    if (element.category !== "wall") continue;
    const loc = element.location;
    if (!loc || loc.kind !== "line") continue;
    const side = faceSideAt(model, element, world, tolerance);
    if (side) return { kind: "face", elementId: element.id, side };
  }

  // 6. Masses are looked at LAST, and that ordering is deliberate.
  for (const element of model.elements()) {
    if (element.category !== "mass") continue;
    for (const face of massFaces(element)) {
      if (distanceToSegment(world, face.start, face.end) <= tolerance) {
        return { kind: "massFace", elementId: element.id, faceIndex: face.index };
      }
    }
  }
  return null;
}

/** Perpendicular distance from a point to a segment, clamped to its ends. */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const segT = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return dist(p, { x: a.x + dx * segT, y: a.y + dy * segT });
}

/**
 * Push a mass's face (spec.md §3.6's *"push and pull it"*).
 *
 * **Moves that footprint edge perpendicular to itself**, carrying both of its points, so the
 * shape stays closed and its other edges keep their directions. That is what push/pull means
 * on a prism, and it is why the whole footprint is rewritten rather than one point moved.
 *
 * ⚠ **The face COUNT does not change**, so every element following any face of this mass
 * keeps following it (`mass.ts`'s `faceCount`). Pushing a mass out is the ordinary design
 * move, and it would be useless if it broke every wall made from the mass — which is exactly
 * what inserting a point would do, correctly, for a different gesture.
 *
 * ⚠ **No §1.2 confirmation, because there is nothing to confirm** — see `WallGrab`'s note.
 */
export function pushMassFace(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "massFace" }>,
  world: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; points: Point[] } | { refused: string } {
  const element = model.element(grab.elementId);
  if (!element || element.category !== "mass") {
    return { refused: "That is not a mass face" };
  }
  const points = massFootprint(element);
  if (!points) return { refused: "That mass has no footprint to push" };

  const a = points[grab.faceIndex];
  const b = points[(grab.faceIndex + 1) % points.length];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { refused: "That face has no length" };

  // Signed distance from the face line to the cursor, along the face's own normal.
  const normal = { x: -dy / len, y: dx / len };
  const moved = (world.x - a.x) * normal.x + (world.y - a.y) * normal.y;

  const next = points.map((p, i) =>
    i === grab.faceIndex || i === (grab.faceIndex + 1) % points.length
      ? { x: p.x + normal.x * moved, y: p.y + normal.y * moved }
      : { x: p.x, y: p.y },
  );

  // ⚠ Refused rather than allowed to collapse: a footprint pushed through itself has a
  // self-intersecting outline, and every area, volume and face taken off it afterwards is a
  // well-formed answer to a question that has none. Same discipline as §4.3's unsolvable join.
  if (polygonArea(next) < 1e-6) {
    return {
      refused:
        "Pushing that face any further would collapse the mass — it would enclose no area, " +
        "and every area and volume measured from it afterwards would be meaningless.",
    };
  }

  const feedback: GestureFeedback = {
    label: `mass face moved ${Math.round(Math.abs(moved))}, gross area ${
      Math.round(polygonArea(next) / 1000) / 1000
    } m²`,
    // ⚠ Always null: a mass's geometry is instance-level (B16), so no other element changes.
    typeWarning: null,
  };
  if (opts.preview) return { feedback, points: next };

  element.location = { kind: "boundary", points: next };
  return { feedback, points: next };
}

/** Which face of a wall the cursor is on, or null. */
function faceSideAt(
  model: ElementModel,
  element: Element,
  world: Point,
  tolerance: number,
): 1 | -1 | null {
  const loc = element.location;
  if (!loc || loc.kind !== "line") return null;
  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;

  // Distance along and across the location line.
  const along = ((world.x - loc.start.x) * dx + (world.y - loc.start.y) * dy) / (len * len);
  if (along < 0 || along > 1) return null;
  const across = ((world.x - loc.start.x) * -dy + (world.y - loc.start.y) * dx) / len;

  const half = wallHalfThickness(model, element);
  // Within tolerance of either face line.
  if (Math.abs(Math.abs(across) - half) > tolerance) return null;
  return across >= 0 ? 1 : -1;
}

function wallHalfThickness(model: ElementModel, element: Element): number {
  const type = model.type(element.typeId);
  const { layers } = readLayers(type?.values[LAYERS_PARAMETER] ?? null);
  if (layers.length) return totalThickness(layers) / 2;
  const raw = type?.values["thickness"];
  return (typeof raw === "number" && raw > 0 ? raw : 100) / 2;
}

/** What a live drag should say at the cursor (spec.md §3.3). */
export interface GestureFeedback {
  /** "wall thickness 200 → 240" — the parameter, named, with both values. */
  readonly label: string;
  /** ⚠ Present when applying would change a TYPE, and therefore every instance of it (§1.2). */
  readonly typeWarning: string | null;
}

/** Move a wall's endpoint — an instance edit, no confirmation (spec.md §3.3). */
export function dragWallEnd(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "end" }>,
  to: Point,
): { feedback: GestureFeedback } | { refused: string } {
  const element = model.element(grab.elementId);
  const loc = element?.location;
  if (!element || !loc || loc.kind !== "line") {
    return { refused: "That wall has no straight location line to drag" };
  }
  // ⚠ **A wall that follows a mass face may not have its ends dragged** (§3.6). The drag
  // would succeed and the very next regeneration would overwrite it from the mass — an edit
  // that vanishes when an unrelated thing changes, which B3 calls *worse than a refusal*.
  //
  // ⚠ **Only the ENDS, and that precision is the point.** A mass face supplies the wall's
  // *location line* and nothing else, so `pushWallFace` is deliberately NOT refused here:
  // thickness is a **type** parameter (§4.2) and a mass has no opinion about it. Refusing
  // both would make a mass-derived wall un-thickenable for no reason anyone could state.
  const followed = massOwnsGeometry(element);
  if (followed) {
    return {
      refused:
        `This wall follows face ${followed.faceIndex + 1} of mass "${followed.massId}", so its ` +
        `line is the mass's to move. Move the mass, or detach this wall from ` +
        `it and then drag it. Its thickness is still yours to push.`,
    };
  }

  const other = grab.at === "start" ? loc.end : loc.start;
  if (dist(other, to) < 1e-6) {
    // §3.5's discipline: refuse with the reason rather than making a zero-length wall that
    // then reports itself as an error on the next regeneration.
    return { refused: "A wall cannot end where it starts — drag further from the other end" };
  }
  const before = dist(loc.start, loc.end);
  element.location = { kind: "line", start: grab.at === "start" ? to : loc.start, end: grab.at === "end" ? to : loc.end };
  const after = dist(element.location.start, element.location.end);
  return {
    feedback: {
      label: `wall length ${Math.round(before)} → ${Math.round(after)}`,
      typeWarning: null,
    },
  };
}

/**
 * Push a wall's face — a **type** edit (spec.md §3.3, §4.2).
 *
 * ⚠ **This changes every wall of that type, and §1.2 requires saying so BEFORE it happens.**
 * `typeWarning` carries the sentence; a caller that applies without showing it has skipped the
 * one protection §1.2 exists for. `preview` computes without writing, so a live drag can show
 * the number and the warning together and only commit when the user accepts.
 */
export function pushWallFace(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "face" }>,
  world: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; thickness: number } | { refused: string } {
  const element = model.element(grab.elementId);
  const type = element ? model.type(element.typeId) : undefined;
  const loc = element?.location;
  if (!element || !type || !loc || loc.kind !== "line") {
    return { refused: "That wall has no straight location line to push" };
  }

  const { layers } = readLayers(type.values[LAYERS_PARAMETER] ?? null);
  if (layers.length > 1) {
    // ⚠ §3.5's refusal, and the case `plan.md` §4.4 names: the face is produced by the layer
    // structure, so no single number describes the drag.
    return {
      refused:
        `That face is produced by "${type.name}"'s ${layers.length} layers — pushing it would ` +
        `give a shape the wall type cannot describe. Edit the type's layers, or DETACH this ` +
        `wall to plain geometry.`,
    };
  }

  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { refused: "That wall has no length" };
  const across = ((world.x - loc.start.x) * -dy + (world.y - loc.start.y) * dx) / len;

  const before = totalThickness(layers.length ? layers : []) || Number(type.values["thickness"]) || 200;
  // ⚠ The alignment decides which side the wall grows from (§3.3, §4.1). Centre-aligned, the
  // face is at half the thickness, so the drag distance is doubled.
  const alignment = type.values[ALIGNMENT_PARAMETER];
  const centred = alignment === undefined || alignment === "wallCentre";
  const next = Math.max(1, Math.round(centred ? Math.abs(across) * 2 : Math.abs(across)));

  const instances = model.instanceCount(type.id);
  const feedback: GestureFeedback = {
    label: `wall thickness ${Math.round(before)} → ${next}`,
    typeWarning: typeEditWarning(type, instances),
  };
  if (opts.preview) return { feedback, thickness: next };

  if (layers.length === 1) {
    type.values[LAYERS_PARAMETER] = writeLayers([{ ...layers[0], thickness: next }]);
  } else {
    type.values["thickness"] = next;
  }
  return { feedback, thickness: next };
}

/** Slide a hosted door, window, or opening along its host wall centerline. */
export function slideOpening(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "openingSlide" }>,
  world: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; distance: number } | { refused: string } {
  const opening = model.element(grab.elementId);
  if (!opening) return { refused: t("bim.gesture.refuse.openingMissing") };
  const info = openingWorldPoint(model, opening);
  if (!info || info.wallId !== grab.hostWallId) {
    return { refused: t("bim.gesture.refuse.openingHost") };
  }
  const wall = model.element(info.wallId)!;
  const loc = wall.location;
  let len = 0;
  let rawAlong = 0;
  if (loc?.kind === "line") {
    const dx = loc.end.x - loc.start.x;
    const dy = loc.end.y - loc.start.y;
    len = Math.hypot(dx, dy);
    rawAlong = ((world.x - loc.start.x) * dx + (world.y - loc.start.y) * dy) / len;
  } else if (loc?.kind === "arc") {
    const proj = projectOntoArc(world, loc.center, loc.startAngle, loc.endAngle);
    len = proj.arcLen * loc.radius;
    rawAlong = proj.t * len;
  } else {
    return { refused: t("bim.gesture.refuse.openingHost") };
  }
  const minMargin = Math.min(len * 0.45, info.width / 2 + 50);
  const next = Math.round(Math.max(minMargin, Math.min(len - minMargin, rawAlong)));

  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.offset", { from: Math.round(info.centre), to: next }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback, distance: next };
  opening.parameters[DISTANCE_PARAMETER] = next;
  return { feedback, distance: next };
}

/** Drag either endpoint angle of a curved arc wall. */
export function dragArcWallEnd(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "arcEnd" }>,
  to: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback } | { refused: string } {
  const element = model.element(grab.elementId);
  const loc = element?.location;
  if (!element || !loc || loc.kind !== "arc") {
    return { refused: t("bim.gesture.refuse.arcMissing") };
  }
  const nextAngle = Math.atan2(to.y - loc.center.y, to.x - loc.center.x);
  const nextStart = grab.at === "start" ? nextAngle : loc.startAngle;
  const nextEnd = grab.at === "end" ? nextAngle : loc.endAngle;
  const beforeLen = Math.abs(loc.endAngle - loc.startAngle) * loc.radius;
  const sweep = nextEnd - nextStart;
  if (Math.abs(sweep) < 0.02) {
    return { refused: t("bim.gesture.refuse.arcCollapsed") };
  }
  const afterLen = Math.abs(sweep) * loc.radius;
  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.arcLength", {
      from: Math.round(beforeLen),
      to: Math.round(afterLen),
    }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback };
  element.location = { ...loc, startAngle: nextStart, endAngle: nextEnd };
  return { feedback };
}

/** Drag radius of a curved arc wall. */
export function dragArcWallRadius(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "arcRadius" }>,
  to: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; radius: number } | { refused: string } {
  const element = model.element(grab.elementId);
  const loc = element?.location;
  if (!element || !loc || loc.kind !== "arc") {
    return { refused: t("bim.gesture.refuse.arcMissing") };
  }
  const minRadius = Math.max(150, wallHalfThickness(model, element) + 50);
  const nextRadius = Math.round(Math.max(minRadius, dist(loc.center, to)));
  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.arcRadius", {
      from: Math.round(loc.radius),
      to: nextRadius,
    }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback, radius: nextRadius };
  element.location = { ...loc, radius: nextRadius };
  return { feedback, radius: nextRadius };
}

/** Drag a room's tag offset relative to its room anchor point. */
export function dragRoomTag(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "roomTag" }>,
  to: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; offsetX: number; offsetY: number } | { refused: string } {
  const element = model.element(grab.elementId);
  if (!element || element.category !== "room" || !element.location) {
    return { refused: t("bim.gesture.refuse.roomMissing") };
  }
  const loc = element.location;
  let base: Point | null = null;
  if (loc.kind === "line") base = loc.start;
  else if (loc.kind === "boundary" && loc.points.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const p of loc.points) {
      sx += p.x;
      sy += p.y;
    }
    base = { x: sx / loc.points.length, y: sy / loc.points.length };
  }
  if (!base) return { refused: t("bim.gesture.refuse.roomMissing") };
  const offsetX = Math.round(to.x - base.x);
  const offsetY = Math.round(to.y - base.y);
  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.roomTag", { x: offsetX, y: offsetY }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback, offsetX, offsetY };
  element.parameters[ROOM_TAG_OFFSET_X_PARAMETER] = offsetX;
  element.parameters[ROOM_TAG_OFFSET_Y_PARAMETER] = offsetY;
  return { feedback, offsetX, offsetY };
}

function memberEndpoints(
  model: ElementModel,
  element: Element,
): { start: Point; end: Point } | null {
  if (element.category === "beam") {
    const res = beamRun(model, element);
    return "refusal" in res ? null : { start: res.a, end: res.b };
  }
  if (element.category === "brace") {
    const res = braceRun(model, element);
    return "refusal" in res ? null : { start: res.a, end: res.b };
  }
  if (
    (element.category === "curtainWall" ||
      element.category === "stair" ||
      element.category === "railing") &&
    element.location?.kind === "line"
  ) {
    return { start: element.location.start, end: element.location.end };
  }
  return null;
}

/** Drag a boundary corner vertex of a floor, roof, ceiling, slab foundation, or railing polyline. */
export function movePointElement(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "pointMove" }>,
  to: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback; at: Point } | { refused: string } {
  const element = model.element(grab.elementId);
  const loc = element?.location;
  if (!element || !loc || (loc.kind !== "boundary" && !(element.category === "railing" && loc.kind === "polyline"))) {
    return { refused: t("bim.gesture.refuse.boundaryMissing") };
  }
  const prev = loc.points[grab.vertexIndex];
  if (!prev) return { refused: t("bim.gesture.refuse.vertexOutOfRange") };
  const next = loc.points.map((p, i) => (i === grab.vertexIndex ? { x: to.x, y: to.y } : p));
  if (loc.kind === "boundary" && next.length >= 3 && polygonArea(next) < 1e-6) {
    return { refused: t("bim.gesture.refuse.boundaryCollapsed") };
  }
  const delta = Math.round(dist(prev, to));
  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.moveVertex", {
      delta,
      x: Math.round(to.x),
      y: Math.round(to.y),
    }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback, at: to };
  element.location = loc.kind === "polyline" ? { kind: "polyline", points: next } : { kind: "boundary", points: next };
  return { feedback, at: to };
}

/** Drag either endpoint of a linear beam, brace, curtain wall, stair, or railing. */
export function dragLinearEnd(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "linearEnd" }>,
  to: Point,
  opts: { preview?: boolean } = {},
): { feedback: GestureFeedback } | { refused: string } {
  const element = model.element(grab.elementId);
  if (
    !element ||
    (element.category !== "beam" &&
      element.category !== "brace" &&
      element.category !== "curtainWall" &&
      element.category !== "stair" &&
      element.category !== "railing")
  ) {
    return { refused: t("bim.gesture.refuse.memberKind") };
  }
  const run = memberEndpoints(model, element);
  if (!run) {
    return { refused: t("bim.gesture.refuse.memberNoEnds") };
  }
  const other = grab.at === "start" ? run.end : run.start;
  const isArchLinear =
    element.category === "curtainWall" ||
    element.category === "stair" ||
    element.category === "railing";
  if (dist(other, to) < (isArchLinear ? 200 : 1e-6)) {
    return { refused: t("bim.gesture.refuse.memberZeroLength") };
  }
  const before = dist(run.start, run.end);
  const after = dist(other, to);
  const feedback: GestureFeedback = {
    label: t("bim.gesture.label.memberLength", {
      category: element.category,
      from: Math.round(before),
      to: Math.round(after),
    }),
    typeWarning: null,
  };
  if (opts.preview) return { feedback };
  if (element.category === "brace") {
    const brace = braceRun(model, element);
    if ("refusal" in brace) return { refused: brace.refusal };
    const z = grab.at === "start" ? brace.a.z : brace.b.z;
    const paramKey = grab.at === "start" ? BRACE_START_PARAMETER : BRACE_END_PARAMETER;
    element.parameters[paramKey] = writeBraceEnd({ kind: "point", x: to.x, y: to.y, z });
  } else if (isArchLinear) {
    element.location = {
      kind: "line",
      start: grab.at === "start" ? { x: to.x, y: to.y } : run.start,
      end: grab.at === "end" ? { x: to.x, y: to.y } : run.end,
    };
  } else {
    const paramKey = grab.at === "start" ? END_A_PARAMETER : END_B_PARAMETER;
    element.parameters[paramKey] = writeEnd({ kind: "point", at: { x: to.x, y: to.y } });
  }
  return { feedback };
}

/**
 * Visible direct-manipulation grip handles for currently selected BIM elements.
 */
export function bimGripsForSelection(
  model: ElementModel,
  selectedElementIds: ReadonlySet<string>,
): BimGripVisual[] {
  const out: BimGripVisual[] = [];
  for (const id of selectedElementIds) {
    const el = model.element(id);
    if (!el) continue;
    if (el.category === "wall" && el.location?.kind === "line") {
      const { start, end } = el.location;
      out.push(
        { point: start, kind: "end", shape: "square", elementId: id },
        { point: end, kind: "end", shape: "square", elementId: id },
      );
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        const half = wallHalfThickness(model, el);
        out.push({
          point: {
            x: (start.x + end.x) / 2 + (-dy / len) * half,
            y: (start.y + end.y) / 2 + (dx / len) * half,
          },
          kind: "face",
          shape: "diamond",
          elementId: id,
        });
      }
      continue;
    }
    if (el.category === "wall" && el.location?.kind === "arc") {
      const { center, radius, startAngle, endAngle } = el.location;
      out.push(
        { point: arcPointAt(center, radius, startAngle), kind: "arcEnd", shape: "square", elementId: id },
        { point: arcPointAt(center, radius, endAngle), kind: "arcEnd", shape: "square", elementId: id },
        { point: arcPointAt(center, radius, (startAngle + endAngle) / 2), kind: "arcRadius", shape: "diamond", elementId: id },
      );
      continue;
    }
    if (el.category === "room") {
      const tagPt = roomTagAnchor(el);
      if (tagPt) {
        out.push({ point: tagPt, kind: "roomTag", shape: "diamond", elementId: id });
      }
      continue;
    }
    if (el.category === "door" || el.category === "window" || el.category === "opening") {
      const info = openingWorldPoint(model, el);
      if (info) {
        out.push({ point: info.point, kind: "openingSlide", shape: "circle", elementId: id });
      }
      continue;
    }
    if (
      (el.category === "floor" ||
        el.category === "foundation" ||
        el.category === "roof" ||
        el.category === "ceiling") &&
      el.location?.kind === "boundary"
    ) {
      for (const p of el.location.points) {
        out.push({ point: p, kind: "pointMove", shape: "square", elementId: id });
      }
      continue;
    }
    if (el.category === "railing" && el.location?.kind === "polyline") {
      for (const p of el.location.points) {
        out.push({ point: p, kind: "pointMove", shape: "square", elementId: id });
      }
      continue;
    }
    if (
      el.category === "beam" ||
      el.category === "brace" ||
      el.category === "curtainWall" ||
      el.category === "stair" ||
      el.category === "railing"
    ) {
      const run = memberEndpoints(model, el);
      if (run) {
        out.push(
          { point: run.start, kind: "linearEnd", shape: "square", elementId: id },
          { point: run.end, kind: "linearEnd", shape: "square", elementId: id },
        );
      }
      continue;
    }
    if (el.category === "mass") {
      for (const face of massFaces(el)) {
        out.push({
          point: { x: (face.start.x + face.end.x) / 2, y: (face.start.y + face.end.y) / 2 },
          kind: "massFace",
          shape: "diamond",
          elementId: id,
        });
      }
    }
  }
  return out;
}

function projectedBoundsForOwner(
  entities: Iterable<Entity>,
  ownerKey: string,
): { minX: number; maxX: number; minY: number; maxY: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const bump = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  };
  for (const e of entities) {
    if (e.generatedBy !== ownerKey) continue;
    if (e.type === "line") {
      bump(e.a);
      bump(e.b);
    } else if (e.type === "polyline") {
      for (const v of e.vertices) bump(v);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, maxX, minY, maxY };
}

/**
 * Interactive vertical grips for live section and elevation views:
 * - Circle grips at the right end of every Level datum line to adjust storey elevation.
 * - Diamond grips at the top (and sill for windows) of selected walls, doors, and windows.
 */
export function sectionGripsForSelection(
  model: ElementModel,
  entities: readonly Entity[],
  selectedElementIds: ReadonlySet<string>,
): BimGripVisual[] {
  const out: BimGripVisual[] = [];
  for (const lvl of model.levels()) {
    const b = projectedBoundsForOwner(entities, `level:${lvl.id}`);
    if (b) {
      out.push({
        point: { x: b.maxX, y: lvl.elevation },
        kind: "sectionLevel",
        shape: "circle",
        elementId: lvl.id,
      });
    }
  }
  for (const id of selectedElementIds) {
    const el = model.element(id);
    if (!el || (el.category !== "wall" && el.category !== "door" && el.category !== "window")) {
      continue;
    }
    const b = projectedBoundsForOwner(entities, `element:${id}`);
    if (!b) continue;
    const midX = (b.minX + b.maxX) / 2;
    out.push({
      point: { x: midX, y: b.maxY },
      kind: "sectionHeight",
      shape: "diamond",
      elementId: id,
    });
    if (el.category === "window") {
      out.push({
        point: { x: midX, y: b.minY },
        kind: "sectionHeight",
        shape: "diamond",
        elementId: id,
      });
    }
  }
  return out;
}

/** Hit-test vertical level and element height grips in an active section or elevation view. */
export function grabSectionAt(
  model: ElementModel,
  entities: readonly Entity[],
  selectedElementIds: ReadonlySet<string>,
  world: Point,
  tolerance: number,
): Extract<WallGrab, { kind: "sectionLevel" | "sectionHeight" }> | null {
  for (const id of selectedElementIds) {
    const el = model.element(id);
    if (!el || (el.category !== "wall" && el.category !== "door" && el.category !== "window")) {
      continue;
    }
    const b = projectedBoundsForOwner(entities, `element:${id}`);
    if (!b) continue;
    const midX = (b.minX + b.maxX) / 2;
    const dTop = dist(world, { x: midX, y: b.maxY });
    if (dTop <= tolerance) {
      return { kind: "sectionHeight", elementId: id, edge: "top" };
    }
    const dSill = dist(world, { x: midX, y: b.minY });
    if (el.category === "window" && dSill <= tolerance) {
      return { kind: "sectionHeight", elementId: id, edge: "sill" };
    }
  }
  for (const lvl of model.levels()) {
    const b = projectedBoundsForOwner(entities, `level:${lvl.id}`);
    if (!b) continue;
    const dBubble = dist(world, { x: b.maxX, y: lvl.elevation });
    if (
      dBubble <= tolerance * 1.4 ||
      (world.x >= b.minX && world.x <= b.maxX && Math.abs(world.y - lvl.elevation) <= tolerance)
    ) {
      return { kind: "sectionLevel", elementId: lvl.id };
    }
  }
  return null;
}

/** Drag a Level datum line vertically in a section/elevation view to update its elevation. */
export function dragSectionLevel(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "sectionLevel" }>,
  to: Point,
  options?: { preview?: boolean },
): { readonly feedback: { readonly label: string; readonly typeWarning: string | null } } | { readonly refused: string } {
  const lvl = model.level(grab.elementId);
  if (!lvl) return { refused: t("bim.gesture.refuse.missingElement") };
  const before = Math.round(lvl.elevation);
  const nextElev = Math.round(to.y / 10) * 10;
  const feedback = {
    label: t("bim.gesture.label.levelElevation", { name: lvl.name, from: before, to: nextElev }),
    typeWarning: null,
  };
  if (options?.preview) return { feedback };
  model.addLevel({ ...lvl, elevation: nextElev });
  return { feedback };
}

/** Drag a wall top or door/window head or sill vertically in a section/elevation view. */
export function dragSectionHeight(
  model: ElementModel,
  grab: Extract<WallGrab, { kind: "sectionHeight" }>,
  to: Point,
  options?: { preview?: boolean },
): { readonly feedback: { readonly label: string; readonly typeWarning: string | null } } | { readonly refused: string } {
  const el = model.element(grab.elementId);
  if (!el) return { refused: t("bim.gesture.refuse.missingElement") };
  const baseElev = model.level(el.level)?.elevation ?? 0;
  const targetRel = Math.round((to.y - baseElev) / 10) * 10;

  if (el.category === "wall") {
    const nextH = Math.max(300, targetRel);
    const prevH = Number(el.parameters.height ?? model.type(el.typeId)?.values.height ?? 3000);
    const feedback = {
      label: t("bim.gesture.label.elementHeight", { from: Math.round(prevH), to: nextH }),
      typeWarning: null,
    };
    if (options?.preview) return { feedback };
    el.parameters.height = nextH;
    return { feedback };
  }

  if (el.category === "door" || el.category === "window") {
    const ty = model.type(el.typeId);
    const prevSill = Number(el.parameters[SILL_PARAMETER] ?? ty?.values[SILL_PARAMETER] ?? (el.category === "window" ? 900 : 0));
    const prevH = Number(el.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER] ?? (el.category === "window" ? 1200 : 2100));
    if (grab.edge === "sill") {
      const nextSill = Math.max(0, Math.min(prevSill + prevH - 200, targetRel));
      const nextH = Math.max(200, prevSill + prevH - nextSill);
      const feedback = {
        label: t("bim.gesture.label.sillHeight", { from: Math.round(prevSill), to: nextSill }),
        typeWarning: null,
      };
      if (options?.preview) return { feedback };
      el.parameters[SILL_PARAMETER] = nextSill;
      el.parameters[HEIGHT_PARAMETER] = nextH;
      return { feedback };
    }
    const nextH = Math.max(300, targetRel - prevSill);
    const feedback = {
      label: t("bim.gesture.label.elementHeight", { from: Math.round(prevH), to: nextH }),
      typeWarning: null,
    };
    if (options?.preview) return { feedback };
    el.parameters[HEIGHT_PARAMETER] = nextH;
    return { feedback };
  }

  return { refused: t("bim.gesture.refuse.missingElement") };
}
