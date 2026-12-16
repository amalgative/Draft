import { t, tPlural } from "../../i18n/t";
import {
  effectiveParams,
  exposedParameters,
  formulaOf,
  isDerived,
  paramLabel,
  rangeProblem,
  type DeclaredParameter,
  type RefParams,
} from "../../engine/scene/component";
import { isParametricDefinition, type BlockDefinition, type ParamValue } from "../../engine/scene/block";
import type { BlockRefEntity } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";
import { formulaText } from "../../engine/scene/componentFormula";
import { fmtAng, fmtLen } from "../format";
import { parseAngle } from "../../engine/units/units";

/**
 * §17.6's PER-INSTANCE PARAMETERS — asking for them, and changing them after.
 *
 * > *"A block reference carries a position, a rotation and a scale; a component
 * > reference carries those plus its parameter values, and regenerates its
 * > contents from the definition's graph when they change."*
 *
 * ⚠⚠ **This is `ATTEDIT`'s shape on purpose, and `ATTEDIT` is the precedent that
 * decided there is a command here at all.** §17.6 names no command for changing
 * an instance's values, and without one the feature would be write-once at
 * `INSERT` — parameters a drafter could set and never turn, which is not what
 * *"regenerates… when they change"* describes. An attribute is the same kind of
 * thing one layer over: a per-instance override of something the definition
 * declared. It got a command; so does this.
 *
 * ⚠ The asking is SHARED between `INSERT` and `COMPEDIT` for the reason
 * `askAttributes` gives about itself: otherwise the two differ in the small ways
 * that matter — which value Enter takes, and whether an unanswered parameter is
 * stored at all.
 */

/**
 * Ask for one value per EXPOSED parameter, defaulting to what is in force.
 *
 * Returns null when the drafter cancels — a half-answered set is not a set.
 *
 * ⚠ The CURRENT value wins over the definition's default, so re-editing a
 * reference shows what it says now rather than what it was born with.
 *
 * ⚠⚠ **Only the exposed ones, and a HIDDEN parameter keeps what it had.** This
 * used to rebuild the overrides from nothing, which was harmless while every
 * declared parameter was asked; once some are not, starting from nothing would
 * silently put every hidden one back to its default on the next `COMPEDIT`.
 * The answers are laid over the reference's own overrides instead.
 */
export async function askParameters(
  ctx: CommandContext,
  def: BlockDefinition,
  ref: RefParams,
): Promise<Record<string, ParamValue> | null> {
  const now = effectiveParams(def, ref);
  /**
   * ⚠ What each parameter would be WITHOUT an override — the chosen
   * configuration over the declared default, not the declared default alone.
   * Comparing to the bare default would drop an answer that matched it while a
   * configuration said otherwise, and the configuration's value would then
   * show through as if the drafter had typed it.
   */
  const baseline = effectiveParams(def, { state: ref.state });
  const out: Record<string, ParamValue> = { ...(ref.params ?? {}) };
  const derived: DeclaredParameter[] = [];
  for (const p of exposedParameters(def)) {
    /**
     * ⚠⚠ **A DERIVED parameter is not asked** — `.amsys` §3.2: *"not
     * typeable"*. Asking and then ignoring the answer would be the silent
     * refusal the owner's rule forbids; it is SAID instead, below, once its
     * inputs are answered. An override it carries from before its formula
     * existed is dropped: it has nothing left to mean.
     */
    if (isDerived(def, p.id)) {
      derived.push(p);
      delete out[p.id];
      continue;
    }
    const value = now[p.id] ?? p.default;
    const answer = await askOne(ctx, p, value);
    if (answer === null) return null;
    // ⚠ Only what DIFFERS is stored — the same sparseness `askAttributes`
    // keeps, and what makes a default the definition later changes reach
    // every instance that never overrode it.
    if (answer !== baseline[p.id]) out[p.id] = answer;
    else delete out[p.id];
  }
  if (derived.length) {
    const inForce = effectiveParams(def, { ...ref, params: out });
    for (const p of derived) {
      ctx.echo(
        t("component.echo.derived", {
          name: paramLabel(p),
          value: showParam(p, inForce[p.id]),
          formula: formulaText(def, formulaOf(def, p.id)!),
        }),
      );
    }
  }
  return out;
}

/**
 * One parameter, asked in the shape its TYPE deserves, under the name a
 * drafter reads — never the `n4.value` key, which names a box in the editor.
 *
 * ⚠⚠ A number goes through `getValue`, not `getString`, and that is not a
 * detail: `getValue` is where units and arithmetic live, so a drafter can answer
 * a radius with `=1200 / 3` and a length in the drawing's units. Reading it as
 * text would take the string and lose both, silently.
 */
export function parseScaledUnitNumber(text: string): number | null {
  const s = text.trim();
  if (!s) return null;
  const stripped = s
    .replace(/\s*(?:sq|cu)?\s*(?:mm|cm|m|km|in|ft|yd|mi)?\s*(?:[²³]|\^[23])?\s*$/i, "")
    .replace(/\s+(?:sq|cu)\s*$/i, "")
    .trim();
  if (!stripped) return null;
  const n = Number(stripped);
  return Number.isFinite(n) ? n : null;
}

async function askAreaOrVolume(
  ctx: CommandContext,
  p: DeclaredParameter,
  value: number,
): Promise<number | null> {
  const name = paramLabel(p);
  const shown = showParam(p, value);
  const res = await ctx.getString({
    prompt: t("component.prompt.value", { name, current: shown }),
    defaultValue: shown,
    validate: (text) => {
      if (text.trim() === shown) return null;
      const n = parseScaledUnitNumber(text);
      if (n === null) return t("system.validate.number");
      return rangeProblem(p, n, (x) => showParam(p, x));
    },
  });
  if (res.kind === "cancelled") return null;
  if (res.kind !== "string" || res.value.trim() === shown) return value;
  return parseScaledUnitNumber(res.value) ?? value;
}

export async function askOne(
  ctx: CommandContext,
  p: DeclaredParameter,
  value: ParamValue,
): Promise<ParamValue | null> {
  const name = paramLabel(p);
  if (typeof value === "number" && p.kind === "angle") return askAngle(ctx, p, value);
  if (typeof value === "number" && (p.kind === "area" || p.kind === "volume")) {
    return askAreaOrVolume(ctx, p, value);
  }
  if (typeof value === "number") {
    const res = await ctx.getValue({
      // ⚠ The default SHOWN the way the kind is typed — a length in the
      // drawing's own format, so `<3'-0">` is something to retype verbatim —
      // while Enter takes the exact stored number, never the rounded text.
      prompt: t("component.prompt.value", { name, current: showParam(p, value) }),
      defaultValue: value,
      // ⚠ REFUSED and re-asked rather than clamped: a drafter typing 50 into a
      // 20-to-40 door at a prompt can be told, and quietly getting 40 would be
      // a number they did not type. The palette clamps because it cannot say.
      // An integer's 2.5 is refused the same way, for the same reason.
      validate: (v) => rangeProblem(p, v, (x) => showParam(p, x)),
    });
    if (res.kind === "cancelled") return null;
    return res.kind === "value" ? res.value : value;
  }
  if (typeof value === "boolean") {
    const current = value ? "Yes" : "No";
    const res = await ctx.getString({
      prompt: t("component.prompt.yesNo", { name, current }),
      keywords: ["Yes", "No"],
      defaultValue: current,
      validate: () => t("compparam.validate.yesNo"),
    });
    if (res.kind === "cancelled") return null;
    if (res.kind === "keyword") return res.keyword === "Yes";
    return value;
  }
  if (p.kind === "choice" && p.choices?.length) {
    const choices = p.choices;
    const res = await ctx.getString({
      prompt: t("component.prompt.text", { name, current: value }),
      keywords: [...choices],
      defaultValue: value,
      validate: (v) =>
        choices.some((c) => c.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("system.validate.choice", { choices: choices.join(", ") }),
    });
    if (res.kind === "cancelled") return null;
    const raw = res.kind === "keyword" ? res.keyword : res.kind === "string" ? res.value.trim() : value;
    return choices.find((c) => c.toLowerCase() === raw.toLowerCase()) ?? raw;
  }
  if (p.kind === "material") {
    const mats = typeof ctx.drawing?.materials === "function" ? ctx.drawing.materials() : [];
    const res = await ctx.getString({
      prompt: t("component.prompt.text", { name, current: value }),
      defaultValue: value,
    });
    if (res.kind === "cancelled") return null;
    if (res.kind !== "string") return value;
    const typed = res.value.trim();
    const hit = mats.find(
      (m) => m.id.toLowerCase() === typed.toLowerCase() || m.name.toLowerCase() === typed.toLowerCase(),
    );
    return hit ? hit.id : res.value;
  }
  const res = await ctx.getString({
    prompt: t("component.prompt.text", { name, current: value }),
    defaultValue: value,
  });
  if (res.kind === "cancelled") return null;
  return res.kind === "string" ? res.value : value;
}

/**
 * A parameter's value as a drafter reads it: a `length` in the drawing's
 * length format, an `angle` in its angle format, `area`/`volume` with unit
 * exponent suffix, anything else as it is.
 *
 * ⚠ An angle parameter holds DEGREES — what a `number` node feeds an `angle`
 * node's `degrees` input — and `fmtAng` takes the engine's radians, so the
 * conversion is here and nowhere else on the way out.
 */
function formatExponentValue(v: number, kind: "area" | "volume"): string {
  const n = Number(v.toFixed(6));
  return kind === "area" ? `${n}²` : `${n}³`;
}

export function showParam(p: DeclaredParameter, v: ParamValue): string {
  if (typeof v !== "number") return String(v);
  if (p.kind === "length") return fmtLen(v);
  if (p.kind === "angle") return fmtAng((v * Math.PI) / 180);
  if (p.kind === "area" || p.kind === "volume") return formatExponentValue(v, p.kind);
  return String(v);
}

/**
 * An `angle` parameter, asked in §8.1's angle syntax — `45`, `45d30'`,
 * `0.785r`, `50g`, a bearing — and stored in degrees.
 *
 * ⚠⚠ **A STRING request, not `getAngle`, and not `getValue`.** `getValue`
 * reads `45d30'` as nothing and `0.785r` as nothing. `getAngle` reads them —
 * and then measures the answer from the UCS, adds a picked point's bearing
 * about a base point this prompt does not have, and has no `validate`, so a
 * range could not be refused where it was typed. `parseAngle` is the parser
 * `getAngle` itself uses; this is that parser without the frame.
 *
 * ⚠ **Enter keeps the EXACT value.** The default is shown formatted, at the
 * drawing's angle precision, so parsing it back would store 33.33 for a
 * 33.333… that the drafter did not touch — an override nobody typed. The shown
 * text therefore means "unchanged".
 */
async function askAngle(
  ctx: CommandContext,
  p: DeclaredParameter,
  value: number,
): Promise<number | null> {
  const name = paramLabel(p);
  const shown = showParam(p, value);
  const degrees = (text: string): number | null => {
    const r = parseAngle(text);
    return r === null ? null : (r * 180) / Math.PI;
  };
  const res = await ctx.getString({
    prompt: t("component.prompt.value", { name, current: shown }),
    defaultValue: shown,
    validate: (text) => {
      if (text.trim() === shown) return null;
      const d = degrees(text);
      if (d === null) return t("component.validate.angle", { name });
      return rangeProblem(p, d, (x) => showParam(p, x));
    },
  });
  if (res.kind !== "string") return res.kind === "cancelled" ? null : value;
  if (res.value.trim() === shown) return value;
  return degrees(res.value) ?? value;
}

/** The one component reference in the selection, or a reason there is not one. */
function pickComponent(
  ctx: CommandContext,
): { ref: BlockRefEntity; def: BlockDefinition } | null {
  const chosen = [...ctx.drawing.selected]
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is BlockRefEntity => e?.type === "blockref");
  if (chosen.length !== 1) {
    ctx.echo(t("component.refuse.selectOne"), "error");
    return null;
  }
  const ref = chosen[0];
  const def = ctx.drawing.block(ref.definitionId);
  if (!def) {
    ctx.echo(t("att.refuse.definitionMissing"), "error");
    return null;
  }
  if (!isParametricDefinition(def) || !Object.keys(def.params ?? {}).length) {
    // ⚠ NAMED rather than silently doing nothing. An ordinary block has no
    // parameters to turn, and the drafter needs to be told that here — where the
    // absence is — rather than left wondering why nothing was asked.
    ctx.echo(t("component.refuse.notComponent", { name: def.name }), "error");
    return null;
  }
  return { ref, def };
}

export const componentEditCommand: CommandDef = {
  id: "block.compedit",
  title: "Component Edit",
  aliases: ["compedit"],
  async run(ctx) {
    const found = pickComponent(ctx);
    if (!found) return;
    const { ref, def } = found;
    const exposed = exposedParameters(def);
    if (!exposed.length) {
      // ⚠ NAMED rather than asking nothing and echoing a change that was not
      // made. The parameters exist; none is shown, and COMPPARAM is how one is.
      ctx.echo(t("component.refuse.noneExposed", { name: def.name }), "error");
      return;
    }
    // ⚠ NAMED for the same reason: every shown parameter is set by a formula,
    // so there is nothing to ask and a "changed" echo would be a lie.
    if (exposed.every((p) => isDerived(def, p.id))) {
      ctx.echo(t("component.refuse.allDerived", { name: def.name }), "error");
      return;
    }
    const values = await askParameters(ctx, def, ref);
    if (!values) return;
    // ⚠⚠ One MODIFY, so §17.5's rule holds without this command knowing about
    // it: the reference's contents are derived from its parameters, so changing
    // them regenerates everything the instance draws — and rolling the modify
    // back restores all of it, however much there was.
    const next: BlockRefEntity = { ...ref, params: values };
    if (!Object.keys(values).length) delete next.params;
    ctx.modify([ref], [next], "Component parameters");
    // ⚠ The EXPOSED ones, by the name the drafter was asked in. Echoing the
    // hidden parameters back would print what the prompts took care not to.
    const inForce = effectiveParams(def, { ...ref, params: values });
    // ⚠ The value is formatted FIRST, by its kind, and the pair is then the
    // same `label = value` form it always was — no prose, only a format. (The
    // census reads a call inside a template as words; this is not that.)
    const pair = (p: DeclaredParameter) => {
      const value = showParam(p, inForce[p.id]);
      return `${paramLabel(p)} = ${value}`;
    };
    const shown = exposed.map(pair).join(", ");
    ctx.echo(tPlural("component.echo.set", exposed.length, {
      name: def.name,
      pairs: shown,
    }));
  },
};
