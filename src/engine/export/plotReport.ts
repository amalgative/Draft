import type { Drawing } from "../scene/drawing";
import type { Layout } from "../scene/layout";
import { entityBounds, type ViewportEntity } from "../scene/entity";
import { plotStyleNote } from "../render/viewportProjection";
import { t, tPlural } from "../../i18n/t";
import { sheetMargins, sheetPenTable } from "../scene/plotPresets";
import { noMargins, printableRect } from "../../ui/common/plotDialogModel";

/**
 * What a sheet will and will not carry, worked out before the PDF is written
 * (spec.md §13.1a, §16.7, §16.18 — and §14's gap 4).
 *
 * ⚠ **§16.7 AND §16.18 BOTH SAY THIS REPORT EXISTS, AND IT DID NOT.** §16.7: "the
 * plot report names the viewport and says the style plotted as linework". §16.18:
 * "plots as a raster, and the difference is reported". `VPVIEW` says it at the
 * moment a style is ASSIGNED — that half was built — but PLOT echoed only the
 * file name and the paper size, so a drafter who assigned Shaded weeks ago and
 * plotted today was told nothing. **A requirement met on one of its two surfaces
 * is a requirement half met**, and the surface that matters is the one at the
 * moment of issue.
 *
 * ⚠ **A pure function over the drawing, not part of the plotter.** It has to run
 * WITHOUT writing a file — that is what makes a preflight possible at all — and
 * keeping it out of `plotPdf.ts` means it can be checked headlessly against a
 * `Drawing`, which the PDF path cannot be.
 */
export interface PlotReport {
  /** Lines a drafter must read before issuing. Empty when the sheet is clean. */
  warnings: string[];
  /** Lines worth knowing that are not problems. */
  notes: string[];
}

/**
 * ⚠ **WARNINGS AND NOTES ARE SEPARATED BY ONE TEST: would a drafter reissue the
 * sheet if they found out afterwards?** A viewport off the paper plots blank and
 * they would; a plot style table applied is worth saying and they would not.
 * Collapsing the two would make the loud things quiet — §13.1's rule that every
 * drop is reported is worth nothing if the report is a wall.
 */
export function plotReport(drawing: Drawing, layout: Layout): PlotReport {
  const warnings: string[] = [];
  const notes: string[] = [];

  const viewports = [...layout.space.all()].filter(
    (e): e is ViewportEntity => e.type === "viewport",
  );

  // §16.7's actual requirement, at the moment of issue rather than only at the
  // moment of assignment.
  for (const v of viewports) {
    // ⚠ Read from the viewport's OWN stored view (§9 keeps it by value), not
    // from a named view it might once have been assigned — a named view can be
    // deleted or changed, and the sheet plots what the window holds.
    const note = plotStyleNote(v.view?.visualStyle);
    if (note) warnings.push(t("plot.warn.viewportNote", { at: fmtPoint(v.center), note }));
  }

  // A window off the paper is the case that reads as a plotting fault: the sheet
  // comes out with a hole where a drawing should be. Same rule PAGESETUP reports
  // against, and the same reason it counts viewports apart from other geometry.
  const off = viewports.filter((v) => outside(v, layout));
  if (off.length) {
    // ⚠ The noun AND the verb were pluralised by hand — `viewport falls` /
    // `viewports fall`. A plural rule reaches the whole sentence, so this is two
    // sentences through `tPlural`, and French is singular at zero.
    warnings.push(tPlural("plot.warn.viewportsOffPaper", off.length));
  }

  // §9: a viewport that is OFF draws its border and no model geometry.
  //
  // ⚠ **THE REMEDY NAMED HERE IS A CLAIM ABOUT THE COMMAND SET.** This line said
  // "MVIEW On turns them back on" before `MVIEW On` existed — DRIVING found it,
  // and `on` turned out to be a field written once and mutated by nothing, the
  // twelfth one-way door found in this project. For one commit the line said so
  // instead; `MVIEW On/Off` was then built, which is the note-names-its-own-fix
  // pattern paying out for the fourth time here, and the remedy is true again.
  // The test asserts it, so the claim cannot rot back into a lie unnoticed.
  const dark = viewports.filter((v) => !v.on);
  if (dark.length) {
    // ⚠ `MVIEW On` is a typed command name and is substituted — the claim it
    // makes about the command set is what the test below pins.
    warnings.push(tPlural("plot.warn.viewportsOff", dark.length, { mview: "MVIEW On" }));
  }

  // §7.1: a non-plottable layer is drawn on screen and never plotted. That is the
  // whole point of the flag, so it is a NOTE — but a silent one costs a reprint,
  // because the sheet on screen and the sheet on paper differ and nothing says so.
  const offLayers = drawing.layers().filter((l) => !l.plot && !l.frozen);
  if (offLayers.length) {
    notes.push(
      tPlural("plot.note.unplottableLayers", offLayers.length, {
        names: offLayers.map((l) => l.name).join(", "),
      }),
    );
  }

  /**
   * ⚠ The pen table the sheet ACTUALLY plots through — its own, its preset's
   * or the drawing's default (added 2026-10-06) — read through the walk's own
   * resolver. Reading `layout.plotStyleTable` here as before would say "no
   * table" over a sheet the drawing's default turns black.
   */
  const pen = sheetPenTable(drawing, layout);
  if (pen.name !== undefined && !pen.table) {
    // A WARNING: the drafter chose a table and will not get it.
    warnings.push(t("plot.warn.penTableMissing", { table: pen.name }));
  } else {
    notes.push(
      pen.name ? t("plot.note.styleTableApplies", { table: pen.name }) : t("plot.note.noStyleTable"),
    );
  }

  /**
   * ⚠⚠ **The MARGINS clip, so what crosses them is COUNTED** (decided
   * 2026-10-06). A title block laid past the border is cut at it; without this
   * line the first a drafter learns of it is the print. A warning, by this
   * function's own test: they would reissue the sheet.
   */
  const margins = sheetMargins(drawing, layout);
  if (!noMargins(margins)) {
    const r = printableRect(layout.paper.width, layout.paper.height, margins);
    const cut = [...layout.space.all()].filter((e) => {
      const layer = drawing.layer(e.layerId);
      if (layer && (!layer.plot || layer.frozen)) return false;
      // What it DRAWS (`drawnBounds`), so a note overflowing its column past the
      // border is counted — the margins clip the ink, not the column.
      const b = drawing.drawnBounds(e);
      return b.minX < r.minX || b.minY < r.minY || b.maxX > r.maxX || b.maxY > r.maxY;
    }).length;
    if (cut) warnings.push(tPlural("plot.warn.pastMargins", cut));
  }

  /**
   * ⛔⛔ **A SHEET THAT WILL COME OUT BLANK SAID NOTHING.**
   *
   * Measured 2026-09-09: a layout with no entities produced zero warnings and a
   * report identical to one holding a title block. A drafter who adds a sheet,
   * forgets `MVIEW`, and plots gets a blank page and no reason for it —
   * **and making the layout and making the viewport are two separate steps**, so
   * that is an ordinary slip rather than a contrived one.
   *
   * ⚠ **A WARNING, not a refusal**, which is where this differs from the mesh
   * exporters. An empty STL is not a file anybody wants; a blank sheet is a legal
   * artefact and occasionally a deliberate one, so the drafter is told and left
   * to decide. `plotCommand` prints warnings BEFORE the sheet is issued, which is
   * what makes telling them useful.
   *
   * ⚠⚠ It asks what will actually MARK THE PAPER, not whether the space is
   * empty: entities all sitting on a non-plottable or frozen layer plot nothing
   * either, and that sheet is blank for a reason the note above explains but
   * never adds up to. **The note says which layers will not plot; this says the
   * consequence.**
   *
   * ⚠ A viewport counts as content even when it is OFF — §9 says it still draws
   * its border — so a sheet with one is not blank, and the `viewportsOff`
   * warning above is the one that fires. The two do not double up.
   */
  const marks = [...layout.space.all()].some((e) => {
    const layer = drawing.layer(e.layerId);
    return layer ? layer.plot && !layer.frozen : true;
  });
  if (!marks) warnings.push(t("plot.warn.nothingToPlot"));

  return { warnings, notes };
}

/** Is this window's rectangle outside the sheet in any direction? */
function outside(v: ViewportEntity, layout: Layout): boolean {
  const b = entityBounds(v);
  return (
    b.minX < 0 || b.minY < 0 || b.maxX > layout.paper.width || b.maxY > layout.paper.height
  );
}

const fmtPoint = (p: { x: number; y: number }): string =>
  `${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;
