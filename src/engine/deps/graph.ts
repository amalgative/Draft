/**
 * The associativity graph (plan.md §3.10).
 *
 * Dimensions follow the geometry they measure, hatches follow their boundaries,
 * arrays regenerate from parameters, xrefs follow their source. These are one
 * problem, and this is the one place it is solved — four bespoke observer hacks
 * bolted on per feature is the outcome §3.10 exists to prevent.
 *
 * The graph stores DEPENDENT → DEPENDS-ON edges by id, never by object
 * reference (§3.11), so it survives save/load: it is rebuilt from the entities
 * themselves rather than persisted.
 */
export type NodeId = string;

export class DependencyGraph {
  /** dependent → the ids it reads. */
  private readonly deps = new Map<NodeId, Set<NodeId>>();
  /** depends-on → the ids that read it. The index invalidation actually walks. */
  private readonly reverse = new Map<NodeId, Set<NodeId>>();

  /** Declare that `dependent` is derived from `sources`, replacing any prior set. */
  setDependencies(dependent: NodeId, sources: readonly NodeId[]): void {
    this.clearDependencies(dependent);
    if (!sources.length) return;

    const set = new Set(sources);
    // A self-edge would make the node its own trigger and spin forever.
    set.delete(dependent);
    if (!set.size) return;

    this.deps.set(dependent, set);
    for (const src of set) {
      let rev = this.reverse.get(src);
      if (!rev) this.reverse.set(src, (rev = new Set()));
      rev.add(dependent);
    }
  }

  /** Forget everything `dependent` reads — called when it is erased or re-derived. */
  clearDependencies(dependent: NodeId): void {
    const existing = this.deps.get(dependent);
    if (!existing) return;
    for (const src of existing) {
      const rev = this.reverse.get(src);
      if (!rev) continue;
      rev.delete(dependent);
      if (!rev.size) this.reverse.delete(src);
    }
    this.deps.delete(dependent);
  }

  /** What `dependent` currently reads. */
  dependenciesOf(dependent: NodeId): NodeId[] {
    return [...(this.deps.get(dependent) ?? [])];
  }

  /** The immediate readers of `id`. */
  directDependentsOf(id: NodeId): NodeId[] {
    return [...(this.reverse.get(id) ?? [])];
  }

  /**
   * Everything that must be recomputed when `changed` changes, transitively and
   * in dependency order — a node always appears after everything it reads.
   *
   * The seeds themselves are NOT included: they are the change, not a consequence
   * of it. A cycle cannot hang this (each node is visited once) and is reported
   * rather than silently truncating the result, because a cycle in an
   * associativity graph is a modelling error the user needs told about.
   */
  invalidate(changed: readonly NodeId[]): { order: NodeId[]; cycle: NodeId[] } {
    const seeds = new Set(changed);
    const order: NodeId[] = [];
    const state = new Map<NodeId, "visiting" | "done">();
    const cycle: NodeId[] = [];

    // An EXPLICIT stack rather than recursion. A dependency chain is arbitrarily
    // long — every entity in a drawing could in principle read the one before it —
    // and recursing blew the stack at a few thousand deep, which would surface as
    // a hard crash on open rather than anything diagnosable.
    const visit = (root: NodeId): void => {
      const stack: { id: NodeId; expanded: boolean }[] = [{ id: root, expanded: false }];
      while (stack.length) {
        const frame = stack[stack.length - 1];
        if (frame.expanded) {
          stack.pop();
          state.set(frame.id, "done");
          // Post-order, so a node is emitted after every node that reads it; the
          // reversal below turns that into "after everything it reads".
          if (!seeds.has(frame.id)) order.push(frame.id);
          continue;
        }
        const s = state.get(frame.id);
        if (s === "done") {
          stack.pop();
          continue;
        }
        if (s === "visiting") {
          // Already on the stack: it depends on itself through some path.
          cycle.push(frame.id);
          stack.pop();
          continue;
        }
        state.set(frame.id, "visiting");
        frame.expanded = true;
        for (const next of this.reverse.get(frame.id) ?? []) {
          stack.push({ id: next, expanded: false });
        }
      }
    };

    for (const id of seeds) visit(id);
    order.reverse();
    return { order, cycle };
  }

  /** Drop a node entirely — both what it reads and what reads it. */
  remove(id: NodeId): void {
    this.clearDependencies(id);
    // Anything that read this node keeps its edge to a now-missing id. That is
    // deliberate: the reader decides whether a missing source means "detach" or
    // "error", and it cannot decide that if the edge is already gone.
  }

  clear(): void {
    this.deps.clear();
    this.reverse.clear();
  }

  get size(): number {
    return this.deps.size;
  }
}
