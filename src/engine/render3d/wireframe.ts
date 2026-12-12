import { flatten, normalOf, solidEdgesOf, solidFacesOf, type Entity } from "../scene/entity";
import { surfaceWorldRings } from "../scene/surface";
import { smoothEdges, silhouetteOfSmooth, type SmoothEdge } from "../scene/solid";
import { place, planeFrame, type PlaneFrame, type Point3 } from "../geometry/plane";
import type { Point } from "../geometry/vec";
import type { Bounds } from "../viewport/camera";
import type { ColouredParts } from "./partColours";

/**
 * Reducing the drawing to 3D line segments (plan.md Phase 4.1).
 *
 * Returns PLAIN ARRAYS, not three.js objects. Two reasons, and the second is the
 * one that matters:
 *
 * 1. `src/engine/**` stays headless (plan.md §3.2) — no renderer, no canvas, no
 *    GPU context needed to ask what the 3D view contains.
 * 2. It is therefore TESTABLE. "Does an entity at elevation 12.5 produce
 *    segments at z = 12.5" is a question with an answer, checkable without a
 *    WebGL context that a test environment does not have.
 *
 * Curves come from `flatten` — the SAME tessellation the canvas renderer and the
 * plotter use. A fourth opinion about how round a circle is would show up as the
 * 2D and 3D panes disagreeing about geometry the user believes is one object.
 */

export interface WireframeOptions {
  /** World-space tessellation tolerance for curves, as the canvas uses. */
  tolerance: number;
  /**
   * The paths to draw for an entity, instead of `worldPathsOf`. The 3D pane's
   * SILHOUETTE layer passes `silhouetteOf` here, so the view-dependent outline is
   * built — colours, widths and all — by this same function rather than a copy.
   */
  paths?: (e: Entity) => Point3[][];
  /** Resolved colour per entity — ByLayer is the caller's problem, not ours. */
  colorOf: (e: Entity) => string;
  /**
   * Resolved LINEWEIGHT per entity, in MILLIMETRES (spec.md §16.7).
   *
   * ⚠ Same contract as `colorOf`: the caller has already resolved ByLayer and
   * ByBlock, because this module knows about geometry and not about layers.
   *
   * ⚠⚠ **Millimetres, not pixels.** The conversion to a screen width is
   * `lineweightToPixels`, which needs the LWT setting — a fact about the VIEW, not
   * about the entity — so it happens at the renderer, and this stays the same
   * number the 2D pane resolves. Two conversions would be two rules.
   *
   * Absent means every edge is hairline, which is what the 3D pane did before
   * §16.7's lineweight half existed.
   */
  widthOf?: (e: Entity) => number;
  /**
   * Which entities contribute edges. Absent means all of them.
   *
   * §16.7's shaded styles use this to drop the edges of things that also have
   * FACES, while keeping geometry that has none: a solid's edges are suppressed
   * in Shaded, but a LINE has nothing else to draw with and must survive, or
   * turning on shading would delete a drawing's linework.
   */
  include?: (e: Entity) => boolean;
  /**
   * ⛔ A composite whose parts carry their OWN colours — a block reference, see
   * `blockPartColours`. Its edges then match the faces `buildFaces` shades.
   */
  colouredParts?: ColouredParts;
  /**
   * ⚠ How a COMPOSITE expands — see `worldPathsOf`. Absent means composites
   * contribute nothing, which is what this did before block references and
   * arrays were found to be drawing nothing at all.
   */
  parts?: CompositeParts;
}

export interface Wireframe {
  /**
   * Flat XYZ triples, two vertices per segment — the layout
   * `THREE.BufferGeometry` wants for `LineSegments`, with no copy in between.
   */
  positions: Float32Array;
  /** Flat RGB triples, 0–1, parallel to `positions`. */
  colors: Float32Array;
  /** Number of line segments, i.e. positions.length / 6. */
  segmentCount: number;
  /**
   * Lineweight in MILLIMETRES per SEGMENT — one entry per segment, so
   * `widths.length === segmentCount`, NOT parallel to `positions`.
   *
   * ⚠ Per segment rather than per vertex because a segment cannot have two
   * weights, and a per-vertex copy would be two numbers that must agree.
   * `groupByWidth` is what turns this into something a renderer can draw.
   */
  widths: Float32Array;
  /** The 3D extent, or null when nothing was built. */
  bounds: Bounds3 | null;
}

export interface Bounds3 extends Bounds {
  minZ: number;
  maxZ: number;
}

/** A point in world space. Declared with `Point` — re-exported for its callers. */
export type { Point3 };

/**
 * An entity's geometry IN THE WORLD, as polylines — the accessor everything
 * three-dimensional reads.
 *
 * **This is the one place that knows where an entity's 2D coordinates actually
 * are in space.** It is the seam `plan.md` 4.10 said the entity plane would move
 * through, and it did: an entity's coordinates are IN-PLANE, and `place` puts
 * them in the world through the frame its normal derives. Picking was written
 * against this rather than against `flatten` + elevation for exactly that
 * reason, and needed no change when the plane arrived.
 *
 * What comes back is what the pane DRAWS, thickness sweep included, which is
 * what makes "click what you can see" true rather than approximately true.
 *
 * Entities `flatten` gives no path for — text, dimensions, hatches, block
 * references — return nothing, and are therefore neither drawn nor pickable
 * here. That is one gap rather than two: the 3D pane cannot draw them yet.
 */
/**
 * The parts a composite draws as, or `null` if it is not one. Supplied by the
 * caller because the expansions need tables `render3d` does not hold — see
 * `Drawing.parts3d`.
 */
export type CompositeParts = (e: Entity) => Entity[] | null;

export function worldPathsOf(
  e: Entity,
  tolerance: number,
  parts?: CompositeParts,
): Point3[][] {
  /**
   * ⚠⚠ **A BLOCK REFERENCE AND AN ARRAY DREW NOTHING HERE.** Everything below
   * goes through `flatten`, which answers `[]` for every composite — deliberately,
   * because it means PRIMITIVE GEOMETRY. The 2D renderer expands them first
   * (`entityRenderer.ts:630`); this did not, so a drawing of a line and a block
   * reference produced ONE segment and a drafter saw the block missing from the
   * 3D pane.
   *
   * ⚠ **Recursive, because a reference can hold a reference** — `flattenBlockRef`
   * already bounds its own depth, and an array of blocks resolves through both.
   *
   * ⚠ **Optional, and omitting it means what it meant before**: `viewportProjection`
   * and a dozen tests call this with two arguments and are unchanged.
   */
  const composite = parts?.(e);
  if (composite) return composite.flatMap((part) => worldPathsOf(part, tolerance, parts));

  // A SOLID is the one entity whose edges are genuinely three-dimensional, so it
  // cannot come through `flatten` — that returns its plan footprint, which is
  // right for the 2D pane and would draw the body flat here.
  // ⚠ **The TOLERANCE is forwarded, and for a while it was not.** This read
  // `solidEdgesOf(e)`, silently dropping the argument every caller had gone to
  // the trouble of computing — so a curved body drew, picked and snapped at
  // `solidEdges`' default fidelity whatever the view asked for, which is exactly
  // the entity type where tessellation is visible. It was self-consistent, so
  // nothing looked wrong: drawing and picking agreed with each other while both
  // ignored the request.
  if (e.type === "solid")
    return solidEdgesOf(e, tolerance).map((edge) => edge.map((p) => ({ ...p })));

  /**
   * ⚠⚠ A SURFACE's rings are three-dimensional too, and through `flatten` they
   * were not: the plan outline placed at the entity's elevation, so a sloped
   * or curved sheet drew FLAT in the 3D pane — at Z 5 for every corner of a
   * ring whose stored heights ran 0 to 3 — and picked and snapped there.
   * Measured, before the tilt landed. Its rings in the world instead, tilt and
   * elevation included (`surfaceWorldRings`), each CLOSED: a ring need not
   * repeat its first point, and `flatten`'s open chain drew three sides of a
   * square face.
   */
  if (e.type === "surface") {
    return surfaceWorldRings(e)
      .filter((ring) => ring.length >= 2)
      .map((ring) => {
        const [first, last] = [ring[0], ring[ring.length - 1]];
        const closed = first.x === last.x && first.y === last.y && first.z === last.z;
        return closed ? ring : [...ring, { ...first }];
      });
  }

  const z = e.elevation ?? 0;
  const th = e.thickness ?? 0;
  // Derived, never stored (§16.1). For the world plane — every entity in a 2D
  // drawing — this is the identity and `place` reduces to (x, y, elevation),
  // which is exactly what this function did before planes existed.
  const f = planeFrame(normalOf(e));
  const out: Point3[][] = [];
  for (const path of flatten(e, tolerance)) {
    if (path.length < 2) continue;
    out.push(path.map((p) => place(p, f, z)));
    out.push(...sweepOf(path, f, z, th));
  }
  return out;
}

/**
 * The swept copy and one vertical per vertex, for ONE flattened path.
 *
 * ⚠⚠ **One copy of the sweep rule, because there are now two callers.** The 3D
 * pane draws it as wireframe and the PLAN draws it too whenever the entity's
 * plane is tilted (`thicknessPlanPaths` in `scene/project.ts`). Written twice,
 * the two would eventually disagree about which way a thickened entity stands
 * up — and the whole content of §16.8's rule is the direction.
 *
 * The sweep runs along the entity's OWN normal, which is the sentence §16.8
 * already had and the entity plane makes literal: a thickened line on a sloping
 * roof stands up perpendicular to the ROOF, not to the world.
 */
function sweepOf(path: Point[], f: PlaneFrame, z: number, th: number): Point3[][] {
  if (th === 0) return [];
  return [
    path.map((p) => place(p, f, z + th)),
    ...path.map((p) => [place(p, f, z), place(p, f, z + th)]),
  ];
}

/**
 * Everything a THICKNESS adds to an entity, in world space — the swept copy and
 * the verticals, without the base curve the entity draws anyway.
 *
 * ⚠ A solid is excluded for the reason `worldPathsOf` excludes it: its edges are
 * genuinely three-dimensional and do not come from `flatten` at all.
 */
export function thicknessEdgesOf(e: Entity, tolerance: number): Point3[][] {
  const th = e.thickness ?? 0;
  if (th === 0 || e.type === "solid") return [];
  const z = e.elevation ?? 0;
  const f = planeFrame(normalOf(e));
  const out: Point3[][] = [];
  for (const path of flatten(e, tolerance)) {
    if (path.length < 2) continue;
    out.push(...sweepOf(path, f, z, th));
  }
  return out;
}

/** #rgb / #rrggbb to 0–1 RGB. Anything else is white, and visibly so. */
export function rgbOf(color: string): [number, number, number] {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  // Not black: an unparseable colour must be VISIBLE against the dark 3D
  // background so it reads as "wrong color", not as "missing geometry".
  if (!hex) return [1, 1, 1];
  const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

/**
 * Build the wireframe for a set of entities.
 *
 * **This is where elevation becomes visible.** Phase 4.0 gave entities a Z that
 * changed no rendering at all, because the 2D pane is a top view. Here it is the
 * third coordinate, and a drawing with elevated geometry stops being flat.
 */
export function buildWireframe(
  entities: Iterable<Entity>,
  opts: WireframeOptions,
): Wireframe {
  const pos: number[] = [];
  const col: number[] = [];
  const wid: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const e of entities) {
    if (opts.include && !opts.include(e)) continue;
    // ⚠ Each part in its own colour, the parent's width: `widthOf` resolves
    // without the reference chain, so a part's width stays the parent's as before.
    const coloured = opts.colouredParts?.(e);
    const pieces: { at: Entity; rgb: [number, number, number] }[] = coloured
      ? coloured.map(({ part, color }) => ({ at: part, rgb: rgbOf(color) }))
      : [{ at: e, rgb: rgbOf(opts.colorOf(e)) }];
    for (const { at, rgb: [r, g, b] } of pieces) {
    // ⚠ Resolved ONCE per entity, not per segment: `widthOf` reaches
    // `resolveAppearance`, and a circle is hundreds of segments.
    const w = opts.widthOf ? opts.widthOf(e) : 0;

    const seg = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
    ) => {
      pos.push(ax, ay, az, bx, by, bz);
      col.push(r, g, b, r, g, b);
      wid.push(w);
      if (ax < minX) minX = ax;
      if (ax > maxX) maxX = ax;
      if (ay < minY) minY = ay;
      if (ay > maxY) maxY = ay;
      if (az < minZ) minZ = az;
      if (az > maxZ) maxZ = az;
      if (bx < minX) minX = bx;
      if (bx > maxX) maxX = bx;
      if (by < minY) minY = by;
      if (by > maxY) maxY = by;
      if (bz < minZ) minZ = bz;
      if (bz > maxZ) maxZ = bz;
    };

    // Through the shared accessor, so what is DRAWN and what is PICKED cannot
    // disagree about where an entity is (see `worldPathsOf`).
    for (const path of opts.paths ? opts.paths(at) : worldPathsOf(at, opts.tolerance, opts.parts)) {
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i];
        const c = path[i + 1];
        seg(a.x, a.y, a.z, c.x, c.y, c.z);
      }
    }
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    widths: new Float32Array(wid),
    segmentCount: pos.length / 6,
    bounds:
      pos.length === 0 ? null : { minX, minY, minZ, maxX, maxY, maxZ },
  };
}

/**
 * A body's SILHOUETTE as seen from `toward` (a direction TO the viewer) — the
 * outline of its SMOOTH faces, which no crease edge draws (owner, 2026-09-29).
 *
 * ⚠⚠ **Why it exists: a filleted solid was INVISIBLE in the Wireframe style.**
 * Its rounds meet every face tangentially, so `featureEdges` finds no crease and
 * `worldPathsOf` answers nothing. A cylinder's sides and a sphere's outline are
 * the same case in milder form. The silhouette is what a drafter reads a smooth
 * body by, and it depends on where the camera is — so it is not part of
 * `worldPathsOf` (which picking and snapping read, and which must not move as
 * the view turns) but a separate layer the 3D pane rebuilds on orbit.
 *
 * ⚠ **Cached per entity OBJECT and tolerance**: walking every face is the
 * expensive half and happens once per body; each camera move only re-tests the
 * smooth edges. Entities are immutable, so an edited body is a new object and a
 * new cache entry, and the WeakMap lets the old one go.
 *
 * ONE function, read by the scene's Wireframe and by a command's live preview
 * (`GhostBuffer.bodies`), so the two outline a body identically.
 */
const smoothCache = new WeakMap<Entity, { tolerance: number; edges: SmoothEdge[] }>();
export function silhouetteOf(e: Entity, tolerance: number, toward: Point3): Point3[][] {
  if (e.type !== "solid") return [];
  let hit = smoothCache.get(e);
  if (!hit || hit.tolerance !== tolerance) {
    hit = { tolerance, edges: smoothEdges(solidFacesOf(e, tolerance)) };
    smoothCache.set(e, hit);
  }
  return silhouetteOfSmooth(hit.edges, toward);
}
