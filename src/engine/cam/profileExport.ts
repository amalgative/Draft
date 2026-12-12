import { dist, type Point } from "../geometry/vec";
import { Drawing } from "../scene/drawing";
import {
  BY_BLOCK,
  BY_LAYER,
  flatten,
  makeLine,
  makePolyline,
  type Entity,
  type EntityId,
  type PolyVertex,
} from "../scene/entity";
import { defaultLayers, DEFAULT_LAYER_ID, type Layer, type LayerId } from "../scene/layer";
import { reverseLoop } from "../scene/regionArea";
import { exportDxf, type DxfExportReport, type DxfVersion } from "../export/dxf";
import type { BaseUnit } from "../units/units";
import {
  checkProfiles,
  type Branch,
  type OpenChain,
  type Overlap,
  type PathCrossing,
  type ProfileCheck,
  type ProfileLookups,
  type ProfilePiece,
  type Unexamined,
} from "./profileCheck";
import { kerfLoop } from "./kerf";
import { FIT_RELATIVE, fitCurve, type FitSpan } from "./biarc";
import { mergeRuns, type Merge, type Run, type Seg } from "./merge";
import { isFullEllipse } from "../geometry/ellipse";
import { ellipseOf } from "../scene/entity";

/**
 * CAM slices S2 and S3 — the PROFILE EXPORT, with gap healing inside it
 * (`docs/internal/CAM_SCOPE.md` §3). A cut file for a laser, from the linework a drafter drew.
 *
 * ## The pipeline, in order, and where kerf goes
 *
 * 1. **Check** — `checkProfiles`, S1's own function, on what was selected. Blocks
 *    and arrays are opened there, and everything that is not cut linework is
 *    named there by reason. S2 re-derives nothing S1 already knows.
 * 2. **Heal** (S3) — pair loose ends lying within the healing tolerance, and add
 *    a straight BRIDGE between each pair. Then **check again**, with the bridges
 *    as ordinary lines: S1's chaining closes them into contours, and its nesting,
 *    direction and crossing detectors judge the healed shapes exactly as they
 *    judge drawn ones. A bridge that crosses something is caught by the same
 *    detector that catches a drawn line doing it.
 *
 *    ⚠ Before healing, and only when there is something for them to do, S5 and S4
 *    PREPARE the linework (`prepareLinework`): every ellipse and spline is fitted
 *    with tangent arcs within `FIT_RELATIVE` of the extent (S5, `biarc.ts`), and
 *    every stretch lying along another is removed so it is cut once (S4,
 *    `merge.ts`). Then **S1 runs again on the prepared linework**, so everything
 *    after this point judges the arcs and the single cuts, not the drawing's
 *    duplicates and facets. Healing comes after: a duplicate removed can be what
 *    lets an outline close, and a gap is measured between the lines that remain.
 * 3. **Refuse** — the cases a laser would cut WRONGLY without complaint. See
 *    `refusalsOf`.
 * 4. **Normalise** — every closed contour to the §1 ruling: parts anticlockwise,
 *    holes clockwise, by `reverseLoop` on S1's own exact loop.
 * 5. **Kerf** (S6) — every closed path moved half the kerf away from its
 *    material (`kerf.ts`): parts outward, holes inward, arcs kept as arcs, the
 *    outside corners ROUND. A feature narrower than the kerf is REFUSED with its
 *    measured width; then the offset paths are **checked again** by S1, so two
 *    outlines the kerf makes touch or cross are refused like any drawn overlap.
 *    It comes AFTER step 4, because "outward" is only a side once the direction
 *    is known, and BEFORE step 6, because the writer only copies. Kerf 0 skips
 *    it entirely: the paths are step 4's, unchanged.
 * 6. **Write** — the paths as polylines, arcs as BULGES, into a Drawing of their
 *    own, handed to `exportDxf` unchanged. The DXF is the existing writer's, so
 *    DXFVERSION, the unit and every loss the writer already reports come with it,
 *    and normal DXFOUT is not touched.
 *
 * ## The healing tolerance, and its unit
 *
 * **`HEAL_RELATIVE` of the linework's bounding diagonal**, S1's `extent` — so it
 * is proportional to the drawing, as both of S1's tolerances are, and the same
 * part in millimetres or in metres heals the same gaps. The drafter can set any
 * other number at PROFILEOUT's prompt, and the one used is always reported.
 */

/**
 * The default healing tolerance as a fraction of the linework's extent.
 *
 * ⚠⚠ **A judgement, stated with its reason.** A bridge moves the cut off the
 * drawn line by at most its own length. If that is narrower than the kerf, the
 * beam removes the whole jog anyway and the part is the one drawn. Laser kerfs
 * run about 0.1–0.3 mm, and at 1e-4 a sheet 1.4 m across — larger than most laser
 * beds — heals up to 0.14 mm. Below that size it heals less, which errs toward
 * reporting a gap rather than bridging one. *INFERRED, not measured:* the kerf
 * figure is typical, not this drafter's machine — which is why the prompt asks.
 */
export const HEAL_RELATIVE = 1e-4;

/** One gap closed by the export, and what closed it. */
export interface Bridge {
  readonly from: Point;
  readonly to: Point;
  /** Its length — the size of the gap it closed, in drawing units. */
  readonly size: number;
}

/**
 * One path to cut, as the file will hold it.
 *
 * ⚠ `vertices` follow `regionArea.ts`'s convention for a CLOSED path — closure
 * implicit — and an OPEN path lists its last point too, with bulge 0.
 */
export interface CutPath {
  readonly vertices: readonly PolyVertex[];
  readonly closed: boolean;
  readonly role: "part" | "hole" | "open";
  readonly layerId: LayerId;
  readonly color: Entity["color"];
  /** Turned round to meet the convention. */
  readonly reversed: boolean;
  /**
   * Holds an ellipse or spline piece written as straight spans within `near` —
   * since S5, only one the biarc fit could not fit (a cusp, a malformed NURBS).
   */
  readonly faceted: boolean;
  /** Its pieces came from more than one layer; it is written on its first piece's. */
  readonly mixedLayers: boolean;
  /** Where it starts, for a report to name. */
  readonly at: Point;
}

/** Why nothing is written. The geometric kinds say WHERE; see `refusalsOf` and `applyKerf`. */
export type Refusal =
  | { readonly kind: "selfCrossing" | "contourCrossing" | "contourOverlap" | "kerfCrossing"; readonly at: Point }
  /** A feature the beam cannot pass; `width` MEASURED, in drawing units. */
  | { readonly kind: "narrowFeature"; readonly at: Point; readonly width: number }
  | { readonly kind: "nonUniformScale" | "nothingToCut"; readonly at: null };
export type RefusalKind = Refusal["kind"];

/** S5's account of the curves it fitted. */
export interface CurveFitReport {
  /** The fitting tolerance, in drawing units: `FIT_RELATIVE` of the extent. */
  readonly tolerance: number;
  /** Ellipses and splines written as arcs. */
  readonly curves: number;
  /** How many spans those became. */
  readonly arcs: number;
  /** The largest deviation the fitter MEASURED, at its own samples — within half the tolerance. */
  readonly deviation: number;
  /** Ellipses and splines the fit could not do, written as S1 tessellated them. */
  readonly failed: number;
}

export interface ProfileExportPlan {
  /** The healing tolerance used, in drawing units. */
  readonly tolerance: number;
  /** True when it is `HEAL_RELATIVE` of the extent rather than the drafter's own. */
  readonly defaulted: boolean;
  /**
   * The kerf used, in drawing units — the beam's full width. Closed paths are
   * offset by HALF of it. 0 means none: the paths are cut on the drawn line.
   */
  readonly kerf: number;
  /** The check AFTER healing — what the paths were built from. */
  readonly check: ProfileCheck;
  readonly bridges: readonly Bridge[];
  /** Loose ends NOT bridged because more than one other end lay within the tolerance. */
  readonly ambiguous: readonly Point[];
  /** Empty when there are refusals: nothing is written then. */
  readonly paths: readonly CutPath[];
  readonly refusals: readonly Refusal[];
  /** Overlaps and crossings that involve an open path — written, and reported. */
  readonly openOverlaps: readonly Overlap[];
  readonly openCrossings: readonly PathCrossing[];
  readonly branches: readonly Branch[];
  readonly open: readonly OpenChain[];
  /** What was left out, by reason — S1's list, less what was refused. */
  readonly leftOut: readonly Unexamined[];
  /** S5: the ellipses and splines written as arcs. */
  readonly fit: CurveFitReport;
  /**
   * S4: every stretch removed because it lay along another — each with where
   * and how long. ⚠ Reported uncapped, as bridges are: a cut the drafter drew and
   * the laser will not make is a change to the file they must be told of.
   */
  readonly merges: readonly Merge[];
  /** How far apart two lines may be and still be one cut, in drawing units — S1's `near`. */
  readonly mergeTolerance: number;
}

/** The default healing tolerance for this linework, in drawing units. */
export const defaultHealTolerance = (check: ProfileCheck): number => check.extent * HEAL_RELATIVE;

/** A bridge's id: not an id any drawing mints, so it cannot collide with one. */
const BRIDGE_PREFIX = "\u0000bridge:";
const isBridge = (id: EntityId): boolean => id.startsWith(BRIDGE_PREFIX);

/**
 * Steps 1 to 4 of the pipeline. `tolerance` absent means the default.
 *
 * ⚠ Pure: it reads the selection and returns a plan. Nothing is written and the
 * drawing is not touched — the bridges live only in the plan and in the file.
 */
export function planProfileExport(
  selection: readonly Entity[],
  lookups: ProfileLookups,
  tolerance?: number,
  kerf = 0,
): ProfileExportPlan {
  // ── 1. Check. ────────────────────────────────────────────────────────────
  const first = checkProfiles(selection, lookups);
  const tol = tolerance ?? defaultHealTolerance(first);

  // ── S5 + S4: curves to arcs, duplicates cut once — then S1 again. ─────────
  // ⚠ What S1 left out of the linework (text, 3D, a stretched reference…) is
  // not in the prepared entities, so it is carried from the FIRST check: the
  // re-check cannot see it, and it must still be listed or refused.
  const prep = prepareLinework(first, selection);
  const entities = prep.entities ?? selection;
  const carry = (c: ProfileCheck): ProfileCheck => (prep.entities ? { ...c, unexamined: first.unexamined } : c);
  const base = prep.entities ? carry(checkProfiles(entities, lookups)) : first;

  // ── 2. Heal, then check again with the bridges drawn in. ─────────────────
  const { bridges, lines, ambiguous } = chooseBridges(base, tol);
  const check = lines.length ? carry(checkProfiles([...entities, ...lines], lookups)) : base;

  // ── 3. Refuse. ───────────────────────────────────────────────────────────
  const refusals: Refusal[] = refusalsOf(check);
  const owner = pieceOwners(check);
  const touchesOpen = (p: ProfilePiece): boolean => owner.get(p)?.kind === "open";
  const openOverlaps = check.overlaps.filter((o) => touchesOpen(o.a) || touchesOpen(o.b));
  const openCrossings = check.crossings.filter((c) => c.paths.some((r) => r.kind === "open"));
  const leftOut = check.unexamined.filter((u) => u.reason !== "nonUniformScale");

  // ── 4. Normalise, and build the paths. ───────────────────────────────────
  const byId = new Map([...selection, ...entities].map((e) => [e.id, e]));
  let paths: CutPath[] = refusals.length
    ? []
    : [
        ...check.contours.map((c) => {
          const vertices = c.againstConvention ? reverseLoop(c.loop) : [...c.loop];
          return cutPath(c.pieces, vertices, true, c.role, c.againstConvention, !c.exact, byId);
        }),
        // ⚠ An OPEN path holding an ellipse or spline piece is faceted too. It was
        // written `false` here until S5, so an open curve's facets went unreported
        // (found 2026-09-23 writing S5's fallback test).
        ...check.open.map((c) =>
          cutPath(
            c.pieces,
            chainVertices(c.pieces, check.tolerance.near),
            false,
            "open",
            false,
            c.pieces.some((p) => p.bulge === null),
            byId,
          ),
        ),
      ];

  // ── 5. Kerf: `paths` → `paths`, or refusals. ──────────────────────────────
  if (kerf > 0 && paths.length) {
    const kerfed = applyKerf(paths, kerf, lookups);
    refusals.push(...kerfed.refusals);
    paths = kerfed.refusals.length ? [] : kerfed.paths;
  }

  return {
    tolerance: tol,
    defaulted: tolerance === undefined,
    kerf: kerf > 0 ? kerf : 0,
    check,
    bridges,
    ambiguous,
    paths,
    refusals,
    openOverlaps,
    openCrossings,
    branches: check.branches,
    open: check.open,
    leftOut,
    fit: prep.fit,
    merges: prep.merges,
    mergeTolerance: first.tolerance.near,
  };
}

/* ─────────────────────────────────────────────── preparing: S5 and S4 */

/** S5's tolerance for this linework, in drawing units. See `FIT_RELATIVE`. */
export const fitTolerance = (check: ProfileCheck): number =>
  Math.max(check.extent * FIT_RELATIVE, check.tolerance.meet);

/** A prepared entity's id: not an id any drawing mints. */
const PREP_PREFIX = "\u0000prep:";

/** Is this leaf closed in its own right — a ring S1 did not have to chain? */
function closedLeaf(e: Entity): boolean {
  switch (e.type) {
    case "circle":
    case "region":
      return true;
    case "polyline":
    case "spline":
      return e.closed;
    case "ellipse":
      return isFullEllipse(ellipseOf(e));
    default:
      return false;
  }
}

/** A piece in its LEAF's own direction. */
const segOf = (p: ProfilePiece): Seg =>
  p.reversed ? { a: p.end, b: p.start, bulge: -(p.bulge ?? 0) } : { a: p.start, b: p.end, bulge: p.bulge ?? 0 };

const fromFit = (spans: readonly FitSpan[]): Seg[] => spans.map((s) => ({ a: s.a, b: s.b, bulge: s.bulge }));

/** One leaf, and the pieces S1 cut it into. */
interface LeafUse {
  readonly leaf: Entity;
  readonly top: EntityId;
  readonly rank: number;
  /** Its closed rings, each in traversal order — a closed leaf's. */
  readonly rings: ProfilePiece[][];
  /** Its spans, wherever S1 chained them — an open leaf's. */
  readonly spans: ProfilePiece[];
}

/**
 * S5 and S4 on the checked linework: the entities to check again — `null` when
 * there is nothing for either to do — then the pipeline is exactly as before.
 *
 * ⚠⚠ **At the level of the LEAF, and why.** Each leaf (a drawn entity, or the
 * placed geometry inside a block or array) becomes its own entity again — a
 * closed one as closed polylines, an open one as open polylines — so the second
 * `checkProfiles` sees the same structure the first did: a circle is still a ring
 * S1 did not chain, and a stick drawn from a rectangle's corner is still a branch
 * there. Rebuilding whole CONTOURS instead would turn a chained cycle into a ring
 * and hide that branch. A leaf neither S5 nor S4 changed is passed through as it
 * was: the drafter's own entity when it was selected, a copy of the placed leaf
 * when it came out of a block.
 *
 * ⚠ A colour set ByBlock inside a reference is resolved HERE, to the reference's
 * — the copy is no longer inside anything to take it from.
 */
function prepareLinework(
  first: ProfileCheck,
  selection: readonly Entity[],
): { entities: Entity[] | null; fit: CurveFitReport; merges: Merge[] } {
  const order = new Map(selection.map((e, i) => [e.id, i]));
  const selected = new Set(selection);
  const uses = new Map<Entity, LeafUse>();
  let seen = 0;
  const use = (p: ProfilePiece): LeafUse => {
    let u = uses.get(p.leaf);
    if (!u) {
      // Selection order first, then the order S1 met the leaves in.
      u = { leaf: p.leaf, top: p.entityId, rank: (order.get(p.entityId) ?? 0) * 1e6 + seen++, rings: [], spans: [] };
      uses.set(p.leaf, u);
    }
    return u;
  };
  for (const c of first.contours) {
    const lead = c.pieces[0];
    if (lead && closedLeaf(lead.leaf) && c.pieces.every((p) => p.leaf === lead.leaf)) use(lead).rings.push([...c.pieces]);
    else for (const p of c.pieces) use(p).spans.push(p);
  }
  for (const c of first.open) for (const p of c.pieces) use(p).spans.push(p);
  const leaves = [...uses.values()].sort((a, b) => a.rank - b.rank);

  // ── S5: every ellipse and spline fitted with arcs. ──────────────────────
  const tolerance = fitTolerance(first);
  let curves = 0;
  let arcs = 0;
  let deviation = 0;
  let failed = 0;
  /** Per leaf: its rings' spans and its open run's; absent for a leaf left whole. */
  const shaped = new Map<LeafUse, { rings: Seg[][]; open: Seg[] | null; fitted: boolean }>();
  for (const u of leaves) {
    const curve = u.leaf.type === "ellipse" || u.leaf.type === "spline" ? u.leaf : null;
    if (curve) {
      // Its ends where S1 chained them, so it still meets its neighbours exactly.
      const own = [...u.rings.flat(), ...u.spans].map(segOf)[0];
      const f = own ? fitCurve(curve, tolerance, own.a, own.b) : null;
      if (!f) {
        failed++;
        continue;
      }
      curves++;
      arcs += f.spans.length;
      deviation = Math.max(deviation, f.deviation);
      const segs = fromFit(f.spans);
      shaped.set(u, f.closed ? { rings: [segs], open: null, fitted: true } : { rings: [], open: segs, fitted: true });
      continue;
    }
    const open = u.spans.length ? [...u.spans].sort((p, q) => p.span - q.span).map(segOf) : null;
    shaped.set(u, { rings: u.rings.map((r) => r.map(segOf)), open, fitted: false });
  }

  // ── S4: every stretch lying along another removed. ──────────────────────
  const runs: Run[] = [];
  const owners: LeafUse[] = [];
  for (const u of leaves) {
    const sh = shaped.get(u);
    if (!sh) continue;
    for (const segs of sh.rings) {
      runs.push({ closed: true, segs });
      owners.push(u);
    }
    if (sh.open) {
      runs.push({ closed: false, segs: sh.open });
      owners.push(u);
    }
  }
  const { results, merges } = mergeRuns(runs, first.tolerance.near);

  const fit: CurveFitReport = { tolerance, curves, arcs, deviation, failed };
  if (!curves && !merges.length) return { entities: null, fit, merges };

  // ── The entities to check again, leaf by leaf. ──────────────────────────
  const touched = new Set<LeafUse>();
  results.forEach((r, i) => {
    if (r.kind !== "same") touched.add(owners[i]);
  });
  const byTop = new Map(selection.map((e) => [e.id, e]));
  const entities: Entity[] = [];
  let n = 0;
  const idFor = (u: LeafUse): EntityId => `${PREP_PREFIX}${++n}:${u.top}`;
  const colourOf = (u: LeafUse): Entity["color"] => {
    if (u.leaf.color !== BY_BLOCK) return u.leaf.color;
    const top = byTop.get(u.top)?.color;
    return top === undefined || top === BY_BLOCK ? BY_LAYER : top;
  };
  const verticesOf = (segs: readonly Seg[], closed: boolean): PolyVertex[] => {
    const out: PolyVertex[] = segs.map((g) => ({ x: g.a.x, y: g.a.y, bulge: g.bulge }));
    const last = segs[segs.length - 1].b;
    if (!closed) out.push({ x: last.x, y: last.y, bulge: 0 });
    return out;
  };
  const emit = (u: LeafUse, segs: readonly Seg[], closed: boolean): void => {
    if (!segs.length) return;
    const e = makePolyline(idFor(u), verticesOf(segs, closed), closed, u.leaf.layerId);
    entities.push({ ...e, color: colourOf(u) });
  };
  for (const u of leaves) {
    const sh = shaped.get(u);
    if (!sh || (!sh.fitted && !touched.has(u))) {
      // Unchanged: the drafter's own entity, or a copy of the placed leaf.
      entities.push(selected.has(u.leaf) ? u.leaf : ({ ...u.leaf, id: idFor(u), color: colourOf(u) } as Entity));
      continue;
    }
    runs.forEach((run, i) => {
      if (owners[i] !== u) return;
      const r = results[i];
      if (r.kind === "removed") return;
      if (r.kind === "cut") for (const chain of r.chains) emit(u, chain, false);
      else emit(u, run.segs, run.closed);
    });
  }
  return { entities, fit, merges };
}

/* ─────────────────────────────────────────────────────────────── healing */

/**
 * Which loose ends to bridge.
 *
 * ⚠⚠ **THE RULE: a loose end is bridged only to the ONE other loose end within
 * the tolerance, and only when that end has no other candidate either.** Two
 * candidates is a choice, and a choice about where a cut goes is the drafter's —
 * so both are left open and named. This is also what keeps a stray segment
 * shorter than the tolerance from being "healed" into a sliver: its own other end
 * is a candidate too, so its ends are ambiguous and it is reported, not closed.
 *
 * A chain's own two ends are candidates like any other — that is how a single
 * outline left open by 0.05 closes on itself.
 *
 * ⚠ Only LOOSE ends: an end at a branch has three or more pieces meeting and is
 * S1's to report, not ours to pick a way out of.
 */
function chooseBridges(
  check: ProfileCheck,
  tol: number,
): { bridges: Bridge[]; lines: Entity[]; ambiguous: Point[] } {
  interface End {
    readonly at: Point;
    readonly layerId: LayerId;
  }
  const ends: End[] = [];
  for (const c of check.open) {
    const firstPiece = c.pieces[0];
    const lastPiece = c.pieces[c.pieces.length - 1];
    if (c.start.kind === "loose") ends.push({ at: c.start.at, layerId: firstPiece.leaf.layerId });
    if (c.end.kind === "loose") ends.push({ at: c.end.at, layerId: lastPiece.leaf.layerId });
  }
  if (!(tol > 0) || ends.length < 2) return { bridges: [], lines: [], ambiguous: [] };

  // Candidates within `tol`, by a sweep on x so a drawing of ten thousand open
  // lines is not a hundred million distance tests.
  const order = ends.map((_, i) => i).sort((i, j) => ends[i].at.x - ends[j].at.x);
  const near: number[][] = ends.map(() => []);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    for (let m = k + 1; m < order.length; m++) {
      const j = order[m];
      if (ends[j].at.x - ends[i].at.x > tol) break;
      if (dist(ends[i].at, ends[j].at) <= tol) {
        near[i].push(j);
        near[j].push(i);
      }
    }
  }

  const bridges: Bridge[] = [];
  const lines: Entity[] = [];
  const ambiguous: Point[] = [];
  near.forEach((cands, i) => {
    if (cands.length > 1) ambiguous.push(ends[i].at);
    if (cands.length !== 1) return;
    const j = cands[0];
    // Each pair once, and only when the choice is mutual.
    if (j < i || near[j].length !== 1) return;
    const from = ends[i].at;
    const to = ends[j].at;
    bridges.push({ from, to, size: dist(from, to) });
    lines.push(makeLine(`${BRIDGE_PREFIX}${bridges.length}`, from, to, ends[i].layerId));
  });
  return { bridges, lines, ambiguous };
}

/* ─────────────────────────────────────────────────────────────── refusing */

/**
 * ⚠⚠ **THE REFUSAL RULE.** Refused — nothing written — when the laser would cut
 * the wrong thing and not say so:
 *
 * - **A closed outline that crosses itself.** It has no inside, so neither a
 *   direction nor (S6) a kerf side exists for it.
 * - **Two closed outlines that meet, cross or run along each other.** Part or
 *   hole is decided by nesting, and S1 says plainly that where contours touch
 *   the depth is not the thing to read. A duplicate outline is this case too:
 *   the laser cuts it twice. So is a shared edge between two parts.
 * - **A block reference scaled differently in X and Y.** S1 cannot open it
 *   faithfully, so its outlines would be MISSING from a file whose drafter can
 *   see them on screen — a part cut without its holes.
 * - **Nothing to cut.** An empty cut file is not an answer.
 *
 * **Written, and reported** — because the laser cuts them exactly as drawn and
 * the drafter can see the result: open paths (a gap above the tolerance, a score
 * line), branches, overlaps and crossings that involve an open path, faceted arcs,
 * and everything S1 names as not linework (text, dimensions, hatches, images…),
 * which is LEFT OUT and listed.
 */
function refusalsOf(check: ProfileCheck): Refusal[] {
  const out: Refusal[] = [];
  if (!check.contours.length && !check.open.length) out.push({ kind: "nothingToCut", at: null });
  for (const c of check.contours) {
    if (c.selfCrossings.length) out.push({ kind: "selfCrossing", at: c.selfCrossings[0] });
  }
  for (const x of check.crossings) {
    if (x.paths.every((r) => r.kind === "contour")) out.push({ kind: "contourCrossing", at: x.at });
  }
  const owner = pieceOwners(check);
  for (const o of check.overlaps) {
    if (owner.get(o.a)?.kind === "contour" && owner.get(o.b)?.kind === "contour") {
      out.push({ kind: "contourOverlap", at: o.at });
    }
  }
  if (check.unexamined.some((u) => u.reason === "nonUniformScale")) out.push({ kind: "nonUniformScale", at: null });
  return out;
}

/** Which path each piece belongs to — by identity, which S1's findings keep. */
function pieceOwners(check: ProfileCheck): Map<ProfilePiece, { kind: "contour" | "open"; index: number }> {
  const out = new Map<ProfilePiece, { kind: "contour" | "open"; index: number }>();
  check.contours.forEach((c, index) => c.pieces.forEach((p) => out.set(p, { kind: "contour", index })));
  check.open.forEach((c, index) => c.pieces.forEach((p) => out.set(p, { kind: "open", index })));
  return out;
}

/* ──────────────────────────────────────────────────────────────── kerf */

/**
 * Step 5: every closed path offset HALF the kerf away from its material.
 *
 * ⚠⚠ **One side for both roles.** After step 4 a part runs anticlockwise and a
 * hole clockwise, so the material is on the LEFT of every closed path and the
 * beam's side is the right: outward for a part, inward for a hole. `kerfLoop`
 * offsets to the right — which is why this must come after normalising.
 *
 * ⚠⚠ **Open paths are NOT offset**, and that is a decision, not an omission. An
 * open path is a score, an etch or a cut line with no inside: there is no
 * material side to move away from, and the drafter drew where the beam's CENTRE
 * should run. It is written on its line, and the report says so.
 *
 * ⚠⚠ **Then S1 again, on what will be written.** Parts grow and holes shrink, so
 * two parts closer than the kerf now overlap, and a part nested in a hole can
 * meet the hole's wall. Those are the same faults S1 finds in a drawing — a cut
 * the laser makes twice, or a contour it cannot class — and they are refused the
 * same way, by the same detectors, rather than by a second rule written here.
 */
function applyKerf(
  paths: readonly CutPath[],
  kerf: number,
  lookups: ProfileLookups,
): { paths: CutPath[]; refusals: Refusal[] } {
  const half = kerf / 2;
  const refusals: Refusal[] = [];
  const out = paths.map((p): CutPath => {
    if (!p.closed) return p;
    const r = kerfLoop(p.vertices, half);
    if (!r.ok) {
      refusals.push({ kind: "narrowFeature", at: r.narrow.at, width: r.narrow.width });
      return p;
    }
    return { ...p, vertices: r.vertices, at: { x: r.vertices[0].x, y: r.vertices[0].y } };
  });
  if (refusals.length) return { paths: out, refusals };

  // The re-check, on the offset paths as the file will hold them.
  const entities = out.map((p, i) => makePolyline(`${KERF_PREFIX}${i}`, p.vertices, p.closed, p.layerId));
  const again = checkProfiles(entities, lookups);
  for (const r of refusalsOf(again)) {
    if (r.at !== null) refusals.push({ kind: "kerfCrossing", at: r.at });
  }
  // ⚠⚠ **And the NESTING, not only the crossings.** A part drawn in a hole's
  // window with less than a kerf to spare grows right round the shrunken window:
  // nothing crosses, and the window is now INSIDE the part. Measured on a 19.9
  // insert in a 20 window at kerf 0.2 — the crossing detectors said nothing. A
  // path whose part-or-hole answer changed has run into another outline.
  if (!refusals.length) {
    for (const c of again.contours) {
      const id = c.pieces[0]?.entityId ?? "";
      const i = id.startsWith(KERF_PREFIX) ? Number(id.slice(KERF_PREFIX.length)) : -1;
      if (out[i] && out[i].role !== c.role) refusals.push({ kind: "kerfCrossing", at: out[i].at });
    }
  }
  return { paths: out, refusals };
}

/** A re-checked path's id: not an id any drawing mints. */
const KERF_PREFIX = "\u0000kerf:";

/* ─────────────────────────────────────────────────────────────── building */

/**
 * An open chain's pieces as a polyline's vertices, its last point included.
 *
 * ⚠ A piece with a bulge is ONE vertex carrying it — arcs stay arcs. An ellipse
 * or spline piece has none, so it is written as its tessellation at `near` — the
 * same `flatten` and tolerance S1 used for a closed contour's loop — with its two
 * ends pinned to the piece's own, so it still meets its neighbours exactly.
 */
function chainVertices(pieces: readonly ProfilePiece[], near: number): PolyVertex[] {
  const out: PolyVertex[] = [];
  for (const p of pieces) {
    out.push({ x: p.start.x, y: p.start.y, bulge: p.bulge ?? 0 });
    if (p.bulge !== null) continue;
    const path = flatten(p.leaf, near)[0] ?? [];
    const ordered = p.reversed ? [...path].reverse() : path;
    for (const q of ordered.slice(1, -1)) out.push({ x: q.x, y: q.y, bulge: 0 });
  }
  const last = pieces[pieces.length - 1].end;
  out.push({ x: last.x, y: last.y, bulge: 0 });
  return out;
}

/**
 * A path's layer and colour, from its pieces.
 *
 * ⚠ **The drafter's own layer, passed through** (CAM_SCOPE §1's default: layers
 * are the operations). A path joined from pieces on two layers has no one
 * answer; it takes its first drawn piece's and says so. A colour set `ByBlock`
 * inside a block takes the selected reference's, which is what is drawn.
 */
function cutPath(
  pieces: readonly ProfilePiece[],
  vertices: readonly PolyVertex[],
  closed: boolean,
  role: CutPath["role"],
  reversed: boolean,
  faceted: boolean,
  byId: ReadonlyMap<EntityId, Entity>,
): CutPath {
  const drawn = pieces.filter((p) => !isBridge(p.entityId));
  const lead = drawn[0] ?? pieces[0];
  let color = lead.leaf.color;
  if (color === BY_BLOCK) {
    const top = byId.get(lead.entityId)?.color;
    color = top === undefined || top === BY_BLOCK ? BY_LAYER : top;
  }
  return {
    vertices,
    closed,
    role,
    layerId: lead.leaf.layerId,
    color,
    reversed,
    faceted,
    mixedLayers: new Set(drawn.map((p) => p.leaf.layerId)).size > 1,
    at: { x: vertices[0].x, y: vertices[0].y },
  };
}

/* ──────────────────────────────────────────────────────────────── writing */

/**
 * Step 6: the paths as a DXF, by the existing writer.
 *
 * ⚠⚠ **A Drawing of their own, and `exportDxf` unchanged.** The writer takes a
 * drawing, so the cut file gets one holding exactly the paths — each a polyline,
 * arcs as bulges on both versions — and the source drawing's layers they use.
 * Everything the writer already does and reports (the version, `$INSUNITS`, R12's
 * missing unit, palette colours) applies as it does to DXFOUT, and DXFOUT itself
 * does not change by a byte.
 *
 * ⚠ Only the layers the paths USE, plus layer 0, which a DXF must have. An
 * operation layer with nothing on it is noise in laser software's layer list.
 */
export function writeProfileDxf(
  paths: readonly CutPath[],
  sourceLayers: readonly Layer[],
  name: string,
  version: DxfVersion,
  unit: BaseUnit,
): { text: string; report: DxfExportReport } {
  const out = new Drawing("cam-profiles", name);
  const used = new Set<LayerId>([DEFAULT_LAYER_ID, ...paths.map((p) => p.layerId)]);
  const zero = sourceLayers.find((l) => l.id === DEFAULT_LAYER_ID) ?? defaultLayers()[0];
  const layers = [zero, ...sourceLayers.filter((l) => l.id !== DEFAULT_LAYER_ID && used.has(l.id))];
  // ⚠ A path on a layer the source no longer has would name a layer the file
  // never defines; it is written on layer 0 instead of on nothing.
  const known = new Set(layers.map((l) => l.id));
  out.setLayers(layers);
  paths.forEach((p, i) => {
    const e = makePolyline(`p${i + 1}`, p.vertices, p.closed, known.has(p.layerId) ? p.layerId : DEFAULT_LAYER_ID);
    out.add({ ...e, color: p.color });
  });
  return exportDxf(out, version, unit);
}
