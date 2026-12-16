import { t } from "../../i18n/t";
import { unitName } from "../../engine/units/units";
import type { PlotPlacement } from "../../ui/common/plotCamera";
import type {
  FontLoader,
  PlotOptions,
} from "../../engine/export/plotPdf";
import { planSet } from "./plotSet";
import {
  clampedUnderlaysFrom,
  prepareUnderlaysForPlot,
  underlayImageFrom,
} from "../../io/underlayPlot";
import { inkOptions, type PaperRect, type PlotInkOptions } from "../../engine/export/plotSheet";
import type { PlotOutput } from "../../engine/scene/printerBorder";
import { fontFor } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { exportBaseName } from "../../state/documents";
import { pointsPerPaperUnit } from "./plotUnits";
import type { Drawing } from "../../engine/scene/drawing";
import type { Layout } from "../../engine/scene/layout";
import type { PlotStamp, PlotStampValues } from "../../ui/common/plotStamp";

/**
 * ⚠⚠ **EVERYTHING A PLOT'S OUTPUT DEPENDS ON THAT THE CALLER CHOOSES** — the
 * one bag the PDF button, the Print button and the live preview are all handed
 * (decided 2026-10-07: the preview must be *exactly what will print*).
 *
 * It was three copies of one options literal — `writePlot`'s, `printPlot`'s and
 * the preview's — and the preview's was the one that fell behind: it never
 * passed the underlays, and its redraw key forgot the pen table. A setting added
 * to this type reaches all three, and reaches `plotFingerprint` with no edit,
 * because the fingerprint serialises THIS object rather than a list of its
 * fields.
 *
 * ⚠ What is NOT here is how the bytes leave — a path, a queue, copies, a tray.
 * Those change where the file goes and never what is on it.
 */
export interface PlotJob extends PlotInkOptions {
  window?: PaperRect;
  /** ⚠ Paper that is not the sheet — absent means the page IS the sheet. */
  paper?: { width: number; height: number };
  /** ⚠ Output units per sheet unit. Absent is 1, which is actual size. */
  outputScale?: number;
  placement?: PlotPlacement;
  scaleLineweights?: boolean;
  /**
   * A SET — several sheets into one file, each under its OWN page setup
   * (`planSet`). ⚠ When present the fields above describe only the sheet the
   * dialog was previewing.
   */
  sheets?: readonly Layout[];
  /** §13.1a's plot stamp. ⚠ Both or neither — see `plotOptionsFor`. */
  stamp?: PlotStamp;
  stampValues?: PlotStampValues;
}

/**
 * One sheet's `PlotOptions` out of a job — the single-sheet door.
 *
 * ⚠ Every field is SPREAD only when given, so an absent answer stays absent and
 * the writer's own default applies — the shape both buttons had before this
 * was lifted out of them.
 */
export function plotOptionsFor(job: PlotJob, ppu: number, loadFont?: FontLoader): PlotOptions {
  return {
    ...(loadFont ? { loadFont } : {}),
    ...inkOptions(job),
    pointsPerPaperUnit: ppu,
    ...(job.window ? { window: job.window } : {}),
    ...(job.paper ? { paper: job.paper } : {}),
    ...(job.outputScale !== undefined ? { outputScale: job.outputScale } : {}),
    ...(job.placement ? { placement: job.placement } : {}),
    ...(job.scaleLineweights ? { scaleLineweights: true } : {}),
    // ⚠ Both or neither: a stamp with no values prints nothing, and values
    // with no stamp are dead weight in the options bag.
    ...(job.stamp && job.stampValues ? { stamp: job.stamp, stampValues: job.stampValues } : {}),
  };
}

export type ComposedPlot =
  | {
      readonly ok: true;
      readonly bytes: Uint8Array;
      /** What the writer could not honour exactly — said after the success line. */
      readonly degraded: readonly string[];
      /** A set's per-sheet notes, in order. Empty for one sheet. */
      readonly setNotes: readonly string[];
      /** A set's "the printer could not say its border" note, if any. */
      readonly borderNote?: string;
      /** The sheets, when this was a set of more than one. */
      readonly set: readonly Layout[] | null;
    }
  | { readonly ok: false; readonly message: string };

/**
 * ⚠⚠ **THE PLOT FILE — composed ONCE, by this, for every output.**
 *
 * `writePlot` saves these bytes, `printPlot` spools these bytes, and the plot
 * dialog's preview RASTERISES these bytes. So the picture is not a second
 * renderer's opinion of the plot: it is the plot. Anything that changes the
 * file changes the picture, and nothing else can.
 *
 * ⚠ `output` is the PRINTER's answer for a set's fit (`planSet`); a single
 * sheet arrives already fitted through `outputScale`, so it is ignored there.
 * ⚠ `loadFont` defaults to the host's `fontFor`. The preview passes a cached
 * one — the same bytes, fetched once rather than on every keystroke.
 */
export async function composePlot(
  drawing: Drawing,
  layout: Layout,
  job: PlotJob,
  how: { output?: PlotOutput; loadFont?: FontLoader } = {},
): Promise<ComposedPlot> {
  const loadFont = how.loadFont ?? fontFor;
  // A sheet's paper units are whatever the drawing's are (§8.1), and the page
  // has to be physically right — so the conversion follows the drawing's own
  // unit setting rather than assuming inches.
  const units = useSettingsStore.getState().units;
  const ppu = pointsPerPaperUnit(units.baseUnit);
  const set = job.sheets && job.sheets.length > 1 ? job.sheets : null;
  const planned = set
    ? planSet(drawing, set, {
        pointsPerPaperUnit: ppu,
        unit: units.baseUnit,
        unitName: unitName(units.baseUnit),
        // ⚠ THE DIALOG'S OWN clock reading, carried into the set so forty
        // sheets in one job all say the same time — see `planSet`.
        ...(job.stampValues?.date ? { stampedAt: job.stampValues.date } : {}),
        ...(how.output ? { output: how.output } : {}),
      })
    : null;
  // ⚠ One sheet refuses the whole SET rather than being dropped from it: a
  // stack with a sheet quietly missing is found by whoever builds from it.
  if (planned && "error" in planned) return { ok: false, message: planned.error };
  /**
   * §7.5b's underlay pages, rasterised and encoded BEFORE the walk.
   *
   * ⚠ `plotSheet` is synchronous and this is not, so it cannot happen inside.
   * ⚠⚠ And it is done ONCE for both doors below — the set path and the single
   * path — because a pre-pass on one of them is a plot that draws its
   * backgrounds and a plot that silently does not.
   */
  const underlays = await prepareUnderlaysForPlot(
    drawing,
    planned ? planned.plans.map((pl) => pl.layout) : [layout],
    ppu,
  );
  const clamped = clampedUnderlaysFrom(underlays);
  const underlaySet = {
    underlayImage: underlayImageFrom(underlays),
    underlayPages: [...underlays.byBytes.values()].map((pg) => ({ bytes: pg.bytes, mime: pg.mime })),
    ...(clamped ? { clampedUnderlays: clamped } : {}),
    units: units.baseUnit,
    title: set ? exportBaseName(drawing) : layout.name,
  };
  const { plotLayoutToPdf, plotLayoutsToPdf } = await import("../../engine/export/plotPdf");
  const { bytes, degraded } = planned
    ? await plotLayoutsToPdf(
        drawing,
        // ⚠ The loader goes on EVERY sheet of a set, not the first: the caches
        // are shared across the document, but a plan with no loader simply
        // does not look, and its styles would fall back to the standard
        // fourteen while its neighbours embedded the real face.
        planned.plans.map((pl) => ({ ...pl, options: { ...pl.options, loadFont } })),
        underlaySet,
      )
    : // ⚠ The loader is injected here because `engine/` may not reach into
      // `ipc/` — see `FontLoader`. This is the seam that lets a plot embed the
      // lettering the screen shows.
      await plotLayoutToPdf(drawing, layout, plotOptionsFor(job, ppu, loadFont), underlaySet);
  return {
    ok: true,
    bytes,
    degraded,
    setNotes: planned ? planned.plans.map((p) => p.note).filter((n): n is string => !!n) : [],
    ...(planned?.borderNote ? { borderNote: planned.borderNote } : {}),
    set,
  };
}

/**
 * Compose one or more layouts using each sheet's own resolved page setup (`planSet`),
 * yielding calibrated PDF bytes ready for local writing or Redline publishing.
 */
export async function composeSheetsPdf(
  drawing: Drawing,
  sheets: readonly Layout[],
  how: { output?: PlotOutput; loadFont?: FontLoader; title?: string } = {},
): Promise<ComposedPlot> {
  if (!sheets.length) return { ok: false, message: t("publishRedline.refuse.noLayouts") };
  const loadFont = how.loadFont ?? fontFor;
  const units = useSettingsStore.getState().units;
  const ppu = pointsPerPaperUnit(units.baseUnit);
  const planned = planSet(drawing, sheets, {
    pointsPerPaperUnit: ppu,
    unit: units.baseUnit,
    unitName: unitName(units.baseUnit),
    ...(how.output ? { output: how.output } : {}),
  });
  if ("error" in planned) return { ok: false, message: planned.error };
  const underlays = await prepareUnderlaysForPlot(
    drawing,
    planned.plans.map((pl) => pl.layout),
    ppu,
  );
  const clamped = clampedUnderlaysFrom(underlays);
  const underlaySet = {
    underlayImage: underlayImageFrom(underlays),
    underlayPages: [...underlays.byBytes.values()].map((pg) => ({ bytes: pg.bytes, mime: pg.mime })),
    ...(clamped ? { clampedUnderlays: clamped } : {}),
    units: units.baseUnit,
    title: how.title ?? (sheets.length === 1 ? sheets[0]!.name : exportBaseName(drawing)),
  };
  const { plotLayoutsToPdf } = await import("../../engine/export/plotPdf");
  const { bytes, degraded } = await plotLayoutsToPdf(
    drawing,
    planned.plans.map((pl) => ({ ...pl, options: { ...pl.options, loadFont } })),
    underlaySet,
  );
  return {
    ok: true,
    bytes,
    degraded,
    setNotes: planned.plans.map((p) => p.note).filter((n): n is string => !!n),
    ...(planned.borderNote ? { borderNote: planned.borderNote } : {}),
    set: sheets.length > 1 ? sheets : null,
  };
}
