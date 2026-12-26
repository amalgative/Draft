/**
 * Unified "Publish Full CD Set" ZIP bundler (Wave 21).
 *
 * Combines the multi-sheet PDF set, CSI Project Manual PDF, Quantity Takeoff &
 * Elements Summary CSVs, Sheet Index CSV, Submittal Log, `.amspec.json`, and
 * per-category Door/Window/Room/Wall schedule CSVs into one deterministic ZIP.
 */

import { zipStore, type ZipEntry } from "../../io/zipStore";
import type { Drawing } from "../../engine/scene/drawing";
import type { ElementModel } from "../element/model";
import type { Issue } from "../element/issue";
import { buildQuantityTakeoff, exportTakeoffCsv } from "../views/quantityTakeoff";
import { makeSchedule, scheduleRows } from "../views/schedule";
import { columnHeading, formatCell } from "../views/scheduleTable";
import { publishSheetSet } from "../views/publish";
import { exportSpecManualPdf } from "./specPdf";
import { buildSubmittalLogCsv } from "./csiClauseTemplates";
import { runChunkedAsync } from "../../engine/asyncProgress";

const ENC = new TextEncoder();

export interface CdSetPackageResult {
  readonly zip: Uint8Array;
  readonly fileName: string;
  readonly fileCount: number;
  readonly sheetCount: number;
  readonly hasSpecManual: boolean;
}

function slugify(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return s || "project";
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function scheduleToCsv(
  model: ElementModel,
  category: "door" | "window" | "room" | "wall",
  fields: readonly string[],
): string {
  const sched = makeSchedule(category, [...fields]);
  const res = scheduleRows(model, sched, model.elements());
  const head = fields.map((_, i) => csvCell(columnHeading(sched, i))).join(",");
  const rows = res.groups.flatMap((g) => g.rows);
  const body = rows.map((r) => fields.map((f) => csvCell(formatCell(r.cells[f]))).join(","));
  return [head, ...body].join("\n") + "\n";
}

/**
 * Build a complete Construction Documents ZIP package asynchronously with
 * progress callbacks so large models remain responsive.
 */
export async function buildFullCdSetZip(
  drawing: Drawing,
  model: ElementModel,
  issues: readonly Issue[] = [],
  onProgress?: (fraction: number, label: string) => void,
): Promise<CdSetPackageResult> {
  const takeoff = buildQuantityTakeoff(model);
  const spec = model.spec();
  const sheets = model.sheets();
  const elements = model.elements();

  onProgress?.(0.1, "manifest");

  const catCounts = new Map<string, number>();
  for (const el of elements) {
    catCounts.set(el.category, (catCounts.get(el.category) ?? 0) + 1);
  }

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
      .map(([cat, count]) => cat + "," + String(count)),
  ];

  const entries: ZipEntry[] = [
    { name: "quantity-takeoff.csv", bytes: ENC.encode(exportTakeoffCsv(takeoff)) },
    { name: "sheets-index.csv", bytes: ENC.encode(sheetsCsvLines.join("\n") + "\n") },
    { name: "elements-summary.csv", bytes: ENC.encode(elemSummaryLines.join("\n") + "\n") },
  ];

  const schedDefs: readonly {
    readonly file: string;
    readonly category: "door" | "window" | "room" | "wall";
    readonly fields: readonly string[];
  }[] = [
    { file: "schedules/doors.csv", category: "door", fields: ["mark", "type", "level", "width", "height", "fireRating", "specCode"] },
    { file: "schedules/windows.csv", category: "window", fields: ["mark", "type", "level", "width", "height", "sillHeight", "specCode"] },
    { file: "schedules/rooms.csv", category: "room", fields: ["number", "name", "level"] },
    { file: "schedules/walls.csv", category: "wall", fields: ["type", "level", "thickness", "height", "structural", "specCode"] },
  ];

  await runChunkedAsync(
    schedDefs,
    (def) => {
      entries.push({
        name: def.file,
        bytes: ENC.encode(scheduleToCsv(model, def.category, def.fields)),
      });
    },
    (done, total) => onProgress?.(0.15 + (done / Math.max(1, total)) * 0.25, "schedules"),
    1,
  );

  if (sheets.length > 0) {
    onProgress?.(0.45, "sheets");
    try {
      const pdfRes = await publishSheetSet(drawing, model, sheets, issues);
      if (pdfRes.pdf && pdfRes.pdf.length > 0) {
        entries.push({ name: "sheets-set.pdf", bytes: pdfRes.pdf });
      }
    } catch {
      // Continue bundling remaining CD artifacts if a single sheet cannot render
    }
  }

  let hasSpecManual = false;
  if (spec) {
    onProgress?.(0.75, "specs");
    entries.push({ name: "spec-book.amspec.json", bytes: ENC.encode(JSON.stringify(spec, null, 2)) });
    entries.push({ name: "submittal-log.csv", bytes: ENC.encode(buildSubmittalLogCsv(spec)) });
    try {
      const manual = await exportSpecManualPdf(spec);
      if (manual.length > 0) {
        entries.push({ name: "project-manual.pdf", bytes: manual });
        hasSpecManual = true;
      }
    } catch {
      // Keep JSON + CSV even if PDF font/render fails
    }
  }

  const manifest = {
    format: "amalgative-cd-set",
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
    files: [...entries.map((e) => e.name), "manifest.json"],
  };
  entries.unshift({ name: "manifest.json", bytes: ENC.encode(JSON.stringify(manifest, null, 2)) });

  onProgress?.(0.95, "zip");
  const fileName = slugify(model.project.name) + "-cd-set.zip";
  const zip = zipStore(entries);
  onProgress?.(1, "done");
  return {
    zip,
    fileName,
    fileCount: entries.length,
    sheetCount: sheets.length,
    hasSpecManual,
  };
}
