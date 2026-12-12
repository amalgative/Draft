import { flatten, type Entity, type XLineEntity } from "../scene/entity";
import { t, tPlural } from "../../i18n/t";
import { pointInLoop, type Loop } from "./clip";
import {
  buildArrangement,
  DEFAULT_GAP_TOLERANCE,
  faces,
  signedArea,
  type Segment,
} from "./arrangement";
import { add, cross, scale, sub, type Point } from "../geometry/vec";
import { clipToBox } from "../geometry/xline";

/**
 * Turning boundary entities into the closed loops a hatch fills (spec.md §7.6).
 *
 * "Boundary by selection": closed entities — polylines, circles, rectangles —
 * picked directly. "Boundary by PICK POINT" — discovering a loop from a click
 * inside an area bounded by geometry that was never drawn as one shape — is the
 * other half, and lives below on top of `arrangement.ts`.
 */

/** How far apart a shape's ends may be and still count as closed. */
const CLOSE_TOLERANCE = 1e-6;

/**
 * The closed loop an entity describes, or null when it does not describe one.
 *
 * Tessellation comes from the entity module's own `flatten`, so a hatched circle
 * has exactly the facets the circle is drawn with — a separate approximation here
 * would leave the fill visibly inside or outside its own outline.
 */
export function loopOf(e: Entity, tolerance = 0.05): Loop | null {
  const paths = flatten(e, tolerance);
  if (paths.length !== 1) return null;
  const path = paths[0];
  if (path.length < 3) return null;

  const first = path[0];
  const last = path[path.length - 1];
  const closed =
    Math.abs(first.x - last.x) <= CLOSE_TOLERANCE &&
    Math.abs(first.y - last.y) <= CLOSE_TOLERANCE;

  // An OPEN shape is not a boundary. Silently closing it with a straight chord
  // would fill a region the drafter never drew, and the wrong fill is harder to
  // notice than a refusal.
  if (!closed) return null;

  // Drop the duplicated closing point: the loop's closing edge is implied, and
  // leaving it in makes one edge of every loop degenerate.
  return path.slice(0, -1).map((p) => ({ ...p }));
}

/** Which of the given entities can serve as a hatch boundary. */
export function closedEntities(entities: readonly Entity[], tolerance = 0.05): Entity[] {
  return entities.filter((e) => loopOf(e, tolerance) !== null);
}

/**
 * Order loops so the OUTER one comes first and the rest are islands.
 *
 * Ordering by containment rather than by pick order: a drafter selecting a wall
 * and the two openings in it has no reason to click the wall first, and taking
 * whichever was clicked first as the boundary would hatch the opening and leave
 * the wall blank.
 */
export function orderLoops(loops: readonly Loop[]): Loop[] {
  if (loops.length < 2) return loops.map((l) => l.map((p) => ({ ...p })));

  // The outer loop is the one no other loop contains.
  const contains = (a: Loop, b: Loop): boolean => b.every((p) => pointInLoop(p, a));
  let outerIndex = 0;
  for (let i = 0; i < loops.length; i++) {
    const containedByAny = loops.some((other, j) => j !== i && contains(other, loops[i]));
    if (!containedByAny) {
      outerIndex = i;
      break;
    }
  }

  const rest = loops.filter((_, i) => i !== outerIndex);
  return [loops[outerIndex], ...rest].map((l) => l.map((p) => ({ ...p })));
}

/**
 * Rebuild a hatch's loops from its boundary entities.
 *
 * A boundary that has been erased or is no longer closed drops out. When they ALL
 * drop out, the previous loops are kept: a hatch that silently vanishes when its
 * boundary is deleted destroys work, and the drafter can still see and erase it.
 */
export function resolveLoops(
  boundaryIds: readonly string[],
  lookup: (id: string) => Entity | undefined,
  previous: readonly Loop[],
  tolerance = 0.05,
): Loop[] {
  const loops: Loop[] = [];
  for (const id of boundaryIds) {
    const e = lookup(id);
    if (!e) continue;
    const loop = loopOf(e, tolerance);
    if (loop) loops.push(loop);
  }
  if (!loops.length) return previous.map((l) => l.map((p) => ({ ...p })));
  return orderLoops(loops);
}


/**
 * The edges a pick-point search considers, from whatever the drawing shows.
 *
 * Everything VISIBLE contributes, which is the rule that makes "four separate
 * lines that form a rectangle" hatchable — the drafter's boundary is whatever
 * they can see enclosing the point, and it is not any one object. Entities with
 * no stroked path (§7.6's hatches, text, dimensions) contribute nothing, which
 * is right: a label inside a room is not a wall.
 */
export function boundaryEdges(
  entities: Iterable<Entity>,
  tolerance = 0.05,
  /**
   * HPXLINE (spec.md §5.9) — whether construction lines bound a hatch.
   *
   * ## ⚠⚠ THE DEFAULT IS THE GATE, AND IT IS A PARAMETER RATHER THAN A LOOKUP
   *
   * `false` here means every existing caller keeps the behaviour it had, without
   * any of them being edited — the gate cannot be left off by a caller that forgot
   * to ask, because not asking IS off. A module-level flag read inside the
   * function would invert that: correct only for callers that remembered to set
   * it, and this module has no business knowing about drawing state anyway.
   *
   * ⚠ Drafters use construction lines as SCAFFOLDING, and a drawing full of them
   * would suddenly hatch in pieces. Off by default is the ruling of
   * 2026-09-17, taken because this changes what existing drawings do.
   */
  includeConstruction = false,
): Segment[] {
  const out: Segment[] = [];
  /**
   * ⚠ Construction lines are held back for a second pass, because the stand-in
   * each one becomes depends on where everything ELSE is — see below.
   */
  const construction: XLineEntity[] = [];
  for (const e of entities) {
    if (e.type === "xline") {
      if (includeConstruction) construction.push(e);
      continue;
    }
    for (const path of flatten(e, tolerance)) {
      for (let i = 0; i + 1 < path.length; i++) {
        // Degenerate pieces are dropped here rather than in the arrangement, so
        // the segment CAP below counts real edges.
        if (path[i].x === path[i + 1].x && path[i].y === path[i + 1].y) continue;
        out.push({ a: path[i], b: path[i + 1] });
      }
    }
  }
  if (construction.length) {
    const finite = out.slice();
    for (const seg of constructionEdges(construction, finite)) out.push(seg);
  }
  return out;
}

/**
 * Where two construction lines cross, or null when they never do.
 *
 * ⚠ Both are treated as the INFINITE lines they are, with the `ray` flag pruning
 * a crossing that lies behind a ray's start — a ray stops at `at`, so a crossing
 * there is not on it.
 */
function crossingOf(p: XLineEntity, q: XLineEntity): Point | null {
  const denom = cross(p.dir, q.dir);
  // Parallel, including collinear: no single crossing to speak of.
  if (Math.abs(denom) < 1e-12) return null;
  const d = sub(q.at, p.at);
  const tp = cross(d, q.dir) / denom;
  const tq = cross(d, p.dir) / denom;
  if (p.ray && tp < 0) return null;
  if (q.ray && tq < 0) return null;
  return add(p.at, scale(p.dir, tp));
}

/**
 * The finite stand-ins a pick-point search uses for construction lines (§5.9).
 *
 * ## ⚠⚠ WHY THIS IS HERE AND NOT IN `flatten`
 *
 * `entity.ts`'s `flatten` returns NOTHING for an xline, deliberately, and that is
 * right: it answers "what path does this draw", and trim, fillet, join and the 3D
 * pane would each take a clipped stand-in for real geometry and give an answer
 * that depends on where the clip happened to fall.
 *
 * **The pick-point walker is the one consumer that does not care.** §7.6 keeps the
 * BOUNDED FACES of a planar arrangement; it never asks a curve to close. A face's
 * shape is fixed by where edges CROSS, and moving a stand-in's far end changes no
 * crossing. So the blanket refusal is correct everywhere except here, and the fix
 * is this narrow exception rather than a change to `flatten`.
 *
 * ⚠ spec.md §5.9 long said the opposite — "an infinite line closes nothing" — which
 * is true of a line and irrelevant to the algorithm it was said about. Corrected
 * 2026-09-17, by measuring a face rather than by re-reading the sentence.
 *
 * ## ⛔ THE EXTENT IS DERIVED, NEVER A CONSTANT
 *
 * Each line is clipped to the region the search is actually about. A constant box
 * fails in both directions: too small and the stand-in does not reach the geometry
 * it should cross, too large and it meets `arrangement.ts`'s pinned weld defect,
 * where a segment long enough relative to what it crosses loses its face outright
 * (`arrangementLongSegment.test.ts`). Clipping keeps the length proportional to
 * the drawing, so neither end of that range is reachable.
 *
 * ⚠ The region includes where the construction lines cross EACH OTHER, so three
 * xlines forming a triangle bound it with no other geometry present. Without that
 * the box would be empty and the very case that is purely construction lines would
 * be the one that failed.
 */
function constructionEdges(
  lines: readonly XLineEntity[],
  finite: readonly Segment[],
): Segment[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const see = (p: Point): void => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  for (const s of finite) {
    see(s.a);
    see(s.b);
  }
  // ⚠ O(n²), and deliberately: §5.9 notes a drawing carries a handful of
  // construction lines rather than thousands, and `MAX_BOUNDARY_EDGES` already
  // refuses the case where that stops being true.
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const p = crossingOf(lines[i], lines[j]);
      if (p) see(p);
    }
  }
  // Nothing finite and no mutual crossing: a lone construction line bounds
  // nothing, and there is no region to clip it to.
  if (!(minX <= maxX && minY <= maxY)) return [];

  // ⚠ The pad matters for a line that lies exactly ALONG the region's edge — the
  // wall of a room drawn as a construction line. Clipped to the bare box it would
  // land on the boundary and weld unpredictably with the corner nodes there.
  const pad = Math.max(Math.hypot(maxX - minX, maxY - minY) * 0.05, 1e-9);
  const box = {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };

  const out: Segment[] = [];
  for (const x of lines) {
    // ⚠ `clipToBox` already honours `ray`: a RAY's interval starts at `at`, so a
    // ray pointing away from the region correctly clips to nothing.
    const seg = clipToBox(x, box);
    if (!seg) continue;
    if (seg[0].x === seg[1].x && seg[0].y === seg[1].y) continue;
    out.push({ a: seg[0], b: seg[1] });
  }
  return out;
}

/**
 * How much geometry a single pick-point search will look at.
 *
 * The arrangement is O(n²), so this is the difference between a command that
 * feels instant and a frozen tab. It is a REFUSAL rather than a silent
 * truncation: a boundary found from half the drawing's edges would be a
 * plausible loop in the wrong place, which is worse than being told to select
 * the boundary instead.
 */
export const MAX_BOUNDARY_EDGES = 4000;

export type PickBoundary =
  | {
      /** The REGION clicked in: its boundary first, then its maximal islands. */
      loops: Loop[];
      /**
       * Every face inside one of those islands, at ANY depth — not part of the
       * region, and exactly what a hatch's island style reads. See
       * {@link boundaryAtPoint}.
       */
      nested: Loop[];
    }
  | { refusal: string };

/**
 * §7.6's boundary by pick point: the smallest closed loop containing `pick`,
 * plus the islands inside it.
 *
 * **"Smallest containing" is the definition, not a heuristic**, and taking it
 * literally is what removes the need for a ray cast and an orientation test:
 * every bounded face of the arrangement is a closed loop, the ones containing
 * the point are nested, and the smallest of them is the region the drafter
 * clicked in. §7.6's own sentence, evaluated.
 *
 * **Islands are the MAXIMAL faces strictly inside it**, excluding any that
 * contains the pick — which cannot happen, since the outer is the smallest such,
 * but is stated because it is what makes the filter provably a partition rather
 * than nearly one. Maximal, because the faces of an arrangement are nested: a
 * circle inside a circle inside a room produces both, and only the outer of the
 * two is an island of the ROOM — the region BOUNDARY traces and PRESSPULL masses.
 *
 * ## ⛔⛔ AND THE REST ARE RETURNED TOO, AS `nested` — A HATCH NEEDS THEM (D3)
 *
 * "Only the outer is an island of the room" is true of the REGION and was wrong
 * for the HATCH, which until 2026-09-23 read `loops` alone. §7.6's `Normal`
 * style is "hatched, blank, hatched again, outermost inward", so the inner
 * circle is filled — and a hatch that never held it could only leave it blank.
 * Measured in the 0.6.4 drive: a square, a circle in it and a square in that,
 * picked in the room, said "1 island" and left the inner square empty, where
 * SELECTING the same three filled it. The style rule was right; its input was
 * short.
 *
 * So the two answers are kept APART rather than one widened: a consumer that
 * wants the region cannot be handed a hole that is not in it, and the hatch
 * reads both through `Drawing.hatchRegionAt`, where `islandLoops` decides by
 * geometry what each style fills.
 */
export function boundaryAtPoint(
  segments: readonly Segment[],
  pick: Point,
  gap = DEFAULT_GAP_TOLERANCE,
): PickBoundary {
  if (segments.length > MAX_BOUNDARY_EDGES) {
    // ⚠ **`hatchCommand` echoes this**, so it is drafter-facing prose produced
    // OUTSIDE `commands/annotate` — the sixth time in four slices that a
    // migrated directory's strings were not all in it. Found by grepping for the
    // echo's call form BEFORE writing, rather than by driving afterwards.
    return {
      refusal: tPlural("hatch.refuse.tooManyEdges", segments.length, { limit: MAX_BOUNDARY_EDGES }),
    };
  }
  const all = faces(buildArrangement(segments, gap));
  const containing = all.filter((f) => pointInLoop(pick, f));
  if (!containing.length) {
    return {
      // ⚠ `HPGAPTOL` is a typed command name and is substituted — the advice is
      // only actionable because it names something a drafter can type.
      refusal: t("hatch.refuse.notEnclosed", { command: "HPGAPTOL" }),
    };
  }

  let outer = containing[0];
  for (const f of containing) {
    if (Math.abs(signedArea(f)) < Math.abs(signedArea(outer))) outer = f;
  }

  const inside = (a: Loop, b: Loop): boolean => b.every((p) => pointInLoop(p, a));
  const candidates = all.filter((f) => f !== outer && !pointInLoop(pick, f) && inside(outer, f));
  const islands = candidates.filter((f) => !candidates.some((g) => g !== f && inside(g, f)));
  // Every candidate that is not an island lies inside one, however deep.
  const nested = candidates.filter((f) => !islands.includes(f));

  return { loops: [outer, ...islands], nested };
}
