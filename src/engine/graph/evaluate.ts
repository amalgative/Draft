import type { Entity, EntityId } from "../scene/entity";
import type { BlockDefinition } from "../scene/block";
import { evaluationOrder, nodeKey, type NodeGraph } from "./nodeGraph";
import { nodeTypeOf } from "./nodeTypes";
import { value, type Value } from "./values";
import type { Refusal } from "./nodeGraph";

/**
 * Running the graph (spec.md §17.1, §17.2, §17.3).
 *
 * ⚠⚠ **SYNCHRONOUS, and that is a constraint rather than a convenience.** §17.2:
 * *"The recompute pass runs inside the mutation and cannot await."* A node that
 * would need to wait — reading a file, calling a service — resolves before the
 * pass or is refused. Nothing here returns a promise, and nothing may.
 *
 * ⚠ **What comes back is a SET OF ENTITIES, not a mutation.** The evaluator does
 * not touch the drawing: it is handed the graph and returns what the graph makes,
 * and the caller applies that inside one mutation. That is what makes §17.5's
 * one-undo-step free — §4.5's stack already stores before/after entity sets — and
 * it is what makes this whole file testable without a `Drawing` at all.
 */

/** Why a graph could not run — `nodeGraph.ts`'s one refusal shape. */
export type EvalRefusal = Refusal;

export interface EvalResult {
  /** Everything the graph authored, each stamped with its node (§17.3). */
  readonly entities: readonly Entity[];
  /**
   * §17.2's truncation reports, by node id — *"a node reports when it truncated"*.
   * Empty is the ordinary case, and a caller that ignores it loses nothing but
   * the explanation.
   */
  readonly truncated: readonly string[];
  /**
   * §17.3's loud empty: geometry was computed and NONE of it was committed,
   * because no `draw` node consumed it.
   *
   * ⚠⚠ **This field is the whole mitigation for the one risk the sink model
   * carries.** In the tool this is modelled on, *"why does my graph draw
   * nothing"* is the commonest beginner failure — they forget to bake — and
   * §0.1's ten-second test is aimed at exactly that. Draft's answer is not an
   * implicit sink, which would put the ambiguity straight back; it is that the
   * graph SAYS it computed geometry and drew none, and names what is missing.
   *
   * ⚠ Counted in CURVE ITEMS, not nodes, so the message can say how much was
   * thrown away rather than that something was.
   */
  readonly undrawn: number;
  /** Per-node primary output count & kind for live badge rendering in `GraphPane`. */
  readonly nodeStats?: Readonly<Record<string, { readonly count: number; readonly kind: string }>>;
  /**
   * Why the graph could not run at all, or null.
   *
   * ⚠⚠ **A REASON, not a rendered sentence**, and that is worth the extra type.
   * The engine composing the string would put a `ctx.echo(someVariable)` at every
   * call site — and `echoInventory.test.ts` detects unkeyed echoes by CALL FORM,
   * so it cannot see that a string in a variable was keyed three files away. It
   * would flag a fully translated command, and the only ways out would be adding
   * the file to a floor that only shrinks (recording debt that does not exist) or
   * a pass-through function named to satisfy a regex. Returning the key lets the
   * caller write `t(...)` where the guard can read it, which is also the honest
   * separation: the engine knows WHY, the surface knows how to say it.
   */
  readonly refusal: EvalRefusal | null;
}

/**
 * Evaluate the whole graph.
 *
 * ⚠ **Every node runs, not just the changed ones**, and that is deliberate for
 * now: §3.10's pass decides WHEN this is called and with what already dirty, and
 * a second staleness rule inside here would be a second answer to a question the
 * drawing's graph already owns. The cost is a full re-run per edit, which for a
 * drawing-sized graph is nothing and is measurable the day it is not.
 *
 * ⚠⚠ **Entities are REPLACED, never reconciled** — decided 2026-09-01. A
 * generated entity gets a fresh id on every pass, so nothing may hold a reference
 * to one across an evaluation. That is affordable precisely because §17.4 already
 * refuses editing generated geometry: there should be nothing attached to break.
 * The alternative — matching entities across runs to preserve ids — needs a
 * matching rule per node type and buys identity that §17.4 says nobody may use.
 */
export function evaluateGraph(
  graph: NodeGraph,
  opts: {
    readonly nextId: () => string;
    readonly layerId: string;
    /**
     * How a node reads an entity ALREADY in the drawing — `pick`'s, and nothing
     * else's so far.
     *
     * ⚠⚠ **Optional because a component definition genuinely has no drawing.**
     * `componentContents` evaluates a definition's graph to find out what one
     * reference draws, and a definition is drawn at every reference there is;
     * there is no single drawing for it to read. Passing the HOST's would make a
     * component mean something different in each drawing it was inserted into,
     * which is the one thing a definition may not do. So it is left out there,
     * and `pick` refuses rather than reading empty.
     */
    readonly lookup?: (id: EntityId) => Entity | undefined;
    /**
     * How a `component` node finds a definition.
     *
     * ⚠ Optional for the same reason `lookup` is, and with the same
     * consequence: `componentContents` passes NEITHER when it evaluates a
     * definition's own graph, so a component cannot contain a component. That
     * absence is what makes the recursion impossible rather than guarded.
     */
    readonly definition?: (id: string) => BlockDefinition | undefined;
  },
): EvalResult {
  /**
   * ⚠⚠ **TWO NODES WITH ONE ID — the third door, and it must be asked BEFORE
   * the ordering below.**
   *
   * `NODEADD` loops `nextNodeId()` until the id is free, and the graph TEXT
   * editor refuses a duplicate by line. **Both surfaces a drafter drives already
   * prevent this. A graph LOADED FROM A FILE does not** — `amdr.ts` drops
   * dangling wires and never asks whether two nodes share an id, and §17.8
   * deliberately allows files written by builds this one does not understand.
   *
   * ⚠ Checked HERE, where all three routes converge, rather than in the loader:
   * **a graph built in memory by a future feature would bypass a loader check
   * exactly as the file bypasses the two UI ones.** One check at the join.
   *
   * ⚠⚠ **It must come first because the old behaviour LIED.** Measured across
   * four shapes on 2026-09-07: a duplicate was silently ignored twice, silently
   * lost the drawing once, and once fell through to `hasLoop` below — *naming a
   * cycle in a graph that has none.* **A drafter sent looking for a loop that
   * does not exist is worse off than one told nothing**, and the search ends
   * only when they give up.
   */
  const seen = new Set<string>();
  for (const n of graph.nodes) {
    if (seen.has(n.id)) {
      return {
        entities: [],
        truncated: [],
        undrawn: 0,
        refusal: { key: "graph.refuse.duplicateNode", params: { id: n.id } },
      };
    }
    seen.add(n.id);
  }

  const order = evaluationOrder(graph);
  if (!order) {
    // §17.9: the graph is a DAG because §3.10's pass is. `connectionRefusal`
    // refuses a loop at the gesture, so reaching here means one arrived another
    // way — a loaded file, or a node deleted from the middle of a chain.
    // ⚠ It also used to mean a DUPLICATE ID, which is not a loop and is now
    // refused above. That was measured, not assumed: two nodes of the same type
    // sharing an id reached this line and reported a cycle.
    return { entities: [], truncated: [], undrawn: 0, refusal: { key: "graph.refuse.hasLoop" } };
  }

  /** Output values by `node/socket`, filled as the topological walk proceeds. */
  const outputs = new Map<string, Value>();
  const nodeStats: Record<string, { count: number; kind: string }> = {};
  const entities: Entity[] = [];
  const truncated: string[] = [];
  /**
   * Curve items produced anywhere in the graph, for §17.3's loud empty.
   *
   * ⚠ Every node's curve output is counted, so a chain of three producing ten
   * curves each counts thirty. That over-counts a CHAIN and it is the right
   * over-count: the number exists to say "a lot was computed and none of it
   * drawn", not to be an inventory.
   */
  let curvesProduced = 0;

  for (const node of order) {
    const def = nodeTypeOf(node.type);
    if (!def)
      return {
        entities: [],
        truncated: [],
        undrawn: 0,
        refusal: { key: "graph.refuse.notAType", params: { type: node.type } },
      };

    const inputs: Record<string, Value> = {};
    for (const socket of def.inputs) {
      const wire = graph.wires.find((w) => w.to.node === node.id && w.to.socket === socket.name);
      // ⚠ An UNWIRED input is an EMPTY list, not a zero. A node that ran on an
      // invented default would author geometry the drafter never asked for, and
      // `matchLengths` already treats empty as "nothing to do".
      inputs[socket.name] = wire
        ? (outputs.get(`${wire.from.node}/${wire.from.socket}`) ?? value(socket.kind, []))
        : value(socket.kind, []);
    }

    const params = { ...(def.params ?? {}), ...node.params };
    const r = def.run({
      inputs,
      params,
      nextId: opts.nextId,
      layerId: opts.layerId,
      lookup: opts.lookup,
      definition: opts.definition,
    });

    // ⚠ A node refusal stops the WHOLE pass and authors nothing, exactly as a
    // loop or an unknown type does. A partial result would be geometry from the
    // nodes upstream of the problem and none from the nodes after it — a shape
    // the drafter never authored, and one that looks like a drawing rather than
    // like a failure.
    if (r.refusal) return { entities: [], truncated: [], undrawn: 0, refusal: r.refusal };

    for (const [name, v] of Object.entries(r.outputs ?? {})) {
      outputs.set(`${node.id}/${name}`, v);
      if (v.kind === "curve" || v.kind === "surface") curvesProduced += v.items.length;
    }
    const primaryOut = Object.values(r.outputs ?? {})[0];
    if (primaryOut) {
      nodeStats[node.id] = { count: primaryOut.items.length, kind: primaryOut.kind };
    } else if ((r.entities?.length ?? 0) > 0) {
      nodeStats[node.id] = { count: r.entities!.length, kind: "draw" };
    }
    for (const e of r.entities ?? []) {
      // §17.3's stamp, applied HERE rather than by each node: a node that had to
      // remember it would eventually forget, and the field is the only thing
      // standing between generated geometry and §17.4's refusal.
      entities.push({ ...e, generatedBy: nodeKey(node.id) } as Entity);
    }
    if (r.truncated) truncated.push(node.id);
  }

  // §17.3: computed something, committed nothing. Reported rather than silent.
  const undrawn = entities.length === 0 ? curvesProduced : 0;
  return { entities, truncated, undrawn, refusal: null, nodeStats };
}
