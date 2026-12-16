import type { BlockDefinition, ParamSchema, ParamValue } from "../scene/block";
import {
  applyFormulas,
  declaredParameters,
  formulaOf,
  formulaRefs,
  graphWithParams,
  isDerived,
  splitParamKey,
  type DeclaredParameter,
} from "../scene/component";
import { cycleText, formulaProblem, formulaText, type FormulaProblem } from "../scene/componentFormula";
import { nodeTypeOf } from "../graph/nodeTypes";
import type { NodeGraph } from "../graph/nodeGraph";
import type { Constraint2D } from "../constraints/types";
import type { SystemDefinition, SystemParameter } from "./systemDefinition";
import { referencePlanesOf } from "./referencePlanes";

/**
 * **A system's parameters as values that DRIVE something** — *Draft — System
 * Definition Spec* §3.1–§3.3, on top of §2's stored record.
 *
 * ⚠⚠ **Before §4 there is exactly one thing in Draft a parameter can drive:
 * the drawing's own node graph (spec.md §17).** §4's reference framework —
 * planes, and dimensions LABELLED with a parameter — is the spec's route from
 * a parameter to geometry, and it is not built. §12's S1 gate (*"a rectangle
 * whose width is a parameter flexes from the panel"*) comes before §4's S2, so
 * the spec itself expects a parameter to drive geometry without the framework;
 * the graph is how Draft already makes geometry from numbers, so it is the
 * consumer here. §4's labelled dimension will be a SECOND consumer beside it,
 * not a replacement.
 *
 * ⚠⚠ **Two fields Draft writes on a parameter row, beside §3.1's own** — both
 * snake_case-safe single words, both opaque to Build, both carried by §2's
 * passthrough reader with no format change:
 *
 * - **`drives`** — the graph input the parameter sets, `nodeId.param`
 *   (`n4.value`), the same key a component parameter IS (`component.ts`). A
 *   parameter that only feeds another's formula has none.
 * - **`value`** — the CURRENT value (§3.3: *"defaults and current values"*),
 *   absent when it is the default. The geometry in the file was made at it,
 *   so a reopened system shows the value its geometry has rather than the
 *   default it does not.
 *
 * ⚠⚠ **The formula machinery is the COMPONENT one, through `asDefinition`.**
 * §3.1's schema is one schema; components were built as its first slices
 * (`COMPPARAM`), and §3.2 says *"Formulas are Draft's existing expression
 * evaluator"*. A second evaluator for systems would be a second answer to the
 * same question — what `Width` is when `Opening` changes — and the two would
 * drift. So a system's parameters are read through a block-definition-shaped
 * view and `applyFormulas`, `formulaProblem`, `cycleText` and `formulaText`
 * answer for both.
 *
 * ⚠ **What the view does NOT carry is §3.1's `scope`**: `DeclaredParameter`
 * types it as `instance` for a component, and nothing the shared functions do
 * reads it. A system's own `scope` is read from its row (`SystemParameter`),
 * never from the view.
 */

/** The field naming the graph input a parameter sets — see the header. */
export const DRIVES_FIELD = "drives";
/** The field holding a parameter's CURRENT value — see the header. */
export const VALUE_FIELD = "value";

/**
 * The record's parameters as a block definition — the shape `component.ts`'s
 * §3.1 functions read. See the header for why.
 *
 * ⚠ An EMPTY name reads as the id. §3.1 makes `name` display-only and
 * required, but a file can carry `""`, and the component fallback would label
 * it `1A (1A)` — the id twice — where the id once says the same.
 */
export function asDefinition(def: SystemDefinition): BlockDefinition {
  const params: Record<string, ParamValue> = {};
  const paramSchema: Record<string, ParamSchema> = {};
  for (const p of def.parameters) {
    params[p.id] = p.default;
    paramSchema[p.id] = {
      name: p.name.trim() || p.id,
      kind: p.kind,
      ...(p.range ? { range: p.range } : {}),
      ...(typeof p.formula === "string" ? { formula: p.formula } : {}),
      ...(typeof p.visible === "boolean" ? { visible: p.visible } : {}),
      ...(Array.isArray(p.choices) && p.choices.length
        ? { choices: p.choices.filter((c) => typeof c === "string") }
        : {}),
    };
  }
  return {
    id: `system:${def.id}`,
    name: def.meta.name,
    basePoint: { x: 0, y: 0 },
    entities: [],
    params,
    explicitParams: true,
    paramSchema,
  };
}

/**
 * Every parameter as the shared prompts read one — its kind, range and label.
 *
 * ⚠ In the record's order: the order an author added them, which is the order
 * the panel and `FLEX`'s listing show them.
 */
export function declaredOf(def: SystemDefinition): DeclaredParameter[] {
  return declaredParameters(asDefinition(def));
}

/** One parameter row by id. */
export function parameterOf(def: SystemDefinition, id: string): SystemParameter | undefined {
  return def.parameters.find((p) => p.id === id);
}

/**
 * A parameter by what a drafter TYPED for it — its id, then its name, ignoring
 * case. `COMPPARAM`'s rule (`componentFormula.ts`'s `byTyped`), so a drafter
 * who has learned one finds the other works the same way.
 */
export function findParameter(def: SystemDefinition, typed: string): SystemParameter | undefined {
  const s = typed.trim().toLowerCase();
  if (!s) return undefined;
  return (
    def.parameters.find((p) => p.id.toLowerCase() === s) ??
    def.parameters.find((p) => p.name.trim().toLowerCase() === s)
  );
}

/** Is this parameter DERIVED — a number carrying a formula? §3.2: *"Shown, exported, not typeable."* */
export function isDerivedParameter(def: SystemDefinition, id: string): boolean {
  return isDerived(asDefinition(def), id);
}

/** The formula as a drafter reads it — names, not ids — or undefined. */
export function shownFormula(def: SystemDefinition, id: string): string | undefined {
  const view = asDefinition(def);
  const stored = formulaOf(view, id);
  return stored === undefined ? undefined : formulaText(view, stored);
}

/** Why a stored formula does not work today, or null — `formulaProblem` on the view. */
export function systemFormulaProblem(def: SystemDefinition, id: string): FormulaProblem | null {
  return formulaProblem(asDefinition(def), id);
}

/** A cycle's ids as names, `Width → Opening → Width`. */
export function systemCycleText(def: SystemDefinition, path: readonly string[]): string {
  return cycleText(asDefinition(def), path);
}

/**
 * Does `v` have the TYPE `p`'s default has? A number must also be finite.
 *
 * ⚠ The default's type is the parameter's type for the same reason
 * `kindOf` gives for a component: §3.1's `kind` is finer than a type and a
 * stored kind that does not fit the default is ignored, not obeyed.
 */
function sameType(p: SystemParameter, v: unknown): v is ParamValue {
  if (typeof p.default === "number") return typeof v === "number" && Number.isFinite(v);
  return typeof v === typeof p.default;
}

/**
 * Every parameter's CURRENT value, by id — `value` where it is stored and fits,
 * the default otherwise. Formulas NOT applied; `resolvedValues` does that.
 *
 * ⚠ A stored `value` of the wrong type (a hand-edited file) reads as the
 * default rather than as nonsense, and is not reported: it is a Draft field,
 * nothing else reads it, and the next flex overwrites it.
 */
export function currentValues(def: SystemDefinition): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const p of def.parameters) {
    const v = p[VALUE_FIELD];
    out[p.id] = sameType(p, v) ? v : p.default;
  }
  return out;
}

/** Every parameter's DEFAULT, by id — the harness's baseline (§6.1). */
export function defaultValues(def: SystemDefinition): Record<string, ParamValue> {
  return Object.fromEntries(def.parameters.map((p) => [p.id, p.default]));
}

/**
 * The values in force: `values` (the current ones unless given) with every
 * derived parameter worked out from the others, in dependency order —
 * `applyFormulas`, so a formula that cannot be worked out holds its default
 * and an answer is conformed to the parameter's kind and range.
 */
export function resolvedValues(
  def: SystemDefinition,
  values: Readonly<Record<string, ParamValue>> = currentValues(def),
): Record<string, ParamValue> {
  return applyFormulas(asDefinition(def), { ...defaultValues(def), ...values });
}

/**
 * The record with these CURRENT values — one new object, the old untouched.
 *
 * ⚠⚠ **Sparse: a value equal to the default is NOT stored**, and a derived
 * parameter never stores one (its value is its formula's). So a system flexed
 * back to its defaults writes exactly the rows it had before it was flexed,
 * and a file nobody flexed carries no `value` at all.
 *
 * ⚠ Ids `values` does not mention keep what they had.
 */
export function withCurrentValues(
  def: SystemDefinition,
  values: Readonly<Record<string, ParamValue>>,
): SystemDefinition {
  const view = asDefinition(def);
  return {
    ...def,
    parameters: def.parameters.map((p) => {
      if (!(p.id in values)) return p;
      const v = values[p.id];
      const { [VALUE_FIELD]: _old, ...rest } = p;
      void _old;
      if (isDerived(view, p.id) || !sameType(p, v) || v === p.default) return rest as SystemParameter;
      return { ...rest, [VALUE_FIELD]: v } as SystemParameter;
    }),
  };
}

/** The graph input a parameter sets, or undefined when it sets none. */
export function drivesOf(p: SystemParameter): string | undefined {
  const d = p[DRIVES_FIELD];
  return typeof d === "string" && d.trim() ? d.trim() : undefined;
}

/**
 * Why a parameter's `drives` does not reach the graph, or null when it does.
 *
 * ⚠⚠ **A broken binding is REPORTED, never guessed at.** A node deleted from
 * the graph (`NODEDELETE`), an id `NODEADD` reused for a node of another type,
 * or a file from elsewhere can each leave a `drives` that names nothing — or
 * names a setting that holds a different kind of value. Writing `true` into a
 * number node, or 900 into a text setting, would author geometry nobody asked
 * for; so the value is not applied, and the panel and `FLEXTEST` say why.
 */
export type BindingProblem =
  | { readonly kind: "malformed"; readonly drives: string }
  | { readonly kind: "noNode"; readonly node: string }
  | { readonly kind: "noSetting"; readonly node: string; readonly setting: string }
  | { readonly kind: "type"; readonly node: string; readonly setting: string };

export function bindingProblem(graph: NodeGraph, p: SystemParameter): BindingProblem | null {
  const drives = drivesOf(p);
  if (drives === undefined) return null;
  const split = splitParamKey(drives);
  if (!split) return { kind: "malformed", drives };
  const node = graph.nodes.find((n) => n.id === split.node);
  if (!node) return { kind: "noNode", node: split.node };
  const settings = { ...(nodeTypeOf(node.type)?.params ?? {}), ...node.params };
  if (!(split.param in settings)) return { kind: "noSetting", node: split.node, setting: split.param };
  if (typeof settings[split.param] !== typeof p.default) {
    return { kind: "type", node: split.node, setting: split.param };
  }
  return null;
}

/**
 * The graph with every bound parameter's value written into the input it
 * drives — what a system's graph is EVALUATED as, and what `FLEX` stores.
 *
 * ⚠⚠ **Applied wherever a system's graph is evaluated** (`graphEdit`, and
 * `Drawing.regenerateGraph`), not only by `FLEX`, so the RECORD is the one
 * source of a driven input's value. A `NODESET` or a graph-text edit that
 * wrote another number there would otherwise draw geometry the panel says the
 * system is not at; this is `effectiveParams`' rule for a component's derived
 * parameter, one level over.
 *
 * ⚠ Returns the SAME graph object when nothing is driven, so a drawing that is
 * not a system — or a system nothing binds — evaluates exactly what it did.
 */
export function drivenGraph(
  graph: NodeGraph,
  def: SystemDefinition | null,
  values?: Readonly<Record<string, ParamValue>>,
): NodeGraph {
  if (!def) return graph;
  const bound = def.parameters.filter((p) => drivesOf(p) !== undefined && !bindingProblem(graph, p));
  if (!bound.length) return graph;
  const resolved = values ?? resolvedValues(def);
  const keyed: Record<string, ParamValue> = {};
  for (const p of bound) {
    const v = resolved[p.id];
    if (v !== undefined) keyed[drivesOf(p)!] = v;
  }
  return graphWithParams(graph, keyed);
}

/**
 * The parameter that drives graph input `key` (`n4.value`) in `graph`, if one
 * does. ⚠ Only a WORKING binding: one `drivenGraph` would not apply does not
 * own the input, and refusing an edit to it would name an owner that never
 * writes it.
 */
export function parameterDriving(
  def: SystemDefinition | null,
  graph: NodeGraph,
  key: string,
): SystemParameter | undefined {
  return def?.parameters.find((p) => drivesOf(p) === key && !bindingProblem(graph, p));
}

/** The derived parameters whose formula names `id` — who would break if it went. */
export function formulaReaders(def: SystemDefinition, id: string): SystemParameter[] {
  const view = asDefinition(def);
  return def.parameters.filter((p) => {
    if (p.id === id || !isDerived(view, p.id)) return false;
    return formulaRefs(formulaOf(view, p.id)!).includes(id);
  });
}

/**
 * Parameters NOTHING reads — §3.2: *"A parameter with no consumer is a
 * Warning, not an error."*
 *
 * ⚠⚠ **A consumer is a working `drives` or another parameter's formula naming
 * it.** Those are the only two readers Draft has before §4. ⚠ §4's labelled
 * dimensions are a third, and a file Build wrote with them is NOT read for
 * them here — the framework's rows are kept, not modelled — so such a file's
 * parameters can be called unconsumed when its dimensions do read them.
 * `FLEXTEST` says so beside the warning rather than leaving it to look final.
 */
export function unconsumedParameters(
  def: SystemDefinition,
  graph: NodeGraph,
  constraints: readonly Constraint2D[] = [],
): SystemParameter[] {
  const view = asDefinition(def);
  const read = new Set<string>();
  for (const p of def.parameters) {
    const f = formulaOf(view, p.id);
    if (f && isDerived(view, p.id)) for (const r of formulaRefs(f)) if (r !== p.id) read.add(r);
  }
  for (const c of constraints) {
    if ("parameterId" in c && c.parameterId) read.add(c.parameterId);
  }
  for (const plane of referencePlanesOf(def)) {
    if (plane.parameterId) read.add(plane.parameterId);
  }
  return def.parameters.filter(
    (p) => !read.has(p.id) && !(drivesOf(p) !== undefined && !bindingProblem(graph, p)),
  );
}
