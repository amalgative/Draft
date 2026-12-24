/**
 * One-click BIM Submittal / Permit Package ZIP bundler (pure domain module).
 *
 * Packages project manifest, quantity takeoff CSV, sheet index, element counts,
 * and (when present) the CSI specification book + submittal log CSV into a single
 * deterministic ZIP archive via `zipStore`.
 */

import { zipStore, type ZipEntry } from "../../io/zipStore";
import type { ElementModel } from "../element/model";
import { buildQuantityTakeoff, exportTakeoffCsv } from "../views/quantityTakeoff";
import { buildSubmittalLogCsv } from "./csiClauseTemplates";

const ENC = new TextEncoder();

export interface SubmittalPackageResult {
  readonly zip: Uint8Array;
  readonly fileName: string;
  readonly fileCount: number;
}

function slugifyProject(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return s || "project";
}

function csvCell(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

/** Build a deterministic submittal/permit package ZIP archive from a BIM ElementModel. */
export function buildSubmittalPackageZip(model: ElementModel): SubmittalPackageResult {
  const takeoff = buildQuantityTakeoff(model);
  const spec = model.spec();
  const sheets = model.sheets();
  const elements = model.elements();

  const catCounts = new Map<string, number>();
  for (const el of elements) {
    catCounts.set(el.category, (catCounts.get(el.category) ?? 0) + 1);
  }

  const manifest = {
    format: "amalgative-submittal-package",
    version: 1,
    projectName: model.project.name,
    projectNumber: model.project.number,
    generatedAt: new Date().toISOString(),
    counts: {
      levels: model.levels().length,
      elements: elements.length,
      views: model.views().length,
      sheets: sheets.length,
      specItems: spec?.items.length ?? 0,
      takeoffGrandTotal: takeoff.grandTotal,
    },
  };

  const sheetsCsvLines = [
    "Number,Name,Viewports",
    ...sheets.map((sh) =>
      [csvCell(sh.number), csvCell(sh.name), String(sh.viewports.length)].join(","),
    ),
  ];

  const elemSummaryLines = [
    "Category,Count",
    ...[...catCounts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([cat, count]) => `${cat},${count}`),
  ];

  const entries: ZipEntry[] = [
    { name: "manifest.json", bytes: ENC.encode(JSON.stringify(manifest, null, 2)) },
    { name: "quantity-takeoff.csv", bytes: ENC.encode(exportTakeoffCsv(takeoff)) },
    { name: "sheets-index.csv", bytes: ENC.encode(sheetsCsvLines.join("\n") + "\n") },
    { name: "elements-summary.csv", bytes: ENC.encode(elemSummaryLines.join("\n") + "\n") },
  ];

  if (spec) {
    entries.push({
      name: "spec-book.amspec.json",
      bytes: ENC.encode(JSON.stringify(spec, null, 2)),
    });
    entries.push({
      name: "submittal-log.csv",
      bytes: ENC.encode(buildSubmittalLogCsv(spec)),
    });
  }

  const fileName = `${slugifyProject(model.project.name)}-submittal-package.zip`;
  return {
    zip: zipStore(entries),
    fileName,
    fileCount: entries.length,
  };
}
