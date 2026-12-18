/**
 * Element identity (plan.md B14, invariant 7).
 *
 * **NEW in Build — nothing here is forked.** Draft mints per-drawing monotonic
 * handles (`spec.md` §3.11) and that is right for a drawing; B14 amends it for a
 * model, and the amendment is a client prefix from day one.
 *
 * ⚠ **The prefix is here on day one deliberately, single-user or not.** Draft's
 * Phase 7.2 recorded the same trap as "cheap now, a migration later" — and it is
 * worse here, because a Build id is referenced by views, schedules, sheets, an IFC
 * `GlobalId` mapping **and** by rows in Manage. A collision discovered after any of
 * those exist is not a merge problem, it is a corrupted drawing set.
 *
 * ⚠ **Ids are opaque to the engine, and that is what keeps B2 intact.** The
 * dependency graph (B4) stores `element:<id>` beside Draft's existing `entity:`,
 * `block:` and `node:` namespaces — so the vendored graph sorts and invalidates
 * elements without ever learning what an element is.
 */

/** A stable, client-prefixed identity. Never reminted (invariant 7). */
export type ElementId = string;
export type TypeId = string;
export type LevelId = string;
export type GridId = string;

/**
 * The namespaces this model contributes to Draft's §3.10 graph (B4).
 *
 * ⚠ **There is not a second graph and there must never be one.** Draft's graph has
 * never been entity-only, so admitting these changes nothing in it — cycle
 * reporting, topological order, dirty propagation and undo-by-replay all come free.
 */
export const GRAPH_NS = {
  element: "element",
  type: "type",
  level: "level",
  grid: "grid",
} as const;

export type GraphNamespace = (typeof GRAPH_NS)[keyof typeof GRAPH_NS];

/** A graph key, e.g. `element:a3f-12`. */
export function graphKey(ns: GraphNamespace, id: string): string {
  return `${ns}:${id}`;
}

/**
 * Split a graph key back into its parts, or null if it is not one of ours.
 *
 * Returns null rather than throwing for a key in a namespace Build does not own —
 * `entity:7C` is Draft's and is a perfectly legitimate thing to find in the graph.
 */
export function parseGraphKey(key: string): { ns: GraphNamespace; id: string } | null {
  const at = key.indexOf(":");
  if (at <= 0) return null;
  const ns = key.slice(0, at);
  if (!Object.values(GRAPH_NS).includes(ns as GraphNamespace)) return null;
  return { ns: ns as GraphNamespace, id: key.slice(at + 1) };
}

/**
 * Mints ids for one client's session.
 *
 * ⚠ **The prefix identifies the CLIENT, not the user and not the session.** Two
 * windows on one machine are two clients; the same person on two days is one. That
 * is what makes an id collision impossible without a shared counter, which is the
 * whole point — and it is why the prefix is stored with the model rather than
 * derived at load.
 */
export class IdMinter {
  private seq: number;

  constructor(
    /** Short, stable, per-client. Lowercase alphanumeric so an id is URL- and filename-safe. */
    readonly prefix: string,
    seq = 0,
  ) {
    if (!/^[a-z0-9]{2,8}$/.test(prefix)) {
      throw new Error(
        `client prefix must be 2-8 lowercase alphanumerics, got "${prefix}" — ` +
          "it lands in every id in the model and in every IFC GlobalId mapping",
      );
    }
    this.seq = seq;
  }

  /** The next id. Monotonic within a prefix, so ordering is stable and diffable. */
  next(): string {
    return `${this.prefix}-${++this.seq}`;
  }

  /** The high-water mark, persisted so a reopened model does not remint (invariant 7). */
  get sequence(): number {
    return this.seq;
  }

  /**
   * Raise the counter past everything already in the model.
   *
   * ⚠ Called on load, and it must consider ids from OTHER prefixes too — not to
   * mint them, but because a model that merged another client's elements has a
   * sequence this client's counter knows nothing about. Only same-prefix ids can
   * advance our own counter; the rest are someone else's to advance.
   */
  observe(ids: readonly string[]): void {
    for (const id of ids) {
      const dash = id.lastIndexOf("-");
      if (dash <= 0 || id.slice(0, dash) !== this.prefix) continue;
      const n = Number(id.slice(dash + 1));
      if (Number.isSafeInteger(n) && n > this.seq) this.seq = n;
    }
  }
}
