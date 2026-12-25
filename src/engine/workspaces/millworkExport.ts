/**
 * Export Millwork nested sheet layouts to pure ASCII R12/AC1009 DXF,
 * one layer per sheet (`SHEET_1`..`SHEET_N`) plus `CUT_PARTS`, `TEXT_LABELS`, and `GRAIN`.
 */
import type { NestResult } from "../cam/nest2d";

function dxfNum(n: number): string {
  return Number.isFinite(n) ? n.toFixed(3) : "0.000";
}

function pushLine(out: string[], layer: string, x1: number, y1: number, x2: number, y2: number): void {
  out.push(
    "0", "LINE",
    "8", layer,
    "10", dxfNum(x1),
    "20", dxfNum(y1),
    "30", "0.0",
    "11", dxfNum(x2),
    "21", dxfNum(y2),
    "31", "0.0",
  );
}

function pushRect(out: string[], layer: string, x: number, y: number, w: number, h: number): void {
  pushLine(out, layer, x, y, x + w, y);
  pushLine(out, layer, x + w, y, x + w, y + h);
  pushLine(out, layer, x + w, y + h, x, y + h);
  pushLine(out, layer, x, y + h, x, y);
}

function pushText(out: string[], layer: string, x: number, y: number, height: number, text: string): void {
  const safe = text.replace(/[\r\n]+/g, " ").replace(/[^\x20-\x7e]/g, "?");
  out.push(
    "0", "TEXT",
    "8", layer,
    "10", dxfNum(x),
    "20", dxfNum(y),
    "30", "0.0",
    "40", dxfNum(height),
    "1", safe,
  );
}

export function exportNestedSheetsToDxf(
  nest: NestResult,
  sheetWidth: number,
  sheetHeight: number,
  gapMm = 200,
): string {
  const sheetCount = Math.max(1, nest.sheetCount);
  const layers: { name: string; color: number }[] = [
    { name: "0", color: 7 },
    { name: "CUT_PARTS", color: 1 },
    { name: "TEXT_LABELS", color: 3 },
    { name: "GRAIN", color: 5 },
  ];
  for (let i = 0; i < sheetCount; i++) {
    layers.push({ name: "SHEET_" + String(i + 1), color: 8 });
  }

  const out: string[] = [
    "0", "SECTION",
    "2", "HEADER",
    "9", "$ACADVER",
    "1", "AC1009",
    "9", "$INSUNITS",
    "70", "4",
    "0", "ENDSEC",
    "0", "SECTION",
    "2", "TABLES",
    "0", "TABLE",
    "2", "LAYER",
    "70", String(layers.length),
  ];

  for (const ly of layers) {
    out.push(
      "0", "LAYER",
      "2", ly.name,
      "70", "0",
      "62", String(ly.color),
      "6", "CONTINUOUS",
    );
  }

  out.push(
    "0", "ENDTAB",
    "0", "ENDSEC",
    "0", "SECTION",
    "2", "ENTITIES",
  );

  for (let s = 0; s < sheetCount; s++) {
    const ox = s * (sheetWidth + gapMm);
    const layer = "SHEET_" + String(s + 1);
    pushRect(out, layer, ox, 0, sheetWidth, sheetHeight);
    pushText(out, "TEXT_LABELS", ox + 20, sheetHeight + 25, 36, "Sheet " + String(s + 1));

    const placed = nest.placements.filter((p) => p.sheetIndex === s);
    for (const p of placed) {
      const px = ox + p.x;
      const py = p.y;
      pushRect(out, "CUT_PARTS", px, py, p.width, p.height);
      const labelH = Math.max(10, Math.min(24, Math.min(p.width, p.height) * 0.14));
      pushText(out, "TEXT_LABELS", px + 10, py + p.height * 0.5, labelH, p.id);

      // Grain arrow along primary (unrotated length) axis
      const cx = px + p.width * 0.5;
      const cy = py + p.height * 0.28;
      if (!p.rotate90) {
        const len = Math.min(p.width * 0.35, 160);
        pushLine(out, "GRAIN", cx - len * 0.5, cy, cx + len * 0.5, cy);
        pushLine(out, "GRAIN", cx + len * 0.5, cy, cx + len * 0.5 - 12, cy + 8);
        pushLine(out, "GRAIN", cx + len * 0.5, cy, cx + len * 0.5 - 12, cy - 8);
      } else {
        const len = Math.min(p.height * 0.35, 160);
        pushLine(out, "GRAIN", cx, cy - len * 0.5, cx, cy + len * 0.5);
        pushLine(out, "GRAIN", cx, cy + len * 0.5, cx - 8, cy + len * 0.5 - 12);
        pushLine(out, "GRAIN", cx, cy + len * 0.5, cx + 8, cy + len * 0.5 - 12);
      }
    }
  }

  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n") + "\n";
}
