import { nodeTypeOf } from "../graph/nodeTypes";
import type { NodeGraph } from "../graph/nodeGraph";
import type { BlockDefinition, BlockDefinitionId, ParamSchema, ParamValue } from "./block";
import type { Drawing } from "./drawing";
import type { BlockRefEntity, Entity } from "./entity";
import {
  componentContents,
  declaredParameters,
  effectiveParams,
  formulaOf,
  formulaRefs,
  isDerived,
  splitParamKey,
  type DeclaredParameter,
} from "./component";

/**
 * §17.6 — a component's declared parameters, RE-declared from its graph when
 * the graph is replaced.
 *
 * ⚠⚠ **Until this existed the parameter set was fixed at promotion, and that
 * was a defect rather than a design.** `captureEdit` carried the edited graph
 * out of `BEDIT` and kept the promoted `params` beside it, and
 * `effectiveParams` writes those defaults OVER the graph's own values — so a
 * width changed from 36 to 50 in the block editor went on drawing 36 at every
 * instance, and a `COMPNEW` component (declared `{}`) had no parameters at all
 * and `COMPEDIT` called it an ordinary block. Measured at `captureEdit` both
 * times; the graph held 50 and the door was 36 wide.
 *
 * The rules, each one a thing a drafter would otherwise lose:
 *
 * - **Defaults follow the graph.** The graph is what the drafter just edited,
 *   so it is the newest statement of what a parameter's value is.
 * - **A parameter whose node and param still exist KEEPS its `COMPPARAM`
 *   presentation** — name, shown or hidden, range. Those were set by hand.
 * - **A new parameter arrives under the owner's rule** (numbers shown, the rest
 *   hidden), which is simply the absence of a `paramSchema` entry.
 * - **A parameter whose node is gone is removed**, with its presentation and its
 *   value in every configuration. What happens to INSTANCES holding a value for
 *   it is `withoutRemovedOverrides`, and the caller reports it.
 */

/**
 * Every node parameter of a graph as a declared one, keyed `nodeId.param`, in
 * the order the graph lists its nodes.
 *
 * ⚠ The node TYPE's defaults are included, so a parameter nobody has set yet —
 * a fresh `number` node's `value` — is declared at the value the node computes
 * with. Leaving it out would make the parameter appear only after someone
 * typed the number it already had.
 */
export function graphParameters(graph: NodeGraph): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const n of graph.nodes) {
    const def = nodeTypeOf(n.type);
    for (const [k, v] of Object.entries({ ...(def?.params ?? {}), ...n.params })) {
      out[`${n.id}.${k}`] = v;
    }
  }
  return out;
}

/**
 * Does a key declared against `before` still name the SAME parameter in `after`?
 *
 * ⚠⚠ **The node's TYPE is part of a parameter's identity, not only its id.**
 * `NODEADD` hands out the lowest free `n<k>`, so a drafter who deletes the
 * width's `number` node and adds a `math` node gets the same `n4` back. Matching
 * on the key alone would keep the name "Width", its range and every instance's
 * width value — now applied to a math node's `op`. A different type is a
 * different parameter that happens to reuse a spelling.
 *
 * ⚠ A node whose type this build does not know (§17.8, a graph a newer build
 * wrote) keeps every key it had: nothing here can say which parameters that
 * type has, and discarding a drafter's values on a guess is the worse error.
 */
function survives(key: string, before: NodeGraph | undefined, after: NodeGraph, fresh: Record<string, ParamValue>): boolean {
  const split = splitParamKey(key);
  if (!split) return false;
  const was = before?.nodes.find((n) => n.id === split.node);
  const now = after.nodes.find((n) => n.id === split.node);
  if (!now) return false;
  if (was && was.type !== now.type) return false;
  if (key in fresh) return true;
  return !nodeTypeOf(now.type);
}

/**
 * The definition with its parameters re-declared from `graph`, which it now
 * carries.
 *
 * ⚠⚠ **Kept parameters stay in the order they had, and new ones follow in the
 * graph's order.** `declaredParameters` is read in declared order because a
 * drafter who has learned "width, then height" at `INSERT` must not find them
 * swapped; rebuilding the map from the graph would reorder anything whose node
 * had been re-added.
 */
export function redeclareParameters(def: BlockDefinition, graph: NodeGraph): BlockDefinition {
  const fresh = graphParameters(graph);
  const params: Record<string, ParamValue> = {};
  const survivors = new Set<string>();
  for (const [key, old] of Object.entries(def.params ?? {})) {
    if (!survives(key, def.graph, graph, fresh)) continue;
    survivors.add(key);
    // ⚠⚠ THE GRAPH'S value, not the stored one — the 36 → 50 case. The stored
    // one is kept only for a node type this build cannot enumerate.
    params[key] = key in fresh ? fresh[key] : old;
  }
  /**
   * ⚠⚠ **New node inputs are declared ONLY for a component with no authored
   * list.** One whose author has run `COMPPARAM Add` or `Remove` declares
   * exactly what they listed (`BlockDefinition.explicitParams`): a node added in
   * the block editor is wiring until somebody declares it, and a parameter
   * they removed must not come back on the next `BCLOSE` merely because its
   * node is still there. What is NOT different is everything above: a listed
   * parameter whose node is gone still leaves, and its default still follows
   * the graph.
   */
  if (!def.explicitParams) {
    for (const [key, v] of Object.entries(fresh)) if (!(key in params)) params[key] = v;
  }

  const out: BlockDefinition = { ...def, graph, params };

  // ⚠ Presentation only for what SURVIVED. A kept entry is kept whole: its
  // name, its visibility and its range were each set by hand in `COMPPARAM`.
  const schema: Record<string, ParamSchema> = {};
  for (const [key, entry] of Object.entries(def.paramSchema ?? {})) {
    if (!survivors.has(key)) continue;
    /**
     * ⚠⚠ **A formula naming a parameter that did NOT survive loses the
     * formula** — and only the formula; the name, kind and range stay. Kept,
     * it would name an id `NODEADD` is free to hand out again, and the next
     * node added would silently start driving this parameter. The parameter
     * keeps its default and is typeable again; `parameterChanges` reports it.
     */
    if (entry.formula && formulaRefs(entry.formula).some((r) => !survivors.has(r))) {
      const { formula: _gone, ...rest } = entry;
      if (Object.keys(rest).length) schema[key] = rest;
      continue;
    }
    schema[key] = entry;
  }
  if (Object.keys(schema).length) out.paramSchema = schema;
  else delete out.paramSchema;

  // ⚠ A configuration keeps its NAME even if every value it set is gone: an
  // instance may have it chosen, and a state that vanished would silently
  // change what `effectiveParams` layers for that instance.
  if (def.configurations) {
    out.configurations = def.configurations.map((c) => ({
      name: c.name,
      params: Object.fromEntries(Object.entries(c.params).filter(([k]) => survivors.has(k))),
    }));
  }
  return out;
}

/** Keys present on both sides whose node changed type — the same spelling, a new parameter. */
function replacedKeys(before: BlockDefinition, after: BlockDefinition): Set<string> {
  const out = new Set<string>();
  for (const key of Object.keys(before.params ?? {})) {
    if (!(key in (after.params ?? {}))) continue;
    const node = splitParamKey(key)?.node;
    const was = before.graph?.nodes.find((n) => n.id === node);
    const now = after.graph?.nodes.find((n) => n.id === node);
    if (was && now && was.type !== now.type) out.add(key);
  }
  return out;
}

/** What a re-declaration changed, for the drafter to be told. */
export interface ParameterChanges {
  /** Parameters that did not exist before, as they are declared now. */
  readonly added: readonly DeclaredParameter[];
  /** Parameters that no longer exist, as they were declared — so labelled by the name the drafter knew. */
  readonly removed: readonly DeclaredParameter[];
  /**
   * Kept parameters whose NEW default is outside the range `COMPPARAM` gave
   * them. The default follows the graph and the range is kept, so both stand
   * and the drafter is told — see `commitBlockEdit`.
   */
  readonly defaultOutsideRange: readonly DeclaredParameter[];
  /** Configurations that lost a value because its parameter was removed. */
  readonly configurations: readonly string[];
  /**
   * Node inputs that are NEW in the graph and were not declared, because the
   * component's list is authored — keys, in graph order. Empty for a component
   * with no authored list, which declares every one of them.
   *
   * ⚠ Only NEW ones. An input the author removed with `COMPPARAM Remove` is
   * still in the graph, and naming it again on every `BCLOSE` would be a
   * reminder of a decision rather than news.
   */
  readonly undeclared: readonly string[];
  /**
   * Kept parameters that LOST their formula because it named one that was
   * removed — as they are declared now. See `redeclareParameters`.
   */
  readonly formulasCleared: readonly DeclaredParameter[];
}

export function parameterChanges(before: BlockDefinition, after: BlockDefinition): ParameterChanges {
  const replaced = replacedKeys(before, after);
  const was = declaredParameters(before);
  const now = declaredParameters(after);
  const removedIds = new Set(
    was.filter((p) => !(p.id in (after.params ?? {})) || replaced.has(p.id)).map((p) => p.id),
  );
  return {
    added: now.filter((p) => !(p.id in (before.params ?? {})) || replaced.has(p.id)),
    removed: was.filter((p) => removedIds.has(p.id)),
    defaultOutsideRange: now.filter((p) => {
      // ⚠ Not a DERIVED one: its stored default is only the fallback, and its
      // value is the formula's answer, which is conformed to the range.
      if (!p.range || typeof p.default !== "number" || isDerived(after, p.id)) return false;
      const { min, max } = p.range;
      return (min !== undefined && p.default < min) || (max !== undefined && p.default > max);
    }),
    configurations: (before.configurations ?? [])
      .filter((c) => Object.keys(c.params).some((k) => removedIds.has(k)))
      .map((c) => c.name),
    undeclared: after.explicitParams && after.graph ? newInputs(before.graph, after.graph, after) : [],
    formulasCleared: now.filter(
      (p) => !removedIds.has(p.id) && formulaOf(before, p.id) !== undefined && formulaOf(after, p.id) === undefined,
    ),
  };
}

/**
 * Node inputs in `after` that `before` did not have — by key, or by a node
 * that changed TYPE under the same id (`survives`' rule) — and that the
 * definition does not declare.
 */
function newInputs(before: NodeGraph | undefined, after: NodeGraph, def: BlockDefinition): string[] {
  const was = before ? graphParameters(before) : {};
  return Object.keys(graphParameters(after)).filter((key) => {
    if (key in (def.params ?? {})) return false;
    if (!(key in was)) return true;
    const node = splitParamKey(key)?.node;
    const a = before?.nodes.find((n) => n.id === node);
    const b = after.nodes.find((n) => n.id === node);
    return !!a && !!b && a.type !== b.type;
  });
}

/**
 * A reference with its values for REMOVED parameters taken out, or null when it
 * held none.
 *
 * ⚠⚠ **Dropped, not kept inert, and the reason is `NODEADD`'s id reuse.**
 * `effectiveParams` already ignores a key the definition does not declare, so
 * keeping the value would change nothing on screen today — and then the next
 * node added in the block editor takes the freed `n4`, the key is declared
 * again, and a width from last month is applied to a parameter the drafter has
 * never seen. A value for a parameter that no longer exists has nothing left to
 * mean. It goes in the SAME undoable step as the redefinition, so Ctrl+Z after
 * `BCLOSE` brings it back with the parameter, and `BCLOSE` says how many
 * placed components lost one.
 *
 * ⚠ Only keys the definition DECLARED before. A key it never declared came from
 * somewhere else — a newer build, §17.8 — and is not this edit's to remove.
 */
export function withoutRemovedOverrides(
  ref: BlockRefEntity,
  removed: ReadonlySet<string>,
): BlockRefEntity | null {
  if (!ref.params) return null;
  const left = Object.entries(ref.params).filter(([k]) => !removed.has(k));
  if (left.length === Object.keys(ref.params).length) return null;
  const next: BlockRefEntity = { ...ref, params: Object.fromEntries(left) };
  if (!left.length) delete next.params;
  return next;
}

const has = (o: Readonly<Record<string, ParamValue>>, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, k);

/**
 * A block edit's placed components, reconciled on write-back with what the HOST
 * did to the same references while the tab was open.
 *
 * ⚠⚠ **A second tab resurrected a removed parameter's value, and this is why.**
 * A tab open on a definition that PLACES a component — a wall block containing
 * the door — holds its own lifted copy of that door. Closing the door's tab
 * removes a parameter and drops every placed door's value for it, the wall's
 * included (`withoutRemovedOverrides`); but the wall's TAB still held the old
 * copy, and closing it wrote that copy back. Measured: the wall's door had
 * `{"n8.value": 18}` again, for a parameter that no longer existed — inert
 * until `NODEADD` hands out `n8` again, and then silently driving the new node.
 *
 * Two rules, per value:
 *
 * - **A value this tab never touched follows the host.** "Untouched" is
 *   against what the tab LIFTED (`lifted`); unchanged here means the host's
 *   copy (`current`) is the newer word, including its word that the value is
 *   gone. Three-way rather than "drop what is not declared", because a
 *   parameter can be removed and then declared again under the same key
 *   (`NODEADD` reuses a freed id) — the declared set would then say keep, and
 *   the value would still be last month's.
 * - **A value for no parameter is not written back** unless the host's copy of
 *   that reference still carries it. A value typed into this tab before another
 *   tab removed its parameter has nothing left to mean; the host exception is
 *   `withoutRemovedOverrides`' rule that a key the definition never declared (a
 *   newer build's, §17.8) is not an edit's to remove.
 *
 * ⚠ Only references to a COMPONENT (a definition with a graph) — a plain block
 * has no parameters to remove.
 */
export function reconcilePlacedValues(
  edited: readonly Entity[],
  lifted: readonly Entity[],
  current: readonly Entity[],
  definition: (id: BlockDefinitionId) => BlockDefinition | undefined,
): Entity[] {
  const liftedById = new Map(lifted.map((e) => [e.id, e]));
  const currentById = new Map(current.map((e) => [e.id, e]));
  const paramsOf = (e: Entity | undefined): Readonly<Record<string, ParamValue>> | undefined =>
    e?.type === "blockref" ? (e.params ?? {}) : undefined;
  return edited.map((e) => {
    if (e.type !== "blockref") return e;
    const def = definition(e.definitionId);
    if (!def?.graph) return e;
    const mine = e.params ?? {};
    const base = paramsOf(liftedById.get(e.id)) ?? {};
    const host = paramsOf(currentById.get(e.id));
    const declared = def.params ?? {};
    const out: Record<string, ParamValue> = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(base), ...Object.keys(host ?? {})])) {
      const touched = has(mine, k) !== has(base, k) || mine[k] !== base[k];
      const from = touched || !host ? mine : host;
      if (!has(from, k)) continue;
      if (!has(declared, k) && !(host && has(host, k))) continue;
      out[k] = from[k];
    }
    // ⚠ No "unchanged, return the same object" shortcut: one was written and a
    // mutant returning a copy instead killed nothing — `captureEdit` copies
    // every entity anyway, so it could not change an outcome.
    const next: BlockRefEntity = { ...e, params: out };
    if (!Object.keys(out).length) delete next.params;
    return next;
  });
}

/**
 * Every placed reference to `defId`, in EVERY space, that holds a value for a
 * removed parameter — before and after the value is taken out.
 *
 * ⚠⚠ **Every space, not `all()`.** `all()` is the ACTIVE space, and a drafter
 * who ran `BEDIT` from a sheet would otherwise have the model's doors keep a
 * stale value while being told they lost it — or the reverse.
 */
export function instancesLosing(
  host: Drawing,
  defId: BlockDefinitionId,
  removed: ReadonlySet<string>,
): { before: Entity[]; after: Entity[] } {
  const before: Entity[] = [];
  const after: Entity[] = [];
  const spaces = [host.modelSpace(), ...host.layouts().map((l) => l.space)];
  for (const space of spaces) {
    for (const e of space.all()) {
      if (e.type !== "blockref" || e.definitionId !== defId) continue;
      const next = withoutRemovedOverrides(e, removed);
      if (!next) continue;
      before.push({ ...e });
      after.push(next);
    }
  }
  return { before, after };
}

/**
 * The same, one level down: OTHER definitions that place this component
 * inside themselves. A door inside a wall-assembly block is still a door a
 * drafter set a width on.
 */
export function definitionsLosing(
  host: Drawing,
  defId: BlockDefinitionId,
  removed: ReadonlySet<string>,
): { before: BlockDefinition[]; after: BlockDefinition[]; count: number } {
  const before: BlockDefinition[] = [];
  const after: BlockDefinition[] = [];
  let count = 0;
  for (const b of host.blocks()) {
    if (b.id === defId) continue;
    let changed = false;
    const entities = b.entities.map((e) => {
      if (e.type !== "blockref" || e.definitionId !== defId) return e;
      const next = withoutRemovedOverrides(e as BlockRefEntity, removed);
      if (!next) return e;
      changed = true;
      count++;
      return next;
    });
    if (!changed) continue;
    before.push({ ...b });
    after.push({ ...b, entities });
  }
  return { before, after, count };
}

/** The graph with one node input, `nodeId.param`, set to `value`. */
export function withNodeValue(graph: NodeGraph, id: string, value: ParamValue): NodeGraph {
  const split = splitParamKey(id);
  if (!split) return graph;
  return {
    nodes: graph.nodes.map((n) =>
      n.id === split.node ? { ...n, params: { ...n.params, [split.param]: value } } : n,
    ),
    wires: graph.wires,
  };
}

/**
 * `COMPPARAM Add` — the definition with one node input DECLARED as a
 * parameter, at `value`, with the presentation in `entry`. The list becomes
 * authored (`explicitParams`) if it was not.
 *
 * ⚠⚠ **The default is written into the GRAPH as well as `params`, and that is
 * what keeps it.** `BCLOSE` re-declares every default from the graph's own
 * value (the 36 → 50 fix), so a default stored only in `params` would last
 * exactly until the block editor was next closed, and then snap back to
 * whatever the node held. One value in both places means the rule that
 * already exists goes on being true.
 *
 * ⚠ The new parameter goes LAST in declared order — after every one a drafter
 * has already learned to answer at `INSERT`.
 *
 * ⚠ The definition's stored `entities` are what the graph makes at its
 * DEFAULTS (`BlockDefinition.graph`), so a default that moved re-makes them.
 */
export function declareParameter(
  def: BlockDefinition,
  id: string,
  value: ParamValue,
  entry: ParamSchema,
): BlockDefinition {
  const graph = def.graph ? withNodeValue(def.graph, id, value) : undefined;
  const moved = def.graph ? graphParameters(def.graph)[id] !== value : false;
  const schema: Record<string, ParamSchema> = { ...(def.paramSchema ?? {}) };
  if (Object.keys(entry).length) schema[id] = entry;
  else delete schema[id];
  const out: BlockDefinition = {
    ...def,
    ...(graph ? { graph } : {}),
    params: { ...(def.params ?? {}), [id]: value },
    explicitParams: true,
  };
  if (Object.keys(schema).length) out.paramSchema = schema;
  else delete out.paramSchema;
  if (moved) out.entities = componentContents(out, {}).map((e) => ({ ...e }));
  return out;
}

/**
 * `COMPPARAM Remove` — the definition without one parameter: out of
 * `params`, `paramSchema` and every configuration (the configuration keeps
 * its name, `redeclareParameters`' rule). The list becomes authored, so the
 * next `BCLOSE` does not declare it again merely because its node is there.
 *
 * ⚠⚠ **The declared DEFAULT is written into the graph**, so every instance
 * that never overrode the parameter draws exactly as before. Removing a
 * parameter says "this is wiring, not a thing to turn", not "go back to what
 * the node held": `effectiveParams` wrote the default over the node, and a
 * file saved before `BCLOSE` re-declared could hold a node at 50 under a
 * default of 36 — letting the node's value show through would move every door
 * in the drawing. What instances with their OWN value lose is the caller's to
 * apply — `instancesLosing` and `definitionsLosing`, as `BCLOSE` does.
 */
export function undeclareParameter(def: BlockDefinition, id: string): BlockDefinition {
  const params = Object.fromEntries(Object.entries(def.params ?? {}).filter(([k]) => k !== id));
  /**
   * ⚠ For a DERIVED parameter, the value its formula gives at the defaults —
   * which is what every instance that never overrode an input draws. Its
   * stored default is only the formula's fallback.
   */
  const kept = def.params && id in def.params ? effectiveParams(def, {})[id] : undefined;
  const out: BlockDefinition = { ...def, params, explicitParams: true };
  if (def.graph && kept !== undefined && graphParameters(def.graph)[id] !== kept) {
    out.graph = withNodeValue(def.graph, id, kept);
  }
  const schema = Object.fromEntries(Object.entries(def.paramSchema ?? {}).filter(([k]) => k !== id));
  if (Object.keys(schema).length) out.paramSchema = schema;
  else delete out.paramSchema;
  if (def.configurations) {
    out.configurations = def.configurations.map((c) => ({
      name: c.name,
      params: Object.fromEntries(Object.entries(c.params).filter(([k]) => k !== id)),
    }));
  }
  return out;
}
