import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { ParamKind, ParamValue } from "../../engine/scene/block";
import { declaredParameters, isNumericKind, paramLabel, type DeclaredParameter } from "../../engine/scene/component";
import { graphParameters } from "../../engine/scene/componentRedeclare";
import { SystemEditCommand, flexEdit } from "../../engine/commands/systemCommands";
import type { SystemDefinition, SystemParameter } from "../../engine/system/systemDefinition";
import {
  asDefinition,
  drivesOf,
  findParameter,
  formulaReaders,
} from "../../engine/system/systemParameters";
import { configurationsOf } from "../../engine/system/flexHarness";
import { askOne, showParam } from "../block/componentCommands";
import { askKind, askRange, askYesNo, kindText } from "../block/componentParamCommand";
import { listParameters, nameOf, withConfigurations } from "./flexCommands";

/**
 * **PARAM — add a system parameter, or remove one** (*System Definition Spec*
 * §3.1, §8: *"`PARAM` — Add, edit, remove a parameter"*).
 *
 * ⚠⚠ **Add and Remove ONLY, and that is the smallest reading that makes §3.3
 * reachable, not the whole of §8's row.** The Parameters panel, `FLEX` and
 * `FLEXTEST` work on a system's parameters, and without this a system could
 * get one only from a file another program wrote. EDITING one — its name,
 * range, default, scope, formula or the input it drives — is §8's third verb
 * and is NOT built; it is an open question in `docs/internal/RELEASE.md`. Until then an
 * unpublished system's parameter is changed by removing and adding it.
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
      keywords: def.parameters.length ? ["Add", "Remove"] : ["Add"],
      defaultValue: "Add",
      validate: () => t("system.validate.paramVerb"),
    });
    if (res.kind === "cancelled") return;
    const verb = res.kind === "keyword" ? res.keyword : res.value;
    if (verb === "Remove") await remove(ctx, def);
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
  if (kind === "number") {
    const asked = await askKind(ctx, name, "number");
    if (asked === null) return;
    kind = asked;
  }
  // ⚠ A placeholder id while the questions are asked: the real handle is
  // minted only once the parameter exists, so a cancelled Add spends none.
  let row: SystemParameter = {
    id: "\0new",
    name,
    kind,
    scope: "instance",
    default: kind === "integer" && typeof start === "number" ? Math.round(start) : start,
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
