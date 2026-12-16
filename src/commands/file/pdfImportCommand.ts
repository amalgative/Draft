import { t, tPlural } from "../../i18n/t";
import { pickFileToRead } from "../../ipc/commands";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { scaleEntity, translateEntity } from "../../engine/geometry/transform";
import { DEFAULT_EXTRACT_CAP } from "../../io/pdfExtractCap";
import type { PdfSheetOpen } from "../../io/pdfImport";
import type { UnderlaySource } from "../../engine/scene/underlay";
import type { CommandContext, CommandDef } from "../types";
import { underlaySheetReader } from "../xref/underlayCommands";

export interface PdfImportDeps {
  pickFile?: () => Promise<string | null>;
  openSheet?: (source: UnderlaySource) => Promise<PdfSheetOpen>;
  cap?: number;
}

function pdfRefusalMessage(
  opened: Extract<PdfSheetOpen, { ok: false }>,
  file: string,
  page: number,
): string {
  if (opened.reason === "no-reader") return t("underlay.refuse.noReader");
  if (opened.reason === "no-such-page") {
    return t("underlay.refuse.noSuchPage", {
      file,
      page,
      pages: tPlural("underlay.count.pages", opened.pages),
    });
  }
  return t("underlay.refuse.unreadable", { file });
}

export async function runPdfImport(ctx: CommandContext, deps: PdfImportDeps = {}): Promise<void> {
  const open = deps.openSheet ?? underlaySheetReader();
  if (!open) {
    ctx.echo(t("underlay.refuse.noReader"), "error");
    return;
  }

  const pick =
    deps.pickFile ??
    (() => pickFileToRead(t("pdfImport.pick.title"), t("pdfImport.pick.label"), ["pdf"]));
  const path = await pick();
  if (!path) return;

  const pageRes = await ctx.getValue({
    prompt: t("underlay.attach.prompt.page"),
    defaultValue: 1,
    validate: (v) =>
      Number.isInteger(v) && v >= 1 ? null : t("underlay.attach.validate.page"),
  });
  if (pageRes.kind === "cancelled") return;
  const page = pageRes.kind === "keyword" ? 1 : pageRes.value;

  const opened = await open({ path, page });
  if (!opened.ok) {
    ctx.echo(pdfRefusalMessage(opened, path, page), "error");
    return;
  }
  const active = opened.sheet;

  const baseRes = await ctx.getPoint({ prompt: t("pdfImport.prompt.base") });
  if (baseRes.kind === "cancelled") return;
  const origin = baseRes.kind === "point" ? baseRes.point : { x: 0, y: 0 };

  const scaleRes = await ctx.getValue({
    prompt: t("pdfImport.prompt.scale"),
    defaultValue: 1,
    validate: (v) => (v > 0 ? null : t("underlay.attach.validate.scale")),
  });
  if (scaleRes.kind === "cancelled") return;
  const factor = scaleRes.kind === "keyword" ? 1 : scaleRes.value;

  const got = await active.extractIn(
    { minX: 0, minY: 0, maxX: active.width, maxY: active.height },
    () => ctx.nextId(),
    ctx.drawing.activeLayer,
    { cap: deps.cap ?? DEFAULT_EXTRACT_CAP },
  );

  if (got.refused) {
    ctx.echo(t("underlay.extract.refuse", { count: got.count, cap: got.cap }), "error");
    return;
  }
  if (got.entities.length === 0) {
    ctx.echo(t("pdfImport.echo.empty", { file: path }), "info");
    return;
  }

  const transformed = got.entities.map((ent) => {
    const scaled = factor === 1 ? ent : scaleEntity(ent, { x: 0, y: 0 }, factor);
    return origin.x === 0 && origin.y === 0
      ? scaled
      : translateEntity(scaled, origin.x, origin.y);
  });

  ctx.history.execute(
    new AddEntitiesCommand(ctx.drawing, transformed as never, t("pdfImport.undo.label")),
  );
  ctx.echo(tPlural("pdfImport.echo.imported", transformed.length, { file: path, page }));
  if (got.approximated > 0) {
    ctx.echo(
      tPlural("underlay.extract.approximated", got.approximated, { count: got.approximated }),
    );
  }
}

export const pdfImportCommand: CommandDef = {
  id: "file.pdfimport",
  title: "PDF Import",
  aliases: ["pdfimport", "pdfin"],

  async run(ctx) {
    await runPdfImport(ctx);
  },
};
