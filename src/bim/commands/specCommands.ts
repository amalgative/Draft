/**
 * Commands for Design-Phase Specification Authoring (`.amspec`),
 * BIM Type Assignment, Live Keynotes, Spec Audit, Manifest / CSI Takeoff Export,
 * and Project Manual PDF Publishing.
 */

import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import {
  pickFileToRead,
  pickSaveFormats,
  pickSavePdf,
  readFileBytes,
  writeFileBytes,
} from "../../ipc/commands";
import { elementOfEmitted } from "../element/solve";
import {
  assignSpecToType,
  auditModelSpecs,
  buildSpecTakeoff,
  formatSpecTakeoffCsv,
} from "../element/specLink";
import {
  parseSpecDocument,
  serializeSpecDocument,
  serializeSpecManifest,
} from "../io/amspec";
import { createStarterSpecDocument } from "../io/csiStarter";
import { exportSpecManualPdf } from "../io/specPdf";
import { notifyBimState, setBimSpecAudit } from "../state/bimDocumentStore";
import { echoBimRefusal, finishBimSync, requireBimState } from "./bimContext";

const utf8Decode = new TextDecoder();
const utf8Encode = new TextEncoder();

export const bimSpecInitCommand: CommandDef = {
  id: "bim.specInit",
  title: "Init Project Spec",
  aliases: ["specinit", "bimspec", "specbuilder"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const existing = state.model.spec();
    if (existing && existing.items.length > 0) {
      ctx.echo(tPlural("bim.spec.echo.alreadySeeded", existing.items.length));
      return;
    }
    const starter = createStarterSpecDocument(state.model.project.name, state.model.project.number);
    state.model.setSpec(starter);
    notifyBimState(ctx.drawing);
    finishBimSync(ctx, state, t("cmd.bim.specInit.title"));
    ctx.echo(tPlural("bim.spec.echo.seeded", starter.items.length));
  },
};

export const bimSpecAssignCommand: CommandDef = {
  id: "bim.specAssign",
  title: "Assign Spec Item",
  aliases: ["specassign", "assignspec"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    if (!state.model.spec()) {
      ctx.echo(t("bim.spec.refuse.noSpec", { command: "SPECINIT" }), "error");
      return;
    }
    const typeIds = new Set<string>();
    for (const id of ctx.drawing.selected) {
      const ent = ctx.drawing.get(id);
      const eid = ent ? elementOfEmitted(ent) : null;
      const el = eid ? state.model.element(eid) : undefined;
      if (el) typeIds.add(el.typeId);
    }
    if (typeIds.size === 0) {
      ctx.echo(t("bim.spec.refuse.noSelection"), "error");
      return;
    }
    const codeRes = await ctx.getString({
      prompt: t("bim.spec.prompt.codeToAssign"),
      defaultValue: state.model.spec()?.items[0]?.code ?? "09 29 00",
    });
    if (codeRes.kind !== "string") return;
    const clean = codeRes.value.trim();
    const item = clean ? state.model.specItemByCode(clean) ?? state.model.specItem(clean) : undefined;
    if (clean && !item) {
      ctx.echo(t("bim.spec.refuse.codeNotFound", { code: clean }), "error");
      return;
    }
    for (const tid of typeIds) {
      assignSpecToType(state.model, tid, item ? item.id : null);
    }
    notifyBimState(ctx.drawing);
    finishBimSync(ctx, state, t("cmd.bim.specAssign.title"));
    if (item) {
      ctx.echo(t("bim.spec.echo.assigned", { code: item.code, title: item.title }));
    } else {
      ctx.echo(t("bim.spec.echo.cleared"));
    }
  },
};

export const bimKeynoteCommand: CommandDef = {
  id: "bim.keynote",
  title: "BIM Keynote",
  aliases: ["keynote", "bimkeynote"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const activeView = state.model.activeView();
    if (!activeView) {
      ctx.echo(t("bim.refuse.noActiveView"), "error");
      return;
    }
    const elementIds = new Set<string>();
    for (const id of ctx.drawing.selected) {
      const ent = ctx.drawing.get(id);
      const eid = ent ? elementOfEmitted(ent) : null;
      if (eid && state.model.element(eid)) elementIds.add(eid);
    }
    if (elementIds.size === 0) {
      ctx.echo(t("bim.spec.refuse.noSelection"), "error");
      return;
    }
    for (const eid of elementIds) {
      state.model.addAnnotation({
        kind: "tag",
        id: state.model.mint(),
        viewId: activeView.id,
        elementId: eid,
        parameter: "keynote",
        offsetMm: { x: 250, y: 250 },
      });
    }
    notifyBimState(ctx.drawing);
    finishBimSync(ctx, state, "BIM Keynote");
    ctx.echo(tPlural("bim.spec.echo.keynotesPlaced", elementIds.size));
  },
};

export const bimSpecAuditCommand: CommandDef = {
  id: "bim.specAudit",
  title: "Spec Audit",
  aliases: ["specaudit", "checkspec"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const report = auditModelSpecs(state.model);
    setBimSpecAudit(ctx.drawing, report.findings);
    ctx.echo(tPlural("bim.spec.echo.auditComplete", report.findings.length));
    for (const f of report.findings.slice(0, 5)) {
      echoBimRefusal(ctx, f.message);
    }
  },
};

export const bimSpecOutCommand: CommandDef = {
  id: "bim.specOut",
  title: "Export Spec (.amspec)",
  aliases: ["specout", "exportamspec", "specmanifest"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const spec = state.model.spec();
    if (!spec) {
      ctx.echo(t("bim.spec.refuse.noSpec", { command: "SPECINIT" }), "error");
      return;
    }
    const modeRes = await ctx.getString({
      prompt: t("bim.spec.prompt.exportKind"),
      keywords: ["AMSPEC", "Manifest", "TakeoffCSV"],
      defaultValue: "AMSPEC",
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    if (raw === "manifest") {
      const report = auditModelSpecs(state.model);
      const path = await pickSaveFormats(
        "project.amspec-manifest.json",
        [{ label: t("bim.spec.dialog.manifestFormat"), extensions: ["json"] }],
        t("bim.spec.dialog.exportManifest"),
      );
      if (!path) return;
      await writeFileBytes(path, utf8Encode.encode(serializeSpecManifest(report.manifest)));
      ctx.echo(t("bim.spec.echo.exported", { path }));
      return;
    }

    if (raw === "takeoffcsv") {
      const takeoff = buildSpecTakeoff(state.model);
      const path = await pickSaveFormats(
        "spec-takeoff.csv",
        [{ label: t("bim.spec.dialog.csvFormat"), extensions: ["csv"] }],
        t("bim.spec.dialog.exportCsv"),
      );
      if (!path) return;
      await writeFileBytes(path, utf8Encode.encode(formatSpecTakeoffCsv(takeoff)));
      ctx.echo(t("bim.spec.echo.exported", { path }));
      return;
    }

    const path = await pickSaveFormats(
      "project.amspec",
      [{ label: t("bim.spec.dialog.amspecFormat"), extensions: ["amspec", "json"] }],
      t("bim.spec.dialog.exportAmspec"),
    );
    if (!path) return;
    await writeFileBytes(path, utf8Encode.encode(serializeSpecDocument(spec)));
    ctx.echo(t("bim.spec.echo.exported", { path }));
  },
};

export const bimSpecInCommand: CommandDef = {
  id: "bim.specIn",
  title: "Import Spec (.amspec)",
  aliases: ["specin", "importamspec"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const path = await pickFileToRead(
      t("bim.spec.dialog.importAmspec"),
      t("bim.spec.dialog.amspecFormat"),
      ["amspec", "json"],
    );
    if (!path) return;
    const bytes = await readFileBytes(path);
    const parsed = parseSpecDocument(utf8Decode.decode(bytes));
    if (parsed.error || !parsed.doc) {
      if (parsed.error) echoBimRefusal(ctx, parsed.error);
      return;
    }
    state.model.setSpec(parsed.doc);
    notifyBimState(ctx.drawing);
    finishBimSync(ctx, state, "Import Spec");
    ctx.echo(tPlural("bim.spec.echo.imported", parsed.doc.items.length));
  },
};

export const bimSpecPdfCommand: CommandDef = {
  id: "bim.specPdf",
  title: "Export Spec Manual PDF",
  aliases: ["specpdf", "projectmanual"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const spec = state.model.spec();
    if (!spec) {
      ctx.echo(t("bim.spec.refuse.noSpec", { command: "SPECINIT" }), "error");
      return;
    }
    const bytes = await exportSpecManualPdf(spec);
    const path = await pickSavePdf("ProjectManual.pdf");
    if (!path) return;
    await writeFileBytes(path, bytes);
    ctx.echo(t("bim.spec.echo.exported", { path }));
  },
};
