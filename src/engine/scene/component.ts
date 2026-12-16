import { evaluateGraph } from "../graph/evaluate";
import { evaluateExpression, parseExpression, type ParsedExpression } from "../units/formula";
import type { NodeGraph, NodeInstance } from "../graph/nodeGraph";
import {
  PARAM_KINDS,
  type BlockDefinition,
  type BlockRefEntityFields,
  type ParamKind,
  type ParamSchema,
  type ParamValue,
} from "./block";
import { t } from "../../i18n/t";
import type { Entity } from "./entity";
import { constraintParamId, isDimensionalConstraint, solveComponentConstraints } from "./componentConstraints";

/**
 * §17.6's COMPONENT — a block definition whose contents a graph makes.
 *
 * > *"A graph may be promoted to a block definition (§7.4), and instanced… a
 * > component reference carries those plus its parameter values, and regenerates
 * > its contents from the definition's graph when they change."*
 *
 * ⚠⚠ **It reuses the block table WHOLESALE**, which is §17.6's own word: nesting,
 * the cycle refusal `setBlock` already performs, `EXPLODE`, `PURGE`, the
 * `block:<id>` dependency node. Nothing here is a second block system. The only
 * thing a component does differently is *where its entities come from*, and that
 * is this file, called from the one walk (`flattenBlockRef`) that rendering,
 * bounds, hit-testing, crossing selection, snapping and plotting all share.
 *
 * ⚠ **Per-instance parameters are the difference from an ordinary block**, and
 * they are applied by NAME onto the graph's node parameters. A declared parameter
 * is `nodeId.paramName`; an instance's value for it replaces that node's
 * parameter before the graph runs. Nothing else about evaluation changes, which
 * is why a component cannot do anything a drawing's own graph cannot.
 */

/** Split `n1.count` into its node and parameter. Null if it is not that shape. */
export function splitParamKey(key: string): { node: string; param: string } | null {
  const dot = key.indexOf(".");
  if (dot <= 0 || dot === key.length - 1) return null;
  return { node: key.slice(0, dot), param: key.slice(dot + 1) };
}

/**
 * The parameter values in force for one instance: the declared defaults with the
 * instance's overrides on top.
 *
 * ⚠ Sparse overrides, so a definition that changes a default moves every
 * instance that never overrode it — see `BlockRefEntityFields.params`.
 */
export function effectiveParams(def: BlockDefinition, ref: RefParams): Readonly<Record<string, ParamValue>> {
  const declared = def.params ?? {};
  const out: Record<string, ParamValue> = { ...declared };
  /**
   * ⚠⚠ THREE layers, in this order: the definition's declared defaults, then
   * the chosen CONFIGURATION, then this instance's own overrides.
   *
   * A configuration under the overrides rather than over them is the whole
   * question, and the answer is what a drafter would predict: picking "Large"
   * and then dragging a handle leaves the handle's value in force. The other
   * order would make a configuration a lock rather than a starting point, and
   * the way out of it would be to unpick something they never picked.
   */
  const chosen = def.configurations?.find((c) => c.name === ref.state);
  for (const [k, v] of Object.entries<ParamValue>({ ...chosen?.params, ...ref.params })) {
    // ⚠ Only what the definition DECLARES. A key from a newer build is kept in
    // the reference (§17.8's rule, one level up) and simply does not act here.
    if (k in declared) out[k] = v;
  }
  /**
   * ⚠⚠ And then every §3.1 FORMULA, over all three layers — so an instance's
   * own value for a derived parameter, or a configuration's, is not used.
   * `.amsys` §3.2: *"A formula-driven parameter is derived. Shown, exported,
   * not typeable."* Every surface that could set one refuses to ask for it;
   * this is what makes a value that arrived anyway (an older file, a
   * configuration saved before the formula) mean nothing rather than
   * something.
   */
  return applyFormulas(def, out);
}

/* ── .amsys §3.1's formula — evaluated here, authored in componentFormula ─ */

const PARSED = new Map<string, ParsedExpression | null>();

/**
 * A stored formula, parsed — once per distinct text, because this runs on
 * every read of every instance (rendering reads `effectiveParams`).
 *
 * ⚠ Keyed by the TEXT, not the definition, so an undo that restores an older
 * definition object costs nothing, and bounded so a session that types a
 * thousand formulas does not keep a thousand trees.
 */
export function parsedFormula(text: string): ParsedExpression | null {
  let p = PARSED.get(text);
  if (p === undefined) {
    if (PARSED.size >= 512) PARSED.clear();
    p = parseExpression(text);
    PARSED.set(text, p);
  }
  return p;
}

/** A parameter's stored formula, or undefined when it has none. */
export function formulaOf(def: BlockDefinition, id: string): string | undefined {
  const f = def.paramSchema?.[id]?.formula;
  return typeof f === "string" && f.trim() ? f : undefined;
}

/**
 * Is this parameter DERIVED — declared, a number, and carrying a formula?
 *
 * ⚠ A formula on a Yes/No or text (a hand-edited file; `COMPPARAM` does not
 * offer one) is ignored rather than obeyed: arithmetic has no Yes/No answer.
 * It is kept through a save, like an unknown `kind`.
 */
export function isDerived(def: BlockDefinition, id: string): boolean {
  return typeof def.params?.[id] === "number" && formulaOf(def, id) !== undefined;
}

/** The ids a stored formula NAMES, in the order written, each once. Empty if it does not parse. */
export function formulaRefs(text: string): string[] {
  const p = parsedFormula(text);
  return p ? [...new Set(p.names.map((n) => n.text))] : [];
}

/**
 * A path from `start` back to itself along `edges`, or null — the cycle as
 * `.amsys` §3.2 wants it reported: *"naming the cycle, not merely refused"*.
 *
 * ⚠⚠ `[a, b, a]`, first and last the same, in the order the formulas READ:
 * `a`'s formula names `b`, and `b`'s names `a`. A self-reference is `[a, a]`.
 *
 * ⚠ Not `DependencyGraph.invalidate`'s `cycle`, which is the set of nodes
 * where a walk re-entered — enough to refuse, not enough to NAME. This keeps
 * the path on the stack, so the answer is the loop itself. Depth is bounded by
 * the number of parameters one definition declares.
 */
export function cycleThrough(start: string, edges: (id: string) => readonly string[]): string[] | null {
  const path: string[] = [start];
  const seen = new Set<string>();
  const walk = (id: string): boolean => {
    for (const next of edges(id)) {
      if (next === start) {
        path.push(next);
        return true;
      }
      if (seen.has(next)) continue;
      seen.add(next);
      path.push(next);
      if (walk(next)) return true;
      path.pop();
    }
    return false;
  };
  return walk(start) ? path : null;
}

/**
 * `values` with every derived parameter computed from the others, in
 * DEPENDENCY order — a formula reading another formula's parameter sees it
 * settled.
 *
 * ⚠⚠ **Never a guess.** A formula that cannot be evaluated — a name that is
 * no longer declared, one that is not a number, a cycle, a division by zero —
 * leaves its parameter at its DECLARED default, which is what the definition's
 * stored geometry was made with. `COMPPARAM` lists it and says why; nothing
 * here throws or draws nothing.
 *
 * ⚠ A parameter ON a cycle falls back, and so does every one on it — not
 * whichever the walk happened to reach first, which would make the answer
 * depend on declared order.
 *
 * ⚠ The answer is CONFORMED like a gesture's (`conformNumber`): rounded for
 * an `integer`, and held inside the parameter's range. A formula cannot be
 * re-asked, and the range is the author's statement of what the geometry can
 * take.
 *
 * Units need nothing here: a `length` is stored in drawing units and an
 * `angle` in degrees, so a formula's names already read in those, and its bare
 * numbers mean the same.
 */
export function applyFormulas(
  def: BlockDefinition,
  values: Readonly<Record<string, ParamValue>>,
): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = { ...values };
  const derived = Object.keys(def.params ?? {}).filter((id) => isDerived(def, id));
  if (!derived.length) return out;
  const isOne = new Set(derived);
  const decl = new Map(declaredParameters(def).map((p) => [p.id, p]));
  const edges = (id: string): string[] => (isOne.has(id) ? formulaRefs(formulaOf(def, id)!) : []);
  const looped = new Set(derived.filter((id) => cycleThrough(id, edges)));
  const done = new Map<string, number>();
  const valueOf = (id: string): number | undefined => {
    const p = decl.get(id);
    if (!p || !isNumericKind(p.kind)) return undefined;
    if (!isOne.has(id)) {
      const v = values[id];
      return typeof v === "number" ? v : undefined;
    }
    const known = done.get(id);
    if (known !== undefined) return known;
    const parsed = looped.has(id) ? null : parsedFormula(formulaOf(def, id)!);
    const v = parsed ? evaluateExpression(parsed, valueOf) : null;
    const result = v === null ? (p.default as number) : conformNumber(p, v);
    done.set(id, result);
    return result;
  };
  for (const id of derived) out[id] = valueOf(id)!;
  return out;
}

/**
 * One declared parameter as a WHOLE `.amsys` §3.1 record — the stored parts and
 * the derived ones, resolved in the one place that knows the default rule.
 *
 * ⚠⚠ **Every surface that shows a parameter reads THIS**, and that is the
 * point of it existing: `INSERT`, `COMPEDIT`, `COMPPARAM`, the Properties
 * palette and the grips. The owner's rule — *number values exposed by default* —
 * written at five sites would be five chances for one of them to show a hidden
 * `pick.ids` to a drafter placing a door.
 */
export interface DeclaredParameter {
  /** §3.1 `id`: the declared key, `nodeId.paramName`. What everything references. */
  readonly id: string;
  /** §3.1 `name`, when an author gave one. Absent means `paramLabel` derives one. */
  readonly name?: string;
  /**
   * §3.1 `kind`: the AUTHOR's, when `COMPPARAM` stored one that fits the
   * default, and otherwise the default's type — §3.1's own words for the
   * three a node parameter can hold.
   *
   * ⚠ Nothing finer than the type is ever DERIVED: a graph does not say what a
   * number MEANS, which is `componentGrips`' whole difficulty, and a `length`
   * nobody declared would be a guess dressed as data. `length`, `angle` and
   * `integer` exist only because somebody said so — see `kindOf`.
   */
  readonly kind: ParamKind;
  /** §3.1 `scope`. Always `instance`: a reference is what carries a value. */
  readonly scope: "instance";
  /** §3.1 `default`. */
  readonly default: ParamValue;
  /** §3.1 `range`, numbers only, and only when it is a range at all. */
  readonly range?: { readonly min?: number; readonly max?: number };
  /** §3.1 `visible`, with the default rule already applied. */
  readonly visible: boolean;
  /** What the parameter drives, for the derived label — see `paramLabel`. */
  readonly drives: string;
  /** The node it lives on, for the derived label. */
  readonly node: string;
  /** Enumerated option list when `kind === "choice"`. */
  readonly choices?: readonly string[];
}

/**
 * Every declared parameter of a definition, in DECLARED order.
 *
 * ⚠ Declared order, not sorted: it is the order `NODEPROMOTE` walked the graph
 * in, which is the order the prompts have always come in, and a drafter who
 * has learned "width, then height" must not find them swapped.
 */
export function declaredParameters(def: BlockDefinition): DeclaredParameter[] {
  const out: DeclaredParameter[] = [];
  for (const [id, value] of Object.entries(def.params ?? {})) {
    const schema = def.paramSchema?.[id];
    const kind = kindOf(value, schema?.kind);
    const split = splitParamKey(id);
    const node = split?.node ?? id;
    const name = schema?.name?.trim();
    out.push({
      id,
      ...(name ? { name } : {}),
      kind,
      scope: "instance",
      default: value,
      ...(isNumericKind(kind) ? rangeOf(schema) : {}),
      // ⚠⚠ THE OWNER'S RULE, and the only place it is written. A length, an
      // angle and an integer are numbers, so each is shown like one.
      visible: schema?.visible ?? isNumericKind(kind),
      drives: drivesOf(def, node, split?.param ?? id),
      node,
      ...(Array.isArray(schema?.choices) && schema.choices.length
        ? { choices: schema.choices.filter((c) => typeof c === "string") }
        : {}),
    });
  }
  return out;
}

/** Is this kind a NUMBER — shown by default, ranged, dragged by a grip? */
export function isNumericKind(kind: ParamKind): boolean {
  return (
    kind === "number" ||
    kind === "length" ||
    kind === "angle" ||
    kind === "integer" ||
    kind === "area" ||
    kind === "volume"
  );
}

/** Is this kind a STRING-valued parameter kind? */
export function isStringKind(kind: ParamKind): boolean {
  return kind === "text" || kind === "material" || kind === "choice" || kind === "system-reference";
}

/**
 * The kind a parameter HAS: the stored one when it fits the default, the
 * default's own type otherwise.
 *
 * ⚠⚠ **A stored kind that does not fit is IGNORED, not obeyed and not
 * refused.** `length` on a Yes/No would ask a switch for feet and inches; a
 * kind this build has never heard of from a newer one has
 * nothing here to mean. Either way the default's type is still true, so the
 * parameter behaves as it did before anyone wrote a kind — and the stored
 * string is kept, so the build that wrote it gets it back.
 */
export function kindOf(value: ParamValue, stored: string | undefined): ParamKind {
  const typed: ParamKind =
    typeof value === "number" ? "number" : typeof value === "boolean" ? "yes/no" : "text";
  if (!stored) return typed;
  const known = (PARAM_KINDS as readonly string[]).includes(stored) ? (stored as ParamKind) : null;
  if (!known) return typed;
  if (typed === "number") return isNumericKind(known) ? known : typed;
  if (typed === "text") return isStringKind(known) ? known : typed;
  return typed;
}

/** Only the parameters a drafter is shown. */
export function exposedParameters(def: BlockDefinition): DeclaredParameter[] {
  return declaredParameters(def).filter((p) => p.visible);
}

/**
 * A stored range, if it is one.
 *
 * ⚠ An INVERTED range — min above max, from a hand-edited or damaged file — is
 * dropped rather than obeyed. Clamping into it has no answer: every value is
 * both too small and too large, and whichever end won would be an accident of
 * the order the two comparisons were written in. `COMPPARAM` cannot make one.
 */
function rangeOf(schema: ParamSchema | undefined): { range?: { min?: number; max?: number } } {
  const r = schema?.range;
  if (!r) return {};
  const min = Number.isFinite(r.min) ? r.min : undefined;
  const max = Number.isFinite(r.max) ? r.max : undefined;
  if (min === undefined && max === undefined) return {};
  if (min !== undefined && max !== undefined && min > max) return {};
  return {
    range: { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) },
  };
}

/**
 * What a parameter DRIVES, in the graph's own words.
 *
 * ⚠⚠ **This is the fallback name, and why it is better than the key.** `n4.value`
 * says which box in the editor holds the number and nothing about what it does;
 * almost every component parameter is a `number` node's `value`, so the part
 * after the dot is the same word on every row. What differs is where the WIRE
 * goes — `width`, `radius`, `count` — and that is the word a drafter would have
 * used. A parameter that is not a `number` node's value is named by its own
 * parameter name (`count` on an `array`), which already says what it is.
 */
function drivesOf(def: BlockDefinition, node: string, param: string): string {
  if (def.constraints?.length) {
    const fullKey = param && node !== param ? `${node}.${param}` : node;
    const dc = def.constraints.find((c) => isDimensionalConstraint(c) && constraintParamId(c) === fullKey);
    if (dc) return dc.kind;
  }
  const n = def.graph?.nodes.find((x) => x.id === node);
  if (n?.type !== "number" || param !== "value") return param;
  const sockets = [
    ...new Set(
      (def.graph?.wires ?? []).filter((w) => w.from.node === node).map((w) => w.to.socket),
    ),
  ];
  return sockets.length ? sockets.join(", ") : param;
}

/**
 * What a drafter reads for a parameter: its author's name, or a derived one.
 *
 * ⚠ The derived label keeps the NODE ID beside the word — `width (n4)` — for
 * two reasons: two parameters can drive sockets with the same name (a point's
 * `x` twice), and the id is what finds the box in the node editor. The raw key
 * says the id and nothing else; this says the id and what it is for.
 */
export function paramLabel(p: DeclaredParameter): string {
  return p.name ?? t("component.param.unnamed", { drives: p.drives, node: p.node });
}

/**
 * Why a value will not do for a parameter — not whole for an `integer`, or
 * outside its range — or null when it will.
 *
 * ⚠ `show` formats the limits the way the parameter is TYPED, so a length's
 * range reads `3'-0"` in a feet-and-inches drawing rather than `36`, a number
 * the drafter was never shown. The engine holds no unit settings; the command
 * passes the formatter, and the default is the bare number.
 */
export function rangeProblem(
  p: DeclaredParameter,
  v: number,
  show: (v: number) => string | number = (x) => x,
): string | null {
  const name = paramLabel(p);
  if (p.kind === "integer" && !Number.isInteger(v)) return t("component.validate.whole", { name });
  const lo = p.range?.min;
  const hi = p.range?.max;
  if (lo !== undefined && hi !== undefined && (v < lo || v > hi)) {
    return t("component.validate.between", { name, min: show(lo), max: show(hi) });
  }
  if (lo !== undefined && v < lo) return t("component.validate.atLeast", { name, min: show(lo) });
  if (hi !== undefined && v > hi) return t("component.validate.atMost", { name, max: show(hi) });
  return null;
}

/**
 * A number brought to what a parameter accepts — whole for an `integer`, and
 * inside its range — for what cannot be re-asked: a grip, and a formula's
 * answer. A prompt and the Properties palette REFUSE instead (`rangeProblem`)
 * — the palette clamped silently until the 0.6.4 drive test (D4), on the
 * argument that it "cannot say why", which was never true of a box that can
 * be typed into again.
 *
 * ⚠ Rounded and then clamped, and a limit that is not itself whole is
 * stepped INWARD: an integer ranged 0.5 to 3.5 lands on 1 or 3, never on the
 * 0.5 the clamp alone would give it.
 */
export function conformNumber(p: DeclaredParameter, v: number): number {
  if (p.kind !== "integer") return clampToRange(p, v);
  const out = clampToRange(p, Math.round(v));
  if (Number.isInteger(out)) return out;
  return out === p.range?.max ? Math.floor(out) : Math.ceil(out);
}

/** A value brought inside a parameter's range — for a gesture, which cannot be re-asked. */
export function clampToRange(p: DeclaredParameter, v: number): number {
  let out = v;
  if (p.range?.max !== undefined) out = Math.min(out, p.range.max);
  if (p.range?.min !== undefined) out = Math.max(out, p.range.min);
  return out;
}

/** What this module needs of a reference: its overrides and its state. */
export type RefParams = {
  readonly params?: BlockRefEntityFields["params"];
  readonly state?: string;
};

/** The graph with one instance's parameter values written into its nodes. */
export function graphWithParams(
  graph: NodeGraph,
  params: Readonly<Record<string, ParamValue>>,
): NodeGraph {
  const byNode = new Map<string, Record<string, ParamValue>>();
  for (const [key, v] of Object.entries(params)) {
    const split = splitParamKey(key);
    if (!split) continue;
    const bag = byNode.get(split.node) ?? {};
    bag[split.param] = v;
    byNode.set(split.node, bag);
  }
  if (!byNode.size) return graph;
  const nodes: NodeInstance[] = graph.nodes.map((n) => {
    const over = byNode.get(n.id);
    return over ? { ...n, params: { ...n.params, ...over } } : n;
  });
  return { nodes, wires: graph.wires };
}

/**
 * What one reference DRAWS, in the definition's own coordinates.
 *
 * An ordinary block returns its stored entities untouched — the field does not
 * exist for it and this costs one property read. A component returns what its
 * graph makes at this reference's values, WITH whatever was drawn by hand in
 * its block editor — `withHandDrawn`.
 *
 * ⚠⚠ **A refused graph falls back to the definition's stored entities rather
 * than drawing NOTHING.** Those are what the graph made at its defaults, so a
 * component whose graph a newer build wrote — an unknown node type, §17.8's very
 * case — still appears, at its defaults, instead of vanishing from the drawing.
 * A missing definition already draws nothing and says so by being absent; a
 * present one that silently emptied would look like the drafter had erased it.
 */
export function componentContents(
  def: BlockDefinition,
  ref: RefParams,
): readonly Entity[] {
  if (!def.graph && !def.constraints?.length) return def.entities;
  const eff = effectiveParams(def, ref);
  let base: readonly Entity[] = def.entities;
  if (def.graph) {
    const result = evaluateGraph(graphWithParams(def.graph, eff), {
      nextId: idsFor(def.id),
      // ⚠ The definition's entities are in its own table and carry their own
      // layers; a component's regenerated ones take the layer of whatever the
      // promotion put there, which `NODEPROMOTE` records on the definition.
      layerId: def.entities[0]?.layerId ?? "0",
    });
    /**
     * ⚠⚠ **A graph that computed geometry and committed NONE falls back to the
     * stored entities, exactly as a refusal does** (§17.3).
     *
     * That state means one thing: the definition's graph has no `draw` node
     * reached by its curves — either because it was authored before §17.3's sink
     * existed, or because the node was deleted. Returning the empty result would
     * make the component VANISH from every drawing that references it, silently,
     * on the first edit after loading. A definition is not something a drafter is
     * looking at while they change something else, so there is nobody to notice.
     *
     * ⚠ An intentionally empty graph is NOT this case and is not caught by it: a
     * gate that empties its points makes the curve node produce nothing, so
     * nothing was computed and `undrawn` is zero. The fallback fires only when
     * geometry existed and had nowhere to go.
     */
    base = result.refusal || result.undrawn > 0 ? def.entities : withHandDrawn(def.entities, result.entities);
  }
  if (def.constraints?.length) {
    return solveComponentConstraints(base, def.constraints, eff);
  }
  return base;
}

/**
 * Was this stored entity made by the definition's GRAPH — §17.3's `node:`
 * stamp — rather than drawn by hand in the block editor?
 *
 * ⚠ The `node:` namespace and nothing wider: it is the one the edit tab's own
 * regeneration replaces (`Drawing.regenerateGraph`), so "the graph's" means
 * the same thing in the tab and in every instance.
 */
function madeByGraph(e: Entity): boolean {
  return e.generatedBy?.startsWith("node:") ?? false;
}

/**
 * The graph's output with the definition's HAND-DRAWN entities kept beside it.
 *
 * ⚠⚠ **A component is its graph's output AND whatever was drawn by hand in its
 * block editor** (0.6.4 drive test, D2). `BCLOSE` writes the edit tab's whole
 * model space into `entities` — the graph's rectangle and the drafter's line —
 * and this used to return the graph's output INSTEAD of `entities`, so the line
 * reached no instance: not the screen, not `EXPLODE`, not a DXF variant record,
 * while the definition's own DXF record, which writes `entities`, held it. The
 * file and the screen disagreed about the same door.
 *
 * ⚠ Hand-drawn is NOT parametric: it is the same at every parameter set, which
 * is what "drawn by hand" means. Something that should move with Width belongs
 * in the graph.
 *
 * ⚠ **The graph's output takes the place its stored copy held**, so the draw
 * order the drafter left in the edit tab survives — a hand-drawn fill below the
 * graph's outline stays below it. A definition storing none of the graph's
 * output (nothing had been made yet) puts it last, which is where the edit
 * tab's regeneration puts it.
 */
function withHandDrawn(stored: readonly Entity[], made: readonly Entity[]): readonly Entity[] {
  // ⚠ No "nothing hand-drawn → return `made`" shortcut: a mutant removing one
  // survived every test, because the walk below already gives exactly that.
  const out: Entity[] = [];
  let placed = false;
  for (const e of stored) {
    if (!madeByGraph(e)) {
      out.push(e);
      continue;
    }
    if (placed) continue;
    out.push(...made);
    placed = true;
  }
  if (!placed) out.push(...made);
  return out;
}

/**
 * Ids for one evaluation of one definition.
 *
 * ⚠⚠ **Deterministic, and that matters here in a way it does not in a drawing.**
 * §17.3's replacement rule gives a generated entity a fresh id every pass, which
 * is affordable in model space because §17.4 forbids anything holding one. Inside
 * a definition the entities are re-derived on every read, so a counter shared
 * across reads would hand the same shape a different id each time it was drawn —
 * and the render cache, the bounds cache and hit-testing all key on ids. Same
 * definition and same parameters therefore means the same ids.
 */
const idsFor = (defId: string): (() => string) => {
  let n = 0;
  return () => `${defId}/g${++n}`;
};
