import { allPaperNames, allPaperSizes, paperSizeIn, paperStockByName, type Layout, type PaperSize } from "../../engine/scene/layout";
import type { BaseUnit } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";
import { SetLayoutPaperCommand } from "../../engine/commands/layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { t, tPlural } from "../../i18n/t";
import type { Drawing } from "../../engine/scene/drawing";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";
import { blocked, needsPaperSpace } from "../availability";
import {
  pageSetupApply,
  pageSetupDefault,
  pageSetupInk,
  pageSetupLineweights,
  pageSetupMargins,
} from "./pageSetupOutput";

/**
 * PAGESETUP — a layout's paper size and orientation (spec.md §9, closing half of
 * §14's gap 4).
 *
 * ⚠ **`Layout.paper` was a ONE-WAY DOOR.** It was written once at `LAYOUT New`
 * and mutated nowhere: saved, round-tripped, read by the renderer and the
 * plotter, and unreachable by any command. A drafter who chose ARCH-D and later
 * needed ARCH-C had to delete the layout and rebuild it, losing the title block,
 * every viewport, their scales and their overrides. The eleventh mechanism found
 * here that exists and cannot be reached, and the first that survived the sweeps
 * by being reachable at CREATION — it is not dead code, and nothing that looks
 * for dead code would have found it.
 *
 * ⚠ **And PORTRAIT was unreachable altogether**, because every preset in
 * `PAPER_SIZES` is stored landscape and nothing ever turned one.
 */

/**
 * Landscape is the wider of the two. Derived, never stored — see below.
 *
 * ⚠ **`>=` rather than `>` is an EQUIVALENT MUTANT and stays anyway.** A square
 * sheet is the only case that tells them apart, no preset is square, and for one
 * that was the two answers differ only in the WORD reported: `oriented` returns
 * the same {short, long} pair either way, so nothing a drafter could see changes.
 * `>=` is kept because "as wide as it is tall" is not portrait, and a coin-flip
 * label should at least be the same coin every time.
 */
const isLandscape = (p: PaperSize): boolean => p.width >= p.height;

/**
 * Turn a sheet to the asked-for orientation.
 *
 * ⚠ **ORIENTATION IS NOT A FIELD.** A paper size IS a width and a height, so
 * this orders the two numbers rather than setting a flag beside them. Stored as
 * a flag as well, the two could disagree — "landscape" on a sheet 210 wide by 297
 * tall — and every consumer would have to decide which to believe. §2.3's
 * `ISOPLANE` and §6.9's three-valued trim mode make the same argument: do not
 * make a meaningless state expressible.
 */
function oriented(p: PaperSize, landscape: boolean): PaperSize {
  const long = Math.max(p.width, p.height);
  const short = Math.min(p.width, p.height);
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

/**
 * The name of a preset matching these dimensions either way round, if any.
 *
 * ⚠⚠ **CONVERTED BEFORE COMPARING, and it has to be.** `PAPER_SIZES` holds
 * ARCH/ANSI in inches and ISO in millimetres, while `p` is in the DRAWING's
 * units. Comparing raw numbers matched only when the two happened to agree —
 * so a correctly-sized A4 sheet on an inch drawing (8.27 x 11.69) matched
 * NOTHING and was described as a nameless size, while a 297-unit sheet matched
 * "ISO_A4" whatever unit it was in.
 *
 * ⚠ An exact `===` survives the conversion because the factor is exact for
 * these values; a tolerance would be the wrong answer anyway, since two named
 * presets that differ by less than it would both match.
 */
function presetName(p: PaperSize, base: BaseUnit): string | null {
  const long = Math.max(p.width, p.height);
  const short = Math.min(p.width, p.height);
  for (const [name, stock] of Object.entries(allPaperSizes())) {
    const size = paperSizeIn(stock, base);
    if (Math.max(size.width, size.height) === long && Math.min(size.width, size.height) === short) {
      return name;
    }
  }
  return null;
}

/**
 * The sheet, as a phrase — *"ARCH-D 594 × 841 mm (landscape)"*.
 *
 * ⚠ **TWO keys, not one with an optional `{name}`.** Rule 3 in `t.ts`: the
 * SPACE after the preset name is punctuation and belongs to the language, so a
 * form that substituted `""` would bake an English join into a value.
 *
 * ⚠ The orientation is its own pair of keys for the reason `plot.msg.nowLandscape`
 * is: the word cannot be a placeholder in a language where it agrees. Here it is
 * parenthetical and safe, but it is ALSO the typed keyword at the prompt below —
 * so the catalogue supplies the word a drafter READS and `PORTRAIT`/`LANDSCAPE`
 * stay what they TYPE.
 */
const describe = (p: PaperSize, base: BaseUnit): string => {
  const name = presetName(p, base);
  const size = `${fmtLen(p.width)} × ${fmtLen(p.height)}`;
  const orientation = isLandscape(p)
    ? t("layout.paper.landscape")
    : t("layout.paper.portrait");
  return name
    ? t("layout.paper.describedNamed", { name, size, orientation })
    : t("layout.paper.sizeOnly", { size, orientation });
};

/**
 * What would fall outside the new sheet, counted separately for viewports.
 *
 * ⚠ **The sheet's geometry does NOT move**, and saying so is the whole reason
 * this is counted. Rescaling or shifting a title block to follow the new edge
 * would be a modification the drafter did not ask for, applied to entities they
 * drew. §13.1a already crops at the paper edge, so a smaller sheet needs no new
 * rule — it needs the command to SAY what is now off the page, because a title
 * block vanishing off a shrunken sheet otherwise reads as data loss.
 *
 * ⚠ **A VIEWPORT is reported apart from ordinary geometry**, because a window
 * off the page is a sheet that will plot BLANK, which is worth more than a count.
 */
function offSheet(drawing: Drawing, layout: Layout, paper: PaperSize): { geometry: number; viewports: number } {
  let geometry = 0;
  let viewports = 0;
  for (const e of layout.space.all()) {
    // What it DRAWS (`drawnBounds`): a note overflowing its column is off the page too.
    const b = drawing.drawnBounds(e);
    // Outside means outside in ANY direction: a sheet's origin is its lower-left
    // corner, so negative coordinates are off the page just as surely as ones
    // past the width.
    const out = b.minX < 0 || b.minY < 0 || b.maxX > paper.width || b.maxY > paper.height;
    if (!out) continue;
    if (e.type === "viewport") viewports++;
    else geometry++;
  }
  return { geometry, viewports };
}

/**
 * Re-size a sheet, undoably, and say what it left off the page.
 *
 * ⚠⚠ **THROUGH THE HISTORY ENGINE, and it was NOT.** `SetLayoutPaperCommand`
 * has existed all along — with a `versionDelta` written for §18's sync — and
 * nothing but its own test ever constructed one: PAGESETUP called
 * `drawing.setLayoutPaper` straight. Measured 2026-08-12: change an ARCH-D
 * sheet to ARCH-A, press U, and it is **still ARCH-A**. The change was also
 * invisible to the version log, so a collaborator never learned the sheet had
 * been re-sized. `spaces.ts` says a layout "was the one table in the
 * application whose commands lived outside undo" — this was the piece of that
 * which never got moved.
 *
 * ⚠ Shared with the plot dialog, which applies page setups that re-size the
 * sheet (decided 2026-08-12). Two callers re-sizing sheets by two routes is how
 * one of them ends up outside undo again — and how the warning below ends up
 * written twice in two wordings.
 */
export function resizeSheet(
  drawing: Drawing,
  layout: Layout,
  paper: PaperSize,
): { text: string; kind: "info" | "error" }[] {
  const spilled = offSheet(drawing, layout, paper);
  historyFor(drawing).execute(new SetLayoutPaperCommand(drawing, layout.id, paper));

  const said: { text: string; kind: "info" | "error" }[] = [];
  // ⚠⚠ Each of these had TWO hand-built plurals in ONE sentence — the noun AND
  // the verb (`fall`/`falls`). That is the shape `region.ts` proved a suffix
  // cannot solve: a plural rule reaches the whole sentence, so the pair has to
  // be two sentences. `tPlural` supplies them, and French is SINGULAR at zero.
  // ⚠ `MOVE` and `STRETCH` are typed command names and are substituted.
  if (spilled.viewports) {
    said.push({
      text: tPlural("layout.warn.viewportsOffSheet", spilled.viewports, {
        move: "MOVE",
        stretch: "STRETCH",
      }),
      kind: "error",
    });
  }
  if (spilled.geometry) {
    said.push({
      text: tPlural("layout.warn.geometryOffSheet", spilled.geometry),
      kind: "info",
    });
  }
  return said;
}

export const pageSetupCommand: CommandDef = {
  id: "layout.pagesetup",
  title: "Page Setup",
  aliases: ["pagesetup", "pagesize"],

  // ⚠ `needsPaperSpace`, NOT `needsSheet`. The latter only asks whether the
  // drawing HAS a layout, and its message is PLOT's — "nothing to plot". This
  // command edits the sheet you are ON, so the question is which space is
  // current, and the refusal names LAYOUT as the way to a sheet.
  unavailable: needsPaperSpace,

  async run(ctx) {
    if (blocked(pageSetupCommand, ctx)) return;
    const layout = ctx.drawing.layout(ctx.drawing.activeSpace);
    if (!layout) {
      // `needsPaperSpace` has already refused model space, so this is the
      // hand-edited or mid-delete case rather than anything a drafter can reach.
      ctx.echo(t("layout.refuse.noSheetHere", { layout: "LAYOUT" }), "error");
      return;
    }
    const unit = useSettingsStore.getState().units.baseUnit;
    ctx.echo(t("layout.echo.layoutPaper", { name: layout.name, paper: describe(layout.paper, unit) }));

    const sizes = allPaperNames();
    const current = presetName(layout.paper, unit);
    // ⚠ The size KEYS are typed vocabulary — `ARCH-D`, `A1` — so only the
    // label around the list translates.
    ctx.echo(t("layout.echo.sheetSizes", { sizes: sizes.join(", ") }));
    const sizeRes = await ctx.getString({
      // ⚠ The default is the sheet's CURRENT size, so an empty Enter changes
      // only the orientation. Defaulting to ARCH-D as `LAYOUT New` does would
      // make the commonest edit — turn this sheet portrait — silently resize it.
      // ⚠ `keep` is a typed KEYWORD — `validate` accepts it back — so it is
      // substituted rather than translated, and the `<…>` belongs to the string.
      prompt: t("layout.prompt.sheetSizeKeep", { current: current ?? "keep" }),
      defaultValue: current ?? "keep",
      /**
       * ⚠ `Ink`, `Lineweights`, `Margins` and `Default` (added 2026-10-06):
       * the plot-settings answers a sheet issues under, typed as well as
       * clicked — see `pageSetupOutput.ts`. `La`/`Li` tell the two L's apart.
       */
      // ⚠ `Apply` (added 2026-10-06): put THIS sheet under a named preset —
      // the Sheet panel's preset row, typed. `A` is unambiguous here.
      keywords: ["Portrait", "Landscape", "Ink", "Lineweights", "Margins", "Default", "Apply"],
      validate: (v) =>
        v.trim().toLowerCase() === "keep" ||
        sizes.some((k) => k.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("layout.validate.oneOf", { options: sizes.join(", ") }),
    });
    if (sizeRes.kind === "cancelled") return;
    if (sizeRes.kind === "keyword") {
      if (sizeRes.keyword === "Ink") return pageSetupInk(ctx, layout);
      if (sizeRes.keyword === "Lineweights") return pageSetupLineweights(ctx, layout);
      if (sizeRes.keyword === "Margins") return pageSetupMargins(ctx, layout);
      if (sizeRes.keyword === "Default") return pageSetupDefault(ctx);
      if (sizeRes.keyword === "Apply") return pageSetupApply(ctx, layout);
    }

    // Answering Portrait or Landscape at the SIZE prompt turns the sheet it
    // already has, which is the commonest thing anyone wants here — and it is
    // why they are keywords rather than a second question nobody can skip.
    let base = layout.paper;
    let landscape = isLandscape(layout.paper);
    if (sizeRes.kind === "keyword") {
      landscape = sizeRes.keyword === "Landscape";
    } else {
      const answer = sizeRes.value.trim();
      if (answer.toLowerCase() !== "keep") {
        const key = sizes.find((k) => k.toLowerCase() === answer.toLowerCase())!;
        // ⚠ Converted: a chosen preset arrives in its standard's unit and the
        // sheet is measured in the drawing's. See `presetName` above.
        base = paperSizeIn(paperStockByName(key)!, unit);
      }
      const turn = await ctx.getString({
        // ⚠ The DEFAULT shown is the typed keyword, so it stays canonical and
        // is retypeable verbatim (§8.1) — only the word "Orientation" moves.
        prompt: t("layout.prompt.orientation", {
          current: landscape ? "Landscape" : "Portrait",
        }),
        keywords: ["Portrait", "Landscape"],
        defaultValue: landscape ? "Landscape" : "Portrait",
        validate: (v) =>
          /^(p|portrait|l|landscape)$/i.test(v.trim())
            ? null
            : t("layout.validate.orientation", { portrait: "Portrait", landscape: "Landscape" }),
      });
      if (turn.kind === "cancelled") return;
      const said = turn.kind === "keyword" ? turn.keyword : turn.value;
      landscape = /^l/i.test(said.trim());
    }

    const paper = oriented(base, landscape);
    if (paper.width === layout.paper.width && paper.height === layout.paper.height) {
      // ⚠ Not silence. A drafter who asked for a change and got none must be
      // told it was already so, or they will assume the command failed.
      ctx.echo(t("layout.echo.alreadyThatPaper", { paper: describe(paper, unit) }));
      return;
    }

    const said = resizeSheet(ctx.drawing, layout, paper);
    ctx.echo(t("layout.echo.layoutIsNow", { name: layout.name, paper: describe(paper, unit) }));
    for (const line of said) ctx.echo(line.text, line.kind);
  },
};
