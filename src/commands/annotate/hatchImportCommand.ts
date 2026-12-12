import type { CommandDef } from "../types";
import { pickFileToRead, readTextFile } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { t, tPlural } from "../../i18n/t";
import { importPatterns } from "./importPatterns";
import type { BaseUnit } from "../../engine/units/units";

/**
 * The unit flavours a `.pat` file can be authored in, as typed KEYWORDS.
 *
 * ⛔⛔ **CANONICAL IN EVERY LANGUAGE.** A translated keyword is a word the parser
 * rejects — the drafter types `Inches` at the prompt whatever their interface
 * language is, exactly as `Normal`/`Outer`/`Ignore` stay canonical at
 * `HATCH`'s island prompt.
 */
const UNIT_KEYWORDS: Readonly<Record<string, BaseUnit>> = {
  Inches: "inches",
  Millimeters: "millimeters",
};

/**
 * `HATCHIMPORT` — read hatch pattern definitions out of a `.pat` file into the
 * current drawing (spec.md §11.6: patterns ship *"in `.pat` form so that
 * importing more is a parser rather than a translation"*).
 *
 * ⚠ **The name was chosen 2026-09-11**, over `PATIMPORT` and `PATTERNIMPORT`: it
 * names the noun a drafter is thinking about — they want more hatches, and this
 * is where hatches come from — and it sorts beside `HATCH` and `HATCHEDIT` in
 * the command list and every alphabetical menu, so somebody who already knows
 * the hatch commands finds it without being told.
 *
 * ## ⛔⛔ THE UNIT PROMPT IS NOT A CONVENIENCE, IT IS THE ONE THING THE FILE
 * ## CANNOT TELL US
 *
 * `acad.pat` is authored in inches and `acadiso.pat` in millimetres, and
 * **nothing inside either file says which** — the reference application decides from
 * the filename it loaded. So the drafter is asked, once, at the only moment anybody
 * knows. Guessing is how the shipped library came to be 25.4x wrong on an inch drawing.
 *
 * ⚠ `Inches` is the default because `acad.pat` is the file a firm is most likely
 * to have, and because it is what the misspelled-but-canonical stock patterns in
 * the real drawings are authored in.
 *
 * ⚠ The definitions land on the DRAWING, not in a shared library: the ruling is
 * per-document embedding so a pattern travels with the file that uses it, and a
 * name the drawing already carries is KEPT rather than replaced — a wall hatched
 * yesterday must not change because someone loaded a newer `office.pat` today.
 */
export const hatchImportCommand: CommandDef = {
  id: "annotate.hatchimport",
  title: "Hatch Import",
  /**
   * ⚠ `hpi` as the short form: `hi` is taken by `view.hide`, and `he`/`hedit`
   * by `HATCHEDIT`. Checked against `surface.json` rather than assumed.
   */
  aliases: ["hatchimport", "hpi"],

  async run(ctx) {
    const path = await pickFileToRead(
      t("hatchImport.pick.title"),
      t("hatchImport.pick.label"),
      ["pat"],
    );
    if (!path) return;

    let text: string;
    try {
      text = await readTextFile(path);
    } catch {
      // ⚠ Named rather than silent: a drafter who picked a file and got nothing
      // cannot tell a refusal from a crash.
      ctx.echo(t("hatchImport.refuse.unreadable"), "error");
      return;
    }

    const keys = Object.keys(UNIT_KEYWORDS);
    const res = await ctx.getString({
      prompt: t("hatchImport.prompt.units"),
      keywords: keys,
      defaultValue: "Inches",
      validate: (v) =>
        keys.some((k) => k.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("hatchImport.validate.oneOf", { options: keys.join(", ") }),
    });
    if (res.kind === "cancelled") return;
    const chosen =
      res.kind === "keyword"
        ? res.keyword
        : keys.find((k) => k.toLowerCase() === res.value.trim().toLowerCase()) ?? "Inches";
    const fileUnit = UNIT_KEYWORDS[chosen] ?? "inches";

    const out = importPatterns(text, {
      fileUnit,
      /**
       * ⚠ Read HERE, at a moment somebody knows the answer, on
       * `importFormats.ts`'s established seam — not at render, which would let a
       * drafter's readout change their geometry. The numbers are converted once
       * and stored on the drawing, so nothing downstream asks again.
       */
      drawingUnit: useSettingsStore.getState().units.baseUnit,
      existing: ctx.drawing.patternDefinitions().map((p) => p.name),
    });

    if (out.added.length) {
      ctx.drawing.setPatternDefinitions([...ctx.drawing.patternDefinitions(), ...out.added]);
      ctx.echo(tPlural("hatchImport.echo.added", out.added.length));
    }
    /**
     * ⛔ Reported, never merged — the reconciliation rule. A drafter who
     * loaded a newer `office.pat` has to be told which definitions the drawing
     * kept, or the two stores disagree silently and the drawing wins invisibly.
     */
    if (out.kept.length) {
      ctx.echo(tPlural("hatchImport.echo.kept", out.kept.length, { names: out.kept.join(", ") }));
    }
    /**
     * ⚠ The COUNT here and the line numbers in the file: a `.pat` a firm has
     * accumulated may have a typo on line 412, and *"your file has a typo on
     * line 412"* is a different message from *"your file cannot be read"*.
     */
    if (out.issues.length) {
      ctx.echo(
        tPlural("hatchImport.echo.issues", out.issues.length, {
          lines: out.issues.map((i) => i.line).join(", "),
        }),
        "error",
      );
    }
    // ⚠ A file with no patterns is not an error, and silence would read as one.
    if (!out.added.length && !out.kept.length && !out.issues.length) {
      ctx.echo(t("hatchImport.echo.none"));
    }
  },
};
