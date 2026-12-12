import { t } from "../../i18n/t";
import { makeText } from "../../engine/scene/entity";
import { evaluateField } from "../../engine/scene/textFields";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";
import type { TextFieldKind } from "../../engine/scene/textRuns";

/**
 * **FIELD — §8.2's fields, AUTHORED.** The half that had no command.
 *
 * ⚠⚠ **Everything else about fields shipped before this did**: the model on
 * `TextEntity`, the evaluator, the OPEN and template triggers, `UPDATEFIELD`,
 * and the DXF loss report. **Without this command the only way a field could
 * exist in a Draft drawing was to import somebody else's DXF** — a feature that
 * could be maintained but not created, which is a stranger state than not having
 * it at all.
 *
 * ⚠⚠ **THE KIND KEYWORDS ARE CODE, NOT CATALOGUE, and that is deliberate.**
 * `PromptState.keywords` is *"the keywords this prompt accepts, exactly as they
 * may be typed"* — the command line renders them verbatim. **Translating them
 * would tell a French drafter to type a word the parser rejects**, which is the
 * same rule that keeps `HELP` as `HELP`.
 *
 * ⚠ **And there is deliberately NO display noun for the four kinds.** A
 * translated *"sheet name"* beside the typed `SheetName` would be **two key
 * families for one word, each guarded for EXISTING and neither for AGREEING** —
 * a shape this repository has already shipped once, in a panel's label and its
 * command's title. *A word in one place cannot diverge from itself.*
 */

/**
 * ⚠⚠ **Keyed by the TYPE, not by the string.** §8.1's five length formats
 * shipped one door short because a `Record<string, T>` types the half that
 * cannot be wrong — the compiler checks the values and never the keys, so a new
 * `TextFieldKind` would be listed in the union and **unselectable here** with
 * nothing failing. Keyed this way, a fifth kind is a compile error in this file.
 */
const FIELD_KEYWORD: Record<TextFieldKind, string> = {
  date: "Date",
  filename: "Filename",
  sheetName: "SheetName",
  sheetNumber: "SheetNumber",
};

const KEYWORDS = Object.values(FIELD_KEYWORD);

/** The kind a typed word names, case-insensitively, or null. */
function kindFor(typed: string): TextFieldKind | null {
  const want = typed.trim().toLowerCase();
  for (const [kind, keyword] of Object.entries(FIELD_KEYWORD) as [TextFieldKind, string][]) {
    if (keyword.toLowerCase() === want) return kind;
  }
  return null;
}

export const fieldCommand: CommandDef = {
  id: "annotate.field",
  title: "Field",
  aliases: ["field"],

  async run(ctx) {
    const kindRes = await ctx.getString({
      prompt: t("field.prompt.kind"),
      keywords: KEYWORDS,
      // ⚠ `{keys}` stays canonical — it is the list of words to TYPE.
      validate: (v) => (kindFor(v) ? null : t("field.validate.kind", { keys: KEYWORDS.join(", ") })),
    });
    if (kindRes.kind === "cancelled") return;
    const kind =
      kindRes.kind === "keyword" ? kindFor(kindRes.keyword) : kindFor(kindRes.value);
    // ⚠ `validate` already refused anything else, so this cannot be null in
    // practice — but a non-null assertion here would be a claim about a
    // validator written somewhere else, so the command simply stops.
    if (!kind) return;

    const at = await ctx.getPoint({ prompt: t("field.prompt.point") });
    if (at.kind !== "point") return;

    /**
     * ⚠⚠ **The value is evaluated against the SAME context a refresh uses.**
     * `currentFieldContext` is the one place that knows which sheet the active
     * space is — *a field that read one thing when placed and another when
     * refreshed would be correct at both moments and differ between them.*
     */
    const fieldCtx = ctx.drawing.currentFieldContext(new Date());
    const value = evaluateField(kind, fieldCtx);

    /**
     * ⚠ The CURRENT text style and height, and **no prompts for justify, style,
     * height, wrap or rotation.**
     *
     * ⚠⚠ **A decision, not an oversight.** `TEXT` already asks those five, and
     * asking them again here would be a second implementation of the same
     * questions, free to drift from the first. **A placed field IS text** —
     * `PROPERTIES` and `TEXTEDIT` change all five afterwards, and the drafter
     * placing a title-block field wants it placed, not five questions.
     */
    const drafting = useSettingsStore.getState().drafting;
    const styleId = drafting.textStyle;
    const style = ctx.drawing.textStyle(styleId);
    const height = style.height > 0 ? style.height : drafting.textHeight;

    const text = makeText(
      ctx.nextId(),
      at.point,
      value,
      height,
      ctx.drawing.activeLayer,
      { styleId },
    );
    /**
     * ⚠ The field covers the WHOLE content, `[0, value.length)`. A run is a
     * RANGE into `content` and never a copy — so the cached text and the field's
     * span are one fact, and `refreshFields` splices both together.
     *
     * ⚠⚠ **`value.length`, not a constant** — `####` is four characters and a
     * date is ten, so a fixed span would leave the field describing text that is
     * not there the first time it refreshed.
     */
    ctx.commit([{ ...text, fields: [{ kind, from: 0, to: value.length }] }], "Field");

    /**
     * ⚠ **Echoed AFTER the commit by convention, and a surviving mutant says
     * the order is not observable here.** `helpCommands.ts` records four
     * messages that reported success over a failed `await` — *"echoing first is
     * what made the message unfalsifiable"* — but `ctx.commit` returns `void`
     * and cannot refuse, unlike `modify` and `erase` which return `false`. **So
     * swapping these two lines changes nothing any test can see, and no test
     * pretends otherwise.** The order stays because the habit is right where it
     * DOES matter.
     */
    // ⚠ Reports the RESULT, not the action: the drafter knows which field they
    // asked for and cannot know what it resolved to. This is also how the
    // unresolvable case announces itself — `showing ####` says at once that
    // there is nothing to resolve against yet.
    ctx.echo(t("field.echo.placed", { value }));
  },
};
