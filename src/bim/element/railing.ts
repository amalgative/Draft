/**
 * Railings (spec.md §7.3) — **Phase 4.**
 *
 * **NEW in Build.** §7.3 is three clauses and the third one is the feature:
 *
 * > *"Hosted on a stair, a ramp, a floor edge or a sketched path, and follow it. A railing type
 * > is a rail and baluster arrangement — profiles, heights, spacing pattern, posts at ends and
 * > corners. ⚠ Baluster spacing is **specified as a rule** (equal spacing at maximum centres, or
 * > fixed centres with a made-up bay) and not as a count, because that is how the item is
 * > actually specified and because the count changes every time the path does."*
 *
 * ⚠⚠ **THE SPACING RULE IS THE DELIVERABLE**, the way the tile grid was §6.3's. A railing that
 * stored a baluster count would be wrong the first time somebody dragged the stair it stands on
 * — and §7.3 says so out loud, which is unusual enough to be worth obeying literally. So nothing
 * here stores a position: `balusterCentres` is asked afresh every regeneration, from a bay length
 * that is itself derived from the host.
 *
 * ⚠ **"And follow it" is the same live link §6.2's `ATTACH` and its roof trim have.** Nothing
 * about where a railing runs is stored — not the path, not the bays, not the posts. Widen the
 * stair and the railing moves out; move the level above and the rake changes; redraw the floor
 * and the railing goes round the new boundary.
 *
 * ⚠ **NO CODE CHECK, and that is deliberate rather than forgotten.** §7.1 and §7.2 both specify
 * one and §0.6's table routes both to `codeCheckFailed`; **§7.3 specifies none, and §0.6's table
 * has no row for a railing.** A guard height and a 100 mm sphere gap are real AD K clauses and
 * would be easy to add here — which is exactly why the absence is written down instead: a
 * seventh entry in a six-row table is a promise the spec never made, and `ROADMAP.md` records it
 * as a spec question. See `spec.md` §0.6's own list before adding one.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { Parameters, ParameterValue } from "./parameter";
import { normalisedBoundary } from "./floor";
import { solveStair, solveStairGeometry } from "./stair";
import { solveRamp } from "./ramp";

/** Top of the handrail above the walking surface. Type-level — it is what the type IS. */
export const RAIL_HEIGHT_PARAMETER = "railHeight";
/** The handrail's own square section. Type-level. */
export const RAIL_SECTION_PARAMETER = "railSection";
/** §7.3's *"profiles"*, for the infill. Type-level. */
export const BALUSTER_WIDTH_PARAMETER = "balusterWidth";
/** §7.3's *"posts at ends and corners"* — their section. Type-level. */
export const POST_WIDTH_PARAMETER = "postWidth";
/**
 * The number the RULE is expressed in — a maximum under `equalAtMax`, an exact centre under
 * `fixedCentres`. Type-level.
 *
 * ⚠ **It is not a count and there is deliberately nowhere to put one.** §7.3's whole clause.
 */
export const BALUSTER_SPACING_PARAMETER = "balusterSpacing";
/** Which of §7.3's two rules this type is specified by. Type-level. */
export const SPACING_RULE_PARAMETER = "spacingRule";
/**
 * Which side of a stair's or a ramp's run the railing stands on. **Instance-level**, because two
 * flights of the same type routinely differ — one against a wall, one open.
 *
 * ⚠ Meaningless for a floor edge or a sketched path, which have no width to take a side of.
 */
export const RAILING_SIDE_PARAMETER = "railingSide";
/**
 * Which edge of a floor's boundary, when the railing guards only one. **Instance-level.**
 *
 * ⚠ **Absent means the WHOLE boundary**, and that default is the opposite of §6.2's roof trim,
 * which takes one edge and creates a second element for the next. The difference is §7.3's own
 * words: *"posts at ends and **corners**"*. A corner post only exists if a railing is allowed to
 * turn one, and four single-edge railings round a terrace produce eight end posts where four
 * corner posts belong.
 */
export const RAILING_EDGE_PARAMETER = "railingEdge";

/**
 * §7.3's two ways of specifying the infill, and there are exactly two because §7.3 names two.
 *
 * | | what it means | where the slack goes |
 * |---|---|---|
 * | `equalAtMax` | *"equal spacing at maximum centres"* — divide the bay into the fewest equal gaps that are all ≤ the number | shared out equally; every gap is the same and every gap is legal |
 * | `fixedCentres` | *"fixed centres with a made-up bay"* — set out at exactly the number from one end | the remainder, as one short bay at the far end |
 */
export const SPACING_RULES = ["equalAtMax", "fixedCentres"] as const;

export type SpacingRule = (typeof SPACING_RULES)[number];

export const SPACING_RULE_LABELS: Readonly<Record<SpacingRule, string>> = {
  equalAtMax: "Equal spacing at maximum centers",
  fixedCentres: "Fixed centers with a made-up bay",
};

export const RAILING_SIDES = ["left", "right", "both"] as const;

export type RailingSide = (typeof RAILING_SIDES)[number];

export const DEFAULT_RAIL_HEIGHT = 900;
export const DEFAULT_RAIL_SECTION = 50;
export const DEFAULT_BALUSTER_WIDTH = 20;
export const DEFAULT_POST_WIDTH = 50;
export const DEFAULT_BALUSTER_SPACING = 100;

/**
 * ⚠ **900 and 100 are STARTING NUMBERS, not a compliance claim**, and the distinction matters
 * more here than it would on a wall thickness. They are the figures a domestic balustrade is
 * usually drawn at, and nothing in this file checks them against anything — see the header. A
 * drafter changes them on the type; no message anywhere says they passed a code, because nothing
 * asked one.
 */

/** A point on a railing's path. `z` is the walking surface it stands on, in world elevation. */
export interface RailPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One run of railing, in order. Closed for a floor's whole boundary. */
export interface RailPath {
  readonly points: readonly RailPoint[];
  readonly closed: boolean;
}

/** The stretch between two posts. Always straight — see `railFrame`. */
export interface RailBay {
  readonly from: RailPoint;
  readonly to: RailPoint;
  /** ⚠ The **3D** length. See `railFrame`. */
  readonly length: number;
}

/** §7.3's *"rail and baluster arrangement"*, read off the type. */
export interface RailingArrangement {
  readonly railHeight: number;
  readonly railSection: number;
  readonly balusterWidth: number;
  readonly postWidth: number;
  readonly spacing: number;
  readonly rule: SpacingRule;
}

function numberOr(value: ParameterValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function readSpacingRule(value: unknown): SpacingRule {
  return typeof value === "string" && (SPACING_RULES as readonly string[]).includes(value)
    ? (value as SpacingRule)
    : "equalAtMax";
}

export function readRailingSide(value: unknown): RailingSide {
  return typeof value === "string" && (RAILING_SIDES as readonly string[]).includes(value)
    ? (value as RailingSide)
    : "left";
}

/**
 * The arrangement a type's values describe, with every gap filled by a default.
 *
 * ⚠ **Takes the VALUES, not the type or an element**, so `RAILINGTYPE` can seed its editor from
 * the same reader the emitter draws through. A second decoder in the command would mean the
 * dialogue opened showing an arrangement that was not the one on screen — the wrong-number
 * failure `FLOORTYPE` calls out at its own seeding line.
 */
export function arrangementOf(values: Parameters | undefined): RailingArrangement {
  return {
    railHeight: numberOr(values?.[RAIL_HEIGHT_PARAMETER], DEFAULT_RAIL_HEIGHT),
    railSection: numberOr(values?.[RAIL_SECTION_PARAMETER], DEFAULT_RAIL_SECTION),
    balusterWidth: numberOr(values?.[BALUSTER_WIDTH_PARAMETER], DEFAULT_BALUSTER_WIDTH),
    postWidth: numberOr(values?.[POST_WIDTH_PARAMETER], DEFAULT_POST_WIDTH),
    spacing: numberOr(values?.[BALUSTER_SPACING_PARAMETER], DEFAULT_BALUSTER_SPACING),
    rule: readSpacingRule(values?.[SPACING_RULE_PARAMETER]),
  };
}

/** This railing's arrangement, read off its type. */
export function railingArrangement(model: ElementModel, element: Element): RailingArrangement {
  return arrangementOf(model.type(element.typeId)?.values);
}

/**
 * ⚠⚠ **§7.3's SHARP CLAUSE, and the whole reason this module exists.** Where the balusters go in
 * one bay, as distances from the bay's start — **never how many.**
 *
 * ⚠ **`equalAtMax` must CEIL, and rounding is the failure that matters.** A 1000 bay at 100
 * maximum centres wants 10 gaps of 100. Round the division instead of ceiling it and a 1000 bay
 * at 300 gives 3 gaps of 333 — **wider than the maximum the type asked for**, which is the
 * generous direction: an infill that passes a rule it breaks. It is the same shape of mistake as
 * flattening §7.2's gradient bands, and it is pinned by its own test.
 *
 * ⚠ **`fixedCentres` measures from the START, so the made-up bay is at the FAR end.** Somebody
 * has to decide which end takes the slack — a railing whose short bay wandered between
 * regenerations would be a different drawing every time — and this is the convention a
 * setting-out dimension is read from.
 *
 * ⚠ **Exact multiples, never an accumulated `+= spacing`.** Over forty balusters the drift is
 * visible in a setting-out dimension, and it would make the last gap disagree with the first.
 */
export function balusterCentres(bay: number, rule: SpacingRule, spacing: number): number[] {
  if (!(bay > 0) || !(spacing > 0)) return [];
  const out: number[] = [];
  if (rule === "fixedCentres") {
    for (let i = 1; i * spacing < bay - 1e-9; i++) out.push(i * spacing);
    return out;
  }
  const gaps = Math.max(1, Math.ceil(bay / spacing - 1e-9));
  const step = bay / gaps;
  for (let i = 1; i < gaps; i++) out.push(i * step);
  return out;
}

const dist3 = (a: RailPoint, b: RailPoint): number =>
  Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** Whether `b` is a genuine turn between `a` and `c`, or just a point on a straight run. */
function turns(a: RailPoint, b: RailPoint, c: RailPoint): boolean {
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const v = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const cross = Math.hypot(
    u.y * v.z - u.z * v.y,
    u.z * v.x - u.x * v.z,
    u.x * v.y - u.y * v.x,
  );
  const scale = Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z);
  return scale > 0 && cross / scale > 1e-6;
}

/**
 * §7.3's *"posts at ends and corners"*, and the bays between them.
 *
 * ⚠ **A collinear vertex is NOT a corner and gets no post.** A boundary picked from four walls
 * can easily carry a redundant point on a straight run, and a post standing in the middle of a
 * straight length of railing is a fabrication error nobody drew. Dropping it is also what makes
 * every bay **straight**, which is what lets `balusterCentres` interpolate along it.
 *
 * ⚠⚠ **THE SPACING RULE APPLIES PER BAY, NOT OVER THE WHOLE PATH**, and that is the reading
 * §7.3's *"made-up bay"* forces: a corner post interrupts the run, so the infill either side of
 * it is set out separately. Applied end to end instead, a baluster would land wherever a corner
 * post already stands and the bay lengths would mean nothing.
 *
 * ⚠ **Bay lengths are measured in 3D, up the rake.** A stair railing's balusters are set out
 * along the string, not along the plan — using the plan length would space them *wider* than the
 * type asks for by exactly `1/cos(rake)`, which is the generous direction again: 15% at 30°.
 */
export function railFrame(path: RailPath): { posts: RailPoint[]; bays: RailBay[] } {
  const pts: RailPoint[] = [];
  for (const p of path.points) {
    const last = pts[pts.length - 1];
    if (!last || dist3(last, p) > 1e-9) pts.push(p);
  }
  // A closed ring whose last point repeats its first carries the closure in `closed`, not twice.
  if (path.closed && pts.length > 1 && dist3(pts[0], pts[pts.length - 1]) <= 1e-9) pts.pop();
  if (pts.length < 2) return { posts: pts, bays: [] };

  let posts: RailPoint[];
  if (path.closed) {
    posts = pts.filter((p, i) =>
      turns(pts[(i - 1 + pts.length) % pts.length], p, pts[(i + 1) % pts.length]),
    );
    // A ring with no turn at all is degenerate; keep its points rather than emitting nothing.
    if (posts.length < 2) posts = pts;
  } else {
    posts = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      if (turns(pts[i - 1], pts[i], pts[i + 1])) posts.push(pts[i]);
    }
    posts.push(pts[pts.length - 1]);
  }

  const bays: RailBay[] = [];
  const last = path.closed ? posts.length : posts.length - 1;
  for (let i = 0; i < last; i++) {
    const from = posts[i];
    const to = posts[(i + 1) % posts.length];
    const length = dist3(from, to);
    if (length > 1e-9) bays.push({ from, to, length });
  }
  return { posts, bays };
}

/** A point a fraction of the way along a bay. */
export function alongBay(bay: RailBay, distance: number): RailPoint {
  const t = bay.length > 0 ? distance / bay.length : 0;
  return {
    x: bay.from.x + (bay.to.x - bay.from.x) * t,
    y: bay.from.y + (bay.to.y - bay.from.y) * t,
    z: bay.from.z + (bay.to.z - bay.from.z) * t,
  };
}

/** Every baluster on this path, in order, already placed. */
export function balusters(bays: readonly RailBay[], arrangement: RailingArrangement): RailPoint[] {
  const out: RailPoint[] = [];
  for (const bay of bays) {
    for (const d of balusterCentres(bay.length, arrangement.rule, arrangement.spacing)) {
      out.push(alongBay(bay, d));
    }
  }
  return out;
}

/**
 * Where a railing runs — §7.3's four hosts, resolved LIVE.
 *
 * ⚠ **Returns a LIST**, because `side: "both"` on a stair is two runs of railing from one
 * element. Modelling that as two elements would make "put a handrail on this stair" two
 * commands and would let a drafter change one side's type and not the other, which is not what
 * a stair balustrade is.
 *
 * ⚠ **Nothing here reads a stored path.** A stair's is recomputed from `solveStair` — so it
 * carries the solved run rather than the drawn line's length, exactly as the stair's own
 * stringers do — and a floor's is its live boundary.
 */
export function railingPaths(
  model: ElementModel,
  element: Element,
): { paths: RailPath[] } | { refusal: string } {
  const base = model.level(element.level)?.elevation ?? 0;

  if (element.host.kind === "element") {
    const host = model.element(element.host.id);
    if (!host) {
      return { refusal: `Railing ${element.id} has no host to follow.` };
    }
    switch (host.category) {
      case "stair":
      case "ramp":
        return alongFlight(model, element, host, base);
      case "floor":
        return alongFloor(element, host, base);
      default:
        // ⚠ Refused BY NAME rather than silently drawing nothing. §7.3 lists four hosts; a
        // railing on a wall or a roof is a thing somebody tried, and the message is what tells
        // them it is not built rather than broken.
        return {
          refusal:
            `Railing ${element.id} is hosted on a ${host.category}, and hosts a railing ` +
            `on a stair, a ramp, a floor edge or a sketched path.`,
        };
    }
  }

  // §7.3's fourth host: a sketched path, standing on its own level.
  const loc = element.location;
  if (loc?.kind === "line") {
    return {
      paths: [
        {
          points: [
            { x: loc.start.x, y: loc.start.y, z: base },
            { x: loc.end.x, y: loc.end.y, z: base },
          ],
          closed: false,
        },
      ],
    };
  }
  if (loc?.kind === "boundary" || loc?.kind === "polyline") {
    // ⚠ **`normalisedBoundary` drops duplicates and is used for BOTH**, but the closure comes
    // from the curve's kind rather than from the points: a railing along two sides of a terrace
    // must not gain a third edge back to where it started.
    const ring = normalisedBoundary(loc.points);
    if (ring.length < 2) {
      return { refusal: `Railing ${element.id}'s sketched path has no length.` };
    }
    return {
      paths: [
        {
          points: ring.map((p) => ({ x: p.x, y: p.y, z: base })),
          closed: loc.kind === "boundary",
        },
      ],
    };
  }
  return {
    refusal:
      `Railing ${element.id} has neither a host to follow nor a path of its own ` +
      ` — draw one, or place it on a stair, a ramp or a floor.`,
  };
}

/**
 * A railing along a stair's or a ramp's run.
 *
 * ⚠ **The rake comes from the SOLVED rise, so moving the level above moves the handrail.** A
 * stored slope would be wrong the moment somebody changed a storey height, which is §7.1's own
 * argument for solving the arithmetic rather than typing it.
 *
 * ⚠ **The run comes from the SOLUTION, not from the drawn line** — the same choice the stair's
 * stringers make. They agree when the going came from the line and differ when a going or a
 * gradient was typed, and in that case the solved arithmetic is the truth.
 */
function alongFlight(
  model: ElementModel,
  element: Element,
  host: Element,
  base: number,
): { paths: RailPath[] } | { refusal: string } {
  const loc = host.location;
  if (!loc || loc.kind !== "line") {
    return { refusal: `Railing ${element.id}: its ${host.category} has no run line to follow.` };
  }
  const side = readRailingSide(element.parameters[RAILING_SIDE_PARAMETER]);

  // Multi-run stairs (L-shape / U-shape) emit continuous 3D paths across flights & landings.
  if (host.category === "stair") {
    const geomRes = solveStairGeometry(model, host);
    if ("refusal" in geomRes) return { refusal: geomRes.refusal };
    const geom = geomRes.geometry;
    if (geom.shape !== "straight" && geom.flights.length > 1) {
      const half = geom.solution.width / 2;
      const offsets = side === "both" ? [half, -half] : side === "right" ? [-half] : [half];
      return {
        paths: offsets.map((across) => {
          const pts: RailPoint[] = [];
          geom.flights.forEach((f) => {
            pts.push({
              x: f.start.x + f.normal.x * across,
              y: f.start.y + f.normal.y * across,
              z: f.baseZ,
            });
            pts.push({
              x: f.end.x + f.normal.x * across,
              y: f.end.y + f.normal.y * across,
              z: f.baseZ + f.riserCount * f.riserHeight,
            });
          });
          return { closed: false, points: pts };
        }),
      };
    }
  }

  const solved = host.category === "stair" ? solveStair(model, host) : solveRamp(model, host);
  if ("refusal" in solved) {
    // ⚠ Passed through rather than reworded. The stair already says *why* its rise is undecided
    // and names the fix; a railing restating it in its own words would be a second message about
    // one problem, and the two would drift.
    return { refusal: solved.refusal };
  }
  const s = solved.solution;
  const run = "run" in s ? s.run : s.going;
  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9) || !(run > 1e-9)) {
    return { refusal: `Railing ${element.id}: its ${host.category} has zero length.` };
  }
  const d = { x: dx / len, y: dy / len };
  // The LEFT normal, matching `emitStair`'s own frame so a railing at `+half` stands on the
  // same stringer the stair drew there.
  const n = { x: -d.y, y: d.x };
  const half = s.width / 2;

  const offsets = side === "both" ? [half, -half] : side === "right" ? [-half] : [half];
  return {
    paths: offsets.map((across) => ({
      closed: false,
      points: [
        { x: loc.start.x + n.x * across, y: loc.start.y + n.y * across, z: base },
        {
          x: loc.start.x + d.x * run + n.x * across,
          y: loc.start.y + d.y * run + n.y * across,
          // ⚠ The top of the flight, so the handrail RAKES with it. A flat railing over a stair
          // would meet the walking surface part-way up and stand 900 above nothing at the top.
          z: base + s.rise,
        },
      ],
    })),
  };
}

/** A railing on a floor edge (§7.3), or round the whole slab. */
function alongFloor(
  element: Element,
  host: Element,
  base: number,
): { paths: RailPath[] } | { refusal: string } {
  const loc = host.location;
  if (!loc || loc.kind !== "boundary") {
    return { refusal: `Railing ${element.id}: its floor has no boundary to follow.` };
  }
  const ring = normalisedBoundary(loc.points);
  if (ring.length < 3) {
    return { refusal: `Railing ${element.id}: its floor's boundary is not a boundary.` };
  }
  const at = element.parameters[RAILING_EDGE_PARAMETER];
  if (typeof at === "number" && Number.isFinite(at)) {
    const i = Math.round(at);
    if (i < 0 || i >= ring.length) {
      // ⚠ Reported rather than crashing or wrapping. Somebody redraws a floor with fewer
      // corners and the index goes out of range — §6.2's roof trim hit exactly this and the
      // answer there was the same: say which edge is gone.
      return {
        refusal:
          `Railing ${element.id} guards edge ${i} of its floor, which now has ` +
          `${ring.length} edges.`,
      };
    }
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    return {
      paths: [{ closed: false, points: [{ ...a, z: base }, { ...b, z: base }] }],
    };
  }
  return { paths: [{ closed: true, points: ring.map((p) => ({ ...p, z: base })) }] };
}

/**
 * Why this arrangement cannot make a railing, or null.
 *
 * ⚠ **A handrail no shallower than the railing is tall leaves nothing under it.** The balusters
 * run from the walking surface to the underside of the rail, so `railHeight - railSection` is
 * their length — and at zero or less the railing is a rail lying on the floor, which is not what
 * the numbers say it is. Refused with the arithmetic rather than drawn.
 */
export function railingRefusal(arrangement: RailingArrangement): string | null {
  if (arrangement.railHeight <= arrangement.railSection) {
    return (
      `a ${arrangement.railHeight} rail height with a ${arrangement.railSection} handrail ` +
      `section leaves nothing beneath it — the height is measured to the TOP ` +
      `of the handrail.`
    );
  }
  return null;
}

/** The length of every baluster and post: walking surface to the underside of the handrail. */
export function infillHeight(arrangement: RailingArrangement): number {
  return arrangement.railHeight - arrangement.railSection;
}
