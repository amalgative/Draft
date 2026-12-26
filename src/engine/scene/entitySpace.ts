import { SpatialIndex } from "../index/spatial";
import { containedBy, entityBounds, type Entity, type EntityId } from "./entity";
import { byDrawOrder, inDrawOrder } from "./drawOrder";
import type { Bounds, Point } from "../viewport/camera";
import type { SelectionWindow } from "./selectionWindow";

/**
 * One coordinate space's worth of entities: the map, the spatial index, and the
 * selection that goes with them (plan.md §3.9 — this is the module `drawing.ts`
 * was growing).
 *
 * There is one for MODEL space and one per layout (spec.md §9). Keeping them
 * separate rather than tagging entities with a space is what makes every query
 * naturally scoped: a pick in a layout cannot return model geometry, and the
 * R-tree for a busy model is never walked while working on a sheet.
 *
 * Deliberately DUMB storage. Everything that needs drawing-wide tables — layer
 * visibility, block definitions, the associativity graph — stays in `Drawing`
 * and is passed in as hooks, so this module has nothing to be inconsistent with.
 */
export interface SpaceHooks {
  /** Locked layers render but never select (spec.md §7.1). */
  selectable(e: Entity): boolean;
  visible(e: Entity): boolean;
  /** Narrow-phase hit test, which for a block reference needs the definitions. */
  hits(e: Entity, p: Point, tol: number): boolean;
  /** Crossing-selection counterpart. */
  touches(e: Entity, box: Bounds): boolean;
}

export class EntitySpace {
  private readonly entities = new Map<EntityId, Entity>();
  private readonly index: SpatialIndex;
  private selection = new Set<EntityId>();
  /**
   * The windows the CURRENT selection was swept with (§6.6), kept with it so a
   * noun-verb STRETCH can read what the drafter dragged before typing `S`.
   *
   * ⚠ **Replaced by every `setSelection` and emptied by every `clearSelection`**,
   * whether or not the caller passed any: a selection made some other way — a
   * click, `ALL`, a command, an undo — was not swept by these windows, and
   * handing them on would stretch by an area that no longer describes it.
   * Removing objects keeps them, since a removal changes nothing a window
   * covers; adding keeps them and appends the adder's own, if it had one.
   */
  private windows: readonly SelectionWindow[] = [];
  /**
   * When each entity ARRIVED — the tie-break half of the draw order
   * (`drawOrder.ts`).
   *
   * ⚠ **Its own map rather than `Map` insertion order**, which is what the plot
   * used to walk. Insertion order cannot answer this: `put` on an existing id
   * keeps that key's ORIGINAL position, which is right for an edit-in-place, but
   * there is no way to say so — and the case below has no expression in it at
   * all.
   *
   * ⚠⚠ **An arrival OUTLIVES its entity, and that is the whole point.** Undoing
   * an erase re-`put`s the entity, and a counter that handed out a fresh number
   * would bring it back ON TOP of geometry it had been underneath — **an undo
   * that changes the drawing.** Keeping the entry means erase-then-undo restores
   * the drawing it was, which is what undo means. The cost is one integer per id
   * ever seen in this space, released by `clear`.
   */
  private readonly arrivals = new Map<EntityId, number>();
  private nextArrival = 0;

  /**
   * `boundsOf` decides how big an entity is. Injected for annotative scaling
   * (spec.md §8.8), where the answer depends on the current annotation scale and
   * only the drawing knows it; the default is the plain geometric box.
   */
  constructor(private readonly boundsOf: (e: Entity) => Bounds = entityBounds) {
    this.index = new SpatialIndex(boundsOf);
  }

  get count(): number {
    return this.entities.size;
  }

  all(): IterableIterator<Entity> {
    return this.entities.values();
  }

  /**
   * Every entity in PAINT ORDER — lowest first, so the last one drawn is on top.
   *
   * ⚠⚠ **Both renderers must come through here or through `queryVisible`.** The
   * screen and the plot walked this space by two different routes and painted in
   * two different orders; one sorted walk is the fix, and `drawOrderAgrees.test.ts`
   * is what stops a third route appearing.
   */
  ordered(): Entity[] {
    return inDrawOrder([...this.entities.values()], (id) => this.arrivalOf(id));
  }

  /**
   * When `id` arrived. Unknown ids sort LAST, which is what an entity being
   * asked about mid-insert should do.
   */
  arrivalOf(id: EntityId): number {
    return this.arrivals.get(id) ?? Number.MAX_SAFE_INTEGER;
  }

  get(id: EntityId): Entity | undefined {
    return this.entities.get(id);
  }

  has(id: EntityId): boolean {
    return this.entities.has(id);
  }

  /** Insert or update, keeping the index in step. */
  put(e: Entity): void {
    const existed = this.entities.has(e.id);
    this.entities.set(e.id, e);
    // ⚠ Only a FIRST arrival is numbered. An edit keeps the entity where it was
    // in the paint order — moving a line must not bring it to the front — and a
    // re-`put` after an erase restores the arrival the erase left behind.
    if (!this.arrivals.has(e.id)) this.arrivals.set(e.id, this.nextArrival++);
    if (existed) this.index.update(e);
    else this.index.insert(e);
  }

  /**
   * Stage an entity into the map & arrival table without touching the R-tree.
   * Must be followed by `indexBatch()` once derivation finishes.
   */
  putUnindexed(e: Entity): void {
    this.entities.set(e.id, e);
    if (!this.arrivals.has(e.id)) this.arrivals.set(e.id, this.nextArrival++);
  }

  /**
   * Index a batch of staged entities using `SpatialIndex.load()` bulk packing
   * for brand-new entries (far faster than repeated `insert` at 10k–100k scale).
   */
  indexBatch(es: readonly Entity[], existingIds: ReadonlySet<EntityId>): void {
    const fresh: Entity[] = [];
    for (let i = 0; i < es.length; i++) {
      const e = es[i]!;
      if (existingIds.has(e.id)) this.index.update(e);
      else fresh.push(e);
    }
    if (fresh.length > 0) this.index.load(fresh);
  }

  remove(ids: readonly EntityId[]): boolean {
    let changed = false;
    for (const id of ids) {
      if (!this.entities.delete(id)) continue;
      this.index.remove(id);
      this.selection.delete(id);
      changed = true;
    }
    return changed;
  }

  clear(): void {
    this.entities.clear();
    this.index.clear();
    this.selection.clear();
    this.windows = [];
    // ⚠ The arrivals go too, and only here. This is a space being emptied to
    // hold a DIFFERENT drawing — keeping the old numbers would start the new
    // one's first entity above everything, and `remove` deliberately keeps them
    // for exactly the opposite reason.
    this.arrivals.clear();
    this.nextArrival = 0;
  }

  // --- selection ----------------------------------------------------------

  get selected(): ReadonlySet<EntityId> {
    return this.selection;
  }

  /** The windows the current selection was swept with — see `windows`. */
  get selectionWindows(): readonly SelectionWindow[] {
    return this.windows;
  }

  setSelection(ids: Iterable<EntityId>, windows: readonly SelectionWindow[] = []): void {
    this.selection = new Set(ids);
    this.windows = [...windows];
  }

  addToSelection(ids: Iterable<EntityId>, windows: readonly SelectionWindow[] = []): void {
    for (const id of ids) this.selection.add(id);
    if (windows.length) this.windows = [...this.windows, ...windows];
  }

  removeFromSelection(ids: Iterable<EntityId>): void {
    for (const id of ids) this.selection.delete(id);
  }

  clearSelection(): boolean {
    this.windows = [];
    if (!this.selection.size) return false;
    this.selection.clear();
    return true;
  }

  // --- queries ------------------------------------------------------------

  /**
   * Broad-phase, visible only — for render culling, IN PAINT ORDER.
   *
   * ⚠⚠ **The sort is not optional and it is not free.** `rbush` returns its own
   * traversal order, which is neither the drawing's order nor stable across
   * unrelated inserts; painting straight out of it is what made §8.2's text mask
   * land under the geometry it exists to hide. The cost is `k log k` on what
   * SURVIVED the cull — the R-tree has already thrown away everything off
   * screen — against `k` canvas stroke calls that each cost far more.
   */
  queryVisible(hooks: SpaceHooks, b: Bounds): Entity[] {
    const out: Entity[] = [];
    for (const id of this.index.search(b)) {
      const e = this.entities.get(id);
      if (e && hooks.visible(e)) out.push(e);
    }
    return inDrawOrder(out, (id) => this.arrivalOf(id));
  }

  /**
   * Topmost selectable entity within `tol` of `p`.
   *
   * `skip` lets selection cycling ask for "the next one under here".
   */
  pick(
    hooks: SpaceHooks,
    p: Point,
    tol: number,
    skip?: ReadonlySet<EntityId>,
  ): Entity | null {
    const box: Bounds = { minX: p.x - tol, minY: p.y - tol, maxX: p.x + tol, maxY: p.y + tol };
    /**
     * ⚠⚠ **This said "Insertion order is draw order; the last match is topmost"
     * and was wrong on both halves.** The loop walks `index.search`, which is
     * `rbush`'s traversal — not insertion order, and not stable — so clicking
     * where two entities overlap has always selected an ARBITRARY one of them.
     * Silent, because a click that selects the wrong one of two things under the
     * pointer looks exactly like a click that selected the right one.
     *
     * ⚠ Picking must agree with PAINTING or the drafter is choosing something
     * other than what they can see, so it uses the same comparator rather than a
     * rule of its own.
     */
    const above = byDrawOrder((id) => this.arrivalOf(id));
    let best: Entity | null = null;
    for (const id of this.index.search(box)) {
      if (skip?.has(id)) continue;
      const e = this.entities.get(id);
      if (!e || !hooks.selectable(e) || !hooks.hits(e, p, tol)) continue;
      if (!best || above(e, best) > 0) best = e;
    }
    return best;
  }

  /** Window selection: fully enclosed only (spec.md §3.1). */
  pickWindow(hooks: SpaceHooks, box: Bounds): Entity[] {
    const out: Entity[] = [];
    for (const id of this.index.searchContained(box)) {
      const e = this.entities.get(id);
      if (e && hooks.selectable(e) && containedBy(e, box)) out.push(e);
    }
    return out;
  }

  /** Crossing selection: enclosed OR touched. */
  pickCrossing(hooks: SpaceHooks, box: Bounds): Entity[] {
    const out: Entity[] = [];
    for (const id of this.index.search(box)) {
      const e = this.entities.get(id);
      if (e && hooks.selectable(e) && hooks.touches(e, box)) out.push(e);
    }
    return out;
  }

  /** Bounds of everything visible, for ZOOM EXTENTS. */
  extents(hooks: SpaceHooks): Bounds | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let any = false;
    for (const e of this.entities.values()) {
      if (!hooks.visible(e)) continue;
      // §5.9: construction lines are EXCLUDED. An infinite line has no extent to
      // zoom to, and including one would make ZOOM EXTENTS — and everything
      // derived from it, including the pick tolerance — useless in any drawing
      // that had one.
      if (e.type === "xline") continue;
      const b = this.boundsOf(e);
      any = true;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    return any ? { minX, minY, maxX, maxY } : null;
  }
}
