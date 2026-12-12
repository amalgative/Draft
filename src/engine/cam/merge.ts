import type { Point } from "../geometry/vec";

/**
 * CAM slice S4 — DUPLICATE AND OVERLAP REMOVAL inside the export
 * (`docs/internal/CAM_SCOPE.md` §3). A line drawn twice is cut twice: the beam burns the same
 * kerf again, widening it and scorching the edge. S1 already FINDS these
 * (`overlaps`); this removes them, so each line on the sheet is cut once, and
 * says where each removal was.
 *
 * ## What is merged, and what wins
 *
 * The linework comes in as RUNS — a closed outline (a ring) or an open chain of
 * spans — in the drafter's selection order. A span lying along another within
 * `near` has that stretch REMOVED; what is left of it stays, cut to the other's
 * end so the two still meet exactly.
 *
 * - **Open yields to closed.** A line drawn over a rectangle's edge is removed,
 *   not the rectangle's edge: the closed outline stays closed, so its direction,
 *   nesting and kerf are still its own.
 * - **Between two open runs, the later yields.** Selection order is the only
 *   order a drafter can see.
 * - **A closed outline is removed only WHOLE** — when every one of its spans lies
 *   along outlines before it: a duplicate outline, which the laser would cut
 *   twice. ⚠⚠ **Two closed outlines SHARING an edge are NOT merged.** Cutting the
 *   shared edge once would leave one of them an open chain, whose part-or-hole
 *   answer and kerf side no longer exist — so it stays S2's refusal
 *   (`contourOverlap`), with where. Whether to cut common lines is a decision the
 *   owner has not made (CAM_SCOPE §8).
 *
 * ## Exactly what "along" means
 *
 * Two straight spans: both ends of the one within `near` of the other's LINE,
 * and their shared stretch longer than `near`. Two arcs: centres within `near`
 * and radii within `near`, and a shared stretch of arc longer than `near` — in
 * either direction of travel. **Nothing else is merged**: a line along a very
 * flat arc, or two fitted curves that were fitted differently, are left for S1 to
 * report as it does today. A span that only NEARLY runs along another — farther
 * than `near` at either end — is not touched (`merge.test.ts` sets one at 2 ×
 * `near` beside one at ½ × `near`).
 *
 * ⚠ What is left of a span, once shorter than `near`, is removed with the rest:
 * it is a sliver of the same cut, and leaving it would make a spur at the other
 * line's end that S1 reads as a branch.
 */

export interface Seg {
  readonly a: Point;
  readonly b: Point;
  /** A polyline's bulge: 0 straight, tan(sweep / 4) otherwise, in `a → b`. */
  readonly bulge: number;
}

export interface Run {
  readonly closed: boolean;
  readonly segs: readonly Seg[];
}

/** One stretch removed, for the report to name. */
export interface Merge {
  /** The middle of the removed stretch. */
  readonly at: Point;
  /** Its length along the span, in drawing units. */
  readonly length: number;
  /** A whole closed outline lying along others, rather than a stretch of an open run. */
  readonly outline: boolean;
}

export type RunResult =
  /** Untouched. */
  | { readonly kind: "same" }
  /** A duplicate closed outline, removed whole. */
  | { readonly kind: "removed" }
  /** An open run with stretches removed: what is left, as open chains in order. */
  | { readonly kind: "cut"; readonly chains: readonly (readonly Seg[])[] };

/* ─────────────────────────────────────────────────────────── geometry */

interface Shape {
  readonly straight: boolean;
  /** Straight: unit direction and length. */
  readonly ux: number;
  readonly uy: number;
  readonly len: number;
  /** Arc: centre, radius, start angle, signed sweep. */
  readonly c: Point;
  readonly r: number;
  readonly a0: number;
  readonly sweep: number;
}

function shapeOf(s: Seg): Shape {
  const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const ux = len > 0 ? (s.b.x - s.a.x) / len : 0;
  const uy = len > 0 ? (s.b.y - s.a.y) / len : 0;
  if (s.bulge === 0 || len === 0) {
    return { straight: true, ux, uy, len, c: s.a, r: 0, a0: 0, sweep: 0 };
  }
  const sweep = 4 * Math.atan(s.bulge);
  const r = len / (2 * Math.sin(Math.abs(sweep) / 2));
  const apothem = r * Math.cos(Math.abs(sweep) / 2) * Math.sign(sweep);
  const c = { x: (s.a.x + s.b.x) / 2 - uy * apothem, y: (s.a.y + s.b.y) / 2 + ux * apothem };
  return { straight: false, ux, uy, len: r * Math.abs(sweep), c, r, a0: Math.atan2(s.a.y - c.y, s.a.x - c.x), sweep };
}

/** The point `u` along the span, `u` in its own length units from `a`. */
function pointAt(sh: Shape, s: Seg, u: number): Point {
  if (sh.straight) return { x: s.a.x + sh.ux * u, y: s.a.y + sh.uy * u };
  const ang = sh.a0 + Math.sign(sh.sweep) * (u / sh.r);
  return { x: sh.c.x + sh.r * Math.cos(ang), y: sh.c.y + sh.r * Math.sin(ang) };
}

const TAU = 2 * Math.PI;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

/** A covered stretch of the loser, in its length units, with the points its ends take. */
interface Cover {
  readonly lo: number;
  readonly hi: number;
  /** The winner's own end where it ends the cover inside the loser, else null (the loser's own point). */
  readonly loAt: Point | null;
  readonly hiAt: Point | null;
}

/**
 * Where `w` runs along `l`, as stretches of `l`. `l`'s shape is `ls`.
 *
 * ⚠ The ends of a stretch that fall INSIDE the loser take the winner's own END
 * POINT, not the loser's projection of it: what is left of the loser then starts
 * exactly where the winner stops, so S1's chaining (at `meet`, float noise) joins
 * them without a gap to heal.
 */
function coverOf(l: Seg, ls: Shape, w: Seg, ws: Shape, near: number): Cover[] {
  if (ls.straight !== ws.straight) return [];
  if (ls.straight) {
    if (ls.len === 0 || ws.len === 0) return [];
    const off = (p: Point): number => Math.abs((p.x - l.a.x) * ls.uy - (p.y - l.a.y) * ls.ux);
    if (off(w.a) > near || off(w.b) > near) return [];
    const along = (p: Point): number => (p.x - l.a.x) * ls.ux + (p.y - l.a.y) * ls.uy;
    const sa = along(w.a);
    const sb = along(w.b);
    const [s0, p0, s1, p1] = sa <= sb ? [sa, w.a, sb, w.b] : [sb, w.b, sa, w.a];
    const lo = Math.max(0, s0);
    const hi = Math.min(ls.len, s1);
    if (hi - lo <= near) return [];
    return [{ lo, hi, loAt: s0 > 0 ? p0 : null, hiAt: s1 < ls.len ? p1 : null }];
  }
  if (Math.hypot(ls.c.x - ws.c.x, ls.c.y - ws.c.y) > near || Math.abs(ls.r - ws.r) > near) return [];
  // The winner as an anticlockwise angular interval [α, α + β], and its end points.
  const beta = Math.abs(ws.sweep);
  const alpha = ws.sweep > 0 ? ws.a0 : ws.a0 + ws.sweep;
  const ccwStart = ws.sweep > 0 ? w.a : w.b;
  const ccwEnd = ws.sweep > 0 ? w.b : w.a;
  // In the loser's own angle-from-start, in its own direction of travel.
  const S = Math.abs(ls.sweep);
  const [u0, uFrom, uTo] =
    ls.sweep > 0
      ? [wrap(alpha - ls.a0), ccwStart, ccwEnd]
      : [wrap(ls.a0 - alpha - beta), ccwEnd, ccwStart];
  const out: Cover[] = [];
  for (const base of [u0, u0 - TAU]) {
    const a = base;
    const b = base + beta;
    const lo = Math.max(0, a);
    const hi = Math.min(S, b);
    if ((hi - lo) * ls.r <= near) continue;
    out.push({ lo: lo * ls.r, hi: hi * ls.r, loAt: a > 0 ? uFrom : null, hiAt: b < S ? uTo : null });
  }
  return out;
}

/** Box of a span, padded by `pad`. */
function boxOf(s: Seg, sh: Shape, pad: number): [number, number, number, number] {
  let x0 = Math.min(s.a.x, s.b.x);
  let y0 = Math.min(s.a.y, s.b.y);
  let x1 = Math.max(s.a.x, s.b.x);
  let y1 = Math.max(s.a.y, s.b.y);
  if (!sh.straight) {
    // The whole circle's box: loose, and only a broad phase.
    x0 = Math.min(x0, sh.c.x - sh.r);
    y0 = Math.min(y0, sh.c.y - sh.r);
    x1 = Math.max(x1, sh.c.x + sh.r);
    y1 = Math.max(y1, sh.c.y + sh.r);
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

/* ─────────────────────────────────────────────────────────── merging */

/**
 * Remove every stretch of linework lying along linework before it. See the file
 * header for the rules. `results[i]` answers for `runs[i]`.
 */
export function mergeRuns(runs: readonly Run[], near: number): { results: RunResult[]; merges: Merge[] } {
  const results: RunResult[] = runs.map(() => ({ kind: "same" }));
  const merges: Merge[] = [];

  // Every span that has SURVIVED so far, with a broad-phase box.
  interface Kept {
    readonly seg: Seg;
    readonly shape: Shape;
    readonly box: [number, number, number, number];
  }
  const kept: Kept[] = [];
  const keep = (seg: Seg): void => {
    const shape = shapeOf(seg);
    kept.push({ seg, shape, box: boxOf(seg, shape, near) });
  };
  const candidates = (box: [number, number, number, number]): Kept[] =>
    kept.filter((k) => k.box[0] <= box[2] && box[0] <= k.box[2] && k.box[1] <= box[3] && box[1] <= k.box[3]);

  /** The stretches of `seg` covered by what is kept, merged, in its length units. */
  const coveredOf = (seg: Seg, shape: Shape): Cover[] => {
    const covers: Cover[] = [];
    for (const k of candidates(boxOf(seg, shape, near))) covers.push(...coverOf(seg, shape, k.seg, k.shape, near));
    covers.sort((p, q) => p.lo - q.lo);
    const merged: Cover[] = [];
    for (const c of covers) {
      const last = merged[merged.length - 1];
      if (last && c.lo <= last.hi) {
        if (c.hi > last.hi) merged[merged.length - 1] = { ...last, hi: c.hi, hiAt: c.hiAt };
      } else merged.push(c);
    }
    return merged;
  };

  // ── Closed outlines first, in order: removed only whole. ─────────────────
  runs.forEach((run, i) => {
    if (!run.closed) return;
    let length = 0;
    const whole = run.segs.every((seg) => {
      const shape = shapeOf(seg);
      length += shape.len;
      const covered = coveredOf(seg, shape);
      // Covered end to end, less at most `near` at either end.
      return covered.length > 0 && covered[0].lo <= near && covered.some((c) => c.hi >= shape.len - near) &&
        covered.every((c, k) => k === 0 || c.lo - covered[k - 1].hi <= near);
    });
    if (whole && run.segs.length) {
      results[i] = { kind: "removed" };
      merges.push({ at: run.segs[0].a, length, outline: true });
      return;
    }
    for (const seg of run.segs) keep(seg);
  });

  // ── Then open runs, in order: every covered stretch removed. ─────────────
  runs.forEach((run, i) => {
    if (run.closed) return;
    const chains: Seg[][] = [];
    let current: Seg[] = [];
    let touched = false;
    const flush = (): void => {
      if (current.length) chains.push(current);
      current = [];
    };
    for (const seg of run.segs) {
      const shape = shapeOf(seg);
      const covered = coveredOf(seg, shape);
      if (!covered.length) {
        current.push(seg);
        keep(seg);
        continue;
      }
      touched = true;
      // What is left: the gaps between covers, each longer than `near`.
      const left: { lo: number; hi: number; loAt: Point | null; hiAt: Point | null }[] = [];
      let from = 0;
      let fromAt: Point | null = null;
      for (const c of covered) {
        if (c.lo - from > near) left.push({ lo: from, hi: c.lo, loAt: fromAt, hiAt: c.loAt });
        if (c.hi > from) {
          from = c.hi;
          fromAt = c.hiAt;
        }
      }
      if (shape.len - from > near) left.push({ lo: from, hi: shape.len, loAt: fromAt, hiAt: null });

      // The removed stretches, for the report: the complement of `left`.
      let at = 0;
      const removed: [number, number][] = [];
      for (const l of left) {
        if (l.lo > at) removed.push([at, l.lo]);
        at = l.hi;
      }
      if (shape.len > at) removed.push([at, shape.len]);
      for (const [lo, hi] of removed) {
        merges.push({ at: pointAt(shape, seg, (lo + hi) / 2), length: hi - lo, outline: false });
      }

      // A span whose START is removed breaks the chain there.
      if (!left.length || left[0].lo > 0) flush();
      left.forEach((l, k) => {
        if (k > 0) flush();
        const a = l.lo === 0 ? seg.a : (l.loAt ?? pointAt(shape, seg, l.lo));
        const b = l.hi === shape.len ? seg.b : (l.hiAt ?? pointAt(shape, seg, l.hi));
        const bulge = shape.straight ? 0 : Math.tan((Math.sign(shape.sweep) * ((l.hi - l.lo) / shape.r)) / 4);
        const piece = { a, b, bulge };
        current.push(piece);
        // Kept at once: a run that doubles back over ITSELF is cut once too.
        keep(piece);
      });
      // …and one whose END is removed breaks it after.
      if (!left.length || left[left.length - 1].hi < shape.len) flush();
    }
    flush();
    if (touched) results[i] = { kind: "cut", chains };
  });

  return { results, merges };
}
