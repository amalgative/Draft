import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { ParamKind, ParamValue } from "../../engine/scene/block";
import {
  declaredParameters,
  isNumericKind,
  isStringKind,
  paramLabel,
  parsedFormula,
  type DeclaredParameter,
} from "../../engine/scene/component";
import { formulaText, resolveFormula } from "../../engine/scene/componentFormula";
import { graphParameters } from "../../engine/scene/componentRedeclare";
import { SystemEditCommand, flexEdit } from "../../engine/commands/systemCommands";
import type { SystemDefinition, SystemParameter } from "../../engine/system/systemDefinition";
import {
  DRIVES_FIELD,
  VALUE_FIELD,
  asDefinition,
  drivesOf,
  findParameter,
  formulaReaders,
  isDerivedParameter,
  resolvedValues,
  shownFormula,
} from "../../engine/system/systemParameters";
import { configurationsOf } from "../../engine/system/flexHarness";
import { askOne, showParam } from "../block/componentCommands";
import { askKind, askRange, askStringKind, askYesNo, kindText, problemText, rangeText } from "../block/componentParamCommand";
import { listParameters, nameOf, scopeText, withConfigurations } from "./flexCommands";

/**
 * **PARAM — add, edit or remove a system parameter** (*System Definition Spec*
 * §3.1, §8: *"`PARAM` — Add, edit, remove a parameter"*).
 *
 * ⚠⚠ **A parameter drives ONE graph input, or none** (see
 * `systemParameters.ts`): before §4 the drawing's node graph is the only thing
 * a parameter can move. One with none is a FORMULA'S input, so it is a number
 * — nothing else could read it.
 *
 * ⚠ The id is a HANDLE from the drawing's own sequence (§2.3: *"a stable
 * client-prefixed id, per Draft's existing id discipline"*), so a scoped
 * drawing mints `k7-1A` and two authors cannot collide.
 */

/** The kind a typed default must have, as the shared prompts read it — never stored. */
function draft(def: SystemDefinition, row: SystemParameter): DeclaredParameter {
  return declaredParameters(asDefinition({ ...def, parameters: [...def.parameters, row] })).find(
    (d) => d.id === row.id,
  )!;
}

const SCOPE_WORDS = ["Type", "Instance"] as const;

/** Replace parameter `id` in `def.parameters`, keeping parameter order. */
function replaceParam(
  def: SystemDefinition,
  id: string,
  map: (row: SystemParameter) => SystemParameter,
): SystemDefinition {
  return { ...def, parameters: def.parameters.map((x) => (x.id === id ? map(x) : x)) };
}

/** Commit `after`, regenerating bound geometry via `flexEdit` and echoing any refusal. */
function commitFlex(ctx: CommandContext, before: SystemDefinition, after: SystemDefinition, label: string): boolean {
  const r = flexEdit(ctx.drawing, before, after, label);
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return false;
  }
  ctx.history.execute(r.command);
  return true;
}

export const paramCommand: CommandDef = {
  id: "system.param",
  title: "Parameter",
  aliases: ["param"],

  async run(ctx) {
    const def = ctx.drawing.system;
    if (!def) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    if (def.parameters.length) listParameters(ctx, def);
    else ctx.echo(t("system.echo.noParametersYet", { name: def.meta.name }));
    const res = await ctx.getString({
      prompt: t("system.prompt.param"),
      keywords: def.parameters.length ? ["Add", "Edit", "Remove"] : ["Add"],
      defaultValue: "Add",
      validate: () => t("system.validate.paramVerb"),
    });
    if (res.kind === "cancelled") return;
    const verb = res.kind === "keyword" ? res.keyword : res.value;
    if (verb === "Edit") await edit(ctx, def);
    else if (verb === "Remove") await remove(ctx, def);
    else await add(ctx, def);
  },
};

/**
 * `Add` — which graph input it drives (or None), its name, its kind, its
 * range, its default and its scope; then ONE step that adds it and, when it
 * drives an input, regenerates at its default.
 *
 * ⚠ The RANGE is asked before the DEFAULT, so the default is checked against
 * it where it is typed rather than afterwards.
 */
async function add(ctx: CommandContext, def: SystemDefinition): Promise<void> {
  const graph = ctx.drawing.nodeGraph();
  const taken = new Set(def.parameters.map(drivesOf).filter((d): d is string => d !== undefined));
  const inputs = Object.entries(graphParameters(graph)).filter(([k]) => !taken.has(k));
  for (const [key, value] of inputs) ctx.echo(t("system.echo.paramInput", { id: key, value: String(value) }));
  const pick = await ctx.getString({
    prompt: t("system.prompt.paramInput"),
    keywords: ["None"],
    defaultValue: "None",
    validate: (v) =>
      inputs.some(([k]) => k.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("system.validate.paramInput", { text: v.trim() }),
  });
  if (pick.kind === "cancelled") return;
  const bound =
    pick.kind === "string" ? inputs.find(([k]) => k.toLowerCase() === pick.value.trim().toLowerCase()) : undefined;

  const named = await ctx.getString({
    prompt: t("system.prompt.paramName"),
    validate: (v) => {
      const s = v.trim();
      if (!s) return t("system.validate.paramNameEmpty");
      return findParameter(def, s) ? t("system.validate.paramNameTaken", { name: s }) : null;
    },
  });
  if (named.kind !== "string") return;
  const name = named.value.trim();

  const start: ParamValue = bound ? bound[1] : 0;
  let kind: ParamKind = typeof start === "boolean" ? "yes/no" : typeof start === "string" ? "text" : "number";
  let choices: string[] | undefined;
  if (kind === "number") {
    const asked = await askKind(ctx, name, "number");
    if (asked === null) return;
    kind = asked;
  } else if (kind === "text") {
    const asked = await askStringKind(ctx, name, "text");
    if (asked === null) return;
    kind = asked;
    if (kind === "choice") {
      const listRes = await ctx.getString({ prompt: t("system.prompt.paramChoices") });
      if (listRes.kind === "cancelled") return;
      if (listRes.kind === "string") {
        choices = listRes.value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
  }
  // ⚠ A placeholder id while the questions are asked: the real handle is
  // minted only once the parameter exists, so a cancelled Add spends none.
  let row: SystemParameter = {
    id: "\0new",
    name,
    kind,
    scope: "instance",
    default: kind === "integer" && typeof start === "number" ? Math.round(start) : (choices?.[0] ?? start),
    ...(choices?.length ? { choices } : {}),
    ...(bound ? { drives: bound[0] } : {}),
  };

  if (isNumericKind(kind)) {
    const limit = await askYesNo(ctx, t("compparam.prompt.addRange", { label: name, current: "No" }));
    if (limit === null) return;
    if (limit) {
      const r = await askRange(ctx, draft(def, row));
      if (r === null) return;
      if (Object.keys(r).length) row = { ...row, range: r };
    }
  }
  const value = await askOne(ctx, draft(def, row), row.default);
  if (value === null) return;
  row = { ...row, default: value };

  // ⚠ The default is SHOWN as well as taken (DRIVE ND1): Enter answered Instance
  // while the prompt read "[Type/Instance]:" with nothing marking which.
  const scopeDefault = "Instance" satisfies (typeof SCOPE_WORDS)[number];
  const scope = await ctx.getString({
    prompt: t("system.prompt.paramScope", { name, current: scopeDefault }),
    keywords: [...SCOPE_WORDS],
    defaultValue: scopeDefault,
    validate: () => t("system.validate.paramScope"),
  });
  if (scope.kind === "cancelled") return;
  row = { ...row, scope: (scope.kind === "keyword" ? scope.keyword : scope.value) === "Type" ? "type" : "instance" };

  const id = ctx.drawing.nextId();
  row = { ...row, id };
  const after: SystemDefinition = { ...def, parameters: [...def.parameters, row] };
  // ⚠ Through `flexEdit`, so a parameter bound at a default other than the
  // node's number regenerates in the SAME step — one undo takes both back.
  // ⚠ CANONICAL ENGLISH undo label, naming the id (a name is display-only).
  const r = flexEdit(ctx.drawing, def, after, `Add parameter ${id}`);
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return;
  }
  ctx.history.execute(r.command);
  const d = draft(def, row);
  if (bound) {
    ctx.echo(
      t("system.echo.paramAddedDriving", {
        name,
        kind: kindText(d.kind),
        value: showParam(d, row.default),
        input: bound[0],
      }),
    );
  } else {
    ctx.echo(t("system.echo.paramAdded", { name, kind: kindText(d.kind), value: showParam(d, row.default) }));
  }
}

/**
 * `Remove` — one parameter, by name or id, as ONE step that also takes it out
 * of every named configuration.
 *
 * ⚠⚠ **Refused while a formula reads it, naming the formulas** — `COMPPARAM
 * Remove`'s rule for its reason: the formula would be left reading a parameter
 * that is not there, holding its default with nothing saying why.
 *
 * ⚠ The graph input it drove keeps the number it had; nothing regenerates.
 */
async function remove(ctx: CommandContext, def: SystemDefinition): Promise<void> {
  const res = await ctx.getString({
    prompt: t("system.prompt.paramRemove"),
    validate: (v) => (findParameter(def, v) ? null : t("system.validate.noSuchParameter", { name: v.trim() })),
  });
  if (res.kind !== "string") return;
  const p = findParameter(def, res.value)!;
  const readers = formulaReaders(def, p.id);
  if (readers.length) {
    ctx.echo(
      t("compparam.refuse.readByFormula", {
        label: nameOf(p),
        readers: readers.map((r) => paramLabel(draft(def, r))).join(", "),
      }),
      "error",
    );
    return;
  }
  const kept = { ...def, parameters: def.parameters.filter((x) => x.id !== p.id) };
  const configs = configurationsOf(def).map((c) => ({
    name: c.name,
    values: Object.fromEntries(Object.entries(c.values).filter(([k]) => k !== p.id)),
  }));
  const after = configurationsOf(def).length ? withConfigurations(kept, configs) : kept;
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Remove parameter ${p.id}`));
  ctx.echo(t("system.echo.paramRemoved", { name: nameOf(p) }));
}

const NUMERIC_EDIT_FIELDS = ["Name", "Kind", "Range", "Default", "Scope", "Formula", "Drives", "Show", "Hide"] as const;
const STRING_EDIT_FIELDS = ["Name", "Kind", "Default", "Scope", "Drives", "Show", "Hide"] as const;
const SIMPLE_EDIT_FIELDS = ["Name", "Default", "Scope", "Drives", "Show", "Hide"] as const;

/** `Edit` — pick one parameter, then which field to change in one undoable step. */
async function edit(ctx: CommandContext, def: SystemDefinition): Promise<void> {
  const picked = await ctx.getString({
    prompt: t("system.prompt.paramEdit"),
    validate: (v) => (findParameter(def, v) ? null : t("system.validate.noSuchParameter", { name: v.trim() })),
  });
  if (picked.kind !== "string") return;
  const p = findParameter(def, picked.value)!;
  const d = declaredParameters(asDefinition(def)).find((x) => x.id === p.id)!;
  const numeric = isNumericKind(d.kind);
  const strKind = isStringKind(d.kind);

  const which = await ctx.getString({
    prompt: t("system.prompt.paramField", { name: nameOf(p) }),
    keywords: numeric ? [...NUMERIC_EDIT_FIELDS] : strKind ? [...STRING_EDIT_FIELDS] : [...SIMPLE_EDIT_FIELDS],
    validate: () => t(numeric ? "system.validate.paramField" : "system.validate.paramFieldSimple"),
  });
  if (which.kind === "cancelled") return;
  const field = which.kind === "keyword" ? which.keyword : which.value;

  switch (field) {
    case "Name":
      return editName(ctx, def, p);
    case "Kind":
      return editKind(ctx, def, p, d);
    case "Range":
      return editRange(ctx, def, p, d);
    case "Default":
      return editDefault(ctx, def, p, d);
    case "Scope":
      return editScope(ctx, def, p);
    case "Formula":
      return editFormula(ctx, def, p);
    case "Drives":
      return editDrives(ctx, def, p, d);
    case "Show":
    case "Hide":
      return editVisible(ctx, def, p, d, field === "Show");
  }
}

async function editName(ctx: CommandContext, def: SystemDefinition, p: SystemParameter): Promise<void> {
  const was = nameOf(p);
  const res = await ctx.getString({
    prompt: t("system.prompt.paramName"),
    ...(p.name ? { defaultValue: p.name } : {}),
    validate: (v) => {
      const s = v.trim();
      if (!s) return t("system.validate.paramNameEmpty");
      const clash = findParameter(def, s);
      return clash && clash.id !== p.id ? t("system.validate.paramNameTaken", { name: s }) : null;
    },
  });
  if (res.kind !== "string") return;
  const name = res.value.trim();
  const after = replaceParam(def, p.id, (row) => ({ ...row, name }));
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  ctx.echo(t("system.echo.paramRenamed", { was, name }));
}

async function editKind(
  ctx: CommandContext,
  def: SystemDefinition,
  p: SystemParameter,
  d: DeclaredParameter,
): Promise<void> {
  const label = nameOf(p);
  const k = isStringKind(d.kind) ? await askStringKind(ctx, label, d.kind) : await askKind(ctx, label, d.kind);
  if (k === null) return;
  if (k === d.kind) {
    ctx.echo(t("compparam.echo.alreadyKind", { label, kind: kindText(k) }));
    return;
  }
  if (k === "integer" && (typeof p.default !== "number" || !Number.isInteger(p.default))) {
    ctx.echo(t("compparam.refuse.notWhole", { label, value: showParam(d, p.default) }), "error");
    return;
  }
  if (k !== "length" && typeof p.formula === "string" && parsedFormula(p.formula)?.marks) {
    ctx.echo(t("compparam.refuse.kindMarks", { label }), "error");
    return;
  }
  let nextChoices = p.choices;
  if (k === "choice" && !nextChoices?.length) {
    const listRes = await ctx.getString({ prompt: t("system.prompt.paramChoices") });
    if (listRes.kind === "cancelled") return;
    if (listRes.kind === "string") {
      nextChoices = listRes.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  const after = replaceParam(def, p.id, (row) => ({
    ...row,
    kind: k,
    ...(k === "choice" && nextChoices?.length ? { choices: nextChoices } : {}),
  }));
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  ctx.echo(t("compparam.echo.kindSet", { label, kind: kindText(k) }));
}

async function editRange(
  ctx: CommandContext,
  def: SystemDefinition,
  p: SystemParameter,
  d: DeclaredParameter,
): Promise<void> {
  const at = isDerivedParameter(def, p.id) ? { ...d, default: resolvedValues(def)[p.id] ?? d.default } : d;
  const next = await askRange(ctx, at);
  if (next === null) return;
  const after = replaceParam(def, p.id, (row) => {
    const { range: _old, ...rest } = row;
    void _old;
    return Object.keys(next).length ? { ...rest, range: next } : rest;
  });
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  const label = nameOf(p);
  const r = rangeText(next, (v) => showParam(d, v));
  if (r) ctx.echo(t("compparam.echo.ranged", { label, range: r }));
  else ctx.echo(t("compparam.echo.unranged", { label }));
}

async function editDefault(
  ctx: CommandContext,
  def: SystemDefinition,
  p: SystemParameter,
  d: DeclaredParameter,
): Promise<void> {
  const name = nameOf(p);
  if (isDerivedParameter(def, p.id)) {
    ctx.echo(t("system.refuse.defaultIsDerived", { name, formula: shownFormula(def, p.id)! }), "error");
    return;
  }
  const value = await askOne(ctx, d, p.default);
  if (value === null) return;
  const after = replaceParam(def, p.id, (row) => ({ ...row, default: value }));
  if (p[VALUE_FIELD] === undefined) {
    if (!commitFlex(ctx, def, after, `Edit parameter ${p.id}`)) return;
  } else {
    ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  }
  ctx.echo(t("system.echo.paramDefaultSet", { name, value: showParam(d, value) }));
}

async function editScope(ctx: CommandContext, def: SystemDefinition, p: SystemParameter): Promise<void> {
  const name = nameOf(p);
  const current = p.scope === "type" ? "Type" : "Instance";
  const res = await ctx.getString({
    prompt: t("system.prompt.paramScope", { name, current }),
    keywords: [...SCOPE_WORDS],
    defaultValue: current,
    validate: () => t("system.validate.paramScope"),
  });
  if (res.kind === "cancelled") return;
  const nextScope = (res.kind === "keyword" ? res.keyword : res.value) === "Type" ? "type" : "instance";
  const after = replaceParam(def, p.id, (row) => ({ ...row, scope: nextScope }));
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  ctx.echo(t("system.echo.paramScopeSet", { name, scope: scopeText(nextScope) }));
}

async function editFormula(ctx: CommandContext, def: SystemDefinition, p: SystemParameter): Promise<void> {
  const name = nameOf(p);
  const view = asDefinition(def);
  const current = typeof p.formula === "string" ? p.formula : undefined;
  const shownNow = shownFormula(def, p.id);
  const res = await ctx.getString({
    prompt: shownNow
      ? t("compparam.prompt.formulaCurrent", { label: name, current: shownNow })
      : t("compparam.prompt.formula", { label: name }),
    keywords: ["Clear"],
    ...(shownNow ? { defaultValue: shownNow } : {}),
    validate: (v) => {
      const r = resolveFormula(view, p.id, v);
      return r.ok ? null : problemText(view, r.problem);
    },
  });
  if (res.kind === "cancelled") return;

  if (res.kind === "keyword") {
    if (!current) {
      ctx.echo(t("compparam.echo.noFormula", { label: name }));
      return;
    }
    const resolved = resolvedValues(def)[p.id] ?? p.default;
    const after = replaceParam(def, p.id, (row) => {
      const { formula: _f, [VALUE_FIELD]: _v, ...rest } = row;
      void _f;
      void _v;
      return { ...rest, default: resolved };
    });
    if (!commitFlex(ctx, def, after, `Edit parameter ${p.id}`)) return;
    const d = declaredParameters(asDefinition(after)).find((x) => x.id === p.id)!;
    ctx.echo(t("system.echo.paramFormulaCleared", { name, value: showParam(d, resolved) }));
    return;
  }

  const r = resolveFormula(view, p.id, res.value);
  if (!r.ok) return;
  if (r.stored === current) {
    ctx.echo(t("compparam.echo.alreadyFormula", { label: name, formula: formulaText(view, r.stored) }));
    return;
  }
  const withStored = replaceParam(def, p.id, (row) => {
    const { [VALUE_FIELD]: _v, ...rest } = row;
    void _v;
    return { ...rest, formula: r.stored };
  });
  const configs = configurationsOf(withStored).map((c) => ({
    name: c.name,
    params: undefined,
    values: Object.fromEntries(Object.entries(c.values).filter(([k]) => k !== p.id)),
  }));
  const cleaned = configurationsOf(withStored).length
    ? withConfigurations(withStored, configs.map(({ name: cn, values }) => ({ name: cn, values })))
    : withStored;
  const resolved = resolvedValues(cleaned)[p.id] ?? p.default;
  const after = replaceParam(cleaned, p.id, (row) => ({ ...row, default: resolved }));
  if (!commitFlex(ctx, def, after, `Edit parameter ${p.id}`)) return;
  const d = declaredParameters(asDefinition(after)).find((x) => x.id === p.id)!;
  ctx.echo(
    t("system.echo.paramFormulaSet", {
      name,
      formula: formulaText(asDefinition(after), r.stored),
      value: showParam(d, resolved),
    }),
  );
}

async function editDrives(
  ctx: CommandContext,
  def: SystemDefinition,
  p: SystemParameter,
  d: DeclaredParameter,
): Promise<void> {
  const name = nameOf(p);
  const graph = ctx.drawing.nodeGraph();
  const taken = new Set(
    def.parameters.filter((x) => x.id !== p.id).map(drivesOf).filter((k): k is string => k !== undefined),
  );
  const inputs = Object.entries(graphParameters(graph)).filter(([k]) => !taken.has(k));
  for (const [key, value] of inputs) ctx.echo(t("system.echo.paramInput", { id: key, value: String(value) }));
  const pick = await ctx.getString({
    prompt: t("system.prompt.paramInput"),
    keywords: ["None"],
    defaultValue: drivesOf(p) ?? "None",
    validate: (v) => {
      const hit = inputs.find(([k]) => k.toLowerCase() === v.trim().toLowerCase());
      if (!hit) return t("system.validate.paramInput", { text: v.trim() });
      if (typeof hit[1] !== typeof p.default) {
        return t("system.validate.paramInputType", {
          input: hit[0],
          actual: typeof hit[1],
          name,
          expected: kindText(d.kind),
        });
      }
      return null;
    },
  });
  if (pick.kind === "cancelled") return;
  if (pick.kind === "keyword") {
    const after = replaceParam(def, p.id, (row) => {
      const { [DRIVES_FIELD]: _old, ...rest } = row;
      void _old;
      return rest as SystemParameter;
    });
    ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
    ctx.echo(t("system.echo.paramDrivesCleared", { name }));
    return;
  }
  const bound = inputs.find(([k]) => k.toLowerCase() === pick.value.trim().toLowerCase())!;
  const after = replaceParam(def, p.id, (row) => ({ ...row, [DRIVES_FIELD]: bound[0] }));
  if (!commitFlex(ctx, def, after, `Edit parameter ${p.id}`)) return;
  ctx.echo(t("system.echo.paramDrivesSet", { name, input: bound[0] }));
}

function editVisible(
  ctx: CommandContext,
  def: SystemDefinition,
  p: SystemParameter,
  d: DeclaredParameter,
  on: boolean,
): void {
  const name = nameOf(p);
  if (d.visible === on) {
    ctx.echo(t(on ? "compparam.echo.alreadyShown" : "compparam.echo.alreadyHidden", { label: name }));
    return;
  }
  const after = replaceParam(def, p.id, (row) => {
    const { visible: _old, ...rest } = row;
    void _old;
    return (on === isNumericKind(d.kind) ? rest : { ...rest, visible: on }) as SystemParameter;
  });
  ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `Edit parameter ${p.id}`));
  ctx.echo(t(on ? "system.echo.paramShown" : "system.echo.paramHidden", { name }));
}
