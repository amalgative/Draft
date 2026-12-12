import type { CommandContext, CommandDef } from "../types";
import { BY_LAYER, type Entity, type Inherited } from "../../engine/scene/entity";
import { editableFields, type EditableField, type Field } from "../../engine/scene/properties";
import { STANDARD_LINETYPES, STANDARD_LINEWEIGHTS } from "../../engine/scene/linetype";
import { onOffPrompt } from "../format";
import { t, tPlural } from "../../i18n/t";
import { namedTables } from "../../engine/scene/plotStyle";

/**
 * PROPERTIES / CHPROP — editing what the Properties palette edits, by typing
 * (spec.md §11.1, §11.4; `plan.md` Phase C).
 *
 * **It exists because the palette was a large executable surface with no command
 * ids at all.** §11.1's first line requires every executable action to be in the
 * registry, and Phase C's audit found the palette breaking it far more widely
 * than the six drafting toggles ever did: colour, linetype, lineweight and every
 * geometry field — a circle's radius, an arc's angles, a solid's height, an
 * array's column count — could be changed by clicking and by nothing else. None
 * could be typed, none could be bound, and nothing driving Draft could reach any
 * of them.
 *
 * **It reads the SAME table the palette reads.** `editableFields` is a pure
 * entity → fields list, so the command and the panel cannot offer different
 * properties or apply them differently — which is the whole reason that table
 * moved out of `ui/` and into the engine when this was written. Two
 * implementations of "what can be edited on a circle" is precisely the shape of
 * defect this project keeps finding; one table with two surfaces is the fix that
 * does not need remembering.
 *
 * **Geometry fields are offered only when the selection is HOMOGENEOUS.** A
 * circle and a text object have no field in common, and applying a circle's
 * field list to a text entity would be the panel's own latent bug rather than a
 * feature to copy. Appearance is offered always, because every entity has it.
 */

/**
 * A field's keyword: its label, made typeable.
 *
 * ⚠⚠ **`f.label`, NEVER `t(f.labelKey)` — that is the whole of the ruling of
 * 2026-08-22.** A French drafter reads *Angle de départ* in the palette and
 * types `Startangle` here, exactly as command names and prompt keywords already
 * work; resolving the key would change what every existing macro types the day
 * somebody switched language, and it is a one-word edit away.
 *
 * ⚠ **EXPORTED for its guard.** `propertiesKeyword.test.ts` calls it under
 * `fr-FR` and asserts the answer is unchanged — a source-level check on this
 * line could be satisfied by a comment, and this cannot.
 */
export const keywordFor = (f: Field): string => f.label.replace(/[^A-Za-z]/g, "");

/**
 * The appearance properties every entity has — the conventional CHPROP list, minus the
 * ones Draft has no field for.
 *
 * LAYER is deliberately NOT here. `CHLAYER` already does it, with layer
 * validation, a frozen-layer refusal and a default of the current layer; a
 * second half-implementation beside it would be the thing this command exists to
 * remove.
 */
// §13.1b's per-entity plot style is APPEARANCE, not geometry — it works
// "exactly as §7.1 does for color", so it belongs beside colour and is offered
// for a MIXED selection like the other three. Putting it with the geometry rows
// would hide it behind the homogeneous-selection guard for no reason.
const APPEARANCE = ["Color", "LType", "LWeight", "PStyle"] as const;

/**
 * The drafter's NAME for one of those four, for reading.
 *
 * ⚠⚠ **The keyword and the name share a spelling and must not share a string.**
 * `APPEARANCE`'s entries are TYPED — they are matched against `res.keyword` and
 * stay canonical in every language. This is the same property named inside a
 * sentence, and it reuses `propPanel.*` because the Properties panel already
 * names these four rows and two key sets for one vocabulary is drift.
 */
const appearanceName = (which: string): string =>
  t(
    which === "Color"
      ? "propPanel.color"
      : which === "LType"
        ? "propPanel.linetype"
        : which === "LWeight"
          ? "propPanel.lineweight"
          : "propPanel.plotStyle",
  );

export const propertiesCommand: CommandDef = {
  id: "modify.properties",
  title: "Properties",
  aliases: ["properties", "pr", "props", "chprop", "ddmodify"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!entities.length) return;

    for (;;) {
      // Re-read every round: the previous edit replaced these entities, and
      // holding the originals would apply each change to a stale copy — so two
      // edits in one run would leave only the second.
      const current = entities
        .map((e) => ctx.drawing.get(e.id))
        .filter((x): x is Entity => x !== undefined);
      if (!current.length) return;

      const kinds = new Set(current.map((e) => e.type));
      const fields = kinds.size === 1 ? editableFields(current[0]) : [];
      const keywords = [...APPEARANCE, ...fields.map(keywordFor)];

      const res = await ctx.getString({
        // ⚠ Two whole sentences rather than one with an optional clause: the
        // comma before "mixed types" is punctuation and belongs to the
        // language (rule 3 in `t.ts`).
        prompt: tPlural(
          kinds.size > 1 ? "prop.prompt.whichMixed" : "prop.prompt.which",
          current.length,
        ),
        keywords,
      });
      if (res.kind !== "keyword") return;

      const field = fields.find((f) => keywordFor(f) === res.keyword);
      const done = field
        ? await applyField(ctx, current, field)
        : await applyAppearance(ctx, current, res.keyword);
      if (!done) return;
    }
  },
};

/** One geometry field, applied to every selected entity as ONE undo step. */
async function applyField(
  ctx: CommandContext,
  entities: readonly Entity[],
  field: EditableField,
): Promise<boolean> {
  // The CURRENT value as the default, so Enter is "leave it" and the drafter can
  // see what they are changing — which is most of what the palette gives them
  // and is the part a prompt can give back.
  const asked = await askFor(ctx, field, entities[0]);
  if (asked === null) return false;

  const after: Entity[] = [];
  let refused = 0;
  for (const e of entities) {
    // Narrowed per kind so each setter takes the type it declares. The union is
    // what makes that check happen at compile time rather than at the moment a
    // drafter types a pattern name into a radius.
    const next =
      field.kind === "number"
        ? field.set(e, asked as number)
        : field.kind === "choice"
          ? field.set(e, asked as string)
          : field.kind === "text"
            ? field.set(e, asked as string)
            : field.set(e, asked as boolean);
    // Null means the value is not expressible — a negative radius, a zero
    // length. The palette puts the box back; a command says so and changes
    // nothing, which is the same decision reported rather than shown.
    if (next) after.push(next);
    else refused++;
  }

  if (after.length) {
    ctx.modify(
      entities.filter((e) => after.some((a) => a.id === e.id)),
      after,
      // ⚠⚠ `field.label`, canonical — an UNDO label. `session.ts` appends it to
      // the version log and `net/applyIncoming.ts` carries it across the
      // collaboration seam, so two drafters in two languages must record the
      // same word for one commit (the ruling of 2026-08-21).
      `Change ${field.label.toLowerCase()}`,
    );
  }
  if (refused) {
    // ⚠ `tPlural`, not `n === 1`: French is SINGULAR at zero. And `t(labelKey)`
    // because an echo is read, never typed — the keyword above is the identity.
    ctx.echo(
      tPlural("prop.echo.refused", refused, { label: t(field.labelKey) }),
      "error",
    );
  } else {
    ctx.echo(
      tPlural("prop.echo.set", after.length, {
        label: t(field.labelKey),
        value: shownValue(field, asked),
      }),
    );
  }
  return true;
}

/**
 * Ask for one field's next value, in the shape that field takes.
 *
 * ⚠ **Three kinds, three prompts, and none of them is a number box for a name.**
 * `Field` was numeric-only until §14 gap 8's palette needed a pattern and a
 * background mask; this is the command half of that widening, and §11.1's rule
 * is the reason it is not optional — a palette row with no typeable equivalent
 * is unbindable and invisible to anything driving Draft that is not a hand.
 *
 * Null means the drafter backed out.
 */
async function askFor(
  ctx: CommandContext,
  field: EditableField,
  sample: Entity,
): Promise<number | string | boolean | null> {
  if (field.kind === "number") {
    const shown = field.get(sample);
    const res = await ctx.getValue({
      // ⚠ `{label}` is the object of a PREPOSITION, not the object of "Enter".
      // *"Entrez angle de départ"* wants an article that agrees with the noun,
      // and no one string can carry both *l'* and *la* — rule 1 in `t.ts`.
      prompt: t("prop.prompt.value", {
        label: t(field.labelKey),
        current: round(shown),
      }),
      defaultValue: shown,
    });
    return res.kind === "value" ? res.value : null;
  }

  if (field.kind === "choice") {
    const current = field.get(sample);
    const label = field.options.find((o) => o.value === current)?.label ?? current;
    const res = await ctx.getString({
      // ⚠⚠ The `<default>` is the canonical OPTION LABEL, not its translation:
      // §8.1 says a default must be retypeable verbatim, and `keywords` below
      // is the same canonical list. Only the FIELD's name is display here.
      prompt: t("prop.prompt.value", { label: t(field.labelKey), current: label }),
      keywords: field.options.map((o) => o.label),
      defaultValue: label,
      validate: (v) =>
        field.options.some((o) => o.label.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("properties.validate.oneOf", { options: field.options.map((o) => o.label).join(", ") }),
    });
    if (res.kind === "cancelled") return null;
    const typed = res.kind === "keyword" ? res.keyword : res.value.trim();
    return (
      field.options.find((o) => o.label.toLowerCase() === typed.toLowerCase())?.value ?? null
    );
  }

  if (field.kind === "text") {
    // ⚠ Free text, so the DEFAULT is what is there and there is no keyword list
    // to offer — the field's own `set` decides what the string means and refuses
    // what it cannot hold, exactly as a number row refuses a negative radius.
    // `placeholder` is shown for an empty value, because a prompt reading
    // `<>` cannot be told apart from one that failed to read anything.
    const current = field.get(sample);
    const res = await ctx.getString({
      prompt: t("prop.prompt.value", {
        label: t(field.labelKey),
        current:
          current === ""
            ? (field.placeholderKey ? t(field.placeholderKey) : field.placeholder) ??
              t("prop.placeholder.none")
            : current,
      }),
      defaultValue: current,
    });
    if (res.kind !== "string") return null;
    return res.value.trim();
  }

  const on = field.get(sample);
  const res = await ctx.getValue({
    // ⚠ The subject is the row's translated name; the two clauses are keyed
    // beside `onoff.action.show`/`hide`, which the assembler already resolves.
    prompt: onOffPrompt(
      t(field.labelKey),
      on,
      t("onoff.action.turnOn"),
      t("onoff.action.turnOff"),
    ),
    keywords: ["ON", "OFf"],
    defaultValue: on ? 0 : 1,
  });
  if (res.kind === "cancelled") return null;
  return res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
}

/** What to echo back — a rounded number, a drafter's word, or on/off. */
function shownValue(field: Field, v: number | string | boolean): string {
  if (field.kind === "number") return String(round(v as number));
  if (field.kind === "choice") {
    return field.options.find((o) => o.value === v)?.label ?? String(v);
  }
  return v ? t("prop.value.on") : t("prop.value.off");
}

/** Colour, linetype or lineweight, on every selected entity. */
async function applyAppearance(
  ctx: CommandContext,
  entities: readonly Entity[],
  which: string,
): Promise<boolean> {
  const patch = await appearanceValue(ctx, which, entities);
  if (!patch) return false;
  ctx.modify(entities, entities.map((e) => withAppearance(e, patch)), `Change ${which.toLowerCase()}`);
  // ⚠⚠ `which` is the KEYWORD the drafter typed — "Color", "LType",
  // "LWeight", "PStyle" — and echoing it raw put a typed token on screen.
  // The four NAMES reuse `propPanel.*`, which already names these same rows.
  ctx.echo(
    tPlural("prop.echo.appearanceSet", entities.length, { label: appearanceName(which) }),
  );
  return true;
}

/** The three fields every entity has, whatever it is. */
interface Appearance {
  color?: Inherited<string>;
  linetype?: string;
  lineweight?: Inherited<number>;
  /** §13.1b. `undefined` here means "no change"; ByLayer REMOVES the field. */
  plotStyle?: string | undefined;
  /** Set when `plotStyle` is deliberately being cleared back to ByLayer. */
  clearPlotStyle?: boolean;
}

/**
 * Appearance belongs to `EntityBase`, so a patch applies to any entity — spelled
 * with one cast because spreading over a twenty-member union widens `type` to
 * the whole union, and TypeScript cannot see that a patch touching none of the
 * discriminants left it alone.
 */
const withAppearance = (e: Entity, p: Appearance): Entity => {
  const { clearPlotStyle, ...patch } = p;
  // ByLayer REMOVES the field rather than storing the word: absence is what
  // `EntityBase.plotStyle` says means ByLayer, and a drawing that has overridden
  // and un-overridden must read identically to one that never did.
  return { ...e, ...patch, ...(clearPlotStyle ? { plotStyle: undefined } : {}) } as Entity;
};

/** Every plot style name in the drawing, across its tables, deduped and sorted. */
function plotStyleNames(ctx: CommandContext): string[] {
  const seen = new Set<string>();
  for (const t of namedTables(ctx.drawing.plotStyleTables())) for (const st of t.styles) seen.add(st.name);
  return [...seen].sort();
}

/**
 * What the selection AGREES this property is, or undefined when it varies.
 *
 * ⚠ **Found by driving.** Every prompt here opened `<ByLayer>` regardless of
 * what the objects actually were, so pressing Enter on a line already set to a
 * plot style silently RESET it — a prompt whose default is not the current
 * value is the "press Enter to close, but Enter cancels" defect wearing a
 * different coat. The palette beside it has always shown the shared value and
 * VARIES; the command showed neither.
 */
function sharedValue(
  entities: readonly Entity[],
  read: (e: Entity) => string | undefined,
): string | undefined {
  const first = read(entities[0]);
  return entities.every((e) => read(e) === first) ? first : undefined;
}

async function appearanceValue(
  ctx: CommandContext,
  which: string,
  entities: readonly Entity[],
): Promise<Appearance | null> {
  // A selection that disagrees has no current value to open with, so it falls
  // back to ByLayer — which is at least the value that means "stop overriding".
  const shown = (read: (e: Entity) => string | undefined) =>
    sharedValue(entities, read) ?? BY_LAYER;
  if (which === "Color") {
    const current = shown((e) => String(e.color));
    const res = await ctx.getString({
      prompt: t("prop.prompt.color", { current }),
      defaultValue: current,
      validate: (v) =>
        v.trim().toLowerCase() === BY_LAYER.toLowerCase() || /^#?[0-9a-f]{6}$/i.test(v.trim())
          ? null
          : t("prop.validate.color"),
    });
    if (res.kind !== "string") return null;
    const v = res.value.trim();
    return {
      color: v.toLowerCase() === BY_LAYER.toLowerCase() ? BY_LAYER : v.startsWith("#") ? v : `#${v}`,
    };
  }

  if (which === "PStyle") {
    // The names come from the DRAWING's tables, unioned: an entity assigned
    // "Faint" plots as Faint on any sheet whose table has one, which is how the
    // name-keyed lookup already works for a layer's assignment.
    const names = plotStyleNames(ctx);
    if (!names.length) {
      // Named rather than silent. A drawing with no tables has nothing to assign,
      // and "nothing happened" teaches that the property is broken.
      ctx.echo(t("prop.refuse.noPlotStyleTables"), "error");
      return null;
    }
    ctx.echo(t("prop.echo.plotStyleList", { names: [BY_LAYER, ...names].join(", ") }));
    const current = shown((e) => (e as { plotStyle?: string }).plotStyle ?? BY_LAYER);
    const res = await ctx.getString({
      prompt: t("prop.prompt.plotStyle", { current }),
      defaultValue: current,
      validate: (v) =>
        v.trim().toLowerCase() === BY_LAYER.toLowerCase() ||
        names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("prop.validate.noPlotStyle", { name: v.trim() }),
    });
    if (res.kind !== "string") return null;
    const typed = res.value.trim();
    return typed.toLowerCase() === BY_LAYER.toLowerCase()
      ? { clearPlotStyle: true }
      : { plotStyle: names.find((n) => n.toLowerCase() === typed.toLowerCase())! };
  }

  if (which === "LType") {
    const names = [BY_LAYER, ...STANDARD_LINETYPES.map((l) => l.name)];
    ctx.echo(t("style.echo.linetypes", { names: names.join(", ") }));
    const current = shown((e) => String(e.linetype));
    const res = await ctx.getString({
      prompt: t("style.prompt.linetype", { current }),
      defaultValue: current,
      validate: (v) =>
        names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("style.refuse.linetypeUnknown", { name: v.trim() }),
    });
    if (res.kind !== "string") return null;
    return { linetype: names.find((n) => n.toLowerCase() === res.value.trim().toLowerCase())! };
  }

  // Lineweight. A NUMBER in millimetres, or ByLayer — and the standard list is
  // echoed rather than enforced, because §7.3's plotted widths are a convention
  // and a drawing that needs 0.13 should not be told it is wrong.
  ctx.echo(t("prop.echo.lineweightList", { values: STANDARD_LINEWEIGHTS.join(", ") }));
  const currentWeight = shown((e) => String(e.lineweight));
  const res = await ctx.getString({
    prompt: t("prop.prompt.lineweight", { current: currentWeight }),
    defaultValue: currentWeight,
    validate: (v) =>
      v.trim().toLowerCase() === BY_LAYER.toLowerCase() || Number(v) >= 0
        ? null
        : t("prop.validate.lineweight"),
  });
  if (res.kind !== "string") return null;
  const v = res.value.trim();
  return { lineweight: v.toLowerCase() === BY_LAYER.toLowerCase() ? BY_LAYER : Number(v) };
}

/** Four places, trailing zeros dropped — a prompt default a drafter can retype. */
const round = (v: number): number => Math.round(v * 1e4) / 1e4;
