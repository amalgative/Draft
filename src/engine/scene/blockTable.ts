import {
  definitionDependencies,
  wouldCycle,
  type BlockDefinition,
  type BlockDefinitionId,
} from "./block";
import type { Entity } from "./entity";

/**
 * The block definition table (spec.md §7.4).
 *
 * Extracted from `Drawing` because that file was over its size budget
 * (plan.md §3.9) and this is a self-contained thing: a named dictionary plus the
 * one rule that gives it teeth — a definition may never contain itself.
 *
 * It owns no entities and no graph. Callers supply the entity walk for usage
 * counting, so the table has nothing to fall out of step with.
 */
export class BlockTable {
  private byId = new Map<BlockDefinitionId, BlockDefinition>();

  all(): BlockDefinition[] {
    return [...this.byId.values()];
  }

  get(id: BlockDefinitionId): BlockDefinition | undefined {
    return this.byId.get(id);
  }

  byName(name: string): BlockDefinition | undefined {
    const target = name.trim().toLowerCase();
    return [...this.byId.values()].find((b) => b.name.toLowerCase() === target);
  }

  /**
   * Add or replace. Returns false when it would create a cycle — a definition
   * containing itself, directly or transitively.
   *
   * Refused HERE rather than guarded against during the draw, so the drawing
   * never holds one and a save can never write one out.
   */
  set(def: BlockDefinition): boolean {
    for (const childId of definitionDependencies(def)) {
      if (wouldCycle(def.id, childId, (id) => this.byId.get(id))) return false;
    }
    this.byId.set(def.id, def);
    return true;
  }

  /** Replace the whole table, as a load does. */
  reset(defs: readonly BlockDefinition[]): void {
    this.byId = new Map(defs.map((d) => [d.id, d]));
  }

  /**
   * How many times each definition is referenced — by entities, via the supplied
   * walk, and by other definitions.
   */
  usage(entities: Iterable<Entity>): Map<BlockDefinitionId, number> {
    const counts = new Map<BlockDefinitionId, number>();
    const bump = (id: BlockDefinitionId) => counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const e of entities) if (e.type === "blockref") bump(e.definitionId);
    for (const def of this.byId.values()) {
      for (const id of definitionDependencies(def)) bump(id);
    }
    return counts;
  }

  delete(id: BlockDefinitionId): boolean {
    return this.byId.delete(id);
  }

  /** Graph edges a definition contributes, for the caller to register. */
  dependenciesOf(def: BlockDefinition): BlockDefinitionId[] {
    return definitionDependencies(def);
  }
}
