import type { Point } from "../engine/geometry/vec";
import type { Entity } from "../engine/scene/entity";
import { flattenSpline } from "../engine/geometry/spline";

/**
 * §13.2's `overdrawn`, undone: the geometry an SVG `clip-path` cuts away.
 *
 * ⚠⚠ **A READER THAT IGNORES A CLIP IMPORTS MORE THAN THE DRAWING HAS** —
 * phantom linework the drafter never saw, in a file they will trust because it
 * came from their own set. That is the whole reason this module exists, and it
 * is the reason the count it removes must mean *fixed* rather than *stopped
 * looking*: a clip this module cannot apply stays an `overdrawn` entry, named by
 * the reason it could not.
 *
 * ## ⚠ SVG's model is NOT pdf.js's, and the difference bit once already
 *
 * pdf.js emits `clip` BEFORE the path it clips with, and reading it the PDF
 * spec's way imported every clip boundary as linework. **SVG is a reference**: a
 * `clip-path` attribute names a `<clipPath>` held elsewhere in the document, so
 * the boundary is never in the drawing order at all and the hazard is a
 * different one — an unresolvable reference, which is reported rather than
 * treated as "no clip".
 *
 * ## ⚠⚠ CLIPPING IS APPLIED TO OUTLINES, WHICH IS WHAT THIS READER HAS
 *
 * `svgImport.ts` imports **no paint** — not fills, not stroke colour, not
 * gradients — so every entity it makes is linework. Clipping linework
 * segment-wise is exactly right for it: a stroked shape crossing the boundary
 * becomes the parts of the stroke that show. ⚠ It would be **wrong for a FILL**,
 * where the cut edge closes the region, and that is a narrowing that follows from
 * the reader importing no fills rather than from a decision made here.
 */

/**
 * One shape from a `<clipPath>` — a single graphics element, with however many
 * subpaths it drew and the fill rule that decides its own inside.
 *
 * ⚠⚠ **A `<path>` with two subpaths is ONE shape, not two.** It reaches here as
 * two loops, because the reader turns each subpath into its own polyline, and
 * unioning them was the defect: a frame's hole got filled in.
 */
export interface ClipShape {
  loops: readonly (readonly Point[])[];
  /** `clip-rule="evenodd"`. **The SVG default is `nonzero`**, not this. */
  evenOdd: boolean;
}

/**
 * A clip region in DRAWING space.
 *
 * ⛔ **UNION ACROSS SHAPES, the shape's own rule WITHIN one.** Both halves are
 * SVG: a `<clipPath>` holding several elements means their union, and each
 * element's inside is decided by its own `clip-rule`.
 *
 * ⚠ The union half was always right. What was missing was the second: every
 * subpath was unioned too, so `M outer Z M inner Z` came out solid whichever
 * rule was asked for, and a window was drawn as a wall.
 */
export interface ClipRegion {
  shapes: readonly ClipShape[];
}

/**
 * The reasons a clip is reported instead of applied.
 *
 * ⚠ Exported and pinned by a test: these are `overdrawn` keys, the vocabulary is
 * shared with `pdfImport.ts`, and a silent rename splits it again.
 */
export const SVG_CLIP_UNSUPPORTED = {
  /** `clip-path="url(#x)"` where nothing in the document has that id. */
  missing: "clip-path (unresolved)",
  /** `clipPathUnits="objectBoundingBox"` — only `userSpaceOnUse` is applied. */
  units: "clip-path (objectBoundingBox)",
  /** A `<clipPath>` whose children this reader cannot turn into a loop. */
  shape: "clip-path (shape)",
  /**
   * A `clip-rule` value that is neither `nonzero` nor `evenodd`.
   *
   * ⚠⚠ **Both real rules are APPLIED** — this fires only on a value this reader
   * does not know, where guessing would place a boundary confidently in the
   * wrong place. ⚠ It briefly fired on `evenodd` itself, which was honest while
   * the rule was unimplemented and would be a false alarm now.
   */
  rule: "clip-path (clip-rule)",
} as const;

const EPS = 1e-12;

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/**
 * Where `ab` crosses `cd`, as a fraction along `ab`, or null.
 *
 * ⚠ Parallel and collinear pairs return null deliberately. A segment lying along
 * a clip edge has no single crossing point, and the midpoint test below decides
 * such a segment on which SIDE it lies — which is the answer that matters and is
 * not sensitive to how the degenerate case is spelled.
 */
function crossAt(a: Point, b: Point, c: Point, d: Point): number | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < EPS) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denom;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denom;
  if (t <= 0 || t >= 1 || u < 0 || u > 1) return null;
  return t;
}

/**
 * The SIGNED winding of one loop about a point — the count, not a verdict.
 *
 * ⚠ A number rather than a boolean because `nonzero` SUMS across a shape's
 * subpaths: an inner loop wound the other way cancels the outer one to zero,
 * which is the hole. A boolean per loop cannot express that, and needing one
 * per loop is what forced the union this replaces.
 */
function windingOf(p: Point, loop: readonly Point[]): number {
  let winding = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    if (a.y <= p.y) {
      if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) winding++;
    } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) {
      winding--;
    }
  }
  return winding;
}

/** How many times a ray from `p` crosses this loop — parity is what even-odd wants. */
function crossingsOf(p: Point, loop: readonly Point[]): number {
  let n = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) n++;
  }
  return n;
}

/**
 * ⛔⛔ **THE RULE, APPLIED — and the DEFAULT is `nonzero`, not even-odd.**
 *
 * Nested loops wound the SAME way: nonzero sums to 2 and the middle is SOLID,
 * even-odd crosses twice and the middle is a HOLE. Wound OPPOSITE ways the two
 * agree and both give a hole. ⚠ **Implementing even-odd alone would have fixed
 * the specimen and left the common case wrong** — and the common case is the one
 * no fixture here covers, because nobody writes `clip-rule="nonzero"` explicitly.
 */
const insideShape = (p: Point, s: ClipShape): boolean => {
  const loops = s.loops.filter((l) => l.length >= 3);
  if (s.evenOdd) return loops.reduce((n, l) => n + crossingsOf(p, l), 0) % 2 === 1;
  return loops.reduce((w, l) => w + windingOf(p, l), 0) !== 0;
};

/** Union across the `<clipPath>`'s shapes; each shape decided by its own rule. */
export const insideRegion = (p: Point, region: ClipRegion): boolean =>
  region.shapes.some((s) => insideShape(p, s));

/**
 * The parts of a polyline that survive the region, as open runs.
 *
 * ⚠ Each segment is split at every crossing and each piece is decided by its
 * MIDPOINT. Deciding by endpoints instead fails on the two cases that actually
 * occur — a vertex exactly on the boundary, and a segment that enters and leaves
 * between two vertices — and both are ordinary in drawings that were clipped to a
 * viewport in the first place.
 */
export function clipPolyline(
  points: readonly Point[],
  closed: boolean,
  region: ClipRegion,
): Point[][] {
  if (points.length < 2) return [];
  const pts = closed ? [...points, points[0]!] : [...points];
  const runs: Point[][] = [];
  let run: Point[] | null = null;

  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const ts = [0, 1];
    for (const loop of region.shapes.flatMap((sh) => sh.loops)) {
      for (let j = 0; j < loop.length; j++) {
        const t = crossAt(a, b, loop[j]!, loop[(j + 1) % loop.length]!);
        if (t !== null) ts.push(t);
      }
    }
    ts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k]!;
      const t1 = ts[k + 1]!;
      if (t1 - t0 < 1e-9) continue;
      if (!insideRegion(lerp(a, b, (t0 + t1) / 2), region)) {
        // ⚠ Ending the run rather than merely skipping: a polyline that leaves
        // and re-enters is TWO pieces, and joining them would draw a chord
        // across the hole the clip made.
        run = null;
        continue;
      }
      if (!run) {
        run = [lerp(a, b, t0)];
        runs.push(run);
      }
      run.push(lerp(a, b, t1));
    }
  }
  return runs.filter((r) => r.length >= 2);
}

/** Sample a curved entity densely enough to clip it. */
const CURVE_SAMPLES = 96;

/**
 * An entity as a polyline, or null when it is already one.
 *
 * ⚠ Only the shapes `svgImport.ts` actually produces. A type absent from here is
 * reported rather than silently passed through — see `clipEntity`.
 */
function sampleCurve(e: Entity): { points: Point[]; closed: boolean } | null {
  const at = (c: Point, rx: number, ry: number, rot: number, a: number): Point => ({
    x: c.x + rx * Math.cos(a) * Math.cos(rot) - ry * Math.sin(a) * Math.sin(rot),
    y: c.y + rx * Math.cos(a) * Math.sin(rot) + ry * Math.sin(a) * Math.cos(rot),
  });
  if (e.type === "circle") {
    const pts: Point[] = [];
    for (let i = 0; i < CURVE_SAMPLES; i++) {
      const a = (i / CURVE_SAMPLES) * Math.PI * 2;
      pts.push({ x: e.center.x + e.radius * Math.cos(a), y: e.center.y + e.radius * Math.sin(a) });
    }
    return { points: pts, closed: true };
  }
  if (e.type === "arc") {
    let sweep = e.endAngle - e.startAngle;
    while (sweep <= 0) sweep += Math.PI * 2;
    const pts: Point[] = [];
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const a = e.startAngle + (i / CURVE_SAMPLES) * sweep;
      pts.push({ x: e.center.x + e.radius * Math.cos(a), y: e.center.y + e.radius * Math.sin(a) });
    }
    return { points: pts, closed: false };
  }
  if (e.type === "ellipse") {
    const rx = Math.hypot(e.major.x, e.major.y);
    const rot = Math.atan2(e.major.y, e.major.x);
    const ry = rx * e.ratio;
    const from = e.startParam ?? 0;
    let to = e.endParam ?? Math.PI * 2;
    const full = e.startParam === undefined && e.endParam === undefined;
    while (to <= from) to += Math.PI * 2;
    const pts: Point[] = [];
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      pts.push(at(e.center, rx, ry, rot, from + (i / CURVE_SAMPLES) * (to - from)));
    }
    if (full) pts.pop();
    return { points: pts, closed: full };
  }
  if (e.type === "spline") {
    /**
     * ⚠ The engine's own flattener, not a second sampler. `svgImport.ts` makes
     * splines for preserved béziers and for sampled elliptical arcs, and a
     * clip that disagreed with the renderer about where the curve goes would
     * cut in a place the drafter cannot see a reason for.
     */
    const pts = flattenSpline(e, 0.01);
    return pts.length >= 2 ? { points: pts, closed: e.closed === true } : null;
  }
  return null;
}

/** Straight-line geometry, or null for anything curved. */
function straightOf(e: Entity): { points: Point[]; closed: boolean } | null {
  if (e.type === "line") return { points: [e.a, e.b], closed: false };
  if (e.type === "polyline") {
    // ⚠ A bulged vertex is an ARC and cannot be clipped as a straight run.
    // `svgImport.ts` never sets one; the check is here so that if it ever does,
    // the entity is reported rather than quietly straightened.
    if (e.vertices.some((v) => v.bulge !== 0)) return null;
    return { points: e.vertices.map((v) => ({ x: v.x, y: v.y })), closed: e.closed };
  }
  return null;
}

/**
 * One entity as a closed loop for a clip region, or null if it cannot be one.
 *
 * ⚠ Used to build a region out of a `<clipPath>`'s children **by running them
 * through the importer itself** rather than by a second shape parser. A separate
 * one would agree on the day it was written, and a `<clipPath>` holding a shape
 * the importer handles and the clip builder does not is a clip silently applied
 * with the wrong boundary.
 */
export function loopOf(e: Entity): Point[] | null {
  const g = straightOf(e) ?? sampleCurve(e);
  if (!g || g.points.length < 3) return null;
  return g.points;
}

export type ClipOutcome =
  /** Wholly inside: the original entity, exact and untouched. */
  | { kind: "keep" }
  /** Wholly outside: it does not arrive at all. */
  | { kind: "drop" }
  /** Cut: these runs replace it, and `approximated` when the original was curved. */
  | { kind: "cut"; runs: Point[][]; approximated: boolean }
  /** This reader cannot clip this shape; it stays whole and stays reported. */
  | { kind: "unclippable" };

/**
 * What the region does to one entity.
 *
 * ⚠⚠ **"Wholly inside" is tested as no-crossings AND a point inside**, not as
 * every vertex inside. A rectangle whose corners all sit inside a C-shaped
 * region is not inside it, and keeping it exact there would restore the very
 * geometry the clip removes.
 *
 * ⚠ A curved entity that straddles is FLATTENED, and says so through
 * `approximated`. Leaving it whole would be `overdrawn` — the defect being
 * fixed — and dropping it would be a loss the file did not ask for. §13.2's
 * third channel is what that trade is for.
 */
export function clipEntity(e: Entity, region: ClipRegion): ClipOutcome {
  const straight = straightOf(e);
  const source = straight ?? sampleCurve(e);
  if (!source) return { kind: "unclippable" };

  const runs = clipPolyline(source.points, source.closed, region);
  if (runs.length === 0) return { kind: "drop" };

  // Kept whole only when nothing was cut: one run, same vertex count, and the
  // ends where they started. ⚠ Cheaper than a length comparison and exact.
  const pts = source.closed ? [...source.points, source.points[0]!] : source.points;
  const only = runs.length === 1 ? runs[0]! : null;
  if (only && only.length === pts.length && same(only[0]!, pts[0]!) && same(only[only.length - 1]!, pts[pts.length - 1]!)) {
    return { kind: "keep" };
  }
  return { kind: "cut", runs, approximated: straight === null };
}

const same = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
