import { t, tPlural } from "../i18n/t";
import { isBaseUnit, unitAmount } from "../engine/units/units";
import type { PlotModelText } from "./common/plotHost";
import type { PlotInk } from "./common/plotDialogModel";

/**
 * ⚠⚠⚠ **DRAFT'S WORDS FOR `plotDialogModel.ts` — the ONE producer of them.**
 *
 * That file is PORTABLE and byte-identity gated by `plotDrift`, so it may
 * import nothing outside `ui/common` and a catalogue least of all. Its
 * sentences arrive as a `PlotModelText`, and this is where Draft builds one.
 *
 * ## ⚠⚠ Why this is a module and not three copies
 *
 * Three places need these words: the dialog (`ui/PlotPreview.tsx`), the command
 * layer (`commands/layout/plotSet.ts`, which refuses a plot with no dialog
 * anywhere near it), and `plotDialogModel.test.ts`, whose 39 assertions are
 * about the RULES and read the sentences to check them.
 *
 * ⚠ **The test reading THIS rather than a fixture of its own is the point.** A
 * hand-written English copy in the test file would be a second answer to "what
 * does this sentence say", and the two would part company the first time either
 * changed — with the test still green, asserting prose the app never shows.
 * *Agreement is not corroboration when one instrument reads the other; two
 * independent copies are not two instruments, they are one and a stale one.*
 *
 * ⚠⚠ **IT LIVES IN `ui/` AND NOT IN `i18n/`, and the orphan sweep is why.**
 * `i18n.test.ts`'s "every key has a consumer" walk SKIPS `i18n/` itself —
 * `catalog.ts` and `locales.ts` name every key, so a walk that read them
 * would find every key consumed and never fail. A key-CONSUMING file in that
 * folder is invisible to it, and all thirty-five of these were reported
 * orphaned on the first run. ⚠ It also belongs here on its own merits: this
 * is the host's side of a portable contract, which is where `ChooserText`
 * and `PlotText` are built too.
 *
 * ⚠ **NOT memoised.** `t()` resolves against the current language on every
 * call, and a frozen object would leave a refusal in the language the app
 * booted in. `PlotPreview` memoises the OBJECT on `useLanguage()`, which is the
 * right place for that decision because it is the one that re-renders.
 */
export function plotModelText(): PlotModelText {
  return {
    /* outputScaleProblem */
    unitMismatch: (sheetUnit: string, paperUnit: string) =>
      t("plotModel.unitMismatch", { sheetUnit, paperUnit }),
    sheetHasNoSize: t("plotModel.sheetHasNoSize"),
    paperHasNoSize: t("plotModel.paperHasNoSize"),
    scaleMustBePositive: t("plotModel.scaleMustBePositive"),
    atActualSize: t("plotModel.atActualSize"),
    atScale: (scale: string) => t("plotModel.atScale", { scale }),
    doesNotFit: (of) => t("plotModel.doesNotFit", { ...of }),

    /* plotOffsetProblem */
    offsetMustBeNumber: t("plotModel.offsetMustBeNumber"),
    overLeft: (amount: string) => t("plotModel.overLeft", { amount }),
    overBottom: (amount: string) => t("plotModel.overBottom", { amount }),
    overRight: (amount: string) => t("plotModel.overRight", { amount }),
    overTop: (amount: string) => t("plotModel.overTop", { amount }),
    overJoin: t("plotModel.overJoin"),
    offsetCrops: (over: string) => t("plotModel.offsetCrops", { over }),

    /* describeOutputScale */
    scaleActualSize: t("plotModel.scaleActualSize"),
    scaleEnlarged: (factor: number) => t("plotModel.scaleEnlarged", { factor }),
    scaleReduced: (factor: number) => t("plotModel.scaleReduced", { factor }),

    /**
     * ⚠⚠ **It takes the IDENTITY token, and that is the whole point.** The model
     * hands over `paper.unit` — the thing it COMPARES — precisely because only a
     * host can turn a token into a quantity in its own language.
     *
     * ⚠ It was a hand-rolled `SINGULAR` map here for a few hours on 2026-08-28,
     * carried out of the portable file where it had been an English dictionary.
     * `unitAmount` is the real answer: a `tPlural` pair per unit, so a language
     * with three forms is a catalogue entry rather than a code change — and
     * *"1 inch"* stops being a special case somebody has to remember.
     *
     * ⚠⚠ **A unit this application does not know keeps the name it arrived
     * with**, unpluralised — `1 cubits`, not `1 cubit` and certainly not a
     * guess. `plotModel.measure` is that fallback, and it is the reason that
     * key still exists. The first version of this line dropped the fallback
     * and produced `undefined.one`; the model's own test named it.
     */
    measure: (n: number, unit: string) =>
      isBaseUnit(unit) ? unitAmount(n, unit) : t("plotModel.measure", { n, unit }),

    /* setupNameRefusal */
    setupNeedsName: t("plotModel.setupNeedsName"),
    setupNameTaken: (name: string) => t("plotModel.setupNameTaken", { name }),

    /**
     * ⚠ `monochrome` is a BOOLEAN chosen between whole sentences, never a
     * suffix appended to one. The old code wrote `${", monochrome"}` onto the
     * end of three different sentences — a clause a language may need to place
     * somewhere else entirely, and a comma that is not every language's.
     */
    // ⚠ THREE whole sentences each since the ink became three-way (decided
    // 2026-10-06) — the same rule, one more branch.
    setupMakesSheet: (sheetLabel: string, paperName: string, ink: PlotInk) =>
      ink === "mono"
        ? t("plotModel.setupMakesSheet.mono", { sheetLabel, paperName })
        : ink === "gray"
          ? t("plotModel.setupMakesSheet.gray", { sheetLabel, paperName })
          : t("plotModel.setupMakesSheet", { sheetLabel, paperName }),
    setupSheetOwnSize: (sheetLabel: string, ink: PlotInk) =>
      ink === "mono"
        ? t("plotModel.setupSheetOwnSize.mono", { sheetLabel })
        : ink === "gray"
          ? t("plotModel.setupSheetOwnSize.gray", { sheetLabel })
          : t("plotModel.setupSheetOwnSize", { sheetLabel }),
    setupOnPaper: (paper: string, scale: string, ink: PlotInk) =>
      ink === "mono"
        ? t("plotModel.setupOnPaper.mono", { paper, scale })
        : ink === "gray"
          ? t("plotModel.setupOnPaper.gray", { paper, scale })
          : t("plotModel.setupOnPaper", { paper, scale }),

    /* marginsRefusal */
    marginNotNumber: t("plotModel.marginNotNumber"),
    marginNegative: t("plotModel.marginNegative"),
    marginLeavesNothing: t("plotModel.marginLeavesNothing"),
    setupScaleActual: t("plotModel.setupScaleActual"),
    setupScaleFit: t("plotModel.setupScaleFit"),
    setupScaleFactor: (factor: number) => t("plotModel.setupScaleFactor", { factor }),

    /* parsePageRange */
    noSheetsToPlot: t("plotModel.noSheetsToPlot"),
    emptyRangeIn: (text: string) => t("plotModel.emptyRangeIn", { text }),
    notASheetNumber: (part: string) => t("plotModel.notASheetNumber", { part }),
    sheetDoesNotExist: (n: number, total: number) =>
      t("plotModel.sheetDoesNotExist", { n, total }),
    /**
     * ⚠ A `tPlural` PAIR. It was `sheet(s)` — the form nothing can translate —
     * and it sat on `parenthesisedPlural`'s CROSS_REPO list as unfixable for as
     * long as the sentence lived in the portable file.
     */
    rangeOutside: (from: number, to: number, total: number) =>
      // ⚠⚠ `total` is passed TWICE on purpose: once as `tPlural`'s count, which
      // chooses the plural form, and once as a parameter, because the sentence
      // names it as `{total}` rather than as `{count}`. Without the second it
      // rendered **"outside the {total} sheet there is"** — literal braces, on
      // the plot dialog. `tPlural` injects only `count`.
      tPlural("plotModel.rangeOutside", total, { from, to, total }),
    rangeBackwards: (from: number, to: number) => t("plotModel.rangeBackwards", { from, to }),
  };
}
