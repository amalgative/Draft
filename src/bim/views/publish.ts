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

import { t, tPlural } from "../../i18n/t";
import { failureText } from "../../failureText";
import { Layout, makeViewportFields } from "../../engine/scene/layout";
import { makeLayer } from "../../engine/scene/layer";
import type { LayerOverrideMap } from "../../engine/scene/vpOverride";
import { titleblockGeometry, TITLEBLOCK_GENERATED_BY } from "../../engine/scene/titleblockBuilder";
import type { TitleblockPreset } from "../../engine/scene/titleblockPreset";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  makeLine,
  makeText,
  type Entity,
} from "../../engine/scene/entity";
import { plotLayoutsToPdf, plotLayoutToPdf } from "../../engine/export/plotPdf";
import { Drawing } from "../../engine/scene/drawing";
import type { ElementModel } from "../element/model";
import { publishReport, type Issue } from "../element/issue";
import {
  placedOn,
  SHEET_SIZES,
  sortedSheets,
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
import { resolveViewPocheStyle, scaleLabel, type PocheStyle, type View } from "./view";
import { revisionSchedule, revisionsOnSheet } from "./revision";
import { regenerate } from "../element/solve";
import { applyViewGraphics, resolveView } from "./query";
import { viewRefusal } from "./view";
import { annotateView } from "./annotate";
import { emitCdPlanMarkers, resolveBackReference } from "./cdMarkers";
import { projectBimSectionOrElevation } from "./sectionView";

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

/** Per-view isolated layer and model-space target produced by `buildMultiViewPlotDrawing`. */
export interface PublishViewLayerInfo {
  readonly layerId: string;
  readonly target: { x: number; y: number };
}

/**
 * Compose a Build sheet into a Draft layout and plot it (§12.5).
 *
 * ⚠ **The viewport's scale is `1 / view.scale`**, because Draft's viewport stores *paper units
 * per model unit* while §12.1's scale is the denominator. Getting this inverted is the classic
 * way a sheet plots at 10,000:1 and looks empty, so it is written once, here.
 */
export interface PublishOptions {
  /** Optional print/publish-time cut pochè override (does not mutate the model). */
  readonly pocheOverride?: PocheStyle;
  /** Optional per-view isolated layer map from `buildMultiViewPlotDrawing`. */
  readonly viewLayerMap?: ReadonlyMap<string, PublishViewLayerInfo>;
  /** Optional titleblock preset to draw paper-space border & title block lines. */
  readonly titleblockPreset?: TitleblockPreset | null;
}

function centerOfEntities(entities: readonly Entity[]): { x: number; y: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of entities) {
    const b = entityBounds(e);
    if (!b) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * Build a shallow cloned `Drawing` where every unique non-schedule view across `sheets`
 * is emitted onto its own dedicated `vp-view:<viewId>` layer so multi-view sheets can
 * isolate each viewport via Draft's `layerOverrides` (`frozen: true`) during PDF/CAD export.
 */
export function buildMultiViewPlotDrawing(
  baseDrawing: Drawing,
  model: ElementModel,
  sheets: readonly Sheet[],
  opts?: { readonly pocheOverride?: PocheStyle },
): { plotDrawing: Drawing; viewLayerMap: Map<string, PublishViewLayerInfo> } {
  const viewLayerMap = new Map<string, PublishViewLayerInfo>();
  const uniqueViews: View[] = [];
  const seen = new Set<string>();
  for (const sheet of sheets) {
    for (const vp of sheet.viewports) {
      if (seen.has(vp.viewId)) continue;
      const view = model.view(vp.viewId);
      if (!view || view.type === "schedule") continue;
      seen.add(view.id);
      uniqueViews.push(view);
    }
  }

  if (uniqueViews.length === 0) {
    return { plotDrawing: baseDrawing, viewLayerMap };
  }

  const clone = new Drawing(baseDrawing.id, baseDrawing.name);
  clone.adoptFrom(baseDrawing);
  const space = clone.modelSpace();
  const stale = [...space.all()].filter(
    (e) =>
      e.generatedBy?.startsWith("element:") ||
      e.generatedBy?.startsWith("grid:") ||
      e.generatedBy?.startsWith("cd:"),
  );
  if (stale.length) space.remove(stale.map((e) => e.id));

  for (const view of uniqueViews) {
    const layerId = `vp-view:${view.id}`;
    if (!clone.layers().some((l) => l.id === layerId)) {
      const layer = makeLayer(layerId, "#000000");
      clone.addLayer({ ...layer, id: layerId, name: layerId });
    }

    let entities: Entity[] = [];
    if (view.type === "section" || view.type === "elevation") {
      entities = projectBimSectionOrElevation(model, view);
    } else if (
      view.type === "plan" ||
      view.type === "reflectedCeilingPlan" ||
      view.type === "callout"
    ) {
      const contents = resolveView(model, view, model.filters(), viewRefusal(view));
      if (!contents.refusal) {
        const effectivePoche = resolveViewPocheStyle(
          view,
          model.project.cutPocheDefault,
          opts?.pocheOverride,
        );
        const regen = regenerate(model, {
          detailLevel: view.detailLevel,
          scale: view.scale,
          visible: new Set(contents.elements.map((e) => e.id)),
          cutRoles: contents.cutRoles,
          pocheStyle: effectivePoche,
        });
        const styled = applyViewGraphics(regen.entities, contents.graphics);
        const annotated = annotateView(model, view);
        const markers = emitCdPlanMarkers(model, view);
        entities = [...styled, ...annotated.entities, ...markers];
      }
    } else {
      entities = regenerate(model, {
        detailLevel: view.detailLevel,
        scale: view.scale,
        visible: new Set(model.elements().map((e) => e.id)),
      }).entities;
    }

    const target = view.cropBox
      ? {
          x: (view.cropBox.minX + view.cropBox.maxX) / 2,
          y: (view.cropBox.minY + view.cropBox.maxY) / 2,
        }
      : centerOfEntities(entities);

    viewLayerMap.set(view.id, { layerId, target });
    for (const ent of entities) {
      space.put({ ...ent, id: `${view.id}:${ent.id}`, layerId } as Entity);
    }
  }

  return { plotDrawing: clone, viewLayerMap };
}

export async function publishSheet(
  drawing: Drawing,
  model: ElementModel,
  sheet: Sheet,
  issues: readonly Issue[],
  opts?: PublishOptions,
): Promise<PublishResult> {
  const { plotDrawing, viewLayerMap } = buildMultiViewPlotDrawing(drawing, model, [sheet], opts);
  const { layout, losses, issues: raised } = composeSheetLayout(model, sheet, {
    ...opts,
    viewLayerMap: opts?.viewLayerMap ?? viewLayerMap,
  });

  // §12.5's error report — computed over the model's open issues **plus the ones publishing
  // itself raised**, reported, not refused. ⚠ Excluding the latter would let a sheet with a
  // blank client name publish silently, which is §1.8's whole complaint.
  const report = publishReport([...issues, ...raised], model.allMutes());

  let pdf: Uint8Array | null = null;
  let refusal: string | null = null;
  try {
    const plotted = await plotLayoutToPdf(plotDrawing, layout, { pointsPerPaperUnit: POINTS_PER_MM });
    pdf = plotted.bytes;
    for (const loss of plotted.degraded) losses.push(loss);
  } catch (e) {
    // ⚠ A failed plot is REPORTED with its reason, never swallowed. A publish that returned
    // no bytes and no explanation is the silent failure invariant 10 exists to prevent.
    refusal = `Sheet ${sheet.number} could not be plotted: ${failureText(e)}`;
  }

  return { pdf, errorReport: report.message, losses, issues: raised, refusal };
}

export interface PublishSetResult extends PublishResult {
  readonly bookmarkCount: number;
}

/**
 * Publish an entire ordered BIM sheet set into a single multi-page PDF with PDF `/Outlines`
 * bookmarks (`<number> — <name>`) and optional print-time cut pochè override.
 */
export async function publishSheetSet(
  drawing: Drawing,
  model: ElementModel,
  sheets: readonly Sheet[],
  issues: readonly Issue[],
  opts?: PublishOptions,
): Promise<PublishSetResult> {
  const ordered = sortedSheets(sheets);
  if (!ordered.length) {
    return {
      pdf: null,
      errorReport: null,
      losses: [],
      issues: [],
      refusal: "no_sheets",
      bookmarkCount: 0,
    };
  }

  const { plotDrawing, viewLayerMap } = buildMultiViewPlotDrawing(drawing, model, ordered, opts);
  const effectiveOpts: PublishOptions = {
    ...opts,
    viewLayerMap: opts?.viewLayerMap ?? viewLayerMap,
  };

  const allLosses: string[] = [];
  const allRaised: Issue[] = [];
  const entries = ordered.map((sheet) => {
    const composed = composeSheetLayout(model, sheet, effectiveOpts);
    allLosses.push(...composed.losses);
    allRaised.push(...composed.issues);
    return {
      layout: composed.layout,
      options: { pointsPerPaperUnit: POINTS_PER_MM },
      bookmarkTitle: [sheet.number, sheet.name].join(" — "),
    };
  });

  const report = publishReport([...issues, ...allRaised], model.allMutes());
  let pdf: Uint8Array | null = null;
  let refusal: string | null = null;
  try {
    const plotted = await plotLayoutsToPdf(plotDrawing, entries, {
      title: model.project.name || "Sheet Set",
    });
    pdf = plotted.bytes;
    for (const loss of plotted.degraded) allLosses.push(loss);
  } catch (e) {
    refusal = `Sheet set could not be plotted: ${failureText(e)}`;
  }

  return {
    pdf,
    errorReport: report.message,
    losses: allLosses,
    issues: allRaised,
    refusal,
    bookmarkCount: pdf ? ordered.length : 0,
  };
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
export function composeSheetLayout(
  model: ElementModel,
  sheet: Sheet,
  opts?: PublishOptions,
): ComposedSheet {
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

  if (opts?.titleblockPreset) {
    const scaleSet = Array.from(
      new Set(
        sheet.viewports
          .map((vp) => model.view(vp.viewId))
          .filter((v): v is NonNullable<typeof v> => Boolean(v && v.type !== "schedule"))
          .map((v) => scaleLabel(v)),
      ),
    );
    const scaleSummary = scaleSet.length > 0 ? scaleSet.join(", ") : "As noted";
    const sheetRevs = revisionsOnSheet(sheet, model.clouds(), model.revisions());
    const tbGeom = titleblockGeometry({
      layout: opts.titleblockPreset.layout,
      paperWidth: size.width,
      paperHeight: size.height,
      ...(opts.titleblockPreset.margin !== undefined ? { margin: opts.titleblockPreset.margin } : {}),
      projectName: model.project.name || opts.titleblockPreset.defaultProjectName || "",
      projectNumber: model.project.number || "",
      sheetNumber: sheet.number,
      sheetTitle: sheet.name,
      clientName: model.project.clientName || opts.titleblockPreset.defaultClientName || "",
      scale: scaleSummary,
      drawnBy: model.project.drawnBy || opts.titleblockPreset.defaultDrawnBy || "",
      issueDate: model.project.issueDate || "",
      showRevisionSchedule: opts.titleblockPreset.showRevisionSchedule,
      revisions: sheetRevs.map((r) => ({ number: r.number, date: r.date, description: r.description })),
      showZoneGrid: opts.titleblockPreset.showZoneGrid,
      showNorthArrow: opts.titleblockPreset.showNorthArrow,
      showScaleBar: opts.titleblockPreset.showScaleBar,
    });
    tbGeom.segments.forEach((seg, i) => {
      layout.space.put({
        ...makeLine(`${sheet.id}:tbp.s.${i}`, seg.a, seg.b, PAPER_LAYER),
        generatedBy: TITLEBLOCK_GENERATED_BY,
      } as Entity);
    });
    tbGeom.texts.forEach((tx, i) => {
      layout.space.put({
        ...makeText(`${sheet.id}:tbp.t.${i}`, tx.at, tx.content, tx.height, PAPER_LAYER),
        generatedBy: TITLEBLOCK_GENERATED_BY,
      } as Entity);
    });
  }

  // §12.2's fields, resolved and drawn as paper-space text. ⚠ Read at plot time, never stored.
  if (titleblock) {
    const scaleSet = Array.from(
      new Set(
        sheet.viewports
          .map((vp) => model.view(vp.viewId))
          .filter((v): v is NonNullable<typeof v> => Boolean(v && v.type !== "schedule"))
          .map((v) => scaleLabel(v)),
      ),
    );
    const scaleSummary = scaleSet.length > 0 ? scaleSet.join(", ") : "As noted";
    const fields = titleblockFields(
      titleblock,
      sheet,
      model.project,
      scaleSummary,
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

    const sheetRevs = revisionsOnSheet(sheet, model.clouds(), model.revisions());
    if (sheetRevs.length > 0) {
      const tblW = Math.min(180, size.width * 0.25);
      const rowH = 6;
      const rows = sheetRevs.slice(-5);
      const tblH = (rows.length + 1) * rowH;
      const x0 = size.width - 12 - tblW;
      const yTop = 12 + tblH;
      const yBot = 12;
      const col1 = x0 + tblW * 0.16;
      const col2 = x0 + tblW * 0.42;
      layout.space.put(makeLine(`${sheet.id}:rev.top`, { x: x0, y: yTop }, { x: x0 + tblW, y: yTop }, PAPER_LAYER) as Entity);
      layout.space.put(makeLine(`${sheet.id}:rev.bot`, { x: x0, y: yBot }, { x: x0 + tblW, y: yBot }, PAPER_LAYER) as Entity);
      layout.space.put(makeLine(`${sheet.id}:rev.l`, { x: x0, y: yBot }, { x: x0, y: yTop }, PAPER_LAYER) as Entity);
      layout.space.put(makeLine(`${sheet.id}:rev.r`, { x: x0 + tblW, y: yBot }, { x: x0 + tblW, y: yTop }, PAPER_LAYER) as Entity);
      layout.space.put(makeLine(`${sheet.id}:rev.c1`, { x: col1, y: yBot }, { x: col1, y: yTop }, PAPER_LAYER) as Entity);
      layout.space.put(makeLine(`${sheet.id}:rev.c2`, { x: col2, y: yBot }, { x: col2, y: yTop }, PAPER_LAYER) as Entity);
      layout.space.put(makeText(`${sheet.id}:rev.h0`, { x: x0 + 2, y: yTop - 4 }, "REV", 2.2, PAPER_LAYER) as Entity);
      layout.space.put(makeText(`${sheet.id}:rev.h1`, { x: col1 + 2, y: yTop - 4 }, "DATE", 2.2, PAPER_LAYER) as Entity);
      layout.space.put(makeText(`${sheet.id}:rev.h2`, { x: col2 + 2, y: yTop - 4 }, "DESCRIPTION", 2.2, PAPER_LAYER) as Entity);
      rows.forEach((rev, rIdx) => {
        const yLine = yTop - rowH * (rIdx + 1);
        layout.space.put(makeLine(`${sheet.id}:rev.rl.${rIdx}`, { x: x0, y: yLine }, { x: x0 + tblW, y: yLine }, PAPER_LAYER) as Entity);
        layout.space.put(makeText(`${sheet.id}:rev.n.${rIdx}`, { x: x0 + 2, y: yLine - 4 }, rev.number, 2.1, PAPER_LAYER) as Entity);
        layout.space.put(makeText(`${sheet.id}:rev.d.${rIdx}`, { x: col1 + 2, y: yLine - 4 }, rev.date, 2.1, PAPER_LAYER) as Entity);
        layout.space.put(makeText(`${sheet.id}:rev.t.${rIdx}`, { x: col2 + 2, y: yLine - 4 }, rev.description, 2.1, PAPER_LAYER) as Entity);
      });
    }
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

    // A window sized to leave the titleblock strip clear unless the sheet composer set custom dims.
    const width = vp.widthMm && vp.widthMm > 0 ? vp.widthMm : size.width * 0.75;
    const height = vp.heightMm && vp.heightMm > 0 ? vp.heightMm : size.height * 0.7;
    const viewLayerInfo = opts?.viewLayerMap?.get(view.id);
    const layerOverrides: LayerOverrideMap = {};
    if (opts?.viewLayerMap && viewLayerInfo) {
      for (const info of opts.viewLayerMap.values()) {
        if (info.layerId !== viewLayerInfo.layerId) {
          layerOverrides[info.layerId] = { frozen: true };
        }
      }
    }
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
        ...(viewLayerInfo ? { target: viewLayerInfo.target } : {}),
        ...(Object.keys(layerOverrides).length > 0 ? { layerOverrides } : {}),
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
      const backRef = resolveBackReference(model, view);
      if (backRef) {
        layout.space.put(
          makeText(
            `${sheet.id}:vr.${vp.id}`,
            { x: vp.at.x - width / 2, y: vp.at.y - height / 2 - 12.5 },
            t("bim.cd.backRef", {
              index: String(backRef.viewportIndex),
              sheet: backRef.sheetNumber,
            }),
            2.4,
            PAPER_LAYER,
          ) as Entity,
        );
      }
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
