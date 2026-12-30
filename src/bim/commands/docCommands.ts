import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { pickSavePdf, writeFileBytes } from "../../ipc/commands";
import { elementOfEmitted } from "../element/solve";
import { makeView } from "../views/view";
import { createCalloutView } from "../views/cdMarkers";
import { generateCdSheetSet, renumberMarksInSchedule } from "../views/cdAutomation";
import { emitDoorWindowLegend, emitWallAssemblyLegend } from "../views/legends";
import { PHASE_DEMOLISHED_PARAMETER } from "../element/phase";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "../views/sheet";
import { publishSheet, publishSheetSet } from "../views/publish";
import { createGridChain, createWallFaceDimension, createWallOpeningChain, equalizeChain, tagAllInView } from "../views/dimTools";
import type { Category } from "../element/category";
import type { Dimension } from "../views/annotation";
import { exportLinks, serializeLinks } from "../io/quantityLink";
import { echoBimRefusal, finishBimSync, requireBimLevel, requireBimState } from "./bimContext";
import { tracePlanToBim } from "../ops/planTrace";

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
    const result =
      sheets.length > 1
        ? await publishSheetSet(ctx.drawing, state.model, sheets, state.issues)
        : await publishSheet(ctx.drawing, state.model, sheet, state.issues);
    const baseName = sheets.length > 1 ? (state.model.project.name || "SheetSet") : sheet.number;
    if (result.errorReport) echoBimRefusal(ctx, result.errorReport);
    for (const loss of result.losses) echoBimRefusal(ctx, loss);
    if (result.refusal || !result.pdf) {
      if (result.refusal) echoBimRefusal(ctx, result.refusal);
      else ctx.echo(t("bim.refuse.publishFailed"), "error");
      return;
    }
    const path = await pickSavePdf(`${baseName}.pdf`);
    if (!path) {
      ctx.echo(t("bim.echo.publishedPreview", { number: baseName, kb: String(Math.round(result.pdf.length / 1024)) }));
      return;
    }
    await writeFileBytes(path, result.pdf);
    ctx.echo(t("bim.echo.publishedSaved", { number: baseName, path }));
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

export const bimDimCommand: CommandDef = {
  id: "bim.dim",
  title: "BIM Dimension",
  aliases: ["bimdim", "chaindim", "eqdim"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const view = state.model.activeView();
    if (!view || (view.type !== "plan" && view.type !== "reflectedCeilingPlan")) {
      ctx.echo(t("bim.dim.needPlan"), "error");
      return;
    }
    const modeRes = await ctx.getString({
      prompt: t("bim.dim.promptMode"),
      defaultValue: "Chain",
    });
    if (modeRes.kind !== "string") return;
    const mode = modeRes.value.trim().toLowerCase();

    const selectedWalls = [...ctx.drawing.selected]
      .map((id) => ctx.drawing.get(id))
      .map((e) => (e ? elementOfEmitted(e) : null))
      .filter((id): id is string => !!id && state.model.element(id)?.category === "wall");
    const uniqueWalls = [...new Set(selectedWalls)];

    if (mode === "grid") {
      const created = createGridChain(state.model, view.id);
      if (created.length) finishBimSync(ctx, state, "Grid Dim");
      ctx.echo(t("bim.dim.created", { count: String(created.length) }));
      return;
    }
    if (mode === "face") {
      if (uniqueWalls.length < 2) {
        ctx.echo(t("bim.dim.needTwoWalls"), "error");
        return;
      }
      const d = createWallFaceDimension(state.model, view.id, uniqueWalls[0]!, uniqueWalls[1]!);
      if (!d) {
        ctx.echo(t("bim.dim.needParallelWalls"), "error");
        return;
      }
      finishBimSync(ctx, state, "Face Dim");
      ctx.echo(t("bim.dim.created", { count: "1" }));
      return;
    }
    if (mode === "eq") {
      const chains = state.model
        .annotations(view.id)
        .filter((a): a is Dimension => a.kind === "dimension" && !!a.chainId);
      const lastChain = chains[chains.length - 1]?.chainId;
      if (!lastChain) {
        ctx.echo(t("bim.dim.noChain"), "error");
        return;
      }
      const res = equalizeChain(state.model, view.id, lastChain);
      if (!res.equalized) {
        echoBimRefusal(ctx, res.refusal ?? t("bim.dim.noChain"));
        return;
      }
      finishBimSync(ctx, state, "Equalize Chain");
      ctx.echo(t("bim.dim.equalized", { count: String(res.updated) }));
      return;
    }

    const targets = uniqueWalls.length
      ? uniqueWalls
      : state.model
          .elements()
          .filter((e) => e.category === "wall" && (!view.level || e.level === view.level))
          .map((e) => e.id);
    let total = 0;
    for (const wid of targets) {
      total += createWallOpeningChain(state.model, view.id, wid).length;
    }
    if (total > 0) finishBimSync(ctx, state, "Chain Dim");
    ctx.echo(t("bim.dim.created", { count: String(total) }));
  },
};

export const bimTagAllCommand: CommandDef = {
  id: "bim.tagAll",
  title: "Tag All",
  aliases: ["tagall", "bimtag", "bimtagall"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const view = state.model.activeView();
    if (!view) {
      ctx.echo(t("bim.dim.needPlan"), "error");
      return;
    }
    const catRes = await ctx.getString({
      prompt: t("bim.tagAll.promptCategory"),
      defaultValue: "All",
    });
    if (catRes.kind !== "string") return;
    const raw = catRes.value.trim().toLowerCase();
    const map: Record<string, Category> = {
      door: "door",
      doors: "door",
      window: "window",
      windows: "window",
      room: "room",
      rooms: "room",
      wall: "wall",
      walls: "wall",
      column: "column",
      columns: "column",
      beam: "beam",
      beams: "beam",
    };
    const cats = raw === "all" || !raw ? undefined : map[raw] ? [map[raw]!] : undefined;
    const res = tagAllInView(state.model, view, cats);
    if (res.created.length > 0) finishBimSync(ctx, state, "Tag All");
    ctx.echo(t("bim.tagAll.created", { count: String(res.created.length) }));
  },
};

export const bimCalloutCommand: CommandDef = {
  id: "bim.callout",
  title: "BIM Callout",
  aliases: ["callout", "bimcallout"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const parent = state.model.activeView();
    if (!parent || (parent.type !== "plan" && parent.type !== "reflectedCeilingPlan")) {
      ctx.echo(t("bim.dim.needPlan"), "error");
      return;
    }
    const p1 = await ctx.getPoint({ prompt: t("bim.callout.promptCorner1") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.callout.promptCorner2"), basePoint: p1.point });
    if (p2.kind !== "point") return;
    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.viewName"),
      defaultValue: t("bim.callout.defaultName"),
    });
    const name = nameRes.kind === "string" && nameRes.value.trim() ? nameRes.value.trim() : t("bim.callout.defaultName");
    const callout = createCalloutView(state.model, parent, name, {
      minX: p1.point.x,
      minY: p1.point.y,
      maxX: p2.point.x,
      maxY: p2.point.y,
    });
    state.model.setActiveView(callout.id);
    finishBimSync(ctx, state, t("cmd.bim.callout.title"));
    ctx.echo(t("bim.callout.created", { name: callout.name }));
  },
};

export const bimLegendCommand: CommandDef = {
  id: "bim.legend",
  title: "BIM Legend",
  aliases: ["bimlegend", "doorlegend", "walllegend"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const kindRes = await ctx.getString({
      prompt: t("bim.legend.promptKind"),
      defaultValue: "openings",
    });
    if (kindRes.kind !== "string") return;
    const pt = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
    if (pt.kind !== "point") return;
    const raw = kindRes.value.trim().toLowerCase();
    const entities =
      raw === "walls" || raw === "wall"
        ? emitWallAssemblyLegend(state.model, pt.point)
        : emitDoorWindowLegend(state.model, pt.point);
    if (entities.length === 0) {
      ctx.echo(t("bim.legend.empty"), "error");
      return;
    }
    historyFor(ctx.drawing).execute(
      new ModifyEntitiesCommand(ctx.drawing, [], entities, t("cmd.bim.legend.title")),
    );
    ctx.echo(t("bim.legend.created", { count: String(entities.length) }));
  },
};

export const bimDesignOptionCommand: CommandDef = {
  id: "bim.designOption",
  title: "Design Options",
  aliases: ["designoption", "bimoption"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const nameRes = await ctx.getString({
      prompt: t("bim.options.promptSetName"),
      defaultValue: t("bim.options.defaultSetName"),
    });
    if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
    const optAId = state.model.mint();
    const optBId = state.model.mint();
    const setId = state.model.mint();
    state.model.addDesignOptionSet({
      id: setId,
      name: nameRes.value.trim(),
      primaryOptionId: optAId,
      options: [
        { id: optAId, name: t("bim.options.optionA") },
        { id: optBId, name: t("bim.options.optionB") },
      ],
    });
    finishBimSync(ctx, state, t("cmd.bim.designOption.title"));
    ctx.echo(t("bim.options.created", { name: nameRes.value.trim() }));
  },
};

export const bimAutoCdCommand: CommandDef = {
  id: "bim.autoCd",
  title: "Auto CD Sheet Set",
  aliases: ["autocd", "bimautocd", "autosheets"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const model = state.model;
    renumberMarksInSchedule(model, "door");
    renumberMarksInSchedule(model, "window");

    const cd = generateCdSheetSet(model, {
      includePlans: true,
      includeElevations: true,
      includeSections: true,
      includeSchedules: true,
      autoDimAndTag: true,
    });

    let sheets = cd.sheetsCreated;
    let views = cd.viewsCreated;
    let viewports = cd.viewportsPlaced;

    const walls = model.elementsOfCategory("wall");
    const planView = model.views().find((v) => v.type === "plan");
    const hasCallout = model.views().some((v) => v.type === "callout");
    if (walls.length > 0 && planView && !hasCallout) {
      const w = walls[0]!;
      if (w.location?.kind === "line") {
        const mx = (w.location.start.x + w.location.end.x) * 0.5;
        const my = (w.location.start.y + w.location.end.y) * 0.5;
        const callout = createCalloutView(
          model,
          planView,
          "Wall Detail 1",
          { minX: mx - 1200, minY: my - 1200, maxX: mx + 1200, maxY: my + 1200 },
          20,
        );
        views += 1;
        let detSheet = model.sheets().find((s) => s.number === "A501");
        if (!detSheet) {
          const tb = model.titleblocks()[0];
          detSheet = makeSheet(model.mint(), "A501", "Typical Details");
          if (tb) detSheet.titleblockId = tb.id;
          model.addSheet(detSheet);
          sheets += 1;
        }
        detSheet.viewports.push({
          id: model.mint(),
          viewId: callout.id,
          at: { x: 420, y: 297 },
          showTitle: true,
        });
        viewports += 1;
      }
    }

    finishBimSync(ctx, state, "Auto CD Sheet Set");
    ctx.echo(
      t("bim.autoCd.echo.done", {
        sheets: String(sheets),
        views: String(views),
        viewports: String(viewports),
        dims: String(cd.dimsAdded),
        tags: String(cd.tagsAdded),
      }),
    );
  },
};

export const bimTraceWallsCommand: CommandDef = {
  id: "bim.traceWalls",
  title: "Trace Plan to BIM",
  aliases: ["bimtrace", "tracewalls", "plantobim"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const sel = await ctx.getSelection({
      prompt: t("bim.trace.promptSelect"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;

    const sketchEntities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is NonNullable<typeof e> => e != null && !elementOfEmitted(e));

    if (sketchEntities.length === 0) {
      ctx.echo(t("bim.trace.refuse.noneEligible"), "error");
      return;
    }

    const res = tracePlanToBim(state.model, sketchEntities, level.id);
    if (res.wallsAdded === 0) {
      ctx.echo(t("bim.trace.refuse.noneEligible"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.traceWalls.title"));
    ctx.echo(
      t("bim.trace.echo.done", {
        walls: String(res.wallsAdded),
        doors: String(res.doorsAdded),
        windows: String(res.windowsAdded),
        rooms: String(res.roomsAdded),
      }),
    );
  },
};
