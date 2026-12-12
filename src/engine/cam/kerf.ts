import type { Point } from "../geometry/vec";
import type { PolyVertex } from "../scene/entity";
import { exactLoopArea } from "../scene/regionArea";

/**
 * CAM slice S6 — KERF COMPENSATION (`docs/internal/CAM_SCOPE.md` §3). The beam is round and
 * has a width; a laser that runs its centre along the drawn line cuts a part
 * half a kerf too small all round, and every hole half a kerf too large. This
 * module moves each closed outline half a kerf AWAY FROM THE MATERIAL, so the
 * part that falls out measures what was drawn.
 *
 * ## One side for parts and holes alike
 *
 * After S2 normalises, a part runs anticlockwise (material on its LEFT) and a
 * hole clockwise (material on its left too — the hole's own inside is on the
 * right). So "outward for a part, inward for a hole" is one rule: **offset to the
 * RIGHT of travel**. `offsetLoop` does only that, and a caller that hands it a
 * loop the wrong way round gets the wrong side — which is why S2's direction step
 * must come first.
 *
 * ## The algorithm — a raw offset, split, filtered by DISTANCE, and re-stitched
 *
 * Offsetting each span is the easy part; what makes a kerf honest is what
 * happens where the offset spans run into each other. The method is the one in
 * Liu et al., *An offset algorithm for polyline curves* (2007):
 *
 * 1. **Raw offset.** Every span moved by `d`: a line to a parallel line, an arc
 *    to a CONCENTRIC arc (so arcs stay arcs, and a circle stays a circle). At
 *    every vertex where the direction turns, a JOIN ARC of radius `d` about the
 *    vertex. On the outside of a turn that arc is the ROUND CORNER a round beam
 *    really cuts; on the inside it doubles back into a small loop — deliberately,
 *    because step 3 removes it and the raw offset stays one closed chain.
 * 2. **Split** every raw piece where it meets any other raw piece, the ORIGINAL
 *    outline, or the offset to the other side. Between two splits a piece is
 *    either all valid or all invalid.
 * 3. **Keep a piece only if its midpoint is at least `d` from the original
 *    outline.** That is the definition of the offset, not a heuristic about
 *    loops: a point of the true offset is exactly `d` from the drawing, and a
 *    piece that has come closer than `d` to some OTHER part of it — a fish-tail
 *    at an inside corner, the far wall of a narrow slot, a whole hole smaller
 *    than the beam — would put the beam into material.
 * 4. **Stitch** the kept pieces end to end into closed loops.
 *
 * The result can be several loops or none. That is the truth about the shape,
 * and `kerfLoop` decides what a cut file may do with it.
 *
 * ## Tolerances, and their unit
 *
 * All in DRAWING units and proportional to the loop's own size plus the offset
 * — `scale` below — so a part in millimetres and the same part in metres give
 * the same answer (CAM_SCOPE §1's rule for S1 and S3, kept here).
 */

type Line = { readonly kind: "line"; readonly a: Point; readonly b: Point };
/** An arc from `a0`, sweeping `sweep` radians — positive anticlockwise. */
type Arc = {
  readonly kind: "arc";
  readonly a: Point;
  readonly b: Point;
  readonly c: Point;
  readonly r: number;
  readonly a0: number;
  readonly sweep: number;
};
type Curve = Line | Arc;

/** Where a raw piece came from: the offset of span `seg`, or the join at vertex `vertex`. */
type Source = { readonly seg: number } | { readonly vertex: number };

interface Piece {
  readonly curve: Curve;
  readonly src: Source;
}

/** A stretch of a raw piece, between two splits. */
interface Slice {
  readonly curve: Curve;
  readonly piece: number;
  readonly t0: number;
  readonly t1: number;
  readonly length: number;
  /** Its place in the raw chain's order of slices. */
  readonly index: number;
  /** The nodes it runs between — see step 2. */
  readonly from: number;
  readonly to: number;
  valid: boolean;
  used: boolean;
}

/** One loop of an offset, as vertices, with which drawn spans it came from. */
export interface OffsetLoop {
  readonly vertices: PolyVertex[];
  /** The indices (into the drawn loop's non-degenerate spans) this loop offsets. */
  readonly spans: ReadonlySet<number>;
}

export interface OffsetResult {
  readonly loops: readonly OffsetLoop[];
  /**
   * True when a kept piece could not be stitched to another — the method failed
   * on this input rather than the shape being impossible. A caller must REFUSE,
   * never write the fragments.
   */
  readonly broken: boolean;
  /** The drawn loop's spans, zero-length ones dropped — what `spans` indexes. */
  readonly segments: readonly Curve[];
}

/* ─────────────────────────────────────────────────────────────── curves */

const TAU = Math.PI * 2;
const norm = (a: number): number => {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
};
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const polar = (c: Point, r: number, ang: number): Point => ({ x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) });

function arcOf(c: Point, r: number, a0: number, sweep: number): Arc {
  return { kind: "arc", a: polar(c, r, a0), b: polar(c, r, a0 + sweep), c, r, a0, sweep };
}

/** One span of a bulge loop, from `a` to `b`. */
function spanOf(a: Point, b: Point, bulge: number): Curve {
  const theta = 4 * Math.atan(bulge);
  const chord = dist(a, b);
  if (!bulge || !(Math.abs(Math.sin(theta / 2)) > 0) || chord === 0) return { kind: "line", a, b };
  const ux = (b.x - a.x) / chord;
  const uy = (b.y - a.y) / chord;
  // The centre sits off the chord's midpoint, to the LEFT for an anticlockwise
  // arc under a half turn — the signed cotangent carries both cases.
  const h = chord / 2 / Math.tan(theta / 2);
  const c = { x: (a.x + b.x) / 2 - uy * h, y: (a.y + b.y) / 2 + ux * h };
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)));
  // ⚠ The ends are the DRAWN ends, not recomputed from the centre: a vertex the
  // drafter placed stays exactly where it was.
  return { kind: "arc", a, b, c, r, a0: Math.atan2(a.y - c.y, a.x - c.x), sweep: theta };
}

const lengthOf = (k: Curve): number => (k.kind === "line" ? dist(k.a, k.b) : k.r * Math.abs(k.sweep));

function pointAt(k: Curve, t: number): Point {
  if (k.kind === "line") return { x: k.a.x + (k.b.x - k.a.x) * t, y: k.a.y + (k.b.y - k.a.y) * t };
  if (t === 0) return k.a;
  if (t === 1) return k.b;
  return polar(k.c, k.r, k.a0 + k.sweep * t);
}

/** Unit tangent along travel. */
function tangentAt(k: Curve, t: number): Point {
  if (k.kind === "line") {
    const l = dist(k.a, k.b);
    return { x: (k.b.x - k.a.x) / l, y: (k.b.y - k.a.y) / l };
  }
  const ang = k.a0 + k.sweep * t;
  const s = Math.sign(k.sweep);
  return { x: -Math.sin(ang) * s, y: Math.cos(ang) * s };
}

/** The part of a curve between two of its parameters. */
function part(k: Curve, t0: number, t1: number): Curve {
  if (k.kind === "line") return { kind: "line", a: pointAt(k, t0), b: pointAt(k, t1) };
  return { ...arcOf(k.c, k.r, k.a0 + k.sweep * t0, k.sweep * (t1 - t0)), a: pointAt(k, t0), b: pointAt(k, t1) };
}

/** Where on an arc a point on its circle falls, as a parameter — `null` off the sweep. */
function arcParam(k: Arc, p: Point, slack: number): number | null {
  const ang = Math.atan2(p.y - k.c.y, p.x - k.c.x);
  const span = Math.abs(k.sweep);
  let rel = k.sweep > 0 ? norm(ang - k.a0) : norm(k.a0 - ang);
  const tolAng = slack / k.r;
  if (rel > TAU - tolAng) rel -= TAU; // just before the start
  if (rel < -tolAng || rel > span + tolAng) return null;
  return Math.min(1, Math.max(0, rel / span));
}

function lineParam(k: Line, p: Point, slack: number): number | null {
  const l2 = (k.b.x - k.a.x) ** 2 + (k.b.y - k.a.y) ** 2;
  const t = dot(sub(p, k.a), sub(k.b, k.a)) / l2;
  const l = Math.sqrt(l2);
  if (t * l < -slack || (t - 1) * l > slack) return null;
  return Math.min(1, Math.max(0, t));
}

const paramOf = (k: Curve, p: Point, slack: number): number | null =>
  k.kind === "line" ? lineParam(k, p, slack) : arcParam(k, p, slack);

/** Shortest distance from `p` to a curve. */
function distanceTo(k: Curve, p: Point): number {
  if (k.kind === "line") {
    const ab = sub(k.b, k.a);
    const l2 = dot(ab, ab);
    const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, k.a), ab) / l2)) : 0;
    return dist(p, { x: k.a.x + ab.x * t, y: k.a.y + ab.y * t });
  }
  if (arcParam(k, p, 0) !== null) return Math.abs(dist(p, k.c) - k.r);
  return Math.min(dist(p, k.a), dist(p, k.b));
}

/**
 * Where two curves meet — points only. Tangency within `eps` counts as one
 * meeting, and curves running along each other give the ends of the shared run,
 * which is all a split needs.
 */
function meet(p: Curve, q: Curve, eps: number): Point[] {
  const out: Point[] = [];
  const onBoth = (x: Point): void => {
    if (paramOf(p, x, eps) !== null && paramOf(q, x, eps) !== null) out.push(x);
  };
  if (p.kind === "line" && q.kind === "line") {
    const r = sub(p.b, p.a);
    const s = sub(q.b, q.a);
    const den = cross(r, s);
    const lr = Math.hypot(r.x, r.y);
    const ls = Math.hypot(s.x, s.y);
    if (Math.abs(den) > 1e-12 * lr * ls) {
      const t = cross(sub(q.a, p.a), s) / den;
      onBoth({ x: p.a.x + r.x * t, y: p.a.y + r.y * t });
    } else if (Math.abs(cross(sub(q.a, p.a), r)) / lr <= eps) {
      // Collinear: the ends of each that lie on the other.
      for (const x of [p.a, p.b, q.a, q.b]) onBoth(x);
    }
    return out;
  }
  if (p.kind === "arc" && q.kind === "arc") {
    const dc = dist(p.c, q.c);
    if (dc <= eps) {
      if (Math.abs(p.r - q.r) <= eps) for (const x of [p.a, p.b, q.a, q.b]) onBoth(x);
      return out;
    }
    if (dc > p.r + q.r + eps || dc < Math.abs(p.r - q.r) - eps) return out;
    const a = (dc * dc + p.r * p.r - q.r * q.r) / (2 * dc);
    const h2 = p.r * p.r - a * a;
    const ux = (q.c.x - p.c.x) / dc;
    const uy = (q.c.y - p.c.y) / dc;
    const m = { x: p.c.x + ux * a, y: p.c.y + uy * a };
    const h = h2 > 0 ? Math.sqrt(h2) : 0;
    if (h <= eps) onBoth(m);
    else {
      onBoth({ x: m.x - uy * h, y: m.y + ux * h });
      onBoth({ x: m.x + uy * h, y: m.y - ux * h });
    }
    return out;
  }
  const ln = (p.kind === "line" ? p : q) as Line;
  const ar = (p.kind === "arc" ? p : q) as Arc;
  const d = sub(ln.b, ln.a);
  const l = Math.hypot(d.x, d.y);
  const u = { x: d.x / l, y: d.y / l };
  const along = dot(sub(ar.c, ln.a), u);
  const foot = { x: ln.a.x + u.x * along, y: ln.a.y + u.y * along };
  const off = dist(foot, ar.c);
  if (off > ar.r + eps) return out;
  const w = ar.r * ar.r - off * off;
  const half = w > 0 ? Math.sqrt(w) : 0;
  if (half <= eps) onBoth(foot);
  else {
    onBoth({ x: foot.x - u.x * half, y: foot.y - u.y * half });
    onBoth({ x: foot.x + u.x * half, y: foot.y + u.y * half });
  }
  return out;
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** A box round a curve — for an arc, its whole circle, which is loose but never wrong. */
function boxOf(k: Curve, pad: number): Box {
  if (k.kind === "arc") {
    return { minX: k.c.x - k.r - pad, minY: k.c.y - k.r - pad, maxX: k.c.x + k.r + pad, maxY: k.c.y + k.r + pad };
  }
  return {
    minX: Math.min(k.a.x, k.b.x) - pad,
    minY: Math.min(k.a.y, k.b.y) - pad,
    maxX: Math.max(k.a.x, k.b.x) + pad,
    maxY: Math.max(k.a.y, k.b.y) + pad,
  };
}

/* ─────────────────────────────────────────────────────────── the offset */

/** A closed bulge loop as its spans, zero-length ones dropped. */
function spansOf(loop: readonly PolyVertex[], eps: number): Curve[] {
  const out: Curve[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    if (dist(a, b) <= eps) continue;
    out.push(spanOf({ x: a.x, y: a.y }, { x: b.x, y: b.y }, a.bulge ?? 0));
  }
  return out;
}

/** The signed turn from one span into the next, in (−π, π] — positive anticlockwise. */
function turnAt(prev: Curve, next: Curve): number {
  const t1 = tangentAt(prev, 1);
  const t2 = tangentAt(next, 0);
  return Math.atan2(cross(t1, t2), dot(t1, t2));
}

/**
 * The raw offset — step 1 of the header — by `d`: positive to the RIGHT of
 * travel, negative to the left.
 *
 * ⚠ An arc offset toward its centre by MORE than its radius passes through the
 * centre and comes out the other side, still concentric and still turning the
 * same way. It is kept, not dropped: it is the true raw offset there, entirely
 * invalid, and step 3 removes it by the same rule as everything else. Exactly
 * its radius, it is a point, and the joins either side already meet there.
 */
function rawOffset(segs: readonly Curve[], d: number, eps: number): Piece[] {
  const out: Piece[] = [];
  const n = segs.length;
  for (let i = 0; i < n; i++) {
    const k = segs[i];
    if (k.kind === "line") {
      const t = tangentAt(k, 0);
      const nx = t.y * d;
      const ny = -t.x * d;
      out.push({ curve: { kind: "line", a: { x: k.a.x + nx, y: k.a.y + ny }, b: { x: k.b.x + nx, y: k.b.y + ny } }, src: { seg: i } });
    } else {
      // Travelling anticlockwise the right-hand side is AWAY from the centre.
      const r = k.r + d * Math.sign(k.sweep);
      if (Math.abs(r) > eps) {
        out.push({ curve: r > 0 ? arcOf(k.c, r, k.a0, k.sweep) : arcOf(k.c, -r, k.a0 + Math.PI, k.sweep), src: { seg: i } });
      }
    }
    const next = segs[(i + 1) % n];
    const turn = turnAt(k, next);
    if (Math.abs(turn) <= 1e-12) continue;
    // From the right-hand normal at the end of this span, turning WITH the path.
    const t1 = tangentAt(k, 1);
    const from = Math.atan2(-t1.x * Math.sign(d), t1.y * Math.sign(d));
    out.push({ curve: arcOf(next.a, Math.abs(d), from, turn), src: { vertex: (i + 1) % n } });
  }
  return out;
}

/**
 * Offset a closed bulge loop by `d` to the RIGHT of travel, with every point of
 * the result exactly `d` from the loop. See the header for the four steps.
 *
 * ⚠ Pure geometry: it says what the offset IS — possibly several loops, possibly
 * none. Whether that may be cut is `kerfLoop`'s question.
 */
export function offsetLoop(loop: readonly PolyVertex[], d: number): OffsetResult {
  const scale = loopScale(loop) + Math.abs(d);
  const eps = scale * 1e-10;
  // Ends found by two different intersection computations agree to about the
  // square root of a double's precision where the curves are nearly tangent.
  const joinTol = scale * 1e-7;
  const segs = spansOf(loop, eps);
  if (!segs.length || !(d > 0)) return { loops: [], broken: false, segments: segs };

  const raw = rawOffset(segs, d, eps);
  const dual = rawOffset(segs, -d, eps).map((p) => p.curve);
  const m = raw.length;

  // ── 2. Split: against every other raw piece, the dual offset, and the drawing. ──
  //
  // ⚠⚠ **Every split point is a NODE, and slices are stitched by node, not by
  // position.** Where two curves are nearly tangent their meeting point is known
  // only to about the square root of a double's precision, so two slices that
  // share it can end a visible distance apart — and matching ends by distance
  // then either misses the join or takes a neighbour's. A crossing is ONE node on
  // both curves it splits, so the join is exact whatever the rounding.
  const parent: number[] = [];
  const node = (): number => parent.push(parent.length) - 1;
  const root = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const union = (a: number, b: number): void => {
    parent[root(a)] = root(b);
  };
  // Raw piece i starts at joint i and ends at joint i + 1: the chain is closed.
  const joints = raw.map(() => node());
  const cuts: { t: number; node: number }[][] = raw.map((_, i) => [
    { t: 0, node: joints[i] },
    { t: 1, node: joints[(i + 1) % m] },
  ]);
  const boxes = raw.map((p) => boxOf(p.curve, joinTol));
  const others = [...dual, ...segs];
  const otherBoxes = others.map((k) => boxOf(k, joinTol));
  const overlaps = (a: Box, b: Box): boolean =>
    a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
  const addCut = (i: number, p: Point, at: number): void => {
    const t = paramOf(raw[i].curve, p, joinTol);
    if (t !== null) cuts[i].push({ t, node: at });
  };
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      if (!overlaps(boxes[i], boxes[j])) continue;
      // Neighbours meet at their shared end BY CONSTRUCTION, and tangentially —
      // which is exactly where an intersection is least precise. That meeting is
      // already a node, and is not a crossing.
      const shared: Point[] = [];
      if (j === i + 1) shared.push(raw[i].curve.b);
      if (i === 0 && j === m - 1) shared.push(raw[0].curve.a);
      for (const x of meet(raw[i].curve, raw[j].curve, eps)) {
        if (shared.some((s) => dist(x, s) <= joinTol)) continue;
        const at = node();
        addCut(i, x, at);
        addCut(j, x, at);
      }
    }
    for (let j = 0; j < others.length; j++) {
      if (!overlaps(boxes[i], otherBoxes[j])) continue;
      for (const x of meet(raw[i].curve, others[j], eps)) addCut(i, x, node());
    }
  }

  // ── 3. Slice, and keep what is at least `d` from the drawing. ──
  interface Span {
    readonly t0: number;
    readonly t1: number;
    readonly from: number;
    readonly to: number;
  }
  const spansOfPiece: Span[][] = [];
  for (let i = 0; i < m; i++) {
    const len = lengthOf(raw[i].curve);
    const ts = [...cuts[i]].sort((a, b) => a.t - b.t);
    // Cuts closer than `eps` along the piece are one point: their nodes merge,
    // which is also how a crossing AT a joint becomes that joint.
    const kept: { t: number; node: number }[] = [];
    for (const c of ts) {
      const last = kept[kept.length - 1];
      if (last && (c.t - last.t) * len <= eps) {
        union(c.node, last.node);
        if (c.t === 1) last.t = 1;
      } else kept.push({ ...c });
    }
    kept[0].t = 0;
    kept[kept.length - 1].t = 1;
    const list: Span[] = [];
    for (let s = 0; s + 1 < kept.length; s++) {
      list.push({ t0: kept[s].t, t1: kept[s + 1].t, from: kept[s].node, to: kept[s + 1].node });
    }
    spansOfPiece.push(list);
  }
  const slack = eps * 10;
  const slices: Slice[] = [];
  for (let i = 0; i < m; i++) {
    const k = raw[i].curve;
    for (const sp of spansOfPiece[i]) {
      const curve = part(k, sp.t0, sp.t1);
      const midPoint = pointAt(curve, 0.5);
      let nearest = Infinity;
      for (const g of segs) nearest = Math.min(nearest, distanceTo(g, midPoint));
      slices.push({
        curve,
        piece: i,
        t0: sp.t0,
        t1: sp.t1,
        length: lengthOf(curve),
        index: slices.length,
        from: sp.from,
        to: sp.to,
        // ⚠ A valid piece is AT `d`, so the test has a little slack — of the
        // loop's own scale — or rounding would throw half of every offset away.
        valid: nearest >= d - slack,
        used: false,
      });
    }
  }

  // ── 4. Stitch, node to node. ──
  const valid = slices.filter((s) => s.valid);
  const leaving = new Map<number, Slice[]>();
  for (const s of valid) {
    const k = root(s.from);
    const list = leaving.get(k) ?? [];
    list.push(s);
    leaving.set(k, list);
  }
  const loops: OffsetLoop[] = [];
  let broken = false;
  for (const start of valid) {
    if (start.used) continue;
    start.used = true;
    const chain: Slice[] = [start];
    let cur = start;
    for (;;) {
      const at = root(cur.to);
      if (at === root(start.from)) break;
      // The natural successor first — the next slice of the same raw chain.
      const natural = slices[(cur.index + 1) % slices.length];
      let next: Slice | null =
        natural.valid && !natural.used && root(natural.from) === at ? natural : null;
      next ??= (leaving.get(at) ?? []).find((s) => !s.used) ?? null;
      if (!next) {
        broken = true;
        break;
      }
      next.used = true;
      chain.push(next);
      cur = next;
    }
    if (broken) break;
    const vertices = toVertices(chain, raw);
    if (vertices.length >= 2 && Math.abs(exactLoopArea(vertices)) > eps * scale) {
      const spans = new Set<number>();
      for (const s of chain) {
        const src = raw[s.piece].src;
        if ("seg" in src && s.length > eps) spans.add(src.seg);
      }
      loops.push({ vertices, spans });
    }
  }
  return { loops, broken, segments: segs };
}

/**
 * A stitched chain of slices as bulge vertices — slices of ONE raw piece that
 * follow each other merged back into one span, so a straight edge is one line
 * and a corner one arc however many times the pieces around it were split.
 */
function toVertices(chain: readonly Slice[], raw: readonly Piece[]): PolyVertex[] {
  // Start where a run begins, so no run is cut in two by the loop's seam.
  // Consecutive slices of one piece share their parameter exactly: both came from
  // the same entry in its sorted list of cuts.
  const continues = (a: Slice, b: Slice): boolean => a.piece === b.piece && a.t1 === b.t0;
  let startAt = 0;
  for (let i = 0; i < chain.length; i++) {
    const prev = chain[(i - 1 + chain.length) % chain.length];
    if (!continues(prev, chain[i])) {
      startAt = i;
      break;
    }
  }
  const ordered = [...chain.slice(startAt), ...chain.slice(0, startAt)];
  const out: PolyVertex[] = [];
  let i = 0;
  while (i < ordered.length) {
    let j = i;
    while (j + 1 < ordered.length && continues(ordered[j], ordered[j + 1])) j++;
    const k = raw[ordered[i].piece].curve;
    const merged = part(k, ordered[i].t0, ordered[j].t1);
    const bulge = merged.kind === "arc" ? Math.tan(merged.sweep / 4) : 0;
    out.push({ x: merged.a.x, y: merged.a.y, bulge });
    i = j + 1;
  }
  return out;
}

/** The loop's bounding diagonal — what its tolerances are proportional to. */
function loopScale(loop: readonly PolyVertex[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const v of loop) {
    minX = Math.min(minX, v.x);
    minY = Math.min(minY, v.y);
    maxX = Math.max(maxX, v.x);
    maxY = Math.max(maxY, v.y);
  }
  // Coordinates, not only the size: a part a millimetre across a kilometre from
  // the origin still carries the rounding of its coordinates.
  const reach = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY));
  return Math.hypot(maxX - minX, maxY - minY) + reach * 1e-6;
}

/* ─────────────────────────────────────────────────────────── the kerf rule */

/** A feature the beam cannot pass, and how narrow it is. */
export interface NarrowFeature {
  /** Measured: twice the largest offset at which the loop still cuts whole. */
  readonly width: number;
  /** A point on the DRAWN outline, in the feature. */
  readonly at: Point;
}

export type KerfOutcome =
  | { readonly ok: true; readonly vertices: PolyVertex[] }
  | { readonly ok: false; readonly narrow: NarrowFeature };

interface Verdict {
  readonly whole: boolean;
  /** Per drawn span: does the beam touch it anywhere? */
  readonly cut: readonly boolean[];
  readonly broken: boolean;
  /** A span in the run that failed rule 3, when that is what failed. */
  readonly run: number | null;
}

/**
 * Does this offset cut the loop WHOLE? — the narrow-feature rule.
 *
 * ⚠⚠ **THE RULE.** An offset loop is accepted only when:
 *
 * 1. it is exactly ONE loop, running the same way as the drawn one — none means
 *    the beam is wider than the whole hole; two means it pinched a neck, or
 *    closed the mouth of a C and left its inside as a separate cut;
 * 2. the stitching did not break; and
 * 3. **no run of drawn spans the beam never touches turns through a half turn
 *    or more toward the beam's side.** A run that turns less is a CORNER — a
 *    sharp one, a small chamfer, a fillet smaller than half the kerf — and the
 *    beam's own radius takes it, as it takes every inside corner on any laser. A
 *    run that turns a half turn is a slot or notch: in one side and out of the
 *    other, and a beam wider than it never gets in.
 *
 * ⚠ Stated limit: a TAPERED notch — sides converging — turns LESS than a half
 * turn, so it is read as a corner and its tip is left uncut up to where the beam
 * fits, exactly as a sharp V is. The rule's cut is between parallel-or-wider
 * features and corners, and a notch that narrows to a point is geometrically a
 * corner.
 */
function judge(result: OffsetResult, drawnArea: number): Verdict {
  const segs = result.segments;
  const cut = segs.map(() => false);
  for (const l of result.loops) for (const i of l.spans) cut[i] = true;
  const refuse = (run: number | null = null): Verdict => ({ whole: false, cut, broken: result.broken, run });
  if (result.broken || result.loops.length !== 1) return refuse();
  if (Math.sign(exactLoopArea(result.loops[0].vertices)) !== Math.sign(drawnArea)) return refuse();
  const n = segs.length;
  const firstCut = cut.indexOf(true);
  if (firstCut < 0) return refuse();
  // Each maximal run of untouched spans, walking round from a touched one.
  let turned = 0; // toward the beam's side (right-handed), radians
  let members: number[] = [];
  for (let s = 1; s <= n; s++) {
    const i = (firstCut + s) % n;
    if (cut[i]) {
      turned = 0;
      members = [];
      continue;
    }
    const k = segs[i];
    // The turn INTO this span counts only between two untouched spans.
    if (members.length) turned -= turnAt(segs[(i - 1 + n) % n], k);
    if (k.kind === "arc") turned -= k.sweep;
    members.push(i);
    if (turned >= Math.PI - 1e-9) {
      // Walk on to the run's end, so the span named is its MIDDLE — the bottom
      // of a slot rather than the wall it was entered by.
      for (let t = s + 1; t <= n && !cut[(firstCut + t) % n]; t++) members.push((firstCut + t) % n);
      return refuse(members[Math.floor(members.length / 2)]);
    }
  }
  return { whole: true, cut, broken: false, run: null };
}

/**
 * Offset a closed, NORMALISED loop by `half` — half the kerf — away from its
 * material, or say where and how narrow the feature is that the beam cannot cut.
 *
 * ⚠⚠ **THE NUMBER IS MEASURED, not inferred from a feature type.** When the
 * offset at `half` fails the rule, the offset is bisected between 0 (which always
 * cuts whole) and `half` to find where it first fails, and the width reported is
 * twice that. For a slot of parallel sides that is the slot's width; for a round
 * hole, its diameter; for the mouth of a C, the gap across it — the one number a
 * drafter can compare with the kerf, found by the same rule that refused.
 *
 * ⚠ A feature measured at the kerf ITSELF, to within `WIDTH_SLACK` of it, and
 * whose offset is one clean loop, is cut: the beam fits, exactly. Refusing "0.3
 * wide, narrower than 0.3" would be a rounding presented as a finding.
 */
export function kerfLoop(loop: readonly PolyVertex[], half: number): KerfOutcome {
  if (!(half > 0)) return { ok: true, vertices: [...loop] };
  const area = exactLoopArea(loop);
  const atHalf = offsetLoop(loop, half);
  const first = judge(atHalf, area);
  if (first.whole) return { ok: true, vertices: atHalf.loops[0].vertices };

  let lo = 0;
  let hi = half;
  let loVerdict: Verdict | null = null;
  let hiVerdict = first;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (!(mid > lo && mid < hi)) break;
    const v = judge(offsetLoop(loop, mid), area);
    if (v.whole) {
      lo = mid;
      loVerdict = v;
    } else {
      hi = mid;
      hiVerdict = v;
    }
  }
  const width = lo + hi;
  if (2 * half - width <= WIDTH_SLACK * 2 * half && atHalf.loops.length === 1 && !atHalf.broken) {
    return { ok: true, vertices: atHalf.loops[0].vertices };
  }
  return { ok: false, narrow: { width, at: whereNarrow(loop, atHalf.segments, first, loVerdict, hiVerdict) } };
}

/**
 * A point on the drawn outline in the feature that failed — for the refusal to
 * name. In order of how directly it says so: the run rule 3 found at the kerf
 * itself; the first span the beam reached just below the measured width and lost
 * just above it (the feature that closed first); any span it never reaches.
 */
function whereNarrow(
  loop: readonly PolyVertex[],
  segs: readonly Curve[],
  first: Verdict,
  lo: Verdict | null,
  hi: Verdict,
): Point {
  let pick = first.run ?? hi.run ?? -1;
  if (pick < 0 && lo && !hi.broken) pick = segs.findIndex((_, i) => lo.cut[i] && !hi.cut[i]);
  if (pick < 0 && !first.broken) pick = first.cut.findIndex((c) => !c);
  if (pick < 0) return { x: loop[0].x, y: loop[0].y };
  return pointAt(segs[pick], 0.5);
}

/**
 * How close to the kerf a measured width may be and still be cut — a fraction of
 * the kerf, so it has the drawing's unit.
 */
export const WIDTH_SLACK = 1e-6;
