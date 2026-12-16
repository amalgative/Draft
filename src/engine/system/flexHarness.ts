import type { BlockDefinition, ParamValue } from "../scene/block";
import { solidFacesOf, type Entity, type EntityId, type SolidEntity } from "../scene/entity";
import type { NodeGraph, Refusal } from "../graph/nodeGraph";
import { evaluateGraph } from "../graph/evaluate";
import { solveConstraints } from "../constraints/solver";
import type { Constraint2D } from "../constraints/types";
import { evaluateExpression } from "../units/formula";
import { formulaOf, isNumericKind, parsedFormula } from "../scene/component";
import { isSelfIntersecting, loopIsFinite } from "../scene/regionSelfIntersect";
import { loopArea2 } from "../scene/profile";
import type { FormulaProblem } from "../scene/componentFormula";
import type { SystemDefinition } from "./systemDefinition";
import {
  asDefinition,
  bindingProblem,
  declaredOf,
  defaultValues,
  drivenGraph,
  isDerivedParameter,
  resolvedValues,
  systemFormulaProblem,
  unconsumedParameters,
  type BindingProblem,
} from "./systemParameters";

/**
 * **§6's FLEX HARNESS — `FLEXTEST`'s engine, and its headless entry point**
 * (*Draft — System Definition Spec* §6).
 *
 * > *"Draft regenerates the system across its declared parameter ranges and
 * > records the result. Minimum, maximum, default, and a configurable sample
 * > count between, for each numeric parameter, plus every value of every
 * > `choice` parameter and both values of every `yes/no`."*
 *
 * ⚠⚠ **PURE: it reads a graph and a record and returns a report.** It mints
 * its own ids, so flexing a hundred samples does not move the drawing's handle
 * sequence, and it touches no drawing — §6.3's *"headless and scriptable, so a
 * library of a hundred systems can be re-flexed in CI"* needs nothing but the
 * two values a `.amsys` file holds. `FLEXTEST` is this, run on the open tab.
 *
 * ⚠⚠ **One parameter at a time from the DEFAULTS, then the named
 * configurations** — §6.1's answer to the combinatorial explosion, word for
 * word. The defaults are the baseline, not the current values: a system is
 * tested as it will be PLACED, and what an author last flexed it to is not
 * that.
 *
 * ⚠⚠ **What §6.2 asks that this build CANNOT check, it SAYS it did not check**
 * (`notChecked`) rather than passing it by silence. Two of §6.2's checks are
 * about §4's reference framework, which is not built; one needs §7's library.
 * A report that said "0 errors" without saying so would read as those passing.
 */

/** One sample's values, and how a drafter names it. */
export type SampleLabel =
  | { readonly kind: "defaults" }
  /** One parameter moved off its default — §6.1's one-at-a-time. */
  | { readonly kind: "parameter"; readonly id: string; readonly value: ParamValue }
  /** A named configuration (§6.1, §8's `NAMEDCONFIG`). */
  | { readonly kind: "configuration"; readonly name: string };

export interface FlexSample {
  readonly label: SampleLabel;
  /** Every non-derived parameter's value at this sample, by id. */
  readonly values: Readonly<Record<string, ParamValue>>;
}

/** §6.2's checks, each by the name the report groups it under. */
export type FlexCheck =
  /** Regenerates at every sampled value — the graph ran. */
  | "regenerate"
  /** It ran and drew NOTHING where the defaults draw something. */
  | "empty"
  /** A derived parameter's formula could not be worked out (a cycle, or at this sample). */
  | "formula"
  /** Geometry remains manifold. */
  | "manifold"
  /** Nested systems form no cycle. */
  | "nested"
  /** Every declared parameter has a consumer. */
  | "consumer"
  /** Regeneration time exceeds a threshold at a sample. */
  | "slow"
  /** A named configuration names a parameter the system no longer has. */
  | "configuration";

/** What a solid is, when it is not a manifold body. */
export type SolidProblem =
  /** Its profile crosses itself, so the body has no consistent inside. */
  | "selfIntersecting"
  /** Its profile, or its height, is zero — a body with no volume. */
  | "degenerate"
  /** An edge of its faces is not shared by exactly two faces — it has a hole or a fin. */
  | "open"
  /** A coordinate is not a finite number. */
  | "notFinite";

export type FlexFinding =
  | {
      readonly severity: "error";
      readonly check: "regenerate";
      readonly sample: FlexSample;
      readonly refusal: Refusal;
    }
  | { readonly severity: "error"; readonly check: "empty"; readonly sample: FlexSample }
  | {
      readonly severity: "error";
      readonly check: "formula";
      readonly parameter: string;
      /** Absent for a problem at EVERY sample (a cycle, an unknown name). */
      readonly sample?: FlexSample;
      readonly problem?: FormulaProblem;
    }
  | {
      readonly severity: "error";
      readonly check: "manifold";
      readonly sample: FlexSample;
      readonly problem: SolidProblem;
      /** Which of the sample's solids, counted from 1 in the order the graph made them. */
      readonly solid: number;
    }
  | { readonly severity: "error"; readonly check: "nested"; readonly cycle: readonly string[] }
  | {
      readonly severity: "error";
      readonly check: "constraint";
      readonly sample: FlexSample;
      readonly conflictingIds: readonly string[];
    }
  | {
      readonly severity: "warning";
      readonly check: "consumer";
      readonly parameter: string;
      /** Why its `drives` does not reach the graph, when it has one that does not. */
      readonly binding?: BindingProblem;
    }
  | {
      readonly severity: "warning";
      readonly check: "slow";
      readonly sample: FlexSample;
      readonly ms: number;
    }
  | {
      readonly severity: "warning";
      readonly check: "configuration";
      readonly configuration: string;
      readonly parameter: string;
    };

/**
 * What §6.2 asks that this build cannot check — each NAMED, so the report says
 * so rather than passing it by silence.
 */
export type NotChecked =
  /** "No constraint solver failure or over-constraint" — §4's solver. */
  | "constraints"
  /** "No reference plane crosses one it is dimensioned from" — §4's planes. */
  | "referencePlanes"
  /** Nested cycles through OTHER systems — §7's library resolves them. */
  | "nestedLibrary";

/** A parameter the harness did not vary, and why. */
export interface Unsampled {
  readonly parameter: string;
  readonly reason: "derived" | "choice" | "text" | "noRange";
}

export interface FlexReport {
  readonly samples: readonly FlexSample[];
  readonly findings: readonly FlexFinding[];
  readonly notChecked: readonly NotChecked[];
  readonly unsampled: readonly Unsampled[];
}

/** What the harness needs of the world. Everything optional has a default a test can pin. */
export interface FlexInput {
  readonly system: SystemDefinition;
  readonly graph: NodeGraph;
  /** §4's 2D geometric & dimensional constraints evaluated across samples when present. */
  readonly constraints?: readonly Constraint2D[];
  /** Drawing entities referenced by `constraints`. */
  readonly entities?: readonly Entity[];
  /** The layer generated geometry is placed on — immaterial to every check. */
  readonly layerId?: string;
  /** §17's `pick` reads the drawing; without one a `pick` node refuses, which is reported. */
  readonly lookup?: (id: EntityId) => Entity | undefined;
  /** §17.6's `component` node's definitions. */
  readonly definition?: (id: string) => BlockDefinition | undefined;
  /** §6.1's *"configurable sample count between"* min and max. */
  readonly between?: number;
  /** §6.2's *"regeneration time exceeds a threshold"*, in milliseconds. */
  readonly thresholdMs?: number;
  /** The clock, in milliseconds — injectable so a test can make a sample slow. */
  readonly now?: () => number;
}

/**
 * Samples between min and max when nobody says — §6.1 says the count is
 * configurable and gives none. Three, so a range is visited at its quarters as
 * well as its ends: enough to find a collapse in the middle of a range, few
 * enough that a system with eight parameters is still about forty regenerations.
 */
export const DEFAULT_BETWEEN = 3;

/**
 * The time past which a sample is reported as slow, when nobody says.
 *
 * ⚠ A JUDGEMENT, not a measurement: §6.2 names a threshold and no number. A
 * graph a drafter authors regenerates in single milliseconds here; half a
 * second is where a flex from the panel stops feeling immediate (§3.3:
 * *"regenerates the geometry immediately"*). `FLEXTEST` lets the drafter set it.
 */
export const DEFAULT_THRESHOLD_MS = 500;

/** Every regeneration the harness will run, in order: defaults, one at a time, then configurations. */
export function flexSamples(system: SystemDefinition, between = DEFAULT_BETWEEN): {
  samples: FlexSample[];
  unsampled: Unsampled[];
} {
  const base = defaultValues(system);
  const samples: FlexSample[] = [{ label: { kind: "defaults" }, values: base }];
  const unsampled: Unsampled[] = [];
  const declared = new Map(declaredOf(system).map((d) => [d.id, d]));
  for (const p of system.parameters) {
    const d = declared.get(p.id);
    if (!d) continue;
    if (isDerivedParameter(system, p.id)) {
      unsampled.push({ parameter: p.id, reason: "derived" });
      continue;
    }
    if (d.kind === "yes/no") {
      samples.push(one(base, p.id, !(p.default as boolean)));
      continue;
    }
    if (d.kind === "choice" && d.choices && d.choices.length > 0) {
      for (const opt of d.choices) {
        if (opt !== p.default) samples.push(one(base, p.id, opt));
      }
      continue;
    }
    if (!isNumericKind(d.kind)) {
      /**
       * ⚠⚠ **§6.1 asks for "every value of every `choice` parameter": when
       * `choices` is absent/empty there is nothing to enumerate, so report as
       * not sampled rather than silently claiming coverage.**
       */
      unsampled.push({ parameter: p.id, reason: p.kind === "choice" ? "choice" : "text" });
      continue;
    }
    const lo = d.range?.min;
    const hi = d.range?.max;
    if (lo === undefined && hi === undefined) {
      // ⚠ §3.1: the range "drives §6's flex harness". With none, there is no
      // end to go to and no interior to sample — said, not skipped silently.
      unsampled.push({ parameter: p.id, reason: "noRange" });
      continue;
    }
    const vals: number[] = [];
    if (lo !== undefined) vals.push(lo);
    if (lo !== undefined && hi !== undefined) {
      for (let i = 1; i <= between; i++) vals.push(lo + ((hi - lo) * i) / (between + 1));
    }
    if (hi !== undefined) vals.push(hi);
    const seen = new Set<number>([p.default as number]);
    for (const raw of vals) {
      // ⚠ An integer is sampled at WHOLE values — 2.5 is not a value it can
      // hold — and a limit that is not whole is stepped INWARD, `conformNumber`'s
      // rule, so rounding never samples outside the range it is testing.
      const v =
        d.kind === "integer"
          ? Math.min(Math.max(Math.round(raw), Math.ceil(lo ?? -Infinity)), Math.floor(hi ?? Infinity))
          : raw;
      if (seen.has(v)) continue;
      seen.add(v);
      samples.push(one(base, p.id, v));
    }
  }
  for (const c of configurationsOf(system)) {
    const values: Record<string, ParamValue> = { ...base };
    for (const [id, v] of Object.entries(c.values)) {
      if (id in base && !isDerivedParameter(system, id)) values[id] = v;
    }
    samples.push({ label: { kind: "configuration", name: c.name }, values });
  }
  return { samples, unsampled };
}

function one(base: Readonly<Record<string, ParamValue>>, id: string, value: ParamValue): FlexSample {
  return { label: { kind: "parameter", id, value }, values: { ...base, [id]: value } };
}

/**
 * §6.1's NAMED CONFIGURATIONS, as the record holds them (`NAMEDCONFIG`).
 *
 * ⚠ Stored under `named_configurations` — the spec's own words, snake_case by
 * ruling — as `{ name, values }` rows keyed by parameter ID (§2.3: a
 * rename must not break one). Read leniently: a row that is not that shape is
 * skipped here and KEPT in the file, like every other row this build does not
 * model.
 */
export const CONFIGURATIONS_FIELD = "named_configurations";

export interface NamedConfiguration {
  readonly name: string;
  readonly values: Readonly<Record<string, ParamValue>>;
}

export function configurationsOf(system: SystemDefinition): NamedConfiguration[] {
  const raw = (system as unknown as Record<string, unknown>)[CONFIGURATIONS_FIELD];
  if (!Array.isArray(raw)) return [];
  const out: NamedConfiguration[] = [];
  for (const row of raw) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    if (typeof r.name !== "string" || !r.name.trim()) continue;
    const vals = typeof r.values === "object" && r.values !== null && !Array.isArray(r.values) ? r.values : {};
    const values: Record<string, ParamValue> = {};
    for (const [k, v] of Object.entries(vals as Record<string, unknown>)) {
      if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") values[k] = v;
    }
    out.push({ name: r.name, values });
  }
  return out;
}

/**
 * Is a generated solid a MANIFOLD body — §6.2's *"Geometry remains manifold"*?
 * Null when it is.
 *
 * ⚠⚠ **Two questions, because either alone passes a broken body.** An
 * extrusion whose profile crosses itself (a frame whose jamb passes its head at
 * the top of the range) still tessellates into faces that close — every edge
 * shared twice — so the face count alone calls it whole; and a body whose faces
 * do not close can come from a profile that is perfectly simple. So the
 * profile is asked (`isSelfIntersecting`, `REGION`'s own test) and then the
 * faces are (every edge used by exactly two of them).
 *
 * ⚠ The faces are compared at EXACT coordinates, `boolean.ts`'s welding rule:
 * the generators compute a shared corner from the same expression, so the bits
 * agree, and a tolerance would weld two corners a thin wall keeps apart.
 */
export function solidProblem(e: SolidEntity): SolidProblem | null {
  const prim = e.primitive;
  if (prim.kind === "extrusion") {
    const loop = prim.loop;
    const open =
      loop.length > 1 && loop[0]!.x === loop[loop.length - 1]!.x && loop[0]!.y === loop[loop.length - 1]!.y
        ? loop.slice(0, -1)
        : loop;
    if (!loopIsFinite(open) || !Number.isFinite(prim.height)) return "notFinite";
    if (open.length < 3 || prim.height === 0) return "degenerate";
    /**
     * ⚠ The crossing is asked BEFORE the area, because a symmetric bowtie's
     * two lobes cancel to an area of exactly zero — and "has no area" would
     * send the author looking for a collapsed rectangle rather than for the
     * jamb that passed the head. ⚠ A FLAT loop (every point on one line) is
     * not reported as a crossing by `isSelfIntersecting` — measured, not
     * assumed — so the area test after it is what catches that one.
     */
    if (isSelfIntersecting(open)) return "selfIntersecting";
    if (loopArea2([...open, open[0]!]) === 0) return "degenerate";
  }
  const faces = solidFacesOf(e);
  if (!faces.length) return "degenerate";
  const uses = new Map<string, number>();
  const key = (p: { x: number; y: number; z: number }): string => `${p.x},${p.y},${p.z}`;
  for (const f of faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      const b = f[(i + 1) % f.length]!;
      if (![a.x, a.y, a.z, b.x, b.y, b.z].every(Number.isFinite)) return "notFinite";
      const ka = key(a);
      const kb = key(b);
      if (ka === kb) continue; // a repeated closing vertex, not an edge
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  }
  for (const n of uses.values()) if (n !== 2) return "open";
  return null;
}

/**
 * Run §6's harness. See the header for what it does and does not check.
 */
export function runFlexHarness(input: FlexInput): FlexReport {
  const { system, graph } = input;
  const now = input.now ?? (() => performance.now());
  const threshold = input.thresholdMs ?? DEFAULT_THRESHOLD_MS;
  const { samples, unsampled } = flexSamples(system, input.between ?? DEFAULT_BETWEEN);
  const findings: FlexFinding[] = [];
  const view = asDefinition(system);

  // ── Checks that do not depend on a sample ────────────────────────────────
  const brokenFormula = new Set<string>();
  for (const p of system.parameters) {
    const problem = systemFormulaProblem(system, p.id);
    if (problem) {
      brokenFormula.add(p.id);
      findings.push({ severity: "error", check: "formula", parameter: p.id, problem });
    }
  }
  /**
   * ⚠ §6.2: *"Nested systems form no cycle"*. A system that names ITSELF in
   * `nested[]` is the one cycle visible from inside one file; any longer one
   * runs through other systems, which only §7's library can open — so that
   * part is `notChecked`, never assumed clear.
   */
  if (system.nested.some((n) => n.id === system.id)) {
    findings.push({ severity: "error", check: "nested", cycle: [system.meta.name, system.meta.name] });
  }
  for (const p of unconsumedParameters(system, graph, input.constraints)) {
    const binding = bindingProblem(graph, p);
    findings.push({
      severity: "warning",
      check: "consumer",
      parameter: p.id,
      ...(binding ? { binding } : {}),
    });
  }
  const ids = new Set(system.parameters.map((p) => p.id));
  for (const c of configurationsOf(system)) {
    for (const id of Object.keys(c.values)) {
      if (!ids.has(id)) {
        findings.push({ severity: "warning", check: "configuration", configuration: c.name, parameter: id });
      }
    }
  }

  // ── One regeneration per sample ──────────────────────────────────────────
  let baselineDrew = 0;
  for (const sample of samples) {
    const resolved = resolvedValues(system, sample.values);
    // A formula that works in general and cannot be worked out HERE — a
    // division by a parameter at the end of its range that is zero.
    for (const p of system.parameters) {
      if (brokenFormula.has(p.id) || !isDerivedParameter(system, p.id)) continue;
      const parsed = parsedFormula(formulaOf(view, p.id)!);
      const lookup = (name: string): number | undefined => {
        const v = resolved[name];
        return typeof v === "number" ? v : undefined;
      };
      if (!parsed || evaluateExpression(parsed, lookup) === null) {
        findings.push({ severity: "error", check: "formula", parameter: p.id, sample });
      }
    }
    if (input.constraints?.length) {
      const entityMap = input.entities ? new Map(input.entities.map((e) => [e.id, e])) : null;
      const lookupEntity = (id: EntityId): Entity | undefined => entityMap?.get(id) ?? input.lookup?.(id);
      const constraintRes = solveConstraints(input.constraints, lookupEntity, {
        paramValues: resolved,
      });
      if (!constraintRes.ok) {
        findings.push({
          severity: "error",
          check: "constraint",
          sample,
          conflictingIds: constraintRes.diagnostics.conflictingIds,
        });
      }
    }
    if (!graph.nodes.length) continue;
    let n = 0;
    const started = now();
    const result = evaluateGraph(drivenGraph(graph, system, resolved), {
      nextId: () => `flex-${++n}`,
      layerId: input.layerId ?? "0",
      ...(input.lookup ? { lookup: input.lookup } : {}),
      ...(input.definition ? { definition: input.definition } : {}),
    });
    const ms = now() - started;
    if (result.refusal) {
      findings.push({ severity: "error", check: "regenerate", sample, refusal: result.refusal });
      continue;
    }
    if (sample.label.kind === "defaults") baselineDrew = result.entities.length;
    else if (baselineDrew > 0 && result.entities.length === 0) {
      findings.push({ severity: "error", check: "empty", sample });
    }
    let solid = 0;
    for (const e of result.entities) {
      if (e.type !== "solid") continue;
      solid++;
      const problem = solidProblem(e);
      if (problem) findings.push({ severity: "error", check: "manifold", sample, problem, solid });
    }
    if (ms > threshold) findings.push({ severity: "warning", check: "slow", sample, ms });
  }

  return {
    samples,
    findings,
    notChecked: input.constraints?.length
      ? ["referencePlanes", "nestedLibrary"]
      : ["constraints", "referencePlanes", "nestedLibrary"],
    unsampled,
  };
}

/** Does the report hold anything that §6 says blocks a publish? */
export const flexBlocks = (r: FlexReport): boolean => r.findings.some((f) => f.severity === "error");
