import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { CamSetupState } from "../../state/camSetupStore";
import type { CamToolPreset } from "./toolLibrary";
import type { CamSimTimeline } from "./camSimulation";
import type { NestResult } from "./nest2d";

export interface ShopSetupSheetInput {
  readonly jobName: string;
  readonly setup: CamSetupState;
  readonly tools: readonly CamToolPreset[];
  readonly timeline?: CamSimTimeline;
  readonly nest?: NestResult;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Deterministic print-ready HTML Shop Setup Sheet summary. */
export function buildShopSetupSheetHtml(input: ShopSetupSheetInput): string {
  const { jobName, setup, tools, timeline, nest } = input;
  const opRows = setup.operations
    .map((op) => {
      const tool = tools.find((tl) => tl.id === op.toolId);
      return `<tr><td>${esc(op.name)}</td><td>${esc(op.kind)}</td><td>${esc(tool?.name ?? op.toolId)}</td><td>${op.cutDepth.toFixed(1)}</td><td>${esc(op.cutSide ?? "outside")}</td><td>${esc(op.plungeMode ?? "straight")}</td></tr>`;
    })
    .join("");
  const toolRows = tools
    .map(
      (tl, i) =>
        `<tr><td>T${i + 1}</td><td>${esc(tl.name)}</td><td>${tl.diameter.toFixed(2)} mm</td><td>${tl.spindleRpm}</td><td>${tl.feedRate}</td><td>${tl.plungeFeed}</td><td>${tl.stepDown.toFixed(2)}</td></tr>`,
    )
    .join("");
  const nestSection = nest
    ? `<section><h2>Nest</h2><p>${nest.sheetCount} / ${nest.placements.length} / ${(nest.utilization * 100).toFixed(1)}%</p></section>`
    : "";
  const timeSection = timeline
    ? `<p>${(timeline.totalSec / 60).toFixed(1)}m (${(timeline.cutSec / 60).toFixed(1)} / ${(timeline.rapidSec / 60).toFixed(1)})</p>`
    : "";

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(jobName)}</title></head><body><h1>${esc(jobName)}</h1><p>${esc(setup.material)} | ${setup.stock.width}x${setup.stock.height}x${setup.stock.thickness} (${esc(setup.stock.origin)})</p>${timeSection}<section><h2>Operations</h2><table><thead><tr><th>Name</th><th>Kind</th><th>Tool</th><th>Depth</th><th>Side</th><th>Plunge</th></tr></thead><tbody>${opRows}</tbody></table></section><section><h2>Tools</h2><table><thead><tr><th>#</th><th>Name</th><th>Dia</th><th>RPM</th><th>Feed</th><th>Plunge</th><th>Step</th></tr></thead><tbody>${toolRows}</tbody></table></section>${nestSection}</body></html>`;
}

/** Generate an A4 PDF Shop Setup Sheet for operators (stock, tools, operations, cycle time, nesting). */
export async function buildShopSetupSheetPdf(input: ShopSetupSheetInput): Promise<Uint8Array> {
  const { jobName, setup, tools, timeline, nest } = input;
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let y = 795;
  const left = 42;
  const line = (text: string, size = 10, isBold = false) => {
    if (y < 48) return;
    page.drawText(text, {
      x: left,
      y,
      size,
      font: isBold ? bold : font,
      color: rgb(0.1, 0.12, 0.16),
    });
    y -= size + 6;
  };

  line(jobName || "Setup", 16, true);
  y -= 4;
  line([setup.material, `${setup.stock.width}x${setup.stock.height}x${setup.stock.thickness}`, setup.stock.origin].join(" | "), 10);
  if (timeline) {
    line(
      [`${(timeline.totalSec / 60).toFixed(2)}m`, `${(timeline.cutSec / 60).toFixed(2)}m`, `${(timeline.rapidSec / 60).toFixed(2)}m`, `x${timeline.passCount}`].join(" | "),
      10,
    );
  }
  y -= 10;

  line("Operations", 12, true);
  line(["Name", "Kind", "Tool", "Depth", "Side", "Plunge"].map((h) => h.padEnd(14)).join(""), 9, true);
  for (const op of setup.operations) {
    const tool = tools.find((tl) => tl.id === op.toolId)?.name ?? op.toolId;
    const row = [
      op.name.slice(0, 22).padEnd(24),
      op.kind.slice(0, 8).padEnd(10),
      tool.slice(0, 16).padEnd(18),
      `${op.cutDepth.toFixed(1)}mm`.padEnd(9),
      (op.cutSide ?? "outside").padEnd(10),
      op.plungeMode ?? "straight",
    ].join("");
    line(row, 8.5);
  }
  y -= 10;

  line("Tools", 12, true);
  line(["#", "Name", "Dia", "RPM", "Feed", "Plunge", "Step"].map((h) => h.padEnd(11)).join(""), 9, true);
  tools.forEach((tl, idx) => {
    const row = [
      `T${idx + 1}`.padEnd(5),
      tl.name.slice(0, 22).padEnd(24),
      `${tl.diameter.toFixed(2)}mm`.padEnd(10),
      String(tl.spindleRpm).padEnd(9),
      String(tl.feedRate).padEnd(9),
      String(tl.plungeFeed).padEnd(9),
      `${tl.stepDown.toFixed(2)}mm`,
    ].join("");
    line(row, 8.5);
  });

  if (nest) {
    y -= 10;
    line("Nesting", 12, true);
    line(
      [String(nest.sheetCount), String(nest.placements.length), String(nest.unplaced.length), `${(nest.utilization * 100).toFixed(1)}%`].join(" | "),
      10,
    );
    if (nest.sheetStats) {
      for (const st of nest.sheetStats) {
        line(
          [`#${st.sheetIndex + 1}`, String(st.partCount), `${(st.utilization * 100).toFixed(1)}%`].join(" | "),
          9,
        );
      }
    }
  }

  return pdf.save();
}
