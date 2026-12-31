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
import { AddEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeLayer } from "../../engine/scene/layer";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "../views/sheet";
import { publishSheet, publishSheetSet } from "../views/publish";
import { createGridChain, createWallFaceDimension, createWallOpeningChain, equalizeChain, tagAllInView } from "../views/dimTools";
import type { Category } from "../element/category";
import type { Dimension } from "../views/annotation";
import { exportLinks, serializeLinks } from "../io/quantityLink";
import { echoBimRefusal, finishBimSync, requireBimLevel, requireBimState } from "./bimContext";
import { tracePlanToBim } from "../ops/planTrace";
import { setLastGenOp } from "../../state/lastGenOpStore";
import { generateAssociativeSection } from "../ops/associativeSection";
import { rememberAssociativeSection } from "../ops/liveAssociativeSync";
import { auditCodeAndEgress, generateFloorPlanLayout, type SpaceProgramPreset } from "../ops/spacePlanner";
import { evaluateBuildingEnergyAndCost, formatValueEngineeringCsv, type ClimateZoneId } from "../ops/energyAndCost";
import { routeMepWithAStar } from "../ops/mepAutoRouter";
import { createWallPenetrationSleeves, type BimMepSystem } from "../element/mepBim";
import { analyzeBimAcoustics, type AcousticPresetUse } from "../ops/roomAcoustics";
import {
  applyBimScheduleDiff,
  diffBimScheduleGrid,
  exportBimScheduleGrid,
  formatGridCsv,
  formatModelQaGrid,
  parseCsvGrid,
  runBimModelQa,
} from "../ops/dataLinkAndQa";
import { useSettingsStore } from "../../state/settingsStore";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import { recordSuiteActivity } from "../../net/suiteActivity";
import {
  readSequenceSheet,
  upsertSequenceGrid,
} from "../../net/sequenceClient";
import {
  computeAsBuiltDeviation,
  extractBimFromPointCloud,
  extractPointsFromDrawing,
  formatDeviationCsv,
  parsePointCloudText,
} from "../ops/scanToBim";
import {
  formatFramingCutListCsv,
  formatFramingCutListGrid,
  frameBimModel,
  type FramingSystemId,
} from "../ops/bimFraming";
import {
  exportIdsFindingsToBcf3,
  formatIdsFindingsGrid,
  parseIdsXml,
  starterIdsXml,
  validateBimAgainstIds,
} from "../ops/idsValidator";
import {
  formatSolarPvCsv,
  layoutAndSizeBimSolarPv,
  type PvMountMode,
} from "../ops/solarPv";
import { exportBaseName } from "../../state/documents";
import { pickFileToRead, readTextFile } from "../../ipc/commands";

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
      includeCoverAndSite: true,
      autoDimAndTag: true,
    });
    rememberAssociativeSection(ctx.drawing, "X");
    generateAssociativeSection(model, ctx.drawing, { axis: "X" });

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

export const bimLayoutSolveCommand: CommandDef = {
  id: "bim.layoutSolve",
  title: "Generate Floor Plan",
  aliases: ["floorplan", "spaceplan", "genplan"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.layout.promptPreset"),
      keywords: [
        "Apartment2BR",
        "OfficeSuite",
        "Clinic",
        "Office2Story",
        "Office3Story",
        "Apartment3Story",
      ],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    let curPreset: SpaceProgramPreset =
      raw.includes("office") ? "officeSuite" : raw.includes("clinic") ? "clinic" : "apartment2br";
    const storyMatch = /(\d+)\s*story|\s(\d+)$/.exec(raw);
    let curStories = storyMatch ? Math.max(1, Math.min(8, Number(storyMatch[1] ?? storyMatch[2]))) : 1;

    const p1 = await ctx.getPoint({ prompt: t("bim.layout.promptCorner1") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.layout.promptCorner2"), basePoint: p1.point });
    if (p2.kind !== "point") return;

    const beforeSnap = state.model.snapshot();
    const applyPlan = (preset: SpaceProgramPreset, stories: number, label: string) => {
      const res = generateFloorPlanLayout(
        state.model,
        { minX: p1.point.x, minY: p1.point.y, maxX: p2.point.x, maxY: p2.point.y },
        level.id,
        { preset, stories, includeFloorSlab: true },
      );
      if (res.wallsAdded === 0) return res;
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "roofGen",
        drawingId: ctx.drawing.id,
        commandName: "FLOORPLAN",
        summary: `${stories}F · ${res.grossAreaM2.toFixed(0)} m²`,
        presetValue: curPreset,
        presetOptions: [
          { value: "apartment2br", chip: "Apt" },
          { value: "officeSuite", chip: "Office" },
          { value: "clinic", chip: "Clinic" },
        ],
        numericLabel: t("genTweaker.stories"),
        numericValue: curStories,
        numericStep: 1,
        numericMin: 1,
        numericMax: 8,
        onPreset: (next) => {
          curPreset = next as SpaceProgramPreset;
          state.model.restore(beforeSnap);
          applyPlan(curPreset, curStories, "Adjust FLOORPLAN");
        },
        onNumeric: (next) => {
          curStories = next;
          state.model.restore(beforeSnap);
          applyPlan(curPreset, curStories, "Adjust FLOORPLAN");
        },
      });
      return res;
    };

    const res = applyPlan(curPreset, curStories, t("cmd.bim.layoutSolve.title"));
    if (res.wallsAdded === 0) {
      ctx.echo(t("bim.layout.refuse.tooSmall"), "error");
      return;
    }
    ctx.echo(
      t("bim.layout.echo.done", {
        rooms: String(res.roomsAdded),
        walls: String(res.wallsAdded),
        efficiency: String(res.efficiencyPct),
        area: res.grossAreaM2.toFixed(1),
      }),
    );
  },
};

export const bimCodeCheckCommand: CommandDef = {
  id: "bim.codeCheck",
  title: "Code & Egress Check",
  aliases: ["codecheck", "egresscheck", "adacheck"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const audit = auditCodeAndEgress(state.model, level.id);
    if (audit.passed) {
      ctx.echo(
        t("bim.codeCheck.echo.pass", {
          rooms: String(audit.roomCount),
          exits: String(audit.exitCount),
          maxTravel: audit.maxTravelM.toFixed(1),
        }),
      );
    } else {
      ctx.echo(
        t("bim.codeCheck.echo.fail", {
          count: String(audit.findings.length),
          maxTravel: audit.maxTravelM.toFixed(1),
        }),
        "error",
      );
    }
  },
};

function downloadCsvFile(filename: string, csv: string): void {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FALLBACK_SEQ_SERVER = "http://localhost:8080";

async function promptSequenceTarget(
  ctx: Parameters<CommandDef["run"]>[0],
): Promise<{ serverUrl: string; token: string; roomId: string; sheetId: string } | null> {
  const st = useSettingsStore.getState();
  const roomRes = await ctx.getString({
    prompt: t("seqSync.prompt.roomId"),
    defaultValue: st.drafting.linkedSequenceRoomId,
  });
  if (roomRes.kind === "cancelled") return null;
  const sheetRes = await ctx.getString({
    prompt: t("seqSync.prompt.sheetId"),
    defaultValue: st.drafting.linkedSequenceSheetId,
  });
  if (sheetRes.kind === "cancelled") return null;
  const roomId = (roomRes.kind === "string" ? roomRes.value : "").trim();
  const sheetId = (sheetRes.kind === "string" ? sheetRes.value : "").trim();
  if (!roomId || !sheetId) {
    ctx.refuse(t("seqSync.refuse.missingTarget"));
    return null;
  }
  const serverUrl = wsToHttpBase(st.drafting.collabServerUrl.trim() || FALLBACK_SEQ_SERVER);
  const token = getStoredServerSession(serverUrl)?.token ?? "";
  return { serverUrl, token, roomId, sheetId };
}

export const bimEnergyAuditCommand: CommandDef = {
  id: "bim.energyAudit",
  title: "Energy & Cost Value Engineering",
  aliases: ["energyaudit", "costest", "valueeng"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const modeRes = await ctx.getString({
      prompt: t("bim.energy.promptClimate"),
      keywords: ["Temperate", "Cold", "HotHumid", "Mixed", "VeryCold", "ExportCSV"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    const climate: ClimateZoneId =
      raw === "cold"
        ? "cold"
        : raw === "verycold"
          ? "veryCold"
          : raw === "hothumid"
            ? "hotHumid"
            : raw === "mixed"
              ? "mixed"
              : "temperate";

    const report = evaluateBuildingEnergyAndCost(state.model, { climate });
    if (raw === "exportcsv" || raw === "csv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-ve.csv", formatValueEngineeringCsv(report));
    }
    ctx.echo(
      t("bim.energy.echo.summary", {
        eui: String(report.euiKwhM2Yr),
        heat: String(report.peakHeatingKw),
        cool: String(report.peakCoolingKw),
        wwr: String(report.wwrPct),
        cost: String(Math.round(report.totalCostUsd)),
        carbon: String(Math.round(report.totalEmbodiedCarbonKg)),
      }),
    );
  },
};

export const bimMepRouteCommand: CommandDef = {
  id: "bim.mepRoute",
  title: "Auto-Route & Size MEP",
  aliases: ["meproute", "mepsize", "mepsleeves"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const sysRes = await ctx.getString({
      prompt: t("bim.mepRoute.promptSystem"),
      keywords: ["SupplyAir", "ReturnAir", "ColdWater", "HotWater", "Sanitary", "Conduit", "SleevesOnly"],
    });
    if (sysRes.kind === "cancelled") return;
    const raw = (sysRes.kind === "keyword" ? sysRes.keyword : sysRes.value).trim().toLowerCase();
    if (raw === "sleevesonly" || raw === "sleeves") {
      const s = createWallPenetrationSleeves(state.model, 50);
      finishBimSync(ctx, state, t("cmd.bim.mepRoute.title"));
      ctx.echo(t("bim.mepRoute.echo.sleeves", { sleeves: String(s.created) }));
      return;
    }

    const system: BimMepSystem =
      raw === "returnair"
        ? "return_air"
        : raw === "coldwater"
          ? "cold_water"
          : raw === "hotwater"
            ? "hot_water"
            : raw === "sanitary"
              ? "sanitary"
              : raw === "conduit"
                ? "conduit"
                : "supply_air";

    const p1 = await ctx.getPoint({ prompt: t("bim.mepRoute.promptStart") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.mepRoute.promptEnd"), basePoint: p1.point });
    if (p2.kind !== "point") return;

    const res = routeMepWithAStar(state.model, {
      start: p1.point,
      end: p2.point,
      levelId: level.id,
      system,
      loadValue: system === "supply_air" || system === "return_air" ? 350 : 12,
    });
    finishBimSync(ctx, state, t("cmd.bim.mepRoute.title"));
    ctx.echo(
      t("bim.mepRoute.echo.routed", {
        runs: String(res.runsCreated),
        bends: String(res.bendsCount),
        size: res.sizedWidthMm + "x" + res.sizedHeightMm,
        length: String(res.totalLengthM),
        sleeves: String(res.sleevesCreated),
      }),
    );
  },
};

export const bimAcousticCheckCommand: CommandDef = {
  id: "bim.acousticCheck",
  title: "Room Acoustics & RT60 Check",
  aliases: ["acousticcheck", "rt60", "roomacoustics"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const useRes = await ctx.getString({
      prompt: t("bim.acoustic.promptUse"),
      keywords: ["Office", "Classroom", "Conference", "Auditorium", "Studio"],
    });
    if (useRes.kind === "cancelled") return;
    const raw = (useRes.kind === "keyword" ? useRes.keyword : useRes.value).trim().toLowerCase();
    const use: AcousticPresetUse =
      raw === "classroom"
        ? "classroom"
        : raw === "conference"
          ? "conference"
          : raw === "auditorium"
            ? "auditorium"
            : raw === "studio"
              ? "studio"
              : "office";

    const report = analyzeBimAcoustics(state.model, level.id, { use });
    ctx.echo(
      t("bim.acoustic.echo.summary", {
        rt60: String(report.rt60MidSec),
        sti: String(report.sti),
        rating: report.stiRating,
        flutter: String(report.flutterRays.length),
        panels: String(report.recommendedPanelM2),
      }),
    );
  },
};

export const bimDataLinkCommand: CommandDef = {
  id: "bim.dataLink",
  title: "BIM Schedule & Sequence Link",
  aliases: ["datalink", "bimlink", "seqbim"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.dataLink.promptMode"),
      keywords: ["ExportCSV", "ImportCSV", "PushSequence", "PreviewSequence", "PullSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    const grid = exportBimScheduleGrid(state.model);

    if (raw === "exportcsv" || raw === "export") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-schedule.csv", formatGridCsv(grid));
      ctx.echo(t("bim.dataLink.echo.csvExported", { rows: String(Math.max(0, grid.length - 1)) }));
      return;
    }

    if (raw === "importcsv" || raw === "import") {
      const path = await pickFileToRead(t("cmd.bim.dataLink.title"), "CSV", ["csv", "txt"]).catch(() => null);
      if (!path) return;
      const text = await readTextFile(path).catch(() => "");
      if (!text.trim()) {
        ctx.refuse(t("bim.dataLink.refuse.empty"));
        return;
      }
      const diff = diffBimScheduleGrid(state.model, parseCsvGrid(text));
      const applied = applyBimScheduleDiff(state.model, diff);
      if (applied > 0) finishBimSync(ctx, state, t("cmd.bim.dataLink.title"));
      ctx.echo(t("bim.dataLink.echo.applied", { count: String(applied), matched: String(diff.matchedRows) }));
      return;
    }

    const target = await promptSequenceTarget(ctx);
    if (!target) return;
    if (raw === "pushsequence" || raw === "push") {
      const res = await upsertSequenceGrid(target.serverUrl, target.token, {
        roomId: target.roomId,
        sheetId: target.sheetId,
        grid,
        keyColumn: "elementId",
        readOnlyColumns: ["elementId", "category", "typeName", "level"],
      });
      if (res.written === 0) {
        ctx.echo(t("seqSync.echo.nothingToPush"));
        return;
      }
      useSettingsStore.getState().setDrafting({
        linkedSequenceRoomId: target.roomId,
        linkedSequenceSheetId: target.sheetId,
      });
      recordSuiteActivity({
        kind: "sequence.sync",
        heading: "DATALINK:" + target.sheetId,
        detail: String(res.written),
        targetRef: target.roomId,
      });
      ctx.echo(t("bim.dataLink.echo.seqPushed", { cells: String(res.written), sheetId: target.sheetId }));
      return;
    }

    const snap = await readSequenceSheet(target.serverUrl, target.token, {
      roomId: target.roomId,
      sheetId: target.sheetId,
    });

    const diff = diffBimScheduleGrid(state.model, snap.grid);
    if (raw === "previewsequence" || raw === "preview") {
      ctx.echo(
        t("bim.dataLink.echo.preview", {
          changes: String(diff.changes.length),
          matched: String(diff.matchedRows),
          unmatched: String(diff.unmatchedRows),
        }),
      );
      return;
    }

    const applied = applyBimScheduleDiff(state.model, diff);
    if (applied > 0) finishBimSync(ctx, state, t("cmd.bim.dataLink.title"));
    recordSuiteActivity({
      kind: "sequence.sync",
      heading: "DATALINK:" + target.sheetId,
      detail: String(applied),
      targetRef: target.roomId,
    });
    ctx.echo(t("bim.dataLink.echo.applied", { count: String(applied), matched: String(diff.matchedRows) }));
  },
};

export const bimModelQaCommand: CommandDef = {
  id: "bim.modelQa",
  title: "BIM Model QA Checker",
  aliases: ["modelqa", "qacheck", "bimqa"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.modelQa.promptMode"),
      keywords: ["Audit", "ExportCSV", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    const report = runBimModelQa(state.model);
    const grid = formatModelQaGrid(report);

    if (raw === "exportcsv" || raw === "csv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-qa.csv", formatGridCsv(grid));
    } else if (raw === "pushsequence" || raw === "push") {
      const target = await promptSequenceTarget(ctx);
      if (!target) return;
      const res = await upsertSequenceGrid(target.serverUrl, target.token, {
        roomId: target.roomId,
        sheetId: target.sheetId,
        grid,
        keyColumn: "elementId",
        readOnlyColumns: ["ruleId", "severity", "elementId", "category", "level", "detail"],
      });
      if (res.written > 0) {
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "MODELQA:" + target.sheetId,
          detail: String(report.issues.length),
          targetRef: target.roomId,
        });
      }
      ctx.echo(t("bim.modelQa.echo.seqPushed", { count: String(report.issues.length), sheetId: target.sheetId }));
      return;
    }

    if (report.passed) {
      ctx.echo(t("bim.modelQa.echo.pass", { warnings: String(report.warningCount) }));
    } else {
      ctx.echo(
        t("bim.modelQa.echo.fail", {
          errors: String(report.errorCount),
          warnings: String(report.warningCount),
        }),
        "error",
      );
    }
  },
};

export const bimScanToBimCommand: CommandDef = {
  id: "bim.scanToBim",
  title: "Scan Point Cloud to BIM",
  aliases: ["scantobim", "asbuiltdiff", "pc2bim"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.scanToBim.promptMode"),
      keywords: ["ExtractBIM", "DeviationCheck", "ImportXYZ", "ExportCSV"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    let points = extractPointsFromDrawing([...ctx.drawing.all()]);
    if (raw === "importxyz" || points.length < 12) {
      const path = await pickFileToRead(t("cmd.bim.scanToBim.title"), "XYZ / PTS", ["xyz", "pts", "csv", "txt"]).catch(() => null);
      if (path) {
        const text = await readTextFile(path).catch(() => "");
        const parsed = parsePointCloudText(text);
        if (parsed.length > 0) points = parsed;
      }
    }

    if (points.length < 12) {
      ctx.refuse(t("bim.scanToBim.refuse.noPoints"));
      return;
    }

    if (raw === "deviationcheck" || raw === "exportcsv" || raw === "deviation") {
      const report = computeAsBuiltDeviation(state.model, points, () => ctx.drawing.nextId(), 25);
      for (const [id, color] of [
        ["ASBUILT_OK", "#22c55e"],
        ["ASBUILT_WARN", "#f59e0b"],
        ["ASBUILT_FAIL", "#ef4444"],
      ] as const) {
        if (!ctx.drawing.layer(id)) ctx.drawing.addLayer(makeLayer(id, color));
      }
      historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.diagnosticEntities]));
      if (raw === "exportcsv") {
        downloadCsvFile(exportBaseName(ctx.drawing) + "-asbuilt-deviation.csv", formatDeviationCsv(report));
      }
      ctx.echo(
        t("bim.scanToBim.echo.deviation", {
          pass: String(report.passPct),
          rms: String(report.rmsErrorMm),
          max: String(report.maxDeviationMm),
          out: String(report.outOfTol),
        }),
      );
      return;
    }

    const res = extractBimFromPointCloud(state.model, points);
    finishBimSync(ctx, state, t("cmd.bim.scanToBim.title"));
    ctx.echo(
      t("bim.scanToBim.echo.extracted", {
        levels: String(res.levelsDetected),
        slabs: String(res.slabsCreated),
        walls: String(res.wallsCreated),
        columns: String(res.columnsCreated),
      }),
    );
  },
};

export const bimFrameAssemblyCommand: CommandDef = {
  id: "bim.frameAssembly",
  title: "Auto-Frame Studs, Joists & CLT",
  aliases: ["bimframe", "wallframe", "cutlist"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.frame.promptSystem"),
      keywords: ["Wood2x6", "Wood2x4", "SteelCFS", "CLTPanel", "ExportCutList", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const system: FramingSystemId =
      raw === "wood2x4"
        ? "wood_2x4"
        : raw === "steelcfs" || raw === "steel"
          ? "cfs_steel"
          : raw === "cltpanel" || raw === "clt"
            ? "clt_panel"
            : "wood_2x6";

    const report = frameBimModel(state.model, () => ctx.drawing.nextId(), { system });
    if (report.members.length === 0) {
      ctx.refuse(t("bim.frame.refuse.empty"));
      return;
    }

    if (!ctx.drawing.layer("BIM_FRAMING")) {
      ctx.drawing.addLayer(makeLayer("BIM_FRAMING", "#d97706"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.previewEntities]));

    if (raw === "exportcutlist" || raw === "cutlist") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-cutlist.csv", formatFramingCutListCsv(report));
    } else if (raw === "pushsequence" || raw === "push") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatFramingCutListGrid(report),
          keyColumn: "memberId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "BIMFRAME:" + target.sheetId,
          detail: String(report.members.length),
          targetRef: target.roomId,
        });
      }
    }

    ctx.echo(
      t("bim.frame.echo.summary", {
        members: String(report.members.length),
        bars: String(report.nesting.stockBarsRequired),
        waste: String(report.nesting.wastePct),
        length: String(report.nesting.totalCutLengthM),
      }),
    );
  },
};

export const bimIdsCheckCommand: CommandDef = {
  id: "bim.idsCheck",
  title: "OpenBIM IDS 1.0 Compliance Check",
  aliases: ["idscheck", "ifcaudit", "ids"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.ids.promptMode"),
      keywords: ["AuditCore", "FireSafety", "ImportIDS", "ExportIDS", "ExportBCF", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    if (raw === "exportids") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-spec.ids", starterIdsXml("commercial_core"));
      ctx.echo(t("bim.ids.echo.exported"));
      return;
    }

    let xml = starterIdsXml(raw === "firesafety" ? "fire_life_safety" : "commercial_core");
    if (raw === "importids") {
      const path = await pickFileToRead(t("cmd.bim.idsCheck.title"), "IDS XML", ["ids", "xml"]).catch(() => null);
      if (!path) return;
      const loaded = await readTextFile(path).catch(() => "");
      if (!loaded.trim()) {
        ctx.refuse(t("bim.ids.refuse.empty"));
        return;
      }
      xml = loaded;
    }

    const specs = parseIdsXml(xml);
    if (specs.length === 0) {
      ctx.refuse(t("bim.ids.refuse.empty"));
      return;
    }

    const report = validateBimAgainstIds(state.model, specs);
    if (raw === "exportbcf") {
      downloadCsvFile(
        exportBaseName(ctx.drawing) + "-ids.bcf.json",
        exportIdsFindingsToBcf3(report, exportBaseName(ctx.drawing)),
      );
    } else if (raw === "pushsequence") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatIdsFindingsGrid(report),
          keyColumn: "elementId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "IDSCHECK:" + target.sheetId,
          detail: String(report.failureCount),
          targetRef: target.roomId,
        });
      }
    }

    if (report.passed) {
      ctx.echo(t("bim.ids.echo.pass", { specs: String(report.specsChecked) }));
    } else {
      ctx.echo(
        t("bim.ids.echo.fail", {
          passed: String(report.specsPassed),
          total: String(report.specsChecked),
          failures: String(report.failureCount),
        }),
        "error",
      );
    }
  },
};

export const bimSolarPvCommand: CommandDef = {
  id: "bim.solarPv",
  title: "Solar PV Array & Net-Zero Check",
  aliases: ["solarpv", "pvarray", "pv"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.solarPv.promptMode"),
      keywords: ["RooftopArray", "FlushCanopy", "BIPVFacade", "ExportCSV"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const mode: PvMountMode =
      raw === "flushcanopy" || raw === "canopy"
        ? "flush_canopy"
        : raw === "bipvfacade" || raw === "facade"
          ? "bipv_facade"
          : "rooftop_tilted";

    const report = layoutAndSizeBimSolarPv(state.model, () => ctx.drawing.nextId(), { mode });
    if (report.previewEntities.length > 0) {
      if (!ctx.drawing.layer("BIM_SOLAR_PV")) {
        ctx.drawing.addLayer(makeLayer("BIM_SOLAR_PV", "#2563eb"));
      }
      historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.previewEntities]));
    }
    if (raw === "exportcsv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-solar-pv.csv", formatSolarPvCsv(report));
    }

    ctx.echo(
      t("bim.solarPv.echo.summary", {
        modules: String(report.moduleCount),
        kw: String(report.capacityKw),
        mwh: String(report.annualYieldMwh),
        netzero: String(report.netZeroPct),
        payback: String(report.paybackYears),
      }),
    );
  },
};

export const bimRebarCommand: CommandDef = {
  id: "bim.rebar",
  title: "3D Concrete Rebar & Bar-Bending Schedule",
  aliases: ["bimrebar", "barbend", "rebar"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.rebar.promptMode"),
      keywords: ["DetailAll", "Seismic150", "ExportBBS", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const { detailBimRebar, formatRebarBbsCsv, formatRebarBbsGrid } = await import("../ops/bimRebar");
    const report = detailBimRebar(state.model, () => ctx.drawing.nextId(), {
      stirrupSpacingMm: raw === "seismic150" ? 125 : 150,
    });
    if (report.elementsDetailed === 0) {
      ctx.refuse(t("bim.rebar.refuse.empty"));
      return;
    }

    if (!ctx.drawing.layer("BIM_REBAR")) {
      ctx.drawing.addLayer(makeLayer("BIM_REBAR", "#dc2626"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.previewEntities]));

    if (raw === "exportbbs" || raw === "bbs") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-rebar-bbs.csv", formatRebarBbsCsv(report));
    } else if (raw === "pushsequence" || raw === "push") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatRebarBbsGrid(report),
          keyColumn: "barMark",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "BIMREBAR:" + target.sheetId,
          detail: String(report.rows.length),
          targetRef: target.roomId,
        });
      }
    }

    ctx.echo(
      t("bim.rebar.echo.summary", {
        elements: String(report.elementsDetailed),
        bars: String(report.totalBars),
        mass: String(report.totalMassKg),
        ratio: String(report.steelRatioKgM3),
      }),
    );
  },
};

export const bimSprinklerCommand: CommandDef = {
  id: "bim.sprinkler",
  title: "NFPA 13 Fire-Sprinkler Grid & Hydraulics",
  aliases: ["sprinkler", "firecalc", "nfpa13"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.sprinkler.promptHazard"),
      keywords: ["Light", "Ordinary1", "Ordinary2", "Extra", "ExportCSV"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const { formatSprinklerCsv, layoutAndCalcFireSprinklers } = await import("../ops/fireSprinkler");
    const hazard =
      raw === "light"
        ? "light"
        : raw === "ordinary2"
          ? "ordinary_2"
          : raw === "extra"
            ? "extra"
            : "ordinary_1";

    const report = layoutAndCalcFireSprinklers(state.model, () => ctx.drawing.nextId(), { hazard });
    if (report.headCount === 0) {
      ctx.refuse(t("bim.sprinkler.refuse.empty"));
      return;
    }

    if (!ctx.drawing.layer("MEP_SPRINKLER")) {
      ctx.drawing.addLayer(makeLayer("MEP_SPRINKLER", "#e11d48"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.previewEntities]));

    if (raw === "exportcsv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-sprinklers.csv", formatSprinklerCsv(report));
    }

    if (report.hydraulicsPass) {
      ctx.echo(
        t("bim.sprinkler.echo.pass", {
          heads: String(report.headCount),
          flow: String(report.totalFlowLpm),
          bar: String(report.requiredRiserBar),
          margin: String(report.marginBar),
        }),
      );
    } else {
      ctx.echo(
        t("bim.sprinkler.echo.fail", {
          heads: String(report.headCount),
          dry: String(report.drySpotCount),
          bar: String(report.requiredRiserBar),
          margin: String(report.marginBar),
        }),
        "error",
      );
    }
  },
};

export const bimAcousticRayCommand: CommandDef = {
  id: "bim.acousticRay",
  title: "3D Theater Acoustic Ray-Tracing & Impulse Response",
  aliases: ["acousticray", "rayacoustics", "hallray"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.acousticRay.promptVenue"),
      keywords: ["ConcertHall", "DramaTheater", "OperaHouse", "Cinema", "LectureHall", "ExportCSV"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const { formatAcousticEchogramCsv, traceTheaterAcoustics } = await import("../ops/acousticRayTracer");
    const venuePreset =
      raw === "dramatheater" || raw === "drama"
        ? "drama_theater"
        : raw === "operahouse" || raw === "opera"
          ? "opera_house"
          : raw === "cinema"
            ? "cinema"
            : raw === "lecturehall" || raw === "lecture"
              ? "lecture_hall"
              : "concert_hall";

    const report = traceTheaterAcoustics(state.model, () => ctx.drawing.nextId(), { venuePreset });

    if (!ctx.drawing.layer("ACOUSTIC_RAYS")) {
      ctx.drawing.addLayer(makeLayer("ACOUSTIC_RAYS", "#22c55e"));
    }
    if (!ctx.drawing.layer("ACOUSTIC_SEATS")) {
      ctx.drawing.addLayer(makeLayer("ACOUSTIC_SEATS", "#06b6d4"));
    }
    historyFor(ctx.drawing).execute(
      new AddEntitiesCommand(ctx.drawing, [...report.rayEntities, ...report.seatEntities]),
    );

    if (raw === "exportcsv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-acoustic-ir.csv", formatAcousticEchogramCsv(report));
    }

    ctx.echo(
      t("bim.acousticRay.echo.summary", {
        edt: String(report.meanEdtSec),
        c80: String(report.meanClarityC80Db),
        d50: String(report.meanDefinitionD50Pct),
        lf80: String(report.meanLateralLf80Pct),
        g: String(report.meanStrengthGDb),
      }),
    );
    if (report.slapbackEchoCount > 0) {
      ctx.echo(t("bim.acousticRay.echo.slapback", { count: String(report.slapbackEchoCount) }), "error");
    }
  },
};

export const bimSteelConnCommand: CommandDef = {
  id: "bim.steelConn",
  title: "Steel Connections, Spools & DSTV CNC",
  aliases: ["steelconn", "spoolout", "dstv"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.steelConn.promptMode"),
      keywords: ["DetailA325", "DetailA490", "ExportDSTV", "ExportBOM", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    const {
      detailSteelConnectionsAndSpools,
      exportDstvNc1,
      formatSteelSpoolCsv,
      formatSteelSpoolGrid,
    } = await import("../ops/steelConnections");

    const report = detailSteelConnectionsAndSpools(state.model, () => ctx.drawing.nextId(), {
      boltGrade: raw === "detaila490" ? "A490_M24" : "A325_M20",
    });
    if (report.connectionsCreated === 0) {
      ctx.refuse(t("bim.steelConn.refuse.empty"));
      return;
    }

    if (!ctx.drawing.layer("BIM_STEEL_CONN")) {
      ctx.drawing.addLayer(makeLayer("BIM_STEEL_CONN", "#0ea5e9"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.previewEntities]));

    if (raw === "exportdstv" || raw === "dstv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-spools.nc1", exportDstvNc1(report, exportBaseName(ctx.drawing)));
      ctx.echo(t("bim.steelConn.echo.dstv", { spools: String(report.spoolCount) }));
      return;
    }
    if (raw === "exportbom") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-steel-spools.csv", formatSteelSpoolCsv(report));
    } else if (raw === "pushsequence") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatSteelSpoolGrid(report),
          keyColumn: "connId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "STEELCONN:" + target.sheetId,
          detail: String(report.connectionsCreated),
          targetRef: target.roomId,
        });
      }
    }

    ctx.echo(
      t("bim.steelConn.echo.summary", {
        conns: String(report.connectionsCreated),
        spools: String(report.spoolCount),
        util: String(report.maxUtilizationPct),
      }),
    );
  },
};

export const bimDigitalTwinCommand: CommandDef = {
  id: "bim.digitalTwin",
  title: "Digital-Twin IoT Bindings & 3D Tiles",
  aliases: ["digitaltwin", "iotbind", "bmslink"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.digitalTwin.promptMode"),
      keywords: ["SimulateLive", "ImportJSON", "Export3DTiles", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    let payloadJson: string | undefined;
    if (raw === "importjson") {
      const path = await pickFileToRead(t("cmd.bim.digitalTwin.title"), "JSON", ["json", "txt"]).catch(() => null);
      if (path) {
        payloadJson = await readTextFile(path).catch(() => undefined);
      }
    }

    const {
      evaluateDigitalTwinTelemetry,
      exportBimTilesetJson,
      formatDigitalTwinGrid,
    } = await import("../ops/digitalTwin");

    const report = evaluateDigitalTwinTelemetry(state.model, () => ctx.drawing.nextId(), payloadJson);
    if (report.sensorsBound === 0) {
      ctx.refuse(t("bim.digitalTwin.refuse.empty"));
      return;
    }

    if (!ctx.drawing.layer("BIM_DIGITAL_TWIN")) {
      ctx.drawing.addLayer(makeLayer("BIM_DIGITAL_TWIN", "#22c55e"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.overlayEntities]));

    if (raw === "export3dtiles") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-tileset.json", exportBimTilesetJson(state.model, report));
      ctx.echo(t("bim.digitalTwin.echo.tileset", { sensors: String(report.sensorsBound) }));
      return;
    }
    if (raw === "pushsequence") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatDigitalTwinGrid(report),
          keyColumn: "sensorId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "DIGITALTWIN:" + target.sheetId,
          detail: String(report.sensorsBound),
          targetRef: target.roomId,
        });
        ctx.echo(t("bim.digitalTwin.echo.seqPushed", { sensors: String(report.sensorsBound), sheetId: target.sheetId }));
        return;
      }
    }

    ctx.echo(
      t("bim.digitalTwin.echo.summary", {
        sensors: String(report.sensorsBound),
        alerts: String(report.alertCount),
        temp: String(report.meanTempC),
        co2: String(report.peakCo2Ppm),
        kw: String(report.totalPowerKw),
      }),
    );
  },
};

export const bimAuralizeCommand: CommandDef = {
  id: "bim.auralize",
  title: "Theater Acoustic Auralization & WAV",
  aliases: ["auralize", "listenhall", "rirwav"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const zoneRes = await ctx.getString({
      prompt: t("bim.auralize.promptZone"),
      keywords: ["MidHall", "FrontRow", "Balcony", "SlapbackZone"],
    });
    if (zoneRes.kind === "cancelled") return;
    const rawZone = (zoneRes.kind === "keyword" ? zoneRes.keyword : zoneRes.value).trim();
    const zone =
      rawZone === "FrontRow" || rawZone === "Balcony" || rawZone === "SlapbackZone"
        ? rawZone
        : "MidHall";

    const actRes = await ctx.getString({
      prompt: t("bim.auralize.promptAction"),
      keywords: ["ListenSpeech", "ListenChords", "ListenClap", "ExportWAV"],
    });
    if (actRes.kind === "cancelled") return;
    const rawAct = (actRes.kind === "keyword" ? actRes.keyword : actRes.value).trim().toLowerCase();

    const {
      auralizeTheaterModel,
      playAuralizedPreviewInBrowser,
      synthesizeDrySource,
    } = await import("../ops/acousticAuralizer");

    const res = auralizeTheaterModel(state.model, () => ctx.drawing.nextId(), zone);

    if (rawAct === "exportwav") {
      if (typeof document !== "undefined" && typeof URL !== "undefined") {
        const blob = new Blob([res.wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${exportBaseName(ctx.drawing)}-${zone.toLowerCase()}-rir.wav`;
        a.click();
        URL.revokeObjectURL(url);
      }
      ctx.echo(
        t("bim.auralize.echo.wav", {
          zone: res.zone,
          dur: String(res.irDurationSec),
          c80: String(res.clarityC80Db),
        }),
      );
      return;
    }

    const stim =
      rawAct === "listenchords" ? "chords" : rawAct === "listenclap" ? "clap" : "speech";
    const dry = synthesizeDrySource(stim, res.sampleRate);
    playAuralizedPreviewInBrowser(dry, res.irLeft, res.irRight, res.sampleRate);
    ctx.echo(
      t("bim.auralize.echo.play", {
        zone: res.zone,
        c80: String(res.clarityC80Db),
        d50: String(res.definitionD50Pct),
        dur: String(res.irDurationSec),
      }),
    );
  },
};

export const bimCraneReachCommand: CommandDef = {
  id: "bim.craneReach",
  title: "Tower Crane Reach & Lift Planner",
  aliases: ["cranereach", "sitelayout", "crane"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.craneReach.promptPreset"),
      keywords: ["Tower45m", "Mobile60m", "ExportCSV", "PushSequence"],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    const preset = raw === "mobile60m" ? "Mobile60m" : "Tower45m";

    const {
      formatCraneLiftCsv,
      formatCraneLiftGrid,
      planCraneLogistics,
    } = await import("../ops/craneLogistics");

    const report = planCraneLogistics(state.model, () => ctx.drawing.nextId(), preset);
    if (!ctx.drawing.layer("BIM_CRANE_LOGISTICS")) {
      ctx.drawing.addLayer(makeLayer("BIM_CRANE_LOGISTICS", "#eab308"));
    }
    historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.overlayEntities]));

    if (raw === "exportcsv") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-crane-lifts.csv", formatCraneLiftCsv(report));
      ctx.echo(t("bim.craneReach.echo.csv", { picks: String(report.totalPicks) }));
      return;
    }
    if (raw === "pushsequence") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatCraneLiftGrid(report),
          keyColumn: "elementId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "CRANEREACH:" + target.sheetId,
          detail: String(report.totalPicks),
          targetRef: target.roomId,
        });
        ctx.echo(t("bim.craneReach.echo.seqPushed", { picks: String(report.totalPicks), sheetId: target.sheetId }));
        return;
      }
    }

    ctx.echo(
      t("bim.craneReach.echo.summary", {
        preset: report.crane.kind,
        ok: String(report.okCount),
        total: String(report.totalPicks),
        out: String(report.outOfReachCount + report.overCapacityCount),
        util: String(report.maxUtilizationPct),
      }),
    );
  },
};

export const bimClashSolveCommand: CommandDef = {
  id: "bim.clashSolve",
  title: "Auto-Resolve 3D BIM Clashes",
  aliases: ["clashsolve", "autoresolve", "fixclash"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.clashSolve.promptMode"),
      keywords: ["Auto", "DuckUnder", "Sleeves", "ExportBCF", "PushSequence"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    const mode = raw === "duckunder" ? "duck-under" : raw === "sleeves" ? "sleeves" : "auto";

    const {
      exportClashResolutionBcfJson,
      formatClashResolutionGrid,
      resolveBimClashes,
    } = await import("../ops/clashResolver");

    const report = resolveBimClashes(state.model, () => ctx.drawing.nextId(), mode);
    if (report.clashesBefore === 0) {
      ctx.echo(t("bim.clashSolve.echo.none"));
      return;
    }

    if (report.overlayEntities.length > 0) {
      if (!ctx.drawing.layer("BIM_CLASH_SOLVED")) {
        ctx.drawing.addLayer(makeLayer("BIM_CLASH_SOLVED", "#22c55e"));
      }
      historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, [...report.overlayEntities]));
    }
    finishBimSync(ctx, state, "ClashSolve");

    if (raw === "exportbcf") {
      downloadCsvFile(exportBaseName(ctx.drawing) + "-clash-solved.bcf.json", exportClashResolutionBcfJson(report));
      ctx.echo(t("bim.clashSolve.echo.bcf", { before: String(report.clashesBefore), rem: String(report.clashesRemaining) }));
      return;
    }
    if (raw === "pushsequence") {
      const target = await promptSequenceTarget(ctx);
      if (target) {
        await upsertSequenceGrid(target.serverUrl, target.token, {
          roomId: target.roomId,
          sheetId: target.sheetId,
          grid: formatClashResolutionGrid(report),
          keyColumn: "clashId",
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: "CLASHSOLVE:" + target.sheetId,
          detail: String(report.clashesBefore),
          targetRef: target.roomId,
        });
        ctx.echo(t("bim.clashSolve.echo.seqPushed", { count: String(report.items.length), sheetId: target.sheetId }));
        return;
      }
    }

    ctx.echo(
      t("bim.clashSolve.echo.summary", {
        before: String(report.clashesBefore),
        duck: String(report.resolvedDuckCount),
        sleeve: String(report.resolvedSleeveCount),
        rem: String(report.clashesRemaining),
      }),
    );
  },
};
