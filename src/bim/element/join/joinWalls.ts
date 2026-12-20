/**
 * The join subsystem (plan.md B6, spec.md §4.3) — **Phase 1's exit gate.**
 *
 * **NEW in Build.** *"This is the hardest thing in the product and the one users judge it
 * by instantly."*
 *
 * ⚠ **Joins are NOT a boolean problem, and B6 gives them their own subsystem for that
 * reason.** This is 2D corner solving in the wall's plane, before any solid is built.
 * Treating it as "union the wall solids" produces a model that **looks right in 3D and is
 * wrong in every plan** — the worst failure ordering available, because 3D is where you
 * would notice and the plan is what you issue.
 *
 * ## How a wall's faces are produced
 *
 * Each wall starts with two full-length face lines, offset ±half from its location line.
 * Every junction then contributes one of two things, and **nothing is applied
 * sequentially**:
 *
 * | Junction | Contribution |
 * |---|---|
 * | **corner** | An *endpoint override* per face — the mitre point where the paired faces meet |
 * | **tee** | Endpoint overrides on the *incoming* wall; a *clip interval* on the through wall's faces |
 * | **cross** | Clip intervals on both walls' faces |
 *
 * Overrides and clips are collected for every junction first, then applied once. ⚠ **That
 * ordering is what makes invariant 11 hold**: the output is a pure function of the wall set,
 * so two identical models built in different orders produce identical joins. §4.3 calls that
 * *"a correctness requirement, not a nicety"*, and `joinWalls.test.ts` is where it is
 * checked.
 *
 * ## What is not built yet
 *
 * ## Layers (§4.2, §4.3)
 *
 * *"Layers of matching function join through; others butt. A blockwork core runs through a
 * corner; the plaster wraps."* A wall arrives here as a list of **boundary offsets** with a
 * **function per layer**, and a corner asks how far in from each face the two stacks agree:
 * matched boundaries mitre through, unmatched ones butt against the neighbour's body.
 *
 * ⚠ **The two outermost boundaries always mitre, matched or not.** They are the wall's faces
 * rather than a layer, and a corner whose outsides did not meet would leave a gap in the plan
 * — a drawing that says something false. The function match decides how many *interior*
 * boundaries run through with them.
 *
 * ## What is not built yet
 *
 * - ⚠ **Per-junction overrides** (§4.3: butt, mitre, square off, disallowed). The solver takes
 *   them as a parameter and honours `butt` and `none`, but nothing *stores* a user's choice: an
 *   override is authored data and needs a place in `.ambd`, exactly as an issue mute does.
 *   §4.3 is clear that a user who cannot override a join "will draw a fake line over the top of
 *   it forever", so this is owed rather than optional.
 * - **Layer wrapping at ends and inserts** (§5.3) — that is openings, which is Phase 2.
 */

import { lineLine } from "../../../engine/geometry/intersect";
import { dist, dot, normalize, perp, sub, type Point } from "../../../engine/geometry/vec";
import { at, insideInterval, subtractIntervals, wallBodyQuad, type Interval } from "./clip";
import { bodySpan, findJunctions, rayFrom, type Junction, type WallGeom } from "./junctions";
import type { ElementId } from "../ids";
import { DEFAULT_LAYER_PRIORITIES } from "../wallType";

/** How a junction should be resolved (spec.md §4.3). */
export type JoinStyle =
  /** Faces meet at their intersection. The default, and what a corner should look like. */
  | "mitre"
  /** One wall stops square against the other's face. */
  | "butt"
  /** No cleanup at all — the faces run past each other, which is what "disallow" means. */
  | "none";

/** One straight run of a wall's face. */
export interface FaceSegment {
  readonly start: Point;
  readonly end: Point;
}

/**
 * A wall's solved geometry: one entry per layer boundary, each a list of runs.
 *
 * A run is a straight stretch that survived clipping — usually one, two where a tee or a cross
 * interrupted it. `boundaries[0]` is the exterior face and the last is the interior face
 * (`wallType.ts`'s convention).
 */
export interface SolvedWall {
  readonly id: ElementId;
  readonly boundaries: FaceSegment[][];
  /**
   * The wall's body outline after mitring and **before clipping** — its two outermost
   * boundaries, whole.
   *
   * ⚠ **This is what a SOLID is extruded from, and the distinction from `boundaries` is the
   * point.** A tee interrupts the through wall's face *line*, because the two bodies merge
   * where they meet — but the through wall's **body** is continuous, and extruding the
   * interrupted line would punch a hole through a wall that has none.
   *
   * ⚠ **It also makes the 3D agree with the plan by construction.** B6 refuses to solve joins
   * as a boolean on solids because "a model that looks right in 3D and is wrong in every plan"
   * is the worst failure ordering — so the plan is solved first and the solid is derived from
   * it. There is no second solver to disagree with the first.
   */
  readonly footprint: readonly [FaceSegment, FaceSegment];
}

/** An unsolvable junction, for §0.6's Error channel. */
export interface JoinFailure {
  readonly junction: Junction;
  readonly reason: string;
}

export interface JoinResult {
  readonly walls: SolvedWall[];
  readonly junctions: Junction[];
  readonly failures: JoinFailure[];
}

/** Every layer boundary of a wall, full length, before any junction touches it. */
function baseBoundaries(wall: WallGeom): FaceSegment[] | null {
  const dir = normalize(sub(wall.end, wall.start));
  if (!dir) return null;
  const n = perp(dir);
  return wall.boundaries.map((off) => ({
    start: { x: wall.start.x + n.x * off, y: wall.start.y + n.y * off },
    end: { x: wall.end.x + n.x * off, y: wall.end.y + n.y * off },
  }));
}

/**
 * Which side of the walk a wall's EXTERIOR (its `boundaries[0]`) lies on.
 *
 * ⚠ **This is the rule a corner is right or wrong by, and it took getting wrong once to write
 * down properly.** Three facts combine, and dropping any one produces a corner that mitres to
 * plausible-looking wrong points on *some* orientations only:
 *
 * 1. `boundaries[0]` is at `+perp(storedDirection)` — the left of the wall's **stored**
 *    direction, always, and nothing to do with this junction (`wallType.ts`'s convention).
 * 2. The walk arrives along one wall and departs along the other.
 * 3. ⚠ **The two are therefore INVERTED with respect to each other.** For the *arriving* wall,
 *    travel runs toward the junction, so travel is the stored direction only when the wall's
 *    `end` is here. For the *departing* wall, travel runs away, so travel is the stored
 *    direction when its `start` is here.
 *
 * The first version used one rule for both members and paired the inner face of one wall with
 * the outer face of the other — which mitred an L to `(5100, 100)` and `(4900, -100)` instead
 * of `(5100, -100)` and `(4900, 100)`. Both are *points*; only one pair is a corner.
 *
 * ⚠ **Swapping the two walls reverses the walk, flipping left and right for BOTH — so the same
 * boundaries still pair.** That is what makes the rule order-independent, and why the pairing
 * is *computed* rather than searched for: a "try both and keep the better one" heuristic would
 * be order-dependent at exactly the degenerate corners where it would matter.
 */
function exteriorIsLeft(at: "start" | "end", role: "arriving" | "departing"): boolean {
  return role === "arriving" ? at === "end" : at === "start";
}

/** Extend or trim an infinite boundary line to where it meets another, or null if parallel. */
function faceIntersection(a: FaceSegment, b: FaceSegment): Point | null {
  // ⚠ **Both bounds off.** A mitre is precisely the point where the lines *would* meet, and
  // that is usually beyond the current end of BOTH — the outer boundaries of a corner have to
  // extend to reach it while the inner ones have to be cut back. Draft's `lineLine` takes a
  // flag per line for exactly this, and passing only the first would solve the outer corner
  // and silently fail on the inner one.
  const hit = lineLine(a.start, a.end, b.start, b.end, false, false);
  return hit ? hit.point : null;
}

/** Move whichever end of `face` is nearer `wasAt` to `to`. */
function withEndMoved(face: FaceSegment, wasAt: Point, to: Point): FaceSegment {
  return dist(face.start, wasAt) <= dist(face.end, wasAt)
    ? { start: to, end: face.end }
    : { start: face.start, end: to };
}

/**
 * How many layers match, by function, running in from one end (spec.md §4.3).
 *
 * *"Layers of matching function join through; others butt. A blockwork core runs through a
 * corner; the plaster wraps."* — so the question is not "are these two types the same" but
 * "how far in from each face do the two stacks agree".
 */
function matchingRun(a: readonly string[], b: readonly string[]): number {
  const limit = Math.min(a.length, b.length);
  let n = 0;
  while (n < limit && a[n] === b[n]) n += 1;
  return n;
}

/** A wall's boundaries and layer functions, oriented left-to-right of the walk. */
function oriented(
  wall: WallGeom,
  faces: FaceSegment[],
  at: "start" | "end",
  role: "arriving" | "departing",
): { indices: number[]; functions: string[] } {
  const forward = exteriorIsLeft(at, role);
  const indices = faces.map((_, i) => i);
  return forward
    ? { indices, functions: [...wall.functions] }
    : { indices: indices.reverse(), functions: [...wall.functions].reverse() };
}

/** Resolved per-layer join priorities (lower = stronger). */
function prioritiesOf(w: WallGeom): number[] {
  if (w.priorities && w.priorities.length === w.functions.length) {
    return [...w.priorities];
  }
  return w.functions.map((fn) => DEFAULT_LAYER_PRIORITIES[fn]);
}

/** Strongest (minimum) priority of the layer(s) adjacent to boundary `bIdx`. */
function boundaryPriority(prios: readonly number[], bIdx: number): number {
  if (prios.length === 0) return DEFAULT_LAYER_PRIORITIES.structure;
  if (bIdx <= 0) return prios[0]!;
  if (bIdx >= prios.length) return prios[prios.length - 1]!;
  return Math.min(prios[bIdx - 1]!, prios[bIdx]!);
}

/** Group contiguous layer indices where `pred(layerIdx)` holds into `[startLayer, endLayer]` spans. */
function contiguousLayerBands(
  prios: readonly number[],
  pred: (p: number) => boolean,
): [number, number][] {
  const bands: [number, number][] = [];
  let start: number | null = null;
  for (let i = 0; i < prios.length; i += 1) {
    if (pred(prios[i]!)) {
      if (start === null) start = i;
    } else if (start !== null) {
      bands.push([start, i - 1]);
      start = null;
    }
  }
  if (start !== null) bands.push([start, prios.length - 1]);
  return bands;
}

/**
 * Solve every junction among a set of walls.
 *
 * `styleOf` chooses a junction's treatment; the default is `mitre` everywhere, which is what
 * §4.3 says a corner should look like.
 */
export function joinWalls(
  input: readonly WallGeom[],
  styleOf: (j: Junction) => JoinStyle = () => "mitre",
): JoinResult {
  const walls = new Map(input.map((w) => [w.id, w]));
  const junctions = findJunctions(input);
  const failures: JoinFailure[] = [];

  // Collected, then applied once — see the note on invariant 11 at the top.
  const faces = new Map<ElementId, FaceSegment[]>();
  const clips = new Map<ElementId, Interval[][]>();
  for (const w of input) {
    const base = baseBoundaries(w);
    if (!base) continue;
    faces.set(w.id, base);
    clips.set(w.id, base.map(() => []));
  }

  /** Clip target boundaries of `self` by a specific signed-offset band of `other`. */
  const clipByBand = (
    selfId: ElementId,
    other: WallGeom,
    highOff: number,
    lowOff: number,
    only?: readonly number[],
  ): void => {
    const quad = wallBodyQuad(other.start, other.end, Math.max(highOff, lowOff), Math.min(highOff, lowOff));
    if (!quad) return;
    const selfFaces = faces.get(selfId);
    const selfClips = clips.get(selfId);
    if (!selfFaces || !selfClips) return;
    const targets = only ?? selfFaces.map((_, i) => i);
    for (const i of targets) {
      const inside = insideInterval(selfFaces[i].start, selfFaces[i].end, quad);
      if (inside) selfClips[i].push(inside);
    }
  };

  /** Clip every boundary of `self` by `other`'s body — what a butt and a cross both do. */
  const clipByBody = (selfId: ElementId, other: WallGeom, only?: readonly number[]): void => {
    const span = bodySpan(other);
    clipByBand(selfId, other, span.high, span.low, only);
  };

  for (const junction of junctions) {
    const style = styleOf(junction);
    if (style === "none") continue;
    const [ma, mb] = junction.members;
    const wa = walls.get(ma.id);
    const wb = walls.get(mb.id);
    const fa = faces.get(ma.id);
    const fb = faces.get(mb.id);
    if (!wa || !wb || !fa || !fb) continue;

    if (junction.kind === "corner" && ma.at !== "through" && mb.at !== "through") {
      const rayA = rayFrom(wa, ma.at);
      const rayB = rayFrom(wb, mb.at);
      if (!rayA || !rayB) continue;

      // Collinear walls have no mitre point — reported rather than approximated (§4.3).
      if (Math.abs(rayA.dir.x * rayB.dir.y - rayA.dir.y * rayB.dir.x) < 1e-9) {
        failures.push({
          junction,
          reason:
            `Walls ${ma.id} and ${mb.id} meet end-to-end in a straight line, so there is no ` +
            `corner to clean up. Join them into one wall, or offset one of them.`,
        });
        continue;
      }

      const oa = oriented(wa, fa, ma.at, "arriving");
      const ob = oriented(wb, fb, mb.at, "departing");

      // §4.3: how far in from each face the two stacks agree on function.
      const fromLeft = matchingRun(oa.functions, ob.functions);
      const fromRight = matchingRun([...oa.functions].reverse(), [...ob.functions].reverse());
      const layers = Math.min(oa.functions.length, ob.functions.length);
      // Clamp so a fully-matching pair does not pair the same boundaries twice.
      const left = Math.min(fromLeft, layers);
      const right = Math.min(fromRight, Math.max(0, layers - left));

      // ⚠ **Boundary 0 and the last boundary ALWAYS mitre, matched functions or not.** They
      // are the wall's faces, not a layer, and a corner whose outsides did not meet would leave
      // a gap in the plan — which is a drawing that says something false. What the function
      // match decides is how many INTERIOR boundaries run through as well.
      const pairs: [number, number][] = [[0, 0]];
      for (let k = 1; k <= left; k += 1) pairs.push([k, k]);
      const lastA = oa.indices.length - 1;
      const lastB = ob.indices.length - 1;
      pairs.push([lastA, lastB]);
      for (let k = 1; k <= right; k += 1) pairs.push([lastA - k, lastB - k]);

      const pairedA = new Set<number>();
      const pairedB = new Set<number>();
      for (const [ka, kb] of pairs) {
        const ia = oa.indices[ka];
        const ib = ob.indices[kb];
        if (ia === undefined || ib === undefined) continue;
        if (style === "butt") {
          // B stops against A's boundary; A runs on untouched.
          const hit = faceIntersection(fb[ib], fa[ia]);
          if (hit) fb[ib] = withEndMoved(fb[ib], junction.point, hit);
          pairedB.add(ib);
          // ⚠ **A counts as handled too, so the butt-clip below leaves it ALONE.** Without
          // this, A's boundaries were clipped by B's body — which trims them to exactly the
          // inner mitre point and makes `butt` indistinguishable from `mitre`. A butt joint is
          // precisely the case where one wall runs *through* untouched.
          pairedA.add(ia);
          continue;
        }
        const hit = faceIntersection(fa[ia], fb[ib]);
        if (!hit) continue;
        fa[ia] = withEndMoved(fa[ia], junction.point, hit);
        fb[ib] = withEndMoved(fb[ib], junction.point, hit);
        pairedA.add(ia);
        pairedB.add(ib);
      }

      // ⚠ **Unmatched interior boundaries BUTT** — §4.3's "others butt". Clipping them by the
      // neighbour's body is what "butt" means geometrically: the layer stops where the other
      // wall begins, rather than being extended to a mitre it has no partner for.
      clipByBody(
        ma.id,
        wb,
        fa.map((_, i) => i).filter((i) => !pairedA.has(i)),
      );
      clipByBody(
        mb.id,
        wa,
        fb.map((_, i) => i).filter((i) => !pairedB.has(i)),
      );
      continue;
    }

    if (junction.kind === "tee") {
      const incoming = ma.at === "through" ? mb : ma;
      const through = ma.at === "through" ? ma : mb;
      if (incoming.at === "through") continue;
      const wIn = walls.get(incoming.id)!;
      const wThr = walls.get(through.id)!;
      const fIn = faces.get(incoming.id)!;
      const fThr = faces.get(through.id)!;

      const ray = rayFrom(wIn, incoming.at);
      if (!ray) continue;
      // The incoming wall points AWAY from the junction, so it arrived along -ray.
      const arrival = { x: -ray.dir.x, y: -ray.dir.y };
      const thrDir = normalize(sub(wThr.end, wThr.start));
      if (!thrDir) continue;
      // Near boundary = the through wall's face on the side the incoming wall came from.
      const nearIndex = dot(arrival, perp(thrDir)) < 0 ? 0 : fThr.length - 1;

      if (fIn.length === 2 && fThr.length === 2) {
        // Single-layer walls: every incoming boundary stops at the through wall's near face.
        for (let i = 0; i < fIn.length; i += 1) {
          const hit = faceIntersection(fIn[i], fThr[nearIndex]);
          if (hit) fIn[i] = withEndMoved(fIn[i], junction.point, hit);
        }
        clipByBody(through.id, wIn, [nearIndex]);
        continue;
      }

      // Multi-layer composite priority cleanup: stronger incoming skins penetrate past weaker
      // through-wall skins (e.g. structure cuts through finish to meet the through core).
      const inPrios = prioritiesOf(wIn);
      const thrPrios = prioritiesOf(wThr);
      const step = nearIndex === 0 ? 1 : -1;
      const lastThr = fThr.length - 1;
      let deepestOffset = 0;

      for (let i = 0; i < fIn.length; i += 1) {
        const pIn = boundaryPriority(inPrios, i);
        let stopIdx = nearIndex;
        let depth = 0;
        while (true) {
          const layerIdx = step === 1 ? stopIdx : stopIdx - 1;
          if (layerIdx < 0 || layerIdx >= thrPrios.length) break;
          if (thrPrios[layerIdx]! > pIn) {
            stopIdx += step;
            depth += 1;
            if (stopIdx < 0 || stopIdx > lastThr) {
              stopIdx -= step;
              depth -= 1;
              break;
            }
          } else {
            break;
          }
        }
        if (depth > deepestOffset) deepestOffset = depth;
        const hit = faceIntersection(fIn[i], fThr[stopIdx]);
        if (hit) fIn[i] = withEndMoved(fIn[i], junction.point, hit);
      }

      // Clip the near face across the entire incoming wall body.
      clipByBody(through.id, wIn, [nearIndex]);
      // Clip any penetrated interior through-wall boundaries across only the stronger incoming layer bands.
      for (let d = 1; d <= deepestOffset; d += 1) {
        const b = nearIndex + step * d;
        const pThr = boundaryPriority(thrPrios, b);
        const bands = contiguousLayerBands(inPrios, (p) => p <= pThr);
        for (const [lo, hi] of bands) {
          const offA = wIn.boundaries[lo];
          const offB = wIn.boundaries[hi + 1];
          if (offA !== undefined && offB !== undefined) {
            clipByBand(through.id, wIn, offA, offB, [b]);
          }
        }
      }
      continue;
    }

    // Cross — single-layer clips every boundary by the other's full body; multi-layer clips
    // each boundary only against contiguous bands of equal or stronger priority.
    if (fa.length === 2 && fb.length === 2) {
      clipByBody(ma.id, wb);
      clipByBody(mb.id, wa);
    } else {
      const priosA = prioritiesOf(wa);
      const priosB = prioritiesOf(wb);
      for (let i = 0; i < fa.length; i += 1) {
        const pA = boundaryPriority(priosA, i);
        for (const [lo, hi] of contiguousLayerBands(priosB, (p) => p <= pA)) {
          const offA = wb.boundaries[lo];
          const offB = wb.boundaries[hi + 1];
          if (offA !== undefined && offB !== undefined) {
            clipByBand(ma.id, wb, offA, offB, [i]);
          }
        }
      }
      for (let j = 0; j < fb.length; j += 1) {
        const pB = boundaryPriority(priosB, j);
        for (const [lo, hi] of contiguousLayerBands(priosA, (p) => p <= pB)) {
          const offA = wa.boundaries[lo];
          const offB = wa.boundaries[hi + 1];
          if (offA !== undefined && offB !== undefined) {
            clipByBand(mb.id, wa, offA, offB, [j]);
          }
        }
      }
    }
  }

  const solved: SolvedWall[] = [];
  for (const w of input) {
    const f = faces.get(w.id);
    const c = clips.get(w.id);
    if (!f || !c) continue;
    const runs = f.map((seg, i) =>
      subtractIntervals(c[i]).map((iv) => ({
        start: at(seg.start, seg.end, iv.from),
        end: at(seg.start, seg.end, iv.to),
      })),
    );
    // Mitred, unclipped — see the note on `footprint`.
    solved.push({ id: w.id, boundaries: runs, footprint: [f[0], f[f.length - 1]] });
  }

  // Sorted, so the RESULT is order-independent and not merely its contents.
  solved.sort((a, b) => a.id.localeCompare(b.id));
  return { walls: solved, junctions, failures };
}
