/**
 * solve → emit (plan.md §4.1, B2, B3).
 *
 * **NEW in Build, and this is the file B2 is about.** An element is not geometry; it
 * *produces* geometry. This is where that happens, and it is the only place it happens.
 *
 * ```
 * Element { id, category, typeId, host, level, location, parameters }
 *    │
 *    ▼  solve — hosting, joins (B6), openings, room bounding
 *    ▼  emit
 * Draft Entities  (generatedBy: element:<id>)
 * ```
 *
 * ⚠ **Everything below `emit` is Draft's, unchanged and unaware.** The renderer, the
 * spatial index, hit-testing, snapping, the 3D pane, the plotter and the DXF writer all
 * see ordinary entities — and `generatedBy` carries an **opaque** key, so not one of them
 * learns what a wall is. That is B2, and it is the entire reason forking the engine paid.
 *
 * ⚠ **B6's join subsystem is wired in** (`join/joinWalls.ts`): walls are emitted
 * *together*, not one at a time, because a corner is a property of a pair. `emit` for a
 * single element still exists and is what a properties palette or a test uses, but
 * `regenerate` is the honest path.
 *
 * ⚠ **This file owns §4.2's layer stack and §4.1's alignment; `join/` does not.** A wall
 * reaches the solver as *boundary offsets with a function per layer*, alignment already baked
 * in — which is what stops the join subsystem growing a second opinion about where a wall sits.
 *
 * ⚠ **What is NOT here yet, named so its absence is legible:**
 * - **Detail level** (§11.5: *"a wall at coarse is two lines; at fine it is its layers"*).
 *   Every layer boundary is emitted, which is the *fine* representation. Choosing per view is
 *   a view property and views are Phase 3 — so a 1:200 plan will currently draw layer lines it
 *   should not, and that is a known gap rather than a decision.
 * - **Per-junction overrides** (§4.3). `joinWalls` takes them and honours `butt` and `none`,
 *   but nothing stores a user's choice: an override is authored data and needs a place in
 *   `.ambd`, as an issue mute does.
 * - **Solids.** Plan geometry only, so there is nothing to orbit yet.
 */

import type { Entity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE, makeArc, makeCircle, makeLine, makeText, type HatchEntity, type SolidEntity } from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { tiltAbout, toLocal } from "../../engine/scene/solid";
import { columnAt, columnExtent, columnSection } from "./column";
import { beamRun, beamSection, beamSoffit } from "./beam";
import { emitFamilyEntities } from "./family";
import { beamSystemRuns, isBeamSystem } from "./beamSystem";
import { braceRun, braceSection } from "./brace";
import {
  foundationKindOf,
  foundationPileConfig,
  resolveFoundation,
} from "./foundation";
import { levelAbove } from "./datum/level";
import type { Point } from "../../engine/viewport/camera";
import { graphKey } from "./ids";
import type { Issue } from "./issue";
import { joinWalls } from "./join/joinWalls";
import { junctionKey, type Junction } from "./join/junctions";
import { massFootprint, massHeight, resolveMassAssociations } from "./mass";
import {
  resolveExtrusionRoof,
  resolveRoof,
  resolveTrim,
  roofConflict,
  roofConstruction,
  roofFaces,
  roofProfileAlong,
  roofSlope,
  roofThickness,
} from "./roof";
import { isConflict } from "./roof/skeleton";
import {
  ceilingGrid,
  ceilingGridLines,
  ceilingOffset,
  ceilingRefusal,
  ceilingThickness,
  readCeilingStyle,
} from "./ceiling";
import {
  DEFAULT_TRIM_DEPTH,
  DEFAULT_TRIM_THICKNESS,
  DEPTH_PARAMETER,
  TRIM_KIND_PARAMETER,
  TRIM_THICKNESS_PARAMETER,
  readTrimKind,
  trimSection,
} from "./roof/trim";
import {
  boundaryRefusal,
  floorAlignment,
  floorLayerOffsets,
  floorLayers,
  normalisedBoundary,
} from "./floor";
import { resolveRoom, resolveRooms, roomLabel, roomPoint, type RoomGeometry } from "./room";
import { readStairConstruction, resolveStairs, solveStairGeometry } from "./stair";
import { RAMP_RULES, resolveRamps, solveRamp } from "./ramp";
import { curtainType, resolveCurtainWallOpenings, solveCurtainWall } from "./curtainWall";
import {
  alongBay,
  balusterCentres,
  infillHeight,
  railFrame,
  railingArrangement,
  railingPaths,
  railingRefusal,
  type RailPoint,
} from "./railing";
import { drawnBoundaries, drawsOpeningSymbol, drawsReveals } from "../views/detail";
import { paperToModel, type DetailLevel, type PocheStyle, type RoomColorScheme } from "../views/view";
import { resolveRoomFillColor } from "../views/roomScheme";
import type { ElementCutRole } from "../views/query";
import { at, subtractIntervals } from "./join/clip";
import {
  WRAPPING_PARAMETER,
  FLIP_FACING_PARAMETER,
  FLIP_HAND_PARAMETER,
  SHAFT_PARAMETER,
  endWrapLines,
  openingsIn,
  readWrapping,
  revealLines,
  shaftCuts,
  slabOpeningLoops,
  subtractRectangularHoles,
  wrapsAtEnds,
  type OpeningSpan,
} from "./opening";
import { readDoorBuildout, readWindowBuildout } from "./openingBuildout";
import {
  ATTACHED_ROOF_PARAMETER,
  ALIGNMENT_PARAMETER,
  LAYERS_PARAMETER,
  boundaryOffsets,
  layerPriorities,
  readAlignment,
  resolvedStack,
  totalThickness,
  type WallLayer,
} from "./wallType";
import {
  SLAB_SLOPE_PARAMETER,
  emitSlabSlopePlanEntities,
  readSlabSlope,
  triangulateSlopedSlab,
} from "./slabSlope";
import {
  STACKED_SUBWALLS_PARAMETER,
  WALL_PROFILES_PARAMETER,
  readStackedSubWalls,
  readWallProfiles,
  resolveStackedBands,
  resolveWallSweepSolids,
} from "./wallProfile";
import type { WallGeom } from "./join/junctions";
import { resolveBimMaterialId, resolveMaterialToken, BIM_MATERIAL_IDS } from "./materials";
import {
  readWallElevationProfile,
  WALL_ELEVATION_PROFILE_PARAMETER,
} from "./wallElevationProfile";
import { emitBimMepRunEntities, isBimMepRun } from "./mepBim";
import { emitBimBalconyAccessory, isBimBalconyAccessory } from "../ops/balconyGenerator";
import { emitBimElevatorCab, isBimElevatorCab } from "../ops/elevatorCore";
import { emitBimFitoutElement, isBimFitoutElement } from "../ops/roomFitout";
import { emitBimSkylight, isBimSkylight } from "../ops/roofOpenings";
import { FIRESTOP_SYSTEM_PARAMETER } from "../ops/penetrationFirestop";
import type { Grid } from "./datum/grid";
import type { Element } from "./element";
import type { ElementModel } from "./model";

/** The layer emitted geometry lands on. Draft's default until Build has its own (§11.4). */
const EMIT_LAYER = "0";

/** What one element produced, or why it produced nothing. */
export interface EmitResult {
  entities: Entity[];
  /**
   * Why nothing (or less) came out — an §0.6 report, not an exception.
   *
   * ⚠ **A refusal to emit is REPORTED, never approximated.** An arc wall drawn as a
   * straight one is §0.2's "silently wrong": the drawing would look plausible and measure
   * false. Same discipline as §1.6's missing cut pattern.
   */
  refusal: string | null;
}

/**
 * A wall type's layer stack (§4.2), or a single generic layer standing in for one.
 *
 * ⚠ **`thickness` on the type is a FALLBACK, not the source of truth.** §4.2 is explicit that
 * a wall's thickness is *"the stack's total… derived, never typed"* — so a type carrying a
 * `layers` stack has its thickness computed, and a plain `thickness` is read only for a type
 * nobody has given layers to yet. If both were treated as authoritative they would disagree the
 * first time someone edited one.
 */
function stackOf(model: ElementModel, element: Element): { layers: WallLayer[]; dropped: number } {
  const type = model.type(element.typeId);
  // ⚠ ONE resolver, shared with §9.1's room measurement. See `resolvedStack`'s note for what
  // happened when there were two.
  return resolvedStack(type?.values[LAYERS_PARAMETER] ?? null, type?.values["thickness"] ?? null);
}

/**
 * A wall's height (spec.md §4.1: *"level-to-level or by an explicit value"*).
 *
 * The explicit instance parameter wins; otherwise the distance to the next level up; otherwise
 * a storey. ⚠ **Level-to-level is not a stored number** — it is read from the levels each time,
 * so moving a level moves the walls on it (§2.1, invariant 4). Caching it here would be the
 * bug that makes a model stop being revisable.
 */
export function wallHeight(model: ElementModel, element: Element): number {
  const explicit = element.parameters["height"];
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) return explicit;
  const base = model.level(element.level);
  if (base) {
    const above = levelAbove(model.levels(), base.elevation);
    if (above) return above.elevation - base.elevation;
  }
  return 3000;
}

/** The wall's total thickness — §4.2's derived value. */
export function wallThickness(model: ElementModel, element: Element): number {
  return totalThickness(stackOf(model, element).layers);
}

/** The unit normal of a line, or null for a degenerate one. */
function normalOf(a: Point, b: Point): Point | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len === 0) return null;
  return { x: -dy / len, y: dx / len };
}

const offset = (p: Point, n: Point, d: number): Point => ({ x: p.x + n.x * d, y: p.y + n.y * d });

/**
 * A wall's plan geometry: its two faces (spec.md §11.5's "a wall at coarse is two lines").
 *
 * ⚠ **Emitted ids are DERIVED from the element's id, not minted.** `<elementId>:f0` and
 * `:f1` — so re-solving the same wall produces the same ids, which is what makes
 * regeneration idempotent and invariant 11 (deterministic, order-independent) achievable
 * at all. Minting fresh ids on every solve would make every regeneration a diff against
 * itself, break `generatedBy` back-references, and grow the file forever.
 */
function emitWall(model: ElementModel, element: Element): EmitResult {
  const loc = element.location;
  if (!loc) {
    return { entities: [], refusal: `Wall ${element.id} has no location line to build from` };
  }
  if (loc.kind === "arc") {
    return emitArcWall(model, element, "medium", "none", 100);
  }
  if (loc.kind !== "line") {
    return {
      entities: [],
      refusal: `Wall ${element.id} has a ${loc.kind} location`,
    };
  }
  const n = normalOf(loc.start, loc.end);
  if (!n) {
    return { entities: [], refusal: `Wall ${element.id} has zero length` };
  }

  const { layers } = stackOf(model, element);
  const alignment = readAlignment(model.type(element.typeId)?.values[ALIGNMENT_PARAMETER] ?? null);
  const { offsets, refusal } = boundaryOffsets(layers, alignment);
  if (refusal) return { entities: [], refusal };

  const key = graphKey("element", element.id);
  const entities = offsets.map((off, i) => ({
    ...makeLine(
      `${element.id}:b${i}`,
      offset(loc.start, n, off),
      offset(loc.end, n, off),
      EMIT_LAYER,
    ),
    // B3: the whole point. Draft refuses direct edits to this and offers DETACH, and it
    // does so without knowing what an element is.
    generatedBy: key,
  }));

  return { entities, refusal: null };
}

function normCcwArc(a0: number, a1: number): { startAngle: number; endAngle: number } {
  const twoPi = Math.PI * 2;
  const wrap = (a: number) => ((a % twoPi) + twoPi) % twoPi;
  if (a1 >= a0) return { startAngle: wrap(a0), endAngle: wrap(a1) };
  return { startAngle: wrap(a1), endAngle: wrap(a0) };
}

function emitArcWall(
  model: ElementModel,
  element: Element,
  detail: DetailLevel,
  pocheStyle: PocheStyle,
  scale: number,
): EmitResult {
  const loc = element.location;
  if (!loc || loc.kind !== "arc") {
    return { entities: [], refusal: `arc-wall:${element.id}:invalid-loc` };
  }
  const sweep = loc.endAngle - loc.startAngle;
  if (!(loc.radius > 0) || Math.abs(sweep) < 1e-6) {
    return { entities: [], refusal: `arc-wall:${element.id}:degenerate` };
  }
  const { layers } = stackOf(model, element);
  const alignment = readAlignment(model.type(element.typeId)?.values[ALIGNMENT_PARAMETER] ?? null);
  const { offsets, refusal } = boundaryOffsets(layers, alignment);
  if (refusal) return { entities: [], refusal };

  const minOff = Math.min(...offsets);
  const maxOff = Math.max(...offsets);
  if (loc.radius + minOff <= 1) {
    return { entities: [], refusal: `arc-wall:${element.id}:radius-too-small` };
  }

  const arcLen = Math.abs(sweep) * loc.radius;
  const baseZ = model.level(element.level)?.elevation ?? 0;
  const fullHeight = wallHeight(model, element);
  const key = graphKey("element", element.id);
  const openings = openingsIn(model, element);
  const cuts = openings.map((o) => ({ from: o.from, to: o.to }));
  const normCuts = cuts.map((c) => ({ from: c.from / arcLen, to: c.to / arcLen }));
  const keepSpans = subtractIntervals(normCuts).map((s) => ({
    from: s.from * arcLen,
    to: s.to * arcLen,
  }));
  const angleAt = (dist: number) => loc.startAngle + (dist / arcLen) * sweep;
  const ptAt = (r: number, theta: number): Point => ({
    x: loc.center.x + Math.cos(theta) * r,
    y: loc.center.y + Math.sin(theta) * r,
  });

  const entities: Entity[] = [];
  const drawn = new Set(drawnBoundaries(layers, detail));

  // Concentric arc boundaries split around hosted openings.
  offsets.forEach((off, bIdx) => {
    if (!drawn.has(bIdx)) return;
    const r = loc.radius + off;
    keepSpans.forEach((sp, sIdx) => {
      if (sp.to - sp.from <= 1e-4) return;
      const { startAngle, endAngle } = normCcwArc(angleAt(sp.from), angleAt(sp.to));
      const id = keepSpans.length === 1 ? `${element.id}:b${bIdx}` : `${element.id}:b${bIdx}.${sIdx}`;
      entities.push({
        ...makeArc(id, { center: loc.center, radius: r, startAngle, endAngle }, EMIT_LAYER),
        generatedBy: key,
      });
    });
  });

  // Radial end caps.
  const rIn = loc.radius + minOff;
  const rOut = loc.radius + maxOff;
  entities.push({
    ...makeLine(`${element.id}:e0`, ptAt(rIn, loc.startAngle), ptAt(rOut, loc.startAngle), EMIT_LAYER),
    generatedBy: key,
  });
  entities.push({
    ...makeLine(`${element.id}:e1`, ptAt(rIn, loc.endAngle), ptAt(rOut, loc.endAngle), EMIT_LAYER),
    generatedBy: key,
  });

  // Cut pochè hatches on unobstructed annular wall segments.
  if (pocheStyle !== "none") {
    keepSpans.forEach((sp, sIdx) => {
      if (sp.to - sp.from <= 1e-4) return;
      const th0 = angleAt(sp.from);
      const th1 = angleAt(sp.to);
      const segs = Math.max(6, Math.ceil(Math.abs(th1 - th0) / (Math.PI / 18)));
      const loop: Point[] = [];
      for (let i = 0; i <= segs; i++) loop.push(ptAt(rOut, th0 + ((th1 - th0) * i) / segs));
      for (let i = segs; i >= 0; i--) loop.push(ptAt(rIn, th0 + ((th1 - th0) * i) / segs));
      const hatch = makePocheHatch(`${element.id}:poche.${sIdx}`, key, loop, pocheStyle, scale);
      if (hatch) entities.push(hatch);
    });
  }

  // Radial jamb lines + opening symbols (door swing / window glazing) at tangent frame.
  const elementsById = new Map(model.elements().map((el) => [el.id, el]));
  openings.forEach((op) => {
    const thA = angleAt(op.from);
    const thB = angleAt(op.to);
    entities.push({
      ...makeLine(`${op.elementId}:j0`, ptAt(rIn, thA), ptAt(rOut, thA), EMIT_LAYER),
      generatedBy: key,
    });
    entities.push({
      ...makeLine(`${op.elementId}:j1`, ptAt(rIn, thB), ptAt(rOut, thB), EMIT_LAYER),
      generatedBy: key,
    });
    const opEl = elementsById.get(op.elementId);
    if (!opEl || !drawsOpeningSymbol(detail)) return;
    const midTheta = angleAt((op.from + op.to) * 0.5);
    const width = op.to - op.from;
    const tang = { x: -Math.sin(midTheta), y: Math.cos(midTheta) };
    const rad = { x: Math.cos(midTheta), y: Math.sin(midTheta) };
    const facingSign = opEl.parameters[FLIP_FACING_PARAMETER] === true ? -1 : 1;
    const handFlip = opEl.parameters[FLIP_HAND_PARAMETER] === true;
    const midC = ptAt(loc.radius, midTheta);
    const hinge = {
      x: midC.x + tang.x * (handFlip ? width * 0.5 : -width * 0.5) + rad.x * (facingSign > 0 ? maxOff : minOff),
      y: midC.y + tang.y * (handFlip ? width * 0.5 : -width * 0.5) + rad.y * (facingSign > 0 ? maxOff : minOff),
    };
    if (op.category === "door") {
      const tip = {
        x: hinge.x + rad.x * facingSign * width,
        y: hinge.y + rad.y * facingSign * width,
      };
      entities.push({
        ...makeLine(`${op.elementId}:leaf`, hinge, tip, EMIT_LAYER),
        generatedBy: key,
      });
      const aLeaf = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
      const closedDir = handFlip ? -1 : 1;
      const aClosed = Math.atan2(tang.y * closedDir, tang.x * closedDir);
      const { startAngle, endAngle } = normCcwArc(
        Math.min(aLeaf, aClosed),
        Math.max(aLeaf, aClosed),
      );
      entities.push({
        ...makeArc(
          `${op.elementId}:swing`,
          { center: hinge, radius: width, startAngle, endAngle },
          EMIT_LAYER,
        ),
        generatedBy: key,
      });
    } else if (op.category === "window") {
      entities.push({
        ...makeLine(`${op.elementId}:glaze`, ptAt(loc.radius, thA), ptAt(loc.radius, thB), EMIT_LAYER),
        generatedBy: key,
      });
    }
  });

  // 3D extruded annular solid pieces (splitting below/above openings).
  const pieces = solidPieces(openings, arcLen, fullHeight);
  pieces.forEach((piece, pIdx) => {
    if (piece.height <= 1e-4 || piece.toT - piece.fromT <= 1e-4) return;
    const th0 = angleAt(piece.fromT);
    const th1 = angleAt(piece.toT);
    const segs = Math.max(8, Math.ceil(Math.abs(th1 - th0) / (Math.PI / 18)));
    const worldLoop: Point[] = [];
    for (let i = 0; i <= segs; i++) worldLoop.push(ptAt(rOut, th0 + ((th1 - th0) * i) / segs));
    for (let i = segs; i >= 0; i--) worldLoop.push(ptAt(rIn, th0 + ((th1 - th0) * i) / segs));
    const origin = worldLoop[0]!;
    const solid: SolidEntity = {
      id: `${element.id}:s${pIdx}`,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      at: { x: origin.x, y: origin.y },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: key,
        loop: toLocal(origin, 0, worldLoop),
        height: piece.height,
      },
      generatedBy: key,
    };
    const elev = baseZ + piece.base;
    const placed = elev !== 0 ? { ...solid, elevation: elev } : solid;
    entities.push(...withElementMaterials(model, element, [placed]));
  });

  return { entities, refusal: null };
}

/**
 * Where a point on a wall's boundary sits ALONG the wall — its `u`.
 *
 * ⚠ **Projected onto the location line, not measured along the boundary.** A mitred face is
 * longer or shorter than the line it offsets, so a distance measured along the face would put
 * an opening in a different place on each of a wall's faces — and the two jambs would not line
 * up in plan, which is exactly the kind of wrong that looks like a rendering bug.
 */
function alongWall(loc: { start: Point; end: Point }, p: Point): number {
  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return 0;
  return ((p.x - loc.start.x) * dx + (p.y - loc.start.y) * dy) / len;
}

/** The sub-runs of `run` left after the opening spans are removed from it. */
function runMinusOpenings(
  loc: { start: Point; end: Point },
  run: { start: Point; end: Point },
  cuts: readonly { from: number; to: number }[],
): { start: Point; end: Point }[] {
  if (!cuts.length) return [run];
  const u0 = alongWall(loc, run.start);
  const u1 = alongWall(loc, run.end);
  const span = u1 - u0;
  if (Math.abs(span) < 1e-9) return [run];

  // Into the run's own [0,1] parameter, so `subtractIntervals` can merge overlaps for us —
  // two openings that touch must leave one gap, not a sliver of line between them.
  const intervals = cuts
    .map((c) => ({ from: (c.from - u0) / span, to: (c.to - u0) / span }))
    .map((c) => ({ from: Math.min(c.from, c.to), to: Math.max(c.from, c.to) }));
  return subtractIntervals(intervals).map((k) => ({
    start: at(run.start, run.end, k.from),
    end: at(run.start, run.end, k.to),
  }));
}

/** A point at `u` along the wall and `v` across it. */
function wallPoint(loc: { start: Point; end: Point }, u: number, v: number): Point {
  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return { x: loc.start.x + ux * u - uy * v, y: loc.start.y + uy * u + ux * v };
}

/**
 * What a door or a window draws inside its opening (spec.md §5.1).
 *
 * ⚠ **A door gets a leaf and a swing; a window gets its glazing line. Without them a door and
 * a window are the same hole**, and §5's exit gate is *"a plan with doors and windows"* rather
 * than a plan with gaps. It is also what makes §5.1's *"flip in both axes, always available"*
 * mean anything: a flip with no asymmetric geometry to reverse is a parameter nobody can see.
 *
 * ⚠ **`flipHand` picks the hinge jamb; `flipFacing` picks the side it opens to.** Two
 * booleans, four combinations, which is what a door actually has.
 *
 * ⚠ **This is the ONE representation, not a per-view one.** §11.5 makes representation a
 * detail-level property — a door at coarse is a gap, at fine it is a leaf and a swing — and
 * views are Phase 3. So this draws the fine case everywhere, which is the same known gap this
 * file's header already records for wall layers. Recorded in `ROADMAP.md`.
 */
function openingSymbol(
  model: ElementModel,
  loc: { start: Point; end: Point },
  span: OpeningSpan,
  offsets: readonly number[],
  element: Element,
): Entity[] {
  const key = graphKey("element", element.id);
  const outer = offsets[0] ?? 0;
  const inner = offsets[offsets.length - 1] ?? 0;
  const width = span.to - span.from;
  if (width <= 1e-6) return [];
  const vMid = (outer + inner) / 2;

  if (element.category === "window") {
    const wb = readWindowBuildout(model, element);
    if (!wb.isCustom) {
      return [
        {
          ...makeLine(
            `${element.id}:glazing`,
            wallPoint(loc, span.from, vMid),
            wallPoint(loc, span.to, vMid),
            EMIT_LAYER,
          ),
          generatedBy: key,
        },
      ];
    }
    const out: Entity[] = [
      {
        ...makeLine(
          `${element.id}:glazing`,
          wallPoint(loc, span.from, vMid - 10),
          wallPoint(loc, span.to, vMid - 10),
          EMIT_LAYER,
        ),
        generatedBy: key,
      },
      {
        ...makeLine(
          `${element.id}:glazing2`,
          wallPoint(loc, span.from, vMid + 10),
          wallPoint(loc, span.to, vMid + 10),
          EMIT_LAYER,
        ),
        generatedBy: key,
      },
    ];
    if (wb.sideliteWidthMm >= 120 && width > wb.sideliteWidthMm * 2 + 400) {
      for (const [tag, u] of [
        ["slL", span.from + wb.sideliteWidthMm],
        ["slR", span.to - wb.sideliteWidthMm],
      ] as const) {
        out.push({
          ...makeLine(`${element.id}:${tag}`, wallPoint(loc, u, inner), wallPoint(loc, u, outer), EMIT_LAYER),
          generatedBy: key,
        });
      }
    }
    return out;
  }
  if (element.category !== "door") return [];

  const db = readDoorBuildout(model, element);
  const flipHand = element.parameters[FLIP_HAND_PARAMETER] === true;
  const flipFacing = element.parameters[FLIP_FACING_PARAMETER] === true;
  const faceV = flipFacing ? inner : outer;
  const dirV = flipFacing ? -1 : 1;
  const wallAngle = Math.atan2(loc.end.y - loc.start.y, loc.end.x - loc.start.x);
  const leafAngle = wallAngle + (flipFacing ? -Math.PI / 2 : Math.PI / 2);

  if (db.operation === "doubleSwing" || db.operation === "unequalDouble") {
    const ratio = db.operation === "unequalDouble" ? 0.68 : 0.5;
    const wL = width * (flipHand ? 1 - ratio : ratio);
    const wR = width - wL;
    const hL = wallPoint(loc, span.from, faceV);
    const hR = wallPoint(loc, span.to, faceV);
    const shutL = wallAngle;
    const shutR = wallAngle + Math.PI;
    const [sL, eL] = flipFacing ? [leafAngle, shutL] : [shutL, leafAngle];
    const [sR, eR] = flipFacing ? [shutR, leafAngle] : [leafAngle, shutR];
    return [
      { ...makeLine(`${element.id}:leafL`, hL, wallPoint(loc, span.from, faceV + dirV * wL), EMIT_LAYER), generatedBy: key },
      { ...makeArc(`${element.id}:swingL`, { center: hL, radius: wL, startAngle: sL, endAngle: eL }, EMIT_LAYER), generatedBy: key },
      { ...makeLine(`${element.id}:leafR`, hR, wallPoint(loc, span.to, faceV + dirV * wR), EMIT_LAYER), generatedBy: key },
      { ...makeArc(`${element.id}:swingR`, { center: hR, radius: wR, startAngle: sR, endAngle: eR }, EMIT_LAYER), generatedBy: key },
    ];
  }

  if (db.operation === "sliding") {
    return [
      {
        ...makeLine(
          `${element.id}:slideA`,
          wallPoint(loc, span.from, vMid + 16),
          wallPoint(loc, span.from + width * 0.55, vMid + 16),
          EMIT_LAYER,
        ),
        generatedBy: key,
      },
      {
        ...makeLine(
          `${element.id}:slideB`,
          wallPoint(loc, span.from + width * 0.45, vMid - 16),
          wallPoint(loc, span.to, vMid - 16),
          EMIT_LAYER,
        ),
        generatedBy: key,
      },
    ];
  }

  if (db.operation === "pocket") {
    const pStart = flipHand ? span.to : Math.max(0, span.from - width * 0.85);
    const pEnd = flipHand ? span.to + width * 0.85 : span.from;
    return [
      {
        ...makeLine(
          `${element.id}:pocketLeaf`,
          wallPoint(loc, span.from + width * 0.15, vMid),
          wallPoint(loc, span.to - width * 0.15, vMid),
          EMIT_LAYER,
        ),
        generatedBy: key,
      },
      {
        ...makeLine(`${element.id}:pocketSlotA`, wallPoint(loc, pStart, vMid - 18), wallPoint(loc, pEnd, vMid - 18), EMIT_LAYER),
        generatedBy: key,
      },
      {
        ...makeLine(`${element.id}:pocketSlotB`, wallPoint(loc, pStart, vMid + 18), wallPoint(loc, pEnd, vMid + 18), EMIT_LAYER),
        generatedBy: key,
      },
    ];
  }

  if (db.operation === "bifold") {
    const midU = (span.from + span.to) / 2;
    const apexV = faceV + dirV * (width * 0.35);
    return [
      { ...makeLine(`${element.id}:bfA`, wallPoint(loc, span.from, faceV), wallPoint(loc, midU, apexV), EMIT_LAYER), generatedBy: key },
      { ...makeLine(`${element.id}:bfB`, wallPoint(loc, midU, apexV), wallPoint(loc, span.to, faceV), EMIT_LAYER), generatedBy: key },
    ];
  }

  if (db.operation === "overheadRollup") {
    return [
      { ...makeLine(`${element.id}:ohA`, wallPoint(loc, span.from, outer), wallPoint(loc, span.to, outer), EMIT_LAYER), generatedBy: key },
      { ...makeLine(`${element.id}:ohB`, wallPoint(loc, span.from, inner), wallPoint(loc, span.to, inner), EMIT_LAYER), generatedBy: key },
    ];
  }

  // Default singleSwing: exact 90° leaf + arc
  const hingeU = flipHand ? span.to : span.from;
  const swing = flipHand ? -1 : 1;
  const hinge = wallPoint(loc, hingeU, faceV);
  const leafEnd = wallPoint(loc, hingeU, faceV + (flipFacing ? -width : width));
  const shutAngle = wallAngle + (swing > 0 ? 0 : Math.PI);
  const [startAngle, endAngle] = flipFacing ? [leafAngle, shutAngle] : [shutAngle, leafAngle];

  return [
    { ...makeLine(`${element.id}:leaf`, hinge, leafEnd, EMIT_LAYER), generatedBy: key },
    {
      ...makeArc(
        `${element.id}:swing`,
        { center: hinge, radius: width, startAngle, endAngle },
        EMIT_LAYER,
      ),
      generatedBy: key,
    },
  ];
}

/**
 * 3D solids for hosted openings (door leaf & window glazing/frame) extruded vertically
 * inside the wall opening void so `View3D` displays complete PBR doors and windows.
 */
function openingSolids(
  model: ElementModel,
  wall: Element,
  loc: { start: Point; end: Point },
  span: OpeningSpan,
  offsets: readonly number[],
  opening: Element,
): Entity[] {
  const key = graphKey("element", opening.id);
  const outer = offsets[0] ?? 0;
  const inner = offsets[offsets.length - 1] ?? 0;
  const vMid = (outer + inner) / 2;
  const levelBase = model.level(wall.level)?.elevation ?? 0;
  const uStart = span.from;
  const uEnd = span.to;
  const width = uEnd - uStart;
  const openH = Math.max(50, span.head - span.sill);
  if (width <= 20) return [];

  const prismOffset = (
    suffix: string,
    u0: number,
    u1: number,
    vCenter: number,
    halfThick: number,
    baseZ: number,
    height: number,
    material: string,
  ): SolidEntity | null => {
    if (u1 - u0 <= 1e-3 || halfThick <= 1e-3 || height <= 1e-3) return null;
    const pts = [
      wallPoint(loc, u0, vCenter - halfThick),
      wallPoint(loc, u1, vCenter - halfThick),
      wallPoint(loc, u1, vCenter + halfThick),
      wallPoint(loc, u0, vCenter + halfThick),
    ];
    const origin = pts[0]!;
    const solid: SolidEntity = {
      id: `${opening.id}:${suffix}`,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      material,
      at: { x: origin.x, y: origin.y },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: key,
        loop: toLocal(origin, 0, pts),
        height,
      },
      generatedBy: key,
    };
    const elevation = levelBase + baseZ;
    return elevation !== 0 ? { ...solid, elevation } : solid;
  };

  const prism = (
    suffix: string,
    u0: number,
    u1: number,
    halfThick: number,
    baseZ: number,
    height: number,
    material: string,
  ): SolidEntity | null => prismOffset(suffix, u0, u1, vMid, halfThick, baseZ, height, material);

  const wallThick = Math.max(40, Math.abs(outer - inner));
  const frameHalf = Math.min(wallThick * 0.42, 48);

  if (opening.category === "window") {
    const out: Entity[] = [];
    const pad = Math.min(45, width * 0.12);
    const frameH = Math.min(45, openH * 0.12);
    const innerH = Math.max(20, openH - frameH * 2);
    const pushIf = (s: SolidEntity | null) => {
      if (s) out.push(s);
    };
    const wb = readWindowBuildout(model, opening);
    const fMat = wb.frameMaterial;
    const sillOverhang = outer >= inner ? 28 : -28;

    // 4-sided perimeter frame + protruding exterior sill lip
    pushIf(
      prismOffset(
        "frameSill",
        uStart - 25,
        uEnd + 25,
        vMid + sillOverhang * 0.35,
        frameHalf + 18,
        span.sill,
        frameH,
        fMat,
      ),
    );
    pushIf(prism("frameHead", uStart, uEnd, frameHalf, span.sill + openH - frameH, frameH, fMat));
    pushIf(prism("frameLeft", uStart, uStart + pad, frameHalf, span.sill + frameH, innerH, fMat));
    pushIf(prism("frameRight", uEnd - pad, uEnd, frameHalf, span.sill + frameH, innerH, fMat));

    if (!wb.isCustom) {
      // Exact legacy window emission when no custom build-out parameters are set
      pushIf(
        prism(
          "glazing3d",
          uStart + pad,
          uEnd - pad,
          10,
          span.sill + frameH,
          innerH,
          BIM_MATERIAL_IDS.glass,
        ),
      );
      if (width >= 1000) {
        const uMid = (uStart + uEnd) / 2;
        pushIf(
          prism("mullionCenter", uMid - 18, uMid + 18, frameHalf * 0.72, span.sill + frameH, innerH, fMat),
        );
      }
      if (openH >= 1400) {
        const zTransom = span.sill + openH * 0.68;
        pushIf(
          prism("transomMid", uStart + pad, uEnd - pad, frameHalf * 0.72, zTransom - 18, 36, fMat),
        );
      }
      return out;
    }

    // Custom parametric window build-out (sidelites, transom, operation sash, muntin grid)
    let uMain0 = uStart + pad;
    let uMain1 = uEnd - pad;
    const zBot = span.sill + frameH;
    let zMainTop = zBot + innerH;

    if (wb.sideliteWidthMm >= 120 && uMain1 - uMain0 > wb.sideliteWidthMm * 2 + 300) {
      const slW = wb.sideliteWidthMm;
      pushIf(prism("sideliteGlassL", uMain0, uMain0 + slW - 18, 10, zBot, innerH, BIM_MATERIAL_IDS.glass));
      pushIf(prism("sideliteMullL", uMain0 + slW - 18, uMain0 + slW + 18, frameHalf * 0.78, zBot, innerH, fMat));
      pushIf(prism("sideliteGlassR", uMain1 - slW + 18, uMain1, 10, zBot, innerH, BIM_MATERIAL_IDS.glass));
      pushIf(prism("sideliteMullR", uMain1 - slW - 18, uMain1 - slW + 18, frameHalf * 0.78, zBot, innerH, fMat));
      uMain0 += slW + 18;
      uMain1 -= slW + 18;
    }

    if (wb.transomHeightMm >= 150 && innerH > wb.transomHeightMm + 250) {
      const zTr = zMainTop - wb.transomHeightMm;
      pushIf(prism("transomBar", uMain0, uMain1, frameHalf * 0.78, zTr - 18, 36, fMat));
      pushIf(prism("transomGlass", uMain0, uMain1, 10, zTr + 18, wb.transomHeightMm - 18, BIM_MATERIAL_IDS.glass));
      zMainTop = zTr - 18;
    }

    const mainH = Math.max(80, zMainTop - zBot);
    const mainW = Math.max(80, uMain1 - uMain0);

    if (wb.operation === "doubleHung") {
      const zMid = zBot + mainH * 0.5;
      pushIf(prismOffset("sashGlassLow", uMain0, uMain1, vMid - 10, 9, zBot, mainH * 0.5, BIM_MATERIAL_IDS.glass));
      pushIf(prismOffset("sashGlassUp", uMain0, uMain1, vMid + 10, 9, zMid, mainH * 0.5, BIM_MATERIAL_IDS.glass));
      pushIf(prism("meetingRail", uMain0, uMain1, frameHalf * 0.74, zMid - 18, 36, fMat));
    } else if (wb.operation === "sliding") {
      const uMid = (uMain0 + uMain1) / 2;
      pushIf(prismOffset("sashGlassL", uMain0, uMid + 15, vMid - 10, 9, zBot, mainH, BIM_MATERIAL_IDS.glass));
      pushIf(prismOffset("sashGlassR", uMid - 15, uMain1, vMid + 10, 9, zBot, mainH, BIM_MATERIAL_IDS.glass));
      pushIf(prism("meetingStile", uMid - 18, uMid + 18, frameHalf * 0.74, zBot, mainH, fMat));
    } else {
      pushIf(prism("glazing3d", uMain0, uMain1, 10, zBot, mainH, BIM_MATERIAL_IDS.glass));
      if (wb.operation === "casement" || wb.operation === "awning") {
        // Inner operable sash perimeter
        const st = 24;
        pushIf(prism("sashB", uMain0, uMain1, frameHalf * 0.65, zBot, st, fMat));
        pushIf(prism("sashT", uMain0, uMain1, frameHalf * 0.65, zMainTop - st, st, fMat));
        pushIf(prism("sashL", uMain0, uMain0 + st, frameHalf * 0.65, zBot, mainH, fMat));
        pushIf(prism("sashR", uMain1 - st, uMain1, frameHalf * 0.65, zBot, mainH, fMat));
      }
    }

    // Parametric muntin grille grid (muntinCols x muntinRows)
    for (let c = 1; c < wb.muntinCols; c++) {
      const um = uMain0 + (mainW * c) / wb.muntinCols;
      pushIf(prism(`muntinV${c}`, um - 11, um + 11, 16, zBot, mainH, fMat));
    }
    for (let r = 1; r < wb.muntinRows; r++) {
      const zm = zBot + (mainH * r) / wb.muntinRows;
      pushIf(prism(`muntinH${r}`, uMain0, uMain1, 16, zm - 11, 22, fMat));
    }
    return out;
  }

  if (opening.category === "door") {
    const out: Entity[] = [];
    const pad = Math.min(40, width * 0.1);
    const headH = Math.min(45, openH * 0.08);
    const leafH = Math.max(50, openH - headH);
    const flipHand = Boolean(opening.parameters[FLIP_HAND_PARAMETER]);
    const flipFacing = Boolean(opening.parameters[FLIP_FACING_PARAMETER]);
    const leafShift = (flipFacing ? -1 : 1) * Math.min(20, wallThick * 0.12);
    const doorMat = resolveBimMaterialId(model, opening);
    const db = readDoorBuildout(model, opening);
    const frameMat = db.frameMaterial ?? doorMat;
    const pushIf = (s: SolidEntity | null) => {
      if (s) out.push(s);
    };
    // 3-sided casing frame + low metal threshold
    pushIf(prism("frameLeft", uStart, uStart + pad, frameHalf, span.sill, openH, frameMat));
    pushIf(prism("frameRight", uEnd - pad, uEnd, frameHalf, span.sill, openH, frameMat));
    pushIf(prism("frameHead", uStart, uEnd, frameHalf, span.sill + openH - headH, headH, frameMat));
    pushIf(prism("threshold", uStart + pad, uEnd - pad, frameHalf * 0.85, span.sill, 14, BIM_MATERIAL_IDS.steel));

    const emitLeafPanel = (
      tag: string,
      lu0: number,
      lu1: number,
      vOff: number,
      latchSide: "left" | "right" | "none",
    ) => {
      const lw = lu1 - lu0;
      const z0 = span.sill + 14;
      const lh = Math.max(50, leafH - 14);
      if (lw < 40) return;

      if (db.glazing === "flush") {
        pushIf(prismOffset(tag, lu0, lu1, vOff, 22, z0, lh, doorMat));
      } else if (db.glazing === "fullStorefront") {
        const stile = Math.min(75, lw * 0.18);
        const rail = Math.min(110, lh * 0.12);
        pushIf(prismOffset(`${tag}StL`, lu0, lu0 + stile, vOff, 22, z0, lh, doorMat));
        pushIf(prismOffset(`${tag}StR`, lu1 - stile, lu1, vOff, 22, z0, lh, doorMat));
        pushIf(prismOffset(`${tag}RailB`, lu0 + stile, lu1 - stile, vOff, 22, z0, rail, doorMat));
        pushIf(prismOffset(`${tag}RailT`, lu0 + stile, lu1 - stile, vOff, 22, z0 + lh - rail, rail, doorMat));
        pushIf(
          prismOffset(
            `${tag}Glass`,
            lu0 + stile,
            lu1 - stile,
            vOff,
            10,
            z0 + rail,
            Math.max(40, lh - rail * 2),
            BIM_MATERIAL_IDS.glass,
          ),
        );
      } else if (db.glazing === "halfGlass") {
        const stile = Math.min(85, lw * 0.2);
        const botH = lh * 0.45;
        const topRail = Math.min(95, lh * 0.1);
        pushIf(prismOffset(`${tag}Bot`, lu0, lu1, vOff, 22, z0, botH, doorMat));
        pushIf(prismOffset(`${tag}StL`, lu0, lu0 + stile, vOff, 22, z0 + botH, lh - botH, doorMat));
        pushIf(prismOffset(`${tag}StR`, lu1 - stile, lu1, vOff, 22, z0 + botH, lh - botH, doorMat));
        pushIf(prismOffset(`${tag}RailT`, lu0 + stile, lu1 - stile, vOff, 22, z0 + lh - topRail, topRail, doorMat));
        pushIf(
          prismOffset(
            `${tag}Glass`,
            lu0 + stile,
            lu1 - stile,
            vOff,
            10,
            z0 + botH,
            Math.max(40, lh - botH - topRail),
            BIM_MATERIAL_IDS.glass,
          ),
        );
      } else if (db.glazing === "visionLite") {
        const liteW = Math.min(180, lw * 0.28);
        const liteU0 = latchSide === "left" ? lu0 + 90 : lu1 - 90 - liteW;
        const liteU1 = Math.min(lu1 - 30, Math.max(lu0 + 30, liteU0 + liteW));
        const liteZ0 = z0 + lh * 0.42;
        const liteH = lh * 0.48;
        pushIf(prismOffset(`${tag}Bot`, lu0, lu1, vOff, 22, z0, lh * 0.42, doorMat));
        pushIf(prismOffset(`${tag}Top`, lu0, lu1, vOff, 22, liteZ0 + liteH, lh * 0.1, doorMat));
        pushIf(prismOffset(`${tag}SideL`, lu0, liteU0, vOff, 22, liteZ0, liteH, doorMat));
        pushIf(prismOffset(`${tag}SideR`, liteU1, lu1, vOff, 22, liteZ0, liteH, doorMat));
        pushIf(prismOffset(`${tag}Glass`, liteU0, liteU1, vOff, 10, liteZ0, liteH, BIM_MATERIAL_IDS.glass));
      } else {
        // louver
        pushIf(prismOffset(tag, lu0, lu1, vOff, 22, z0, lh, doorMat));
        for (let i = 0; i < 4; i++) {
          pushIf(
            prismOffset(
              `${tag}Luv${i}`,
              lu0 + 80,
              lu1 - 80,
              vOff,
              28,
              z0 + 180 + i * 95,
              32,
              BIM_MATERIAL_IDS.steel,
            ),
          );
        }
      }

      if (latchSide !== "none") {
        const latchU = latchSide === "left" ? lu0 + 70 : lu1 - 70;
        const handleZ = span.sill + Math.min(1000, leafH * 0.48);
        pushIf(prismOffset(`${tag}HExt`, latchU - 40, latchU + 40, vOff + 36, 13, handleZ, 24, BIM_MATERIAL_IDS.steel));
        pushIf(prismOffset(`${tag}HInt`, latchU - 40, latchU + 40, vOff - 36, 13, handleZ, 24, BIM_MATERIAL_IDS.steel));
      }
    };

    const innerU0 = uStart + pad;
    const innerU1 = uEnd - pad;
    const innerW = innerU1 - innerU0;

    if (db.operation === "overheadRollup") {
      const slats = 5;
      const slatH = Math.max(80, (leafH - 14) / slats);
      for (let i = 0; i < slats; i++) {
        pushIf(
          prismOffset(
            `ohSlat${i}`,
            innerU0,
            innerU1,
            vMid,
            24,
            span.sill + 14 + i * slatH,
            slatH - 6,
            frameMat,
          ),
        );
      }
    } else if (db.operation === "doubleSwing" || db.operation === "unequalDouble") {
      const ratio = db.operation === "unequalDouble" ? 0.68 : 0.5;
      const splitU = innerU0 + innerW * (flipHand ? 1 - ratio : ratio);
      emitLeafPanel("leafL", innerU0, splitU - 6, vMid + leafShift, "right");
      emitLeafPanel("leafR", splitU + 6, innerU1, vMid + leafShift, "left");
    } else if (db.operation === "sliding") {
      const midU = (innerU0 + innerU1) / 2;
      emitLeafPanel("slideL", innerU0, midU + 20, vMid + 18, "right");
      emitLeafPanel("slideR", midU - 20, innerU1, vMid - 18, "left");
    } else if (db.operation === "pocket") {
      const shiftW = innerW * 0.35;
      const lu0 = flipHand ? innerU0 + shiftW : innerU0;
      const lu1 = flipHand ? innerU1 : innerU1 - shiftW;
      emitLeafPanel("pocketLeaf", lu0, lu1, vMid, flipHand ? "left" : "right");
    } else if (db.operation === "bifold") {
      const midU = (innerU0 + innerU1) / 2;
      emitLeafPanel("bfL", innerU0, midU - 8, vMid + leafShift, "none");
      emitLeafPanel("bfR", midU + 8, innerU1, vMid + leafShift, "left");
    } else {
      // singleSwing (preserve exact legacy IDs when flush)
      if (db.glazing === "flush") {
        pushIf(
          prismOffset(
            "leaf3d",
            innerU0,
            innerU1,
            vMid + leafShift,
            22,
            span.sill + 14,
            Math.max(50, leafH - 14),
            doorMat,
          ),
        );
        const latchU = flipHand ? innerU0 + 70 : innerU1 - 70;
        const handleZ = span.sill + Math.min(1000, leafH * 0.48);
        pushIf(prismOffset("handleExt", latchU - 45, latchU + 45, vMid + leafShift + 38, 14, handleZ, 26, BIM_MATERIAL_IDS.steel));
        pushIf(prismOffset("handleInt", latchU - 45, latchU + 45, vMid + leafShift - 38, 14, handleZ, 26, BIM_MATERIAL_IDS.steel));
      } else {
        emitLeafPanel("leaf3d", innerU0, innerU1, vMid + leafShift, flipHand ? "left" : "right");
      }
    }
    return out;
  }

  // Rated firestop penetration collar flange around non-shaft wall penetration sleeves
  if (
    opening.category === "opening" &&
    opening.parameters[SHAFT_PARAMETER] !== true &&
    typeof opening.parameters[FIRESTOP_SYSTEM_PARAMETER] === "string"
  ) {
    const collarT = 32;
    const out: Entity[] = [];
    const pushIf = (s: SolidEntity | null) => {
      if (s) out.push(s);
    };
    pushIf(prism("fireCollarB", uStart - collarT, uEnd + collarT, frameHalf + 24, span.sill - collarT, collarT, BIM_MATERIAL_IDS.steel));
    pushIf(prism("fireCollarT", uStart - collarT, uEnd + collarT, frameHalf + 24, span.sill + openH, collarT, BIM_MATERIAL_IDS.steel));
    pushIf(prism("fireCollarL", uStart - collarT, uStart, frameHalf + 24, span.sill, openH, BIM_MATERIAL_IDS.steel));
    pushIf(prism("fireCollarR", uEnd, uEnd + collarT, frameHalf + 24, span.sill, openH, BIM_MATERIAL_IDS.steel));
    return out;
  }

  return [];
}

/** One piece of a wall's body: a span along the wall and a band up it. */
interface SolidPiece {
  readonly suffix: string;
  readonly fromT: number;
  readonly toT: number;
  readonly base: number;
  readonly height: number;
}

/**
 * A wall's body split around its openings (spec.md §5.1).
 *
 * ⚠ **Pieces, NOT a boolean subtraction — and that is B6's discipline applied one storey up.**
 * B6 refuses to solve joins with the solid kernel because *"a model that looks right in 3D and
 * is wrong in every plan"* is the worst failure ordering. The same argument holds here: the
 * plan is solved first (the boundaries are interrupted over the opening), and the body is cut
 * into the pieces those same spans imply. There is no second solver to disagree with the
 * first, and no `manifold` call whose result the plan cannot see.
 *
 * It is also exactly what a wall with a window IS: a pier, a pier, a lintel and a sill.
 */
function solidPieces(openings: readonly OpeningSpan[], length: number, height: number): SolidPiece[] {
  if (!openings.length || length <= 0) {
    return [{ suffix: "solid", fromT: 0, toT: 1, base: 0, height }];
  }
  const pieces: SolidPiece[] = [];
  let cursor = 0;
  openings.forEach((o, i) => {
    const from = Math.max(cursor, o.from);
    if (from - cursor > 1e-6) {
      pieces.push({ suffix: `solid.${pieces.length}`, fromT: cursor / length, toT: from / length, base: 0, height });
    }
    // The sill below the opening, and the lintel above it. ⚠ A door has no sill piece
    // because its sill is 0 — the arithmetic produces that rather than a special case.
    if (o.sill > 1e-6) {
      pieces.push({ suffix: `sill.${i}`, fromT: o.from / length, toT: o.to / length, base: 0, height: o.sill });
    }
    if (height - o.head > 1e-6) {
      pieces.push({
        suffix: `lintel.${i}`,
        fromT: o.from / length,
        toT: o.to / length,
        base: o.head,
        height: height - o.head,
      });
    }
    cursor = Math.max(cursor, o.to);
  });
  if (length - cursor > 1e-6) {
    pieces.push({ suffix: `solid.${pieces.length}`, fromT: cursor / length, toT: 1, base: 0, height });
  }
  return pieces;
}

/**
 * A wall piece whose TOP follows a roof, as a profile extruded through the wall's thickness
 * and stood upright (spec.md §6.2, §4.1's *"a gable end is a wall whose top profile is a
 * shape, not a height"*).
 *
 * ⚠ **The same construction the roof plane uses, turned through a right angle**: a profile in
 * the element's own plane, extruded, then placed with `tilt`. A wall with a gable top is not a
 * prism, and there is no prismatic primitive that can be one — so rather than approximating it
 * with steps, the profile becomes the thing that is extruded and the thickness becomes the
 * extrusion. ⚠ **`engine/` learns nothing**; this is B2 again.
 *
 * ⚠ **Stepping it was the tempting alternative and it is the wrong one.** A stepped gable looks
 * like a gable at a glance, plots as a staircase in elevation, and puts a lie in every quantity
 * — §0.6's false-versus-incomplete line, from the side that is false.
 */
function profiledPiece(
  model: ElementModel,
  element: Element,
  footprint: readonly [{ start: Point; end: Point }, { start: Point; end: Point }],
  key: string,
  piece: SolidPiece,
  profile: readonly { t: number; height: number }[],
): SolidEntity | null {
  const [outer, inner] = footprint;
  const from = at(outer.start, outer.end, piece.fromT);
  const to = at(outer.start, outer.end, piece.toT);
  const run = Math.hypot(to.x - from.x, to.y - from.y);
  if (!(run > 1e-6) || profile.length < 2) return null;

  // The thickness, measured across from the outer face to the inner one.
  const innerFrom = at(inner.end, inner.start, 1 - piece.fromT);
  const thickness = Math.hypot(innerFrom.x - from.x, innerFrom.y - from.y);
  if (!(thickness > 1e-6)) return null;

  // ⚠ The profile is in the wall's ELEVATION plane: x along the run, y up. Its underside is the
  // piece's base and its top is whatever the roof said, so a gable comes out as one polygon
  // rather than as a stack of boxes.
  const loop: Point[] = [{ x: 0, y: piece.base }];
  for (const point of profile) {
    const x = run * ((point.t - piece.fromT) / (piece.toT - piece.fromT));
    const last = loop[loop.length - 1];
    if (Math.abs(x - last.x) > 1e-9 || Math.abs(point.height - last.y) > 1e-9) {
      loop.push({ x, y: point.height });
    }
  }
  loop.push({ x: run, y: piece.base });
  if (loop.length < 3) return null;
  if (loop.every((p) => p.y - piece.base <= 1e-6)) return null;

  const bearing = Math.atan2(to.y - from.y, to.x - from.x);
  const levelBase = model.level(element.level)?.elevation ?? 0;
  const solid: SolidEntity = {
    id: `${element.id}:${piece.suffix}`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: from.x, y: from.y },
    rotation: bearing,
    // ⚠ A quarter turn about the wall's own direction: the profile's +y becomes UP, and the
    // extrusion's +z becomes the wall's thickness direction — which is why `at` sits on the
    // outer face and the body grows inward from it.
    tilt: tiltAbout({ x: Math.cos(bearing), y: Math.sin(bearing), z: 0 }, Math.PI / 2),
    primitive: { kind: "extrusion", profileId: key, loop, height: thickness },
    generatedBy: key,
  };
  return levelBase !== 0 ? { ...solid, elevation: levelBase } : solid;
}

/**
 * The roof profile over a wall, or null when it is not attached to one.
 *
 * ⚠ **A wall attached to a roof it does not reach keeps its own height** rather than vanishing.
 * `roofProfileAlong` answers `null` for a point with no roof over it, and the wall's own height
 * is the honest reading there: the roof simply does not cover that end. Cutting it to zero
 * would delete a wall because somebody drew a roof slightly too small.
 */
function elementBaseElevation(model: ElementModel, el: Element): number {
  const lvl = model.level(el.level)?.elevation ?? 0;
  const off = el.parameters.baseOffset;
  return lvl + (typeof off === "number" && Number.isFinite(off) ? off : 0);
}

function attachedProfile(
  model: ElementModel,
  element: Element,
  line: { start: Point; end: Point },
  full: number,
): { t: number; height: number }[] | null {
  const roofId = element.parameters[ATTACHED_ROOF_PARAMETER];
  if (typeof roofId === "string" && roofId) {
    const roof = model.element(roofId);
    if (roof && roof.category === "roof") {
      const raw = roofProfileAlong(model, roof, line.start, line.end);
      if (raw.length) {
        const wallLevelBase = model.level(element.level)?.elevation ?? 0;
        const deltaZ = elementBaseElevation(model, roof) - wallLevelBase;
        const wallThick = totalThickness(stackOf(model, element).layers);
        const rSlope = Math.max(0, roofSlope(model, roof));
        const rThick = roofThickness(model, roof);
        const halfDrop = 0.5 * wallThick * Math.tan(rSlope);
        const vertRoof = rThick / Math.max(0.35, Math.cos(rSlope));
        const seatClearance = Math.max(0, halfDrop - Math.max(0, vertRoof - 35));
        return raw.map((point) => ({
          t: point.t,
          height:
            point.height === null
              ? full
              : Math.max(0, deltaZ + point.height - seatClearance),
        }));
      }
    }
  }
  return readWallElevationProfile(element.parameters[WALL_ELEVATION_PROFILE_PARAMETER]);
}

/** The part of a profile that lies over one piece, with its ends interpolated exactly. */
function clampProfile(
  profile: readonly { t: number; height: number }[],
  fromT: number,
  toT: number,
  base: number,
): { t: number; height: number }[] {
  const heightAt = (t: number): number => {
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i];
      const b = profile[i + 1];
      if (t >= a.t - 1e-12 && t <= b.t + 1e-12) {
        const span = b.t - a.t;
        return span <= 0 ? a.height : a.height + ((t - a.t) / span) * (b.height - a.height);
      }
    }
    return profile[profile.length - 1].height;
  };
  const inside = profile.filter((p) => p.t > fromT + 1e-12 && p.t < toT - 1e-12);
  const out = [
    { t: fromT, height: heightAt(fromT) },
    ...inside,
    { t: toT, height: heightAt(toT) },
  ];
  // ⚠ A piece whose whole top is at or below its own base has nothing to build.
  return out.every((p) => p.height <= base + 1e-6) ? [] : out;
}

/** Build one piece of a wall's body as a solid. */
function pieceSolid(
  model: ElementModel,
  element: Element,
  footprint: readonly [{ start: Point; end: Point }, { start: Point; end: Point }],
  key: string,
  piece: SolidPiece,
): SolidEntity | null {
  const [outer, inner] = footprint;
  const loop = [
    at(outer.start, outer.end, piece.fromT),
    at(outer.start, outer.end, piece.toT),
    at(inner.end, inner.start, 1 - piece.toT),
    at(inner.end, inner.start, 1 - piece.fromT),
  ];
  const area = Math.abs(
    loop.reduce((sum, p, i) => {
      const q = loop[(i + 1) % loop.length];
      return sum + (p.x * q.y - q.x * p.y);
    }, 0) / 2,
  );
  if (!Number.isFinite(area) || area < 1e-6 || piece.height <= 1e-6) return null;

  const origin = loop[0];
  const levelBase = model.level(element.level)?.elevation ?? 0;
  const elevation = levelBase + piece.base;
  const solid: SolidEntity = {
    id: `${element.id}:${piece.suffix}`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: origin.x, y: origin.y },
    rotation: 0,
    primitive: { kind: "extrusion", profileId: key, loop: toLocal(origin, 0, loop), height: piece.height },
    generatedBy: key,
  };
  return elevation !== 0 ? { ...solid, elevation } : solid;
}

/**
 * A grid line's plan geometry (spec.md §2.2).
 *
 * ⚠ **A datum you cannot see is not a datum.** `GRID` created the model object and §3.2's
 * inference aligned to it by name, but nothing drew it — so a drafter was aligning to something
 * invisible. That is the gap this closes.
 *
 * ⚠ **The line only — NO BUBBLE yet, and that is a decision rather than an omission.** §2.2
 * wants a named bubble at either or both ends, and §13.1 requires all annotation to be sized in
 * **paper units**: *"a 2.5 mm text height is 2.5 mm on the sheet at every view scale."* There is
 * no paper yet — sheets and views are Phase 3 — so a bubble emitted now would have to be sized
 * in model units, which is the one thing §13.1 forbids. Emitting it at a guessed size would bake
 * a wrong answer into every drawing made before Phase 3.
 *
 * The **Center** linetype is the drafting convention for a grid, and Draft already ships it.
 */
function emitGrid(grid: Grid, view?: RegenView): Entity[] {
  const key = graphKey("grid", grid.id);
  const out: Entity[] = [
    {
      ...makeLine(`${grid.id}:line`, grid.start, grid.end, EMIT_LAYER),
      linetype: "Center",
      generatedBy: key,
    },
  ];

  // ⚠ **§2.2's BUBBLE, unblocked at last.** This was a stated gap from Phase 1 and the reason
  // was never the geometry: §13.1 sizes all annotation in **paper units**, there was no paper,
  // and a bubble sized in model units would have baked a wrong answer into every drawing made
  // before views existed. A view has a scale now, so `paperToModel` gives the honest size.
  //
  // ⚠ **No scale, no bubble.** Without a view there is no paper, so the line draws alone
  // exactly as before — which keeps the old behaviour honest rather than guessing 1:100.
  if (!view?.scale) return out;

  // 3.5 mm on the sheet, which is the drafting convention and is what §13.1 means by a paper
  // unit: the same size on A1 at 1:50 and at 1:200.
  const radius = paperToModel(3.5, { scale: view.scale });
  const ends: [Point, boolean][] = [
    [grid.start, grid.bubbleStart],
    [grid.end, grid.bubbleEnd],
  ];
  for (const [at, wanted] of ends) {
    if (!wanted) continue;
    const other = at === grid.start ? grid.end : grid.start;
    const dx = at.x - other.x;
    const dy = at.y - other.y;
    const len = Math.hypot(dx, dy) || 1;
    // Pushed OUT beyond the end of the line by its own radius, so the circle sits clear of the
    // grid rather than straddling its end — which is how it is drawn and how it is read.
    const centre = { x: at.x + (dx / len) * radius, y: at.y + (dy / len) * radius };
    const suffix = at === grid.start ? "start" : "end";
    out.push({
      ...makeCircle(`${grid.id}:bubble.${suffix}`, centre, radius, EMIT_LAYER),
      generatedBy: key,
    });
    out.push({
      ...makeText(
        `${grid.id}:bubbleText.${suffix}`,
        centre,
        grid.name,
        // §13.1 again: 2.5 mm of text on the sheet, whatever the scale.
        paperToModel(2.5, { scale: view.scale }),
        EMIT_LAYER,
      ),
      generatedBy: key,
    });
  }
  return out;
}

/**
 * A mass's plan footprint and its solid (spec.md §3.6).
 *
 * ⚠ **The one element whose geometry is AUTHORED** (B16). Everything else in this file
 * derives geometry from parameters; a mass's footprint is the input a person drew, and its
 * height is a number they typed. That is not an exception to §0.2 — read B16 before
 * "fixing" it.
 *
 * ⚠ **A mass with no height draws NOTHING and says so.** A wall with no explicit height
 * measures level-to-level (§4.1) because a wall is derived and the model knows what it
 * should be; nothing in the model implies how tall an authored shape is meant to be, so a
 * default would author a building on the user's behalf.
 *
 * ⚠ **It draws in the plan, which §3.6 says it should not.** Masses are *"hidden by default
 * in plans, sections and elevations and shown by default in 3D views"* — that is a §11.3
 * view filter, and views are Phase 3. Emitting nothing instead would be worse: the mass
 * would be invisible and unpickable, so no face could be converted. Recorded in
 * `ROADMAP.md` rather than left to be found.
 */
function emitMass(model: ElementModel, element: Element): EmitResult {
  const points = massFootprint(element);
  if (!points) {
    return {
      entities: [],
      refusal:
        `Mass ${element.id} has no footprint — a mass is a closed shape of at least three ` +
        `points`,
    };
  }
  const height = massHeight(element);
  if (height === null) {
    return {
      entities: [],
      refusal:
        `Mass ${element.id} has no height, so it draws nothing. A mass's geometry is ` +
        `authored — give it a height rather than letting one be assumed.`,
    };
  }

  const key = graphKey("element", element.id);
  const entities: Entity[] = points.map((p, i) => ({
    ...makeLine(`${element.id}:e${i}`, p, points[(i + 1) % points.length], EMIT_LAYER),
    generatedBy: key,
  }));

  const base = model.level(element.level);
  const at = points[0];
  const solid: SolidEntity = {
    id: `${element.id}:solid`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: at.x, y: at.y },
    rotation: 0,
    primitive: {
      kind: "extrusion",
      profileId: key,
      loop: toLocal(at, 0, [...points]),
      height,
    },
    generatedBy: key,
  };
  entities.push(base && base.elevation !== 0 ? { ...solid, elevation: base.elevation } : solid);
  return { entities, refusal: null };
}

/**
 * A floor's geometry (spec.md §6.1) — **Phase 4, slice 1.**
 *
 * ⚠ **Where the boundary sits in the slab is `floor.ts`'s `FLOOR_ALIGNMENTS`** — top, core top,
 * core bottom or bottom, defaulting to the top. It was hardcoded to the top until 2026-07-31.
 * This function asks for the offsets and places layers between them; it decides nothing.
 *
 * ⚠ **One solid per LAYER, not one per floor**, matching the wall's discipline in reverse. A
 * single slab-shaped box would draw the same thing in plan and lie in section the moment
 * §11.6's poché reads layer functions — and §6.1 asks for *"the same consequences in section"*
 * as a wall's stack, which cannot be true of geometry that has no layers in it.
 */
function emitFloor(model: ElementModel, element: Element): EmitResult {
  const loc = element.location;
  if (!loc || loc.kind !== "boundary") {
    return {
      entities: [],
      refusal:
        `Floor ${element.id} has no boundary sketch to build from` +
        (loc ? ` — it has a ${loc.kind} location, which is a wall's shape, not a floor's` : ""),
    };
  }
  const refusal = boundaryRefusal(loc.points);
  if (refusal) return { entities: [], refusal: `Floor ${element.id}: ${refusal}` };

  const points = normalisedBoundary(loc.points);
  const key = graphKey("element", element.id);

  // §6.1's plan: the OUTLINE. The layers show in section, which is where §4.2 says they show.
  const entities: Entity[] = points.map((p, i) => ({
    ...makeLine(`${element.id}:e${i}`, p, points[(i + 1) % points.length], EMIT_LAYER),
    generatedBy: key,
  }));

  const levelBase = model.level(element.level)?.elevation ?? 0;
  const openings = slabOpeningLoops(model, element, levelBase);
  const holeLoops = openings.map((o) => o.loop);
  openings.forEach((op, k) => {
    op.loop.forEach((p, j) => {
      entities.push({
        ...makeLine(`${element.id}:op${k}:e${j}`, p, op.loop[(j + 1) % op.loop.length]!, EMIT_LAYER),
        generatedBy: key,
      });
    });
    if (op.loop.length >= 4) {
      entities.push({
        ...makeLine(`${element.id}:op${k}:x0`, op.loop[0]!, op.loop[2]!, EMIT_LAYER),
        linetype: "DASHED",
        generatedBy: key,
      });
      entities.push({
        ...makeLine(`${element.id}:op${k}:x1`, op.loop[1]!, op.loop[3]!, EMIT_LAYER),
        linetype: "DASHED",
        generatedBy: key,
      });
    }
  });

  const subLoops = holeLoops.length > 0 ? subtractRectangularHoles(points, holeLoops) : [points];
  const layers = floorLayers(model, element);
  const alignment = floorAlignment(model, element);
  const placed = floorLayerOffsets(layers, alignment);
  if (placed.refusal) {
    // ⚠ The whole floor is refused rather than drawn at a guessed height. A slab placed half a
    // build-up out is the error nobody finds until it is dimensioned — §4.1's own reasoning for
    // refusing the wall case, and the same consequence one axis over.
    return { entities: [], refusal: `Floor ${element.id}: ${placed.refusal}` };
  }
  const slopeSpec = readSlabSlope(element.parameters[SLAB_SLOPE_PARAMETER] ?? null);
  if (slopeSpec) {
    entities.push(...emitSlabSlopePlanEntities(element.id, key, points, slopeSpec, 120));
    const facets = triangulateSlopedSlab(points, slopeSpec);
    layers.forEach((layer, i) => {
      const base = placed.offsets[i + 1];
      facets.forEach((facet, fIdx) => {
        const solid: SolidEntity = {
          id: `${element.id}:L${i}.s${fIdx}`,
          type: "solid",
          layerId: EMIT_LAYER,
          ...DEFAULT_APPEARANCE,
          at: { x: facet.origin.x, y: facet.origin.y },
          rotation: 0,
          elevation: levelBase + base + facet.originOffset,
          ...(Math.abs(facet.tiltAngle) > 1e-6
            ? { tilt: tiltAbout(facet.tiltAxis, facet.tiltAngle) }
            : {}),
          primitive: {
            kind: "extrusion",
            profileId: key,
            loop: toLocal(facet.origin, 0, facet.loop),
            height: layer.thickness,
          },
          generatedBy: key,
        };
        entities.push(solid);
      });
    });
    return { entities, refusal: null };
  }

  layers.forEach((layer, i) => {
    // Layer `i` runs from `offsets[i]` down to `offsets[i + 1]`, relative to the level.
    const base = placed.offsets[i + 1];
    const elevation = levelBase + base;
    subLoops.forEach((sub, pIdx) => {
      const origin = sub[0]!;
      const id = holeLoops.length === 0 ? `${element.id}:L${i}` : `${element.id}:L${i}.p${pIdx}`;
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        at: { x: origin.x, y: origin.y },
        rotation: 0,
        primitive: {
          kind: "extrusion",
          profileId: key,
          loop: toLocal(origin, 0, sub),
          height: layer.thickness,
        },
        generatedBy: key,
      };
      entities.push(elevation !== 0 ? { ...solid, elevation } : solid);
    });
  });

  return { entities, refusal: null };
}

/**
 * A stair's plan geometry (spec.md §7.1) — **Phase 4, slice 3.**
 *
 * ⚠ **§7.1's plan representation is VIEW-DEPENDENT and this is not, yet.** *"Up/down arrows,
 * the break line, cut and beyond linework — follows the view's cut plane."* Build has detail
 * levels (§11.5) but **no cut plane**, so this draws the whole flight with an up arrow and no
 * break line. Drawing a break line at a guessed height would put a line on a plan that no view
 * setting justifies — which is worse than drawing the flight whole and saying so.
 */
function emitStair(model: ElementModel, element: Element): EmitResult {
  const geomRes = solveStairGeometry(model, element);
  if ("refusal" in geomRes) return { entities: [], refusal: geomRes.refusal };
  const geom = geomRes.geometry;
  const key = graphKey("element", element.id);
  const line = (id: string, a: Point, b: Point) => ({
    ...makeLine(id, a, b, EMIT_LAYER),
    generatedBy: key,
  });

  const emitFlight = (
    f: (typeof geom.flights)[number],
    prefix: string,
    includeUpArrow: boolean,
  ): Entity[] => {
    const out: Entity[] = [];
    const half = f.width / 2;
    const atF = (along: number, across: number) => ({
      x: f.start.x + f.dir.x * along + f.normal.x * across,
      y: f.start.y + f.dir.y * along + f.normal.y * across,
    });
    out.push(line(`${prefix}s0`, atF(0, half), atF(f.run, half)));
    out.push(line(`${prefix}s1`, atF(0, -half), atF(f.run, -half)));
    for (let i = 1; i <= f.treadCount; i++) {
      out.push(line(`${prefix}t${i}`, atF(i * f.treadDepth, half), atF(i * f.treadDepth, -half)));
    }
    const treadThickness = Math.max(30, Math.min(50, f.riserHeight * 0.3));
    const treadLoop: Point[] = [
      { x: 0, y: 0 },
      { x: f.treadDepth, y: 0 },
      { x: f.treadDepth, y: f.width },
      { x: 0, y: f.width },
    ];
    const riserLoop: Point[] = [
      { x: 0, y: 0 },
      { x: Math.min(25, f.treadDepth * 0.12), y: 0 },
      { x: Math.min(25, f.treadDepth * 0.12), y: f.width },
      { x: 0, y: f.width },
    ];
    const construction = readStairConstruction(model, element);
    const treadMat =
      construction === "monolithicConcrete" ? BIM_MATERIAL_IDS.concrete : BIM_MATERIAL_IDS.wood;
    const treadSolidH =
      construction === "openSteelMonoStringer" ? Math.max(45, treadThickness + 10) : f.riserHeight;
    if (f.riserHeight > 0 && f.treadDepth > 0 && f.width > 0) {
      for (let i = 0; i < f.treadCount; i++) {
        const treadElev =
          construction === "openSteelMonoStringer"
            ? f.baseZ + (i + 1) * f.riserHeight - treadSolidH
            : f.baseZ + i * f.riserHeight;
        const treadSolid: SolidEntity = {
          id: `${prefix}tread3d-${i}`,
          type: "solid",
          layerId: EMIT_LAYER,
          ...DEFAULT_APPEARANCE,
          material: treadMat,
          at: atF(i * f.treadDepth, -half),
          rotation: f.bearing,
          primitive: {
            kind: "extrusion",
            profileId: key,
            loop: treadLoop,
            height: treadSolidH,
          },
          generatedBy: key,
        };
        out.push(treadElev !== 0 ? { ...treadSolid, elevation: treadElev } : treadSolid);
        if (construction !== "openSteelMonoStringer" && f.riserHeight - treadThickness > 1) {
          const riserSolid: SolidEntity = {
            id: `${prefix}riser3d-${i}`,
            type: "solid",
            layerId: EMIT_LAYER,
            ...DEFAULT_APPEARANCE,
            material: BIM_MATERIAL_IDS.concrete,
            at: atF(i * f.treadDepth, -half),
            rotation: f.bearing,
            primitive: {
              kind: "extrusion",
              profileId: key,
              loop: riserLoop,
              height: f.riserHeight - treadThickness,
            },
            generatedBy: key,
          };
          out.push(treadElev !== 0 ? { ...riserSolid, elevation: treadElev } : riserSolid);
        }
      }
      const totalRise = f.treadCount * f.riserHeight;
      const slopeLen = Math.hypot(f.run, totalRise);
      const rake = Math.atan2(totalRise, f.run);
      if (construction === "openSteelMonoStringer") {
        // Single central steel spine mono-stringer beam
        const spineW = 120;
        const spineD = 220;
        const spineLoop: Point[] = [
          { x: -spineW / 2, y: -spineD },
          { x: spineW / 2, y: -spineD },
          { x: spineW / 2, y: 0 },
          { x: -spineW / 2, y: 0 },
        ];
        const spine: SolidEntity = {
          id: `${prefix}monoSpine`,
          type: "solid",
          layerId: EMIT_LAYER,
          ...DEFAULT_APPEARANCE,
          material: BIM_MATERIAL_IDS.steel,
          at: atF(0, 0),
          rotation: Math.atan2(f.normal.y, f.normal.x),
          tilt: tiltAbout({ x: f.normal.x, y: f.normal.y, z: 0 }, Math.PI / 2 - rake),
          primitive: { kind: "extrusion", profileId: key, loop: spineLoop, height: slopeLen },
          generatedBy: key,
        };
        out.push(f.baseZ !== 0 ? { ...spine, elevation: f.baseZ } : spine);
      } else if (construction === "monolithicConcrete") {
        // Continuous inclined monolithic concrete waist slab
        const waistD = 180;
        const waistLoop: Point[] = [
          { x: -half, y: -waistD },
          { x: half, y: -waistD },
          { x: half, y: 0 },
          { x: -half, y: 0 },
        ];
        const waist: SolidEntity = {
          id: `${prefix}waistSlab`,
          type: "solid",
          layerId: EMIT_LAYER,
          ...DEFAULT_APPEARANCE,
          material: BIM_MATERIAL_IDS.concrete,
          at: atF(0, 0),
          rotation: Math.atan2(f.normal.y, f.normal.x),
          tilt: tiltAbout({ x: f.normal.x, y: f.normal.y, z: 0 }, Math.PI / 2 - rake),
          primitive: { kind: "extrusion", profileId: key, loop: waistLoop, height: slopeLen },
          generatedBy: key,
        };
        out.push(f.baseZ !== 0 ? { ...waist, elevation: f.baseZ } : waist);
      } else {
        const stringerW = 50;
        const stringerDepth = Math.max(180, f.riserHeight * 1.15);
        const stringerLoop: Point[] = [
          { x: -stringerW / 2, y: -stringerDepth * 0.5 },
          { x: stringerW / 2, y: -stringerDepth * 0.5 },
          { x: stringerW / 2, y: stringerDepth * 0.35 },
          { x: -stringerW / 2, y: stringerDepth * 0.35 },
        ];
        for (const [suffix, side] of [["strL", -half - stringerW / 2], ["strR", half + stringerW / 2]] as const) {
          const stringer: SolidEntity = {
            id: `${prefix}${suffix}`,
            type: "solid",
            layerId: EMIT_LAYER,
            ...DEFAULT_APPEARANCE,
            material: BIM_MATERIAL_IDS.steel,
            at: atF(0, side),
            rotation: Math.atan2(f.normal.y, f.normal.x),
            tilt: tiltAbout({ x: f.normal.x, y: f.normal.y, z: 0 }, Math.PI / 2 - rake),
            primitive: {
              kind: "extrusion",
              profileId: key,
              loop: stringerLoop,
              height: slopeLen,
            },
            generatedBy: key,
          };
          out.push(f.baseZ !== 0 ? { ...stringer, elevation: f.baseZ } : stringer);
        }
      }
    }
    out.push(line(`${prefix}up`, atF(0, 0), atF(f.run, 0)));
    if (includeUpArrow) {
      const head = Math.min(f.treadDepth, half) * 0.6;
      out.push(line(`${prefix}up.a`, atF(f.run, 0), atF(f.run - head, head * 0.6)));
      out.push(line(`${prefix}up.b`, atF(f.run, 0), atF(f.run - head, -head * 0.6)));
    }
    return out;
  };

  if (geom.shape === "straight") {
    return { entities: emitFlight(geom.flights[0]!, `${element.id}:`, true), refusal: null };
  }

  const entities: Entity[] = [];
  geom.flights.forEach((f, idx) => {
    const isLast = idx === geom.flights.length - 1;
    entities.push(...emitFlight(f, `${element.id}:f${idx}:`, isLast));
  });
  geom.landings.forEach((ld, idx) => {
    const b = ld.boundary;
    b.forEach((p, j) => {
      entities.push(line(`${element.id}:land${idx}:e${j}`, p, b[(j + 1) % b.length]!));
    });
    const origin = b[0]!;
    const slab: SolidEntity = {
      id: `${element.id}:land${idx}:slab`,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      material: BIM_MATERIAL_IDS.concrete,
      at: { x: origin.x, y: origin.y },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: key,
        loop: toLocal(origin, 0, b as Point[]),
        height: ld.thickness,
      },
      generatedBy: key,
    };
    const elev = ld.elevationZ - ld.thickness;
    entities.push(elev !== 0 ? { ...slab, elevation: elev } : slab);
  });
  return { entities, refusal: null };
}

/**
 * A roof's plan geometry (spec.md §6.2) — **Phase 4.**
 *
 * ⚠ **The eaves, the hips, the ridges and the verges — which is what a roof PLAN is.** §6.2's
 * hips and valleys are the drawing; the solid is the model. A roof plan that showed only an
 * outline would be a rectangle on a drawing that claims to be a roof.
 *
 * ⚠ **A roof whose skeleton conflicts draws NOTHING and is reported** (§0.6, an Error, raised in
 * `regenerate`). §6.2 asks for exactly that: *"reports which edges conflict rather than producing
 * a self-intersecting shape."* Drawing the eaves alone would be worse than drawing nothing — it
 * looks like a finished flat roof rather than an unresolved one.
 */
function emitRoof(model: ElementModel, element: Element): EmitResult {
  // §6.2's second construction. ⚠ Which one a roof IS comes from its location, not from a flag.
  if (roofConstruction(element) === "extrusion") return emitExtrusionRoof(model, element);

  const solved = resolveRoof(model, element);
  if ("refusal" in solved) return { entities: [], refusal: solved.refusal };
  if (isConflict(solved.skeleton)) {
    // ⚠ Not a `refusal` — the Error is filed by `regenerate` through §0.6's panel and marker,
    // which is where a standing fact about the model belongs. Reporting it twice would put one
    // problem in two registers that close differently (§0.6's own rule about clash runs).
    return { entities: [], refusal: null };
  }

  const key = graphKey("element", element.id);
  const levelBase = elementBaseElevation(model, element);
  const eaves = solved.eaves;
  const entities: Entity[] = eaves.map((p, i) => ({
    ...makeLine(`${element.id}:e${i}`, p, eaves[(i + 1) % eaves.length], EMIT_LAYER),
    generatedBy: key,
    ...(levelBase !== 0 ? { elevation: levelBase } : {}),
  }));

  const roofOpenings = slabOpeningLoops(model, element, levelBase);
  roofOpenings.forEach((op, k) => {
    op.loop.forEach((p, j) => {
      entities.push({
        ...makeLine(`${element.id}:op${k}:e${j}`, p, op.loop[(j + 1) % op.loop.length]!, EMIT_LAYER),
        generatedBy: key,
        ...(levelBase !== 0 ? { elevation: levelBase } : {}),
      });
    });
    if (op.category !== "window" && op.loop.length >= 4) {
      entities.push({
        ...makeLine(`${element.id}:op${k}:x0`, op.loop[0]!, op.loop[2]!, EMIT_LAYER),
        linetype: "DASHED",
        generatedBy: key,
        ...(levelBase !== 0 ? { elevation: levelBase } : {}),
      });
      entities.push({
        ...makeLine(`${element.id}:op${k}:x1`, op.loop[1]!, op.loop[3]!, EMIT_LAYER),
        linetype: "DASHED",
        generatedBy: key,
        ...(levelBase !== 0 ? { elevation: levelBase } : {}),
      });
    }
  });

  // ⚠ **One tilted extrusion per roof PLANE, not one solid per roof.** A roof is a set of
  // planes meeting at hips, valleys and ridges, and a single body would have no way to carry a
  // different pitch on each — which is §6.2's whole first clause. It also matches the wall's and
  // the floor's discipline: a solid per thing a section would draw separately.
  for (const face of roofFaces(model, element, solved)) {
    const faceHoles =
      Math.abs(face.pitch) < 1e-3 && roofOpenings.length > 0
        ? roofOpenings.map((op) => toLocal(face.at, face.rotation, op.loop))
        : [];
    const faceLoops =
      faceHoles.length > 0 ? subtractRectangularHoles(face.loop, faceHoles) : [face.loop];
    faceLoops.forEach((subLoop, pIdx) => {
      const solid: SolidEntity = {
        id: faceHoles.length === 0 ? `${element.id}:F${face.edge}` : `${element.id}:F${face.edge}.p${pIdx}`,
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        at: face.at,
        rotation: face.rotation,
        tilt: tiltAbout({ x: Math.cos(face.rotation), y: Math.sin(face.rotation), z: 0 }, face.pitch),
        primitive: {
          kind: "extrusion",
          profileId: key,
          loop: subLoop,
          height: face.thickness,
        },
        generatedBy: key,
      };
      entities.push(levelBase !== 0 ? { ...solid, elevation: levelBase } : solid);
    });
  }

  solved.skeleton.arcs.forEach((arc, i) => {
    // ⚠ Drawn at the ARC'S OWN HEIGHT, not at the eave. A ridge plotted at eave level is a
    // plan that is right and a section that is wrong, and §11.6's projection reads elevation.
    // Both ends of an arc are at the same height for a ridge and differ for a hip, so the
    // higher end is used and the slope is the solid's job rather than the line's.
    const elevation = levelBase + Math.max(arc.heightA, arc.heightB);
    const line = {
      ...makeLine(`${element.id}:${arc.kind}${i}`, arc.a, arc.b, EMIT_LAYER),
      generatedBy: key,
    };
    entities.push(elevation !== 0 ? { ...line, elevation } : line);
  });

  return { entities, refusal: null };
}

/**
 * §6.2's **roof by extrusion** — a section swept along the roof's location line.
 *
 * ⚠ **The same construction the roof PLANE and the gable WALL use, turned again**: a profile in
 * the element's own plane, extruded, then placed with `tilt`. Three different shapes in this
 * product are now "a profile pushed along an axis that is not Z", and none of them needed
 * anything new in `engine/` — which is the whole of what B2 buys.
 */
function emitExtrusionRoof(model: ElementModel, element: Element): EmitResult {
  const solved = resolveExtrusionRoof(model, element);
  if (!solved) return { entities: [], refusal: `Roof ${element.id} has no line to sweep along.` };
  if ("refusal" in solved) return { entities: [], refusal: solved.refusal };

  const { start, end, section, span } = solved;
  const key = graphKey("element", element.id);
  const levelBase = elementBaseElevation(model, element);
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const u = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  // The section runs ACROSS the path; the roof is centred on the line it was drawn along.
  const across = { x: -u.y, y: u.x };
  const origin = { x: start.x - across.x * (span / 2), y: start.y - across.y * (span / 2) };

  // §6.2's plan: the roof's outline on the ground — the span by the run.
  const corner = (a: number, b: number): Point => ({
    x: origin.x + across.x * a + u.x * b,
    y: origin.y + across.y * a + u.y * b,
  });
  const outline = [corner(0, 0), corner(span, 0), corner(span, length), corner(0, length)];
  const entities: Entity[] = outline.map((p, i) => ({
    ...makeLine(`${element.id}:e${i}`, p, outline[(i + 1) % outline.length], EMIT_LAYER),
    generatedBy: key,
    ...(levelBase !== 0 ? { elevation: levelBase } : {}),
  }));

  // ⚠ The RIDGE of a mono-pitch is its high edge and of a barrel its crown, and both are just
  // "the highest point of the section" — so one line covers both rather than two special cases.
  const peak = section.reduce((m, p) => (p.y > m.y ? p : m), section[0]);
  const ridge = {
    ...makeLine(`${element.id}:ridge0`, corner(peak.x, 0), corner(peak.x, length), EMIT_LAYER),
    generatedBy: key,
  };
  entities.push(levelBase + peak.y !== 0 ? { ...ridge, elevation: levelBase + peak.y } : ridge);

  const bearing = Math.atan2(across.y, across.x);
  const solid: SolidEntity = {
    id: `${element.id}:F0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: origin,
    rotation: bearing,
    // A quarter turn about the SECTION's own axis: the profile's +y becomes up, and the
    // extrusion runs along the path.
    tilt: tiltAbout({ x: across.x, y: across.y, z: 0 }, Math.PI / 2),
    primitive: { kind: "extrusion", profileId: key, loop: [...section], height: length },
    generatedBy: key,
  };
  entities.push(levelBase !== 0 ? { ...solid, elevation: levelBase } : solid);

  return { entities, refusal: null };
}

/**
 * §6.2's roof trim — a section swept along the roof edge it hangs on.
 *
 * ⚠ **The FOURTH use of the same construction** (roof plane, gable wall, extrusion roof, this):
 * a profile in the element's own plane, extruded, placed with `tilt`. That it keeps working
 * without touching `engine/` is B2 paying for itself — the element layer places solids and the
 * engine never learns what any of them are.
 *
 * ⚠ **It follows the EAVE, which already includes the overhang.** A fascia positioned from the
 * roof's boundary rather than its eave would sit inside the building by exactly the overhang —
 * which is where the wall is, so it would look plausible and be wrong by 300.
 */
function emitTrim(model: ElementModel, element: Element): EmitResult {
  const resolved = resolveTrim(model, element);
  if ("refusal" in resolved) return { entities: [], refusal: resolved.refusal };

  const type = model.type(element.typeId);
  const kind = readTrimKind(type?.values[TRIM_KIND_PARAMETER]);
  const depth = numberParam(type?.values[DEPTH_PARAMETER], DEFAULT_TRIM_DEPTH);
  const thickness = numberParam(type?.values[TRIM_THICKNESS_PARAMETER], DEFAULT_TRIM_THICKNESS);
  const section = trimSection(kind, depth, thickness);
  if (section.length < 3) {
    return { entities: [], refusal: `Roof trim ${element.id} has no section to sweep.` };
  }

  const { start, end } = resolved;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length > 1e-6)) {
    return { entities: [], refusal: `Roof trim ${element.id}'s edge has no length.` };
  }
  const u = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  // ⚠ OUTWARD from the roof. The eave ring is counter-clockwise, so the interior is to the left
  // and outward is to the right — the direction a fascia hangs and a gutter sits.
  const outward = { x: u.y, y: -u.x };

  const key = graphKey("element", element.id);
  const hostRoof = element.host?.kind === "element" ? model.element(element.host.id) : undefined;
  const levelBase = hostRoof
    ? elementBaseElevation(model, hostRoof)
    : elementBaseElevation(model, element);
  const bearing = Math.atan2(outward.y, outward.x);

  // §6.2's plan: the line the trim runs along, so it appears on a roof plan.
  const entities: Entity[] = [
    {
      ...makeLine(`${element.id}:run`, start, end, EMIT_LAYER),
      generatedBy: key,
      ...(levelBase !== 0 ? { elevation: levelBase } : {}),
    },
  ];

  const solid: SolidEntity = {
    id: `${element.id}:F0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    // ⚠⚠ **`end`, NOT `start`, and the asymmetry with `emitExtrusionRoof` is the whole bug this
    // line fixes.** A quarter-turn about `outward` sends the extrusion's local +z to **−u**, so
    // the body sweeps BACKWARD along the eave from wherever `at` is. Anchored at `start` it ran
    // the full length off the end of the building — a fascia 10 m from any roof, in plan and in
    // section, while the `run` LINE (which every test read) stayed exactly on the eave.
    // `emitExtrusionRoof` looks identical and is correct because its axis is the *left* normal
    // (`-u.y, u.x`) rather than the right one, which reverses the sweep. Anchoring at `end` fixes
    // the direction without touching the section's orientation, which was already right.
    at: { x: end.x, y: end.y },
    rotation: bearing,
    tilt: tiltAbout({ x: outward.x, y: outward.y, z: 0 }, Math.PI / 2),
    primitive: { kind: "extrusion", profileId: key, loop: [...section], height: length },
    generatedBy: key,
  };
  entities.push(levelBase !== 0 ? { ...solid, elevation: levelBase } : solid);
  return { entities, refusal: null };
}

/** A type value read as a positive number, or the default. */
function numberParam(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * A ceiling's geometry (spec.md §6.3) — **Phase 4.**
 *
 * ⚠ **The GRID is the deliverable.** §6.3's own reasoning: *"the whole point of a reflected
 * ceiling plan is where the tiles land."* A ceiling that drew only its outline and a slab would
 * be a floor upside down, and the drawing it exists to produce would be blank.
 *
 * ⚠ **The boundary is the UNDERSIDE and the slab sits above it** — `ceiling.ts` says why, and
 * flags it as the same kind of decision §6.1's floor alignment was before it became a parameter.
 */
function emitCeiling(model: ElementModel, element: Element): EmitResult {
  const loc = element.location;
  if (!loc || loc.kind !== "boundary") {
    return {
      entities: [],
      refusal: `Ceiling ${element.id} has no boundary sketch to build from`,
    };
  }
  const refusal = ceilingRefusal(loc.points);
  if (refusal) return { entities: [], refusal: `Ceiling ${element.id}: ${refusal}` };

  const points = normalisedBoundary(loc.points);
  const key = graphKey("element", element.id);
  const levelBase = model.level(element.level)?.elevation ?? 0;
  const soffit = levelBase + ceilingOffset(element);

  const entities: Entity[] = points.map((p, i) => ({
    ...makeLine(`${element.id}:e${i}`, p, points[(i + 1) % points.length], EMIT_LAYER),
    generatedBy: key,
    ...(soffit !== 0 ? { elevation: soffit } : {}),
  }));

  // §6.3's grid, at the ceiling's own face — which is where a reflected ceiling plan reads it.
  ceilingGridLines(points, ceilingGrid(model, element)).forEach((line, i) => {
    const entity = {
      ...makeLine(`${element.id}:g${i}`, line.a, line.b, EMIT_LAYER),
      generatedBy: key,
    };
    entities.push(soffit !== 0 ? { ...entity, elevation: soffit } : entity);
  });

  const origin = points[0];
  const thick = ceilingThickness(model, element);
  const style = readCeilingStyle(model, element);
  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: origin.x, y: origin.y },
    rotation: 0,
    primitive: {
      kind: "extrusion",
      profileId: key,
      loop: toLocal(origin, 0, points),
      height: thick,
    },
    generatedBy: key,
  };
  const baseSlabZ = style === "tray" ? soffit + 180 : soffit;
  entities.push(baseSlabZ !== 0 ? { ...solid, elevation: baseSlabZ } : solid);

  if (style === "tray" || style === "coffered") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const addBox = (id: string, x0: number, y0: number, x1: number, y1: number, z: number, h: number) => {
      if (x1 - x0 < 20 || y1 - y0 < 20) return;
      const pts: Point[] = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
      const o = pts[0]!;
      entities.push({
        id,
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        at: { x: o.x, y: o.y },
        rotation: 0,
        elevation: z,
        primitive: { kind: "extrusion", profileId: key, loop: toLocal(o, 0, pts), height: h },
        generatedBy: key,
      });
    };
    if (style === "tray" && maxX - minX >= 1800 && maxY - minY >= 1800) {
      const inset = 450;
      addBox(`${element.id}:trayS`, minX, minY, maxX, minY + inset, soffit, 180);
      addBox(`${element.id}:trayN`, minX, maxY - inset, maxX, maxY, soffit, 180);
      addBox(`${element.id}:trayW`, minX, minY + inset, minX + inset, maxY - inset, soffit, 180);
      addBox(`${element.id}:trayE`, maxX - inset, minY + inset, maxX, maxY - inset, soffit, 180);
    } else if (style === "coffered" && maxX - minX >= 1200 && maxY - minY >= 1200) {
      const ribW = 90;
      const ribH = 120;
      const stepX = Math.max(900, (maxX - minX) / 4);
      const stepY = Math.max(900, (maxY - minY) / 4);
      let idx = 0;
      for (let x = minX + stepX; x < maxX - 200 && idx < 12; x += stepX) {
        addBox(`${element.id}:cofX${idx++}`, x - ribW / 2, minY, x + ribW / 2, maxY, soffit - ribH, ribH);
      }
      for (let y = minY + stepY; y < maxY - 200 && idx < 24; y += stepY) {
        addBox(`${element.id}:cofY${idx++}`, minX, y - ribW / 2, maxX, y + ribW / 2, soffit - ribH, ribH);
      }
    }
  }

  return { entities, refusal: null };
}

/**
 * A ramp's plan geometry (spec.md §7.2) — **Phase 4.**
 *
 * ⚠ **The stair's drawing minus the risers, which is what §7.2's *"the same object"* means on
 * the page too.** Two edges, a walking line with an up arrow, and — the one thing a stair's plan
 * does not have — the **gradient written on it**, because a ramp's slope is the fact a drawing
 * is read for and it is invisible in plan otherwise.
 *
 * ⚠ **The run is drawn to the SOLVED going, not to the drawn line.** They are the same number
 * when the going came from the line, and differ when a gradient was fixed — and in that case the
 * solved arithmetic is the truth, which is §7.1's claim carried over.
 */
function emitRamp(model: ElementModel, element: Element): EmitResult {
  const loc = element.location;
  if (!loc || loc.kind !== "line") {
    return { entities: [], refusal: `Ramp ${element.id} has no run line to build from` };
  }
  const solved = solveRamp(model, element);
  if ("refusal" in solved) return { entities: [], refusal: solved.refusal };
  const { rise, going, width } = solved.solution;

  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return { entities: [], refusal: `Ramp ${element.id} has zero length` };
  const d = { x: dx / len, y: dy / len };
  const n = { x: -d.y, y: d.x };
  const bearing = Math.atan2(dy, dx);
  const half = width / 2;
  const at = (along: number, across: number): Point => ({
    x: loc.start.x + d.x * along + n.x * across,
    y: loc.start.y + d.y * along + n.y * across,
  });

  const key = graphKey("element", element.id);
  const line = (id: string, a: Point, b: Point) => ({
    ...makeLine(id, a, b, EMIT_LAYER),
    generatedBy: key,
  });

  const entities: Entity[] = [
    line(`${element.id}:s0`, at(0, half), at(going, half)),
    line(`${element.id}:s1`, at(0, -half), at(going, -half)),
    // The head and the foot — a ramp has no nosings to mark them.
    line(`${element.id}:t0`, at(0, half), at(0, -half)),
    line(`${element.id}:t1`, at(going, half), at(going, -half)),
  ];
  // 3D sloped ramp slab whose top surface runs from baseZ at foot to baseZ + rise at top.
  const thickness =
    typeof element.parameters["thickness"] === "number" &&
    Number.isFinite(element.parameters["thickness"]) &&
    element.parameters["thickness"] > 0
      ? element.parameters["thickness"]
      : 150;
  const slopeLen = Math.hypot(going, rise);
  if (slopeLen > 0 && width > 0 && thickness > 0) {
    const rake = Math.atan2(rise, going);
    const baseZ = model.level(element.level)?.elevation ?? 0;
    const rampElev = baseZ - thickness * Math.cos(rake);
    const solid: SolidEntity = {
      id: `${element.id}:ramp3d`,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      at: {
        x: loc.start.x + d.x * thickness * Math.sin(rake),
        y: loc.start.y + d.y * thickness * Math.sin(rake),
      },
      rotation: bearing,
      tilt: tiltAbout({ x: n.x, y: n.y, z: 0 }, -rake),
      primitive: {
        kind: "extrusion",
        profileId: key,
        loop: [
          { x: 0, y: -half },
          { x: slopeLen, y: -half },
          { x: slopeLen, y: half },
          { x: 0, y: half },
        ],
        height: thickness,
      },
      generatedBy: key,
    };
    entities.push(rampElev !== 0 ? { ...solid, elevation: rampElev } : solid);
  }
  // §7.1's up arrow, unchanged: the walking line with a head at the top.
  entities.push(line(`${element.id}:up`, at(0, 0), at(going, 0)));
  const head = Math.min(going * 0.1, half) * 0.6;
  entities.push(line(`${element.id}:up.a`, at(going, 0), at(going - head, head * 0.6)));
  entities.push(line(`${element.id}:up.b`, at(going, 0), at(going - head, -head * 0.6)));

  return { entities, refusal: null };
}

/**
 * A railing's geometry (spec.md §7.3) — **Phase 4.**
 *
 * ⚠⚠ **The BALUSTERS are the deliverable, because the spacing rule is** (§7.3, and `railing.ts`
 * carries the reasoning). A railing that drew one line along its path would make §7.3's sharp
 * clause — *"specified as a rule and not as a count"* — a thing nobody could see, which is how
 * §6.3's ceiling would have shipped as a floor upside down.
 *
 * ⚠ **The plan lines are drawn at the path's BASE elevation, which for a raking railing is a
 * projection.** That is what a plan is. A stair railing's handrail is not flat and cannot be one
 * `elevation` on one entity, so its rake lives in the solid and its plan is the run.
 *
 * ⚠ **Every post and baluster is a VERTICAL extrusion of the same length**, even on a rake —
 * because the handrail runs parallel to the walking surface, so the vertical gap beneath it is
 * constant. That is a fact about the geometry rather than a simplification, and it is why a
 * raking railing needs no per-baluster arithmetic.
 */
function emitRailing(model: ElementModel, element: Element): EmitResult {
  const resolved = railingPaths(model, element);
  if ("refusal" in resolved) return { entities: [], refusal: resolved.refusal };

  const arrangement = railingArrangement(model, element);
  const bad = railingRefusal(arrangement);
  if (bad) return { entities: [], refusal: `Railing ${element.id}: ${bad}` };

  const key = graphKey("element", element.id);
  const infill = infillHeight(arrangement);
  const entities: Entity[] = [];
  // ⚠ A cap, and it REPORTS rather than truncating in silence. A 40 m path at 20 mm centres is
  // two thousand balusters; the honest answer is to draw what fits and say the number, because
  // a drawing that quietly stopped short is one somebody sets out from.
  const budget = 2000;
  let placed = 0;
  let dropped = 0;

  /** A square section, centred, in the local frame of a vertical extrusion. */
  const square = (w: number): Point[] => [
    { x: -w / 2, y: -w / 2 },
    { x: w / 2, y: -w / 2 },
    { x: w / 2, y: w / 2 },
    { x: -w / 2, y: w / 2 },
  ];

  const upright = (id: string, p: RailPoint, width: number, bearing: number): void => {
    const solid: SolidEntity = {
      id,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      material: BIM_MATERIAL_IDS.steel,
      at: { x: p.x, y: p.y },
      rotation: bearing,
      primitive: { kind: "extrusion", profileId: key, loop: square(width), height: infill },
      generatedBy: key,
    };
    entities.push(p.z !== 0 ? { ...solid, elevation: p.z } : solid);
  };

  resolved.paths.forEach((path, pathIndex) => {
    const { posts, bays } = railFrame(path);
    const p = (suffix: string): string => `${element.id}:${pathIndex}${suffix}`;

    bays.forEach((bay, i) => {
      const dx = bay.to.x - bay.from.x;
      const dy = bay.to.y - bay.from.y;
      const plan = Math.hypot(dx, dy);
      const bearing = plan > 1e-9 ? Math.atan2(dy, dx) : 0;

      // The run, in plan — what a drawing shows of a railing at any scale.
      const run = {
        ...makeLine(p(`:r${i}`), { x: bay.from.x, y: bay.from.y }, { x: bay.to.x, y: bay.to.y }, EMIT_LAYER),
        generatedBy: key,
      };
      entities.push(bay.from.z !== 0 ? { ...run, elevation: bay.from.z } : run);

      // §7.3's handrail: a section swept along the bay, RAKING with it.
      //
      // ⚠ **The axis is the LEFT normal and the sign is load-bearing.** `emitTrim` took the
      // RIGHT one and swept its board backwards off the end of the building — fixed the same
      // day, and it is the reason this comment exists. About the left normal, a quarter turn
      // sends the extrusion's local +z to `+u`, so the body runs from `at` toward `to`; the
      // rake is SUBTRACTED from that quarter turn, because adding it tips the sweep downward.
      const across = plan > 1e-9 ? { x: -dy / plan, y: dx / plan } : { x: 0, y: 1 };
      const rake = plan > 1e-9 ? Math.atan2(bay.to.z - bay.from.z, plan) : 0;
      const c = Math.cos(rake);
      const s = Math.sin(rake);
      // ⚠⚠ **`railHeight` is VERTICAL, and on a rake that costs two corrections.** After the
      // tilt the profile's +y runs PERPENDICULAR to the handrail, not straight up — so a
      // profile drawn at vertical distances comes out low by `cos(rake)`, which is §6.2's
      // *"measured up the slope, not across the plan"* arriving from the other side.
      //
      // ⚠ The centre needs BOTH a perpendicular offset of `H·cos` and a shift of `H·sin` ALONG
      // the rake, because those two components are what a purely vertical offset decomposes
      // into. The shift moves `at`; the offset moves the profile. Do one without the other and
      // the rail leans away from the flight it belongs to.
      const h = arrangement.railHeight - arrangement.railSection / 2;
      const rail: SolidEntity = {
        id: p(`:h${i}`),
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        material: BIM_MATERIAL_IDS.steel,
        at: { x: bay.from.x + (dx / (plan || 1)) * h * s * c, y: bay.from.y + (dy / (plan || 1)) * h * s * c },
        rotation: Math.atan2(across.y, across.x),
        tilt: tiltAbout({ x: across.x, y: across.y, z: 0 }, Math.PI / 2 - rake),
        primitive: {
          kind: "extrusion",
          profileId: key,
          // ⚠ The section is stretched by `1/cos` in its own +y and left alone across, so its
          // VERTICAL depth is `railSection` and its top lands at exactly `railHeight` — level
          // or raking. A true square section here would put the top 3 mm low at 30°, which is
          // a dimension that is exact on a landing and wrong on the flight beside it.
          loop: square(arrangement.railSection).map((q) => ({
            x: q.x,
            y: q.y / (c || 1) + h * c,
          })),
          height: bay.length,
        },
        generatedBy: key,
      };
      const railBase = bay.from.z + h * s * s;
      entities.push(railBase !== 0 ? { ...rail, elevation: railBase } : rail);

      // §7.3's infill, set out by the RULE and never by a count.
      balusterCentres(bay.length, arrangement.rule, arrangement.spacing).forEach((d, n) => {
        if (placed >= budget) {
          dropped += 1;
          return;
        }
        placed += 1;
        upright(p(`:b${i}.${n}`), alongBay(bay, d), arrangement.balusterWidth, bearing);
      });
    });

    // §7.3's *"posts at ends and corners"*, last so a post always wins the id space over the
    // baluster that would otherwise stand where it does.
    posts.forEach((post, i) => {
      const next = posts[(i + 1) % posts.length];
      const bearing = Math.atan2(next.y - post.y, next.x - post.x);
      upright(p(`:p${i}`), post, arrangement.postWidth, bearing);
    });
  });

  return {
    entities,
    refusal: dropped
      ? `Railing ${element.id} drew ${placed} balusters and stopped — ${dropped} more would ` +
        `fit at ${arrangement.spacing} centers. Widen the spacing or split the run.`
      : null,
  };
}

/**
 * A curtain wall's geometry (spec.md §8) — **Phase 4.**
 *
 * ⚠ **The same construction the gable wall uses**, which is the one place in this file whose
 * along-the-wall extent is already pinned by a reconstructed world point: a profile in the wall's
 * ELEVATION plane (x along the run, y up), extruded through the thickness with a quarter turn
 * about the wall's own direction. Every panel and every mullion is one of those.
 *
 * ⚠ **`at` sits on the LEFT face so the body grows back across the centre line.** The quarter
 * turn sends the extrusion to the RIGHT normal — the asymmetry that sent §6.2's fascia off the
 * end of the building — so starting on the left and growing right leaves the wall centred on the
 * line the drafter drew.
 */
function emitCurtainWall(model: ElementModel, element: Element): EmitResult {
  const solved = solveCurtainWall(model, element);
  if ("refusal" in solved) return { entities: [], refusal: solved.refusal };
  const s = solved.solution;
  const loc = element.location as { start: Point; end: Point };

  const type = curtainType(model, element);
  const key = graphKey("element", element.id);
  const levelBase = model.level(element.level)?.elevation ?? 0;
  const d = { x: (loc.end.x - loc.start.x) / s.length, y: (loc.end.y - loc.start.y) / s.length };
  const left = { x: -d.y, y: d.x };
  const bearing = Math.atan2(d.y, d.x);
  const tilt = tiltAbout({ x: d.x, y: d.y, z: 0 }, Math.PI / 2);

  /** A body whose profile is in the wall's elevation plane, `depth` thick and centred on the line. */
  const slab = (id: string, loop: Point[], depth: number): SolidEntity => {
    const face = { x: loc.start.x + left.x * (depth / 2), y: loc.start.y + left.y * (depth / 2) };
    const solid: SolidEntity = {
      id,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      at: face,
      rotation: bearing,
      tilt,
      primitive: { kind: "extrusion", profileId: key, loop, height: depth },
      generatedBy: key,
    };
    return levelBase !== 0 ? { ...solid, elevation: levelBase } : solid;
  };

  const at = (along: number, across: number): Point => ({
    x: loc.start.x + d.x * along + left.x * across,
    y: loc.start.y + d.y * along + left.y * across,
  });
  const line = (id: string, a: Point, b: Point) => ({
    ...makeLine(id, a, b, EMIT_LAYER),
    generatedBy: key,
    ...(levelBase !== 0 ? { elevation: levelBase } : {}),
  });

  // §8 in PLAN: the two faces, and a tick at every vertical mullion — which is what a curtain
  // wall reads as on a general-arrangement plan.
  const half = type.panelThickness / 2;
  const entities: Entity[] = [
    line(`${element.id}:f0`, at(0, half), at(s.length, half)),
    line(`${element.id}:f1`, at(0, -half), at(s.length, -half)),
    line(`${element.id}:j0`, at(0, half), at(0, -half)),
    line(`${element.id}:j1`, at(s.length, half), at(s.length, -half)),
  ];
  s.uLines.forEach((along, i) => {
    entities.push(line(`${element.id}:m${i}`, at(along, half), at(along, -half)));
  });

  // §8's PANELS — one body each, with hosted door/window/empty panel replacements.
  const cellOverrides = resolveCurtainWallOpenings(model, element, s);
  s.panels.forEach((p, i) => {
    const ov = cellOverrides.get(`${p.u},${p.v}`);
    if (ov?.kind === "empty") return;
    if (ov?.kind === "door" || ov?.kind === "window") {
      const fW = Math.min(55, (p.to.along - p.from.along) * 0.12);
      const frameDepth = Math.max(type.panelThickness + 16, 48);
      const u0 = p.from.along;
      const u1 = p.to.along;
      const v0 = p.from.up;
      const v1 = p.to.up;
      const members: Point[][] = [
        [{ x: u0, y: v0 }, { x: u0 + fW, y: v0 }, { x: u0 + fW, y: v1 }, { x: u0, y: v1 }],
        [{ x: u1 - fW, y: v0 }, { x: u1, y: v0 }, { x: u1, y: v1 }, { x: u1 - fW, y: v1 }],
        [{ x: u0 + fW, y: v1 - fW }, { x: u1 - fW, y: v1 - fW }, { x: u1 - fW, y: v1 }, { x: u0 + fW, y: v1 }],
        [{ x: u0 + fW, y: v0 }, { x: u1 - fW, y: v0 }, { x: u1 - fW, y: v0 + fW }, { x: u0 + fW, y: v0 + fW }],
      ];
      members.forEach((loop, mIdx) => {
        entities.push({
          ...slab(`${element.id}:p${i}:fr${mIdx}`, loop, frameDepth),
          material: BIM_MATERIAL_IDS.steel,
        });
      });
      entities.push({
        ...slab(
          `${element.id}:p${i}:leaf`,
          [
            { x: u0 + fW, y: v0 + fW },
            { x: u1 - fW, y: v0 + fW },
            { x: u1 - fW, y: v1 - fW },
            { x: u0 + fW, y: v1 - fW },
          ],
          ov.kind === "door" ? 16 : Math.max(10, type.panelThickness * 0.5),
        ),
        material: BIM_MATERIAL_IDS.glass,
      });
      if (ov.kind === "door") {
        const w = u1 - u0;
        const flipHand = ov.element?.parameters[FLIP_HAND_PARAMETER] === true;
        const flipFacing = ov.element?.parameters[FLIP_FACING_PARAMETER] === true;
        const facingSign = flipFacing ? -1 : 1;
        const hinge = at(flipHand ? u1 : u0, facingSign * half);
        const tip = at(flipHand ? u1 : u0, facingSign * (half + w));
        entities.push(line(`${element.id}:p${i}:dleaf`, hinge, tip));
        const aLeaf = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
        const closedDir = flipHand ? -1 : 1;
        const aClosed = Math.atan2(d.y * closedDir, d.x * closedDir);
        const { startAngle, endAngle } = normCcwArc(
          Math.min(aLeaf, aClosed),
          Math.max(aLeaf, aClosed),
        );
        entities.push({
          ...makeArc(
            `${element.id}:p${i}:dswing`,
            { center: hinge, radius: w, startAngle, endAngle },
            EMIT_LAYER,
          ),
          generatedBy: key,
          ...(levelBase !== 0 ? { elevation: levelBase } : {}),
        });
      } else {
        entities.push(line(`${element.id}:p${i}:wsill`, at(u0, 0), at(u1, 0)));
      }
      return;
    }

    const pKind = p.typeName.toLowerCase();
    if (pKind === "empty") return;
    if (pKind === "louver") {
      const bladeCount = Math.max(3, Math.floor((p.to.up - p.from.up) / 140));
      const stepV = (p.to.up - p.from.up) / bladeCount;
      const bladeH = Math.max(18, stepV * 0.35);
      for (let b = 0; b < bladeCount; b++) {
        const v0 = p.from.up + b * stepV + stepV * 0.25;
        entities.push({
          ...slab(
            `${element.id}:p${i}:lv${b}`,
            [
              { x: p.from.along, y: v0 },
              { x: p.to.along, y: v0 },
              { x: p.to.along, y: v0 + bladeH },
              { x: p.from.along, y: v0 + bladeH },
            ],
            Math.max(type.panelThickness, 40),
          ),
          material: BIM_MATERIAL_IDS.steel,
        });
      }
      return;
    }
    const panelMaterial =
      pKind === "spandrel"
        ? BIM_MATERIAL_IDS.steel
        : pKind === "solid"
          ? BIM_MATERIAL_IDS.concrete
          : BIM_MATERIAL_IDS.glass;
    entities.push({
      ...slab(
        `${element.id}:p${i}`,
        [
          { x: p.from.along, y: p.from.up },
          { x: p.to.along, y: p.from.up },
          { x: p.to.along, y: p.to.up },
          { x: p.from.along, y: p.to.up },
        ],
        pKind === "spandrel" || pKind === "solid"
          ? Math.max(type.panelThickness + 12, 48)
          : type.panelThickness,
      ),
      material: panelMaterial,
    });
  });

  // §8's MULLIONS. ⚠ Emitted AFTER the panels so a mullion wins the id space over the panel it
  // sits between, and given a square section of their own width rather than the panel's — a
  // mullion flush with the glass is a façade with no frame in it.
  s.mullions.forEach((m, i) => {
    const w = m.width / 2;
    const loop =
      m.direction === "u"
        ? [
            { x: m.at - w, y: 0 },
            { x: m.at + w, y: 0 },
            { x: m.at + w, y: s.height },
            { x: m.at - w, y: s.height },
          ]
        : [
            { x: 0, y: m.at - w },
            { x: s.length, y: m.at - w },
            { x: s.length, y: m.at + w },
            { x: 0, y: m.at + w },
          ];
    entities.push(slab(`${element.id}:M${i}`, loop, m.width));
  });

  return { entities, refusal: null };
}


/**
 * A structural column's geometry (spec.md §10) — **Phase 6, slice 1.**
 *
 * ⚠⚠ **Its position is the GRID INTERSECTION, recomputed here every solve.** Nothing about where
 * this column stands is stored on it — see `element/column.ts`. That is what makes moving grid B
 * move the columns on it, and it is §10's *"hosted at grid intersections"* made mechanical rather
 * than documented.
 *
 * ⚠ **The section is drawn AXIS-ALIGNED, and that is a stated limit rather than an oversight.**
 * §10 gives a column a section and a material and says nothing about rotating it to suit a skew
 * grid. Turning it to bisect the two grids would be a guess with real consequences — a column's
 * strong axis is a structural decision — so it stays axis-aligned and `ROADMAP.md` records that
 * §10 specifies no rotation.
 */
function makePocheHatch(
  id: string,
  generatedBy: string,
  loop: readonly Point[],
  pocheStyle: Exclude<PocheStyle, "none">,
  scale: number,
  elevation?: number,
): HatchEntity | null {
  if (loop.length < 3) return null;
  const polyLoop = loop.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
  const hatch: HatchEntity = {
    id,
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    color: pocheStyle === "solid" ? "#3f4654" : "#6b7280",
    ...makeHatchFields(
      [],
      [polyLoop],
      pocheStyle === "solid"
        ? { patternName: "SOLID", solidColor: "#3f4654" }
        : { patternName: "ANSI31", patternScale: Math.max(1, scale * 0.5) },
    ),
    generatedBy,
  };
  return elevation ? ({ ...hatch, elevation } as HatchEntity) : hatch;
}

function emitWallPoche(
  wallId: string,
  key: string,
  straight: { readonly start: Point; readonly end: Point },
  offsets: readonly number[],
  cuts: readonly { readonly from: number; readonly to: number }[],
  pocheStyle: Exclude<PocheStyle, "none">,
  scale: number,
): HatchEntity[] {
  if (offsets.length < 2) return [];
  const length = Math.hypot(straight.end.x - straight.start.x, straight.end.y - straight.start.y);
  if (length <= 1e-6) return [];
  const vMin = offsets[0]!;
  const vMax = offsets[offsets.length - 1]!;
  if (Math.abs(vMax - vMin) <= 1e-6) return [];
  const normalizedCuts = cuts.map((c) => ({
    from: Math.min(c.from, c.to) / length,
    to: Math.max(c.from, c.to) / length,
  }));
  const spans = subtractIntervals(normalizedCuts).map((sp) => ({
    from: sp.from * length,
    to: sp.to * length,
  }));
  const out: HatchEntity[] = [];
  spans.forEach((sp, i) => {
    if (sp.to - sp.from <= 1e-6) return;
    const loop: Point[] = [
      wallPoint(straight, sp.from, vMin),
      wallPoint(straight, sp.to, vMin),
      wallPoint(straight, sp.to, vMax),
      wallPoint(straight, sp.from, vMax),
    ];
    const h = makePocheHatch(`${wallId}:poche.${i}`, key, loop, pocheStyle, scale);
    if (h) out.push(h);
  });
  return out;
}

function emitColumn(
  model: ElementModel,
  element: Element,
  pocheStyle?: PocheStyle,
  scale = 100,
  cutRole?: ElementCutRole,
): EmitResult {
  const placed = columnAt(model, element);
  if ("refusal" in placed) return { entities: [], refusal: placed.refusal };

  const { at } = placed;
  const { width, depth } = columnSection(model, element);
  const { base, top } = columnExtent(model, element);
  const height = top - base;
  if (!(height > 0)) {
    return {
      entities: [],
      refusal:
        `Column ${element.id} runs from ${base} to ${top} — a column between two ` +
        `levels at the same elevation has no height to have.`,
    };
  }

  const key = graphKey("element", element.id);
  const half = { x: width / 2, y: depth / 2 };
  const loop: Point[] = [
    { x: at.x - half.x, y: at.y - half.y },
    { x: at.x + half.x, y: at.y - half.y },
    { x: at.x + half.x, y: at.y + half.y },
    { x: at.x - half.x, y: at.y + half.y },
  ];

  // §11.5's *"a wall at coarse is two lines"*, one storey over: the section in plan.
  const entities: Entity[] = loop.map((p, i) => {
    const line = {
      ...makeLine(`${element.id}:s${i}`, p, loop[(i + 1) % loop.length], EMIT_LAYER),
      generatedBy: key,
    };
    return (base !== 0 ? { ...line, elevation: base } : line) as Entity;
  });

  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    material: BIM_MATERIAL_IDS.steel,
    at: { x: loop[0].x, y: loop[0].y },
    rotation: 0,
    primitive: { kind: "extrusion", profileId: key, loop: toLocal(loop[0], 0, loop), height },
    generatedBy: key,
  };
  entities.push((base !== 0 ? { ...solid, elevation: base } : solid) as Entity);

  if (pocheStyle && pocheStyle !== "none" && (cutRole ?? "cut") === "cut") {
    const h = makePocheHatch(`${element.id}:poche`, key, loop, pocheStyle, scale, base !== 0 ? base : undefined);
    if (h) entities.push(h);
  }

  return { entities, refusal: null };
}


/**
 * A beam's geometry (spec.md §10) — **Phase 6, slice 2.**
 *
 * ⚠⚠ **Its ends are resolved here, every solve.** A beam between two columns follows them, and a
 * column follows its grid intersection — so moving a grid moves the columns and the beams
 * together. Nothing about where this beam runs is stored.
 *
 * ⚠ **The plan draws ONE LINE, which is what a structural framing plan is.** A beam is drawn as
 * its centreline on a framing plan, not as its section outline; §11.5's detail levels would give
 * the outline at fine, and that is not built — recorded in `ROADMAP.md` rather than guessed at.
 *
 * ⚠ **The solid is a BOX rotated in plan**, centred on the beam's midpoint, built upward from its
 * soffit — because the offset places the beam's TOP (see `element/beam.ts`).
 */
function emitBeam(model: ElementModel, element: Element): EmitResult {
  if (isBeamSystem(element)) {
    const sys = beamSystemRuns(model, element);
    if ("refusal" in sys) return { entities: [], refusal: sys.refusal };
    const { width, depth } = beamSection(model, element);
    const soffit = beamSoffit(model, element);
    const key = graphKey("element", element.id);
    const entities: Entity[] = [];
    sys.runs.forEach((run, i) => {
      const centreline = {
        ...makeLine(`${element.id}:j${i}`, run.a, run.b, EMIT_LAYER),
        generatedBy: key,
      };
      entities.push((soffit !== 0 ? { ...centreline, elevation: soffit } : centreline) as Entity);
      const solid: SolidEntity = {
        id: `${element.id}:JS${i}`,
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        at: { x: (run.a.x + run.b.x) / 2, y: (run.a.y + run.b.y) / 2 },
        rotation: Math.atan2(run.b.y - run.a.y, run.b.x - run.a.x),
        primitive: { kind: "box", length: run.length, width, height: depth },
        generatedBy: key,
      };
      entities.push((soffit !== 0 ? { ...solid, elevation: soffit } : solid) as Entity);
    });
    return { entities, refusal: null };
  }

  const run = beamRun(model, element);
  if ("refusal" in run) return { entities: [], refusal: run.refusal };

  const { a, b, length } = run;
  const { width, depth } = beamSection(model, element);
  const soffit = beamSoffit(model, element);
  const key = graphKey("element", element.id);

  const centreline = {
    ...makeLine(`${element.id}:c`, a, b, EMIT_LAYER),
    generatedBy: key,
  };
  const entities: Entity[] = [
    (soffit !== 0 ? { ...centreline, elevation: soffit } : centreline) as Entity,
  ];

  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    // ⚠ The MIDPOINT — a box is centred in plan on its `at`, so the start point would put half
    // the beam behind its own end.
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    rotation: Math.atan2(b.y - a.y, b.x - a.x),
    primitive: { kind: "box", length, width, height: depth },
    generatedBy: key,
  };
  entities.push((soffit !== 0 ? { ...solid, elevation: soffit } : solid) as Entity);

  return { entities, refusal: null };
}

function emitBrace(model: ElementModel, element: Element): EmitResult {
  const run = braceRun(model, element);
  if ("refusal" in run) return { entities: [], refusal: run.refusal };
  const { a, b } = run;
  const { width, depth } = braceSection(model, element);
  const key = graphKey("element", element.id);
  const minZ = Math.min(a.z, b.z);
  const dz = Math.abs(b.z - a.z);
  const planLen = Math.hypot(b.x - a.x, b.y - a.y);

  const line = {
    ...makeLine(`${element.id}:c`, { x: a.x, y: a.y }, { x: b.x, y: b.y }, EMIT_LAYER),
    generatedBy: key,
  };
  const entities: Entity[] = [(minZ !== 0 ? { ...line, elevation: minZ } : line) as Entity];

  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    rotation: planLen > 1e-6 ? Math.atan2(b.y - a.y, b.x - a.x) : 0,
    primitive: {
      kind: "box",
      length: Math.max(width, planLen),
      width,
      height: Math.max(depth, dz),
    },
    generatedBy: key,
  };
  entities.push((minZ !== 0 ? { ...solid, elevation: minZ } : solid) as Entity);
  return { entities, refusal: null };
}

function emitFoundation(model: ElementModel, element: Element): EmitResult {
  const res = resolveFoundation(model, element);
  if ("refusal" in res) return { entities: [], refusal: res.refusal };
  const { loop, base, top } = res;
  const height = top - base;
  if (!(height > 0)) {
    return { entities: [], refusal: `Foundation ${element.id} has non-positive thickness.` };
  }
  const key = graphKey("element", element.id);
  const entities: Entity[] = loop.map((p, i) => {
    const seg = {
      ...makeLine(`${element.id}:f${i}`, p, loop[(i + 1) % loop.length]!, EMIT_LAYER),
      generatedBy: key,
    };
    return (top !== 0 ? { ...seg, elevation: top } : seg) as Entity;
  });
  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: loop[0]!.x, y: loop[0]!.y },
    rotation: 0,
    primitive: { kind: "extrusion", profileId: key, loop: toLocal(loop[0]!, 0, loop), height },
    generatedBy: key,
  };
  entities.push((base !== 0 ? { ...solid, elevation: base } : solid) as Entity);

  // Emit 2 or 4 driven concrete piles below pileCap foundations
  if (foundationKindOf(model, element) === "pileCap") {
    const { pileCount, pileDiameterMm, pileLengthMm } = foundationPileConfig(model, element);
    let cx = 0;
    let cy = 0;
    for (const p of loop) {
      cx += p.x / loop.length;
      cy += p.y / loop.length;
    }
    const minX = Math.min(...loop.map((p) => p.x));
    const maxX = Math.max(...loop.map((p) => p.x));
    const minY = Math.min(...loop.map((p) => p.y));
    const maxY = Math.max(...loop.map((p) => p.y));
    const offX = Math.max(250, (maxX - minX) * 0.28);
    const offY = Math.max(250, (maxY - minY) * 0.28);
    const offsets: readonly [number, number][] =
      pileCount === 2
        ? [
            [-offX, 0],
            [offX, 0],
          ]
        : [
            [-offX, -offY],
            [offX, -offY],
            [offX, offY],
            [-offX, offY],
          ];
    const r = pileDiameterMm / 2;
    const sides = 12;
    const pileLoop: Point[] = [];
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      pileLoop.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
    }
    offsets.forEach(([ox, oy], idx) => {
      const px = cx + ox;
      const py = cy + oy;
      const pile: SolidEntity = {
        id: `${element.id}:pile-${idx}`,
        type: "solid",
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        material: BIM_MATERIAL_IDS.concrete,
        at: { x: px, y: py },
        rotation: 0,
        elevation: base - pileLengthMm,
        primitive: { kind: "extrusion", profileId: key, loop: pileLoop, height: pileLengthMm },
        generatedBy: key,
      };
      entities.push(pile);
      // 2D plan pile marker cross
      entities.push({
        ...makeLine(`${element.id}:pmX${idx}`, { x: px - r, y: py }, { x: px + r, y: py }, EMIT_LAYER),
        generatedBy: key,
      });
      entities.push({
        ...makeLine(`${element.id}:pmY${idx}`, { x: px, y: py - r }, { x: px, y: py + r }, EMIT_LAYER),
        generatedBy: key,
      });
    });
  }

  return { entities, refusal: null };
}

function closeExtrusionLoop(loop: readonly Point[]): Point[] {
  if (loop.length < 3) return [...loop];
  const first = loop[0]!;
  const last = loop[loop.length - 1]!;
  if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-9) return [...loop];
  return [...loop, { x: first.x, y: first.y }];
}

function withElementMaterials(
  model: ElementModel,
  element: Element,
  entities: Entity[],
): Entity[] {
  const mat = resolveBimMaterialId(model, element);
  return entities.map((e) => {
    if (e.type !== "solid") return e;
    const primitive =
      e.primitive.kind === "extrusion"
        ? { ...e.primitive, loop: closeExtrusionLoop(e.primitive.loop) }
        : e.primitive;
    return {
      ...e,
      ...(e.material ? {} : { material: mat }),
      primitive,
    } as Entity;
  });
}

/** Emit one element's geometry with PBR materials attached to generated solids. */
export function emit(model: ElementModel, element: Element): EmitResult {
  const raw = emitRaw(model, element);
  return {
    ...raw,
    entities: withElementMaterials(model, element, raw.entities),
  };
}

function loopCentroid(loop: readonly Point[]): Point | null {
  if (loop.length < 3) return null;
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(twiceArea) > 1e-6) {
    return { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) };
  }
  let sx = 0;
  let sy = 0;
  for (const p of loop) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / loop.length, y: sy / loop.length };
}

function emitRoom(
  model: ElementModel,
  element: Element,
  resolvedOpt?: RoomGeometry,
  textHeight = 250,
  roomColorScheme: RoomColorScheme = "none",
): EmitResult {
  const resolved = resolvedOpt ?? resolveRoom(model, element);
  const anchor = (resolved.loop ? loopCentroid(resolved.loop) : null) ?? roomPoint(element);
  if (!anchor) return { entities: [], refusal: null };
  const key = graphKey("element", element.id);
  const out: Entity[] = [];
  if (roomColorScheme !== "none" && resolved.loop && resolved.loop.length >= 3) {
    const fillHex = resolveRoomFillColor(element, resolved.area, roomColorScheme);
    if (fillHex) {
      const hatch: HatchEntity = {
        id: `${element.id}:fill`,
        layerId: EMIT_LAYER,
        ...DEFAULT_APPEARANCE,
        color: fillHex,
        transparency: 0.72,
        ...makeHatchFields(
          [],
          [resolved.loop.map((p) => ({ x: p.x, y: p.y, bulge: 0 }))],
          { patternName: "SOLID", solidColor: fillHex },
        ),
        generatedBy: key,
      };
      out.push(hatch);
    }
  }
  const ox =
    typeof element.parameters["tagOffsetX"] === "number" && Number.isFinite(element.parameters["tagOffsetX"])
      ? (element.parameters["tagOffsetX"] as number)
      : 0;
  const oy =
    typeof element.parameters["tagOffsetY"] === "number" && Number.isFinite(element.parameters["tagOffsetY"])
      ? (element.parameters["tagOffsetY"] as number)
      : 0;
  const tagPos = { x: anchor.x + ox, y: anchor.y + oy };
  if (Math.hypot(ox, oy) > 50) {
    out.push({
      ...makeLine(`${element.id}:tagLeader`, anchor, tagPos, EMIT_LAYER),
      generatedBy: key,
    } as Entity);
  }
  const areaText =
    resolved.loop && resolved.area !== null
      ? `(${(resolved.area / 1e6).toFixed(1)} m²)`
      : "(not enclosed)";
  const tagText = [roomLabel(element), areaText].join(" ");
  out.push({
    ...makeText(`${element.id}:tag`, tagPos, tagText, textHeight, EMIT_LAYER, {
      hAlign: "center",
      vAlign: "middle",
    }),
    generatedBy: key,
  } as Entity);
  return { entities: out, refusal: null };
}

function emitRaw(model: ElementModel, element: Element): EmitResult {
  switch (element.category) {
    case "wall":
      return emitWall(model, element);
    case "mass":
      return emitMass(model, element);
    case "floor":
      return emitFloor(model, element);
    case "stair":
      return emitStair(model, element);
    case "roof":
      return emitRoof(model, element);
    case "roofTrim":
      return emitTrim(model, element);
    case "ceiling":
      return emitCeiling(model, element);
    case "ramp":
      return emitRamp(model, element);
    case "railing":
      return emitRailing(model, element);
    case "curtainWall":
      return emitCurtainWall(model, element);
    case "column":
      return emitColumn(model, element);
    case "beam":
      return emitBeam(model, element);
    case "brace":
      return emitBrace(model, element);
    case "foundation":
      return emitFoundation(model, element);
    case "room":
      return emitRoom(model, element);
    case "genericModel":
      if (isBimMepRun(element)) {
        return { entities: emitBimMepRunEntities(model, element), refusal: null };
      }
      if (isBimElevatorCab(element)) {
        return { entities: emitBimElevatorCab(model, element), refusal: null };
      }
      if (isBimSkylight(element)) {
        return { entities: emitBimSkylight(model, element), refusal: null };
      }
      if (isBimFitoutElement(element)) {
        return { entities: emitBimFitoutElement(model, element), refusal: null };
      }
      if (isBimBalconyAccessory(element)) {
        return { entities: emitBimBalconyAccessory(model, element), refusal: null };
      }
      return emitFamilyEntities(model, element);
    default:
      // ⚠ Not a failure and not reported: most categories are simply not built yet, and
      // an issue per unbuilt category would fill §0.6's panel with the roadmap.
      return { entities: [], refusal: null };
  }
}

/**
 * What a view asks of a regeneration (spec.md §11 · plan.md B7).
 *
 * ⚠ **A QUESTION, not a camera and not a copy.** It carries the detail level and the set of
 * element ids the view resolved to — both answers `views/query.ts` computed from the model,
 * and neither stored anywhere. Passing the resolved *elements* rather than the view is
 * deliberate: `solve.ts` must not learn what a filter is, or the element layer would grow a
 * second opinion about what a view shows.
 */
export interface RegenView {
  readonly detailLevel: DetailLevel;
  /**
   * The view's scale denominator, for anything sized in PAPER units (§13.1).
   *
   * ⚠ **Optional, and its absence means "no paper".** Without a view there is no sheet, so
   * §2.2's grid bubble draws nothing rather than guessing a scale — which is exactly the
   * reasoning that kept it unbuilt through Phases 1 and 2.
   */
  readonly scale?: number;
  /** Element ids this view shows. Everything emitted by anything else is thinned out. */
  readonly visible: ReadonlySet<string>;
  /** Optional cut-role map for plan/RCP views. */
  readonly cutRoles?: ReadonlyMap<string, ElementCutRole>;
  /** Optional resolved cut pochè fill style (print override > view > project default). */
  readonly pocheStyle?: PocheStyle;
  /** Optional room color-fill scheme for plan views. */
  readonly roomColorScheme?: RoomColorScheme;
}

/**
 * What a whole-model regeneration produced.
 *
 * ⚠ **TWO report channels, and §0.6 is why they are not one.** An `issue` is a standing fact
 * about the model that stays true until someone fixes it, so it is *filed* — panel, marker,
 * status count. A `report` is something that happened once, has no standing object to point at,
 * and belongs at the moment: an element that could not emit because its feature is unbuilt is
 * not a defect in the model, and filing it would put the roadmap in the defect register.
 */
export interface RegenResult {
  entities: Entity[];
  /** Standing facts, recomputed every regeneration and never stored (B17). */
  issues: Issue[];
  /** One-time messages for the command line — the "moment" surface. */
  reports: { elementId: string; reason: string }[];
  /**
   * The junctions the solver found this pass (§4.3).
   *
   * ⚠ Exposed so a caller can offer an OVERRIDE against one — and deliberately returned rather
   * than stored: a junction is derived from the walls, so a kept list would go stale the moment
   * one moved.
   */
  junctions: Junction[];
}

/**
 * Emit the whole model, deterministically (invariant 11).
 *
 * ⚠ **Order-independence is the property to protect, and it is testable.** Two identical
 * models built in different orders must produce identical geometry — `model.elements()`
 * sorts, and emitted ids are derived rather than minted, so the output is a pure function
 * of the model's content. **B6's join subsystem is the thing most likely to break this**
 * (`plan.md` invariant 11 says so), which is why the guarantee is established here first,
 * while it is cheap to hold.
 *
 * ⚠ **Synchronous, and that is inherited rather than chosen** (`plan.md` §4.3): Draft's
 * §3.10 invalidation pass runs inside the mutation and cannot await, which is what makes
 * undo need no bookkeeping. A solve that had to await would force every consumer to learn
 * a stale state.
 */
export function regenerate(model: ElementModel, view?: RegenView): RegenResult {
  // ⚠ **The view thins the DRAWING; it never changes the SOLVE.** Joins are solved on every
  // wall in the model at full detail and the result is filtered afterwards — because a wall
  // hidden by a view filter still holds up its neighbour's corner. Solving per view would
  // make geometry depend on which drawing you were looking at, which is B6's failure and B7's
  // ("no view contains geometry") at the same time.
  const detail = view?.detailLevel ?? "fine";
  const shows = (id: string): boolean => !view || view.visible.has(id);
  const entities: Entity[] = [];
  const issues: Issue[] = [];
  const reports: { elementId: string; reason: string }[] = [];

  // ⚠ **§3.6's mass associations resolve FIRST, and the order is the behaviour.** An
  // element that follows a mass face has its location line rewritten from that face; the
  // join solver below then reads `element.location`. Run the other way round, a wall would
  // join at the position it held *before* the mass moved — corners solved against a wall
  // that is no longer there, which is §4.3's "looks right in 3D and is wrong in every plan"
  // arriving by a different route.
  //
  // ⚠ This is the one place a solve WRITES to the model. `mass.ts` says why that is the
  // generator's own exemption rather than a leak, and why it is idempotent.
  issues.push(...resolveMassAssociations(model));

  // ⚠ **§9.1's rooms resolve AFTER the walls exist in the model but BEFORE anything is drawn**,
  // and they are the second thing here that is derived rather than emitted from its own
  // location: a room's boundary is a fact about its *neighbours*. `unenclosedRoom` is an
  // **Error** that had sat in `ISSUE_KINDS` since Phase 1 with nothing raising it.
  const rooms = resolveRooms(model);
  issues.push(...rooms.issues);

  // §7.1's code check — **Warnings**, which by §0.6's definition block nothing. A stair that
  // fails is flagged with what it failed, because "a tool that forbids it gets worked around
  // by a tool that does not check at all."
  const stairs = resolveStairs(model);
  issues.push(...stairs.issues);

  // §7.2's ramps — the same check discipline, against the same project rule set. §7.2 asks for
  // a ramp's *own check*, not its own rule set: AD K covers stairs, ladders and ramps together,
  // and a model checking each against a different document is the mixed model §7.1 refuses.
  const ramps = resolveRamps(model, RAMP_RULES[model.project.stairRuleSet] ?? RAMP_RULES.adkPrivate);
  issues.push(...ramps.issues);
  for (const r of ramps.refusals) reports.push(r);

  // ⚠ **§6.2's roofs report BEFORE anything draws.** `conflictingRoofEdges` is an **Error** —
  // the model says something false — and it is the fifth of `ISSUE_KINDS`' ten to gain a raiser.
  // It sat there from Phase 1 with nothing raising it, which is why `ROADMAP.md` tells a reader
  // to grep for a raiser before believing a kind is live.
  for (const roof of model.elementsOfCategory("roof")) {
    const conflict = roofConflict(model, roof);
    if (conflict) issues.push({ kind: "conflictingRoofEdges", subject: roof.id, message: conflict.message });
  }

  // ⚠ **Walls are emitted TOGETHER, and that is B6's shape showing through.** A corner is a
  // property of a *pair* of walls, so a per-element loop cannot produce one — which is why
  // this is not simply `for (element of elements) emit(element)`.
  const wallsByLevel = new Map<string, WallGeom[]>();
  for (const element of model.elements()) {
    if (element.category !== "wall") continue;
    const loc = element.location;
    if (!loc || loc.kind !== "line") {
      if (loc?.kind === "arc") {
        const arcRes = emitArcWall(
          model,
          element,
          detail,
          view?.pocheStyle ?? "none",
          view?.scale ?? 100,
        );
        entities.push(...arcRes.entities);
        if (arcRes.refusal) reports.push({ elementId: element.id, reason: arcRes.refusal });
        continue;
      }
      // Non-straight, non-arc walls report individually.
      const single = emit(model, element);
      if (single.refusal) reports.push({ elementId: element.id, reason: single.refusal });
      continue;
    }
    // ⚠ Validate BEFORE handing it to the joiner. `joinWalls` skips a degenerate wall
    // silently — correctly, since a solver is not a reporting channel — so without this a
    // zero-length wall would emit nothing and say nothing. That is the exact failure mode
    // §0.6 exists to prevent, and it appeared the moment the joiner was wired in.
    if (!normalOf(loc.start, loc.end)) {
      reports.push({ elementId: element.id, reason: `Wall ${element.id} has zero length` });
      continue;
    }
    const { layers } = stackOf(model, element);
    const alignment = readAlignment(model.type(element.typeId)?.values[ALIGNMENT_PARAMETER] ?? null);
    const { offsets, refusal } = boundaryOffsets(layers, alignment);
    if (refusal) {
      reports.push({ elementId: element.id, reason: refusal });
      continue;
    }
    const levelWalls = wallsByLevel.get(element.level) ?? [];
    levelWalls.push({
      id: element.id,
      start: loc.start,
      end: loc.end,
      boundaries: offsets,
      functions: layers.map((l) => l.function),
      priorities: layerPriorities(layers),
    });
    wallsByLevel.set(element.level, levelWalls);
  }

  // §4.3's per-junction overrides, solved per level so stacked multi-story walls never
  // collide in 2D join space. ⚠ Read at solve time rather than baked into `WallGeom`.
  const joined: ReturnType<typeof joinWalls> = { walls: [], junctions: [], failures: [] };
  const resolveJoin = (j: Parameters<typeof junctionKey>[0]) =>
    model.joinOverride(junctionKey(j)) ?? "mitre";
  for (const levelWalls of wallsByLevel.values()) {
    const res = joinWalls(levelWalls, resolveJoin);
    joined.walls.push(...res.walls);
    joined.junctions.push(...res.junctions);
    joined.failures.push(...res.failures);
  }
  const joinedStarts = new Set<string>();
  const joinedEnds = new Set<string>();
  for (const j of joined.junctions) {
    for (const m of j.members) {
      if (m.at === "start") joinedStarts.add(m.id);
      else if (m.at === "end") joinedEnds.add(m.id);
    }
  }
  const elementsById = new Map(model.elements().map((e) => [e.id, e]));

  // §5.2's shafts, gathered before the wall loop: a shaft cuts walls it is not hosted in, so
  // its cuts belong to walls that have not been reached yet when it is visited.
  const shaftCutsByWall = new Map<string, { from: number; to: number }[]>();
  for (const element of model.elements()) {
    for (const cut of shaftCuts(model, element)) {
      const list = shaftCutsByWall.get(cut.wallId) ?? [];
      list.push({ from: cut.from, to: cut.to });
      shaftCutsByWall.set(cut.wallId, list);
    }
  }

  for (const wall of joined.walls) {
    const key = graphKey("element", wall.id);
    const element = elementsById.get(wall.id);
    const loc = element?.location;
    const straight = loc && loc.kind === "line" ? loc : null;

    // §5.1's openings, and §5.2's shafts passing through. ⚠ **Recomputed here every
    // regeneration** — there is no stored cut, which is what makes §5's exit gate ("survives
    // moving every wall") true by construction rather than by a sync pass.
    const openings = element && straight ? openingsIn(model, element) : [];
    const cuts = [...openings.map((o) => ({ from: o.from, to: o.to })), ...(shaftCutsByWall.get(wall.id) ?? [])];

    // ⚠ **The SOLID is extruded from the solved plan footprint** — B6's discipline made
    // structural. Joins are solved in 2D first and the body is derived from that result, so
    // the 3D pane cannot disagree with the plan: there is no second solver to disagree with
    // the first. Building the solid independently and unioning the results is precisely what
    // B6 refuses, because "it looks right in 3D and is wrong in every plan".
    if (element) {
      const length = straight ? Math.hypot(straight.end.x - straight.start.x, straight.end.y - straight.start.y) : 0;
      const full = wallHeight(model, element);
      const pieces = solidPieces(openings, length, full);
      const typeObj = model.type(element.typeId);
      const stackedDefs = readStackedSubWalls(
        element.parameters[STACKED_SUBWALLS_PARAMETER] ??
          typeObj?.values[STACKED_SUBWALLS_PARAMETER] ??
          null,
      );
      const stackedBands =
        straight && stackedDefs.length > 0 ? resolveStackedBands(stackedDefs, full) : [];

      if (straight && stackedBands.length > 0) {
        const baseZ = model.level(element.level)?.elevation ?? 0;
        const dx = straight.end.x - straight.start.x;
        const dy = straight.end.y - straight.start.y;
        const uLen = Math.hypot(dx, dy) || 1;
        const ux = dx / uLen;
        const uy = dy / uLen;
        const nx = -uy;
        const ny = ux;
        const wpt = (u: number, v: number): Point => ({
          x: straight.start.x + ux * u + nx * v,
          y: straight.start.y + uy * u + ny * v,
        });
        stackedBands.forEach((band, bIdx) => {
          const bTop = band.baseZ + band.height;
          const vHigh = band.offset + band.thickness / 2;
          const vLow = band.offset - band.thickness / 2;
          pieces.forEach((piece, pIdx) => {
            const z0 = Math.max(piece.base, band.baseZ);
            const z1 = Math.min(piece.base + piece.height, bTop);
            const h = z1 - z0;
            if (!(h > 1e-3) || !(piece.toT - piece.fromT > 1e-3)) return;
            const loop = [
              wpt(piece.fromT, vLow),
              wpt(piece.toT, vLow),
              wpt(piece.toT, vHigh),
              wpt(piece.fromT, vHigh),
            ];
            const origin = loop[0]!;
            const solid: SolidEntity = {
              id: `${element.id}:stk${bIdx}.${pIdx}`,
              type: "solid",
              layerId: EMIT_LAYER,
              ...DEFAULT_APPEARANCE,
              at: { x: origin.x, y: origin.y },
              rotation: 0,
              elevation: baseZ + z0,
              primitive: {
                kind: "extrusion",
                profileId: key,
                loop: toLocal(origin, 0, loop),
                height: h,
              },
              generatedBy: key,
            };
            entities.push(...withElementMaterials(model, element, [solid]));
          });
        });
      } else {
        // §6.2's *"walls attach to a roof"*, resolved once per wall rather than per piece.
        const profile = straight ? attachedProfile(model, element, straight, full) : null;
        for (const piece of pieces) {
          // ⚠ **Only pieces that REACH THE TOP follow the roof.** A sill under a window stops at
          // the cill and has nothing to do with the roof; giving it the profile would push it up
          // through the opening above it. `base + height` reaching the wall's own height is what
          // "this piece is the top of the wall here" means.
          const reachesTop = profile && piece.base + piece.height >= full - 1e-6;
          const solid = reachesTop
            ? profiledPiece(
                model,
                element,
                wall.footprint,
                key,
                piece,
                clampProfile(profile, piece.fromT, piece.toT, piece.base),
              )
            : pieceSolid(model, element, wall.footprint, key, piece);
          if (solid) {
            entities.push(...withElementMaterials(model, element, [solid]));
            // Multi-layer architectural finish skins: when a composite wall has distinct
            // exterior vs. interior materials (e.g., Brick exterior + Gypsum interior),
            // emit thin exterior & interior finish veneers with their respective PBR materials.
            // Works for both standard vertical pieces and roof-clipped gable-peak walls.
            if (straight) {
              const { layers: wLayers } = stackOf(model, element);
              if (wLayers.length >= 2) {
                const extMat = resolveMaterialToken(wLayers[0]!.material);
                const intMat = resolveMaterialToken(wLayers[wLayers.length - 1]!.material);
                if (extMat && intMat && extMat !== intMat) {
                  const [outerEdge, innerEdge] = wall.footprint;
                  // Both `outerEdge` and `innerEdge` run `start -> end` along the wall
                  // (notice `pieceSolid` uses `at(inner.end, inner.start, 1 - t) === at(inner.start, inner.end, t)`).
                  const skinMm = 4;

                  if (!reachesTop) {
                    const emitVeneer = (
                      vSuffix: string,
                      faceA: { start: Point; end: Point },
                      towardB: { start: Point; end: Point },
                      mat: string,
                    ) => {
                      const a0 = at(faceA.start, faceA.end, piece.fromT);
                      const a1 = at(faceA.start, faceA.end, piece.toT);
                      const b0 = at(towardB.start, towardB.end, piece.fromT);
                      const b1 = at(towardB.start, towardB.end, piece.toT);
                      const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
                      const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
                      if (d0 < 10 || d1 < 10) return;
                      const out0 = {
                        x: a0.x - ((b0.x - a0.x) / d0) * skinMm,
                        y: a0.y - ((b0.y - a0.y) / d0) * skinMm,
                      };
                      const out1 = {
                        x: a1.x - ((b1.x - a1.x) / d1) * skinMm,
                        y: a1.y - ((b1.y - a1.y) / d1) * skinMm,
                      };
                      const vLoop = [out0, out1, a1, a0];
                      const vOrigin = vLoop[0]!;
                      const levelBase = model.level(element.level)?.elevation ?? 0;
                      const elev = levelBase + piece.base;
                      const vSolid: SolidEntity = {
                        id: `${element.id}:${vSuffix}.${piece.suffix}`,
                        type: "solid",
                        layerId: EMIT_LAYER,
                        ...DEFAULT_APPEARANCE,
                        material: mat,
                        at: { x: vOrigin.x, y: vOrigin.y },
                        rotation: 0,
                        primitive: {
                          kind: "extrusion",
                          profileId: key,
                          loop: toLocal(vOrigin, 0, vLoop),
                          height: piece.height,
                        },
                        generatedBy: key,
                      };
                      entities.push(elev !== 0 ? { ...vSolid, elevation: elev } : vSolid);
                    };
                    emitVeneer("extSkin", outerEdge, innerEdge, extMat);
                    emitVeneer("intSkin", innerEdge, outerEdge, intMat);
                  } else if (profile) {
                    // Roof-attached wall (e.g., gable peak): emit matching 4 mm profiled
                    // exterior & interior veneers so brick/cladding continues cleanly up to the ridge.
                    const dStart = Math.hypot(
                      innerEdge.start.x - outerEdge.start.x,
                      innerEdge.start.y - outerEdge.start.y,
                    );
                    const dEnd = Math.hypot(
                      innerEdge.end.x - outerEdge.end.x,
                      innerEdge.end.y - outerEdge.end.y,
                    );
                    if (dStart >= 10 && dEnd >= 10) {
                      const clamped = clampProfile(profile, piece.fromT, piece.toT, piece.base);
                      const nx0 = (innerEdge.start.x - outerEdge.start.x) / dStart;
                      const ny0 = (innerEdge.start.y - outerEdge.start.y) / dStart;
                      const nx1 = (innerEdge.end.x - outerEdge.end.x) / dEnd;
                      const ny1 = (innerEdge.end.y - outerEdge.end.y) / dEnd;

                      const extOut = {
                        start: { x: outerEdge.start.x - nx0 * skinMm, y: outerEdge.start.y - ny0 * skinMm },
                        end: { x: outerEdge.end.x - nx1 * skinMm, y: outerEdge.end.y - ny1 * skinMm },
                      };
                      const extFootprint: readonly [
                        { start: Point; end: Point },
                        { start: Point; end: Point },
                      ] = [extOut, outerEdge];
                      const extProf = profiledPiece(model, element, extFootprint, key, piece, clamped);
                      if (extProf) {
                        entities.push({
                          ...extProf,
                          id: `${element.id}:extSkin.${piece.suffix}`,
                          material: extMat,
                        });
                      }

                      const intOut = {
                        start: {
                          x: innerEdge.start.x + nx0 * skinMm,
                          y: innerEdge.start.y + ny0 * skinMm,
                        },
                        end: {
                          x: innerEdge.end.x + nx1 * skinMm,
                          y: innerEdge.end.y + ny1 * skinMm,
                        },
                      };
                      const intFootprint: readonly [
                        { start: Point; end: Point },
                        { start: Point; end: Point },
                      ] = [innerEdge, intOut];
                      const intProf = profiledPiece(model, element, intFootprint, key, piece, clamped);
                      if (intProf) {
                        entities.push({
                          ...intProf,
                          id: `${element.id}:intSkin.${piece.suffix}`,
                          material: intMat,
                        });
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      if (straight) {
        const profileEntries = readWallProfiles(
          element.parameters[WALL_PROFILES_PARAMETER] ??
            typeObj?.values[WALL_PROFILES_PARAMETER] ??
            null,
        );
        if (profileEntries.length > 0) {
          const { layers: pLayers } = stackOf(model, element);
          const pAlign = readAlignment(typeObj?.values[ALIGNMENT_PARAMETER] ?? null);
          const { offsets: pOffsets } = boundaryOffsets(pLayers, pAlign);
          if (pOffsets.length >= 2) {
            const baseZ = model.level(element.level)?.elevation ?? 0;
            const maxOff = Math.max(...pOffsets);
            const minOff = Math.min(...pOffsets);
            entities.push(
              ...resolveWallSweepSolids(
                wall.id,
                key,
                straight,
                baseZ,
                full,
                maxOff,
                minOff,
                openings,
                profileEntries,
              ),
            );
          }
        }
      }
    }

    // §11.5: which boundaries this view draws. A wall at coarse is two lines.
    const drawn = element
      ? new Set(drawnBoundaries(stackOf(model, element).layers, detail))
      : null;
    wall.boundaries.forEach((runs, boundaryIndex) => {
      if (drawn && !drawn.has(boundaryIndex)) return;
      let emitted = 0;
      runs.forEach((run) => {
        for (const part of straight ? runMinusOpenings(straight, run, cuts) : [run]) {
          // Derived ids, still: `<id>:b0` for a single run, `<id>:b0.1` for the second run of
          // an interrupted boundary. Deterministic because runs are ordered along the
          // boundary and the opening spans are sorted.
          const suffix = `b${boundaryIndex}${emitted === 0 && runs.length === 1 && cuts.length === 0 ? "" : `.${emitted}`}`;
          entities.push({
            ...makeLine(`${wall.id}:${suffix}`, part.start, part.end, EMIT_LAYER),
            generatedBy: key,
          });
          emitted += 1;
        }
      });
    });

    // §5.3's reveals, and §5.1's door and window symbols.
    if (element && straight) {
      const { layers } = stackOf(model, element);
      const type = model.type(element.typeId);
      const alignment = readAlignment(type?.values[ALIGNMENT_PARAMETER] ?? null);
      const { offsets } = boundaryOffsets(layers, alignment);
      const wrapping = readWrapping(type?.values[WRAPPING_PARAMETER] ?? null);

      const wallPoche = view?.pocheStyle ?? "none";
      const wallCutRole = view?.cutRoles?.get(wall.id) ?? "cut";
      if (wallPoche !== "none" && wallCutRole === "cut") {
        entities.push(...emitWallPoche(wall.id, key, straight, offsets, cuts, wallPoche, view?.scale ?? 100));
      }

      if (drawsReveals(detail) && wrapsAtEnds(wrapping)) {
        const wallLen = Math.hypot(straight.end.x - straight.start.x, straight.end.y - straight.start.y);
        const wraps = endWrapLines(
          wallLen,
          offsets,
          layers,
          wrapping,
          !joinedStarts.has(wall.id),
          !joinedEnds.has(wall.id),
        );
        wraps.forEach((line, n) => {
          entities.push({
            ...makeLine(
              `${wall.id}:ew.${n}`,
              wallPoint(straight, line.fromU, line.fromV),
              wallPoint(straight, line.toU, line.toV),
              EMIT_LAYER,
            ),
            generatedBy: key,
          });
        });
      }

      openings.forEach((span, i) => {
        // §11.5: a reveal return is what a 1:20 enlargement is for; at 1:100 it is two extra
        // lines inside an opening a few millimetres wide on paper.
        for (const [n, line] of (drawsReveals(detail)
          ? revealLines(span, offsets, layers, wrapping)
          : []
        ).entries()) {
          entities.push({
            ...makeLine(
              `${wall.id}:r${i}.${n}`,
              wallPoint(straight, line.fromU, line.fromV),
              wallPoint(straight, line.toU, line.toV),
              EMIT_LAYER,
            ),
            generatedBy: key,
          });
        }
        const opening = elementsById.get(span.elementId);
        // ⚠ At coarse a door is the OPENING and nothing else — the wall is still cut, so the
        // hole is there; what goes is the leaf and the arc (§11.5).
        if (opening && drawsOpeningSymbol(detail)) {
          entities.push(...openingSymbol(model, straight, span, offsets, opening));
          entities.push(...openingSolids(model, element, straight, span, offsets, opening));
        }
      });
    }
  }

  // ⚠ **An unsolvable join is a FILED §0.6 Error at the junction, not a one-time message.**
  // It stays true until someone fixes the model, which is exactly what makes it an issue rather
  // than a report. §4.3: *"a wrong join looks right in 3D and is wrong in every plan — the worst
  // failure ordering available, because 3D is where you would have caught it and the plan is
  // what you issue."*
  for (const failure of joined.failures) {
    issues.push({
      kind: "unsolvableJoin",
      subject: failure.junction.members[0].id,
      category: "wall",
      message: failure.reason,
      // The junction's own point, so the in-view marker lands where the problem is.
      at: { x: failure.junction.point.x, y: failure.junction.point.y },
    });
  }

  // Datums. ⚠ Levels emit nothing in PLAN and that is correct — §2.1 draws a level in a
  // section or an elevation, which are views (Phase 3). A grid is a plan object.
  for (const grid of model.grids()) entities.push(...emitGrid(grid, view));

  // Everything that is not a wall or room (rooms use resolved geometry + view scale below).
  for (const element of model.elements()) {
    if (element.category === "wall" || element.category === "room") continue;
    const result =
      element.category === "column"
        ? emitColumn(model, element, view?.pocheStyle, view?.scale ?? 100, view?.cutRoles?.get(element.id))
        : emit(model, element);
    entities.push(...result.entities);
    if (result.refusal) reports.push({ elementId: element.id, reason: result.refusal });
  }
  const roomTextHeight = view?.scale ? paperToModel(2.5, { scale: view.scale }) : 250;
  for (const room of model.elementsOfCategory("room")) {
    const res = emitRoom(
      model,
      room,
      rooms.byId.get(room.id),
      roomTextHeight,
      view?.roomColorScheme ?? "none",
    );
    entities.push(...res.entities);
    if (res.refusal) reports.push({ elementId: room.id, reason: res.refusal });
  }

  // ⚠ **Visibility is applied LAST, to the finished drawing.** Everything above solved on the
  // whole model — which is what keeps a hidden wall holding up its neighbour's corner — and
  // this removes what the view does not show. Datums (`grid:`) are not elements and are not
  // filtered here; a view that hides gridlines is a §11.4 override, not an extent.
  const shown = view
    ? entities.filter((e) => {
        const owner = elementOfEmitted(e);
        return owner === null || shows(owner);
      })
    : entities;

  return { entities: shown, issues, reports, junctions: joined.junctions };
}

/**
 * Which elements a graph key belongs to — the reverse of `graphKey` (B4).
 *
 * Used to answer "what made this?" when a drafter selects emitted geometry, which §17.4
 * says the Properties panel must be able to do.
 */
export function elementOfEmitted(entity: Entity): string | null {
  const key = entity.generatedBy;
  if (!key || !key.startsWith("element:")) return null;
  return key.slice("element:".length);
}
