/**
 * BIM 3.0 Phase A — Direct Edit Toolkit (pure domain operations, zero React).
 *
 * - `trimWallsToCorner`: intersect and trim/extend two straight walls while preserving opening positions
 * - `splitWallAtPoint`: split a straight or arc wall and re-host doors/windows/openings cleanly
 * - `alignBimElement`: project a straight wall or point element onto a reference wall/grid axis
 * - `matchBimProperties`: copy type + non-geometric metadata + custom project parameters across same-category elements
 * - `updateLevelElevation`: adjust a level elevation cleanly across hosted elements & live section datums
 */

import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "./model";
import type { ElementId } from "./ids";
import { DESIGN_OPTION_PARAMETER } from "./designOption";
import { PHASE_CREATED_PARAMETER, PHASE_DEMOLISHED_PARAMETER } from "./phase";
import { SPEC_ITEM_PARAMETER } from "./specLink";
import { STRUCTURAL_PARAMETER } from "./structural";

const MIN_WALL_SEGMENT_MM = 50;

const MATCHED_META_KEYS = [
  PHASE_CREATED_PARAMETER,
  PHASE_DEMOLISHED_PARAMETER,
  DESIGN_OPTION_PARAMETER,
  STRUCTURAL_PARAMETER,
  SPEC_ITEM_PARAMETER,
  "fireRating",
  "finish",
  "comments",
  "acousticRating",
  "thermalTransmittance",
  "isExternal",
] as const;

function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function lineIntersection(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): Point | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const tParam = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  return {
    x: a1.x + tParam * dax,
    y: a1.y + tParam * day,
  };
}

function projectOntoLine(p: Point, a: Point, b: Point): { point: Point; distFromStart: number; length: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const len = Math.sqrt(lenSq);
  if (len < 1e-6) return { point: { x: a.x, y: a.y }, distFromStart: 0, length: 0 };
  const s = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  return {
    point: { x: a.x + s * dx, y: a.y + s * dy },
    distFromStart: s * len,
    length: len,
  };
}

function shiftHostedOpeningOffsets(
  model: ElementModel,
  hostWallId: ElementId,
  shiftMm: number,
  newWallLength: number,
): number {
  let adjusted = 0;
  for (const el of model.elements()) {
    if (el.host.kind !== "element" || el.host.id !== hostWallId) continue;
    if (typeof el.parameters.offset === "number" && Number.isFinite(el.parameters.offset)) {
      const next = el.parameters.offset + shiftMm;
      const w = typeof el.parameters.width === "number" ? el.parameters.width : 0;
      const clamped = Math.max(0, Math.min(Math.max(0, newWallLength - w), next));
      el.parameters.offset = Math.round(clamped * 100) / 100;
      adjusted += 1;
    }
  }
  return adjusted;
}

/**
 * Intersect two straight walls and trim/extend the nearer endpoint of each wall
 * to the corner point, shifting hosted opening offsets whenever a wall's `start` moves.
 */
export function trimWallsToCorner(
  model: ElementModel,
  wallIdA: ElementId,
  wallIdB: ElementId,
):
  | { ok: true; intersection: Point; adjustedOpenings: number }
  | { ok: false; reason: string } {
  if (wallIdA === wallIdB) return { ok: false, reason: "same_wall" };
  const wallA = model.element(wallIdA);
  const wallB = model.element(wallIdB);
  if (!wallA || !wallB || wallA.category !== "wall" || wallB.category !== "wall") {
    return { ok: false, reason: "requires_two_walls" };
  }
  if (wallA.location?.kind !== "line" || wallB.location?.kind !== "line") {
    return { ok: false, reason: "requires_straight_walls" };
  }

  const ix = lineIntersection(
    wallA.location.start,
    wallA.location.end,
    wallB.location.start,
    wallB.location.end,
  );
  if (!ix) return { ok: false, reason: "walls_parallel" };

  let adjustedOpenings = 0;
  const trimOne = (wall: typeof wallA) => {
    if (wall.location?.kind !== "line") return;
    const oldStart = wall.location.start;
    const oldEnd = wall.location.end;
    const dStart = dist(oldStart, ix);
    const dEnd = dist(oldEnd, ix);
    const moveStart = dStart <= dEnd;
    const nextStart = moveStart ? ix : oldStart;
    const nextEnd = moveStart ? oldEnd : ix;
    const nextLen = dist(nextStart, nextEnd);
    if (nextLen < MIN_WALL_SEGMENT_MM) return;

    if (moveStart) {
      const dx = oldEnd.x - oldStart.x;
      const dy = oldEnd.y - oldStart.y;
      const oldLen = Math.hypot(dx, dy) || 1;
      const proj = ((oldStart.x - ix.x) * dx + (oldStart.y - ix.y) * dy) / oldLen;
      adjustedOpenings += shiftHostedOpeningOffsets(model, wall.id, proj, nextLen);
    } else {
      adjustedOpenings += shiftHostedOpeningOffsets(model, wall.id, 0, nextLen);
    }
    wall.location = { kind: "line", start: nextStart, end: nextEnd };
  };

  const lenAAfter = Math.max(
    dist(ix, wallA.location.start),
    dist(ix, wallA.location.end),
  );
  const lenBAfter = Math.max(
    dist(ix, wallB.location.start),
    dist(ix, wallB.location.end),
  );
  if (lenAAfter < MIN_WALL_SEGMENT_MM || lenBAfter < MIN_WALL_SEGMENT_MM) {
    return { ok: false, reason: "segment_too_short" };
  }

  trimOne(wallA);
  trimOne(wallB);
  return { ok: true, intersection: ix, adjustedOpenings };
}

/**
 * Split a straight wall (or arc wall approximated along its chord) at the closest
 * point to `point`, preserving all metadata and re-hosting openings past the split
 * point onto the new second wall segment.
 */
export function splitWallAtPoint(
  model: ElementModel,
  wallId: ElementId,
  point?: Point,
):
  | { ok: true; firstWallId: ElementId; secondWallId: ElementId; movedOpenings: number; splitPoint: Point }
  | { ok: false; reason: string } {
  const wall = model.element(wallId);
  if (!wall || wall.category !== "wall") {
    return { ok: false, reason: "requires_wall" };
  }
  if (wall.location?.kind !== "line" && wall.location?.kind !== "arc") {
    return { ok: false, reason: "unsupported_wall_location" };
  }

  if (wall.location.kind === "line") {
    const start = wall.location.start;
    const end = wall.location.end;
    const target = point ?? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const proj = projectOntoLine(target, start, end);
    if (
      proj.length < MIN_WALL_SEGMENT_MM * 2 ||
      proj.distFromStart < MIN_WALL_SEGMENT_MM ||
      proj.length - proj.distFromStart < MIN_WALL_SEGMENT_MM
    ) {
      return { ok: false, reason: "split_too_close_to_end" };
    }

    const splitPt = proj.point;
    const splitDist = proj.distFromStart;
    const secondId = model.mint();
    const err = model.addElement({
      id: secondId,
      category: "wall",
      typeId: wall.typeId,
      host: structuredClone(wall.host),
      level: wall.level,
      location: { kind: "line", start: splitPt, end },
      parameters: structuredClone(wall.parameters),
    });
    if (err) return { ok: false, reason: err };

    wall.location = { kind: "line", start, end: splitPt };

    let movedOpenings = 0;
    for (const child of model.elements()) {
      if (child.host.kind !== "element" || child.host.id !== wall.id) continue;
      if (child.category !== "door" && child.category !== "window" && child.category !== "opening") {
        continue;
      }
      const off = typeof child.parameters.offset === "number" ? child.parameters.offset : 0;
      const w = typeof child.parameters.width === "number" ? child.parameters.width : 0;
      const centerOff = off + w / 2;
      if (centerOff >= splitDist) {
        child.host = { kind: "element", id: secondId };
        child.parameters.offset = Math.max(0, Math.round((off - splitDist) * 100) / 100);
        movedOpenings += 1;
      }
    }

    return {
      ok: true,
      firstWallId: wall.id,
      secondWallId: secondId,
      movedOpenings,
      splitPoint: splitPt,
    };
  }

  // Arc wall split at midpoint angle (or closest angle to `point`).
  const arc = wall.location;
  let sweep = arc.endAngle - arc.startAngle;
  while (sweep <= 0) sweep += Math.PI * 2;
  const arcLen = arc.radius * sweep;
  if (arcLen < MIN_WALL_SEGMENT_MM * 2) {
    return { ok: false, reason: "split_too_close_to_end" };
  }
  let frac = 0.5;
  if (point) {
    let ang = Math.atan2(point.y - arc.center.y, point.x - arc.center.x);
    while (ang < arc.startAngle) ang += Math.PI * 2;
    frac = Math.max(0, Math.min(1, (ang - arc.startAngle) / sweep));
  }
  const splitDist = arcLen * frac;
  if (splitDist < MIN_WALL_SEGMENT_MM || arcLen - splitDist < MIN_WALL_SEGMENT_MM) {
    return { ok: false, reason: "split_too_close_to_end" };
  }
  const splitAngle = arc.startAngle + sweep * frac;
  const splitPt = {
    x: arc.center.x + arc.radius * Math.cos(splitAngle),
    y: arc.center.y + arc.radius * Math.sin(splitAngle),
  };

  const secondId = model.mint();
  const err = model.addElement({
    id: secondId,
    category: "wall",
    typeId: wall.typeId,
    host: structuredClone(wall.host),
    level: wall.level,
    location: {
      kind: "arc",
      center: arc.center,
      radius: arc.radius,
      startAngle: splitAngle,
      endAngle: arc.endAngle,
    },
    parameters: structuredClone(wall.parameters),
  });
  if (err) return { ok: false, reason: err };

  wall.location = {
    kind: "arc",
    center: arc.center,
    radius: arc.radius,
    startAngle: arc.startAngle,
    endAngle: splitAngle,
  };

  let movedOpenings = 0;
  for (const child of model.elements()) {
    if (child.host.kind !== "element" || child.host.id !== wall.id) continue;
    if (child.category !== "door" && child.category !== "window" && child.category !== "opening") {
      continue;
    }
    const off = typeof child.parameters.offset === "number" ? child.parameters.offset : 0;
    const w = typeof child.parameters.width === "number" ? child.parameters.width : 0;
    if (off + w / 2 >= splitDist) {
      child.host = { kind: "element", id: secondId };
      child.parameters.offset = Math.max(0, Math.round((off - splitDist) * 100) / 100);
      movedOpenings += 1;
    }
  }

  return {
    ok: true,
    firstWallId: wall.id,
    secondWallId: secondId,
    movedOpenings,
    splitPoint: splitPt,
  };
}

/**
 * Align a linear (`line`) or vertex-based (`boundary` / `polyline`) BIM element to a reference
 * straight wall centerline or structural grid line, preserving geometry & opening offsets.
 */
export function alignBimElement(
  model: ElementModel,
  targetId: ElementId,
  referenceId: ElementId,
): { ok: true; delta: Point } | { ok: false; reason: string } {
  if (targetId === referenceId) return { ok: false, reason: "same_element" };
  const target = model.element(targetId);
  if (!target) return { ok: false, reason: "target_missing" };

  let refStart: Point | null = null;
  let refEnd: Point | null = null;
  const refEl = model.element(referenceId);
  if (refEl?.location?.kind === "line") {
    refStart = refEl.location.start;
    refEnd = refEl.location.end;
  } else {
    const grid = model.grid(referenceId);
    if (grid) {
      refStart = grid.start;
      refEnd = grid.end;
    }
  }
  if (!refStart || !refEnd) return { ok: false, reason: "reference_not_linear" };

  if (target.location?.kind === "line") {
    const mid = {
      x: (target.location.start.x + target.location.end.x) / 2,
      y: (target.location.start.y + target.location.end.y) / 2,
    };
    const proj = projectOntoLine(mid, refStart, refEnd);
    const delta = { x: proj.point.x - mid.x, y: proj.point.y - mid.y };
    target.location = {
      kind: "line",
      start: { x: target.location.start.x + delta.x, y: target.location.start.y + delta.y },
      end: { x: target.location.end.x + delta.x, y: target.location.end.y + delta.y },
    };
    return { ok: true, delta };
  }

  if (
    (target.location?.kind === "boundary" || target.location?.kind === "polyline") &&
    target.location.points.length > 0
  ) {
    const pts = target.location.points;
    const cx = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
    const cy = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;
    const proj = projectOntoLine({ x: cx, y: cy }, refStart, refEnd);
    const delta = { x: proj.point.x - cx, y: proj.point.y - cy };
    target.location = {
      kind: target.location.kind,
      points: pts.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
    };
    return { ok: true, delta };
  }

  return { ok: false, reason: "target_not_alignable" };
}

/**
 * Copy `typeId` plus non-geometric metadata parameters and bound instance
 * `projectParameters` from `sourceId` to every matching-category target.
 */
export function matchBimProperties(
  model: ElementModel,
  sourceId: ElementId,
  targetIds: readonly ElementId[],
): { ok: true; updated: number; skipped: number } | { ok: false; reason: string } {
  const src = model.element(sourceId);
  if (!src) return { ok: false, reason: "source_missing" };
  const customKeys = model
    .projectParametersForCategory(src.category)
    .filter((d) => d.binding === "instance")
    .map((d) => d.name);

  let updated = 0;
  let skipped = 0;
  for (const tid of targetIds) {
    if (tid === sourceId) continue;
    const tgt = model.element(tid);
    if (!tgt || tgt.category !== src.category) {
      skipped += 1;
      continue;
    }
    tgt.typeId = src.typeId;
    for (const k of [...MATCHED_META_KEYS, ...customKeys]) {
      if (k in src.parameters) tgt.parameters[k] = src.parameters[k]!;
    }
    updated += 1;
  }
  return { ok: true, updated, skipped };
}

/** Adjust a level elevation cleanly so all hosted elements and section datum lines update together. */
export function updateLevelElevation(
  model: ElementModel,
  levelId: ElementId,
  newElevation: number,
):
  | { ok: true; previousElevation: number; newElevation: number }
  | { ok: false; reason: string } {
  const res = model.updateLevelElevation(levelId, newElevation);
  if (!res) return { ok: false, reason: "invalid_level_or_elevation" };
  return { ok: true, ...res };
}

/**
 * Create a parallel offset copy of a straight or arc wall at `offsetMm` on the side of
 * `sidePoint`, cloning its type, level, and non-geometric parameters.
 */
export function offsetBimWall(
  model: ElementModel,
  wallId: ElementId,
  offsetMm: number,
  sidePoint: Point,
): { ok: true; newWallId: ElementId } | { ok: false; reason: string } {
  if (!Number.isFinite(offsetMm) || Math.abs(offsetMm) < 10) {
    return { ok: false, reason: "invalid_offset" };
  }
  const wall = model.element(wallId);
  if (!wall || wall.category !== "wall" || !wall.location) {
    return { ok: false, reason: "requires_wall" };
  }
  const absOff = Math.abs(offsetMm);

  if (wall.location.kind === "line") {
    const { start, end } = wall.location;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return { ok: false, reason: "wall_degenerate" };
    const nx = -dy / len;
    const ny = dx / len;
    const cross = (sidePoint.x - start.x) * nx + (sidePoint.y - start.y) * ny;
    const sign = cross >= 0 ? 1 : -1;
    const ox = nx * absOff * sign;
    const oy = ny * absOff * sign;
    const id = model.mint();
    const refused = model.addElement({
      ...wall,
      id,
      location: {
        kind: "line",
        start: { x: start.x + ox, y: start.y + oy },
        end: { x: end.x + ox, y: end.y + oy },
      },
      parameters: { ...wall.parameters },
    });
    if (refused) return { ok: false, reason: refused };
    return { ok: true, newWallId: id };
  }

  if (wall.location.kind === "arc") {
    const { center, radius, startAngle, endAngle } = wall.location;
    const dSide = Math.hypot(sidePoint.x - center.x, sidePoint.y - center.y);
    const nextR = dSide >= radius ? radius + absOff : radius - absOff;
    if (nextR < 100) return { ok: false, reason: "radius_too_small" };
    const id = model.mint();
    const refused = model.addElement({
      ...wall,
      id,
      location: { kind: "arc", center: { ...center }, radius: nextR, startAngle, endAngle },
      parameters: { ...wall.parameters },
    });
    if (refused) return { ok: false, reason: refused };
    return { ok: true, newWallId: id };
  }

  return { ok: false, reason: "requires_wall" };
}

function mirrorPointAcrossLine(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { ...p };
  const s = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  const px = a.x + s * dx;
  const py = a.y + s * dy;
  return { x: 2 * px - p.x, y: 2 * py - p.y };
}

/**
 * Mirror selected BIM elements across the line `(axisA -> axisB)`, automatically
 * mirroring & re-hosting hosted doors/windows/openings onto mirrored walls (flipping hand).
 */
export function mirrorBimElements(
  model: ElementModel,
  elementIds: readonly ElementId[],
  axisA: Point,
  axisB: Point,
  keepSource = true,
): { ok: true; createdIds: ElementId[] } | { ok: false; reason: string } {
  if (dist(axisA, axisB) < 1e-3) return { ok: false, reason: "axis_degenerate" };
  const idSet = new Set(elementIds);
  const sources = elementIds
    .map((id) => model.element(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  if (sources.length === 0) return { ok: false, reason: "nothing_selected" };

  // Include hosted openings belonging to any mirrored wall
  for (const el of model.elements()) {
    if (
      (el.category === "door" || el.category === "window" || el.category === "opening") &&
      el.host.kind === "element" &&
      idSet.has(el.host.id) &&
      !idSet.has(el.id)
    ) {
      idSet.add(el.id);
      sources.push(el);
    }
  }

  const axisAngle = Math.atan2(axisB.y - axisA.y, axisB.x - axisA.x);
  const mirrorAngle = (ang: number) => 2 * axisAngle - ang;
  const createdIds: ElementId[] = [];
  const hostMap = new Map<ElementId, ElementId>();

  const primary = sources.filter((e) => e.host.kind !== "element");
  const hosted = sources.filter((e) => e.host.kind === "element");

  for (const src of primary) {
    const nextId = model.mint();
    hostMap.set(src.id, nextId);
    let nextLoc = src.location ? structuredClone(src.location) : undefined;
    if (nextLoc?.kind === "line") {
      nextLoc = {
        kind: "line",
        start: mirrorPointAcrossLine(nextLoc.start, axisA, axisB),
        end: mirrorPointAcrossLine(nextLoc.end, axisA, axisB),
      };
    } else if (nextLoc?.kind === "arc") {
      nextLoc = {
        kind: "arc",
        center: mirrorPointAcrossLine(nextLoc.center, axisA, axisB),
        radius: nextLoc.radius,
        startAngle: mirrorAngle(nextLoc.endAngle),
        endAngle: mirrorAngle(nextLoc.startAngle),
      };
    } else if (nextLoc?.kind === "boundary" || nextLoc?.kind === "polyline") {
      nextLoc = {
        kind: nextLoc.kind,
        points: nextLoc.points.map((p) => mirrorPointAcrossLine(p, axisA, axisB)).reverse(),
      };
    }
    const nextParams = { ...src.parameters };
    if (typeof nextParams.x === "number" && typeof nextParams.y === "number") {
      const mp = mirrorPointAcrossLine({ x: nextParams.x, y: nextParams.y }, axisA, axisB);
      nextParams.x = mp.x;
      nextParams.y = mp.y;
    }
    const refused = model.addElement({
      ...src,
      id: nextId,
      location: nextLoc,
      parameters: nextParams,
    });
    if (!refused) createdIds.push(nextId);
  }

  for (const src of hosted) {
    if (src.host.kind !== "element") continue;
    const mappedHost = hostMap.get(src.host.id);
    if (!mappedHost) continue;
    const nextId = model.mint();
    const nextParams = { ...src.parameters };
    if (src.category === "door" || src.category === "window") {
      nextParams.flipHand = !Boolean(nextParams.flipHand);
    }
    const refused = model.addElement({
      ...src,
      id: nextId,
      host: { kind: "element", id: mappedHost },
      parameters: nextParams,
    });
    if (!refused) createdIds.push(nextId);
  }

  if (!keepSource) {
    for (const src of hosted) model.deleteElement(src.id);
    for (const src of primary) model.deleteElement(src.id);
  }

  return { ok: true, createdIds };
}
