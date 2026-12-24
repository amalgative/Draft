/**
 * Export a BIM sheet (`Sheet`) directly to DWG (AC1015) or DXF (R2000)
 * by composing the sheet into a Draft `Layout` (`composeSheetLayout`) and delegating
 * to Draft's `exportDwg` / `exportDxf` writers with full loss reporting.
 */

import { t } from "../../i18n/t";
import { exportDxf } from "../../engine/export/dxf";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { dwgExportDegraded, exportDwg } from "../../io/dwgExport";
import { publishReport, type Issue } from "../element/issue";
import type { ElementModel } from "../element/model";
import { regenerate } from "../element/solve";
import { buildMultiViewPlotDrawing, composeSheetLayout } from "./publish";
import { sortedSheets, type Sheet } from "./sheet";

export interface BimSheetCadExportResult {
  readonly bytes: Uint8Array | null;
  readonly format: "dwg" | "dxf";
  readonly losses: string[];
  readonly errorReport: string | null;
  readonly refusal: string | null;
}

const utf8Encode = new TextEncoder();

/** Compose `sheet` into a temporary Draft `Drawing` (with model geometry + paper Layout) and write DWG or DXF. */
export function exportBimSheetToCad(
  drawing: Drawing,
  model: ElementModel,
  sheet: Sheet,
  issues: readonly Issue[],
  format: "dwg" | "dxf",
): BimSheetCadExportResult {
  const { layout, losses, issues: raised } = composeSheetLayout(model, sheet);
  const report = publishReport([...issues, ...raised], model.allMutes());

  const exp = new Drawing(drawing.id, sheet.name);
  for (const layer of drawing.layers()) {
    exp.addLayer(layer);
  }
  const modelEnts = [...drawing.modelSpace().all()];
  const sourceEnts = modelEnts.length > 0 ? modelEnts : regenerate(model).entities;
  for (const ent of sourceEnts) {
    // 3D BIM solids are not needed for 2D CAD plan sheets unless already flat; skip unsupported 3D solids cleanly or let exporter report.
    if (ent.type === "solid") continue;
    exp.modelSpace().put(ent);
  }

  const outLayout = exp.addLayout(layout.name, layout.paper, layout.id);
  for (const ent of layout.space.all()) {
    outLayout.space.put(ent);
  }

  if (format === "dxf") {
    const dxf = exportDxf(exp, "R2000", "millimeters", DEFAULT_UNITS);
    for (const d of dxf.report.degraded) losses.push(d);
    return {
      bytes: utf8Encode.encode(dxf.text),
      format: "dxf",
      losses,
      errorReport: report.message,
      refusal: null,
    };
  }

  const dwg = exportDwg(exp, { units: DEFAULT_UNITS });
  for (const d of dwgExportDegraded(dwg)) losses.push(d);
  if (!dwg.bytes) {
    return {
      bytes: null,
      format: "dwg",
      losses,
      errorReport: report.message,
      refusal: t("bim.refuse.sheetDwgFailed", { number: sheet.number }),
    };
  }
  return {
    bytes: dwg.bytes,
    format: "dwg",
    losses,
    errorReport: report.message,
    refusal: null,
  };
}

/** Export an ordered multi-sheet BIM set into a single multi-layout DWG or DXF file. */
export function exportBimSheetSetToCad(
  drawing: Drawing,
  model: ElementModel,
  sheets: readonly Sheet[],
  issues: readonly Issue[],
  format: "dwg" | "dxf",
): BimSheetCadExportResult {
  const ordered = sortedSheets(sheets);
  if (ordered.length === 0) {
    return {
      bytes: null,
      format,
      losses: [],
      errorReport: null,
      refusal: "no_sheets",
    };
  }

  const { plotDrawing, viewLayerMap } = buildMultiViewPlotDrawing(drawing, model, ordered);
  const exp = new Drawing(drawing.id, model.project.name || "SheetSet");
  for (const layer of plotDrawing.layers()) {
    exp.addLayer(layer);
  }
  for (const ent of plotDrawing.modelSpace().all()) {
    if (ent.type === "solid") continue;
    exp.modelSpace().put(ent);
  }

  const allLosses: string[] = [];
  const allRaised: Issue[] = [];
  for (const sheet of ordered) {
    const composed = composeSheetLayout(model, sheet, { viewLayerMap });
    allLosses.push(...composed.losses);
    allRaised.push(...composed.issues);
    const outLayout = exp.addLayout(composed.layout.name, composed.layout.paper, composed.layout.id);
    for (const ent of composed.layout.space.all()) {
      outLayout.space.put(ent);
    }
  }
  const report = publishReport([...issues, ...allRaised], model.allMutes());

  if (format === "dxf") {
    const dxf = exportDxf(exp, "R2000", "millimeters", DEFAULT_UNITS);
    for (const d of dxf.report.degraded) allLosses.push(d);
    return {
      bytes: utf8Encode.encode(dxf.text),
      format: "dxf",
      losses: allLosses,
      errorReport: report.message,
      refusal: null,
    };
  }

  const dwg = exportDwg(exp, { units: DEFAULT_UNITS });
  for (const d of dwgExportDegraded(dwg)) allLosses.push(d);
  if (!dwg.bytes) {
    return {
      bytes: null,
      format: "dwg",
      losses: allLosses,
      errorReport: report.message,
      refusal: t("bim.refuse.sheetDwgFailed", { number: ordered[0]!.number }),
    };
  }
  return {
    bytes: dwg.bytes,
    format: "dwg",
    losses: allLosses,
    errorReport: report.message,
    refusal: null,
  };
}
