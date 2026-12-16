import { t, tPlural } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import {
  declaredParameters,
  effectiveParams,
  formulaOf,
  isDerived,
  isNumericKind,
  paramLabel,
  parsedFormula,
  type DeclaredParameter,
} from "../../engine/scene/component";
import type { BlockDefinition, ParamKind, ParamSchema, ParamValue } from "../../engine/scene/block";
import {
  cycleText,
  formulaProblem,
  formulaText,
  readersOf,
  resolveFormula,
  unconsumedParameters,
  withFormula,
  type FormulaProblem,
} from "../../engine/scene/componentFormula";
import {
  declareParameter,
  definitionsLosing,
  graphParameters,
  instancesLosing,
  undeclareParameter,
} from "../../engine/scene/componentRedeclare";
import { constraintParameters } from "../../engine/scene/componentConstraints";
import { RestoreCommand } from "../../engine/commands/restoreCommand";
import { tableRowOf } from "../../engine/version/versionLog";
import type { CommandContext, CommandDef } from "../types";
import { askOne, showParam } from "./componentCommands";
import { chosen, writeDefinition } from "./stateCommands";

/**
 * `COMPPARAM` — name a component's parameter, show or hide it, give it a range
 * or a kind; DECLARE a node input as one, or stop declaring one.
 *
 * ⚠⚠ **The first `.amsys` command, under a component's name.** `.amsys` §8 has
 * `PARAM` — *"add, edit, remove a parameter"* — for a document kind Draft does
 * not have yet. This is that verb for a §17.6 component: §3.1's `name`,
 * `visible`, `range` and `kind`, and — since 2026-09-23's second slice — `Add`
 * and `Remove`, which make the definition's list AUTHORED
 * (`BlockDefinition.explicitParams`). A component nobody has run either on
 * keeps the derived rule: every node input is a parameter.
 *
 * ⚠ `Add` sits at the FIRST prompt, beside the parameter names, because what
 * it takes is a node input that is not a parameter yet — there is nothing to
 * pick first. `Remove` sits with the other verbs on one parameter.
 *
 * ⚠ **One command with keywords**, for `COMPSTATE`'s reason: `VIEW` and `UCS`
 * name, save, rename and delete through one command, and this is the same
 * family of gesture — several small changes to one named thing.
 *
 * ⚠ It takes the definition from a SELECTED reference, like `COMPEDIT`,
 * `COMPSTATE` and `BALIGN`. A drafter pointing at the door is pointing at its
 * definition, and every door in the drawing changes with it — which is the
 * point: how a parameter is presented is the component's, not the instance's.
 */
export const componentParamCommand: CommandDef = {
  id: "block.compparam",
  title: "Component Parameter",
  aliases: ["compparam"],
  async run(ctx) {
    // ⚠ A component declaring NOTHING is still accepted here, and nowhere
    // else: `Add` is the only way an emptied authored list gets a parameter.
    const found = chosen(ctx, true);
    if (!found) return;
    const { ref, def } = found;
    const all = declaredParameters(def);

    // ⚠ Said FIRST when the list is authored, because it changes what BCLOSE
    // will do, and nothing else on screen says so.
    if (def.explicitParams) ctx.echo(t("compparam.echo.explicit", { name: def.name }));
    // ⚠ LISTED first, hidden ones included. A drafter cannot name what they
    // cannot see, and a hidden parameter is by definition not on any other
    // surface — this is the one place it can be found.
    const now = effectiveParams(def, ref);
    for (const p of all) {
      echoRow(ctx, p, now[p.id] ?? p.default);
      echoFormula(ctx, def, p, now[p.id] ?? p.default);
    }
    /**
     * ⚠ `.amsys` §3.2's WARNING, not an error: a parameter nothing reads —
     * no wire and no formula — is usually a leftover, and most often a
     * formula's input the author has not named in the formula yet.
     */
    const idle = unconsumedParameters(def);
    if (idle.length) {
      ctx.echo(tPlural("compparam.echo.noConsumer", idle.length, { names: idle.map(paramLabel).join(", ") }));
    }

    const which = await ctx.getString({
      prompt: t("compparam.prompt.which"),
      keywords: ["Add"],
      validate: (v) => (find(all, v) ? null : t("compparam.validate.unknown", { text: v.trim(), name: def.name })),
    });
    if (which.kind === "keyword") return add(ctx, def);
    if (which.kind !== "string") return;
    const p = find(all, which.value)!;

    const res = await ctx.getValue({
      prompt: t("compparam.prompt.action", { label: paramLabel(p) }),
      // ⚠ `Range` and `Kind` only for a NUMBER. Offering either on a Yes/No
      // and refusing after would be a keyword that exists to say no.
      keywords: isNumericKind(p.kind)
        ? ["Name", "Show", "Hide", "Range", "Kind", "Formula", "Reset", "Remove"]
        : ["Name", "Show", "Hide", "Reset", "Remove"],
    });
    if (res.kind !== "keyword") return;
    switch (res.keyword) {
      case "Name":
        return rename(ctx, def, all, p);
      case "Show":
      case "Hide":
        return show(ctx, def, p, res.keyword === "Show");
      case "Range":
        return range(ctx, def, p);
      case "Kind":
        return kind(ctx, def, p);
      case "Formula":
        return formula(ctx, def, p);
      case "Reset":
        return reset(ctx, def, p);
      case "Remove":
        return remove(ctx, def, p);
    }
  },
};

/** A parameter by its id or its author's name, ignoring case. */
function find(all: readonly DeclaredParameter[], text: string): DeclaredParameter | undefined {
  const s = text.trim().toLowerCase();
  if (!s) return undefined;
  return all.find((p) => p.id.toLowerCase() === s) ?? all.find((p) => p.name?.toLowerCase() === s);
}

/**
 * One line of the listing.
 *
 * ⚠ Four whole `ctx.echo(t(…))` calls with their parameters written out, not
 * one call over a chosen key and a spread object. `echoInventory` recognises a
 * keyed echo by its call form and `placeholdersAgree` reads the parameters
 * statically; a helper returning the string defeated the first and a spread
 * defeated the second — both measured on this function's first version.
 */
function echoRow(ctx: CommandContext, p: DeclaredParameter, current: DeclaredParameter["default"]): void {
  const label = paramLabel(p);
  const id = p.id;
  const value = showParam(p, current);
  const range = rangeText(p.range, (v) => showParam(p, v));
  if (p.visible && range) ctx.echo(t("compparam.echo.row.shownRange", { label, id, value, range }));
  else if (p.visible) ctx.echo(t("compparam.echo.row.shown", { label, id, value }));
  else if (range) ctx.echo(t("compparam.echo.row.hiddenRange", { label, id, value, range }));
  else ctx.echo(t("compparam.echo.row.hidden", { label, id, value }));
}

/**
 * A DERIVED parameter's formula, under its row — and, when the formula does
 * not work today, why, as an error: the value above is then its default, and
 * would otherwise read as the formula's answer.
 */
function echoFormula(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter, current: ParamValue): void {
  const stored = formulaOf(def, p.id);
  if (!stored || !isDerived(def, p.id)) return;
  const label = paramLabel(p);
  ctx.echo(t("compparam.echo.formulaRow", { label, formula: formulaText(def, stored) }));
  const problem = formulaProblem(def, p.id);
  if (problem) {
    ctx.echo(
      t("compparam.echo.formulaBroken", { label, value: showParam(p, current), why: problemText(def, problem) }),
      "error",
    );
  }
}

/**
 * Why a formula will not do, as one sentence — a `validate` answer at the
 * prompt, and the reason under a listed formula that stopped working.
 *
 * ⚠⚠ **A cycle is NAMED**, parameter by parameter in the order the formulas
 * read (`.amsys` §3.2): "Width → Opening → Width", never "circular".
 */
export function problemText(def: BlockDefinition, problem: FormulaProblem): string {
  switch (problem.kind) {
    case "syntax":
      return t("compparam.formula.syntax");
    case "unknown":
      return t("compparam.formula.unknown", { name: problem.name, component: def.name });
    case "notNumber":
      return t("compparam.formula.notNumber", { name: problem.name });
    case "marks":
      return t("compparam.formula.marks");
    case "cycle":
      return t("compparam.formula.cycle", { cycle: cycleText(def, problem.path) });
  }
}

/**
 * A range in words, or null when there is none. Shared with `BCLOSE`'s report.
 *
 * ⚠ `show` formats each end the way the parameter is typed — `showParam` —
 * so a length's range reads in the drawing's units.
 */
export function rangeText(
  r: DeclaredParameter["range"],
  show: (v: number) => string | number = (v) => v,
): string | null {
  if (!r) return null;
  if (r.min !== undefined && r.max !== undefined) {
    return t("compparam.range.both", { min: show(r.min), max: show(r.max) });
  }
  if (r.min !== undefined) return t("compparam.range.min", { min: show(r.min) });
  if (r.max !== undefined) return t("compparam.range.max", { max: show(r.max) });
  return null;
}

/**
 * The definition with one parameter's presentation replaced.
 *
 * ⚠ SPARSE: an entry that says nothing is removed, and so is a map with no
 * entries — a component set up and then reset writes exactly what one never
 * set up writes, which is what keeps the owner's default rule the rule for it.
 */
function withSchema(def: BlockDefinition, id: string, entry: ParamSchema): BlockDefinition {
  const map: Record<string, ParamSchema> = { ...(def.paramSchema ?? {}) };
  if (Object.keys(entry).length) map[id] = entry;
  else delete map[id];
  const out: BlockDefinition = { ...def, paramSchema: map };
  if (!Object.keys(map).length) delete out.paramSchema;
  return out;
}

/** One entry, copied so it can be changed — `ParamSchema` is read-only everywhere else. */
type Entry = {
  name?: string;
  visible?: boolean;
  range?: { min?: number; max?: number };
  kind?: string;
  formula?: string;
};
const entryOf = (def: BlockDefinition, id: string): Entry => ({ ...(def.paramSchema?.[id] ?? {}) });

/**
 * Why `name` cannot name parameter `id`, or null when it can.
 *
 * ⚠ Unique against every OTHER parameter's name and id, ignoring case,
 * because this command finds a parameter by either — a name equal to
 * another's id would make the next `COMPPARAM` pick the wrong one.
 *
 * ⚠⚠ **And not a prefix of `Add`.** The first prompt offers `Add` beside the
 * names, and a keyword matches by prefix BEFORE any name is looked at — so a
 * parameter named "A" would open `Add` every time the drafter typed its name.
 * An existing one named that way is still reachable by its id.
 */
function nameProblem(all: readonly DeclaredParameter[], id: string, name: string): string | null {
  const lower = name.toLowerCase();
  if ("add".startsWith(lower)) return t("compparam.validate.nameIsKeyword", { name });
  const clash = all.some(
    (o) => o.id !== id && (o.id.toLowerCase() === lower || o.name?.toLowerCase() === lower),
  );
  return clash ? t("compparam.validate.nameTaken", { name }) : null;
}

async function rename(
  ctx: CommandContext,
  def: BlockDefinition,
  all: readonly DeclaredParameter[],
  p: DeclaredParameter,
): Promise<void> {
  const res = await ctx.getString({
    prompt: p.name
      ? t("compparam.prompt.nameCurrent", { id: p.id, current: p.name })
      : t("compparam.prompt.name", { id: p.id }),
    ...(p.name ? { defaultValue: p.name } : {}),
    validate: (v) => {
      const name = v.trim();
      if (!name) return t("compparam.validate.needsName");
      return nameProblem(all, p.id, name);
    },
  });
  if (res.kind !== "string") return;
  const name = res.value.trim();
  writeDefinition(ctx, def, withSchema(def, p.id, { ...entryOf(def, p.id), name }), `Name parameter ${p.id}`);
  ctx.echo(t("compparam.echo.named", { id: p.id, name }));
}

function show(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter, on: boolean): void {
  const label = paramLabel(p);
  if (p.visible === on) {
    ctx.echo(t(on ? "compparam.echo.alreadyShown" : "compparam.echo.alreadyHidden", { label }));
    return;
  }
  const entry = entryOf(def, p.id);
  // ⚠ Stored only where it DIFFERS from the owner's rule, so showing a number
  // (or hiding text) that had been flipped the other way removes the field
  // rather than writing the rule down a second time.
  if (on === isNumericKind(p.kind)) delete entry.visible;
  else entry.visible = on;
  // ⚠ CANONICAL ENGLISH undo labels — they go into the version log.
  writeDefinition(ctx, def, withSchema(def, p.id, entry), `${on ? "Show" : "Hide"} parameter ${p.id}`);
  // ⚠ "Instances keep their values" is said because it is the question a
  // drafter hiding a parameter has: nothing is reset, and showing it again
  // brings every instance's own value back into view.
  ctx.echo(t(on ? "compparam.echo.shown" : "compparam.echo.hidden", { label }));
}

async function range(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): Promise<void> {
  // ⚠ A DERIVED parameter's default is its formula's answer at the defaults —
  // the stored one is only its fallback, and could be a number it no longer has.
  const at = isDerived(def, p.id) ? { ...p, default: effectiveParams(def, {})[p.id] ?? p.default } : p;
  const next = await askRange(ctx, at);
  if (next === null) return;
  const entry = entryOf(def, p.id);
  if (Object.keys(next).length) entry.range = next;
  else delete entry.range;
  writeDefinition(ctx, def, withSchema(def, p.id, entry), `Range parameter ${p.id}`);
  const label = paramLabel(p);
  const r = rangeText(next, (v) => showParam(p, v));
  // ⚠ Existing instances outside the new range are NOT moved into it. The
  // range governs what is typed and dragged from now on; rewriting values a
  // drafter already set would change drawings nobody is looking at.
  if (r) ctx.echo(t("compparam.echo.ranged", { label, range: r }));
  else ctx.echo(t("compparam.echo.unranged", { label }));
}

/**
 * Both ends of a range for `p`, around its default — `{}` for none at all,
 * null for a cancel. Shared by `Range` and `Add`.
 */
export async function askRange(
  ctx: CommandContext,
  p: DeclaredParameter,
): Promise<{ min?: number; max?: number } | null> {
  const d = p.default as number;
  const shown = (v: number) => showParam(p, v);
  const min = await bound(ctx, p.range?.min, shown, "compparam.prompt.min", "compparam.prompt.minCurrent", (v) =>
    v > d ? t("compparam.validate.minAboveDefault", { value: shown(d) }) : null,
  );
  if (min === null) return null;
  /**
   * ⚠⚠ No "the largest cannot be below the smallest" check, and there WAS one
   * until a mutant removed it and every test passed. It cannot fire: the
   * smallest is refused above the default and the largest below it, so
   * min ≤ default ≤ max already holds by the time this is asked. A refusal
   * nothing can reach is a translated sentence nobody will ever read.
   */
  const max = await bound(ctx, p.range?.max, shown, "compparam.prompt.max", "compparam.prompt.maxCurrent", (v) =>
    v < d ? t("compparam.validate.maxBelowDefault", { value: shown(d) }) : null,
  );
  if (max === null) return null;
  return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
}

/**
 * One end of a range: a number, `None` for an open end, or Enter for what it is.
 *
 * Returns `undefined` for an open end and null for a cancel — two different
 * absences, and conflating them would turn Escape into "no limit".
 *
 * ⚠ The current end is SHOWN the way the parameter is typed (a length in the
 * drawing's units), and Enter takes the exact stored number.
 */
async function bound(
  ctx: CommandContext,
  current: number | undefined,
  shown: (v: number) => string,
  bare: StringKey,
  withCurrent: StringKey,
  check: (v: number) => string | null,
): Promise<number | undefined | null> {
  const res = await ctx.getValue({
    prompt: current !== undefined ? t(withCurrent, { current: shown(current) }) : t(bare),
    // ⚠ `None` is safe as a keyword HERE and would not be at the name prompt:
    // a keyword matches by prefix, so a parameter named "No" would have
    // cleared itself. A number cannot be a prefix of a word.
    keywords: ["None"],
    ...(current !== undefined ? { defaultValue: current } : {}),
    validate: check,
  });
  if (res.kind === "cancelled") return null;
  if (res.kind === "keyword") return undefined;
  return res.value;
}

function reset(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): void {
  // ⚠ A FORMULA survives a reset: it is not presentation, and what the
  // echo lists as reset is the name, the kind and the range. `Formula`
  // then `Clear` takes one away.
  const f = def.paramSchema?.[p.id]?.formula;
  const bare = withSchema(def, p.id, f ? { formula: f } : {});
  writeDefinition(ctx, def, bare, `Reset parameter ${p.id}`);
  // ⚠ Says WHICH way the owner's rule left it, because that is the part a
  // drafter cannot predict: a reset number reappears and reset text vanishes.
  const back = declaredParameters(bare).find((x) => x.id === p.id)!;
  ctx.echo(
    t(back.visible ? "compparam.echo.reset.shown" : "compparam.echo.reset.hidden", {
      label: paramLabel(back),
    }),
  );
}

/* ── .amsys §3.1's kind, and an AUTHORED list ─────────────────────────── */

/**
 * The typed word for each NUMERIC kind — canonical in every language, like
 * every keyword. Text and Yes/No are not offered: a default's type already
 * says those, and a number cannot become either.
 */
const KIND_WORDS: readonly (readonly [string, ParamKind])[] = [
  ["Number", "number"],
  ["Length", "length"],
  ["Angle", "angle"],
  ["Integer", "integer"],
  ["Area", "area"],
  ["Volume", "volume"],
];
const STRING_KIND_WORDS: readonly (readonly [string, ParamKind])[] = [
  ["Text", "text"],
  ["Material", "material"],
  ["Choice", "choice"],
  ["SystemRef", "system-reference"],
];
const wordOf = (k: ParamKind): string =>
  [...KIND_WORDS, ...STRING_KIND_WORDS].find(([, v]) => v === k)?.[0] ?? "Number";

/** A kind in the drafter's language, with its article: "a length", "une longueur". */
export function kindText(k: ParamKind): string {
  switch (k) {
    case "number":
      return t("compparam.kind.number");
    case "length":
      return t("compparam.kind.length");
    case "angle":
      return t("compparam.kind.angle");
    case "integer":
      return t("compparam.kind.integer");
    case "area":
      return t("compparam.kind.area");
    case "volume":
      return t("compparam.kind.volume");
    case "text":
      return t("compparam.kind.text");
    case "yes/no":
      return t("compparam.kind.yesNo");
    case "material":
      return t("compparam.kind.material");
    case "choice":
      return t("compparam.kind.choice");
    case "system-reference":
      return t("compparam.kind.systemReference");
  }
}

/** Ask which numeric kind; Enter keeps `current`. Null on a cancel. */
export async function askKind(ctx: CommandContext, label: string, current: ParamKind): Promise<ParamKind | null> {
  const res = await ctx.getString({
    prompt: t("compparam.prompt.kind", { label, current: wordOf(current) }),
    keywords: KIND_WORDS.map(([w]) => w),
    defaultValue: wordOf(current),
    // ⚠ Anything typed that is not a keyword reaches here, and nothing else
    // is an answer: the keywords are the whole vocabulary.
    validate: () => t("compparam.validate.kind"),
  });
  if (res.kind === "cancelled") return null;
  const word = res.kind === "keyword" ? res.keyword : res.value;
  return KIND_WORDS.find(([w]) => w === word)?.[1] ?? current;
}

/** Ask which string kind (`Text`, `Material`, `Choice`, `SystemRef`). Null on cancel. */
export async function askStringKind(ctx: CommandContext, label: string, current: ParamKind): Promise<ParamKind | null> {
  const res = await ctx.getString({
    prompt: t("compparam.prompt.kind", { label, current: wordOf(current) }),
    keywords: STRING_KIND_WORDS.map(([w]) => w),
    defaultValue: wordOf(current),
    validate: () => t("compparam.validate.kind"),
  });
  if (res.kind === "cancelled") return null;
  const word = res.kind === "keyword" ? res.keyword : res.value;
  return STRING_KIND_WORDS.find(([w]) => w === word)?.[1] ?? current;
}

/** The kind as an ENTRY stores it: nothing where the default's type already says it. */
function storedKind(entry: Entry, k: ParamKind): Entry {
  const out = { ...entry };
  if (k === "number" || k === "text" || k === "yes/no") delete out.kind;
  else out.kind = k;
  return out;
}

/**
 * Refuse `integer` for a number whose default is not whole — said here, and
 * true when it was.
 *
 * ⚠ The echo is a whole `ctx.echo(t(…))` with its key written out, not a
 * returned sentence echoed by the caller: `echoInventory` recognises a keyed
 * echo by its call form, and a variable in that position reads as unkeyed.
 */
function refusedNotWhole(ctx: CommandContext, p: DeclaredParameter, k: ParamKind): boolean {
  if (k !== "integer" || typeof p.default !== "number" || Number.isInteger(p.default)) return false;
  ctx.echo(t("compparam.refuse.notWhole", { label: paramLabel(p), value: showParam(p, p.default) }), "error");
  return true;
}

/**
 * `Kind` — say what a number MEANS: a length, an angle, an integer, or just a
 * number. It changes how every surface asks for it and shows it; it changes
 * no stored value.
 *
 * ⚠ An `integer` whose default is not whole is REFUSED rather than rounded.
 * Rounding would move every instance that never overrode it — a change to
 * the drawing made by a command that only says what a number is.
 */
async function kind(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): Promise<void> {
  const label = paramLabel(p);
  const k = await askKind(ctx, label, p.kind);
  if (k === null) return;
  if (k === p.kind) {
    ctx.echo(t("compparam.echo.alreadyKind", { label, kind: kindText(k) }));
    return;
  }
  if (refusedNotWhole(ctx, p, k)) return;
  // ⚠ A formula with a foot or inch mark is a LENGTH's formula only — so a
  // kind that would make its marks mean nothing (or minutes) is refused
  // until the formula is changed. The same rule `Formula` enforces.
  const f = formulaOf(def, p.id);
  if (k !== "length" && f && parsedFormula(f)?.marks) {
    ctx.echo(t("compparam.refuse.kindMarks", { label }), "error");
    return;
  }
  writeDefinition(ctx, def, withSchema(def, p.id, storedKind(entryOf(def, p.id), k)), `Kind parameter ${p.id}`);
  ctx.echo(t("compparam.echo.kindSet", { label, kind: kindText(k) }));
}

/**
 * `Add` — declare one node input as a parameter: which input, its kind, a
 * name, its default and a range, then ONE undoable write.
 *
 * ⚠⚠ **This makes the list AUTHORED** (`declareParameter`): from now on
 * `BCLOSE` declares nothing by itself. On a component that never had a list,
 * that changes nothing today — the derived rule has already declared every
 * input, so there is nothing to add until a `Remove` or a new node.
 *
 * ⚠ An added Yes/No or text is SHOWN, which the owner's rule would not do:
 * the author has just asked for this one by name, and a parameter declared
 * and then invisible on every surface would read as `Add` having failed.
 */
async function add(ctx: CommandContext, def: BlockDefinition): Promise<void> {
  const available = {
    ...(def.graph ? graphParameters(def.graph) : {}),
    ...constraintParameters(def.constraints),
  };
  const inputs = Object.entries(available).filter(([k]) => !(k in (def.params ?? {})));
  if (!inputs.length) {
    ctx.echo(t("compparam.echo.nothingToAdd", { name: def.name }));
    return;
  }
  // ⚠ Each input LABELLED as it would be as a parameter — the socket its wire
  // drives, beside its node — so the drafter can tell `n4.value` is the width.
  const candidates = declaredParameters({ ...def, params: Object.fromEntries(inputs), paramSchema: undefined });
  for (const c of candidates) {
    ctx.echo(t("compparam.echo.candidate", { label: paramLabel(c), id: c.id, value: String(c.default) }));
  }
  const pick = await ctx.getString({
    prompt: t("compparam.prompt.input"),
    validate: (v) =>
      findInput(candidates, v) ? null : t("compparam.validate.notInput", { text: v.trim(), name: def.name }),
  });
  if (pick.kind !== "string") return;
  const base = findInput(candidates, pick.value)!;

  let k: ParamKind = base.kind;
  if (base.kind === "number") {
    const asked = await askKind(ctx, base.id, "number");
    if (asked === null) return;
    if (refusedNotWhole(ctx, base, asked)) return;
    k = asked;
  }

  const all = declaredParameters(def);
  const named = await ctx.getString({
    prompt: t("compparam.prompt.addName", { id: base.id }),
    defaultValue: "",
    validate: (v) => (v.trim() ? nameProblem(all, base.id, v.trim()) : null),
  });
  if (named.kind !== "string") return;
  const name = named.value.trim();

  let entry: Entry = storedKind(name ? { name } : {}, k);
  if (!isNumericKind(k)) entry.visible = true;

  // ⚠ Asked THROUGH the parameter as it will be declared, so the default is
  // typed and shown by its kind and name — the same prompt `INSERT` will ask.
  const draft = (value: typeof base.default, e: Entry) =>
    declaredParameters(declareParameter(def, base.id, value, e)).find((x) => x.id === base.id)!;
  const value = await askOne(ctx, draft(base.default, entry), base.default);
  if (value === null) return;

  if (isNumericKind(k)) {
    const limit = await askYesNo(ctx, t("compparam.prompt.addRange", { label: name || base.id, current: "No" }));
    if (limit === null) return;
    if (limit) {
      const r = await askRange(ctx, draft(value, entry));
      if (r === null) return;
      if (Object.keys(r).length) entry = { ...entry, range: r };
    }
  }

  const next = declareParameter(def, base.id, value, entry);
  writeDefinition(ctx, def, next, `Add parameter ${base.id}`);
  const p = declaredParameters(next).find((x) => x.id === base.id)!;
  ctx.echo(
    t("compparam.echo.added", {
      label: paramLabel(p),
      id: p.id,
      name: def.name,
      kind: kindText(p.kind),
      value: showParam(p, p.default),
    }),
  );
}

/** A node input by its key, ignoring case. */
function findInput(all: readonly DeclaredParameter[], text: string): DeclaredParameter | undefined {
  const s = text.trim().toLowerCase();
  return s ? all.find((p) => p.id.toLowerCase() === s) : undefined;
}

/** Yes or No, Enter for No. Null on a cancel. */
export async function askYesNo(ctx: CommandContext, prompt: string): Promise<boolean | null> {
  const res = await ctx.getString({
    prompt,
    // ⚠ The CANONICAL keywords, matching every other Yes/No prompt in Draft.
    keywords: ["Yes", "No"],
    defaultValue: "No",
    validate: () => t("compparam.validate.yesNo"),
  });
  if (res.kind === "cancelled") return null;
  return res.kind === "keyword" && res.keyword === "Yes";
}

/**
 * `Remove` — stop declaring one parameter, as ONE undoable step with what it
 * costs placed instances.
 *
 * ⚠⚠ **Instances holding their OWN value for it lose that value**, in every
 * space and inside other definitions that place the component — `BCLOSE`'s
 * rule for a parameter whose node is gone, for `BCLOSE`'s reason: a value
 * kept inert comes back to life the moment the parameter is declared again,
 * applied to something the drafter set months ago. Everything else draws as
 * it did: the default stays in the graph (`undeclareParameter`).
 *
 * ⚠ One `RestoreCommand` carrying the definition, the definitions that place
 * it, and the instances, so Ctrl+Z brings the parameter and every value for it
 * back together — and §18's log records the whole change, which a
 * command-local undo would not.
 */
function remove(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): void {
  /**
   * ⚠⚠ REFUSED while a formula names it, and the formulas are named. Removing
   * it would leave `Width` reading a parameter that is not there — held at its
   * default with nothing on screen saying why — and the freed id is one
   * `NODEADD` may hand out again.
   */
  const readers = readersOf(def, p.id);
  if (readers.length) {
    ctx.echo(
      t("compparam.refuse.readByFormula", { label: paramLabel(p), readers: readers.map(paramLabel).join(", ") }),
      "error",
    );
    return;
  }
  const after = undeclareParameter(def, p.id);
  const gone = new Set([p.id]);
  const refs = instancesLosing(ctx.drawing, def.id, gone);
  const nested = definitionsLosing(ctx.drawing, def.id, gone);
  const row = (b: BlockDefinition) => tableRowOf("block", { ...b });
  ctx.history.execute(
    new RestoreCommand(
      ctx.drawing,
      { before: refs.before, after: refs.after },
      { before: [def, ...nested.before].map(row), after: [after, ...nested.after].map(row) },
      `Remove parameter ${p.id}`,
    ),
  );
  ctx.echo(t("compparam.echo.removed", { label: paramLabel(p), name: def.name }));
  const dropped = refs.after.length + nested.count;
  if (dropped) ctx.echo(tPlural("bclose.echo.overridesDropped", dropped, { name: def.name }), "error");
  const lost = (def.configurations ?? []).filter((c) => p.id in c.params).map((c) => c.name);
  if (lost.length) {
    ctx.echo(tPlural("bclose.echo.configurationsLost", lost.length, { names: lost.join(", ") }));
  }
}

/* ── .amsys §3.1's formula ────────────────────────────────────────────── */

/**
 * `Formula` — set a parameter by other parameters of the same component
 * (`Opening + 2*Frame`), or `Clear` one.
 *
 * ⚠⚠ **Refused at the prompt, by name**: a name that is not a parameter, one
 * that is not a number, a cycle (named, `Width → Opening → Width`), and a
 * foot or inch mark outside a length's formula. The drafter retypes; nothing
 * half-set is stored.
 *
 * ⚠⚠ **Instances lose their OWN value for it**, in every space and inside
 * other definitions, as ONE undoable step with the definition — `Remove`'s
 * rule for `Remove`'s reason. A value kept inert would come back to life the
 * day the formula is cleared, applied to a door the drafter set last year.
 *
 * ⚠ `Clear` is a keyword, and a keyword matches by prefix — so a formula that
 * is nothing but a parameter named `C` would read as `Clear`. `=C` gets past
 * it: a leading `=` is accepted and dropped.
 */
async function formula(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): Promise<void> {
  const label = paramLabel(p);
  const current = formulaOf(def, p.id);
  const shownNow = current ? formulaText(def, current) : undefined;
  const res = await ctx.getString({
    prompt: shownNow
      ? t("compparam.prompt.formulaCurrent", { label, current: shownNow })
      : t("compparam.prompt.formula", { label }),
    keywords: ["Clear"],
    ...(shownNow ? { defaultValue: shownNow } : {}),
    validate: (v) => {
      const r = resolveFormula(def, p.id, v);
      return r.ok ? null : problemText(def, r.problem);
    },
  });
  if (res.kind === "keyword") return clearFormula(ctx, def, p);
  if (res.kind !== "string") return;
  const r = resolveFormula(def, p.id, res.value);
  if (!r.ok) return;
  if (r.stored === current) {
    ctx.echo(t("compparam.echo.alreadyFormula", { label, formula: formulaText(def, r.stored) }));
    return;
  }
  const after = withFormula(def, p.id, r.stored);
  const gone = new Set([p.id]);
  const refs = instancesLosing(ctx.drawing, def.id, gone);
  const nested = definitionsLosing(ctx.drawing, def.id, gone);
  const row = (b: BlockDefinition) => tableRowOf("block", { ...b });
  ctx.history.execute(
    new RestoreCommand(
      ctx.drawing,
      { before: refs.before, after: refs.after },
      { before: [def, ...nested.before].map(row), after: [after, ...nested.after].map(row) },
      `Formula parameter ${p.id}`,
    ),
  );
  const now = declaredParameters(after).find((x) => x.id === p.id)!;
  ctx.echo(
    t("compparam.echo.formulaSet", {
      label,
      formula: formulaText(after, r.stored),
      value: showParam(now, now.default),
    }),
  );
  const dropped = refs.after.length + nested.count;
  if (dropped) {
    ctx.echo(tPlural("compparam.echo.formulaOverrides", dropped, { name: def.name, label }), "error");
  }
}

/**
 * `Clear` — the parameter is typeable again, at the value its formula gave
 * at the defaults (`withFormula`), so nothing moves.
 */
function clearFormula(ctx: CommandContext, def: BlockDefinition, p: DeclaredParameter): void {
  const label = paramLabel(p);
  if (!formulaOf(def, p.id)) {
    ctx.echo(t("compparam.echo.noFormula", { label }));
    return;
  }
  const after = withFormula(def, p.id, undefined);
  writeDefinition(ctx, def, after, `Clear formula ${p.id}`);
  const now = declaredParameters(after).find((x) => x.id === p.id)!;
  ctx.echo(t("compparam.echo.formulaCleared", { label, value: showParam(now, now.default) }));
}
