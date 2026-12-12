import { EPS, type Point } from "../geometry/vec";
import type { GeneratedLine } from "./pattern";

/**
 * Clipping pattern lines to a hatch boundary (spec.md §7.6).
 *
 * A boundary is a set of closed LOOPS: the outer one, plus any islands inside
 * it. Each pattern line is infinite; crossing it with every loop edge and
 * sorting the hits gives an alternating in/out sequence, and the island modes
 * are just three ways of reading that sequence.
 *
 * Even-odd rather than winding, deliberately: it makes an island's direction
 * irrelevant. A drafter picking boundaries has no reason to know or care which
 * way round a polyline was drawn, and a winding rule would silently hatch
 * straight through an island drawn the "wrong" way.
 */

/** A closed loop, as a point ring. The closing edge is implied. */
export type Loop = Point[];

export type IslandMode = "normal" | "outer" | "ignore";

/** A span of a pattern line to draw, as distances along its direction. */
export interface Span {
  start: number;
  end: number;
}

/**
 * Where an infinite line crosses a loop's edges, as distances along the line.
 *
 * A crossing exactly AT a vertex would otherwise be counted twice — once for
 * each edge meeting there — which flips the parity and hatches the outside. The
 * standard fix, and the one used here: count an edge only if the line's
 * perpendicular coordinate is within the edge's half-open span, so a shared
 * vertex belongs to exactly one of the two edges.
 */
function crossings(line: GeneratedLine, loop: Loop): number[] {
  const out: number[] = [];
  if (loop.length < 3) return out;

  const nx = -line.dir.y;
  const ny = line.dir.x;
  // Perpendicular coordinate of a point relative to the line.
  const side = (p: Point): number => (p.x - line.from.x) * nx + (p.y - line.from.y) * ny;
  // Distance along the line.
  const along = (p: Point): number =>
    (p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y;

  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const sa = side(a);
    const sb = side(b);

    // Half-open: [sa, sb) in whichever direction the edge runs. An edge lying
    // exactly along the line contributes nothing, which is correct — it neither
    // enters nor leaves.
    const crosses = sa <= 0 ? sb > 0 : sb <= 0;
    if (!crosses) continue;

    const t = sa / (sa - sb);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    out.push(along({ x, y }));
  }
  return out;
}

/**
 * How deeply each loop is nested: the number of the OTHER loops that enclose it.
 * 0 is an outer boundary, 1 an island directly inside one, 2 an island inside
 * an island, and so on.
 *
 * ⛔⛔ **By GEOMETRY, not by position in the list.** `loops[0]` is the outer
 * boundary for a hatch Draft made, and it is NOT for a hatch Draft read: in
 * `6200-004 GUEST ROOM.dxf` **40 of the 42 hatches with more than one loop**
 * have a first loop that is not the one boundary around the rest — 16 list
 * two islands BEFORE their boundary (depths `1,1,0`), 24 cover several
 * separate areas (`0,0`, `0,0,0` …). All 42 are `outer` style. Read by
 * position, the old clipper hatched the INSIDE of the first island and nothing
 * else on the 16, and dropped every area after the first on the 24: measured by
 * sampling, 30.65 square units hatched where 57.84 should be on each of the 16.
 *
 * ⚠ The file's own flags agree with this, measured rather than assumed: this
 * function's rule, run by ezdxf's loops over every multi-path hatch there,
 * puts every path flagged EXTERNAL (bit 1) at depth 0 and every path flagged
 * OUTERMOST (bit 16) at depth 1 — 77 and 32 paths, no exception. So depth is
 * what the reference application means by those flags, and Draft, which keeps loops
 * and not flags, can recover it from the loops alone.
 *
 * ⚠⚠ **Tested with points just INSIDE the loop, not with its vertices.** Two
 * regions of one hatch often SHARE an edge — `6200-004` has an `ANSI31` whose
 * second region abuts the first along x = 168.312, with four of its eight
 * vertices exactly on the first's boundary — and a vertex on a boundary is
 * inside or outside by rounding. So each sample is an edge's midpoint nudged a
 * hair toward the loop's own interior, which lies on the loop's side of any
 * edge it shares. A loop is inside another when most of up to five such
 * samples, spread round it, are.
 */
export function loopDepths(loops: readonly Loop[]): number[] {
  return loops.map((loop, i) => {
    const samples = interiorSamples(loop);
    let depth = 0;
    for (let j = 0; j < loops.length; j++) {
      if (j === i || loops[j].length < 3) continue;
      const inside = samples.filter((p) => pointInLoop(p, loops[j])).length;
      if (inside * 2 > samples.length) depth++;
    }
    return depth;
  });
}

/**
 * Up to five points strictly inside `loop`: edge midpoints moved toward the
 * interior by a ten-thousandth of the loop's size. A sample that does not land
 * inside its own loop (an edge on a sliver thinner than that) is dropped; if
 * every one is, the vertices stand in, as the only points left to ask about.
 */
function interiorSamples(loop: Loop): Point[] {
  let area2 = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let k = 0; k < loop.length; k++) {
    const a = loop[k];
    const b = loop[(k + 1) % loop.length];
    area2 += a.x * b.y - b.x * a.y;
    minX = Math.min(minX, a.x);
    minY = Math.min(minY, a.y);
    maxX = Math.max(maxX, a.x);
    maxY = Math.max(maxY, a.y);
  }
  // Anticlockwise, the interior is on each edge's LEFT.
  const side = area2 >= 0 ? 1 : -1;
  const nudge = Math.hypot(maxX - minX, maxY - minY) * 1e-4;
  const out: Point[] = [];
  const n = Math.min(5, loop.length);
  for (let k = 0; k < n; k++) {
    const e = Math.floor((k * loop.length) / n);
    const a = loop[e];
    const b = loop[(e + 1) % loop.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    const p = {
      x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * nudge * side,
      y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * nudge * side,
    };
    if (pointInLoop(p, loop)) out.push(p);
  }
  if (out.length) return out;
  return loop.slice(0, n);
}

/** A hatch boundary path's EXTERNAL flag — bit 0 of DXF group 92 and of §20.4.75's DWG path flag. */
export const HATCH_PATH_EXTERNAL = 1;
/** A hatch boundary path's OUTERMOST flag — bit 4 of the same word, in both formats. */
export const HATCH_PATH_OUTERMOST = 16;

/**
 * The island bits of each loop's boundary-path flag, as the reference application sets
 * them: EXTERNAL at depth 0, OUTERMOST at depth 1, neither deeper — {@link loopDepths}
 * turned into the word a reader applies group 75 / §20.4.75's style with.
 *
 * ⛔⛔ **ONE definition for both writers.** A reader that applies the island
 * style by flag (ezdxf's `rendering_paths` does, in as many words) draws
 * `ignore` from the EXTERNAL paths alone and `outer` from the EXTERNAL and
 * OUTERMOST ones. Flag every path EXTERNAL — as the DWG writer did until
 * 2026-09-23 — and both styles read as `normal`; flag by list position — as
 * the DXF writer did — and a hatch listing its islands first comes out inside
 * out. The DXF writer adds its polyline bit (2) to this, the DWG writer's
 * segment paths nothing.
 *
 * ⚠ Measured, not assumed, in BOTH formats: the DXF corpus's 77 EXTERNAL and
 * 32 OUTERMOST paths (`6200-004`), and all 185 HATCHes of the 21-drawing DWG
 * corpus — 184 EXTERNAL paths (flag 1, 7 or 23) at depth 0 and 39 OUTERMOST
 * ones (flag 16, exactly) at depth 1, no exception, and no path deeper.
 */
export function boundaryPathFlags(loops: readonly Loop[]): number[] {
  return loopDepths(loops).map((d) => (d === 0 ? HATCH_PATH_EXTERNAL : d === 1 ? HATCH_PATH_OUTERMOST : 0));
}

/**
 * The loops whose EVEN-ODD union is exactly the region a hatch covers under its
 * island mode (spec.md §7.6) — the one definition the fill, the pattern, the
 * zoomed-out wash and the plot all read.
 *
 * - `normal` — every loop: hatched, blank, hatched again, outermost inward.
 * - `outer` — the boundaries and the islands directly inside them (depth ≤ 1):
 *   everything from the first island inward is blank, whatever is nested there.
 * - `ignore` — the boundaries alone (depth 0): straight through every island.
 *
 * ⛔⛔ **Before this, a SOLID fill ignored the mode entirely** — `hatchRenderer`
 * and the plot filled every loop even-odd, which is `normal` — while the
 * pattern honoured it and both writers wrote it. So a solid `ignore` hatch with
 * an island drew a hole here and went into a DWG or DXF as `ignore`. The file
 * was faithful to the drawing and the screen was not.
 */
export function islandLoops(loops: readonly Loop[], mode: IslandMode): Loop[] {
  if (mode === "normal" || loops.length < 2) return [...loops];
  const deepest = mode === "outer" ? 1 : 0;
  const depths = loopDepths(loops);
  return loops.filter((_, i) => depths[i] <= deepest);
}

/**
 * The spans of `line` inside `region` — loops read EVEN-ODD, as
 * {@link islandLoops} returns them. Every crossing flips the state.
 *
 * ⚠ The hot path: a renderer computes `islandLoops` once per hatch and calls
 * this per pattern line, rather than `clipLine`, which nests the loops again on
 * every call.
 */
export function clipToRegion(line: GeneratedLine, region: readonly Loop[]): Span[] {
  const all: number[] = [];
  for (const loop of region) all.push(...crossings(line, loop));
  all.sort((a, b) => a - b);
  const spans: Span[] = [];
  for (let i = 0; i + 1 < all.length; i += 2) {
    // A zero-length span is a tangential touch, not a region to draw.
    if (all[i + 1] - all[i] > EPS) spans.push({ start: all[i], end: all[i + 1] });
  }
  return spans;
}

/**
 * The spans of `line` that the hatch should actually draw, under `mode`.
 *
 * ⚠⚠ **`outer` used to trim each span at the first and last island crossing
 * along the line**, reading `loops[0]` as the boundary. That left the gap
 * BETWEEN two sibling islands unhatched — which is outermost-level area, and
 * the reference application hatches it — and it inverted every hatch whose islands were
 * listed first. Now the one region {@link islandLoops} defines, so the pattern and the
 * solid fill cannot disagree about where the hatch is.
 */
export function clipLine(line: GeneratedLine, loops: readonly Loop[], mode: IslandMode): Span[] {
  if (!loops.length) return [];
  return clipToRegion(line, islandLoops(loops, mode));
}

/**
 * Split a span into dashes, if the pattern line has a dash array.
 *
 * The pattern repeats from the LINE's own origin rather than from the span, so a
 * dashed hatch stays in phase across an island — restarting per span makes the
 * dashes visibly jump either side of a hole.
 */
export function applyDashes(span: Span, dashes: readonly number[]): Span[] {
  if (!dashes.length) return [span];
  const period = dashes.reduce((sum, d) => sum + Math.abs(d), 0);
  if (!(period > EPS)) return [span];

  const out: Span[] = [];
  // Start at the pattern repetition just before the span, so phase is preserved.
  let t = Math.floor(span.start / period) * period;
  // A hard cap: a dash array whose period is tiny relative to the span would
  // otherwise generate segments until the browser dies.
  let guard = 0;
  while (t < span.end && guard++ < 10000) {
    for (const d of dashes) {
      const len = Math.abs(d);
      if (d > 0 || len === 0) {
        // A zero-length dash is a DOT: give it a hairline so a round cap can
        // paint it, the same rule the DOT linetype follows.
        const drawn = len === 0 ? Math.min(period / 100, 1e-3) : len;
        const start = Math.max(t, span.start);
        const end = Math.min(t + drawn, span.end);
        if (end - start > 0) out.push({ start, end });
      }
      t += len === 0 ? Math.min(period / 100, 1e-3) : len;
      if (t >= span.end) break;
    }
  }
  return out;
}

/** Turn a span into its two world-space endpoints. */
export function spanPoints(line: GeneratedLine, span: Span): [Point, Point] {
  return [
    { x: line.from.x + line.dir.x * span.start, y: line.from.y + line.dir.y * span.start },
    { x: line.from.x + line.dir.x * span.end, y: line.from.y + line.dir.y * span.end },
  ];
}

/** Is `p` inside the loop? Even-odd, for the same reason the clipper uses it. */
export function pointInLoop(p: Point, loop: Loop): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i];
    const b = loop[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}
