import RBush from "rbush";
import type { Bounds } from "../viewport/camera";
import { entityBounds, type Entity, type EntityId } from "../scene/entity";

/**
 * The spatial index — an R-tree over entity bounding boxes.
 *
 * Every query that would otherwise scan the whole drawing goes through here:
 * selection, snapping, trim boundary discovery, and render culling. plan.md §3.8
 * makes this non-optional; a linear scan is fine for a few hundred PDF markups
 * and fatal at CAD scale, where a pointer-move must stay cheap over 50k+
 * entities.
 *
 * The index stores bounding boxes only. A box hit is a CANDIDATE — callers must
 * still run exact geometry (`hitTest`) on what comes back. That two-phase shape
 * (cheap broad phase, exact narrow phase) is the whole point.
 */
interface IndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: EntityId;
}

export class SpatialIndex {
  private readonly tree = new RBush<IndexItem>();
  /** The exact box each id was inserted with, so removal can find it again. */
  private readonly items = new Map<EntityId, IndexItem>();

  /**
   * How an entity's box is computed.
   *
   * Injected rather than assumed, because an ANNOTATIVE entity's size depends on
   * the scale it is seen at (spec.md §8.8) and only the drawing knows that. The
   * default is the plain geometric box, so a space with no drawing behind it —
   * and every existing caller — behaves exactly as before.
   */
  constructor(private readonly boundsOf: (e: Entity) => Bounds = entityBounds) {}

  get size(): number {
    return this.items.size;
  }

  insert(e: Entity): void {
    // Defensive: an id inserted twice would leave an orphan box that can never
    // be removed, permanently ghosting hits at that location.
    if (this.items.has(e.id)) this.remove(e.id);
    const b = this.boundsOf(e);
    const item: IndexItem = { ...b, id: e.id };
    this.items.set(e.id, item);
    this.tree.insert(item);
  }

  /** Bulk-load. Far faster than repeated insert for a whole-drawing load. */
  load(entities: Iterable<Entity>): void {
    const items: IndexItem[] = [];
    for (const e of entities) {
      const item: IndexItem = { ...this.boundsOf(e), id: e.id };
      this.items.set(e.id, item);
      items.push(item);
    }
    this.tree.load(items);
  }

  remove(id: EntityId): void {
    const item = this.items.get(id);
    if (!item) return;
    // Identity comparator: we hold the exact object that was inserted, so this
    // avoids RBush's default box-equality scan finding a co-located neighbour.
    this.tree.remove(item, (a, b) => a === b);
    this.items.delete(id);
  }

  /** Re-index after geometry changed. Must be called on every mutation. */
  update(e: Entity): void {
    this.remove(e.id);
    this.insert(e);
  }

  clear(): void {
    this.tree.clear();
    this.items.clear();
  }

  /** Ids whose bounding box intersects `b`. Candidates, not exact hits. */
  search(b: Bounds): EntityId[] {
    return this.tree.search(b).map((i) => i.id);
  }

  /** Ids whose bounding box is fully inside `b` — the window-selection fast pass. */
  searchContained(b: Bounds): EntityId[] {
    return this.tree
      .search(b)
      .filter((i) => i.minX >= b.minX && i.maxX <= b.maxX && i.minY >= b.minY && i.maxY <= b.maxY)
      .map((i) => i.id);
  }

  /** Bounding box of everything indexed, or null when empty (zoom extents). */
  extents(): Bounds | null {
    if (this.items.size === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const i of this.items.values()) {
      if (i.minX < minX) minX = i.minX;
      if (i.minY < minY) minY = i.minY;
      if (i.maxX > maxX) maxX = i.maxX;
      if (i.maxY > maxY) maxY = i.maxY;
    }
    return { minX, minY, maxX, maxY };
  }
}
