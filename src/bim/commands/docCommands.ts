import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { pickSavePdf, writeFileBytes } from "../../ipc/commands";
import { elementOfEmitted } from "../element/solve";
import { makeView } from "../views/view";
import { PHASE_DEMOLISHED_PARAMETER } from "../element/phase";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "../views/sheet";
import { publishSheet } from "../views/publish";
import { exportLinks, serializeLinks } from "../io/quantityLink";
import { echoBimRefusal, finishBimSync, requireBimState } from "./bimContext";

export const bimViewCommand: CommandDef = {
  id: "bim.view",
  title: "BIM View",
  aliases: ["bimview"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = state.model.activeLevel() ?? state.model.levels()[0];
    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.viewName"),
      defaultValue: level ? `${level.name} Plan` : `View ${state.model.views().length + 1}`,
    });
    if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
    const view = makeView(
      state.model.mint(),
      nameRes.value.trim(),
      level ? "plan" : "threeD",
      level?.id,
    );
    state.model.addView(view);
    state.model.setActiveView(view.id);
    finishBimSync(ctx, state, "BIM View");
    ctx.echo(t("bim.echo.viewCreated", { name: view.name }));
  },
};

export const bimSheetCommand: CommandDef = {
  id: "bim.sheet",
  title: "BIM Sheet",
  aliases: ["bimsheet"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const numRes = await ctx.getString({
      prompt: t("bim.prompt.sheetNumber"),
      defaultValue: `A10${state.model.sheets().length + 1}`,
    });
    if (numRes.kind !== "string" || !numRes.value.trim()) return;

    if (!state.model.titleblocks().length) {
      const tbDef: Titleblock = {
        id: state.model.mint(),
        name: "Standard A1",
        size: "A1",
        fields: [...TITLEBLOCK_FIELDS],
      };
      state.model.addTitleblock(tbDef);
    }
    const tb = state.model.titleblocks()[0];
    const sheet = makeSheet(state.model.mint(), numRes.value.trim(), numRes.value.trim());
    if (tb) sheet.titleblockId = tb.id;
    state.model.addSheet(sheet);
    finishBimSync(ctx, state, "BIM Sheet");
    ctx.echo(t("bim.echo.sheetCreated", { number: sheet.number }));
  },
};

export const bimPlaceViewCommand: CommandDef = {
  id: "bim.place",
  title: "Place View on Sheet",
  aliases: ["placeview"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sheet = state.model.sheets()[0];
    const view = state.model.activeView() ?? state.model.views()[0];
    if (!sheet || !view) {
      ctx.echo(t("bim.refuse.needSheetAndView"), "error");
      return;
    }
    sheet.viewports.push({
      id: state.model.mint(),
      viewId: view.id,
      at: { x: 420, y: 297 },
      showTitle: true,
    });
    finishBimSync(ctx, state, "Place View");
    ctx.echo(t("bim.echo.viewPlaced", { view: view.name, sheet: sheet.number }));
  },
};

export const bimPublishCommand: CommandDef = {
  id: "bim.publish",
  title: "Publish BIM Sheets",
  aliases: ["publish", "bimpublish", "issueset"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sheets = state.model.sheets();
    if (!sheets.length) {
      ctx.echo(t("bim.refuse.noSheet", { command: "BIMSHEET" }), "error");
      return;
    }
    const sheet = sheets[0]!;
    const result = await publishSheet(ctx.drawing, state.model, sheet, state.issues);
    if (result.errorReport) echoBimRefusal(ctx, result.errorReport);
    for (const loss of result.losses) echoBimRefusal(ctx, loss);
    if (result.refusal || !result.pdf) {
      if (result.refusal) echoBimRefusal(ctx, result.refusal);
      else ctx.echo(t("bim.refuse.publishFailed"), "error");
      return;
    }
    const path = await pickSavePdf(`${sheet.number}.pdf`);
    if (!path) {
      ctx.echo(t("bim.echo.publishedPreview", { number: sheet.number, kb: String(Math.round(result.pdf.length / 1024)) }));
      return;
    }
    await writeFileBytes(path, result.pdf);
    ctx.echo(t("bim.echo.publishedSaved", { number: sheet.number, path }));
  },
};

export const bimPhaseCommand: CommandDef = {
  id: "bim.phase",
  title: "BIM Phase",
  aliases: ["phase", "bimphase"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.phaseName"),
      defaultValue: `Phase ${state.model.phases().length + 1}`,
    });
    if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
    const refusal = state.model.addPhase({
      id: state.model.mint(),
      name: nameRes.value.trim(),
      order: state.model.phases().length,
    });
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Phase");
    ctx.echo(t("bim.echo.phaseCreated", { name: nameRes.value.trim() }));
  },
};

export const bimDemolishCommand: CommandDef = {
  id: "bim.demolish",
  title: "Demolish Elements",
  aliases: ["demolish"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const phases = state.model.phases();
    const lastPhase = phases[phases.length - 1];
    if (!lastPhase) {
      ctx.echo(t("bim.refuse.noPhase"), "error");
      return;
    }
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    let count = 0;
    for (const id of sel.ids) {
      const entity = ctx.drawing.get(id);
      const ownerId = entity ? elementOfEmitted(entity) : null;
      const el = ownerId ? state.model.element(ownerId) : undefined;
      if (!el) continue;
      el.parameters[PHASE_DEMOLISHED_PARAMETER] = lastPhase.id;
      count += 1;
    }
    if (count > 0) finishBimSync(ctx, state, "Demolish");
    ctx.echo(tPlural("bim.echo.demolished", count, { phase: lastPhase.name }));
  },
};

export const bimTakeoffCommand: CommandDef = {
  id: "bim.takeoff",
  title: "Quantity Takeoff",
  aliases: ["takeoff", "schedule", "qexport"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const doc = exportLinks(state.model, state.model.quantityLinks());
    const json = serializeLinks(doc);
    ctx.echo(t("bim.echo.takeoffSummary", { count: String(doc.links.length), bytes: String(json.length) }));
  },
};
