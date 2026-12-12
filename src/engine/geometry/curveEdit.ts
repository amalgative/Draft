import { t } from "../../i18n/t";
import type { ArcEntity, Entity, EntityId, PolyVertex } from "../scene/entity";
import { arcOf, coplanar, makeLine, makePolyline } from "../scene/entity";
import { arcPointAt, arcSweep, arcToBulge, bulgeToArc } from "./arc";
import { curveLength, distanceAlongTo, isClosedCurve, stationAt } from "./along";
import { dist, normalizeAngle, reachOfPoints, samePointAt, type Point } from "./vec";

/**
 * §6.13's BREAK, JOIN and LENGTHEN — the three that change how much of a curve
 * there is, without cutters.
 *
 * Kept beside `trim.ts` rather than inside it: TRIM decides WHERE to cut from
 * other geometry, and everything here is told where. Sharing a module would mix
 * "find the cut" with "make the cut", which is the split that lets both be
 * tested without the other.
 *
 * ⚠ **Line, arc, circle and polyline.** An ellipse and a spline are refused by
 * name, and §6.13 records that gap: both are parameterised by something other
 * than distance, so cutting one means surgery on its parameter range rather than
 * on its points, and doing it badly would produce a curve that is subtly not the
 * one that was there.
 */

const EPS = 1e-9;

/** Can this entity be broken or lengthened at all? */
export const isEditableCurve = (e: Entity): boolean =>
  e.type === "line" || e.type === "arc" || e.type === "circle" || e.type === "polyline";

/**
 * What BREAK produces.
 *
 * `pieces` is one entity for a closed curve — §6.13: going the other way round
 * from the break arrives back at it, so there is no second piece — and two for
 * an open one broken in the middle. It can be one for an open curve too, when
 * the removed piece runs off an end.
 */
export type BreakResult =
  | { kind: "broken"; pieces: Entity[] }
  | { kind: "none"; reason: string };

/**
 * BREAK a curve between two distances along it.
 *
 * ⚠ **Distances, not points.** §6.13 says a pick "a little off the curve is
 * projected to the nearest point on it", and `distanceAlongTo` is that
 * projection — doing it here would make every caller repeat it and let two of
 * them disagree about what "on the curve" means.
 */
export function breakCurve(
  e: Entity,
  fromDistance: number,
  toDistance: number,
  nextId: () => EntityId,
): BreakResult {
  if (!isEditableCurve(e)) {
    return {
      kind: "none",
      reason: t("break.refuse.notCurve"),
    };
  }
  const total = curveLength(e);
  if (total === null || total <= EPS) {
    return { kind: "none", reason: t("break.refuse.zeroLength") };
  }

  const closed = isClosedCurve(e);
  let a = fromDistance;
  let b = toDistance;
  if (!closed) {
    // On an OPEN curve the piece removed is between the two, whichever order
    // they were picked in: a drafter picking right-to-left means the same gap.
    if (a > b) [a, b] = [b, a];
    a = Math.max(0, Math.min(a, total));
    b = Math.max(0, Math.min(b, total));
  }

  const keep: Entity[] = [];
  if (closed) {
    // §6.13: the piece removed is the one from the first point to the second in
    // the curve's OWN direction, and what is left is a single open curve running
    // the other way round.
    const start = ((b % total) + total) % total;
    const length = ((a - b) % total + total) % total;
    // A break at a single point on a closed curve is a full-turn open curve,
    // which is the case §6.13 says a drafter is most likely to be surprised by.
    const piece = subCurve(e, start, length <= EPS ? total : length, nextId);
    if (piece) keep.push(piece);
  } else {
    if (a > EPS) {
      const head = subCurve(e, 0, a, nextId);
      if (head) keep.push(head);
    }
    if (total - b > EPS) {
      const tail = subCurve(e, b, total - b, nextId);
      if (tail) keep.push(tail);
    }
  }

  if (!keep.length) {
    return { kind: "none", reason: t("break.refuse.wholeObject") };
  }
  return { kind: "broken", pieces: keep };
}

/**
 * The piece of `e` starting `at` distance and running `length` along it.
 *
 * One function for every type, because "the piece between here and there" is one
 * idea however the curve stores itself — and because a per-type branch in BREAK
 * would repeat in LENGTHEN.
 */
function subCurve(e: Entity, at: number, length: number, nextId: () => EntityId): Entity | null {
  if (length <= EPS) return null;
  const start = stationAt(e, at);
  const end = stationAt(e, at + length);
  if (!start || !end) return null;

  if (e.type === "line") {
    return { ...e, id: nextId(), a: start.point, b: end.point };
  }

  if (e.type === "arc" || e.type === "circle") {
    const arc =
      e.type === "circle"
        ? { center: e.center, radius: e.radius, startAngle: 0, endAngle: Math.PI * 2 }
        : arcOf(e as ArcEntity);
    const a0 = Math.atan2(start.point.y - arc.center.y, start.point.x - arc.center.x);
    const a1 = Math.atan2(end.point.y - arc.center.y, end.point.x - arc.center.x);
    // A piece that is the WHOLE turn would come back as a zero-sweep arc,
    // because its two ends are the same angle. Nudged so the arc keeps its
    // length: a broken circle is a full-turn arc, not an empty one.
    const sweep = normalizeAngle(a1 - a0);
    const endAngle = sweep <= EPS ? a0 + Math.PI * 2 - 1e-6 : a1;
    return {
      ...e,
      id: nextId(),
      type: "arc",
      center: arc.center,
      radius: arc.radius,
      startAngle: a0,
      endAngle,
    } as Entity;
  }

  // POLYLINE. The pieces are whole vertices where they can be, and the two end
  // segments are cut — with their BULGE recomputed, because half of a bulged
  // segment is a different arc from the one it came out of.
  const vertices = polylineSlice(e as Extract<Entity, { type: "polyline" }>, at, at + length);
  if (!vertices || vertices.length < 2) return null;
  return makePolyline(nextId(), vertices, false, e.layerId);
}

/** The vertices of the piece of a polyline between two distances. */
function polylineSlice(
  e: Extract<Entity, { type: "polyline" }>,
  from: number,
  to: number,
): PolyVertex[] | null {
  const out: PolyVertex[] = [];
  const segments = polySegments(e);
  if (!segments.length) return null;

  /**
   * How close two points may be and still be the shared vertex between spans.
   *
   * ⚠⚠ **A flat `1e-9` DUPLICATED the shared vertex on a large drawing.** The
   * vertex between two spans is reached twice — once as the previous span's
   * `at(1)` and once as the next span's `at(0)` — by different arithmetic, so
   * past about 4.5e6 the two differ by more than the tolerance and the merge
   * below stops firing. Measured over 120 rotations of a closed square, breaking
   * a window that spans a corner: the result carried **480 vertices at every
   * scale up to 1e6, then 515 at 1e7 and 607 at 1e7.5**, with 35 zero-length
   * spans at 1e7. `RegionEntity`'s own note says what that costs — "a zero-length
   * segment that grips can select and OFFSET divides by".
   *
   * ⚠ The reach is the WHOLE polyline's, because that is what the span
   * arithmetic ran on, and that is the rule `samePointAt` states.
   *
   * ⚠⚠ **Here the distinction is NOT observable, and saying so is the point.**
   * Mutating this to `reachOfPoints(p0)` — the compared-point mistake that
   * matters so much for the perpendicular foot — SURVIVED every test, and the
   * reason is structural rather than a gap in the fixtures: the point compared
   * here IS one of the polyline's own vertices, so its magnitude is the
   * polyline's, and the two floors differ by a factor near one. A perpendicular
   * foot is DERIVED and can sit at the origin while its span reaches 1e9, which
   * is where the same mutation kills. Three fixtures were built trying to expose
   * it here — a corner on the origin, and that corner rotated — and both give
   * error identically zero, because `a + (b − a)·1` lands exactly on `b`.
   *
   * It is written the correct way regardless: the rule should read the same at
   * every site, and an equivalent mutant today is a live one after the next edit.
   */
  const near = samePointAt(reachOfPoints(...e.vertices));

  let walked = 0;
  for (const seg of segments) {
    const segStart = walked;
    const segEnd = walked + seg.length;
    walked = segEnd;
    // Skip segments entirely before or after the window.
    if (segEnd <= from + EPS || segStart >= to - EPS) continue;

    const enter = Math.max(from, segStart);
    const leave = Math.min(to, segEnd);
    const t0 = (enter - segStart) / seg.length;
    const t1 = (leave - segStart) / seg.length;
    const p0 = seg.at(t0);
    const p1 = seg.at(t1);
    // The bulge of a PARTIAL arc: bulge = tan(Δθ/4), and the piece's sweep is
    // the whole sweep times the fraction taken. A straight segment stays 0.
    const bulge = seg.bulge === 0 ? 0 : Math.tan((seg.sweep * (t1 - t0)) / 4);
    if (!out.length || dist(out[out.length - 1], p0) > near) {
      out.push({ x: p0.x, y: p0.y, bulge });
    } else {
      out[out.length - 1].bulge = bulge;
    }
    out.push({ x: p1.x, y: p1.y, bulge: 0 });
  }
  return out.length >= 2 ? out : null;
}

/** A polyline's segments, each parameterised 0..1 with its length and sweep. */
function polySegments(e: Extract<Entity, { type: "polyline" }>) {
  const vs = e.vertices;
  const n = e.closed ? vs.length : vs.length - 1;
  const out: {
    length: number;
    sweep: number;
    bulge: number;
    at: (u: number) => Point;
  }[] = [];
  for (let i = 0; i < n; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % vs.length];
    const bulge = a.bulge ?? 0;
    const arc = bulge !== 0 ? bulgeToArc(a, b, bulge) : null;
    if (arc) {
      const sweep = arcSweep(arc);
      out.push({
        length: Math.abs(sweep) * arc.radius,
        sweep,
        bulge,
        at: (u) => arcPointAt(arc, u),
      });
    } else {
      const length = dist(a, b);
      out.push({
        length,
        sweep: 0,
        bulge: 0,
        at: (u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }),
      });
    }
  }
  return out.filter((s) => s.length > EPS);
}

/** Where a point falls along a curve, for BREAK's two picks. */
export const alongAt = (e: Entity, p: Point): number | null => distanceAlongTo(e, p);

/* ---------------------------------------------------------------- LENGTHEN */

export type LengthenResult =
  | { kind: "lengthened"; entity: Entity }
  | { kind: "none"; reason: string };

/**
 * LENGTHEN — make an open curve a given total length, from the end nearest the
 * pick.
 *
 * The three options §6.13 lists (Delta, Percent, Total) all reduce to a TOTAL,
 * which is why only one is implemented: the command does the arithmetic and this
 * does the geometry.
 */
export function lengthenCurve(
  e: Entity,
  wantedTotal: number,
  fromStart: boolean,
  nextId: () => EntityId,
): LengthenResult {
  if (!isEditableCurve(e)) {
    return { kind: "none", reason: t("lengthen.refuse.notCurve") };
  }
  if (isClosedCurve(e)) {
    // §6.13: no end to lengthen from, and no reading of "make this circle 10
    // longer" that is not a different command.
    return {
      kind: "none",
      reason: t("lengthen.refuse.closed"),
    };
  }
  const total = curveLength(e);
  if (total === null || total <= EPS) return { kind: "none", reason: t("lengthen.refuse.noLength") };
  if (wantedTotal <= EPS) {
    return { kind: "none", reason: t("lengthen.validate.positive") };
  }

  // SHORTENING is a break: keep the piece from the far end. Lengthening extends
  // the curve's own definition past its end.
  if (wantedTotal < total) {
    const keepFrom = fromStart ? total - wantedTotal : 0;
    const piece = subCurve(e, keepFrom, wantedTotal, nextId);
    return piece
      ? { kind: "lengthened", entity: { ...piece, id: e.id } }
      : { kind: "none", reason: t("lengthen.refuse.leavesNothing") };
  }

  const extra = wantedTotal - total;
  if (e.type === "line") {
    const [keep, move] = fromStart ? [e.b, e.a] : [e.a, e.b];
    const d = dist(keep, move);
    if (d <= EPS) return { kind: "none", reason: t("lengthen.refuse.lineNoDirection") };
    const k = (d + extra) / d;
    const next = { x: keep.x + (move.x - keep.x) * k, y: keep.y + (move.y - keep.y) * k };
    return {
      kind: "lengthened",
      entity: fromStart ? { ...e, a: next } : { ...e, b: next },
    };
  }

  if (e.type === "arc") {
    const arc = arcOf(e as ArcEntity);
    if (arc.radius <= EPS) return { kind: "none", reason: t("lengthen.refuse.arcNoRadius") };
    const delta = extra / arc.radius;
    return {
      kind: "lengthened",
      entity: fromStart
        ? { ...e, startAngle: e.startAngle - delta }
        : { ...e, endAngle: e.endAngle + delta },
    };
  }

  // POLYLINE: the END SEGMENT grows along its own direction, which is what a
  // drafter dragging that endpoint would get. A bulged end segment is refused
  // rather than guessed at — extending an arc segment could mean a longer arc or
  // a tangent line, and §6.13 does not say which.
  const pl = e as Extract<Entity, { type: "polyline" }>;
  const vs = [...pl.vertices];
  if (vs.length < 2) return { kind: "none", reason: t("lengthen.refuse.polylineNoSegment") };
  const i = fromStart ? 0 : vs.length - 1;
  const j = fromStart ? 1 : vs.length - 2;
  if ((fromStart ? vs[0].bulge : vs[vs.length - 2].bulge) !== 0) {
    return {
      kind: "none",
      reason: t("lengthen.refuse.polylineArcEnd"),
    };
  }
  const d = dist(vs[i], vs[j]);
  if (d <= EPS) return { kind: "none", reason: t("lengthen.refuse.segmentNoDirection") };
  const k = (d + extra) / d;
  vs[i] = {
    ...vs[i],
    x: vs[j].x + (vs[i].x - vs[j].x) * k,
    y: vs[j].y + (vs[i].y - vs[j].y) * k,
  };
  return { kind: "lengthened", entity: { ...pl, vertices: vs } as Entity };
}

/* -------------------------------------------------------------------- JOIN */

export type JoinResult =
  | { kind: "joined"; entity: Entity; consumed: EntityId[] }
  | { kind: "none"; reason: string };

/** One connected set, joined: the object it became and the ids it replaced. */
export interface JoinedChain {
  entity: Entity;
  consumed: EntityId[];
}

/**
 * What JOIN makes of a whole selection (§6.13).
 *
 * `chains` holds one entry per connected set of two or more curves, in the
 * order their first-selected member was selected. `left` is every selected id
 * that was NOT consumed, in selection order: curves that meet nothing, closed
 * curves, and objects that are not curves at all. `forks` counts the points
 * where three or more curves meet, which is where a run was stopped rather
 * than a choice made.
 */
export type JoinManyResult =
  | { kind: "joined"; chains: JoinedChain[]; left: EntityId[]; forks: number }
  | { kind: "none"; reason: string };

/** How close two endpoints have to be to count as the same point (§6.13). */
export const JOIN_TOLERANCE = 1e-6;

/** The two ends of an open curve, or null when it has none. */
function endsOf(e: Entity): [Point, Point] | null {
  if (isClosedCurve(e)) return null;
  const total = curveLength(e);
  if (total === null || total <= EPS) return null;
  const a = stationAt(e, 0);
  const b = stationAt(e, total);
  return a && b ? [a.point, b.point] : null;
}

/**
 * A chain reversed, which is not the same as its vertices reversed.
 *
 * ⚠ **A bulge lives on its span's START vertex**, so reversing re-indexes them
 * as well as negating them: the span that ran `v[i] → v[i+1]` runs the other way
 * afterwards, and its bulge has to arrive on what is now its start. Reversing
 * the array alone leaves every arc attached to the wrong span and curving the
 * wrong way — two errors that partly cancel, which is how it would survive a
 * length assertion.
 */
function reversedSpan(vs: readonly PolyVertex[]): PolyVertex[] {
  const out: PolyVertex[] = [];
  for (let i = vs.length - 1; i >= 0; i--) {
    // The span leaving `vs[i]` backwards is the one that arrived at it, i.e. the
    // one starting at `vs[i - 1]`. The new last vertex ends the chain and leaves
    // nothing, so it takes 0.
    out.push({ x: vs[i].x, y: vs[i].y, bulge: i > 0 ? -vs[i - 1].bulge : 0 });
  }
  return out;
}

/**
 * What a joined object takes from its SOURCE, the first-selected curve of its
 * chain: its layer and appearance and, because its coordinates ARE that
 * curve's coordinates, its plane, elevation and thickness. A polyline source
 * hands over its width too.
 *
 * ⚠⚠ **Until fix/100 JOIN took the LAYER and nothing else.** The result was
 * built by `makeLine`/`makePolyline`, which stamp ByLayer colour, linetype and
 * lineweight, so a red wall joined to its neighbour came back in the layer's
 * colour; and a chain on a raised or tilted plane came back on the world plan,
 * because the elevation and the normal were never copied either. The list is
 * §6.9's `fromFirst`, for the same reason.
 */
const JOIN_INHERITED = [
  "layerId",
  "color",
  "linetype",
  "lineweight",
  "transparency",
  "plotStyle",
  "material",
  "elevation",
  "thickness",
  "normal",
] as const;

function fromSource<E extends Entity>(source: Entity, made: E): E {
  const out: Record<string, unknown> = { ...made };
  for (const k of JOIN_INHERITED) {
    // Absent stays ABSENT rather than written as `undefined`: all but the first
    // four are stored sparsely, and a drawing that never set one carries no field.
    if (source[k] === undefined) delete out[k];
    else out[k] = source[k];
  }
  if (made.type === "polyline" && source.type === "polyline" && source.width !== undefined) {
    out.width = source.width;
  }
  return out as E;
}

/**
 * Which endpoints are the same POINT — a node id for each curve's two ends.
 *
 * Two ends are one node when they are within `JOIN_TOLERANCE` AND their curves
 * are coplanar (§16.1): an entity's points are in its OWN plane's coordinates,
 * so two curves on different planes can carry equal numbers for ends that are
 * nowhere near each other. Before fix/100 JOIN compared the numbers alone.
 *
 * Hashed on a grid one tolerance wide, so a window over a whole floor plan is
 * not every end against every other end.
 */
function endpointNodes(curves: readonly { e: Entity; ends: [Point, Point] }[]): [number, number][] {
  const planes: Entity[] = [];
  const parent: number[] = [];
  const at: Point[] = [];
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const grid = new Map<string, number[]>();
  curves.forEach(({ e, ends }, ci) => {
    let plane = planes.findIndex((p) => coplanar(p, e));
    if (plane < 0) plane = planes.push(e) - 1;
    for (let k = 0; k < 2; k++) {
      const id = ci * 2 + k;
      const p = ends[k];
      parent.push(id);
      at.push(p);
      const gx = Math.floor(p.x / JOIN_TOLERANCE);
      const gy = Math.floor(p.y / JOIN_TOLERANCE);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const j of grid.get(`${plane}:${gx + dx}:${gy + dy}`) ?? []) {
            if (dist(at[j], p) <= JOIN_TOLERANCE) parent[find(j)] = find(id);
          }
        }
      }
      const key = `${plane}:${gx}:${gy}`;
      const cell = grid.get(key);
      if (cell) cell.push(id);
      else grid.set(key, [id]);
    }
  });
  return curves.map((_, ci) => [find(ci * 2), find(ci * 2 + 1)]);
}

/**
 * JOIN over a whole selection: **every connected set becomes its own object**
 * (§6.13). Four rectangles drawn with LINE, selected together, come back as
 * four closed polylines, not one object and not one rectangle at a time.
 *
 * The selection is read as a graph: each open curve is an edge between the
 * nodes its two ends sit on. A run is followed through every node where exactly
 * TWO curves meet, and a run of two or more curves is one result.
 *
 * ⚠⚠ **Where THREE or more curves meet, the run stops there.** Which two of
 * three to link is a choice, and the drawing does not make it, so JOIN does not
 * either: each run up to the fork is joined on its own and the fork is counted
 * for the command line to report. The alternative it replaced linked whichever
 * came first in the SELECTION, which broke §6.13's "order does not matter" for
 * exactly the case where order decided the answer. A run that leaves a fork and
 * comes back to it (a rectangle with a line hanging off one corner) still
 * closes, because its two ends are the same point.
 *
 * Each result keeps its first-selected curve's direction, and takes that
 * curve's properties (`fromSource`).
 *
 * ⚠ **They must actually meet** (§6.13). Anything further apart than
 * `JOIN_TOLERANCE` is refused with the DISTANCE named, because a bridged gap is
 * invisible afterwards and the useful half of the refusal is how far out they
 * were. Deliberately stricter than other CAD programs, which bridge gaps for
 * polylines.
 *
 * ⚠ **The chain carries BULGES, and until 2026-07-31 it did not.** Every curve
 * was reduced to its endpoints, so joining a line to an arc replaced the arc
 * with its CHORD, and joining a rounded polyline to anything dropped every
 * bulge it had. The second was the worse of the two: the flattened chain then
 * looked collinear, so a half-circle joined to a line came back as one straight
 * LINE — geometry deleted, reported as a success, with the new length printed.
 * Nothing caught it because all seven of JOIN's tests were made of straight
 * lines; the curved case was not failing, it was absent.
 */
export function joinChains(entities: readonly Entity[], nextId: () => EntityId): JoinManyResult {
  const curves: { e: Entity; ends: [Point, Point] }[] = [];
  for (const e of entities) {
    if (!isEditableCurve(e)) continue;
    const ends = endsOf(e);
    if (ends) curves.push({ e, ends });
  }
  if (curves.length < 2) return { kind: "none", reason: t("join.refuse.needOpenCurves") };

  const nodes = endpointNodes(curves);
  const meeting = new Map<number, number[]>();
  nodes.forEach(([a, b], i) => {
    for (const n of [a, b]) {
      const list = meeting.get(n);
      if (list) list.push(i);
      else meeting.set(n, [i]);
    }
  });
  let forks = 0;
  for (const list of meeting.values()) if (list.length >= 3) forks++;

  const used = curves.map(() => false);
  /**
   * The curves of a run, followed out of `node` along anything but `came`, each
   * flagged when it is walked against its own direction.
   *
   * ⚠ It stops at a node that is not exactly two curves — an open end or a fork
   * — and at a curve already taken, which is how a closed loop ends: it arrives
   * back at the curve it started from.
   */
  const follow = (start: number, came: number): { i: number; reversed: boolean }[] => {
    const steps: { i: number; reversed: boolean }[] = [];
    let node = start;
    let prev = came;
    for (;;) {
      const here = meeting.get(node)!;
      if (here.length !== 2) break;
      const next = here[0] === prev ? here[1] : here[0];
      if (used[next]) break;
      used[next] = true;
      const reversed = nodes[next][0] !== node;
      steps.push({ i: next, reversed });
      node = reversed ? nodes[next][0] : nodes[next][1];
      prev = next;
    }
    return steps;
  };

  const chains: JoinedChain[] = [];
  // In SELECTION order, so the curve each run starts from is its first-selected
  // member: any earlier one would already have taken the whole run.
  for (let i = 0; i < curves.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const ahead = follow(nodes[i][1], i);
    const behind = follow(nodes[i][0], i);
    if (!ahead.length && !behind.length) continue;
    // Walking out of the START end finds the run backwards, so it is turned round
    // and every piece on it flipped.
    const run = [
      ...behind.reverse().map((s) => ({ i: s.i, reversed: !s.reversed })),
      { i, reversed: false },
      ...ahead,
    ];
    chains.push(chainOf(run.map((s) => ({ e: curves[s.i].e, reversed: s.reversed })), curves[i].e, nextId));
  }

  if (!chains.length) {
    // Every curve met nothing, or met others only at a fork. The fork is the
    // reason worth giving when there is one: a gap of 0.0000 explains nothing.
    if (forks > 0) return { kind: "none", reason: t("join.refuse.forksOnly") };
    // The gap is the useful part of the refusal.
    return {
      kind: "none",
      reason: t("join.refuse.gap", { gap: nearestGap(curves.map((c) => c.e)).toFixed(4) }),
    };
  }
  const consumed = new Set(chains.flatMap((c) => c.consumed));
  return {
    kind: "joined",
    chains,
    left: entities.filter((e) => !consumed.has(e.id)).map((e) => e.id),
    forks,
  };
}

/**
 * One run of curves, in order and each the right way round, as ONE object.
 *
 * ⚠ At every joint the two pieces contribute the SAME point and different
 * bulges, and the one to keep is the one belonging to the span that leaves it:
 * the incoming piece's first vertex. So the joint is dropped from the side that
 * ENDS there, the chain's own last vertex.
 */
function chainOf(
  run: readonly { e: Entity; reversed: boolean }[],
  source: Entity,
  nextId: () => EntityId,
): JoinedChain {
  const chain: PolyVertex[] = [];
  for (const { e, reversed } of run) {
    const pts = pointsOf(e);
    if (chain.length) chain.pop();
    chain.push(...(reversed ? reversedSpan(pts) : pts));
  }
  const consumed = run.map((s) => s.e.id);
  const closes = chain.length > 2 && dist(chain[0], chain[chain.length - 1]) <= JOIN_TOLERANCE;
  // Dropping the repeated closing vertex is safe for the bulges: the span that
  // returns to the start begins at the last vertex KEPT, so its bulge is already
  // where a closed polyline looks for it.
  const vertices = (closes ? chain.slice(0, -1) : chain).map((p) => ({
    x: p.x,
    y: p.y,
    bulge: p.bulge,
  }));

  // A COLLINEAR chain becomes one line — §6.13, and it is what a drafter who
  // joined two halves of a wall expects to select afterwards.
  //
  // ⚠ Tested for collinearity rather than for "two vertices". Two joined halves
  // give THREE points, with the shared endpoint in the middle: the first version
  // checked the count and returned a polyline for the case the spec names.
  //
  // ⚠ **A curved span disqualifies it whatever the points do**, and this is the
  // half that was silently deleting geometry: a semicircle's two ends and the
  // line continuing from it are three points in a row, so the collinearity test
  // was answering YES about a chain that is not remotely straight. Collinear
  // POINTS are not a straight curve unless every span between them is straight.
  if (!closes && chain.every((v) => v.bulge === 0) && isCollinear(chain)) {
    return {
      // ⚠ Stripped to plain points rather than passed straight through:
      // `makeLine` spreads what it is given, so handing it a vertex would put a
      // stray `bulge: 0` inside a LINE's endpoint — invisible on screen, and a
      // shape every `toEqual` and every writer would then disagree about.
      entity: fromSource(
        source,
        makeLine(
          nextId(),
          { x: chain[0].x, y: chain[0].y },
          { x: chain[chain.length - 1].x, y: chain[chain.length - 1].y },
          source.layerId,
        ),
      ),
      consumed,
    };
  }
  return {
    entity: fromSource(source, makePolyline(nextId(), vertices, closes, source.layerId)),
    consumed,
  };
}

/**
 * JOIN as ONE result — the first connected set of the selection — for a caller
 * that builds exactly one chain: §6.9's Join mode, whose pieces always meet end
 * to end. The command itself uses `joinChains`.
 */
export function joinCurves(entities: readonly Entity[], nextId: () => EntityId): JoinResult {
  const out = joinChains(entities, nextId);
  if (out.kind === "none") return out;
  const [first] = out.chains;
  return { kind: "joined", entity: first.entity, consumed: first.consumed };
}

/** Are all these points on one straight line? */
function isCollinear(points: readonly Point[]): boolean {
  if (points.length < 3) return true;
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const span = Math.hypot(dx, dy);
  if (span <= EPS) return false;
  // Distance from the line, scaled to the chain's own size so the test means the
  // same on a 10 mm detail and a 200 m site plan.
  return points.every(
    (p) => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / span <= span * 1e-9,
  );
}

/** The points of a curve, end to end — straight for now, which JOIN's note records. */
/**
 * A curve as the vertices of a polyline that would draw it exactly.
 *
 * ⚠ **This is where the curvature has to survive**, and where it used to be
 * thrown away: an ARC was reduced to its two endpoints, which is its chord. It
 * becomes one BULGED span instead — the representation §5.2 already has for
 * exactly this, and the reason a polyline can hold arcs without a second entity
 * type. A polyline hands over its own bulges unchanged.
 *
 * Only line, arc and open polyline can arrive: `isEditableCurve` admits those
 * three plus the circle, and `endsOf` rejects everything closed. All three are
 * representable here without approximation, which is what makes JOIN's result a
 * curve equal to its inputs rather than one near them.
 */
function pointsOf(e: Entity): PolyVertex[] {
  if (e.type === "line") {
    return [
      { x: e.a.x, y: e.a.y, bulge: 0 },
      { x: e.b.x, y: e.b.y, bulge: 0 },
    ];
  }
  if (e.type === "polyline") return e.vertices.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge }));
  if (e.type === "arc") {
    const arc = arcOf(e);
    const a = arcPointAt(arc, 0);
    const b = arcPointAt(arc, 1);
    // Arcs are stored CCW from start to end (§5.3), so traversing one in its own
    // direction is the counter-clockwise traversal and the bulge is positive.
    return [
      { x: a.x, y: a.y, bulge: arcToBulge(arc, a, b, true) },
      { x: b.x, y: b.y, bulge: 0 },
    ];
  }
  const total = curveLength(e) ?? 0;
  const a = stationAt(e, 0);
  const b = stationAt(e, total);
  return a && b
    ? [
        { x: a.point.x, y: a.point.y, bulge: 0 },
        { x: b.point.x, y: b.point.y, bulge: 0 },
      ]
    : [];
}

/** The smallest distance between any two endpoints, for the refusal to name. */
function nearestGap(entities: readonly Entity[]): number {
  let best = Infinity;
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      const a = endsOf(entities[i]);
      const b = endsOf(entities[j]);
      if (!a || !b) continue;
      for (const p of a) for (const q of b) best = Math.min(best, dist(p, q));
    }
  }
  return best;
}
