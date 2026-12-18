/**
 * Roofs (spec.md §6.2) — **Phase 4.**
 *
 * **NEW in Build.** The last element Phase 4's exit gate names, and the third to be drawn as a
 * boundary rather than a location line (§6.1's floor and §9.1's room are the others).
 *
 * ⚠ **The hard part is not here.** `roof/skeleton.ts` turns a footprint and a set of per-edge
 * slopes into hips, ridges and verges; this file decides what a roof *is* — its parameters, its
 * eave line, and what it reports when the skeleton cannot resolve. Keeping the two apart is what
 * lets the solver be tested against arithmetic a reader can check rather than against a model.
 *
 * ⚠ **§6.2 SPECIFIES NO LAYER STRUCTURE FOR A ROOF, and that silence is not filled here.** §4.2
 * gives a wall a stack and §6.1 gives a floor *"layer structure like a wall's"*; §6.2 says
 * nothing at all. A roof therefore has a single `thickness`, and whether it gains a stack is a
 * **spec question** rather than an implementation one — inventing one would put a build-up into
 * §11.6's poché that nobody specified, and `spec.md`'s own header calls a missing section a
 * blocker rather than a licence.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { ParameterValue } from "./parameter";
import { normalisedBoundary, signedArea } from "./floor";
import { isConflict, roofSkeleton, type RoofEdge, type SkeletonResult } from "./roof/skeleton";
import { toLocal } from "../../engine/scene/solid";
import { EXTRUSION_PROFILES, extrusionSection, type ExtrusionProfile } from "./roof/extrusion";
import { TRIM_EDGE_PARAMETER } from "./roof/trim";

/** The default pitch every edge takes unless it says otherwise. Type-level. */
export const SLOPE_PARAMETER = "slope";
/** §6.2's overhang, measured horizontally out from the boundary. Type-level. */
export const OVERHANG_PARAMETER = "overhang";
/** How thick the roof build-up is. Type-level — see the header on why it is one number. */
export const THICKNESS_PARAMETER = "thickness";
/**
 * §6.2's *"per-edge slope definitions"*, as JSON.
 *
 * ⚠ **Instance-level, unlike the default slope**, and the split is §1.2's: *"200 mm blockwork"*
 * is a type and *"the north edge of this roof is a gable"* is a fact about this roof. Two roofs
 * of one type on one building routinely gable different edges.
 *
 * ⚠ **Opaque JSON in a parameter, on `layers`' precedent and for B9's reason** — *"Rust owns the
 * schema, TypeScript owns element parameters as opaque JSON."* A per-edge column in SQLite would
 * put the shape of a roof's edge list into the Rust side, and adding a per-edge overhang later
 * would then be a two-language change.
 */
export const EDGE_SLOPES_PARAMETER = "edgeSlopes";

/**
 * §6.2's second construction: **an extrusion roof's section.**
 *
 * ⚠ **Which construction a roof is comes from its LOCATION, not from a mode flag** — a boundary
 * makes a footprint roof and a line makes an extrusion roof. A flag that could disagree with the
 * geometry is a second source of truth for a question the geometry already answers, and the day
 * they disagree the roof draws one thing and schedules another.
 */
export const PROFILE_PARAMETER = "profile";
export const SPAN_PARAMETER = "span";
export const RISE_PARAMETER = "rise";

export const DEFAULT_SPAN = 6000;
export const DEFAULT_RISE = 1800;

/** Which of §6.2's two constructions this roof is, from its location. */
export function roofConstruction(element: Element): "footprint" | "extrusion" | null {
  const loc = element.location;
  if (loc?.kind === "boundary") return "footprint";
  if (loc?.kind === "line") return "extrusion";
  return null;
}

/** The section shape an extrusion roof is swept from. */
export function readProfile(value: ParameterValue): ExtrusionProfile {
  return typeof value === "string" && (EXTRUSION_PROFILES as readonly string[]).includes(value)
    ? (value as ExtrusionProfile)
    : "mono";
}

/**
 * Everything an extrusion roof needs to be swept, or null if it is not one.
 *
 * ⚠ **The path is the roof's location LINE and the section is perpendicular to it**, so a
 * drafter draws the direction the barrel runs and the section follows. Drawing the section
 * instead would mean the length came from a parameter and the drawn line meant nothing — which
 * is the failure §7.1's stair records: *"a length that meant nothing would make dragging a
 * stair's end do nothing, which reads as a broken tool."*
 */
export function resolveExtrusionRoof(
  model: ElementModel,
  element: Element,
): {
  readonly start: Point;
  readonly end: Point;
  readonly section: Point[];
  readonly span: number;
  readonly rise: number;
} | { refusal: string } | null {
  const loc = element.location;
  if (loc?.kind !== "line") return null;
  const length = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
  if (!(length > 1e-6)) {
    return { refusal: `Roof ${element.id} has no length to sweep along.` };
  }
  const span = numberOr(element.parameters[SPAN_PARAMETER] ?? null, DEFAULT_SPAN);
  const rise = numberOr(element.parameters[RISE_PARAMETER] ?? null, DEFAULT_RISE, true);
  const profile = readProfile(element.parameters[PROFILE_PARAMETER] ?? null);
  const section = extrusionSection(profile, span, rise, roofThickness(model, element));
  if (section.length < 3) {
    return { refusal: `Roof ${element.id}'s section has no area — check its span and thickness.` };
  }
  return { start: loc.start, end: loc.end, section, span, rise };
}

/** 30° — a common pitch, and steep enough that a default roof reads as a roof. */
export const DEFAULT_SLOPE = Math.PI / 6;
export const DEFAULT_OVERHANG = 300;
export const DEFAULT_THICKNESS = 250;

function numberOr(value: ParameterValue, fallback: number, allowZero = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < 0) return fallback;
  return value === 0 && !allowZero ? fallback : value;
}

/** The roof's default pitch, in radians. */
export function roofSlope(model: ElementModel, element: Element): number {
  return numberOr(model.type(element.typeId)?.values[SLOPE_PARAMETER] ?? null, DEFAULT_SLOPE);
}

/** §6.2's overhang — how far the eave projects beyond the boundary, horizontally. */
export function roofOverhang(model: ElementModel, element: Element): number {
  return numberOr(
    model.type(element.typeId)?.values[OVERHANG_PARAMETER] ?? null,
    DEFAULT_OVERHANG,
    true,
  );
}

export function roofThickness(model: ElementModel, element: Element): number {
  return numberOr(model.type(element.typeId)?.values[THICKNESS_PARAMETER] ?? null, DEFAULT_THICKNESS);
}

/**
 * Read the per-edge slopes, one per boundary edge.
 *
 * ⚠ **`null` means "the type's default" and `0` means "a GABLE", and they are different
 * answers.** Collapsing them — treating a missing entry as flat — would gable every edge nobody
 * had touched, which is a roof nobody drew. A malformed entry reads as `null`, on the same
 * per-row leniency `readLayers` uses: one bad edge must not cost a roof.
 */
export function readEdgeSlopes(value: ParameterValue, edgeCount: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: edgeCount }, () => null);
  if (typeof value !== "string" || !value.trim()) return out;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return out;
  }
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < Math.min(edgeCount, raw.length); i++) {
    const v = raw[i];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < Math.PI / 2) out[i] = v;
  }
  return out;
}

export function writeEdgeSlopes(slopes: readonly (number | null)[]): string {
  return JSON.stringify(slopes);
}

/**
 * The eave outline — §6.2's boundary pushed out by the overhang.
 *
 * ⚠ **Offset OUTWARD, which is why the sign matters and is asserted rather than assumed.** The
 * boundary a drafter sketches is the wall line; the eave is beyond it. Getting the sign backwards
 * gives a roof that is *smaller* than the building it covers, which reads in plan as a drawing
 * error rather than as a modelling one and would be blamed on the sketch.
 *
 * ⚠ **A naive per-edge offset, and its limits are stated:** each edge is pushed out along its own
 * outward normal and consecutive edges are re-intersected. That is exact for a convex outline and
 * it is all this needs, because `roof/skeleton.ts` refuses a reflex footprint anyway — a *mitred*
 * offset is only wrong where the outline turns back on itself.
 */
export function eaveRing(boundary: readonly Point[], overhang: number): Point[] {
  const ring = normalisedBoundary(boundary);
  if (ring.length < 3 || !(overhang > 0)) return ring;

  const lines = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const d = { x: q.x - p.x, y: q.y - p.y };
    const len = Math.hypot(d.x, d.y);
    // ⚠ The ring is counter-clockwise (`normalisedBoundary` guarantees it), so the interior is to
    // the LEFT of each edge and OUTWARD is to the right.
    const outward = { x: d.y / len, y: -d.x / len };
    return {
      p: { x: p.x + outward.x * overhang, y: p.y + outward.y * overhang },
      d: { x: d.x / len, y: d.y / len },
    };
  });

  const out: Point[] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[(i - 1 + lines.length) % lines.length];
    const b = lines[i];
    const det = a.d.x * b.d.y - a.d.y * b.d.x;
    if (Math.abs(det) < 1e-12) {
      // Collinear edges: the offset corner is just the offset point.
      out.push({ ...b.p });
      continue;
    }
    const dx = b.p.x - a.p.x;
    const dy = b.p.y - a.p.y;
    const t = (dx * b.d.y - dy * b.d.x) / det;
    out.push({ x: a.p.x + a.d.x * t, y: a.p.y + a.d.y * t });
  }
  return out;
}

/**
 * One roof face, placed in space — everything a tilted extrusion needs and nothing else.
 *
 * ⚠ **A roof plane is a TILTED EXTRUSION, which is the one construction the vendored engine
 * already has for this.** `SolidEntityFields.tilt` is a quaternion applied after the plan
 * bearing (`engine/scene/solid.ts`), and §16.13 added it for exactly this shape of problem —
 * *"EXTRUDE's Direction could not push a profile anywhere but along Z."* A roof face is a
 * profile pushed along its own plane's normal, so nothing new is needed in `engine/`, which is
 * B2 holding: the element layer places a solid, it does not teach the engine what a roof is.
 */
export interface RoofFace {
  /** Which footprint edge's plane this is. */
  readonly edge: number;
  /** Where the local frame sits, in plan. The start of the eave. */
  readonly at: Point;
  /** The eave's bearing — the local x axis runs along it. */
  readonly rotation: number;
  /** Radians about the eave, tipping the local +y up the slope. */
  readonly pitch: number;
  /**
   * The face in its OWN plane: x along the eave, y **up the slope**.
   *
   * ⚠ **y is the TRUE slope length, not the plan distance** — `d / cos θ`. A profile drawn at
   * plan distances and then tilted would come out short by exactly that factor, which is a roof
   * that looks right in plan and is too small in section. At 45° it is short by 30%.
   */
  readonly loop: Point[];
  readonly thickness: number;
}

/**
 * Every face of a solved roof, ready to place.
 *
 * ⚠ **A face with no area is dropped** — a gable's two corners slide along the gable line and
 * meet on it, so it defines no plane. Emitting a degenerate solid there would put a
 * zero-thickness sliver into the model, and every quantity taken off it afterwards would count
 * a roof plane nobody built.
 */
export function roofFaces(
  model: ElementModel,
  element: Element,
  solved: ResolvedRoof,
): RoofFace[] {
  if (isConflict(solved.skeleton)) return [];
  const eaves = solved.eaves;
  const perEdge = readEdgeSlopes(element.parameters[EDGE_SLOPES_PARAMETER] ?? null, eaves.length);
  const fallback = roofSlope(model, element);
  const out: RoofFace[] = [];

  solved.skeleton.faces.forEach((face, i) => {
    if (face.length < 3) return;
    const pitch = perEdge[i] === null ? fallback : (perEdge[i] as number);
    // A gable defines no plane, and `faces` should already be empty for one. Belt and braces:
    // a zero pitch here would divide the loop by cos 0 and quietly emit a flat lid.
    if (!(pitch > 0)) return;

    const a = eaves[i];
    const b = eaves[(i + 1) % eaves.length];
    const bearing = Math.atan2(b.y - a.y, b.x - a.x);
    // ⚠ `toLocal` gives x along the eave and y along its LEFT normal, which for a
    // counter-clockwise ring is the inward one — so y is the plan distance in from the eave,
    // and stretching it by `1 / cos θ` is what turns it into a distance up the roof.
    const stretch = 1 / Math.cos(pitch);
    const loop = toLocal(a, bearing, face).map((p) => ({ x: p.x, y: p.y * stretch }));

    out.push({
      edge: i,
      at: { x: a.x, y: a.y },
      rotation: bearing,
      pitch,
      loop,
      thickness: solved.thickness,
    });
  });
  return out;
}

/** Everything a roof resolved to, or why it did not. */
export interface ResolvedRoof {
  /** The eave outline — the boundary plus the overhang. */
  readonly eaves: Point[];
  readonly skeleton: SkeletonResult;
  /** Height of the eave line above the roof's level. */
  readonly eaveHeight: number;
  readonly thickness: number;
}

/**
 * Solve a roof (§6.2), or say why it cannot be solved.
 *
 * ⚠ **Everything here is DERIVED and none of it is stored** — invariant 1, and §7.1's stair makes
 * the same promise for the same reason. Move the boundary and the ridge moves with it, because
 * there is no second copy of where the ridge was.
 */
export function resolveRoof(
  model: ElementModel,
  element: Element,
): ResolvedRoof | { refusal: string } {
  const loc = element.location;
  if (!loc || loc.kind !== "boundary") {
    return {
      refusal:
        `Roof ${element.id} has no boundary sketch to build from` +
        (loc?.kind === "line"
          ? ` — it has a line, which makes it an EXTRUSION roof rather than a footprint one`
          : loc
            ? ` — it has a ${loc.kind} location, which is a wall's shape, not a roof's`
            : ""),
    };
  }
  const ring = normalisedBoundary(loc.points);
  if (ring.length < 3) {
    return {
      refusal: `A roof needs at least three boundary corners — this has ${ring.length}.`,
    };
  }
  if (Math.abs(signedArea(ring)) < 1e-6) {
    return { refusal: `This roof's boundary encloses no area — its corners are collinear.` };
  }

  const eaves = eaveRing(ring, roofOverhang(model, element));
  const perEdge = readEdgeSlopes(element.parameters[EDGE_SLOPES_PARAMETER] ?? null, eaves.length);
  const fallback = roofSlope(model, element);
  const edges: RoofEdge[] = perEdge.map((s) => ({ slope: s === null ? fallback : s }));

  return {
    eaves,
    skeleton: roofSkeleton(eaves, edges),
    // ⚠ The eave sits AT the level, and the roof rises from it. §6.2 does not say where a roof's
    // boundary sits in its thickness, so nothing here pretends to know: this is the same
    // question §6.1's `FLOOR_ALIGNMENTS` answers for a floor, and it is unanswered for a roof.
    eaveHeight: 0,
    thickness: roofThickness(model, element),
  };
}

/**
 * How high the roof surface is over a plan point, or **null** if the point is not under it.
 *
 * ⚠ **`null` and `0` are different answers and must not collapse.** Zero is the eave — a real
 * height, at the edge of the roof. Null is *"this point has no roof over it"*, and a wall told
 * zero where the answer is null would be cut down to nothing at its own base.
 *
 * ⚠ **Measured from the FACE that covers the point, not from the nearest eave.** The faces tile
 * the footprint (`SolvedRoof.faces`), so exactly one covers any interior point, and its plane is
 * the only one whose height is the roof there. Taking the nearest eave instead would be right on
 * a simple hip and wrong across every valley — which is the half of a roof that has two answers.
 */
export function roofHeightAt(
  model: ElementModel,
  element: Element,
  p: Point,
): number | null {
  const solved = resolveRoof(model, element);
  if ("refusal" in solved || isConflict(solved.skeleton)) return null;
  const eaves = solved.eaves;
  const perEdge = readEdgeSlopes(element.parameters[EDGE_SLOPES_PARAMETER] ?? null, eaves.length);
  const fallback = roofSlope(model, element);

  for (let i = 0; i < solved.skeleton.faces.length; i++) {
    const face = solved.skeleton.faces[i];
    if (face.length < 3 || !withinFace(face, p)) continue;
    const pitch = perEdge[i] === null ? fallback : (perEdge[i] as number);
    if (!(pitch > 0)) return solved.eaveHeight;
    const a = eaves[i];
    const b = eaves[(i + 1) % eaves.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    // Distance in from the eave, along its inward normal. The ring is counter-clockwise, so
    // the inward normal is the LEFT one.
    const inward = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    const d = (p.x - a.x) * inward.x + (p.y - a.y) * inward.y;
    return solved.eaveHeight + Math.max(0, d) * Math.tan(pitch);
  }
  return null;
}

/** Point in polygon, counting the boundary as in — a wall legitimately runs along an eave. */
function withinFace(face: readonly Point[], p: Point): boolean {
  const skin = 1e-6;
  for (let i = 0; i < face.length; i++) {
    const a = face[i];
    const b = face[(i + 1) % face.length];
    const ab = { x: b.x - a.x, y: b.y - a.y };
    const len2 = ab.x * ab.x + ab.y * ab.y;
    if (len2 <= 0) continue;
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2));
    if (Math.hypot(p.x - a.x - ab.x * u, p.y - a.y - ab.y * u) <= skin) return true;
  }
  let hit = false;
  for (let i = 0, j = face.length - 1; i < face.length; j = i++) {
    const a = face[i];
    const b = face[j];
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) hit = !hit;
    }
  }
  return hit;
}

/**
 * The roof's profile over a wall run — the shape a gable wall's top actually takes.
 *
 * Returns the height at each **breakpoint** along `a → b`, as `{ t, height }` with `t` in 0–1.
 *
 * ⚠ **Breakpoints, not samples.** The roof surface is piecewise linear and its creases are the
 * face boundaries, so evaluating where the run crosses one gives the profile **exactly**. A
 * fixed number of samples would round every ridge off by however much it missed the apex by,
 * and a gable wall whose peak is 40 mm low is a wall that does not meet its own roof.
 *
 * ⚠ **A run that leaves the roof reports `null` heights**, which the caller has to decide about
 * rather than being handed a zero. See `roofHeightAt`.
 */
export function roofProfileAlong(
  model: ElementModel,
  element: Element,
  a: Point,
  b: Point,
): { t: number; height: number | null }[] {
  const solved = resolveRoof(model, element);
  const cuts = new Set([0, 1]);
  if (!("refusal" in solved) && !isConflict(solved.skeleton)) {
    const d = { x: b.x - a.x, y: b.y - a.y };
    const addCrossing = (p: Point, q: Point): void => {
      // Where does a→b cross the segment p→q?
      const e = { x: q.x - p.x, y: q.y - p.y };
      const denom = d.x * e.y - d.y * e.x;
      if (Math.abs(denom) < 1e-12) return;
      const t = ((p.x - a.x) * e.y - (p.y - a.y) * e.x) / denom;
      const u = ((p.x - a.x) * d.y - (p.y - a.y) * d.x) / denom;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) cuts.add(t);
    };
    for (const face of solved.skeleton.faces) {
      for (let i = 0; i < face.length; i++) addCrossing(face[i], face[(i + 1) % face.length]);
    }
  }
  return [...cuts]
    .sort((x, y) => x - y)
    .map((t) => ({
      t,
      height: roofHeightAt(model, element, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
    }));
}

/**
 * Where a length of roof trim actually runs, in world space.
 *
 * ⚠ **Derived from the ROOF every regeneration, never stored** — §6.2's *"and follow them"*.
 * Move the roof, re-pitch an edge, change the overhang, and the fascia moves with it, because
 * there is no second copy of where it was. Same promise §6.2 makes for an attached wall, and
 * §7.1 for a stair's arithmetic.
 *
 * Returns null when the trim names an edge the roof does not have — which happens the moment
 * somebody redraws a roof with fewer corners, and is a report rather than a crash.
 */
export function resolveTrim(
  model: ElementModel,
  trim: Element,
): { start: Point; end: Point; roof: Element; edge: number } | { refusal: string } {
  const host = trim.host;
  if (host.kind !== "element") {
    return { refusal: `Roof trim ${trim.id} is not hosted on a roof.` };
  }
  const roof = model.element(host.id);
  if (!roof || roof.category !== "roof") {
    return { refusal: `Roof trim ${trim.id}'s roof has gone.` };
  }
  const solved = resolveRoof(model, roof);
  if ("refusal" in solved) return { refusal: `Roof trim ${trim.id}: ${solved.refusal}` };

  const raw = trim.parameters[TRIM_EDGE_PARAMETER];
  const edge = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : 0;
  const eaves = solved.eaves;
  if (!(edge >= 0 && edge < eaves.length)) {
    return {
      refusal:
        `Roof trim ${trim.id} hangs on edge ${edge}, and its roof has edges ` +
        `0–${eaves.length - 1}. Re-host it, or delete it.`,
    };
  }
  return { start: eaves[edge], end: eaves[(edge + 1) % eaves.length], roof, edge };
}

/**
 * The §0.6 report a roof owes, or null.
 *
 * ⚠ **`conflictingRoofEdges` is one of the `ISSUE_KINDS` that has sat there since Phase 1 with
 * nothing raising it.** This is its raiser. `ROADMAP.md`'s standing warning — *grep for a raiser
 * before believing in one* — is what this closes.
 */
export function roofConflict(
  model: ElementModel,
  element: Element,
): { message: string; edges: number[] } | null {
  const solved = resolveRoof(model, element);
  if ("refusal" in solved) return null;
  if (!isConflict(solved.skeleton)) return null;
  return {
    message: `Roof ${element.id}: ${solved.skeleton.conflict}`,
    edges: solved.skeleton.edges,
  };
}
