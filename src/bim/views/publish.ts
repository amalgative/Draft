/**
 * Publishing (spec.md §12.5) — **Phase 3, slice 4. The last step of the phase.**
 *
 * **NEW in Build.** §12 opens with *"the reason this product exists"*, and this is the point
 * at which a model becomes a thing you can send someone.
 *
 * ⚠ **A Build sheet is composed into a DRAFT `Layout` and plotted by Draft's plotter.** That
 * is B1's argument doing its job: Draft's `plotPdf.ts` already handles paper units, viewport
 * clipping, lineweights, plot styles, ByLayer resolution and the transform chain that makes a
 * plotted sheet *measure correctly against a scale rule* — which its own header calls "the
 * only thing a plot is actually for". Rebuilding any of that here would be the fork paying
 * for itself in reverse.
 *
 * ⚠ **Build supplies exactly what Draft cannot:** which VIEW each viewport shows, and what
 * the titleblock's fields resolve to. Everything else is Draft's.
 *
 * ⚠ **Three things this owes, and ALL THREE were written long before anything called them:**
 * - §12.5: *"publishing reports open Errors on the sheets being published, with counts, and
 *   does not refuse."* `issue.ts`'s `publishReport()` has existed since Phase 1 and was
 *   referenced only by its own test.
 * - Invariant 10 / §12.5: *"anything that could not be represented in the export format is
 *   reported with a count — never silently dropped."* §0.6's `lossyExport` kind was declared
 *   at Phase 1 and had never been raised.
 * - §1.8's `missingProjectField` — same story, and the one that says most about the phase.
 *   Three kinds sat in `ISSUE_KINDS` for two phases with no raiser, because **the thing that
 *   raises them is the thing that issues a drawing**, and nothing issued a drawing until now.
 *
 * ⚠ **`lossyExport` and `missingProjectField` are NOT interchangeable**, and the split is the
 * distinction the panel exists to draw: a lost viewport is something the PDF could not carry,
 * an empty client name is something nobody ever supplied. One is a fact about the format, the
 * other is a fact about the project, and they want different people to do different things.
 */

import { tPlural } from "../../i18n/t";
import { failureText } from "../../failureText";
import { Layout, makeViewportFields } from "../../engine/scene/layout";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../../engine/scene/entity";
import { plotLayoutToPdf } from "../../engine/export/plotPdf";
import type { Drawing } from "../../engine/scene/drawing";
import type { ElementModel } from "../element/model";
import { publishReport, type Issue } from "../element/issue";
import {
  placedOn,
  SHEET_SIZES,
  titleblockFields,
  TITLEBLOCK_FIELD_ORIGIN,
  TITLEBLOCK_FIELD_PITCH,
  viewTitle,
  type Sheet,
  type Viewport,
} from "./sheet";
import { resolveSchedule } from "./schedule";
import {
  columnHeading,
  columnWidth,
  paginate,
  scheduleArea,
  scheduleCapacity,
  scheduleLines,
  scheduleTitle,
  SCHEDULE_LINE_HEIGHT,
  SCHEDULE_TEXT_HEIGHT,
  SCHEDULE_TITLE_HEIGHT,
} from "./scheduleTable";
import { scaleLabel, type View } from "./view";
import { revisionSchedule, revisionsOnSheet } from "./revision";

/** Millimetres to PDF points — the sheet is in mm, the page is in points. */
const POINTS_PER_MM = 72 / 25.4;

/** The layer paper-space furniture lands on. */
const PAPER_LAYER = "0";

/** What publishing a sheet produced, and what it owes the user. */
export interface PublishResult {
  readonly pdf: Uint8Array | null;
  /**
   * §12.5's report of open Errors on the sheets being published.
   *
   * ⚠ **Reported, never refused.** Same judgement as §7.1's code check: *"a set issued with a
   * known unsolved join is a decision someone can make; one issued without being told is
   * not."* A designer holding an intermediate state on purpose will otherwise find a tool that
   * does not check at all.
   */
  readonly errorReport: string | null;
  /** Invariant 10's losses, each with what was lost and why. */
  readonly losses: string[];
  /**
   * §0.6 issues raised by publishing — `lossyExport` (an **Event**) and `missingProjectField`
   * (an **Error**, and therefore counted in `errorReport`).
   */
  readonly issues: Issue[];
  readonly refusal: string | null;
}

/**
 * Compose a Build sheet into a Draft layout and plot it (§12.5).
 *
 * ⚠ **The viewport's scale is `1 / view.scale`**, because Draft's viewport stores *paper units
 * per model unit* while §12.1's scale is the denominator. Getting this inverted is the classic
 * way a sheet plots at 10,000:1 and looks empty, so it is written once, here.
 */
export async function publishSheet(
  drawing: Drawing,
  model: ElementModel,
  sheet: Sheet,
  issues: readonly Issue[],
): Promise<PublishResult> {
  const { layout, losses, issues: raised } = composeSheetLayout(model, sheet);

  // §12.5's error report — computed over the model's open issues **plus the ones publishing
  // itself raised**, reported, not refused. ⚠ Excluding the latter would let a sheet with a
  // blank client name publish silently, which is §1.8's whole complaint.
  const report = publishReport([...issues, ...raised], model.allMutes());

  let pdf: Uint8Array | null = null;
  let refusal: string | null = null;
  try {
    const plotted = await plotLayoutToPdf(drawing, layout, { pointsPerPaperUnit: POINTS_PER_MM });
    pdf = plotted.bytes;
    for (const loss of plotted.degraded) losses.push(loss);
  } catch (e) {
    // ⚠ A failed plot is REPORTED with its reason, never swallowed. A publish that returned
    // no bytes and no explanation is the silent failure invariant 10 exists to prevent.
    refusal = `Sheet ${sheet.number} could not be plotted: ${failureText(e)}`;
  }

  return { pdf, errorReport: report.message, losses, issues: raised, refusal };
}

/** What composing a sheet produced, before anything is plotted. */
export interface ComposedSheet {
  readonly layout: Layout;
  readonly losses: string[];
  readonly issues: Issue[];
}

/**
 * Compose a Build sheet into a Draft layout (§12.1, §12.2) — **separate from plotting on
 * purpose**.
 *
 * ⚠ **This is the half that is Build's**, and the half worth testing directly: which view each
 * viewport shows, at what scale, and what the titleblock resolves to. Plotting is Draft's and
 * has its own tests. Folding the two together would mean the only way to check a viewport's
 * scale was to read it back out of a PDF.
 */
export function composeSheetLayout(model: ElementModel, sheet: Sheet): ComposedSheet {
  const losses: string[] = [];
  const raised: Issue[] = [];

  const titleblock = sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined;
  const size = SHEET_SIZES[titleblock?.size ?? "A1"];
  if (!titleblock) {
    // ⚠ Not a refusal. §12.1 says a sheet IS a titleblock plus placed views, but refusing to
    // plot a check print because nobody has drawn a titleblock yet would make the tool useless
    // exactly when it is most useful. Reported as a loss instead.
    losses.push(`Sheet ${sheet.number} has no titleblock — plotted at A1 with no title block`);
  }

  const layout = new Layout(`sheet:${sheet.id}`, sheet.name, {
    width: size.width,
    height: size.height,
  });

  // §12.2's fields, resolved and drawn as paper-space text. ⚠ Read at plot time, never stored.
  if (titleblock) {
    const firstView = sheet.viewports[0] ? model.view(sheet.viewports[0].viewId) : undefined;
    const fields = titleblockFields(
      titleblock,
      sheet,
      model.project,
      firstView ? scaleLabel(firstView) : "As noted",
      // §12.4: the schedule is DERIVED from the clouds on this sheet's views, every time it is
      // read. ⚠ A sheet in its first issue genuinely has none, and §1.8's machinery reports
      // that empty field exactly as it reports any other.
      revisionSchedule(revisionsOnSheet(sheet, model.clouds(), model.revisions())),
    );
    fields.forEach((f, i) => {
      if (!f.value) {
        // ⚠ §1.8's OWN kind, and it is an **Error** — declared at Phase 1 and raised by nothing
        // until now. Not a `lossyExport`: nothing was lost crossing to PDF, something was never
        // there. A blank field looks like a drawing that is finished and merely terse; a
        // reported one is a drawing that is not issued yet.
        raised.push({
          kind: "missingProjectField",
          subject: sheet.id,
          message: `Sheet ${sheet.number}: titleblock field "${f.field}" has nothing behind it`,
        });
        return;
      }
      layout.space.put(
        makeText(
          `${sheet.id}:tb.${f.field}`,
          { x: 12, y: TITLEBLOCK_FIELD_ORIGIN + i * TITLEBLOCK_FIELD_PITCH },
          `${f.field}: ${f.value}`,
          2.5,
          PAPER_LAYER,
        ) as Entity,
      );
    });
  }

  // Each placed view becomes a Draft viewport.
  sheet.viewports.forEach((vp, index) => {
    const view = model.view(vp.viewId);
    if (!view) {
      losses.push(`Sheet ${sheet.number}: a viewport points at a view that no longer exists`);
      return;
    }
    // §14.2's last bullet. ⚠ A schedule is a TABLE, not a window onto the model — see
    // `drawScheduleTable`, and `scheduleTable.ts`'s header for why the two cannot share a path.
    if (view.type === "schedule") {
      drawScheduleTable(model, sheet, vp, view, index + 1, layout, losses);
      return;
    }

    // A window sized to leave the titleblock strip clear. ⚠ Crude, and deliberately so: §12.1
    // places views by dragging, which is a UI this slice does not build, so the geometry is a
    // sensible default rather than a guess dressed up as a layout engine.
    const width = size.width * 0.75;
    const height = size.height * 0.7;
    layout.space.put({
      id: `${sheet.id}:vp.${vp.id}`,
      layerId: PAPER_LAYER,
      ...DEFAULT_APPEARANCE,
      // ⚠ Draft's OWN factory, not a hand-written literal. A literal missing `color` plots as a
      // crash inside the plotter's ByLayer resolution rather than as a bad drawing, which is
      // exactly how this was found.
      ...makeViewportFields({ x: vp.at.x, y: vp.at.y }, width, height, {
        // ⚠ paper-per-model, the inverse of §12.1's denominator. See the note above.
        scale: 1 / view.scale,
        // §9's lock: an accidental scroll cannot destroy an established scale, and a published
        // sheet is exactly where that matters.
        locked: true,
        on: true,
      }),
    } as Entity);

    if (vp.showTitle) {
      layout.space.put(
        makeText(
          `${sheet.id}:vt.${vp.id}`,
          { x: vp.at.x - width / 2, y: vp.at.y - height / 2 - 8 },
          viewTitle(view, index + 1, scaleLabel(view)),
          3.5,
          PAPER_LAYER,
        ) as Entity,
      );
    }
  });

  if (losses.length) {
    raised.push({
      kind: "lossyExport",
      subject: sheet.id,
      message: tPlural("bim.publish.lostThings", losses.length, {
        sheet: sheet.number,
        items: losses.join("; "),
      }),
    });
  }

  return { layout, losses, issues: raised };
}

/**
 * Draw a schedule onto a sheet as a TABLE (§14.2's last bullet) — **Phase 5, slice 2.**
 *
 * ⚠⚠ **This is the seam the whole slice is.** Every mechanism it needs already existed — the
 * schedule (§14.1), the sheet (§12.1), the titleblock (§12.2) and Draft's plotter — and none of
 * them met. What was missing was the recognition that a schedule viewport is not a viewport:
 * `makeViewportFields` would have produced a window onto model space showing the building where
 * the door schedule belongs, at whatever number `view.scale` happened to hold.
 *
 * ⚠ **`Viewport.at` is NOT read for a schedule, and that is deliberate rather than an oversight.**
 * A table's position is decided by the paper it has to fit on: its width is its columns, its
 * height is its rows, and a full page is exactly the sheet's margin box — which is the same fact
 * that decides `scheduleCapacity`. Honouring a stored centre would put a page-height table half
 * off the sheet the first time a field was added to the titleblock, and it would do it silently.
 * `placeView` still records the box centre so the stored point is not a lie when it is written.
 *
 * ⚠ **The page this sheet shows is computed from the RUN, every time.** Nothing stores "starts at
 * row 47" — see `scheduleTable.ts`'s header. So a schedule that gained a door re-flows, and one
 * that lost forty leaves a continuation carrying its headings and nothing else, which is visible
 * on the paper rather than silent.
 */
function drawScheduleTable(
  model: ElementModel,
  sheet: Sheet,
  vp: Viewport,
  view: View,
  indexOnSheet: number,
  layout: Layout,
  losses: string[],
): void {
  const resolved = resolveSchedule(model, view);
  if ("refused" in resolved) {
    // ⚠ Reported, not thrown, and not drawn as an empty table either. A blank rectangle where a
    // schedule should be is the silent loss invariant 10 exists to prevent.
    losses.push(`Sheet ${sheet.number}: "${view.name}" could not be resolved — ${resolved.refused}`);
    return;
  }
  const { definition, result } = resolved;
  const lines = scheduleLines(definition, result);

  // §12.3's order, and the capacity of each sheet in the run read from that sheet's own paper —
  // so a run of A3 continuing onto A4 splits where each actually ends.
  const run = placedOn(model.sheets(), view.id);
  const capacities = run.map((s) =>
    scheduleCapacity(scheduleArea(s.titleblockId ? model.titleblock(s.titleblockId) : undefined)),
  );
  const { pages, overflow } = paginate(lines, capacities);
  const index = run.findIndex((s) => s.id === sheet.id);
  const page = pages[index];

  const area = scheduleArea(sheet.titleblockId ? model.titleblock(sheet.titleblockId) : undefined);
  const width = columnWidth(area, definition.fields.length);
  const top = area.bottom + area.height;
  const id = (part: string) => `${sheet.id}:sch.${vp.id}.${part}`;

  // §12.1's title, without a scale — see `scheduleTitle`.
  layout.space.put(
    makeText(
      id("title"),
      { x: area.left, y: top - SCHEDULE_TITLE_HEIGHT },
      scheduleTitle(view, indexOnSheet, index + 1, run.length),
      SCHEDULE_TITLE_HEIGHT,
      PAPER_LAYER,
    ) as Entity,
  );

  // The column headings — on EVERY page, so a reader holding sheet 3 knows what the columns are.
  const headY = top - SCHEDULE_LINE_HEIGHT * 2;
  definition.fields.forEach((_, i) => {
    layout.space.put(
      makeText(
        id(`head.${i}`),
        { x: area.left + i * width + 1, y: headY },
        columnHeading(definition, i),
        SCHEDULE_TEXT_HEIGHT,
        PAPER_LAYER,
      ) as Entity,
    );
  });

  const body = page?.lines ?? [];
  const bodyBottom = headY - body.length * SCHEDULE_LINE_HEIGHT;
  const tableWidth = width * definition.fields.length;

  // A rule under the headings and one under the last line. ⚠ Real linework rather than floating
  // text: a table without rules reads as a paragraph, and this plots through Draft's plotter with
  // everything else on the paper.
  for (const [part, y] of [["rule.head", headY - 2], ["rule.foot", bodyBottom - 2]] as const) {
    layout.space.put(
      makeLine(id(part), { x: area.left, y }, { x: area.left + tableWidth, y }, PAPER_LAYER) as Entity,
    );
  }

  body.forEach((line, i) => {
    const y = headY - (i + 1) * SCHEDULE_LINE_HEIGHT;
    if (line.kind === "heading") {
      layout.space.put(
        makeText(id(`grp.${page!.from + i}`), { x: area.left + 1, y }, line.text, SCHEDULE_TEXT_HEIGHT, PAPER_LAYER) as Entity,
      );
      return;
    }
    const cells = line.cells;
    if (line.kind === "total") {
      layout.space.put(
        makeText(id(`tot.${page!.from + i}`), { x: area.left + 1, y }, line.label, SCHEDULE_TEXT_HEIGHT, PAPER_LAYER) as Entity,
      );
    }
    cells.forEach((cell, c) => {
      // ⚠ The label of a total sits in the FIRST column, so its own first cell is skipped rather
      // than printed over the label. A total row's first field is not a number anyway.
      if (!cell || (line.kind === "total" && c === 0)) return;
      layout.space.put(
        makeText(
          id(`cell.${page!.from + i}.${c}`),
          { x: area.left + c * width + 1, y },
          cell,
          SCHEDULE_TEXT_HEIGHT,
          PAPER_LAYER,
        ) as Entity,
      );
    });
  });

  // ⚠ A continuation with nothing left on it says so ON THE PAPER. The schedule shrank since it
  // was placed — which is exactly what a table computed from live rows is supposed to do — and a
  // sheet carrying a heading and a blank page would otherwise read as a plotting failure.
  if (!body.length && index > 0) {
    layout.space.put(
      makeText(
        id("empty"),
        { x: area.left + 1, y: headY - SCHEDULE_LINE_HEIGHT },
        "(continued — no further rows)",
        SCHEDULE_TEXT_HEIGHT,
        PAPER_LAYER,
      ) as Entity,
    );
  }

  // ⚠ Invariant 10, on the LAST sheet of the run — the one whose reader would otherwise take a
  // last page for the end of the schedule. §14.2 splits across sheets; it does not truncate.
  if (overflow > 0 && index === run.length - 1) {
    losses.push(
      tPlural("bim.publish.scheduleOverflow", overflow, {
        sheet: sheet.number,
        view: view.name,
        sheets: tPlural("bim.plural.sheets", run.length),
      }),
    );
  }
}
