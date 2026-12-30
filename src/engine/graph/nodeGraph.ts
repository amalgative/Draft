import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { ValueKind } from "./values";

/**
 * The node graph's MODEL — nodes, wires, and what may connect to what
 * (spec.md §17.1, §17.2).
 *
 * ⚠⚠ **There is no second dependency graph.** §17.1 rests on that: §3.10's graph
 * already stores dependencies by id, propagates dirt in topological order,
 * detects cycles and re-derives inside the mutation, and a node graph needs
 * exactly those four things. What lives here is the AUTHORED structure — which
 * nodes exist, what they are wired to, what their unwired parameters are set to.
 * Evaluation order comes from the drawing's graph, not from anything here.
 *
 * **Node ids are a namespace in the same graph**, written `node:<id>`, exactly as
 * a block definition participates as `block:<id>`. That precedent is what makes
 * §17.1 cheap rather than aspirational, and it is already proven — `Drawing`'s
 * `blockKey` and its prefix-filtered `dependenciesOf` have shipped for weeks.
 */

/**
 * Why something was refused — a KEY and its substitutions, not a sentence.
 *
 * ⚠⚠ The surface renders it with `t(...)` at the point it echoes, which is what
 * lets `echoInventory.test.ts` see that the message is keyed: that guard detects
 * unkeyed echoes by CALL FORM and cannot tell that a string sitting in a variable
 * was keyed in another file. Composing here would make every call site look
 * unkeyed, and the only ways out would be adding a fully translated file to a
 * floor that only shrinks, or a pass-through named to satisfy a regex. This is
 * also the honest split: the engine knows WHY, the surface knows how to say it.
 */
export interface Refusal {
  readonly key: StringKey;
  readonly params?: Record<string, string>;
}

/** A value kind as a drafter reads it, for the refusals below. */
export const kindName = (k: ValueKind): string => t(`graph.kind.${k}` as StringKey);

/** The `node:` namespace in §3.10's shared graph — the `block:` precedent. */
export const nodeKey = (id: string): string => `node:${id}`;

/** A socket on a node definition: what it is called and what it carries. */
export interface Socket {
  readonly name: string;
  readonly kind: ValueKind;
}

/**
 * What a KIND of node is — its sockets, its unwired parameters, and its body.
 *
 * The body is supplied by `nodeTypes.ts`; this file knows only the shape, so the
 * model can be tested without any node actually existing.
 */
export interface NodeDef {
  readonly type: string;
  readonly inputs: readonly Socket[];
  readonly outputs: readonly Socket[];
  /** Unwired settings, with their defaults — §17.2's "parameters that are not wired". */
  readonly params?: Readonly<Record<string, number | string | boolean>>;
}

/** One node in a drawing's graph. */
export interface NodeInstance {
  readonly id: string;
  readonly type: string;
  /** Overrides of the definition's defaults. */
  readonly params: Readonly<Record<string, number | string | boolean>>;
  /**
   * Where the node editor draws it (§17.7).
   *
   * ⚠⚠ **ABSENT means DERIVED**, and a graph is one or the other rather than a
   * mixture: the editor lays a positionless graph out in columns by topological
   * depth, and the first drag FREEZES that layout onto every node before moving
   * the one dragged. A graph with some nodes placed and the rest packed around
   * them is a rule nobody can predict — boxes would overlap the moment a derived
   * column repacked past an authored one.
   *
   * ⚠ **This is AUTHORED DATA, not view state**, which is why it lives on the
   * node and travels through the file. `session.ts` keeps pan and zoom out of
   * the command system precisely because they are NOT saved; a node position is,
   * and a second drafter opening the file sees the arrangement the first one
   * made. That is also why moving a node is a command (`NODEMOVE`) rather than a
   * gesture the pane may perform on its own.
   */
  readonly at?: { readonly x: number; readonly y: number };
  /**
   * When true, AI Assistant proposals are refused if they attempt to delete,
   * move, modify, rewire, or alter this node (`graphLockViolation`).
   */
  readonly locked?: boolean;
  /**
   * Optional node group label used for visual framing and group-level AI locks
   * in the Node Graph editor (`[group:Name]` in `.graph.txt`).
   */
  readonly group?: string;
}

/** A wire from one output to one input. */
export interface Wire {
  readonly from: { readonly node: string; readonly socket: string };
  readonly to: { readonly node: string; readonly socket: string };
}

export interface NodeGraph {
  readonly nodes: readonly NodeInstance[];
  readonly wires: readonly Wire[];
}

export const emptyGraph = (): NodeGraph => ({ nodes: [], wires: [] });

/**
 * Why a connection was refused, in the words §17.2 asks for, or null to allow.
 *
 * §17.2: *"A connection is type-checked when it is made, and a refused one says
 * why — 'this input takes a curve; that output is a number'. A graph that accepts
 * any wire and fails at evaluation moves the error away from the gesture that
 * caused it."*
 *
 * ⚠ **Returning the REASON rather than a boolean** is the whole point: a caller
 * that had to compose the message would compose a different one from the next
 * caller, and the two surfaces §11.1 promises — a command and, later, the editor
 * — would explain the same refusal in two voices.
 *
 * ⚠ **An input takes ONE wire.** A second wire into an occupied input is not a
 * merge — there are no trees to merge into (§17.2) — so it is refused here
 * rather than silently replacing, which would lose a connection the drafter
 * cannot see they had.
 */
export function connectionRefusal(
  graph: NodeGraph,
  defOf: (type: string) => NodeDef | undefined,
  wire: Wire,
): Refusal | null {
  const from = graph.nodes.find((n) => n.id === wire.from.node);
  const to = graph.nodes.find((n) => n.id === wire.to.node);
  if (!from) return { key: "graph.refuse.noNode", params: { id: wire.from.node } };
  if (!to) return { key: "graph.refuse.noNode", params: { id: wire.to.node } };
  if (from.id === to.id) return { key: "graph.refuse.selfWire" };

  const fromDef = defOf(from.type);
  const toDef = defOf(to.type);
  if (!fromDef) return { key: "graph.refuse.notAType", params: { type: from.type } };
  if (!toDef) return { key: "graph.refuse.notAType", params: { type: to.type } };

  const out = fromDef.outputs.find((s) => s.name === wire.from.socket);
  const inp = toDef.inputs.find((s) => s.name === wire.to.socket);
  if (!out) return { key: "graph.refuse.noOutput", params: { type: from.type, socket: wire.from.socket } };
  if (!inp) return { key: "graph.refuse.noInput", params: { type: to.type, socket: wire.to.socket } };

  if (out.kind !== inp.kind) {
    // ⚠ The KINDS are translated too, and they are display nouns rather than
    // typed keywords — nobody spells `curve` at a prompt to make this refusal
    // happen, so translating it cannot make a word the parser rejects. That is
    // the distinction `snapCatalog.ts` draws between a label and a keyword.
    return {
      key: "graph.refuse.typeMismatch",
      params: { input: kindName(inp.kind), output: kindName(out.kind) },
    };
  }
  if (graph.wires.some((w) => w.to.node === wire.to.node && w.to.socket === wire.to.socket)) {
    return { key: "graph.refuse.occupied", params: { socket: wire.to.socket } };
  }
  // ⚠ A CYCLE is refused at the gesture too, even though §3.10 would report one
  // later: §17.9 says the graph is a DAG because the pass is, and a drafter who
  // has just drawn the wire is the person who can undo it in one move. The walk
  // is over the wires as they WOULD be, so it answers about the graph the
  // drafter is asking for rather than the one they have.
  if (reaches(graph, wire.to.node, wire.from.node)) {
    return { key: "graph.refuse.loop" };
  }
  return null;
}

/** Can `from` reach `to` by following wires forward? */
function reaches(graph: NodeGraph, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const at = stack.pop() as string;
    if (at === to) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const w of graph.wires) if (w.from.node === at) stack.push(w.to.node);
  }
  return false;
}

/**
 * Nodes in evaluation order, upstream first — or null when there is a cycle.
 *
 * ⚠ A local topological sort rather than §3.10's, and the reason is narrow: the
 * drawing's graph orders ENTITIES and their dependencies, and these nodes have no
 * entities until they have run. The two are the same algorithm on different sets,
 * and §17.1's claim — that no second graph is needed — is about the dependency
 * pass that RE-RUNS this, not about ordering the nodes within one run.
 */
export function evaluationOrder(graph: NodeGraph): NodeInstance[] | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, number>();
  for (const n of graph.nodes) incoming.set(n.id, 0);
  for (const w of graph.wires) {
    if (byId.has(w.to.node)) incoming.set(w.to.node, (incoming.get(w.to.node) ?? 0) + 1);
  }
  const ready = graph.nodes.filter((n) => (incoming.get(n.id) ?? 0) === 0).map((n) => n.id);
  const out: NodeInstance[] = [];
  while (ready.length) {
    const id = ready.shift() as string;
    const n = byId.get(id);
    if (n) out.push(n);
    for (const w of graph.wires) {
      if (w.from.node !== id) continue;
      const left = (incoming.get(w.to.node) ?? 0) - 1;
      incoming.set(w.to.node, left);
      if (left === 0) ready.push(w.to.node);
    }
  }
  return out.length === graph.nodes.length ? out : null;
}
