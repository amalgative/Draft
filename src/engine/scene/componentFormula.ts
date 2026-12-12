import { isBareName, parseExpression } from "../units/formula";
import type { BlockDefinition, ParamSchema } from "./block";
import {
  componentContents,
  cycleThrough,
  declaredParameters,
  effectiveParams,
  formulaOf,
  formulaRefs,
  isDerived,
  isNumericKind,
  parsedFormula,
  type DeclaredParameter,
} from "./component";
import { graphParameters, withNodeValue } from "./componentRedeclare";

/**
 * `.amsys` §3.1's `formula` — AUTHORING one: reading what the author typed,
 * refusing what cannot be, and writing it into the definition.
 *
 * ⚠⚠ **Evaluation is not here.** It is `applyFormulas`, beside
 * `effectiveParams` in `component.ts`, because every read of a parameter goes
 * through there and a second evaluator would be a second answer. This file is
 * what `COMPPARAM Formula` and `BCLOSE` need on top.
 *
 * The rules, each from §3.1–§3.2:
 *
 * - **Names OTHER parameters of the same definition**, by name or by id,
 *   ignoring case, as `COMPPARAM` finds a parameter. `[Door width]` brackets a
 *   name with a space in it. A name that is not a parameter is REFUSED BY NAME.
 * - **Only numbers.** A formula is arithmetic, so it goes on a number, length,
 *   angle or integer, and every name in it must be one of those.
 * - **A cycle is refused NAMING the cycle** — `Width → Opening → Width`.
 * - **Units are the stored ones**: a length in drawing units, an angle in
 *   degrees. A foot or inch mark means feet and inches, so it is allowed only
 *   in a LENGTH's formula; in an angle's, `'` would read as minutes to anyone
 *   who has typed `45d30'` (`formula.ts`'s header, "Angles are NOT wired").
 */

/** Why a formula cannot be what a parameter is set by. */
export type FormulaProblem =
  | { readonly kind: "syntax" }
  | { readonly kind: "unknown"; readonly name: string }
  | { readonly kind: "notNumber"; readonly name: string }
  | { readonly kind: "marks" }
  | { readonly kind: "cycle"; readonly path: readonly string[] };

/** How a parameter is WRITTEN in a formula a drafter reads: its name, or its id. */
function token(p: DeclaredParameter): string {
  const word = p.name ?? p.id;
  return isBareName(word) ? word : `[${word}]`;
}

/** A parameter by what an author typed for it — its id, then its name, ignoring case. */
function byTyped(all: readonly DeclaredParameter[], text: string): DeclaredParameter | undefined {
  const s = text.trim().toLowerCase();
  return all.find((p) => p.id.toLowerCase() === s) ?? all.find((p) => p.name?.toLowerCase() === s);
}

/**
 * The formula an author typed for parameter `id`, as it will be STORED —
 * every name rewritten to the id it resolves to — or why it cannot be.
 *
 * ⚠ A leading `=` is accepted and dropped: a drafter who has typed
 * `=1200 / 3` at a prompt will type one here too, and it is also how a formula
 * that is only a name like `C` gets past the prompt's `Clear` keyword.
 *
 * ⚠⚠ **Rewritten by SPAN, not rebuilt from the tree**, so what is stored is
 * what the author typed — their spacing and their brackets — with each name
 * swapped for its id. Rebuilding would hand them back `(a+b)*2` for the
 * `(a + b) * 2` they wrote.
 */
export function resolveFormula(
  def: BlockDefinition,
  id: string,
  typed: string,
): { readonly ok: true; readonly stored: string } | { readonly ok: false; readonly problem: FormulaProblem } {
  const all = declaredParameters(def);
  const self = all.find((p) => p.id === id);
  const body = typed.trim().replace(/^=/, "");
  const parsed = parseExpression(body);
  if (!parsed) return { ok: false, problem: { kind: "syntax" } };
  if (parsed.marks && self?.kind !== "length") return { ok: false, problem: { kind: "marks" } };

  let stored = "";
  let from = 0;
  const refs: string[] = [];
  for (const n of parsed.names) {
    const p = byTyped(all, n.text);
    if (!p) return { ok: false, problem: { kind: "unknown", name: n.text } };
    if (!isNumericKind(p.kind)) return { ok: false, problem: { kind: "notNumber", name: token(p) } };
    stored += parsed.source.slice(from, n.start) + (isBareName(p.id) ? p.id : `[${p.id}]`);
    from = n.end;
    refs.push(p.id);
  }
  stored = (stored + parsed.source.slice(from)).trim();

  // ⚠ The cycle is looked for WITH this formula in place of the one stored:
  // the question is what the definition would be, not what it is.
  const edges = (x: string): readonly string[] =>
    x === id ? refs : isDerived(def, x) ? formulaRefs(formulaOf(def, x)!) : [];
  const path = cycleThrough(id, edges);
  if (path) return { ok: false, problem: { kind: "cycle", path } };
  return { ok: true, stored };
}

/**
 * A stored formula as a drafter reads it — each id written back as its
 * parameter's name (or its id, when it has none), bracketed if it needs to
 * be, so what is shown can be typed back verbatim.
 *
 * ⚠ An id that is no longer declared is shown AS the id: the formula still
 * says it, and hiding it would hide why the formula no longer works.
 */
export function formulaText(def: BlockDefinition, stored: string): string {
  const parsed = parsedFormula(stored);
  if (!parsed) return stored;
  const all = declaredParameters(def);
  let out = "";
  let from = 0;
  for (const n of parsed.names) {
    const p = all.find((x) => x.id === n.text);
    out += parsed.source.slice(from, n.start) + (p ? token(p) : parsed.source.slice(n.start, n.end));
    from = n.end;
  }
  return (out + parsed.source.slice(from)).trim();
}

/**
 * Why a STORED formula does not evaluate today, or null when it does.
 *
 * ⚠ Separate from `resolveFormula` because the question is different: a
 * stored formula names ids, exactly, and it can stop working without anybody
 * touching it — a file from elsewhere, a cycle written by hand. `applyFormulas`
 * then holds the parameter at its default, and `COMPPARAM` uses this to say
 * why rather than letting the default read as the formula's answer.
 */
export function formulaProblem(def: BlockDefinition, id: string): FormulaProblem | null {
  const stored = formulaOf(def, id);
  if (!stored || !isDerived(def, id)) return null;
  const parsed = parsedFormula(stored);
  if (!parsed) return { kind: "syntax" };
  const all = declaredParameters(def);
  for (const n of parsed.names) {
    const p = all.find((x) => x.id === n.text);
    if (!p) return { kind: "unknown", name: n.text };
    if (!isNumericKind(p.kind)) return { kind: "notNumber", name: token(p) };
  }
  const path = cycleThrough(id, (x) => (isDerived(def, x) ? formulaRefs(formulaOf(def, x)!) : []));
  return path ? { kind: "cycle", path } : null;
}

/** The labels of a cycle's ids, in order — `Width → Opening → Width`. */
export function cycleText(def: BlockDefinition, path: readonly string[]): string {
  const all = declaredParameters(def);
  return path.map((id) => {
    const p = all.find((x) => x.id === id);
    return p ? token(p) : id;
  }).join(" → ");
}

/**
 * The definition with parameter `id` set by `stored` — or, for undefined,
 * set by nothing.
 *
 * ⚠⚠ **The default becomes the formula's answer at the DEFAULTS, in `params`
 * and in the graph both**, which is `declareParameter`'s rule for its reason:
 * `BCLOSE` re-declares every default from the graph's own value, and the
 * block editor shows the graph. A default left at its old number would be a
 * width the definition no longer has anywhere — and the fallback the
 * parameter drops to if the formula ever stops working.
 *
 * ⚠ CLEARING does the same, with the answer as it stands: the parameter keeps
 * the value it had, and is typeable again from there. Nothing moves.
 *
 * ⚠ Setting one removes the parameter from every CONFIGURATION: a saved state
 * naming a value for something a formula owns would be a value that is never
 * used, and would come back to life the day the formula is cleared.
 */
export function withFormula(def: BlockDefinition, id: string, stored: string | undefined): BlockDefinition {
  const entry: { -readonly [K in keyof ParamSchema]: ParamSchema[K] } = { ...(def.paramSchema?.[id] ?? {}) };
  if (stored) entry.formula = stored;
  else delete entry.formula;
  const schema: Record<string, ParamSchema> = { ...(def.paramSchema ?? {}) };
  if (Object.keys(entry).length) schema[id] = entry;
  else delete schema[id];
  let out: BlockDefinition = { ...def, paramSchema: schema };
  if (!Object.keys(schema).length) delete out.paramSchema;
  if (stored && def.configurations) {
    out.configurations = def.configurations.map((c) => ({
      name: c.name,
      params: Object.fromEntries(Object.entries(c.params).filter(([k]) => k !== id)),
    }));
  }
  const value = effectiveParams(stored ? out : def, {})[id];
  if (value === undefined) return out;
  out = { ...out, params: { ...(out.params ?? {}), [id]: value } };
  if (out.graph && graphParameters(out.graph)[id] !== value) {
    out = { ...out, graph: withNodeValue(out.graph, id, value) };
  }
  out.entities = componentContents(out, {}).map((e) => ({ ...e }));
  return out;
}

/** The derived parameters whose formula names `id` — who would break if it went. */
export function readersOf(def: BlockDefinition, id: string): DeclaredParameter[] {
  return declaredParameters(def).filter((p) => {
    const f = formulaOf(def, p.id);
    return p.id !== id && f !== undefined && formulaRefs(f).includes(id);
  });
}

/**
 * Declared parameters NOTHING reads — `.amsys` §3.2: *"A parameter with no
 * consumer is a Warning, not an error. Declared and never used by geometry or
 * another formula is usually a leftover."*
 *
 * ⚠⚠ **Only a `number` node's `value` with no wire out**, and not named by any
 * formula. A parameter of any other node — an array's `count`, a gate's `on` —
 * is read by the node it belongs to, which is a consumer by construction. The
 * `number` node is the one whose whole job is to be read by something else,
 * and it is exactly what an author adds as a formula's INPUT: `Opening` is a
 * number node wired to nothing, consumed by `Width`'s formula. Forget to name
 * it there and this is what says so.
 */
export function unconsumedParameters(def: BlockDefinition): DeclaredParameter[] {
  const graph = def.graph;
  if (!graph) return [];
  const read = new Set<string>();
  for (const id of Object.keys(def.params ?? {})) {
    const f = formulaOf(def, id);
    if (f) for (const r of formulaRefs(f)) read.add(r);
  }
  return declaredParameters(def).filter((p) => {
    if (read.has(p.id)) return false;
    const [node, param] = [p.node, p.id.slice(p.node.length + 1)];
    if (param !== "value") return false;
    const n = graph.nodes.find((x) => x.id === node);
    if (n?.type !== "number") return false;
    return !graph.wires.some((w) => w.from.node === node);
  });
}
