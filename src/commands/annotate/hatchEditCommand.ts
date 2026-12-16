import type { HatchEntity } from "../../engine/scene/entity";
import type { HatchEntityFields } from "../../engine/scene/hatch";
import { patternByName } from "../../engine/hatch/pattern";
import { echoPatternTable } from "./patternTable";
import type { IslandMode } from "../../engine/hatch/clip";
import type { CommandContext, CommandDef } from "../types";
import { t } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";

/**
 * HATCHEDIT (spec.md §7.6) — changing a hatch after it is drawn.
 *
 * §7.6 says "**Origin and scale** are user-editable and trigger recalculation".
 * That sentence had no way to be true. `patternScale` was set once by HATCH and
 * never again; `patternOrigin` and `patternAngle` were set by NOTHING at all —
 * both were read by the renderer, the plot and the DXF writer, and maintained by
 * every transform, so a hatch could acquire an origin by being moved and could
 * never be given one. The seventh mechanism this project has found built and
 * unreachable, and the second found by checking a note's stated blocker rather
 * than by tripping over it.
 *
 * ⚠ **The note's blocker was stale.** It said there was "no surface for editing
 * them afterwards until the Properties palette exists, §14 gap 8". The palette
 * exists. Every value here is a number or a point, which is exactly what its
 * `Field` holds — so the rows landed with this command rather than waiting for
 * another sentence to go out of date.
 *
 * **Five fields, where §7.6's sentence names two.** Pattern, scale, angle,
 * origin and island mode are all stored per hatch and all creation-only today.
 * An editor that changed the two named ones would leave the other three frozen
 * at whatever HATCH happened to ask for, which is the half-built shape this
 * project keeps recording. The argument is in §7.6's note as well as here.
 *
 * **ONE undoable step**, following ARRAYEDIT: a drafter adjusting a fill usually
 * adjusts more than one thing about it, and an undo per field makes backing out
 * of the whole edit a fiddle.
 *
 * **One hatch at a time**, also following ARRAYEDIT, and not only for symmetry:
 * every prompt here opens with the current value as its default, and a selection
 * of several hatches has no single current value to open with. A multi-select
 * edit would have to drop the defaults, which is most of what makes this usable.
 */
const ISLAND_KEYWORDS: Record<string, IslandMode> = {
  Normal: "normal",
  Outer: "outer",
  Ignore: "ignore",
};

/**
 * ⚠⚠ **The typed KEYWORD for each mode, and it is identity.** `ISLAND_KEYWORDS`
 * above maps it back, `optionsFor` offers it, and the prompt's `<default>` shows
 * it — which §8.1 requires to be retypeable verbatim. It must NOT be translated.
 */
const ISLAND_NAMES: Record<IslandMode, string> = {
  normal: "Normal",
  outer: "Outer",
  ignore: "Ignore",
};

/**
 * ⚠⚠ **The DISPLAY word for each mode, which is a different thing from the
 * keyword above.** This used to be `ISLAND_NAMES[mode].toLowerCase()` — taking
 * the identity token and lower-casing it for prose. That works only while the
 * two spellings coincide, which is exactly what translating ends: a French
 * drafter should READ *extérieur* and still TYPE `Outer`.
 */
const islandWord = (mode: IslandMode): string =>
  mode === "normal"
    ? t("hatch.island.normal")
    : mode === "outer"
      ? t("hatch.island.outer")
      : t("hatch.island.ignore");

/** What a hatch reads as in one line, for the prompt to open with. */
export function describeHatch(e: HatchEntityFields): string {
  // ⚠ TWO keys rather than one with an optional middle — rule 3. A solid fill
  // has no scale, angle or origin, and the commas between them are punctuation
  // the language owns.
  const islands = islandWord(e.islandMode);
  if (e.gradient) {
    return t("hatch.describe.gradient", {
      kind: e.gradient.kind,
      color1: e.gradient.color1,
      color2: e.gradient.color2,
      islands,
    });
  }
  return hasPattern(e)
    ? t("hatch.describe.pattern", {
        pattern: e.patternName,
        scale: round(e.patternScale),
        angle: round((e.patternAngle * 180) / Math.PI),
        origin: `${round(e.patternOrigin.x)},${round(e.patternOrigin.y)}`,
        islands,
      })
    : t("hatch.describe.solid", { pattern: e.patternName, islands });
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Does this hatch draw LINES, as opposed to a solid fill?
 *
 * Scale, angle and origin all position a pattern's line families against the
 * world. A solid fill has no families, so all three are meaningless on one —
 * offering them would be three prompts that change nothing on screen. HATCH
 * makes the same distinction when it asks for a scale, so this is the existing
 * rule rather than a new one.
 */
export const hasPattern = (e: HatchEntityFields): boolean =>
  (patternByName(e.patternName)?.lines.length ?? 0) > 0;

/** The options a given hatch offers — recomputed each pass, since Pattern changes them. */
export const optionsFor = (e: HatchEntityFields): string[] =>
  hasPattern(e)
    ? ["Pattern", "Scale", "Angle", "Origin", "Island"]
    : ["Pattern", "Island"];

/** Apply one option, or return null when the drafter backed out of it. */
async function edited(
  ctx: CommandContext,
  e: HatchEntityFields,
  keyword: string,
): Promise<HatchEntityFields | null> {
  switch (keyword) {
    case "Pattern": {
      /**
       * ⚠⚠ **A ROW PER PATTERN, because a list of CODES answers a question
       * nobody asked.** This echoed `SOLID, ANSI31, ANSI32, ANSI37, NET, DOTS`
       * — six names a drafter cannot choose between without already knowing
       * what they mean. The descriptions existed the whole time and **nothing
       * read them**, which is why they sat in the i18n census as unmigrated
       * English: a string with no reader cannot be translated into anything.
       *
       * ⚠ The same two-part shape `LINETYPE` uses — a header, then
       * `"  {name} {description}"` with the name padded — so the two tables
       * read alike at the command line.
       *
       * ⚠ The NAME is padded and stays canonical: it is what the prompt below
       * validates against, and `padEnd` is what keeps the descriptions in a
       * column.
       */
      /*
       * ⚠ Shared with `HATCH`, which echoed only the name list until
       * 2026-09-11. ⛔ The `padEnd` here was a literal `8`, which every shipped
       * name fitted until a 21-character one arrived and knocked one row's
       * description 13 characters out of the column. It is derived now.
       */
      echoPatternTable(ctx);
      const res = await ctx.getString({
        prompt: t("hatch.prompt.patternName", { current: e.patternName }),
        defaultValue: e.patternName,
        validate: (v) =>
          patternByName(v) ? null : t("hatch.refuse.noSuchPattern", { name: v.trim() }),
      });
      if (res.kind !== "string") return null;
      const updated = { ...e, patternName: patternByName(res.value)!.name };
      delete updated.gradient;
      return updated;
    }
    case "Scale": {
      const res = await ctx.getValue({
        prompt: t("hatch.prompt.patternScale", { current: round(e.patternScale) }),
        defaultValue: e.patternScale,
        validate: (v) => (v > 0 ? null : t("hatch.validate.scalePositive")),
      });
      return res.kind === "value" ? { ...e, patternScale: res.value } : null;
    }
    case "Angle": {
      // Through `getAngle` so it accepts two picked points as well as a typed
      // number — the same input path every other angle in Draft takes.
      const res = await ctx.getAngle({
        prompt: t("hatch.prompt.patternAngle"),
        measures: "direction",
        basePoint: e.patternOrigin,
        defaultValue: e.patternAngle,
      });
      return res.kind === "angle" ? { ...e, patternAngle: res.radians } : null;
    }
    case "Origin": {
      const res = await ctx.getPoint({ prompt: t("hatch.prompt.patternOrigin") });
      return res.kind === "point" ? { ...e, patternOrigin: res.point } : null;
    }
    case "Island": {
      const keys = Object.keys(ISLAND_KEYWORDS);
      const current = ISLAND_NAMES[e.islandMode];
      const res = await ctx.getString({
        prompt: t("hatch.prompt.islandDetection", { current }),
        keywords: keys,
        defaultValue: current,
        validate: (v) =>
          keys.some((k) => k.toLowerCase() === v.trim().toLowerCase())
            ? null
            : t("hatch.validate.oneOf", { options: keys.join(", ") }),
      });
      if (res.kind === "cancelled") return null;
      const key =
        res.kind === "keyword"
          ? res.keyword
          : keys.find((k) => k.toLowerCase() === res.value.trim().toLowerCase());
      return key ? { ...e, islandMode: ISLAND_KEYWORDS[key] } : null;
    }
  }
  return null;
}

export const hatchEditCommand: CommandDef = {
  id: "annotate.hatchedit",
  title: "Hatch Edit",
  aliases: ["hatchedit", "he", "hedit"],

  async run(ctx) {
    const pick = await ctx.getPoint({ prompt: t("hatch.prompt.selectToEdit") });
    if (pick.kind !== "point") return;
    const found = ctx.drawing.pick(pick.point, 0.5);
    if (!found) {
      ctx.echo(t("hatch.refuse.nothingThere"), "error");
      return;
    }
    if (found.type !== "hatch") {
      // Named rather than silent, as ARRAYEDIT names it: picking the boundary
      // instead of the fill is the ordinary way to miss, and the two overlap
      // exactly where a drafter aims.
      // ⚠ The entity type is a PARENTHETICAL, never a grammatical constituent:
      // French needs *un solide* but *une polyligne* and no article fits both
      // (decided 2026-08-22). Met here for the third distinct directory.
      ctx.echo(t("hatch.refuse.notAHatch", { type: entityTypeName(found.type) }), "error");
      return;
    }

    const hatch = found as HatchEntity;
    let fields: HatchEntityFields = hatch;
    let changed = false;

    ctx.echo(t("hatch.echo.is", { hatch: describeHatch(fields) }));
    for (;;) {
      const res = await ctx.getPoint({
        // ⚠ The list is NOT written here — the session appends it from
        // `keywords`, and writing it too renders it twice. Found by looking, in
        // a shape copied straight from ARRAYEDIT, which had been doing it since
        // it landed. `<…>` is where the house style puts what Enter does.
        prompt: t("hatch.prompt.optionToChange"),
        keywords: optionsFor(fields),
      });
      if (res.kind !== "keyword") break;
      const next = await edited(ctx, fields, res.keyword);
      if (!next) continue;
      fields = next;
      changed = true;
    }
    if (!changed) return;

    ctx.modify([hatch], [{ ...hatch, ...fields }], "Edit hatch");
    ctx.echo(t("hatch.echo.is", { hatch: describeHatch(fields) }));
  },
};
