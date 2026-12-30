import type { ElementModel } from "../element/model";
import { DISTANCE_PARAMETER, WIDTH_PARAMETER } from "../element/opening";

/**
 * Bidirectional Spreadsheet & Amalgative Sequence Parameter Link (`DATALINK` / `SEQBIM`)
 * plus Solibri-Class Model QA Checker (`MODELQA` / `QACHECK`).
 *
 * NOTE: Does NOT modify vendored `quantityLink.ts` (`.amqty`) or `scheduleStatus.ts` (`.amsts`).
 * Draft/Build owns geometry-derived quantities; Sequence & CSV only edit allowed metadata parameters.
 */

export const DATALINK_COLUMNS = [
  "elementId",
  "category",
  "typeName",
  "level",
  "number",
  "name",
  "mark",
  "fireRating",
  "finish",
  "hardwareSet",
  "comments",
] as const;

export const DATALINK_EDITABLE_KEYS = [
  "number",
  "name",
  "mark",
  "fireRating",
  "finish",
  "hardwareSet",
  "comments",
] as const;

export interface ScheduleCellChange {
  readonly elementId: string;
  readonly key: string;
  readonly oldValue: string;
  readonly newValue: string;
}

export interface ScheduleDiffResult {
  readonly matchedRows: number;
  readonly unmatchedRows: number;
  readonly unchangedCells: number;
  readonly changes: readonly ScheduleCellChange[];
}

const TARGET_CATEGORIES = new Set(["room", "door", "window", "wall"]);

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Export editable metadata schedule grid for Rooms, Doors, Windows, and Walls. */
export function exportBimScheduleGrid(model: ElementModel): string[][] {
  const rows: string[][] = [[...DATALINK_COLUMNS]];
  for (const el of model.elements()) {
    if (!TARGET_CATEGORIES.has(el.category)) continue;
    const typeName = model.type(el.typeId)?.name ?? "";
    const levelName = model.level(el.level)?.name ?? "";
    rows.push([
      el.id,
      el.category,
      typeName,
      levelName,
      ...DATALINK_EDITABLE_KEYS.map((k) => {
        const val = el.parameters[k];
        return val === undefined || val === null ? "" : String(val);
      }),
    ]);
  }
  return rows;
}

/** Serialize a 2D schedule grid to RFC-4180 CSV. */
export function formatGridCsv(grid: readonly (readonly string[])[]): string {
  return grid.map((r) => r.map((c) => csvCell(c)).join(",")).join("\n") + "\n";
}

/** Parse RFC-4180 CSV text into a 2D string array. */
export function parseCsvGrid(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

/**
 * Compute a non-mutating `old -> new` diff between an incoming CSV or Sequence
 * snapshot grid and the live BIM `ElementModel` (matched by `elementId` in col 0).
 */
export function diffBimScheduleGrid(
  model: ElementModel,
  grid: readonly (readonly string[])[],
): ScheduleDiffResult {
  if (grid.length < 2) {
    return { matchedRows: 0, unmatchedRows: 0, unchangedCells: 0, changes: [] };
  }
  const header = grid[0]!.map((h) => h.trim());
  const idIdx = header.indexOf("elementId");
  const keyColIdx = idIdx >= 0 ? idIdx : 0;

  let matchedRows = 0;
  let unmatchedRows = 0;
  let unchangedCells = 0;
  const changes: ScheduleCellChange[] = [];

  for (let r = 1; r < grid.length; r++) {
    const row = grid[r]!;
    const elId = (row[keyColIdx] ?? "").trim();
    if (!elId) continue;
    const el = model.element(elId);
    if (!el) {
      unmatchedRows++;
      continue;
    }
    matchedRows++;
    for (const key of DATALINK_EDITABLE_KEYS) {
      const col = header.indexOf(key);
      if (col < 0) continue;
      const incoming = (row[col] ?? "").trim();
      const existing = el.parameters[key] === undefined || el.parameters[key] === null
        ? ""
        : String(el.parameters[key]).trim();
      if (incoming === existing) {
        unchangedCells++;
      } else {
        changes.push({ elementId: elId, key, oldValue: existing, newValue: incoming });
      }
    }
  }

  return { matchedRows, unmatchedRows, unchangedCells, changes };
}

/** Apply a previewed schedule diff onto the BIM `ElementModel`. */
export function applyBimScheduleDiff(model: ElementModel, diff: ScheduleDiffResult): number {
  let applied = 0;
  for (const ch of diff.changes) {
    const el = model.element(ch.elementId);
    if (!el) continue;
    if (ch.newValue === "") {
      delete el.parameters[ch.key];
    } else {
      el.parameters[ch.key] = ch.newValue;
    }
    applied++;
  }
  return applied;
}

export type ModelQaRuleId =
  | "QA_FIRE_DOOR_RATING"
  | "QA_DUPLICATE_MARK"
  | "QA_ROOM_UNNUMBERED"
  | "QA_ADA_DOOR_CLEAR"
  | "QA_OPENING_OUT_OF_BOUNDS"
  | "QA_DEGENERATE_ELEMENT";

export interface ModelQaIssue {
  readonly ruleId: ModelQaRuleId;
  readonly severity: "error" | "warning";
  readonly elementId: string;
  readonly category: string;
  readonly level: string;
  readonly detail: string;
}

export interface ModelQaReport {
  readonly passed: boolean;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly issues: readonly ModelQaIssue[];
}

function parseFireRatingMinutes(raw: unknown): number {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return 0;
  const hr = /^(\d+(?:\.\d+)?)\s*H(?:R|OUR)?$/.exec(s);
  if (hr) return Math.round(Number(hr[1]) * 60);
  const min = /(\d+)/.exec(s);
  return min ? Number(min[1]) : 0;
}

/** Run Solibri-class deterministic QA checks over a BIM `ElementModel`. */
export function runBimModelQa(model: ElementModel, minDoorWidthMm = 815): ModelQaReport {
  const issues: ModelQaIssue[] = [];
  const marksByCat = new Map<string, Map<string, string>>();
  const levelName = (id: string) => model.level(id)?.name ?? id;

  for (const el of model.elements()) {
    const lv = levelName(el.level);

    // 1. Degenerate linear elements (< 100mm)
    if ((el.category === "wall" || el.category === "beam") && el.location?.kind === "line") {
      const len = Math.hypot(
        el.location.end.x - el.location.start.x,
        el.location.end.y - el.location.start.y,
      );
      if (len < 100) {
        issues.push({
          ruleId: "QA_DEGENERATE_ELEMENT",
          severity: "warning",
          elementId: el.id,
          category: el.category,
          level: lv,
          detail: "Length " + Math.round(len) + " mm < 100 mm",
        });
      }
    }

    // 2. Unnumbered / unnamed rooms
    if (el.category === "room") {
      const num = String(el.parameters.number ?? "").trim();
      const nm = String(el.parameters.name ?? "").trim();
      if (!num || !nm) {
        issues.push({
          ruleId: "QA_ROOM_UNNUMBERED",
          severity: "warning",
          elementId: el.id,
          category: el.category,
          level: lv,
          detail: "missing-name-or-number",
        });
      }
    }

    // 3. Duplicate mark / room number per category
    const markKey = el.category === "room" ? "number" : "mark";
    const markVal = String(el.parameters[markKey] ?? "").trim();
    if (markVal) {
      let seen = marksByCat.get(el.category);
      if (!seen) {
        seen = new Map();
        marksByCat.set(el.category, seen);
      }
      if (seen.has(markVal)) {
        issues.push({
          ruleId: "QA_DUPLICATE_MARK",
          severity: "error",
          elementId: el.id,
          category: el.category,
          level: lv,
          detail: "Duplicate " + markKey + " " + markVal,
        });
      } else {
        seen.set(markVal, el.id);
      }
    }

    // 4. Door fire rating vs host wall + ADA clear width + opening bounds
    if (el.category === "door" || el.category === "window") {
      const ty = model.type(el.typeId);
      const widthMm = Number(el.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 900);
      if (el.category === "door" && widthMm < minDoorWidthMm) {
        issues.push({
          ruleId: "QA_ADA_DOOR_CLEAR",
          severity: "error",
          elementId: el.id,
          category: el.category,
          level: lv,
          detail: Math.round(widthMm) + " mm < " + minDoorWidthMm + " mm",
        });
      }

      if (el.host.kind === "element") {
        const hostWall = model.element(el.host.id);
        if (hostWall && hostWall.location?.kind === "line") {
          const wallLen = Math.hypot(
            hostWall.location.end.x - hostWall.location.start.x,
            hostWall.location.end.y - hostWall.location.start.y,
          );
          const dist = Number(el.parameters[DISTANCE_PARAMETER] ?? 0);
          if (dist < 0 || dist > wallLen) {
            issues.push({
              ruleId: "QA_OPENING_OUT_OF_BOUNDS",
              severity: "error",
              elementId: el.id,
              category: el.category,
              level: lv,
              detail: Math.round(dist) + " mm outside wall " + Math.round(wallLen) + " mm",
            });
          }
          if (el.category === "door") {
            const wallFire = parseFireRatingMinutes(
              hostWall.parameters.fireRating ?? model.type(hostWall.typeId)?.values.fireRating,
            );
            const doorFire = parseFireRatingMinutes(
              el.parameters.fireRating ?? ty?.values.fireRating,
            );
            if (wallFire > 0 && doorFire < wallFire) {
              issues.push({
                ruleId: "QA_FIRE_DOOR_RATING",
                severity: "error",
                elementId: el.id,
                category: el.category,
                level: lv,
                detail: "Door " + doorFire + "m < wall " + wallFire + "m",
              });
            }
          }
        }
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
    issues,
  };
}

/** Convert QA punchlist report to a 2D grid ready for CSV or Amalgative Sequence push. */
export function formatModelQaGrid(report: ModelQaReport): string[][] {
  return [
    ["ruleId", "severity", "elementId", "category", "level", "detail"],
    ...report.issues.map((i) => [i.ruleId, i.severity, i.elementId, i.category, i.level, i.detail]),
  ];
}
