/**
 * Sequence 4D schedule-to-sheet linking helper (pure domain module).
 *
 * Creates or refreshes a dedicated `4D Phasing Plan` view, stamps a live `calloutNote`
 * progress banner summarizing completion counts at `activeDate`, and places it onto
 * sheet `S4D-01` ready for visual composition or PDF/DWG publishing.
 */

import type { ElementModel } from "../element/model";
import { buildSpecTakeoff, type SpecTakeoffSummary } from "../element/specLink";
import { exportLinks } from "../io/quantityLink";
import type { ScheduleStatusDocument } from "../io/scheduleStatus";
import {
  uploadDraftSpaceAsset,
  type ClientCallOpts,
  type DraftSpaceAsset,
} from "../../net/draftSpacesClient";
import type { DraftSpaceWorksetContext } from "../state/worksetSync";
import type { DetailOverlayAnnotation } from "./annotation";
import { summarize4DStatus } from "./scheduleColour";
import { makeSheet, TITLEBLOCK_FIELDS, type Sheet, type Titleblock } from "./sheet";
import { makeView, type View } from "./view";

export const SCHEDULE_4D_VIEW_NAME = "4D Phasing Plan";
export const SCHEDULE_4D_SHEET_NUMBER = "S4D-01";
export const SCHEDULE_4D_NOTE_ID = "ann:4d-status-note";

export interface Link4DSheetResult {
  readonly view: View;
  readonly sheet: Sheet;
  readonly note: DetailOverlayAnnotation;
  readonly percentComplete: number;
}

/** Create or refresh the linked `4D Phasing Plan` view, progress overlay note, and `S4D-01` sheet. */
export function link4DPhasingToSheet(
  model: ElementModel,
  doc: ScheduleStatusDocument,
  activeDate?: string,
): Link4DSheetResult {
  const dateLabel = activeDate ?? doc.dataDate ?? "";
  const summary = summarize4DStatus(model, doc, {
    date: dateLabel || undefined,
    colourUnknown: true,
  });

  const levelId = model.activeLevel()?.id ?? model.levels()[0]?.id ?? "";
  let view = model.views().find((v) => v.name === SCHEDULE_4D_VIEW_NAME && v.type === "plan");
  if (!view) {
    view = makeView(model.mint(), SCHEDULE_4D_VIEW_NAME, "plan", levelId);
    view.scale = 100;
    view.detailLevel = "coarse";
    model.addView(view);
  }

  const label = [
    SCHEDULE_4D_VIEW_NAME,
    dateLabel || undefined,
    `${summary.percentComplete}% (${summary.complete}/${summary.total})`,
  ]
    .filter(Boolean)
    .join(" · ");

  const note: DetailOverlayAnnotation = {
    kind: "detail",
    id: SCHEDULE_4D_NOTE_ID,
    viewId: view.id,
    detailKind: "calloutNote",
    points: [
      { x: 0, y: 0 },
      { x: 800, y: 400 },
    ],
    color: "#0284c7",
    label,
  };
  model.addAnnotation(note);

  let sheet = model.sheets().find((s) => s.number === SCHEDULE_4D_SHEET_NUMBER);
  if (!sheet) {
    let tb: Titleblock | undefined = model.titleblocks()[0];
    if (!tb) {
      tb = {
        id: model.mint(),
        name: "Standard A1",
        size: "A1",
        fields: [...TITLEBLOCK_FIELDS],
      };
      model.addTitleblock(tb);
    }
    sheet = makeSheet(model.mint(), SCHEDULE_4D_SHEET_NUMBER, SCHEDULE_4D_VIEW_NAME);
    sheet.titleblockId = tb.id;
    model.addSheet(sheet);
  }

  if (!sheet.viewports.some((vp) => vp.viewId === view!.id)) {
    sheet.viewports.push({
      id: model.mint(),
      viewId: view.id,
      at: { x: 420, y: 310 },
      widthMm: 620,
      heightMm: 410,
      showTitle: true,
    });
  }

  return {
    view,
    sheet,
    note,
    percentComplete: summary.percentComplete,
  };
}

export interface Sequence4DPackage {
  readonly format: "amalgative-4d-package";
  readonly version: 1;
  readonly sheetNumber: string;
  readonly activeDate: string;
  readonly percentComplete: number;
  readonly takeoff: SpecTakeoffSummary;
  readonly links: ReturnType<typeof exportLinks>["links"];
}

/** Build a portable 4D phasing + sheet + CSI takeoff + quantity-link package for Sequence sync. */
export function build4DSequencePackage(
  model: ElementModel,
  doc: ScheduleStatusDocument,
  activeDate?: string,
): Sequence4DPackage {
  const dateLabel = activeDate ?? doc.dataDate ?? "";
  const linked = link4DPhasingToSheet(model, doc, dateLabel || undefined);
  const takeoff = buildSpecTakeoff(model);
  const linksDoc = exportLinks(model, model.quantityLinks());
  return {
    format: "amalgative-4d-package",
    version: 1,
    sheetNumber: linked.sheet.number,
    activeDate: dateLabel,
    percentComplete: linked.percentComplete,
    takeoff,
    links: linksDoc.links,
  };
}

/** Upload the linked 4D Sequence phasing package directly to the connected Draft Space. */
export async function push4DPackageToDraftSpace(
  model: ElementModel,
  doc: ScheduleStatusDocument,
  ctx: DraftSpaceWorksetContext,
  activeDate?: string,
  opts: ClientCallOpts = {},
): Promise<DraftSpaceAsset> {
  const pkg = build4DSequencePackage(model, doc, activeDate);
  const slug =
    (model.project.name || "project")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "project";
  const name = `${slug}-4d-package.json`;
  const bytes = new TextEncoder().encode(JSON.stringify(pkg, null, 2) + "\n");
  return uploadDraftSpaceAsset(
    ctx.baseUrl,
    ctx.spaceId,
    ctx.ticket,
    { name, bytes, contentType: "application/json" },
    { ...opts, resumable: false },
  );
}
