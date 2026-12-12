import { arcBounds, arcEnd, arcStart, arcSweep, bulgeToArc, circleFrom3Points } from "../geometry/arc";
import { curvesOf, curvesRunTogether, intersectCurves, type Curve } from "../geometry/curveIntersect";
import { ellipseEnd, ellipseStart, isFullEllipse } from "../geometry/ellipse";
import { isWorldNormal } from "../geometry/plane";
import { dist, type Point } from "../geometry/vec";
import type { Bounds } from "../viewport/camera";
import type { BlockLookup } from "../scene/blockGeometry";
import { flattenBlockRef, placedExactly, refMatrix } from "../scene/blockGeometry";
import { compose, IDENTITY, type Mat } from "../geometry/mat";
import { componentContents } from "../scene/component";
import {
  ellipseOf,
  entityBounds,
  flatten,
  makePolyline,
  polylineSegments,
  type ArrayEntity,
  type BlockRefEntity,
  type Entity,
  type EntityId,
  type EntityType,
  type PolyVertex,
} from "../scene/entity";
import { exactLoopArea, toleranceFor } from "../scene/regionArea";
import { loopIsFinite, selfIntersections } from "../scene/regionSelfIntersect";

/**
 * CAM slice S1 — the PROFILE CHECK (`docs/internal/CAM_SCOPE.md` §3). Will this selection cut?
 *
 * **Read-only, and it refuses nothing.** It answers five questions about the
 * linework a drafter means to send to a laser — which paths close, which do not
 * and by how much, what lies on top of what, what crosses, and what was drawn as
 * facets — and a sixth that is the one CAM_SCOPE §4 makes the condition of
 * calling this a check at all: **what it did not look at.**
 *
 * ⚠⚠ **A DATA STRUCTURE FIRST and a report second.** S2 (profile export) and S3
 * (gap healing) run this before they write anything, so the result carries the
 * chains themselves — every piece in traversal order, with its source entity, its
 * direction and its exact bulge — and the command only words it. A check whose
 * only output was echoed prose would have to be run twice by S2: once to be read,
 * once again inside the exporter, and the two would drift.
 *
 * ## The tolerance, and its unit
 *
 * Draft stores unitless drawing units, so an absolute epsilon is a millionth of a
 * millimetre in one drawing and a micron in the next. **Both tolerances here are
 * proportional to the SELECTION's own bounding diagonal**, so the same part drawn
 * in millimetres or in metres gets the same answer:
 *
 * - **`meet`** — two ends are the same point. It is `toleranceFor`, the rule the
 *   region booleans already use: `max(diagonal × 1e-9, largest |coordinate| ×
 *   1e-14)`, the second term being the floor below which doubles at that distance
 *   from the origin cannot tell two points apart. **Deliberately float noise and
 *   nothing more.** Anything wider is a GAP and is named with its size: the
 *   owner's ruling is that gaps are healed in the CAM export within a STATED
 *   tolerance with every bridge reported (S3), so a check that quietly closed a
 *   gap of its own choosing would be an unreported bridge.
 * - **`near`** — two curves run along each other, or cross. `diagonal × 1e-6`,
 *   the relative tolerance AREA already measures at (`MEASURE_RELATIVE_TOLERANCE`).
 *   Coarser than `meet` on purpose: an imported duplicate that differs by a
 *   rounding in the sixth decimal is still a duplicate the laser cuts twice.
 *
 * ## Arcs stay arcs
 *
 * Lines, arcs, circles and polyline spans are carried as EXACT bulged spans —
 * never faceted — and every area and direction is `exactLoopArea`'s closed form.
 * Ellipses and splines cannot be a bulge, so a contour holding one says
 * `exact: false` and its loop holds a tessellation of that piece (at `near`) —
 * the piece itself is still in `pieces` for S2/S5 to fit or write as a curve.
 */

/* ────────────────────────────────────────────────────────────── the result */

/**
 * One span of cut path, in the direction the chain walks it.
 *
 * ⚠ `entityId` is the entity the drafter SELECTED. For a block reference or an
 * array that is the reference, and `leaf` is the transformed geometry inside it
 * that actually draws this span — which is what S2 needs to write it.
 */
export interface ProfilePiece {
  readonly entityId: EntityId;
  readonly leaf: Entity;
  /** Span of `leaf`: a polyline or region segment index, 0/1 for a circle's halves, else 0. */
  readonly span: number;
  readonly start: Point;
  readonly end: Point;
  /**
   * The exact bulge of this span IN TRAVERSAL DIRECTION — 0 for a straight one.
   * `null` for an ellipse or spline piece, which no bulge can describe.
   */
  readonly bulge: number | null;
  /** Walked against `leaf`'s own direction. */
  readonly reversed: boolean;
}

/** Which path a finding is about. */
export interface PathRef {
  readonly kind: "contour" | "open";
  readonly index: number;
}

export interface ProfileContour {
  readonly pieces: readonly ProfilePiece[];
  /**
   * The closed loop in traversal order, closure implicit (`regionArea.ts`'s
   * convention) — ready for `reverseLoop` / `orientedForKernel`. Exact when
   * `exact`; otherwise ellipse/spline pieces are tessellated at `near`.
   */
  readonly loop: readonly PolyVertex[];
  readonly exact: boolean;
  /** Signed, `exactLoopArea`: positive runs anticlockwise. */
  readonly area: number;
  readonly direction: "ccw" | "cw";
  /** How many other contours enclose this one. */
  readonly depth: number;
  /** Even depth is material (a part), odd is a hole in it. */
  readonly role: "part" | "hole";
  /** The innermost contour enclosing this one, or null at depth 0. */
  readonly parent: number | null;
  /**
   * CAM_SCOPE §1's ruling is parts anticlockwise and holes clockwise; this is
   * true when the contour as drawn runs the other way.
   */
  readonly againstConvention: boolean;
  /** Where the loop meets itself (`selfIntersections`). */
  readonly selfCrossings: readonly Point[];
}

/** An end of an open chain. */
export interface ChainEnd {
  readonly at: Point;
  /** `loose` touches nothing; `branch` is a point where three or more ends meet. */
  readonly kind: "loose" | "branch";
  /** The nearest OTHER loose end anywhere in the selection — S3's bridge candidate. */
  readonly nearest: { readonly path: number; readonly end: 0 | 1; readonly at: Point; readonly distance: number } | null;
}

export interface OpenChain {
  readonly pieces: readonly ProfilePiece[];
  readonly start: ChainEnd;
  readonly end: ChainEnd;
  /** The distance between this chain's own two ends — the gap that closing it would bridge. */
  readonly gap: number;
}

/** Three or more ends meeting at one point: which way the cut goes there is ambiguous. */
export interface Branch {
  readonly at: Point;
  readonly ends: number;
}

/** Two pieces that run along each other — a laser cuts that line twice. */
export interface Overlap {
  readonly a: ProfilePiece;
  readonly b: ProfilePiece;
  readonly at: Point;
}

/** Two pieces of DIFFERENT paths (or non-adjacent pieces of one open chain) that meet. */
export interface PathCrossing {
  readonly at: Point;
  readonly paths: readonly [PathRef, PathRef];
}

/** A run of equal straight spans turning by equal small angles — a circle drawn as facets. */
export interface FacetRun {
  readonly path: PathRef;
  readonly entityIds: readonly EntityId[];
  readonly spans: number;
  readonly center: Point;
  readonly radius: number;
  readonly from: Point;
  readonly to: Point;
}

/**
 * Why something was not examined. ⚠ Every leaf that is not cut linework lands in
 * exactly one of these — nothing is skipped without a reason.
 */
export type UnexaminedReason =
  /** Text, dimensions, hatches, tables, images, underlays, viewports, points, construction lines. */
  | "notLinework"
  /** Solids and surfaces — bodies, not profiles. */
  | "threeD"
  /** Linework whose plane is not the world XY plane. */
  | "offPlane"
  /** A block reference scaled differently in X and Y whose linework a stretch cannot place exactly (`placedExactly`), at any depth. */
  | "nonUniformScale"
  /** A block reference whose definition (or an array whose source) is missing. */
  | "missingDefinition"
  /** A coordinate that is not a real number. */
  | "notFinite"
  /** A curve with no length — a zero-length line, a zero-radius circle. */
  | "degenerate";

export interface Unexamined {
  readonly reason: UnexaminedReason;
  readonly type: EntityType;
  /** The SELECTED entities concerned — a block reference, not the text inside it. */
  readonly ids: readonly EntityId[];
  /** How many leaves: a block holding four texts is one id and four leaves. */
  readonly count: number;
}

export interface ProfileCheck {
  /** Both in drawing units. See the file header. */
  readonly tolerance: { readonly meet: number; readonly near: number };
  /**
   * The bounding diagonal of the linework examined, in drawing units — the
   * length both tolerances above are proportional to. 0 when nothing was.
   *
   * ⚠ Carried so S3's healing tolerance can be proportional to THE SAME extent
   * rather than to a second measurement of it that could disagree.
   */
  readonly extent: number;
  readonly contours: readonly ProfileContour[];
  readonly open: readonly OpenChain[];
  readonly branches: readonly Branch[];
  readonly overlaps: readonly Overlap[];
  readonly crossings: readonly PathCrossing[];
  readonly facets: readonly FacetRun[];
  readonly unexamined: readonly Unexamined[];
}

/** What the check needs from the drawing to see inside composites. */
export interface ProfileLookups {
  readonly block: BlockLookup;
  readonly arrayItems: (e: ArrayEntity) => Entity[];
}

/* ─────────────────────────────────────────────────────── the facet rule */

/**
 * ⚠ **THE FACET RULE, stated because it is a judgement and not a measurement.**
 *
 * A run of at least `FACET_MIN_SPANS` consecutive STRAIGHT spans (in one path,
 * across entities) is reported as a faceted arc when:
 *
 * 1. every turn between neighbours is non-zero, the same way round, and no more
 *    than `FACET_MAX_TURN` (30°); and
 * 2. every span's length and every turn agree with the run's first within
 *    `FACET_AGREEMENT` (1%).
 *
 * Equal chords turning by equal angles put every vertex on ONE circle — that is
 * what a uniform-in-angle tessellation produces, which is how Draft's own
 * `BOUNDARY` (a radius-10 circle comes out as sixteen sides, 22.5° each) and
 * most exporters facet. The 30° cap keeps a deliberate octagon (45°) and hexagon
 * (60°) out; four spans is the smallest run that is still a curve rather than a
 * chamfer or two.
 *
 * ⚠ **What it cannot see, said rather than guessed at:** an ADAPTIVE
 * tessellation (unequal chords, as a spline flattens) and a faceted ELLIPSE or
 * spline are not reported — nothing here fits a general curve. And a regular
 * polygon of twelve or more sides drawn on purpose IS reported: the rule cannot
 * tell intent, and reports it as looking faceted, which refuses nothing.
 */
export const FACET_MIN_SPANS = 4;
export const FACET_MAX_TURN = Math.PI / 6;
export const FACET_AGREEMENT = 0.01;

/** `near` as a fraction of the selection's diagonal. See the file header. */
export const NEAR_RELATIVE = 1e-6;

/* ────────────────────────────────────────────────────────────── the walk */

/** One entity to examine, with the selected entity it came from. */
interface Leaf {
  readonly top: EntityId;
  readonly e: Entity;
}

const LINEWORK = new Set<EntityType>(["line", "arc", "circle", "ellipse", "spline", "polyline", "region"]);
const THREE_D = new Set<EntityType>(["solid", "surface"]);

/**
 * Why a block reference cannot be expanded faithfully, or null when it can.
 *
 * ⚠⚠ **This refused EVERY reference scaled differently in X and Y**, because
 * the transform under `flattenBlockRef` was valid only for a uniform scale and
 * said so: a `{x:2, y:1}` reference came back with its circles still circles.
 * That transform now places a stretch exactly for every kind of linework but
 * three — a region with an arc in its loops, a polyline with a WIDTH, and a
 * fit-point spline with a held end tangent — and `placedExactly` names them.
 * So the tree is walked FIRST, with the COMPOSED map at each level (a uniform
 * parent over a turned, stretched child is a stretch too), and a reference is
 * named as not examined only where it holds one of those three — rather than
 * examined wrongly, and rather than refused for a shape the check can see.
 */
function blockProblem(
  ref: BlockRefEntity,
  block: BlockLookup,
  depth: number,
  parent: Mat = IDENTITY,
): UnexaminedReason | null {
  // `flattenBlockRef`'s own depth guard is 32 and returns nothing past it, which
  // would be a silent skip; a cycle is reported as a missing definition would be.
  if (depth >= 32) return "missingDefinition";
  const def = block(ref.definitionId);
  if (!def) return "missingDefinition";
  const world = compose(refMatrix(ref, def), parent);
  for (const child of componentContents(def, ref)) {
    if (child.type === "blockref") {
      const problem = blockProblem(child, block, depth + 1, world);
      if (problem) return problem;
    } else if (LINEWORK.has(child.type) && !placedExactly(child, world)) {
      return "nonUniformScale";
    }
  }
  return null;
}

/**
 * The selection as leaves, composites opened.
 *
 * ⚠ **Block references are EXPLODED, not named as unexamined**, and that is the
 * decision the brief left open. S2's scope already says it will "explode blocks"
 * on the way out, so a check that did not look inside them would pass a drawing
 * whose every hole is a block insert while S2 then cut those holes unchecked. The
 * walk is `flattenBlockRef` — the ONE walk rendering, picking and plotting share,
 * XCLIP included — so what is checked is what is drawn. What cannot be expanded
 * faithfully is named instead (see `blockProblem`). Arrays open the same way,
 * through the drawing's own `arrayItems`.
 */
function leavesOf(
  selection: readonly Entity[],
  lookups: ProfileLookups,
  skip: (reason: UnexaminedReason, type: EntityType, top: EntityId) => void,
): Leaf[] {
  const out: Leaf[] = [];
  const open = (e: Entity, top: EntityId, depth: number): void => {
    if (e.type === "blockref") {
      const problem = blockProblem(e, lookups.block, depth);
      if (problem) return skip(problem, e.type, top);
      for (const leaf of flattenBlockRef(e, lookups.block)) open(leaf, top, depth + 1);
      return;
    }
    if (e.type === "array") {
      const items = depth < 32 ? lookups.arrayItems(e) : [];
      // ⚠ An array with no items is an array whose sources are gone — not an
      // empty answer to report as nothing wrong.
      if (!items.length) return skip("missingDefinition", e.type, top);
      for (const item of items) open(item, top, depth + 1);
      return;
    }
    out.push({ top, e });
  };
  for (const e of selection) open(e, e.id, 0);
  return out;
}

const finiteBox = (b: Bounds): boolean =>
  Number.isFinite(b.minX) && Number.isFinite(b.minY) && Number.isFinite(b.maxX) && Number.isFinite(b.maxY);

/** A span before it is walked: its own direction. */
interface Span {
  readonly top: EntityId;
  readonly leaf: Entity;
  readonly span: number;
  readonly a: Point;
  readonly b: Point;
  /** Exact bulge in `a → b`, or null with `samples` for a freeform piece. */
  readonly bulge: number | null;
  readonly samples: readonly Point[] | null;
}

const exactSpan = (top: EntityId, leaf: Entity, span: number, a: Point, b: Point, bulge: number): Span => ({
  top,
  leaf,
  span,
  a: { x: a.x, y: a.y },
  b: { x: b.x, y: b.y },
  bulge,
  samples: null,
});

const pieceOf = (s: Span, reversed: boolean): ProfilePiece => ({
  entityId: s.top,
  leaf: s.leaf,
  span: s.span,
  start: reversed ? s.b : s.a,
  end: reversed ? s.a : s.b,
  bulge: s.bulge === null ? null : reversed ? -s.bulge : s.bulge,
  reversed,
});

/* ───────────────────────────────────────────────────────── the check */

export function checkProfiles(selection: readonly Entity[], lookups: ProfileLookups): ProfileCheck {
  const skipped = new Map<string, { reason: UnexaminedReason; type: EntityType; ids: Set<EntityId>; count: number }>();
  const skip = (reason: UnexaminedReason, type: EntityType, top: EntityId): void => {
    const key = `${reason}\u0000${type}`;
    const row = skipped.get(key) ?? { reason, type, ids: new Set<EntityId>(), count: 0 };
    row.ids.add(top);
    row.count++;
    skipped.set(key, row);
  };

  // ── 1. Sort the leaves: linework to examine, everything else named. ──────
  const linework: Leaf[] = [];
  for (const leaf of leavesOf(selection, lookups, skip)) {
    const e = leaf.e;
    if (!LINEWORK.has(e.type)) {
      skip(THREE_D.has(e.type) ? "threeD" : "notLinework", e.type, leaf.top);
      continue;
    }
    // ⚠ Off the world plane means its coordinates are in ANOTHER plane — a
    // circle drawn on a wall. Flattening it onto the sheet would check a shape
    // nobody drew. Elevation alone is ignored: a laser cuts a plan.
    if (e.normal && !isWorldNormal(e.normal)) {
      skip("offPlane", e.type, leaf.top);
      continue;
    }
    const box = entityBounds(e);
    const bulgesFinite =
      e.type === "polyline" ? loopIsFinite(e.vertices) : e.type === "region" ? e.loops.every(loopIsFinite) : true;
    if (!finiteBox(box) || !bulgesFinite) {
      skip("notFinite", e.type, leaf.top);
      continue;
    }
    linework.push(leaf);
  }

  // ── 2. The tolerances, from the linework's own extent. ───────────────────
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { e } of linework) {
    const b = entityBounds(e);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  // ⚠ `toleranceFor` IS the rule — handed the box's two corners, it computes the
  // diagonal and the coordinate floor exactly as it does for a region boolean.
  // Re-deriving the formula here would be a second copy to drift from the first.
  const meet = linework.length
    ? toleranceFor([
        [
          { x: minX, y: minY, bulge: 0 },
          { x: maxX, y: maxY, bulge: 0 },
        ],
      ])
    : 0;
  const diag = linework.length ? Math.hypot(maxX - minX, maxY - minY) : 0;
  const near = Math.max(diag * NEAR_RELATIVE, meet);

  // ── 3. Spans: closed entities are contours already; open ones get chained. ──
  const closedRings: Span[][] = [];
  const openSpans: Span[] = [];
  for (const { top, e } of linework) {
    const spans = spansOf(top, e, near);
    if (spans === null) {
      skip("degenerate", e.type, top);
      continue;
    }
    if (spans.kind === "closed") closedRings.push(...spans.rings);
    else openSpans.push(...spans.spans);
  }

  const { cycles, chains, branches } = chainSpans(openSpans, meet);

  // ── 4. Contours: every closed ring, then every chain that closed. ─────────
  const contourPieces: ProfilePiece[][] = [
    ...closedRings.map((ring) => ring.map((s) => pieceOf(s, false))),
    ...cycles,
  ];
  const spanSamples = new Map<ProfilePiece, readonly Point[]>();
  const allSpans = [...closedRings.flat(), ...openSpans];
  const samplesFor = (p: ProfilePiece): readonly Point[] | null => {
    const hit = spanSamples.get(p);
    if (hit) return hit;
    const s = allSpans.find((x) => x.leaf === p.leaf && x.span === p.span);
    if (!s?.samples) return null;
    const ordered = p.reversed ? [...s.samples].reverse() : s.samples;
    spanSamples.set(p, ordered);
    return ordered;
  };

  const loops = contourPieces.map((pieces) => loopOf(pieces, samplesFor));
  const polygons = loops.map((l) => polygonOf(l.loop, near));
  const areas = loops.map((l) => exactLoopArea(l.loop));
  const boxes = polygons.map(boxOf);

  const contours: ProfileContour[] = contourPieces.map((pieces, i) => {
    // ── Nesting: how many OTHER contours enclose this one. ─────────────────
    // ⚠ Tested with a point ON this contour — its first vertex — rather than a
    // centroid, which for a C-shaped part lies outside it. Where two contours
    // touch, that point can sit on the other's boundary; the crossing detector
    // reports that case, so a depth there is never the only thing said.
    const probe = loops[i].loop[0];
    let depth = 0;
    let parent: number | null = null;
    for (let j = 0; j < contourPieces.length; j++) {
      if (j === i || !inBox(boxes[j], probe) || !inPolygon(polygons[j], probe)) continue;
      // ⚠ Enclosing means LARGER as well: two identical contours each contain
      // the other's vertex on their boundary, and neither is the other's hole.
      if (Math.abs(areas[j]) <= Math.abs(areas[i])) continue;
      depth++;
      if (parent === null || Math.abs(areas[j]) < Math.abs(areas[parent])) parent = j;
    }
    const role = depth % 2 === 0 ? "part" : "hole";
    const direction = areas[i] >= 0 ? "ccw" : "cw";
    return {
      pieces,
      loop: loops[i].loop,
      exact: loops[i].exact,
      area: areas[i],
      direction,
      depth,
      role,
      parent,
      againstConvention: role === "part" ? direction !== "ccw" : direction !== "cw",
      selfCrossings: selfIntersections(loops[i].loop).map((c) => c.point),
    };
  });

  // ── 5. Open chains, each end named, and the nearest loose end to it. ──────
  const looseEnds: { path: number; end: 0 | 1; at: Point }[] = [];
  chains.forEach((c, i) => {
    if (c.startDegree === 1) looseEnds.push({ path: i, end: 0, at: c.pieces[0].start });
    if (c.endDegree === 1) looseEnds.push({ path: i, end: 1, at: c.pieces[c.pieces.length - 1].end });
  });
  const endOf = (path: number, end: 0 | 1, at: Point, degree: number): ChainEnd => {
    if (degree !== 1) return { at, kind: "branch", nearest: null };
    let best: ChainEnd["nearest"] = null;
    for (const o of looseEnds) {
      if (o.path === path && o.end === end) continue;
      const d = dist(at, o.at);
      if (!best || d < best.distance) best = { path: o.path, end: o.end, at: o.at, distance: d };
    }
    return { at, kind: "loose", nearest: best };
  };
  const open: OpenChain[] = chains.map((c, i) => {
    const first = c.pieces[0].start;
    const last = c.pieces[c.pieces.length - 1].end;
    return {
      pieces: c.pieces,
      start: endOf(i, 0, first, c.startDegree),
      end: endOf(i, 1, last, c.endDegree),
      gap: dist(first, last),
    };
  });

  // ── 6. Overlaps and crossings, pairwise over every piece. ─────────────────
  const located: { piece: ProfilePiece; path: PathRef; order: number; box: Bounds; curve: Curve }[] = [];
  const place = (pieces: readonly ProfilePiece[], path: PathRef): void =>
    pieces.forEach((piece, order) =>
      located.push({ piece, path, order, box: pieceBox(piece, samplesFor(piece)), curve: curveOf(piece) }),
    );
  contours.forEach((c, i) => place(c.pieces, { kind: "contour", index: i }));
  open.forEach((c, i) => place(c.pieces, { kind: "open", index: i }));

  const overlaps: Overlap[] = [];
  const crossings: PathCrossing[] = [];
  located.sort((p, q) => p.box.minX - q.box.minX);
  for (let i = 0; i < located.length; i++) {
    const p = located[i];
    for (let j = i + 1; j < located.length; j++) {
      const q = located[j];
      if (q.box.minX > p.box.maxX + near) break;
      if (q.box.minY > p.box.maxY + near || p.box.minY > q.box.maxY + near) continue;
      const together = straightOverlap(p.piece, q.piece, near) ??
        (curvesRunTogether(p.curve, q.curve, near) ? whereTogether(p.curve, q.curve, near) : null);
      if (together) {
        overlaps.push({ a: p.piece, b: q.piece, at: together });
        continue;
      }
      // A closed contour's own crossings are `selfIntersections`' to report.
      const samePath = p.path.kind === q.path.kind && p.path.index === q.path.index;
      if (samePath && p.path.kind === "contour") continue;
      for (const hit of intersectCurves(p.curve, q.curve, near)) {
        // ⚠ A joint is not a crossing: two pieces that END at the same point were
        // chained there (or meet at a branch, which is reported as one).
        const endsP = dist(hit.point, p.piece.start) <= near || dist(hit.point, p.piece.end) <= near;
        const endsQ = dist(hit.point, q.piece.start) <= near || dist(hit.point, q.piece.end) <= near;
        if (endsP && endsQ) continue;
        if (crossings.some((c) => dist(c.at, hit.point) <= near)) continue;
        crossings.push({ at: hit.point, paths: [p.path, q.path] });
      }
    }
  }

  // ── 7. Faceted curves. ────────────────────────────────────────────────────
  const facets: FacetRun[] = [];
  contours.forEach((c, i) => facets.push(...facetRuns(c.pieces, true, { kind: "contour", index: i })));
  open.forEach((c, i) => facets.push(...facetRuns(c.pieces, false, { kind: "open", index: i })));

  return {
    tolerance: { meet, near },
    extent: diag,
    contours,
    open,
    branches,
    overlaps,
    crossings,
    facets,
    unexamined: [...skipped.values()].map((r) => ({
      reason: r.reason,
      type: r.type,
      ids: [...r.ids],
      count: r.count,
    })),
  };
}

/* ─────────────────────────────────────────────────────────────── spans */

/**
 * An entity's spans. Closed entities come back as rings, open ones as spans to
 * chain; `null` is a curve with no length.
 *
 * ⚠ A span shorter than nothing — a polyline's repeated vertex — is DROPPED, not
 * chained: it would be a node joined to itself, and a laser cuts nothing there.
 */
function spansOf(
  top: EntityId,
  e: Entity,
  near: number,
): { kind: "closed"; rings: Span[][] } | { kind: "open"; spans: Span[] } | null {
  switch (e.type) {
    case "line":
      if (dist(e.a, e.b) === 0) return null;
      return { kind: "open", spans: [exactSpan(top, e, 0, e.a, e.b, 0)] };
    case "arc": {
      if (!(e.radius > 0)) return null;
      const arc = { center: e.center, radius: e.radius, startAngle: e.startAngle, endAngle: e.endAngle };
      // Stored anticlockwise from start to end (§5.3), so its bulge is positive.
      return { kind: "open", spans: [exactSpan(top, e, 0, arcStart(arc), arcEnd(arc), Math.tan(arcSweep(arc) / 4))] };
    }
    case "circle": {
      if (!(e.radius > 0)) return null;
      // Two bulge-1 halves: the polyline form of a circle, exact.
      const east = { x: e.center.x + e.radius, y: e.center.y };
      const west = { x: e.center.x - e.radius, y: e.center.y };
      return { kind: "closed", rings: [[exactSpan(top, e, 0, east, west, 1), exactSpan(top, e, 1, west, east, 1)]] };
    }
    case "polyline": {
      const spans = polylineSegments(e)
        .map((s, i) => exactSpan(top, e, i, s.a, s.b, s.bulge))
        .filter((s) => dist(s.a, s.b) > 0);
      if (!spans.length) return null;
      return e.closed ? { kind: "closed", rings: [spans] } : { kind: "open", spans };
    }
    case "region": {
      let index = 0;
      const rings: Span[][] = [];
      for (const loop of e.loops) {
        const segs = polylineSegments({ vertices: loop, closed: true });
        const ring = segs
          .map((s, i) => exactSpan(top, e, index + i, s.a, s.b, s.bulge))
          .filter((s) => dist(s.a, s.b) > 0);
        index += segs.length;
        if (ring.length) rings.push(ring);
      }
      return rings.length ? { kind: "closed", rings } : null;
    }
    case "ellipse":
    case "spline": {
      const path = flatten(e, near)[0] ?? [];
      if (path.length < 2) return null;
      const closed = e.type === "ellipse" ? isFullEllipse(ellipseOf(e)) : e.closed;
      // ⚠ An open ellipse's ends are taken from its PARAMETERS, not its samples,
      // so they chain to a line drawn to the same point exactly.
      const a = e.type === "ellipse" && !closed ? ellipseStart(ellipseOf(e)) : path[0];
      const b = e.type === "ellipse" && !closed ? ellipseEnd(ellipseOf(e)) : path[path.length - 1];
      const samples = [a, ...path.slice(1, -1), b];
      const span: Span = { top, leaf: e, span: 0, a, b, bulge: null, samples };
      return closed ? { kind: "closed", rings: [[span]] } : { kind: "open", spans: [span] };
    }
    default:
      return null;
  }
}

/* ─────────────────────────────────────────────────────────────── chaining */

interface Walked {
  readonly pieces: ProfilePiece[];
  readonly startDegree: number;
  readonly endDegree: number;
}

/**
 * Chain open spans end to end.
 *
 * Every span end is clustered with every other within `meet` — a node. A node
 * with two ends is a joint the chain walks through; one end is a LOOSE end;
 * three or more is a BRANCH, where the cut could go more than one way, and the
 * chain stops there rather than choosing. A walk that comes back to the node it
 * left is a closed contour.
 */
function chainSpans(
  spans: readonly Span[],
  meet: number,
): { cycles: ProfilePiece[][]; chains: Walked[]; branches: Branch[] } {
  // Ends: 2k is span k's start, 2k+1 its end.
  const ends = spans.flatMap((s) => [s.a, s.b]);
  const parent = ends.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const order = ends.map((_, i) => i).sort((i, j) => ends[i].x - ends[j].x);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    for (let m = k + 1; m < order.length; m++) {
      const j = order[m];
      if (ends[j].x - ends[i].x > meet) break;
      if (dist(ends[i], ends[j]) <= meet) parent[find(i)] = find(j);
    }
  }
  const node = ends.map((_, i) => find(i));
  const members = new Map<number, number[]>();
  node.forEach((n, i) => members.set(n, [...(members.get(n) ?? []), i]));
  const degree = (n: number): number => members.get(n)!.length;

  const used = new Array<boolean>(spans.length).fill(false);
  /** Walk from end `e` (entering its span there) until the chain stops. */
  const walk = (first: number): { pieces: ProfilePiece[]; last: number } => {
    const pieces: ProfilePiece[] = [];
    let e = first;
    for (;;) {
      const k = e >> 1;
      used[k] = true;
      const reversed = (e & 1) === 1;
      pieces.push(pieceOf(spans[k], reversed));
      const out = e ^ 1;
      const n = node[out];
      if (degree(n) !== 2) return { pieces, last: out };
      const next = members.get(n)!.find((x) => x !== out)!;
      if (used[next >> 1]) return { pieces, last: out };
      e = next;
    }
  };

  const cycles: ProfilePiece[][] = [];
  const chains: Walked[] = [];
  // Chains first, from every end that is not a joint, so none starts mid-way.
  for (let e = 0; e < ends.length; e++) {
    if (used[e >> 1] || degree(node[e]) === 2) continue;
    const { pieces, last } = walk(e);
    // ⚠ A walk from a branch that comes back to the SAME branch is a loop
    // through it — closed, with the branch still reported below.
    if (node[last] === node[e]) cycles.push(pieces);
    else chains.push({ pieces, startDegree: degree(node[e]), endDegree: degree(node[last]) });
  }
  // What is left runs only through joints: closed loops.
  for (let k = 0; k < spans.length; k++) {
    if (used[k]) continue;
    const { pieces, last } = walk(2 * k);
    if (node[last] === node[2 * k]) cycles.push(pieces);
    else chains.push({ pieces, startDegree: degree(node[2 * k]), endDegree: degree(node[last]) });
  }

  const branches: Branch[] = [];
  for (const [n, list] of members) {
    if (list.length >= 3) branches.push({ at: ends[n], ends: list.length });
  }
  return { cycles, chains, branches };
}

/* ─────────────────────────────────────────────────────────── geometry */

/** A contour's pieces as a closed loop, closure implicit. */
function loopOf(
  pieces: readonly ProfilePiece[],
  samplesFor: (p: ProfilePiece) => readonly Point[] | null,
): { loop: PolyVertex[]; exact: boolean } {
  const loop: PolyVertex[] = [];
  let exact = true;
  for (const p of pieces) {
    if (p.bulge !== null) {
      loop.push({ x: p.start.x, y: p.start.y, bulge: p.bulge });
      continue;
    }
    exact = false;
    const samples = samplesFor(p) ?? [p.start, p.end];
    for (const q of samples.slice(0, -1)) loop.push({ x: q.x, y: q.y, bulge: 0 });
  }
  return { loop, exact };
}

/**
 * A loop as a polygon, arcs tessellated at `tol` — for CONTAINMENT only.
 *
 * ⚠ Never for area or direction: those are `exactLoopArea`'s. A polygon is the
 * honest instrument for "is this point inside", and its error is bounded by `tol`.
 */
function polygonOf(loop: readonly PolyVertex[], tol: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < loop.length; i++) {
    const v = loop[i];
    const w = loop[(i + 1) % loop.length];
    out.push({ x: v.x, y: v.y });
    const arc = v.bulge ? bulgeToArc(v, w, v.bulge) : null;
    if (!arc) continue;
    const theta = 4 * Math.atan(v.bulge);
    const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - Math.min(tol, arc.radius) / arc.radius)));
    const n = Math.max(2, Math.ceil(Math.abs(theta) / Math.max(step, 1e-4)));
    const a0 = Math.atan2(v.y - arc.center.y, v.x - arc.center.x);
    for (let k = 1; k < n; k++) {
      const a = a0 + (theta * k) / n;
      out.push({ x: arc.center.x + arc.radius * Math.cos(a), y: arc.center.y + arc.radius * Math.sin(a) });
    }
  }
  return out;
}

function boxOf(ps: readonly Point[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ps) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

const inBox = (b: Bounds, p: Point): boolean => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/** Even-odd ray cast. */
function inPolygon(poly: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function pieceBox(p: ProfilePiece, samples: readonly Point[] | null): Bounds {
  if (samples) return boxOf(samples);
  const arc = p.bulge ? bulgeToArc(p.start, p.end, p.bulge) : null;
  return arc ? arcBounds(arc) : boxOf([p.start, p.end]);
}

/**
 * The piece as a `Curve` for the detectors in `curveIntersect.ts`.
 *
 * ⚠ An exact span goes through `curvesOf` on a one-span polyline, which is how
 * that module already builds a polyline's line and arc curves — no second
 * parameterisation of an arc to drift from the first.
 */
function curveOf(p: ProfilePiece): Curve {
  if (p.bulge === null) return curvesOf(p.leaf)[0];
  const span = makePolyline(
    "profile-span",
    [
      { x: p.start.x, y: p.start.y, bulge: p.bulge },
      { x: p.end.x, y: p.end.y, bulge: 0 },
    ],
    false,
    p.leaf.layerId,
  );
  return curvesOf(span)[0];
}

/**
 * Two STRAIGHT pieces lying along each other for more than `near`, or null.
 *
 * ⚠⚠ **`curvesRunTogether` cannot see this case, measured rather than assumed.**
 * A line samples to its two endpoints and nothing between, and the detector
 * measures the longest run of one curve's SAMPLES lying on the other. Two lines
 * overlapping by half — `0→10` and `5→15` — each have one endpoint on the other
 * and one off it, so each run is a single point and the answer is "no": a
 * duplicate half-edge a laser cuts twice, reported as nothing. A full
 * containment (`2→8` inside `0→10`) is found, which is why the gap is easy to
 * miss. So straight pairs are decided here, exactly, and curves go to it.
 */
function straightOverlap(p: ProfilePiece, q: ProfilePiece, near: number): Point | null {
  if (p.bulge !== 0 || q.bulge !== 0) return null;
  const len = lengthOf(p);
  if (len === 0) return null;
  const ux = (p.end.x - p.start.x) / len;
  const uy = (p.end.y - p.start.y) / len;
  const off = (r: Point): number => Math.abs((r.x - p.start.x) * uy - (r.y - p.start.y) * ux);
  if (off(q.start) > near || off(q.end) > near) return null;
  const along = (r: Point): number => (r.x - p.start.x) * ux + (r.y - p.start.y) * uy;
  const lo = Math.max(0, Math.min(along(q.start), along(q.end)));
  const hi = Math.min(len, Math.max(along(q.start), along(q.end)));
  // Ends touching end to end is a joint, not an overlap.
  if (hi - lo <= near) return null;
  const m = (lo + hi) / 2;
  return { x: p.start.x + ux * m, y: p.start.y + uy * m };
}

/** A point where `a` lies along `b`, for the report to name. */
function whereTogether(a: Curve, b: Curve, near: number): Point {
  const sb = b.samples(near).map((s) => s.p);
  for (const { p } of a.samples(near)) {
    for (let i = 0; i + 1 < sb.length; i++) {
      if (toSegment(p, sb[i], sb[i + 1]) <= near * 4) return p;
    }
  }
  return a.at(0.5);
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* ─────────────────────────────────────────────────────────────── facets */

/** Signed turn from one straight piece to the next, in (-π, π]. */
function turn(p: ProfilePiece, q: ProfilePiece): number {
  const a = Math.atan2(p.end.y - p.start.y, p.end.x - p.start.x);
  const b = Math.atan2(q.end.y - q.start.y, q.end.x - q.start.x);
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

const lengthOf = (p: ProfilePiece): number => dist(p.start, p.end);
const straight = (p: ProfilePiece): boolean => p.bulge === 0;
/** A joint a faceted arc could have: both sides straight, a small non-zero turn. */
const facetJoint = (p: ProfilePiece, q: ProfilePiece): boolean => {
  if (!straight(p) || !straight(q)) return false;
  const t = Math.abs(turn(p, q));
  return t > 0 && t <= FACET_MAX_TURN;
};
const agrees = (x: number, ref: number): boolean => Math.abs(x - ref) <= FACET_AGREEMENT * Math.abs(ref);

/**
 * The faceted runs in one path. See `FACET_MIN_SPANS` for the rule.
 *
 * ⚠ A CLOSED path is rotated to start just after a joint that is not facet-like,
 * so a faceted arc that happens to straddle the loop's first vertex is found as
 * one run rather than two short ones that each fall under the minimum. A closed
 * path with no such joint is a faceted circle all the way round.
 */
function facetRuns(pieces: readonly ProfilePiece[], closed: boolean, path: PathRef): FacetRun[] {
  const n = pieces.length;
  if (n < FACET_MIN_SPANS) return [];
  let seq = [...pieces];
  let wholeRing = false;
  if (closed) {
    const cut = pieces.findIndex((p, i) => !facetJoint(p, pieces[(i + 1) % n]));
    if (cut === -1) wholeRing = true;
    else seq = [...pieces.slice(cut + 1), ...pieces.slice(0, cut + 1)];
  }

  const out: FacetRun[] = [];
  const record = (from: number, to: number): void => {
    // `to` inclusive; spans from..to.
    const run = seq.slice(from, to + 1);
    if (run.length < FACET_MIN_SPANS) return;
    const all = wholeRing && run.length === n;
    const a = run[0].start;
    const m = run[Math.floor(run.length / 3)].end;
    const b = all ? run[Math.floor((2 * run.length) / 3)].end : run[run.length - 1].end;
    const circle = circleFrom3Points(a, m, b);
    if (!circle) return;
    out.push({
      path,
      entityIds: [...new Set(run.map((p) => p.entityId))],
      spans: run.length,
      center: circle.center,
      radius: circle.radius,
      from: a,
      to: run[run.length - 1].end,
    });
  };

  let s = 0;
  while (s < seq.length) {
    if (!straight(seq[s])) {
      s++;
      continue;
    }
    const len0 = lengthOf(seq[s]);
    let e = s;
    let turn0 = 0;
    for (;;) {
      const next = e + 1;
      if (next >= seq.length) break;
      if (!facetJoint(seq[e], seq[next])) break;
      const tr = turn(seq[e], seq[next]);
      if (e === s) turn0 = tr;
      if (Math.sign(tr) !== Math.sign(turn0) || !agrees(tr, turn0) || !agrees(lengthOf(seq[next]), len0)) break;
      e = next;
    }
    record(s, e);
    s = e + 1;
  }
  return out;
}
