import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { unitsOf } from "../../state/documents";
import { pickFileToRead, readFileBytes } from "../../ipc/commands";
import { rememberFile } from "../../ipc/browserFiles";
import { wsToHttpBase, getStoredServerSession } from "../../net/serverAuth";
import { recordSuiteActivity } from "../../net/suiteActivity";
import {
  fetchHuddleDocumentPdf,
  fetchPlanroomFilePdf,
  fetchPlanroomMarkupSet,
  getPlanroom,
  joinHuddle,
  joinPlanroom,
} from "../../net/redlineClient";
import {
  importMarkupsFromText,
  REDLINE_MARKUPS_COLOR,
  REDLINE_MARKUPS_LAYER,
} from "../../io/xfdfImport";
import { DEFAULT_APPEARANCE, type Entity, type UnderlayEntity } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import { DEFAULT_UNDERLAY_FADE, type UnderlaySource } from "../../engine/scene/underlay";
import { underlaySheetReader } from "./underlayCommands";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";

const FALLBACK_SERVER = "http://localhost:8080";
export const REDLINE_REVIEW_LAYER = "REDLINE-REVIEW";
export const REDLINE_REVIEW_FADE = 0.45;

function ensureLayer(ctx: CommandContext, name: string, color: string, locked: boolean): string {
  const existing = ctx.drawing.layers().find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const layer = {
    ...makeLayer(name, color),
    locked,
    plot: false,
  };
  ctx.drawing.addLayer(layer);
  return ctx.drawing.layers().find((l) => l.name.toLowerCase() === name.toLowerCase())?.id ?? ctx.drawing.activeLayer;
}

function defaultIdentity(serverUrl: string): string {
  const s = useSettingsStore.getState().drafting;
  const session = getStoredServerSession(serverUrl);
  return session?.identity || s.collabDisplayName.trim() || "drafter";
}

/**
 * `PULLREDLINE` — download a reviewed PDF from a Redline Plan Room or Huddle
 * and attach it on a locked, faded non-plotting `REDLINE-REVIEW` underlay layer.
 */
export const pullRedlineCommand: CommandDef = {
  id: "underlay.pullRedline",
  title: "Pull Redline Review PDF",
  aliases: ["pullredline", "redlinepull"],

  async run(ctx: CommandContext) {
    const reader = underlaySheetReader();
    if (!reader) {
      ctx.refuse(t("underlay.refuse.noReader"));
      return;
    }
    const st = useSettingsStore.getState();
    const serverUrl = wsToHttpBase(st.drafting.collabServerUrl.trim() || FALLBACK_SERVER);
    const identity = defaultIdentity(serverUrl);

    const kindRes = await ctx.getString({
      prompt: t("pullRedline.prompt.source"),
      keywords: ["Planroom", "Huddle"],
      defaultValue: "Planroom",
    });
    if (kindRes.kind === "cancelled") return;
    const isHuddle = (kindRes.kind === "keyword" ? kindRes.keyword : kindRes.value)
      .trim()
      .toLowerCase()
      .startsWith("h");

    const codeRes = await ctx.getString({
      prompt: isHuddle ? t("publishRedline.prompt.huddleCode") : t("publishRedline.prompt.planroomCode"),
      defaultValue: isHuddle ? "" : st.drafting.linkedPlanroomCode,
    });
    if (codeRes.kind === "cancelled") return;
    const code = (codeRes.kind === "keyword" ? codeRes.keyword : codeRes.value).trim();
    if (!code) {
      ctx.refuse(t("publishRedline.refuse.missingCode"));
      return;
    }

    const nameHintRes = await ctx.getString({
      prompt: isHuddle ? t("pullRedline.prompt.docId") : t("pullRedline.prompt.fileName"),
      defaultValue: "",
    });
    if (nameHintRes.kind === "cancelled") return;
    const hint = (nameHintRes.kind === "keyword" ? nameHintRes.keyword : nameHintRes.value).trim();

    let downloadedName = hint || `${code}-review.pdf`;
    let bytes: Uint8Array;
    try {
      if (isHuddle) {
        const joined = await joinHuddle(serverUrl, { code, identity });
        const docId = hint || "Sheet-1";
        downloadedName = docId.endsWith(".pdf") ? docId : `${docId}.pdf`;
        const dl = await fetchHuddleDocumentPdf(serverUrl, joined.huddleId, joined.ticket, docId);
        bytes = dl.bytes;
      } else {
        const joined = await joinPlanroom(serverUrl, { code, identity });
        const snap = await getPlanroom(serverUrl, joined.planroomId, joined.ticket);
        if (!snap.files.length) {
          ctx.refuse(t("pullRedline.refuse.emptyPlanroom", { code }));
          return;
        }
        const match =
          (hint
            ? snap.files.find(
                (f) =>
                  f.fileId === hint ||
                  f.name.toLowerCase() === hint.toLowerCase() ||
                  f.name.toLowerCase().includes(hint.toLowerCase()),
              )
            : undefined) ?? snap.files[0]!;
        downloadedName = match.name.endsWith(".pdf") ? match.name : `${match.name}.pdf`;
        const dl = await fetchPlanroomFilePdf(serverUrl, joined.planroomId, joined.ticket, match.fileId);
        bytes = dl.bytes;
      }
    } catch (err) {
      ctx.refuse(t("pullRedline.refuse.failed", { error: errorText(err) }));
      return;
    }

    const pageRes = await ctx.getValue({
      prompt: t("underlay.attach.prompt.page"),
      defaultValue: 1,
      validate: (v) => (Number.isInteger(v) && v >= 1 ? null : t("underlay.attach.validate.page")),
    });
    if (pageRes.kind === "cancelled") return;
    const page = pageRes.kind === "keyword" ? 1 : pageRes.value;

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const memToken = rememberFile({
      name: downloadedName,
      arrayBuffer: async () => copy.buffer,
    });
    const source: UnderlaySource = { path: memToken, page };
    const opened = await reader(source);
    if (!opened.ok) {
      ctx.refuse(t("underlay.refuse.unreadable", { file: downloadedName }));
      return;
    }

    const pick = await ctx.getPoint({
      prompt: t("pullRedline.prompt.insert"),
    });
    if (pick.kind === "cancelled") return;
    const at = pick.kind === "point" ? pick.point : { x: 0, y: 0 };

    const reviewLayerId = ensureLayer(ctx, REDLINE_REVIEW_LAYER, "#94a3b8", true);
    const entity: UnderlayEntity = {
      id: ctx.nextId(),
      type: "underlay",
      layerId: reviewLayerId,
      ...DEFAULT_APPEARANCE,
      source,
      at: { ...at },
      rotation: 0,
      scale: 1,
      size: { width: opened.sheet.width, height: opened.sheet.height },
      fade: Math.min(DEFAULT_UNDERLAY_FADE, REDLINE_REVIEW_FADE),
    };
    ctx.commit([entity as Entity], "PULLREDLINE");
    recordSuiteActivity({
      kind: "redline.pull",
      heading: `PULLREDLINE:${code}`,
      detail: downloadedName,
      targetRef: code,
    });
    ctx.echo(t("pullRedline.echo.attached", { file: downloadedName, page, layer: REDLINE_REVIEW_LAYER }));
  },
};

/**
 * `IMPORTMARKUPS` — import Redline XFDF (`*.xfdf`) or Huddle/Plan Room markup
 * JSON (`*.json` or Plan Room markup set ID) onto the non-plotting `REDLINE-MARKUPS` layer.
 */
export const importMarkupsCommand: CommandDef = {
  id: "underlay.importMarkups",
  title: "Import Redline Markups",
  aliases: ["importmarkups", "xfdfimport", "redlinemarkups"],

  async run(ctx: CommandContext) {
    const modeRes = await ctx.getString({
      prompt: t("importMarkups.prompt.source"),
      keywords: ["File", "Planroom"],
      defaultValue: "File",
    });
    if (modeRes.kind === "cancelled") return;
    const fromPlanroom = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value)
      .trim()
      .toLowerCase()
      .startsWith("p");

    let rawText: string | null = null;
    if (fromPlanroom) {
      const st = useSettingsStore.getState();
      const serverUrl = wsToHttpBase(st.drafting.collabServerUrl.trim() || FALLBACK_SERVER);
      const codeRes = await ctx.getString({
        prompt: t("publishRedline.prompt.planroomCode"),
        defaultValue: st.drafting.linkedPlanroomCode,
      });
      if (codeRes.kind === "cancelled") return;
      const code = (codeRes.kind === "keyword" ? codeRes.keyword : codeRes.value).trim();
      const setRes = await ctx.getString({
        prompt: t("importMarkups.prompt.setId"),
        defaultValue: "",
      });
      if (setRes.kind === "cancelled") return;
      const setId = (setRes.kind === "keyword" ? setRes.keyword : setRes.value).trim();
      if (!code || !setId) {
        ctx.refuse(t("publishRedline.refuse.missingCode"));
        return;
      }
      try {
        const joined = await joinPlanroom(serverUrl, { code, identity: defaultIdentity(serverUrl) });
        const payload = await fetchPlanroomMarkupSet(serverUrl, joined.planroomId, joined.ticket, setId);
        rawText = typeof payload === "string" ? payload : JSON.stringify(payload);
      } catch (err) {
        ctx.refuse(t("importMarkups.refuse.failed", { error: errorText(err) }));
        return;
      }
    } else {
      const pathRes = await ctx.getString({
        prompt: t("importMarkups.prompt.pathOrBrowse"),
        keywords: ["Browse"],
        defaultValue: "Browse",
      });
      if (pathRes.kind === "cancelled") return;
      let path: string | null = null;
      if (pathRes.kind === "keyword" || !pathRes.value.trim()) {
        path = await pickFileToRead(
          t("importMarkups.pick.title"),
          t("importMarkups.pick.label"),
          ["xfdf", "json"],
        );
        if (!path) {
          ctx.echo(t("underlay.attach.echo.nothingChosen"));
          return;
        }
      } else {
        path = pathRes.value.trim();
      }
      try {
        const bytes = await readFileBytes(path);
        rawText = new TextDecoder().decode(bytes);
      } catch (err) {
        ctx.refuse(t("importMarkups.refuse.failed", { error: errorText(err) }));
        return;
      }
    }

    if (!rawText) return;
    const baseUnit = unitsOf(ctx.drawing).baseUnit;
    const layerId = ensureLayer(ctx, REDLINE_MARKUPS_LAYER, REDLINE_MARKUPS_COLOR, false);
    let imported;
    try {
      imported = importMarkupsFromText(rawText, {
        nextId: () => ctx.nextId(),
        layerId,
        baseUnit,
      });
    } catch (err) {
      ctx.refuse(t("importMarkups.refuse.failed", { error: errorText(err) }));
      return;
    }

    if (imported.entities.length === 0) {
      ctx.echo(t("importMarkups.echo.empty"));
      return;
    }

    ctx.commit(imported.entities, "IMPORTMARKUPS");
    recordSuiteActivity({
      kind: "redline.markup",
      heading: "IMPORTMARKUPS",
      detail: `${imported.entities.length}:${REDLINE_MARKUPS_LAYER}`,
    });
    ctx.echo(
      tPlural("importMarkups.echo.imported", imported.entities.length, {
        count: imported.entities.length,
        layer: REDLINE_MARKUPS_LAYER,
      }),
    );
  },
};
