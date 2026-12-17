import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { exportBaseName } from "../../state/documents";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import { recordSuiteActivity } from "../../net/suiteActivity";
import {
  buildRedlineHandoffUrls,
  createPlanroomShare,
  joinHuddle,
  joinPlanroom,
  publishPdfToPlanroom,
  sanitizeHuddleDocId,
  uploadPdfToHuddle,
} from "../../net/redlineClient";
import { composeSheetsPdf } from "./plotJob";
import { plotFileName } from "./writePlot";
import { safeFileName } from "../../io/publishList";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";
import type { Layout } from "../../engine/scene/layout";

const FALLBACK_SERVER = "http://localhost:8080";

export interface RedlinePublishRequest {
  readonly destination: "planroom" | "huddle";
  readonly serverUrl: string;
  readonly code: string;
  readonly folder?: string;
  readonly createShare?: boolean;
  readonly perSheet?: boolean;
  readonly fileName?: string;
}

export interface RedlinePublishedItem {
  readonly name: string;
  readonly fileId: string;
  readonly version: number;
  readonly unchanged: boolean;
  readonly action: "upload" | "checkin" | "huddle";
  readonly shareUrl?: string;
}

export interface RedlinePublishOutcome {
  readonly destination: "planroom" | "huddle";
  readonly serverUrl: string;
  readonly code: string;
  readonly roomId: string;
  readonly items: readonly RedlinePublishedItem[];
  readonly desktopUrl: string;
  readonly webUrl: string;
}

function defaultIdentity(serverUrl: string): string {
  const s = useSettingsStore.getState().drafting;
  const session = getStoredServerSession(serverUrl);
  return session?.identity || s.collabDisplayName.trim() || "drafter";
}

/**
 * Plot one or more named PDF buffers and push them to a Redline Plan Room
 * (auto-creating folders & checking in new versions) or a Redline Huddle.
 */
export async function executeRedlinePublish(
  req: RedlinePublishRequest,
  pdfs: readonly { readonly name: string; readonly bytes: Uint8Array; readonly pages?: number }[],
): Promise<RedlinePublishOutcome> {
  const serverUrl = wsToHttpBase(req.serverUrl.trim() || FALLBACK_SERVER);
  const code = req.code.trim();
  const identity = defaultIdentity(serverUrl);
  const items: RedlinePublishedItem[] = [];

  if (req.destination === "huddle") {
    const joined = await joinHuddle(serverUrl, { code, identity });
    for (const file of pdfs) {
      const docId = sanitizeHuddleDocId(file.name.replace(/\.pdf$/i, ""));
      const up = await uploadPdfToHuddle(serverUrl, {
        huddleId: joined.huddleId,
        ticket: joined.ticket,
        docId,
        name: file.name,
        pdfBytes: file.bytes,
        ...(file.pages ? { pages: file.pages } : {}),
      });
      items.push({
        name: up.name || file.name,
        fileId: up.docId,
        version: 1,
        unchanged: false,
        action: "huddle",
      });
    }
    const handoff = buildRedlineHandoffUrls(serverUrl, {
      kind: "huddle",
      code,
      ...(items[0] ? { fileId: items[0].fileId } : {}),
    });
    recordSuiteActivity({
      kind: "redline.publish",
      heading: `PUBLISHREDLINE:${code}`,
      detail: items.map((i) => i.name).join(", ") || `${pdfs.length}`,
      targetRef: code,
    });
    return {
      destination: "huddle",
      serverUrl,
      code,
      roomId: joined.huddleId,
      items,
      ...handoff,
    };
  }

  const joined = await joinPlanroom(serverUrl, { code, identity });
  for (const file of pdfs) {
    const res = await publishPdfToPlanroom(serverUrl, {
      planroomId: joined.planroomId,
      ticket: joined.ticket,
      folder: req.folder ?? "",
      name: file.name,
      pdfBytes: file.bytes,
    });
    let shareUrl: string | undefined;
    if (req.createShare) {
      const share = await createPlanroomShare(serverUrl, joined.planroomId, joined.ticket, {
        fileId: res.fileId,
        version: res.version,
      });
      shareUrl = share.shareUrl;
    }
    items.push({
      name: res.name,
      fileId: res.fileId,
      version: res.version,
      unchanged: res.unchanged,
      action: res.action,
      ...(shareUrl ? { shareUrl } : {}),
    });
  }
  const handoff = buildRedlineHandoffUrls(serverUrl, {
    kind: "planroom",
    code,
    ...(items[0] ? { fileId: items[0].fileId } : {}),
  });
  recordSuiteActivity({
    kind: "redline.publish",
    heading: `PUBLISHREDLINE:${code}`,
    detail: items.map((i) => `${i.name}@v${i.version}`).join(", ") || `${pdfs.length}`,
    targetRef: code,
  });
  return {
    destination: "planroom",
    serverUrl,
    code,
    roomId: joined.planroomId,
    items,
    ...handoff,
  };
}

let preselectedLayouts: readonly Layout[] | null = null;

/** Pre-seed a one-shot list of sheets before opening `PUBLISHREDLINE` (used by PlotPreview/UI). */
export function preselectRedlinePublishLayouts(layouts: readonly Layout[] | null): void {
  preselectedLayouts = layouts;
}

/**
 * `PUBLISHREDLINE` — compose the active sheet or full drawing set to calibrated
 * PDF and publish directly to an Amalgative Redline Plan Room or Huddle.
 */
export const publishRedlineCommand: CommandDef = {
  id: "layout.publishRedline",
  title: "Publish to Redline",
  aliases: ["publishredline", "redlinepublish", "pubredline"],

  async run(ctx: CommandContext) {
    const forced = preselectedLayouts;
    preselectedLayouts = null;

    const layouts = forced?.length ? forced : ctx.drawing.layouts();
    if (!layouts.length) {
      ctx.refuse(t("publishRedline.refuse.noLayouts"));
      return;
    }

    const st = useSettingsStore.getState();
    const serverUrl = st.drafting.collabServerUrl.trim() || FALLBACK_SERVER;

    const destRes = await ctx.getString({
      prompt: t("publishRedline.prompt.destination"),
      keywords: ["Planroom", "Huddle"],
      defaultValue: "Planroom",
    });
    if (destRes.kind === "cancelled") return;
    const rawDest = (destRes.kind === "keyword" ? destRes.keyword : destRes.value).trim().toLowerCase();
    const destination: "planroom" | "huddle" = rawDest.startsWith("h") ? "huddle" : "planroom";

    const codeRes = await ctx.getString({
      prompt:
        destination === "planroom"
          ? t("publishRedline.prompt.planroomCode")
          : t("publishRedline.prompt.huddleCode"),
      defaultValue: destination === "planroom" ? st.drafting.linkedPlanroomCode : "",
    });
    if (codeRes.kind === "cancelled") return;
    const code = (codeRes.kind === "keyword" ? codeRes.keyword : codeRes.value).trim();
    if (!code) {
      ctx.refuse(t("publishRedline.refuse.missingCode"));
      return;
    }

    let folder = st.drafting.linkedPlanroomFolder || "Issued";
    let createShare = false;
    if (destination === "planroom") {
      const folderRes = await ctx.getString({
        prompt: t("publishRedline.prompt.folder"),
        defaultValue: folder,
      });
      if (folderRes.kind === "cancelled") return;
      folder = (folderRes.kind === "keyword" ? folderRes.keyword : folderRes.value).trim();

      const shareRes = await ctx.getString({
        prompt: t("publishRedline.prompt.share"),
        keywords: ["Yes", "No"],
        defaultValue: "No",
      });
      if (shareRes.kind === "cancelled") return;
      const ans = (shareRes.kind === "keyword" ? shareRes.keyword : shareRes.value).trim().toLowerCase();
      createShare = ans.startsWith("y");
    }

    let mode: "combined" | "per-sheet" = "combined";
    const activeLayout = layouts.find((l) => l.id === ctx.drawing.activeSpace) ?? layouts[0]!;
    let targetLayouts: readonly Layout[] = layouts;

    if (!forced && layouts.length > 1) {
      const scopeRes = await ctx.getString({
        prompt: t("publishRedline.prompt.scope"),
        keywords: ["All", "Current", "PerSheet"],
        defaultValue: "All",
      });
      if (scopeRes.kind === "cancelled") return;
      const rawScope = (scopeRes.kind === "keyword" ? scopeRes.keyword : scopeRes.value).trim().toLowerCase();
      if (rawScope.startsWith("c")) targetLayouts = [activeLayout];
      else if (rawScope.startsWith("p")) mode = "per-sheet";
    }

    const pdfs: { name: string; bytes: Uint8Array; pages: number }[] = [];
    const baseName = exportBaseName(ctx.drawing);

    if (mode === "per-sheet") {
      for (const sheet of targetLayouts) {
        const composed = await composeSheetsPdf(ctx.drawing, [sheet], { title: sheet.name });
        if (!composed.ok) {
          ctx.refuse(t("publishRedline.refuse.failed", { error: composed.message }));
          return;
        }
        pdfs.push({
          name: `${safeFileName(sheet.name, "Sheet")}.pdf`,
          bytes: composed.bytes,
          pages: 1,
        });
      }
    } else {
      const primary = targetLayouts[0]!;
      const composed = await composeSheetsPdf(ctx.drawing, targetLayouts, {
        title: targetLayouts.length > 1 ? baseName : primary.name,
      });
      if (!composed.ok) {
        ctx.refuse(t("publishRedline.refuse.failed", { error: composed.message }));
        return;
      }
      pdfs.push({
        name: plotFileName(baseName, primary.name, targetLayouts.length),
        bytes: composed.bytes,
        pages: targetLayouts.length,
      });
    }

    try {
      const out = await executeRedlinePublish(
        {
          destination,
          serverUrl,
          code,
          folder,
          createShare,
          perSheet: mode === "per-sheet",
        },
        pdfs,
      );
      if (destination === "planroom") {
        useSettingsStore.getState().setDrafting({
          ...(st.drafting.linkedPlanroomCode ? {} : { linkedPlanroomCode: code }),
          linkedPlanroomFolder: folder,
        });
      }
      ctx.echo(tPlural("publishRedline.echo.published", out.items.length, {
        target: out.destination === "planroom" ? `${code}${folder ? `/${folder}` : ""}` : code,
      }));
      for (const item of out.items) {
        if (item.unchanged) {
          ctx.echo(t("publishRedline.echo.unchanged", { name: item.name, version: item.version }));
        } else if (item.shareUrl) {
          ctx.echo(t("publishRedline.echo.itemShare", {
            name: item.name,
            version: item.version,
            url: item.shareUrl,
          }));
        } else {
          ctx.echo(t("publishRedline.echo.item", {
            name: item.name,
            version: item.version,
          }));
        }
      }
      ctx.echo(t("publishRedline.echo.handoff", { url: out.desktopUrl }));
    } catch (err) {
      ctx.refuse(t("publishRedline.refuse.failed", { error: errorText(err) }));
    }
  },
};
