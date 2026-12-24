/**
 * Pure-TS COBie 2.4 facility handover workbook & CSV exporter (BIM 3.0 Phase D).
 * Zero external dependencies; keeps literals concise identifiers/headers.
 */

import { zipStore } from "../../io/zipStore";
import { levelAbove } from "../element/datum/level";
import type { ElementModel } from "../element/model";
import { resolveProjectParamValue } from "../element/projectParam";
import { resolveRoom } from "../element/room";
import { resolveElementSpecItem } from "../element/specLink";

export const COBIE_SHEET_NAMES = [
  "Facility",
  "Floor",
  "Space",
  "Type",
  "Component",
  "System",
  "Attribute",
] as const;
export type CobieSheetName = (typeof COBIE_SHEET_NAMES)[number];

export interface CobieSheet {
  readonly headers: string[];
  readonly rows: string[][];
}

export interface CobieWorkbook {
  readonly sheets: Record<CobieSheetName, CobieSheet>;
  readonly summary: {
    readonly floors: number;
    readonly spaces: number;
    readonly types: number;
    readonly components: number;
    readonly attributes: number;
  };
}

function csvEsc(cell: string): string {
  return /[",\n\r]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
}

function sheetToCsv(sheet: CobieSheet): string {
  const lines = [sheet.headers.map(csvEsc).join(",")];
  for (const row of sheet.rows) {
    lines.push(row.map(csvEsc).join(","));
  }
  return lines.join("\n");
}

function disciplineOf(category: string): string {
  if (category === "column" || category === "beam" || category === "brace" || category === "foundation") {
    return "Structural";
  }
  if (category === "genericModel") return "Equipment";
  return "Architectural";
}

export function buildCobieWorkbook(model: ElementModel): CobieWorkbook {
  const levels = model.levels();
  const levelById = new Map(levels.map((l) => [l.id, l]));
  const types = model.types();
  const typeById = new Map(types.map((t) => [t.id, t]));
  const rooms = model.elementsOfCategory("room");
  const components = model.elements().filter((e) => e.category !== "room");

  const facility: CobieSheet = {
    headers: ["Name", "ProjectName", "ProjectNumber", "Phase", "SiteAddress", "LinearUnits", "AreaUnits", "CRS"],
    rows: [
      [
        model.project.name || "Untitled",
        model.project.name || "",
        model.project.number || "",
        model.project.status || "",
        model.project.siteAddress || "",
        "millimeters",
        "squaremeters",
        model.project.sharedCoordinates?.crsName ?? "",
      ],
    ],
  };

  const floor: CobieSheet = {
    headers: ["Name", "ElevationMm", "HeightMm", "Category"],
    rows: levels.map((lvl) => {
      const above = levelAbove(levels, lvl.elevation);
      const h = above ? above.elevation - lvl.elevation : 3000;
      return [lvl.name, String(Math.round(lvl.elevation)), String(Math.round(h)), lvl.story ? "Floor" : "Level"];
    }),
  };

  const space: CobieSheet = {
    headers: ["Name", "Number", "FloorName", "UsableAreaM2", "VolumeM3"],
    rows: rooms.map((r) => {
      const geom = resolveRoom(model, r);
      const areaM2 = geom.area !== null ? (geom.area / 1e6).toFixed(2) : "";
      const volM3 = geom.volume !== null ? (geom.volume / 1e9).toFixed(2) : "";
      return [
        String(r.parameters["name"] ?? r.id),
        String(r.parameters["number"] ?? ""),
        levelById.get(r.level)?.name ?? r.level,
        areaM2,
        volM3,
      ];
    }),
  };

  const typeSheet: CobieSheet = {
    headers: ["Name", "Category", "SpecCode", "AssetType"],
    rows: types.map((typ) => {
      const spec = String(typ.values["specItemId"] ?? "");
      return [typ.name, typ.category, spec, "Fixed"];
    }),
  };

  const componentSheet: CobieSheet = {
    headers: ["Name", "TypeName", "FloorName", "Category", "Mark", "SpecCode"],
    rows: components.map((el) => {
      const typ = typeById.get(el.typeId);
      const spec = resolveElementSpecItem(model, el);
      return [
        el.id,
        typ?.name ?? el.typeId,
        levelById.get(el.level)?.name ?? el.level,
        el.category,
        String(el.parameters["mark"] ?? ""),
        spec?.code ?? "",
      ];
    }),
  };

  const sysBuckets = new Map<string, string[]>();
  for (const el of components) {
    const disc = disciplineOf(el.category);
    const list = sysBuckets.get(disc) ?? [];
    list.push(el.id);
    sysBuckets.set(disc, list);
  }
  const systemSheet: CobieSheet = {
    headers: ["Name", "Category", "ComponentCount"],
    rows: [...sysBuckets.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, ids]) => [name, name, String(ids.length)]),
  };

  const attrRows: string[][] = [];
  for (const el of model.elements()) {
    for (const def of model.projectParametersForCategory(el.category)) {
      const val = resolveProjectParamValue(model, el, def);
      if (val === null) continue;
      attrRows.push([
        def.name,
        "Component",
        el.id,
        String(val),
        def.kind,
      ]);
    }
  }
  const attributeSheet: CobieSheet = {
    headers: ["Name", "SheetName", "RowName", "Value", "Unit"],
    rows: attrRows,
  };

  return {
    sheets: {
      Facility: facility,
      Floor: floor,
      Space: space,
      Type: typeSheet,
      Component: componentSheet,
      System: systemSheet,
      Attribute: attributeSheet,
    },
    summary: {
      floors: floor.rows.length,
      spaces: space.rows.length,
      types: typeSheet.rows.length,
      components: componentSheet.rows.length,
      attributes: attributeSheet.rows.length,
    },
  };
}

export function exportCobieCsvBundle(model: ElementModel): Record<CobieSheetName, string> {
  const wb = buildCobieWorkbook(model);
  return {
    Facility: sheetToCsv(wb.sheets.Facility),
    Floor: sheetToCsv(wb.sheets.Floor),
    Space: sheetToCsv(wb.sheets.Space),
    Type: sheetToCsv(wb.sheets.Type),
    Component: sheetToCsv(wb.sheets.Component),
    System: sheetToCsv(wb.sheets.System),
    Attribute: sheetToCsv(wb.sheets.Attribute),
  };
}

export function exportCobieSingleCsv(model: ElementModel): string {
  const bundle = exportCobieCsvBundle(model);
  return COBIE_SHEET_NAMES.map((name) => "[" + name + "]\n" + bundle[name]).join("\n\n");
}

export interface CobieAuditFinding {
  readonly sheet: CobieSheetName;
  readonly rowName: string;
  readonly code: "missing_space_name" | "missing_space_number" | "missing_type_spec" | "missing_component_mark";
}

/** Validate COBie handover completeness before exporting a 7-sheet bundle. */
export function auditCobieReadiness(model: ElementModel): CobieAuditFinding[] {
  const findings: CobieAuditFinding[] = [];
  for (const room of model.elementsOfCategory("room")) {
    const name = String(room.parameters["name"] ?? "").trim();
    const num = String(room.parameters["number"] ?? "").trim();
    if (!name) findings.push({ sheet: "Space", rowName: room.id, code: "missing_space_name" });
    if (!num) findings.push({ sheet: "Space", rowName: room.id, code: "missing_space_number" });
  }
  for (const typ of model.types()) {
    const spec = String(typ.values["specItemId"] ?? "").trim();
    if (!spec) findings.push({ sheet: "Type", rowName: typ.name || typ.id, code: "missing_type_spec" });
  }
  for (const el of model.elements()) {
    if (el.category === "door" || el.category === "window") {
      const mark = String(el.parameters["mark"] ?? "").trim();
      if (!mark) findings.push({ sheet: "Component", rowName: el.id, code: "missing_component_mark" });
    }
  }
  return findings;
}

/** Pack all 7 COBie CSV sheets and `audit.json` into a deterministic store-only `.zip`. */
export function exportCobieZipBundle(model: ElementModel): {
  readonly zip: Uint8Array;
  readonly warnings: number;
  readonly summary: CobieWorkbook["summary"];
} {
  const wb = buildCobieWorkbook(model);
  const findings = auditCobieReadiness(model);
  const enc = new TextEncoder();
  const entries = COBIE_SHEET_NAMES.map((name) => ({
    name: `${name}.csv`,
    bytes: enc.encode(sheetToCsv(wb.sheets[name]) + "\n"),
  }));
  entries.push({
    name: "audit.json",
    bytes: enc.encode(
      JSON.stringify(
        {
          format: "cobie-audit",
          version: "2.4",
          summary: wb.summary,
          warningCount: findings.length,
          findings,
        },
        null,
        2,
      ) + "\n",
    ),
  });
  return {
    zip: zipStore(entries),
    warnings: findings.length,
    summary: wb.summary,
  };
}
