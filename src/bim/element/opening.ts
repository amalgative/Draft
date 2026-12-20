/**
 * Openings and hosting — **Phase 2** (spec.md §5, plan.md §8).
 *
 * **NEW in Build.** This is where invariant 4 stops being a claim about the model and starts
 * being something you can see: *"Move a wall, its doors move; delete a wall, its doors go and
 * say so."*
 *
 * ⚠ **The CUT is a consequence, never an object** (§5.1): *"The wall is cut; the cut is a
 * consequence of the placement, never a separate object the user maintains."* So there is no
 * cut entity, no hole element and nothing to keep in step — a wall's emitted geometry is
 * computed from the openings hosted in it, every regeneration. That is the same discipline
 * B17 applies to issues and B7 to views, and it is what makes "survives moving every wall"
 * true by construction rather than by a synchronisation pass somebody has to remember.
 *
 * ⚠ **An opening is positioned along its host, and that IS a parameter** — unlike a wall's
 * location line, which `element.ts` explains cannot be one. A distance along a wall is a
 * number, it is what a drafter dimensions, and it is what §5.1 says is *"editable in place"*.
 *
 * ⚠ **What is NOT built, named rather than left to be found:**
 * - **Openings in floors and roofs** (§5.2 hosts them there too). Neither element exists yet
 *   — they are Phase 4 — so the code refuses a non-wall host by name rather than pretending.
 * - **A door or window replacing a curtain-wall panel** (§5.1's last line, §8). Curtain walls
 *   are Phase 4.
 * - **The door leaf and swing arc in plan.** A swing is a *representation*, and §11.5 makes
 *   representation a per-view detail level — views are Phase 3. The opening itself is drawn.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { LayerFunction, WallLayer } from "./wallType";

/** Where along its host the opening sits, measured to its CENTRE from the wall's start. */
export const DISTANCE_PARAMETER = "distance";
/** The opening's width — a TYPE parameter (§1.2 names "a door's leaf size" as one). */
export const WIDTH_PARAMETER = "width";
/** The opening's height, from its sill. Type-level, like the width. */
export const HEIGHT_PARAMETER = "height";
/** Height of the sill above the wall's base. Instance-level: one window may sit higher. */
export const SILL_PARAMETER = "sillHeight";
/** §5.1's mark — the number in the schedule and the tag. Instance-level. */
export const MARK_PARAMETER = "mark";
/** §5.1's two flips. */
export const FLIP_FACING_PARAMETER = "flipFacing";
export const FLIP_HAND_PARAMETER = "flipHand";

/**
 * §5.2's shaft: cuts every element it passes through, across levels.
 *
 * ⚠ **Which is exactly why it is its own thing rather than one hole per floor** (§5.2). An
 * opening that stopped at its own level would have to be re-cut, by hand, on every level a
 * riser passes — and the fifth one would be forgotten.
 */
export const SHAFT_PARAMETER = "shaft";

/** Categories that cut the element that hosts them (§5.1, §5.2). */
const CUTTING_CATEGORIES = new Set(["door", "window", "opening"]);

export function cutsItsHost(element: Element): boolean {
  return CUTTING_CATEGORIES.has(element.category);
}

/**
 * §5.3's reveal rule — **which layers wrap into the opening.**
 *
 * > *"Wall layers wrap into the opening according to their function, controlled by the wall
 * > type: wrap at inserts, wrap at ends, both, neither. **A finish that wraps and a core that
 * > stops is what a real reveal looks like in section**, and it is a property of the wall, not
 * > a drawing the user adds."*
 *
 * ⚠ **The spec gives the WHETHER (a wall-type setting) and one worked example of the WHICH.**
 * This is that example read as the rule: the layers that line a reveal are the ones that line
 * a wall — **finish and membrane** — and the ones that stop are the ones that carry or
 * insulate. A thermal layer that wrapped would put insulation across the face of a window
 * reveal, which is neither how it is built nor how it is drawn.
 *
 * ⚠ Recorded as a reading rather than asserted as the spec, so that if a project needs
 * per-layer control it is a settings change against a stated default, not an archaeology
 * problem.
 */
const WRAPPING_FUNCTIONS: ReadonlySet<LayerFunction> = new Set<LayerFunction>([
  "finish",
  "membrane",
]);

/** §5.3's wall-type setting. */
export const WRAPPING_PARAMETER = "wrapping";
export const WRAPPINGS = ["none", "inserts", "ends", "both"] as const;
export type Wrapping = (typeof WRAPPINGS)[number];

export function readWrapping(raw: unknown): Wrapping {
  return typeof raw === "string" && (WRAPPINGS as readonly string[]).includes(raw)
    ? (raw as Wrapping)
    : // ⚠ `none` is the default, deliberately. A wrapped reveal is a detail somebody chose;
      // defaulting to it would draw a return line into every opening in every project that
      // had never heard of the setting.
      "none";
}

/** Whether a wall type wraps its layers at an INSERT (a door or window), per §5.3. */
export function wrapsAtInserts(wrapping: Wrapping): boolean {
  return wrapping === "inserts" || wrapping === "both";
}

/** Whether a wall type wraps its layers at a FREE WALL END, per §5.3. */
export function wrapsAtEnds(wrapping: Wrapping): boolean {
  return wrapping === "ends" || wrapping === "both";
}

/**
 * Cap and return lines for free wall ends when `wrapping` includes `"ends"` or `"both"` (§5.3).
 *
 * Finish and membrane layers wrap cleanly across the exposed wall end, returning inward along
 * their inner boundary by their own thickness to meet the core.
 */
export function endWrapLines(
  wallLength: number,
  boundaries: readonly number[],
  layers: readonly WallLayer[],
  wrapping: Wrapping,
  freeStart: boolean,
  freeEnd: boolean,
): RevealLine[] {
  if (!wrapsAtEnds(wrapping) || layers.length < 2 || wallLength <= 0) return [];
  const ends: [number, number][] = [];
  if (freeStart) ends.push([0, 1]);
  if (freeEnd) ends.push([wallLength, -1]);
  if (ends.length === 0) return [];

  const lines: RevealLine[] = [];
  for (const [u, inward] of ends) {
    for (let j = 0; j < layers.length; j += 1) {
      const layer = layers[j]!;
      const outer = boundaries[j];
      const inner = boundaries[j + 1];
      if (outer === undefined || inner === undefined) continue;
      if (WRAPPING_FUNCTIONS.has(layer.function)) {
        const inset = Math.min(layer.thickness, wallLength * 0.25) * inward;
        lines.push({ fromU: u, fromV: outer, toU: u, toV: inner });
        lines.push({ fromU: u, fromV: inner, toU: u + inset, toV: inner });
        lines.push({ fromU: u + inset, fromV: outer, toU: u + inset, toV: inner });
      } else {
        lines.push({ fromU: u, fromV: outer, toU: u, toV: inner });
      }
    }
  }
  return lines;
}

/** How far a layer returns into the reveal — its own thickness, or nothing. */
export function revealInset(layer: WallLayer, wrapping: Wrapping): number {
  if (!wrapsAtInserts(wrapping)) return 0;
  return WRAPPING_FUNCTIONS.has(layer.function) ? layer.thickness : 0;
}

/**
 * An opening reduced to what the wall emitter needs: where it is along the wall, and the
 * vertical band it removes.
 */
export interface OpeningSpan {
  readonly elementId: string;
  readonly category: string;
  /** Distance along the host's location line to the opening's near jamb. */
  readonly from: number;
  /** …and to its far jamb. */
  readonly to: number;
  /** Height of the opening's sill above the host wall's base. */
  readonly sill: number;
  /** Height of its head above the host wall's base. */
  readonly head: number;
  /** §5.2 — cuts every element it passes through, across levels. */
  readonly shaft: boolean;
}

/** Read a number parameter, from the instance first and then the type (§1.2). */
function numberOf(
  model: ElementModel,
  element: Element,
  name: string,
  fallback: number,
): number {
  const instance = element.parameters[name];
  if (typeof instance === "number" && Number.isFinite(instance)) return instance;
  const type = model.type(element.typeId)?.values[name];
  if (typeof type === "number" && Number.isFinite(type)) return type;
  return fallback;
}

/** Default sizes, so an opening placed with no type still has a shape (§1.10's on-demand default). */
const DEFAULTS: Record<string, { width: number; height: number; sill: number }> = {
  door: { width: 900, height: 2100, sill: 0 },
  window: { width: 1200, height: 1200, sill: 900 },
  opening: { width: 900, height: 2100, sill: 0 },
};

/**
 * Every opening hosted in `wall`, as spans along its location line.
 *
 * ⚠ **Sorted by position, and CLAMPED to the wall.** An opening dragged past a shortened
 * wall's end would otherwise produce a cut outside the wall, which reads in plan as a wall
 * that stops early for no visible reason. Clamping keeps the drawing honest; §5.4's deletion
 * report is what handles the case where the host goes away entirely.
 */
export function openingsIn(model: ElementModel, wall: Element): OpeningSpan[] {
  const loc = wall.location;
  if (!loc) return [];
  let wallLength = 0;
  if (loc.kind === "line") {
    wallLength = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
  } else if (loc.kind === "arc") {
    wallLength = Math.abs(loc.endAngle - loc.startAngle) * loc.radius;
  } else {
    return [];
  }
  if (wallLength <= 0) return [];

  const spans: OpeningSpan[] = [];
  for (const element of model.elements()) {
    if (element.host.kind !== "element" || element.host.id !== wall.id) continue;
    if (!cutsItsHost(element)) continue;

    const defaults = DEFAULTS[element.category] ?? DEFAULTS.opening;
    const width = numberOf(model, element, WIDTH_PARAMETER, defaults.width);
    const height = numberOf(model, element, HEIGHT_PARAMETER, defaults.height);
    const sill = numberOf(model, element, SILL_PARAMETER, defaults.sill);
    const centre = numberOf(model, element, DISTANCE_PARAMETER, wallLength / 2);

    const half = Math.max(0, width) / 2;
    const from = Math.max(0, Math.min(wallLength, centre - half));
    const to = Math.max(0, Math.min(wallLength, centre + half));
    if (to - from <= 0) continue;

    spans.push({
      elementId: element.id,
      category: element.category,
      from,
      to,
      sill,
      head: sill + Math.max(0, height),
      shaft: element.parameters[SHAFT_PARAMETER] === true,
    });
  }
  // Deterministic (invariant 11): position first, then id for two openings at one place.
  return spans.sort((a, b) => a.from - b.from || a.elementId.localeCompare(b.elementId));
}

/** One straight line in the wall's own (along, across) frame, before it is placed in the world. */
export interface RevealLine {
  readonly fromU: number;
  readonly fromV: number;
  readonly toU: number;
  readonly toV: number;
}

/**
 * The lines a single opening's two reveals contribute (§5.3).
 *
 * **The jamb, per layer, stepped by whatever wraps.** A layer that does not wrap stops at the
 * structural opening; a layer that wraps turns the corner and lines the reveal, so its jamb
 * sits **inset into the opening by its own thickness** and a short return connects it back to
 * the layer behind. That step is what *"a finish that wraps and a core that stops"* looks
 * like when you draw it.
 *
 * ⚠ **With no wrapping this is one straight line across the wall at each jamb**, which is the
 * `none` case and is what most walls should draw.
 */
export function revealLines(
  span: OpeningSpan,
  boundaries: readonly number[],
  layers: readonly WallLayer[],
  wrapping: Wrapping,
): RevealLine[] {
  const lines: RevealLine[] = [];
  for (const [u, direction] of [
    [span.from, 1],
    [span.to, -1],
  ] as const) {
    for (let j = 0; j < layers.length; j += 1) {
      const outer = boundaries[j];
      const inner = boundaries[j + 1];
      if (outer === undefined || inner === undefined) continue;
      const inset = revealInset(layers[j], wrapping) * direction;
      lines.push({ fromU: u + inset, fromV: outer, toU: u + inset, toV: inner });
      if (inset !== 0) {
        // The return: along the layer's inner boundary, from the structural jamb to the
        // stepped one. Without it the stepped jamb would float, unattached to the wall.
        lines.push({ fromU: u, fromV: inner, toU: u + inset, toV: inner });
      }
    }
  }
  return lines;
}

/**
 * §5.4 — what deleting a host owes the user.
 *
 * The count itself is `element.ts`'s `hostDeletionReport`; this is the check that a caller
 * has one to show. ⚠ **An Event, not an issue** (§0.6, B17): shown at the moment and not
 * filed, because the model is correct afterwards and undo is the remedy. Filing it would put
 * a resolved thing in a register of unresolved ones.
 */
export function hostedOpenings(model: ElementModel, hostId: string): Element[] {
  return model
    .elements()
    .filter((e) => e.host.kind === "element" && e.host.id === hostId && cutsItsHost(e));
}

/**
 * Where an opening sits in the world, for a marker or a tag.
 *
 * ⚠ **Derived from the host every time, never stored.** That one line is why §5's exit gate
 * — *"a plan with doors and windows that survives moving every wall"* — needs no code of its
 * own: there is no stored position to go stale.
 */
export function openingCentre(model: ElementModel, element: Element): Point | null {
  const host = element.host.kind === "element" ? model.element(element.host.id) : undefined;
  const loc = host?.location;
  if (!host || !loc) return null;
  if (loc.kind === "line") {
    const length = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
    if (length <= 0) return null;
    const centre = numberOf(model, element, DISTANCE_PARAMETER, length / 2);
    const t = Math.max(0, Math.min(1, centre / length));
    return {
      x: loc.start.x + (loc.end.x - loc.start.x) * t,
      y: loc.start.y + (loc.end.y - loc.start.y) * t,
    };
  }
  if (loc.kind === "arc") {
    const sweep = loc.endAngle - loc.startAngle;
    const length = Math.abs(sweep) * loc.radius;
    if (length <= 0) return null;
    const centre = numberOf(model, element, DISTANCE_PARAMETER, length / 2);
    const t = Math.max(0, Math.min(1, centre / length));
    const angle = loc.startAngle + t * sweep;
    return {
      x: loc.center.x + Math.cos(angle) * loc.radius,
      y: loc.center.y + Math.sin(angle) * loc.radius,
    };
  }
  return null;
}

export interface SlabOpeningLoop {
  readonly id: string;
  readonly loop: Point[];
  readonly category: string;
}

function rectLoopAt(center: Point, width: number, depth: number): Point[] {
  const hw = width / 2;
  const hd = depth / 2;
  return [
    { x: center.x - hw, y: center.y - hd },
    { x: center.x + hw, y: center.y - hd },
    { x: center.x + hw, y: center.y + hd },
    { x: center.x - hw, y: center.y + hd },
  ];
}

function loopOfOpening(model: ElementModel, element: Element): Point[] | null {
  const loc = element.location;
  if (loc?.kind === "boundary" && loc.points.length >= 3) {
    return loc.points.map((p) => ({ x: p.x, y: p.y }));
  }
  const width = numberOf(model, element, WIDTH_PARAMETER, 1200);
  const depth = numberOf(model, element, "depth", width);
  if (loc?.kind === "line") {
    return rectLoopAt(loc.start, width, depth);
  }
  const centre = openingCentre(model, element);
  if (centre) {
    return rectLoopAt(centre, width, depth);
  }
  return null;
}

/**
 * Collect every floor/roof opening loop hosted in `hostElement`, plus any cross-level
 * shaft opening whose vertical range spans `hostElevation`.
 */
export function slabOpeningLoops(
  model: ElementModel,
  hostElement: Element,
  hostElevation: number,
): SlabOpeningLoop[] {
  const out: SlabOpeningLoop[] = [];
  const hostBox = (() => {
    if (hostElement.location?.kind !== "boundary") return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of hostElement.location.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : null;
  })();

  for (const el of model.elements()) {
    if (el.category !== "opening" && el.category !== "window") continue;
    const isDirectHost = el.host.kind === "element" && el.host.id === hostElement.id;
    let isShaftHit = false;
    if (!isDirectHost && el.parameters[SHAFT_PARAMETER] === true) {
      const base = model.level(el.level)?.elevation ?? 0;
      const sill = numberOf(model, el, SILL_PARAMETER, 0);
      const height = numberOf(model, el, HEIGHT_PARAMETER, 0);
      const z0 = base + sill;
      const z1 = z0 + height;
      isShaftHit = hostElevation >= z0 - 1e-3 && hostElevation <= z1 + 1e-3;
    }
    if (!isDirectHost && !isShaftHit) continue;

    const loop = loopOfOpening(model, el);
    if (!loop) continue;
    if (!isDirectHost && hostBox) {
      const inside = loop.some(
        (p) =>
          p.x >= hostBox.minX - 1 &&
          p.x <= hostBox.maxX + 1 &&
          p.y >= hostBox.minY - 1 &&
          p.y <= hostBox.maxY + 1,
      );
      if (!inside) continue;
    }
    out.push({ id: el.id, loop, category: el.category });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function scanlineIntervalsAtY(loop: readonly Point[], y: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const t = (y - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1]! - xs[i]! > 1e-6) out.push([xs[i]!, xs[i + 1]!]);
  }
  return out;
}

function subtractXIntervals(
  base: readonly [number, number][],
  cuts: readonly [number, number][],
): [number, number][] {
  let current = [...base];
  for (const [cx0, cx1] of cuts) {
    const next: [number, number][] = [];
    for (const [bx0, bx1] of current) {
      if (cx1 <= bx0 + 1e-6 || cx0 >= bx1 - 1e-6) {
        next.push([bx0, bx1]);
        continue;
      }
      if (cx0 > bx0 + 1e-6) next.push([bx0, cx0]);
      if (cx1 < bx1 - 1e-6) next.push([cx1, bx1]);
    }
    current = next;
  }
  return current;
}

/**
 * Decompose a slab polygon minus rectangular/polygonal opening loops into clean,
 * non-self-intersecting simple polygons for 3D extrusion with real physical holes.
 */
export function subtractRectangularHoles(
  outer: readonly Point[],
  holes: readonly (readonly Point[])[],
): Point[][] {
  if (holes.length === 0) return [outer.map((p) => ({ x: p.x, y: p.y }))];

  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of outer) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minY) || maxY - minY <= 1e-6) {
    return [outer.map((p) => ({ x: p.x, y: p.y }))];
  }

  const ySet = new Set<number>([minY, maxY]);
  for (const p of outer) {
    if (p.y > minY + 1e-6 && p.y < maxY - 1e-6) ySet.add(p.y);
  }
  for (const hole of holes) {
    for (const p of hole) {
      if (p.y > minY + 1e-6 && p.y < maxY - 1e-6) ySet.add(p.y);
    }
  }
  const ys = [...ySet].sort((a, b) => a - b);
  const dedupY: number[] = [];
  for (const y of ys) {
    if (dedupY.length === 0 || y - dedupY[dedupY.length - 1]! > 1e-4) dedupY.push(y);
  }

  const result: Point[][] = [];
  for (let i = 0; i + 1 < dedupY.length; i++) {
    const y0 = dedupY[i]!;
    const y1 = dedupY[i + 1]!;
    if (y1 - y0 <= 1e-4) continue;
    const midY = (y0 + y1) * 0.5;
    const outerSpans = scanlineIntervalsAtY(outer, midY);
    if (outerSpans.length === 0) continue;
    const holeSpans: [number, number][] = [];
    for (const hole of holes) {
      holeSpans.push(...scanlineIntervalsAtY(hole, midY));
    }
    const kept = subtractXIntervals(outerSpans, holeSpans);
    for (const [x0, x1] of kept) {
      if (x1 - x0 <= 1e-4) continue;
      result.push([
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]);
    }
  }
  return result.length > 0 ? result : [outer.map((p) => ({ x: p.x, y: p.y }))];
}

/**
 * §5.2's shaft: the levels an opening cuts through.
 *
 * A plain opening cuts only its host. A **shaft** cuts every element it passes through, so
 * the levels it reaches are every level between its sill and its head, measured from the base
 * of the level it was placed on.
 *
 * ⚠ **Returns the LEVELS rather than the elements, because the elements are found by
 * regeneration.** A stored list of what a shaft cuts would go stale the moment a wall moved
 * into or out of its path — which is the whole failure §5.2 exists to prevent.
 */
export function shaftLevels(model: ElementModel, element: Element): string[] {
  if (element.parameters[SHAFT_PARAMETER] !== true) return [];
  const base = model.level(element.level);
  if (!base) return [];
  const sill = numberOf(model, element, SILL_PARAMETER, 0);
  const height = numberOf(model, element, HEIGHT_PARAMETER, 0);
  const from = base.elevation + sill;
  const to = base.elevation + sill + height;
  return model
    .levels()
    .filter((l) => l.elevation >= from && l.elevation < to)
    .map((l) => l.id);
}

/**
 * Which walls a shaft cuts, on every level it reaches (§5.2).
 *
 * ⚠ **A shaft's cut is computed against the wall it crosses, not against the wall it is
 * hosted in.** Its host positions it (invariant 4); its extent decides what it removes. A
 * riser is placed once and the wall on the third floor is cut because the riser passes
 * through it, which is precisely what "one hole per floor" gets wrong.
 */
export function shaftCuts(
  model: ElementModel,
  element: Element,
): { wallId: string; from: number; to: number }[] {
  const levels = new Set(shaftLevels(model, element));
  if (!levels.size) return [];
  const centre = openingCentre(model, element);
  if (!centre) return [];
  const width = numberOf(
    model,
    element,
    WIDTH_PARAMETER,
    (DEFAULTS[element.category] ?? DEFAULTS.opening).width,
  );

  const cuts: { wallId: string; from: number; to: number }[] = [];
  for (const wall of model.elementsOfCategory("wall")) {
    if (wall.id === (element.host.kind === "element" ? element.host.id : "")) continue;
    if (!levels.has(wall.level)) continue;
    const loc = wall.location;
    if (!loc || loc.kind !== "line") continue;

    const dx = loc.end.x - loc.start.x;
    const dy = loc.end.y - loc.start.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    // Where the shaft's centre projects onto this wall, and how far off the line it is.
    const t = ((centre.x - loc.start.x) * dx + (centre.y - loc.start.y) * dy) / (len * len);
    const foot = { x: loc.start.x + dx * t, y: loc.start.y + dy * t };
    const off = Math.hypot(centre.x - foot.x, centre.y - foot.y);
    // Only a wall the shaft actually crosses. ⚠ Half the width, so a shaft that merely
    // passes near a wall does not punch a hole in it.
    if (off > width / 2) continue;
    const along = t * len;
    const from = Math.max(0, along - width / 2);
    const to = Math.min(len, along + width / 2);
    if (to - from <= 0) continue;
    cuts.push({ wallId: wall.id, from, to });
  }
  return cuts.sort((a, b) => a.wallId.localeCompare(b.wallId));
}
