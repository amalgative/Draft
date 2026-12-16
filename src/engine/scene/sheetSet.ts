import type { Drawing } from "./drawing";
import type { BlockRefEntity, Entity } from "./entity";

export interface SheetInfo {
  id: string;
  number: number;
  name: string;
  paper: string;
  entityCount: number;
  viewportCount: number;
}

export interface SheetSetSummary {
  sheetCount: number;
  sheets: SheetInfo[];
}

export interface SheetSyncMeta {
  project?: string;
  revision?: string;
  now?: Date;
}

export interface SheetSyncPlan {
  textFieldsUpdated: number;
  titleBlocksUpdated: number;
  before: Entity[];
  after: Entity[];
}

const formatPaperSize = (w: number, h: number): string =>
  [Number(w.toFixed(2)), "x", Number(h.toFixed(2))].join("");

/** Build a summary of every layout sheet in the drawing in tab order. */
export function buildSheetSetSummary(drawing: Drawing): SheetSetSummary {
  const layouts = drawing.layouts();
  const sheets: SheetInfo[] = layouts.map((layout, idx) => {
    const entities = [...layout.space.all()];
    const viewportCount = entities.filter((e) => e.type === "viewport").length;
    return {
      id: layout.id,
      number: idx + 1,
      name: layout.name,
      paper: formatPaperSize(layout.paper.width, layout.paper.height),
      entityCount: entities.length,
      viewportCount,
    };
  });
  return {
    sheetCount: sheets.length,
    sheets,
  };
}

/** Format a sequential sheet code (padded to 2 digits when startAt < 100). */
export function formatSheetCode(prefix: string, seq: number, startAt: number): string {
  const digits = startAt >= 100 ? String(seq) : String(seq).padStart(2, "0");
  return [prefix, digits].join("");
}

/** Rename every sheet sequentially using `prefix` and `startAt`. */
export function renumberSheets(
  drawing: Drawing,
  prefix: string,
  startAt = 1,
): { renamed: number; names: string[] } {
  const layouts = drawing.layouts();
  const names: string[] = [];
  let renamed = 0;

  layouts.forEach((layout, idx) => {
    const nextName = formatSheetCode(prefix, startAt + idx, startAt);
    names.push(nextName);
    if (layout.name !== nextName && drawing.renameLayout(layout.id, nextName)) {
      renamed++;
    }
  });

  return { renamed, names };
}

function updatedTitleBlockAttributes(
  attrs: Record<string, string>,
  sheetNumber: number,
  sheetTotal: number,
  sheetName: string,
  meta: SheetSyncMeta,
): Record<string, string> | null {
  let changed = false;
  const next: Record<string, string> = { ...attrs };

  for (const key of Object.keys(attrs)) {
    const upper = key.trim().toUpperCase();
    let replacement: string | undefined;
    if (upper === "SHEET_NO" || upper === "SHEETNO" || upper === "SHEET_NUMBER") {
      replacement = String(sheetNumber);
    } else if (upper === "SHEET_NAME" || upper === "SHEETNAME" || upper === "TITLE") {
      replacement = sheetName;
    } else if (upper === "SHEET_TOTAL" || upper === "SHEETS" || upper === "TOTAL_SHEETS") {
      replacement = String(sheetTotal);
    } else if (meta.project && (upper === "PROJECT" || upper === "PROJECT_NAME")) {
      replacement = meta.project;
    } else if (meta.revision && (upper === "REVISION" || upper === "REV")) {
      replacement = meta.revision;
    }
    if (replacement !== undefined && next[key] !== replacement) {
      next[key] = replacement;
      changed = true;
    }
  }

  return changed ? next : null;
}

/** Iterate every title-block BlockRef across all layouts that changes under `meta`. */
function collectLayoutTitleBlockUpdates(
  drawing: Drawing,
  meta: SheetSyncMeta,
): Array<{ layoutSpace: { put(e: Entity): void }; ref: BlockRefEntity; next: BlockRefEntity }> {
  const layouts = drawing.layouts();
  const total = layouts.length;
  const updates: Array<{
    layoutSpace: { put(e: Entity): void };
    ref: BlockRefEntity;
    next: BlockRefEntity;
  }> = [];

  layouts.forEach((layout, idx) => {
    const sheetNumber = idx + 1;
    for (const entity of layout.space.all()) {
      if (entity.type !== "blockref" || !entity.attributes) continue;
      const ref = entity as BlockRefEntity;
      if (!ref.attributes) continue;
      const nextAttrs = updatedTitleBlockAttributes(
        ref.attributes,
        sheetNumber,
        total,
        layout.name,
        meta,
      );
      if (!nextAttrs) continue;
      updates.push({
        layoutSpace: layout.space,
        ref,
        next: { ...ref, attributes: nextAttrs },
      });
    }
  });

  return updates;
}

/**
 * Compute all cross-sheet dynamic text field refreshes AND title-block attribute
 * updates without mutating history directly (used by `SHEETSET` for undoable commits).
 */
export function collectSheetSyncChanges(
  drawing: Drawing,
  meta: SheetSyncMeta = {},
): SheetSyncPlan {
  const now = meta.now ?? new Date();
  const textPlan = drawing.fieldRefreshes(now, false);
  const blockUpdates = collectLayoutTitleBlockUpdates(drawing, meta);

  return {
    textFieldsUpdated: textPlan.after.length,
    titleBlocksUpdated: blockUpdates.length,
    before: [...textPlan.before, ...blockUpdates.map((u) => u.ref)],
    after: [...textPlan.after, ...blockUpdates.map((u) => u.next)],
  };
}

/**
 * Synchronize all dynamic text fields and per-sheet title-block attributes across
 * the drawing's layouts in place.
 */
export function syncSheetTitleFields(
  drawing: Drawing,
  meta: SheetSyncMeta = {},
): { textFieldsUpdated: number; titleBlocksUpdated: number } {
  const now = meta.now ?? new Date();
  const textFieldsUpdated = drawing.fieldRefreshes(now, false).after.length;
  drawing.refreshAllFields(now, false);

  const blockUpdates = collectLayoutTitleBlockUpdates(drawing, meta);
  for (const u of blockUpdates) {
    u.layoutSpace.put(u.next);
  }

  return {
    textFieldsUpdated,
    titleBlocksUpdated: blockUpdates.length,
  };
}

/**
 * Build a formula-backed Sheet Index table matrix summarizing all layouts in
 * the active drawing (`Sheet #`, `Sheet Name`, `Paper`, `Viewports`).
 */
export function buildSheetIndexCells(summary: SheetSetSummary): string[][] {
  const cells: string[][] = [
    ["SHEET INDEX", "", "", ""],
    ["Sheet #", "Sheet Name", "Paper", "Viewports"],
  ];

  for (const sheet of summary.sheets) {
    cells.push([
      String(sheet.number),
      sheet.name,
      sheet.paper,
      String(sheet.viewportCount),
    ]);
  }

  if (summary.sheets.length > 0) {
    const lastDataRow1Based = 2 + summary.sheets.length;
    cells.push([
      `=COUNT(A3:A${lastDataRow1Based})`,
      "TOTAL SHEETS",
      "",
      `=SUM(D3:D${lastDataRow1Based})`,
    ]);
  } else {
    cells.push(["0", "TOTAL SHEETS", "-", "0"]);
  }

  return cells;
}
