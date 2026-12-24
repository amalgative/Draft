/**
 * Redline → BIM Sheet Composer live round-trip helpers (pure domain module).
 *
 * Maps Redline markup centers onto paper-mm coordinates, imports XFDF/JSON markups
 * onto `REDLINE-MARKUPS` through undo history, and exports deterministic resolution reports.
 */

import { failureText } from "../../failureText";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import {
  collectRedlineMarkups,
  type RedlineMarkupItem,
} from "../../io/redlineOverlay";
import {
  importMarkupsFromText,
  REDLINE_MARKUPS_COLOR,
  REDLINE_MARKUPS_LAYER,
} from "../../io/xfdfImport";
import {
  fetchPlanroomMarkupSet,
  getPlanroom,
  joinPlanroom,
} from "../../net/redlineClient";

/** Map a Redline markup item into clamped paper-mm SVG coordinates on a sheet. */
export function mapRedlineToSheetPaper(
  item: RedlineMarkupItem,
  sheetSize: { readonly width: number; readonly height: number },
  marginMm: number,
  idx: number,
): { readonly x: number; readonly y: number } {
  const pad = Math.max(8, marginMm + 8);
  const cx = item.center.x;
  const cy = item.center.y;
  const inSheet =
    Number.isFinite(cx) &&
    Number.isFinite(cy) &&
    cx >= 0 &&
    cy >= 0 &&
    cx <= sheetSize.width &&
    cy <= sheetSize.height &&
    (cx > 0 || cy > 0);
  if (inSheet) {
    return {
      x: Math.max(pad, Math.min(sheetSize.width - pad, cx)),
      y: Math.max(pad, Math.min(sheetSize.height - pad, cy)),
    };
  }
  const cols = 4;
  return {
    x: marginMm + 28 + (idx % cols) * 44,
    y: marginMm + 24 + Math.floor(idx / cols) * 24,
  };
}

/** Parse XFDF or JSON markup text and append entities onto `REDLINE-MARKUPS` via undo history. */
export function importRedlineTextIntoDrawing(
  drawing: Drawing,
  rawText: string,
): { readonly imported: number; readonly error: string | null } {
  let layer = drawing
    .layers()
    .find((l) => l.name.toLowerCase() === REDLINE_MARKUPS_LAYER.toLowerCase());
  if (!layer) {
    const created = makeLayer(REDLINE_MARKUPS_LAYER, REDLINE_MARKUPS_COLOR);
    drawing.addLayer(created);
    layer = created;
  }
  let parsed: ReturnType<typeof importMarkupsFromText>;
  let seq = 0;
  const stamp = Date.now();
  try {
    parsed = importMarkupsFromText(rawText, {
      nextId: () => `rm-${stamp}-${++seq}`,
      layerId: layer.id,
      baseUnit: "millimeters",
    });
  } catch (err) {
    return {
      imported: 0,
      error: failureText(err),
    };
  }
  if (parsed.entities.length === 0) {
    return { imported: 0, error: null };
  }
  historyFor(drawing).execute(
    new ModifyEntitiesCommand(drawing, [], parsed.entities, "ImportRedlines"),
  );
  return { imported: parsed.entities.length, error: null };
}

/** Serialize the current Redline markup resolution status for round-trip sync. */
export function serializeRedlineResolutionReport(
  drawing: Drawing,
  sheetNumber: string,
): string {
  const items = collectRedlineMarkups(drawing).map((item) => ({
    entityId: item.entityId,
    type: item.type,
    label: item.label,
    resolved: item.resolved,
    center: item.center,
  }));
  return JSON.stringify(
    {
      format: "amalgative-redline-status",
      version: 1,
      sheetNumber,
      items,
    },
    null,
    2,
  );
}

/** Pull a markup set from a live Redline Planroom directly onto `REDLINE-MARKUPS`. */
export async function pullPlanroomMarkupsIntoDrawing(
  drawing: Drawing,
  opts: {
    readonly serverUrl: string;
    readonly code: string;
    readonly identity: string;
    readonly setId?: string;
  },
): Promise<{ readonly imported: number; readonly error: string | null }> {
  try {
    const joined = await joinPlanroom(opts.serverUrl, {
      code: opts.code,
      identity: opts.identity,
    });
    let setId = opts.setId;
    if (!setId) {
      const snap = await getPlanroom(opts.serverUrl, joined.planroomId, joined.ticket);
      const firstSet = (snap as { markupSets?: { setId?: string }[] }).markupSets?.[0];
      setId = firstSet?.setId ?? "latest";
    }
    const payload = await fetchPlanroomMarkupSet(
      opts.serverUrl,
      joined.planroomId,
      joined.ticket,
      setId,
    );
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    return importRedlineTextIntoDrawing(drawing, raw);
  } catch (err) {
    return {
      imported: 0,
      error: failureText(err),
    };
  }
}
