import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Drawing } from "../../engine/scene/drawing";
import type { History } from "../../engine/commands/history";
import type { ParamValue } from "../../engine/scene/block";
import type { Refusal } from "../../engine/graph/nodeGraph";
import { rangeProblem, type DeclaredParameter } from "../../engine/scene/component";
import { SystemEditCommand, flexEdit } from "../../engine/commands/systemCommands";
import type { SystemDefinition, SystemParameter } from "../../engine/system/systemDefinition";
import {
  asDefinition,
  bindingProblem,
  currentValues,
  declaredOf,
  findParameter,
  isDerivedParameter,
  resolvedValues,
  shownFormula,
  systemFormulaProblem,
  withCurrentValues,
  type BindingProblem,
} from "../../engine/system/systemParameters";
import {
  CONFIGURATIONS_FIELD,
  configurationsOf,
  type NamedConfiguration,
} from "../../engine/system/flexHarness";
import { askOne, showParam } from "../block/componentCommands";
import { kindText, problemText, rangeText } from "../block/componentParamCommand";
import { reportGraphEffects } from "../graph/nodeCommands";

/**
 * **FLEX and NAMEDCONFIG — §3.3's authoring loop at the command line**
 * (*Draft — System Definition Spec* §3.3, §6.1, §8).
 *
 * > §8: *"`FLEX` — Set a parameter to a value and regenerate. The authoring
 * > loop."* §3.3: *"Nothing here is reachable only by clicking … Every
 * > operation in this document has a command-line form and is scriptable
 * > headless. The flex harness in §6 depends on it."*
 *
 * ⚠⚠ **The Parameters panel is a door to `flexTo`, not a second
 * implementation.** A value typed in the panel and a value typed after `FLEX`
 * go through the same function, are refused in the same words, and make the
 * same undo step.
 */

/** The parameter's row as the shared prompts read it. */
export function declaredFor(def: SystemDefinition, id: string): DeclaredParameter | undefined {
  return declaredOf(def).find((d) => d.id === id);
}

/** A value as a drafter reads it — a length in the drawing's units, and so on. */
export function valueText(def: SystemDefinition, id: string, v: ParamValue): string {
  const d = declaredFor(def, id);
  return d ? showParam(d, v) : String(v);
}

/**
 * §3.1's `scope` in the drafter's language — `type` and `instance` are the
 * spec's two; anything else a file carries is shown as written, since §2
 * stores it and §3 is what will refuse it at the gesture.
 */
export function scopeText(scope: string): string {
  if (scope === "type") return t("system.scope.type");
  if (scope === "instance") return t("system.scope.instance");
  return scope;
}

/** A parameter's display name: its own, or its id when it has none. */
export const nameOf = (p: SystemParameter): string => p.name.trim() || p.id;

/**
 * Why a binding does not reach the graph, as one sentence.
 *
 * ⚠ Named `…Message` because it resolves the catalogue itself — the one shape
 * `echoInventory` accepts as keyed besides an inline `t(`.
 */
export function bindingMessage(p: SystemParameter, b: BindingProblem): string {
  const name = nameOf(p);
  switch (b.kind) {
    case "malformed":
      return t("system.binding.malformed", { name, drives: b.drives });
    case "noNode":
      return t("system.binding.noNode", { name, node: b.node });
    case "noSetting":
      return t("system.binding.noSetting", { name, node: b.node, setting: b.setting });
    case "type":
      return t("system.binding.type", { name, node: b.node, setting: b.setting });
  }
}

/**
 * Every parameter, one line each, then what is wrong with any of them — what
 * `FLEX` lists before it asks, as `COMPPARAM` does.
 *
 * ⚠ Whole `ctx.echo(t(…))` calls with their parameters written out, for
 * `echoRow`'s measured reason: `echoInventory` reads the call form and
 * `placeholdersAgree` reads the parameters.
 */
export function listParameters(ctx: CommandContext, def: SystemDefinition): void {
  const now = resolvedValues(def);
  const graph = ctx.drawing.nodeGraph();
  for (const p of def.parameters) {
    const d = declaredFor(def, p.id)!;
    const name = nameOf(p);
    const value = showParam(d, now[p.id] ?? p.default);
    const kind = kindText(d.kind);
    const scope = scopeText(p.scope);
    if (isDerivedParameter(def, p.id)) {
      ctx.echo(t("system.param.rowDerived", { name, value, kind, scope, formula: shownFormula(def, p.id)! }));
      const problem = systemFormulaProblem(def, p.id);
      if (problem) {
        ctx.echo(t("system.param.formulaBroken", { name, why: problemText(asDefinition(def), problem) }), "error");
      }
    } else {
      const fallback = showParam(d, p.default);
      const range = rangeText(d.range, (v) => showParam(d, v));
      if (range) ctx.echo(t("system.param.rowRanged", { name, value, kind, scope, fallback, range }));
      else ctx.echo(t("system.param.row", { name, value, kind, scope, fallback }));
    }
    const broken = bindingProblem(graph, p);
    if (broken) ctx.echo(bindingMessage(p, broken), "error");
  }
}

/** What a flex did, or why it did not. */
export type FlexOutcome =
  | {
      readonly ok: true;
      /** Every parameter whose value in force moved — the one set, and any derived from it. */
      readonly moved: readonly { readonly id: string; readonly value: ParamValue }[];
      readonly truncated: readonly string[];
    }
  /**
   * ⚠ A KEY and its substitutions, not a sentence — `Refusal`'s shape, so each
   * door says it with `t(...)` where `echoInventory` can see it is keyed.
   */
  | { readonly ok: false; readonly reason: Refusal };

/**
 * **Set one parameter's current value and regenerate — THE flex.** Every door
 * calls this: `FLEX`, the Parameters panel, a script.
 *
 * ⚠⚠ **It refuses rather than conforms**, as `INSERT`'s prompt and the
 * Properties palette do (D4): a derived parameter names its formula (§3.2:
 * *"Attempting to type over it names the formula that owns the field"*); a
 * value of the wrong type, out of range or not whole for an integer says why;
 * and a value the graph cannot run at is refused with the graph's reason and
 * changes NOTHING.
 */
export function flexTo(
  drawing: Drawing,
  history: History,
  id: string,
  value: ParamValue,
): FlexOutcome {
  const def = drawing.system;
  if (!def) return { ok: false, reason: { key: "system.refuse.notASystem", params: { command: "NEWSYSTEM" } } };
  const p = def.parameters.find((x) => x.id === id);
  const d = p && declaredFor(def, id);
  if (!p || !d) return { ok: false, reason: { key: "system.validate.noSuchParameter", params: { name: id } } };
  const name = nameOf(p);
  if (isDerivedParameter(def, id)) {
    return { ok: false, reason: { key: "system.validate.derived", params: { name, formula: shownFormula(def, id)! } } };
  }
  if (typeof value !== typeof p.default) {
    return { ok: false, reason: { key: "system.validate.wrongType", params: { name, kind: kindText(d.kind) } } };
  }
  if (typeof value === "number") {
    const problem = rangeProblemFor(d, value);
    if (problem) return { ok: false, reason: { key: "system.refuse.flexRange", params: { why: problem } } };
  }
  if (typeof value === "string" && d.kind === "choice" && d.choices?.length) {
    if (!d.choices.includes(value)) {
      return { ok: false, reason: { key: "system.validate.choice", params: { choices: d.choices.join(", ") } } };
    }
  }
  const before = resolvedValues(def);
  if (currentValues(def)[id] === value) return { ok: true, moved: [], truncated: [] };
  const after = withCurrentValues(def, { [id]: value });
  // ⚠ CANONICAL ENGLISH undo label (`Command.label`), naming the parameter by
  // its id: a name is display-only (§3.1) and the label is written into a file.
  const r = flexEdit(drawing, def, after, `Flex ${id}`);
  if ("refusal" in r) {
    return {
      ok: false,
      reason: {
        key: "system.refuse.flex",
        params: { name, value: showParam(d, value), why: t(r.refusal.key, r.refusal.params) },
      },
    };
  }
  history.execute(r.command);
  const now = resolvedValues(after);
  const moved = Object.keys(now)
    .filter((k) => now[k] !== before[k])
    .map((k) => ({ id: k, value: now[k]! }));
  return { ok: true, moved, truncated: r.truncated };
}

/**
 * `rangeProblem` — `INSERT`'s and the palette's — with the limits shown the
 * way the parameter is typed, so a length's range reads in the drawing's units.
 */
const rangeProblemFor = (d: DeclaredParameter, v: number): string | null =>
  rangeProblem(d, v, (x) => showParam(d, x));

/**
 * FLEX — set one parameter to a value and regenerate (§8).
 *
 * ⚠ Lists the parameters first, as `COMPPARAM` does: the drafter is asked for
 * one by name and should be able to see the names. Scripted, the listing is
 * only output — `FLEX`, `Width`, `1200` drives it headless.
 */
export const flexCommand: CommandDef = {
  id: "system.flex",
  title: "Flex",
  aliases: ["flex"],

  async run(ctx) {
    const def = ctx.drawing.system;
    if (!def) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    if (!def.parameters.length) {
      ctx.echo(t("system.refuse.noParameters", { name: def.meta.name, command: "PARAM" }), "error");
      return;
    }
    listParameters(ctx, def);
    const which = await ctx.getString({
      prompt: t("system.prompt.flexWhich"),
      validate: (typed) => {
        const p = findParameter(def, typed);
        if (!p) return t("system.validate.noSuchParameter", { name: typed.trim() });
        if (isDerivedParameter(def, p.id)) {
          return t("system.validate.derived", { name: nameOf(p), formula: shownFormula(def, p.id)! });
        }
        return null;
      },
    });
    if (which.kind !== "string") return;
    const p = findParameter(def, which.value)!;
    const d = declaredFor(def, p.id)!;
    const current = currentValues(def)[p.id]!;
    const answer = await askOne(ctx, d, current);
    if (answer === null) return;
    if (answer === current) {
      ctx.echo(t("system.echo.flexUnchanged", { name: nameOf(p), value: showParam(d, current) }));
      return;
    }
    const out = flexTo(ctx.drawing, ctx.history, p.id, answer);
    if (!out.ok) {
      ctx.echo(t(out.reason.key, out.reason.params), "error");
      return;
    }
    echoMoved(ctx, ctx.drawing.system!, p.id, out);
  },
};

/** What a flex moved: the parameter set, then each derived one that followed. */
export function echoMoved(ctx: CommandContext, def: SystemDefinition, id: string, out: FlexOutcome): void {
  if (!out.ok) return;
  for (const m of out.moved) {
    const p = def.parameters.find((x) => x.id === m.id);
    if (!p) continue;
    const name = nameOf(p);
    const value = valueText(def, m.id, m.value);
    if (m.id === id) ctx.echo(t("system.echo.flexed", { name, value }));
    else ctx.echo(t("system.echo.flexedDerived", { name, value, formula: shownFormula(def, m.id) ?? "" }));
  }
  reportGraphEffects(ctx, { truncated: out.truncated, undrawn: 0 });
}

/* ── NAMEDCONFIG ─────────────────────────────────────────────────────────── */

/** The record with its named configurations replaced — a new object. */
export function withConfigurations(def: SystemDefinition, configs: readonly NamedConfiguration[]): SystemDefinition {
  const out = { ...def } as SystemDefinition & Record<string, unknown>;
  if (configs.length) out[CONFIGURATIONS_FIELD] = configs.map((c) => ({ name: c.name, values: { ...c.values } }));
  else delete out[CONFIGURATIONS_FIELD];
  return out;
}

/**
 * The current values a configuration SAVES: every parameter that is not
 * derived. A derived one is its formula's (§3.2), so a value saved for it
 * would be a value that is never used.
 *
 * ⚠ Every one, not only those off their defaults: a configuration is a
 * statement of a whole state, and one saved while Width happened to be at
 * its default must still say Width when the default later moves.
 */
export function configurationValues(def: SystemDefinition): Record<string, ParamValue> {
  const now = currentValues(def);
  const out: Record<string, ParamValue> = {};
  for (const p of def.parameters) if (!isDerivedParameter(def, p.id)) out[p.id] = now[p.id]!;
  return out;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * NAMEDCONFIG — save the current parameter values as a named test
 * configuration (§8), which `FLEXTEST` then runs (§6.1: *"a declared set of
 * named configurations the author writes out"*).
 *
 * ⚠ `Delete` removes one, so a configuration is not write-once — the trap
 * spec.md §17.6 records for `COMPEDIT`'s absence. A name already used asks
 * before replacing, because the old one is a test somebody wrote.
 *
 * ⚠ One undo step on the drawing's own stack, like every record change (§10).
 */
export const namedConfigCommand: CommandDef = {
  id: "system.namedConfig",
  title: "Named Configuration",
  aliases: ["namedconfig"],

  async run(ctx) {
    const def = ctx.drawing.system;
    if (!def) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    if (!def.parameters.length) {
      ctx.echo(t("system.refuse.noParameters", { name: def.meta.name, command: "PARAM" }), "error");
      return;
    }
    const configs = configurationsOf(def);
    if (configs.length) ctx.echo(t("system.echo.configList", { names: configs.map((c) => c.name).join(", ") }));
    else ctx.echo(t("system.echo.configNone"));

    const res = await ctx.getString({
      prompt: t("system.prompt.configName"),
      keywords: configs.length ? ["Delete"] : [],
      validate: (v) => (v.trim() ? null : t("system.validate.configName")),
    });
    if (res.kind === "cancelled") return;
    if (res.kind === "keyword") {
      await deleteConfiguration(ctx, def, configs);
      return;
    }
    const name = res.value.trim();
    const existing = configs.find((c) => sameName(c.name, name));
    if (existing) {
      const yes = await ctx.getString({
        prompt: t("system.prompt.configReplace", { name: existing.name }),
        keywords: ["Yes", "No"],
        defaultValue: "No",
        validate: () => t("compparam.validate.yesNo"),
      });
      if (yes.kind !== "keyword" || yes.keyword !== "Yes") {
        ctx.echo(t("system.echo.configKept", { name: existing.name }));
        return;
      }
    }
    const values = configurationValues(def);
    const next = existing
      ? configs.map((c) => (c === existing ? { name: existing.name, values } : c))
      : [...configs, { name, values }];
    // ⚠ CANONICAL ENGLISH undo label.
    ctx.history.execute(new SystemEditCommand(ctx.drawing, def, withConfigurations(def, next), "Named configuration"));
    const count = Object.keys(values).length;
    if (existing) ctx.echo(tPlural("system.echo.configReplaced", count, { name: existing.name }));
    else ctx.echo(tPlural("system.echo.configSaved", count, { name }));
  },
};

async function deleteConfiguration(
  ctx: CommandContext,
  def: SystemDefinition,
  configs: readonly NamedConfiguration[],
): Promise<void> {
  const res = await ctx.getString({
    prompt: t("system.prompt.configDelete"),
    validate: (v) =>
      configs.some((c) => sameName(c.name, v)) ? null : t("system.validate.noSuchConfig", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const gone = configs.find((c) => sameName(c.name, res.value))!;
  ctx.history.execute(
    new SystemEditCommand(
      ctx.drawing,
      def,
      withConfigurations(def, configs.filter((c) => c !== gone)),
      "Delete named configuration",
    ),
  );
  ctx.echo(t("system.echo.configDeleted", { name: gone.name }));
}
