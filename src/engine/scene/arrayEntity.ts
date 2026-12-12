import type { Point } from "../geometry/vec";
import type { Bounds } from "../viewport/camera";
import type { Entity, EntityId } from "./entity";
import { alongPath, isRefusal, polar, rectangular, type Placement, type PathRule } from "./array";

/**
 * The ARRAY entity (spec.md §6.10).
 *
 * "Three types, all **associative** — the array is a live parametric entity, not
 * a one-off copy operation."
 *
 * **It is a SOLID's shape, not a block reference's.** An array holds its inputs
 * by id and derives everything else, exactly as an extrusion holds its profile:
 * the sources are CONSUMED (§16.11's mechanism, reused whole), the placements are
 * a cache re-derived through §3.10's graph, and editing a source regenerates
 * every item. That is what makes §6.10's "a source edit state lets the user
 * modify the base geometry and have every instance follow" true without a second
 * mechanism — SOURCE already opens a consumed source, and it does not need to
 * learn that arrays exist.
 *
 * A block reference would have been the other candidate, and other CAD programs do
 * use one. It was rejected because its definition table is NOT the drawing: a
 * definition's entities are deliberately unselectable and outside the spatial
 * index, so source edit could not reach them and §3.10 could not see them change.
 */

/** Where the items of each type go — the parameters, not the result. */
export type ArrayParams =
  | {
      readonly kind: "rectangular";
      columns: number;
      rows: number;
      columnSpacing: number;
      rowSpacing: number;
      /**
       * Direction of the COLUMN axis, in radians. Rows run perpendicular to it.
       *
       * Present so that ROTATE has somewhere to put its answer: a rotated grid is
       * still a grid, and without an angle the only alternatives are baking the
       * rotation into the cached placements — where the next recompute would lose
       * it — or refusing to rotate an array at all.
       */
      angle: number;
      /**
       * §6.10's third axis: how many storeys, and how far apart.
       *
       * ⚠ Optional, and absent means ONE level — a flat array, which is every
       * array that exists today and is what an older `.amdr` deserializes to.
       */
      levels?: number;
      levelSpacing?: number;
    }
  | {
      readonly kind: "polar";
      /** In world XY. Not derived from the source: it is the drafter's pick. */
      centre: Point;
      count: number;
      /** Total angle spanned, in radians. */
      fill: number;
      rotateItems: boolean;
    }
  | {
      readonly kind: "path";
      /**
       * The path, by id and NOT consumed — the same decision SWEEP made and for
       * the same reason: a path is usually drawing content in its own right, and
       * it is the one association in this section a drafter can watch work
       * without entering any state at all.
       */
      pathId: EntityId;
      rule: PathRule;
      align: boolean;
    };

export interface ArrayEntityFields {
  readonly type: "array";
  /**
   * The geometry being arrayed, consumed into this entity (§16.11's mechanism).
   *
   * Several, because §6.10 arrays a SELECTION: a door leaf and its swing are one
   * thing to a drafter and two entities to the drawing.
   */
  sourceIds: EntityId[];
  params: ArrayParams;
  /**
   * The reference point the placements are measured from — the sources' own
   * bounds centre when the array was made.
   *
   * Stored rather than re-derived on every read, because a polar array's radius
   * is the distance from this point to the centre: derived afresh each time, an
   * edit that made the source wider would quietly slide the whole ring outward.
   * It IS re-derived when the sources change, which is a different thing and the
   * behaviour §6.10 asks for.
   */
  at: Point;
  /**
   * Derived placements, cached on the entity.
   *
   * The same contract a dimension's cache and a boolean's mesh have: re-derived
   * whenever anything it depends on changes, never the source of truth. It exists
   * because the headless entity module has no drawing to ask, and a path array's
   * placements need the path.
   */
  placements: Placement[];
  /** World bounds from the last recompute — a block reference's contract. */
  cachedBounds?: Bounds;
}

/**
 * The placements these parameters make, or why they make none.
 *
 * `stations` is the path's tessellated points, and only a path array needs them;
 * passing them for the other two is harmless and passing them for a path array
 * whose path has gone is what produces the refusal.
 */
export function arrayPlacements(
  params: ArrayParams,
  at: Point,
  path?: { stations: readonly Point[]; closed: boolean } | null,
): Placement[] | { refused: string } {
  switch (params.kind) {
    case "rectangular": {
      const grid = rectangular(
        params.columns,
        params.rows,
        params.columnSpacing,
        params.rowSpacing,
        params.levels,
        params.levelSpacing,
      );
      if (isRefusal(grid) || !params.angle) return grid;
      // Turned as a whole, about the source. The grid's SHAPE is decided in
      // `array.ts` and its ORIENTATION here, which keeps that module free of a
      // parameter none of its arithmetic needs.
      const cos = Math.cos(params.angle);
      const sin = Math.sin(params.angle);
      /**
       * ⚠⚠ **SPREAD, and it did not used to be.** This rebuilt a `Placement` by
       * naming its two fields, so the day a third arrived every ROTATED array
       * silently lost it — a correct-looking line that stops being correct
       * because the type underneath it grew, with `tsc` green and nothing in the
       * diff at this line to review.
       *
       * ⚠ `elevation` is untouched on purpose: the grid turns about the vertical
       * axis, so a storey stays at its own height however the plan is rotated.
       */
      return grid.map((p) => ({
        ...p,
        offset: { x: p.offset.x * cos - p.offset.y * sin, y: p.offset.x * sin + p.offset.y * cos },
      }));
    }
    case "polar":
      return polar(at, params.centre, params.count, params.fill, params.rotateItems);
    case "path":
      if (!path) return { refused: "the path this array follows is missing." };
      return alongPath(at, path.stations, path.closed, params.rule, params.align);
  }
}

/**
 * How many items an array has, without resolving any geometry.
 *
 * For the command's echo and for the Properties palette when it exists. Reading
 * `placements.length` directly would work and would be wrong the moment a
 * refusal left the cache from before the edit — which is exactly what a refusal
 * is supposed to do.
 */
export const itemCount = (e: { placements: readonly Placement[] }): number => e.placements.length;

/**
 * The array's items as real geometry: every source, at every placement.
 *
 * Ids are SYNTHETIC and derived from the array's own — these entities are never
 * in the drawing, never in the spatial index, and never selectable. They are the
 * same kind of transient a block reference's flattened parts are, and they exist
 * for exactly the same three consumers: drawing, plotting, and the refined pick
 * that keeps an L-shaped item from swallowing a click in its empty corner.
 *
 * `transform` is passed in rather than imported to keep this module free of
 * `geometry/transform`, which imports the entity model and would close a cycle.
 */
export function arrayItems(
  e: { id: EntityId; sourceIds: readonly EntityId[]; at: Point; placements: readonly Placement[] },
  lookup: (id: EntityId) => Entity | undefined,
  transform: (source: Entity, offset: Point, turn: number, about: Point) => Entity,
): Entity[] {
  const sources = e.sourceIds.map(lookup).filter((s): s is Entity => s !== undefined);
  if (!sources.length) return [];
  const out: Entity[] = [];
  e.placements.forEach((p, i) => {
    for (const source of sources) {
      const item = transform(source, p.offset, p.turn, e.at);
      /**
       * ⚠⚠ **ADDED to the source's own elevation, never assigned over it.**
       * `Placement.elevation` is a height above the SOURCE and `Entity.elevation`
       * is absolute — the same noun for two things — so an assignment here would
       * put every level-2 item at the source's own height. **It would pass every
       * test whose source sits at zero, which is most of them.**
       */
      const placed =
        p.elevation === undefined || p.elevation === 0
          ? item
          : { ...item, elevation: (item.elevation ?? 0) + p.elevation };
      out.push({ ...placed, id: `${e.id}#${i}:${source.id}` });
    }
  });
  return out;
}

/** Did the parameters produce nothing usable? */
export const refusedPlacements = isRefusal;
