import { STANDARD_PATTERNS } from "../../engine/hatch/pattern";
import { t } from "../../i18n/t";
import { patternDescription } from "../../i18n/patternDescription";

/**
 * The width the pattern NAME column is padded to, derived from the table.
 *
 * ⛔⛔ **THIS WAS A HARDCODED 8 AND I BROKE IT MYSELF.** Every shipped name was
 * 3–6 characters, so `padEnd(8)` aligned all eight descriptions in a column —
 * until `CMU_SOLIDER_STACKED_C` landed at **21 characters**, whose `padEnd(8)`
 * is a no-op. One row's description then began 13 characters right of the other
 * eight, in a log that is monospace precisely so columns line up.
 *
 * ⚠⚠ **Nothing caught it, and nothing could have**: the number was a literal
 * with no relationship to the data it was measuring. A constant derived from
 * the table cannot disagree with the table.
 *
 * ⚠ The command line's font is `…px/… ${commandLineFont}, monospace`, and its
 * own comment says why — *"monospace enforced for coordinate alignment"*. So
 * padding here is load-bearing rather than decorative. ⚠ A drafter who sets a
 * PROPORTIONAL `commandLineFont` loses the alignment anyway; that is a known
 * consequence of letting the family be configured, not something this can fix.
 */
export const PATTERN_NAME_COLUMN = STANDARD_PATTERNS.reduce(
  (w, p) => Math.max(w, p.name.length),
  0,
);

/**
 * Echo the hatch pattern table: the name list, then one row per pattern with
 * its description.
 *
 * ⛔⛔ **ONE FUNCTION BECAUSE THE TWO CALL SITES HAD ALREADY DRIFTED.**
 * `HATCHEDIT` echoed the header AND a described row for every pattern;
 * `HATCH` echoed the header alone. So the command a drafter uses to CREATE a
 * hatch — the first place they ever choose a pattern — offered nine bare names,
 * while the command for changing one they already had explained each.
 *
 * ⚠⚠ **That is backwards, and by the argument `HATCHEDIT`'s own docblock
 * makes**: *"six names a drafter cannot choose between without already knowing
 * what they mean"*. At `HATCHEDIT` there is at least a current pattern to
 * compare against. At `HATCH` there is nothing — and `ANSI31` versus `ANSI37`
 * is the pair the swatch in §11.6a exists for.
 *
 * ⚠ Two echo sites for one table drift; this one cannot disagree with itself.
 *
 * ⚠⚠ **Takes the CONTEXT, not an `echo` function, and the reason is a detector.**
 * The obvious signature is `echoPatternTable(echo)`, called as
 * `echoPatternTable((text) => ctx.echo(text))` — and that lambda reads to
 * `echoInventory`'s scanner as `ctx.echo(text)`, **an echo of a bare variable**,
 * which is exactly the unkeyed-English shape it exists to find. It was a true
 * positive by the rule's letter and a false one by its intent, since the string
 * is keyed here. ⛔ Adding the file to the exemption list would have been the
 * wrong fix: the right one is to leave nothing at the call sites for the
 * detector to see.
 */
export function echoPatternTable(ctx: { echo: (text: string) => void }): void {
  ctx.echo(t("hatch.echo.patterns", { names: STANDARD_PATTERNS.map((p) => p.name).join(", ") }));
  for (const p of STANDARD_PATTERNS) {
    ctx.echo(
      t("hatch.echo.patternRow", {
        name: p.name.padEnd(PATTERN_NAME_COLUMN),
        description: patternDescription(p.description),
      }),
    );
  }
}
