import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { pickFileToRead, pickSaveFormats, readFileBytes, writeFileBytes } from "../../ipc/commands";
import { detectBimClashes } from "../element/clash";
import { setBimClashes } from "../state/bimDocumentStore";
import { makeView, type ElevationDirection } from "../views/view";
import { echoBimRefusal, finishBimSync, requireBimState } from "./bimContext";

const utf8Encode = new TextEncoder();

export const ifcOutCommand: CommandDef = {
  id: "bim.ifcOut",
  title: "Export IFC4",
  aliases: ["ifcout", "bimifcout", "exportifc"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const { exportModelToIfc4 } = await import("../io/ifcExport");
    const res = exportModelToIfc4(state.model);
    for (const loss of res.losses) echoBimRefusal(ctx, loss);
    if (res.exportedCount === 0) {
      ctx.echo(t("bim.refuse.ifcExportEmpty"), "error");
      return;
    }
    const baseName = (state.model.project.name || "model").replace(/[^a-zA-Z0-9_-]+/g, "_");
    const path = await pickSaveFormats(
      `${baseName}.ifc`,
      [{ label: t("bim.dialog.ifcFormat"), extensions: ["ifc"] }],
      t("bim.dialog.exportIfc"),
    );
    if (!path) return;
    await writeFileBytes(path, utf8Encode.encode(res.step));
    ctx.echo(tPlural("bim.echo.ifcExported", res.exportedCount, { path }));
  },
};

export const ifcInCommand: CommandDef = {
  id: "bim.ifcIn",
  title: "Import IFC",
  aliases: ["ifcin", "bimifcin", "importifc"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const path = await pickFileToRead(
      t("bim.dialog.importIfc"),
      t("bim.dialog.ifcFormat"),
      ["ifc", "ifczip"],
    );
    if (!path) return;
    const bytes = await readFileBytes(path);
    const { importIfcToBim } = await import("../io/ifcToBim");
    const res = await importIfcToBim(state.model, bytes);
    if (res.refusal) {
      echoBimRefusal(ctx, res.refusal);
      return;
    }
    for (const ent of res.detachedEntities) {
      ctx.drawing.modelSpace().put(ent);
    }
    finishBimSync(ctx, state, "Import IFC");
    for (const loss of res.losses) echoBimRefusal(ctx, loss);
    ctx.echo(tPlural("bim.echo.ifcImported", res.importedElements, { schema: res.schema }));
  },
};

export const bimSectionCommand: CommandDef = {
  id: "bim.section",
  title: "BIM Section",
  aliases: ["bimsection", "sectionview"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const p1 = await ctx.getPoint({ prompt: t("bim.prompt.sectionStart") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.prompt.sectionEnd"), basePoint: p1.point });
    if (p2.kind !== "point") return;
    if (Math.hypot(p2.point.x - p1.point.x, p2.point.y - p1.point.y) < 1e-6) {
      ctx.echo(t("bim.refuse.zeroLength"), "error");
      return;
    }
    const existingCount = state.model.views().filter((v) => v.type === "section").length;
    const name = `Section ${existingCount + 1}`;
    const view = {
      ...makeView(state.model.mint(), name, "section"),
      sectionCut: { start: { ...p1.point }, end: { ...p2.point } },
    };
    state.model.addView(view);
    state.model.setActiveView(view.id);
    finishBimSync(ctx, state, "BIM Section");
    ctx.echo(t("bim.echo.viewCreated", { name: view.name }));
  },
};

export const bimElevationCommand: CommandDef = {
  id: "bim.elevation",
  title: "BIM Elevation",
  aliases: ["bimelevation", "elevationview"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const res = await ctx.getString({
      prompt: t("bim.prompt.elevationDir"),
      keywords: ["North", "South", "East", "West"],
      defaultValue: "South",
    });
    if (res.kind === "cancelled") return;
    const raw = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
    const dir: ElevationDirection =
      raw === "north" || raw === "east" || raw === "west" ? raw : "south";
    const label = dir.charAt(0).toUpperCase() + dir.slice(1);
    const existing = state.model.views().filter((v) => v.type === "elevation").length;
    const view = {
      ...makeView(
        state.model.mint(),
        t("bim.view.defaultElevationName", { dir: label, n: existing + 1 }),
        "elevation",
      ),
      elevationDirection: dir,
    };
    state.model.addView(view);
    state.model.setActiveView(view.id);
    finishBimSync(ctx, state, "BIM Elevation");
    ctx.echo(t("bim.echo.viewCreated", { name: view.name }));
  },
};

export const bimClashCommand: CommandDef = {
  id: "bim.clash",
  title: "Clash Check",
  aliases: ["bimclash", "clashcheck"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const clashes = await detectBimClashes(state.model);
    setBimClashes(ctx.drawing, clashes);
    ctx.echo(tPlural("bim.echo.clashesFound", clashes.length));
    for (const c of clashes.slice(0, 5)) {
      echoBimRefusal(ctx, c.summary);
    }
  },
};

export const bimDwgSheetCommand: CommandDef = {
  id: "bim.dwgSheet",
  title: "Export Sheet DWG",
  aliases: ["bimdwg", "sheetdwg", "sheetdxf"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sheet = state.model.sheets()[0];
    if (!sheet) {
      ctx.echo(t("bim.refuse.noSheet", { command: "BIMSHEET" }), "error");
      return;
    }
    const fmtRes = await ctx.getString({
      prompt: t("bim.prompt.sheetCadFormat"),
      keywords: ["DWG", "DXF"],
      defaultValue: "DWG",
    });
    if (fmtRes.kind === "cancelled") return;
    const rawFmt = (fmtRes.kind === "keyword" ? fmtRes.keyword : fmtRes.value).trim().toLowerCase();
    const format: "dwg" | "dxf" = rawFmt === "dxf" ? "dxf" : "dwg";
    const { exportBimSheetToCad } = await import("../views/sheetExport");
    const res = exportBimSheetToCad(ctx.drawing, state.model, sheet, state.issues, format);
    if (res.errorReport) echoBimRefusal(ctx, res.errorReport);
    for (const loss of res.losses) echoBimRefusal(ctx, loss);
    if (res.refusal || !res.bytes) {
      if (res.refusal) echoBimRefusal(ctx, res.refusal);
      return;
    }
    const label = format === "dwg" ? "DWG" : "DXF";
    const path = await pickSaveFormats(
      `${sheet.number}.${format}`,
      [{ label, extensions: [format] }],
      t("bim.dialog.exportSheetCad"),
    );
    if (!path) return;
    await writeFileBytes(path, res.bytes);
    ctx.echo(t("bim.echo.sheetCadSaved", { number: sheet.number, format: format.toUpperCase(), path }));
  },
};
