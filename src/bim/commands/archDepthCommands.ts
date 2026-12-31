import { t } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { setLastGenOp } from "../../state/lastGenOpStore";
import { finishBimSync, requireBimLevel, requireBimState } from "./bimContext";
import { generateSmartRoof, type SmartRoofPreset } from "../ops/roofGenerator";
import { generateBimTopoSite, type TopoProfile } from "../ops/topoSite";
import { generateAssociativeSection } from "../ops/associativeSection";
import {
  generateElevatorCore,
  type ElevatorPreset,
} from "../ops/elevatorCore";
import {
  generateAutoFoundations,
  type AutoFootingMode,
} from "../ops/autoFooting";
import { auditAndTagPenetrations } from "../ops/penetrationFirestop";
import {
  generateRoofOpening,
  type RoofOpeningPreset,
} from "../ops/roofOpenings";
import {
  generateRoomFitouts,
  type RoomFitoutMode,
} from "../ops/roomFitout";
import {
  generateBalconyOrCanopy,
  type BalconyPreset,
} from "../ops/balconyGenerator";
import {
  generateArchitecturalDetails,
  type DetailPreset,
} from "../ops/autoDetail";
import { buildTerrainElevationSampler } from "../../engine/geometry/scatter3d";
import {
  rememberAssociativeSection,
  rememberAssociativeTopo,
} from "../ops/liveAssociativeSync";

const ROOF_PRESET_OPTIONS: readonly { value: SmartRoofPreset; chip: string }[] = [
  { value: "hip", chip: "Hip" },
  { value: "gable", chip: "Gable" },
  { value: "shed", chip: "Shed" },
  { value: "butterfly", chip: "Butterfly" },
  { value: "flatParapet", chip: "Flat" },
];

const TOPO_PROFILE_OPTIONS: readonly { value: TopoProfile; chip: string }[] = [
  { value: "gentleSlope", chip: "Gentle" },
  { value: "hillside", chip: "Hillside" },
  { value: "bowl", chip: "Bowl" },
  { value: "terraced", chip: "Terraced" },
];

export const bimRoofGenCommand: CommandDef = {
  id: "bim.roofGen",
  title: "Smart Roof Generator",
  aliases: ["roofgen", "autoroof", "genroof"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.roofGen.prompt"),
      keywords: ["Hip", "Gable", "Shed", "Butterfly", "FlatParapet"],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    let curPreset: SmartRoofPreset =
      raw.includes("gable")
        ? "gable"
        : raw.includes("shed")
          ? "shed"
          : raw.includes("butter")
            ? "butterfly"
            : raw.includes("flat") || raw.includes("parapet")
              ? "flatParapet"
              : "hip";
    let curPitch = curPreset === "shed" ? 14 : curPreset === "butterfly" ? 12 : 28;

    let lastIds: string[] = [];
    const applyRoof = (preset: SmartRoofPreset, pitchDeg: number, label: string) => {
      // Remove previously generated smart roof/parapet/fascia elements when live-tweaking
      for (const id of lastIds) {
        state.model.deleteElement(id);
      }
      const res = generateSmartRoof(state.model, level.id, {
        preset,
        pitchDeg,
        attachWalls: true,
        addFascia: true,
      });
      lastIds = [
        res.roofId,
        ...(res.secondRoofId ? [res.secondRoofId] : []),
        ...res.parapetWallIds,
      ];
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "roofGen",
        drawingId: ctx.drawing.id,
        commandName: "ROOFGEN",
        summary: `${preset} · ${res.areaM2.toFixed(1)} m²`,
        presetValue: curPreset,
        presetOptions: ROOF_PRESET_OPTIONS,
        numericLabel: t("genTweaker.pitch"),
        numericValue: curPitch,
        numericStep: 4,
        numericMin: 6,
        numericMax: 52,
        numericUnit: "°",
        onPreset: (next) => {
          curPreset = next as SmartRoofPreset;
          applyRoof(curPreset, curPitch, "Adjust ROOFGEN");
        },
        onNumeric: (next) => {
          curPitch = next;
          applyRoof(curPreset, curPitch, "Adjust ROOFGEN");
        },
      });
      return res;
    };

    const res = applyRoof(curPreset, curPitch, t("bim.roofGen.title"));
    ctx.echo(
      t("bim.roofGen.echo", {
        preset: curPreset,
        area: res.areaM2.toFixed(1),
        walls: String(res.attachedWallCount),
      }),
    );
  },
};

export const bimTopoSiteCommand: CommandDef = {
  id: "bim.topoSite",
  title: "BIM Topography & Cut/Fill",
  aliases: ["toposite", "bimtopo", "sitegrade"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const resProfile = await ctx.getString({
      prompt: t("bim.topoSite.prompt"),
      keywords: ["GentleSlope", "Hillside", "Bowl", "Terraced"],
    });
    if (resProfile.kind === "cancelled") return;
    const raw = (resProfile.kind === "keyword" ? resProfile.keyword : resProfile.value).trim().toLowerCase();
    let curProfile: TopoProfile =
      raw.includes("hill")
        ? "hillside"
        : raw.includes("bowl")
          ? "bowl"
          : raw.includes("terrace")
            ? "terraced"
            : "gentleSlope";
    let curRiseMm = 3200;

    const applyTopo = (profile: TopoProfile, maxRiseMm: number) => {
      rememberAssociativeTopo(ctx.drawing, profile, maxRiseMm);
      const res = generateBimTopoSite(state.model, ctx.drawing, { profile, maxRiseMm });
      setLastGenOp({
        kind: "topoSite",
        drawingId: ctx.drawing.id,
        commandName: "TOPOSITE",
        summary: `Cut ${res.cutVolumeM3.toFixed(0)} m³ · Fill ${res.fillVolumeM3.toFixed(0)} m³`,
        presetValue: curProfile,
        presetOptions: TOPO_PROFILE_OPTIONS,
        numericLabel: t("genTweaker.rise"),
        numericValue: curRiseMm,
        numericStep: 400,
        numericMin: 800,
        numericMax: 8000,
        numericUnit: " mm",
        onPreset: (next) => {
          curProfile = next as TopoProfile;
          applyTopo(curProfile, curRiseMm);
        },
        onNumeric: (next) => {
          curRiseMm = next;
          applyTopo(curProfile, curRiseMm);
        },
      });
      return res;
    };

    const res = applyTopo(curProfile, curRiseMm);
    ctx.echo(
      t("bim.topoSite.echo", {
        profile: curProfile,
        cut: res.cutVolumeM3.toFixed(1),
        fill: res.fillVolumeM3.toFixed(1),
        walls: String(res.retainingWallCount),
      }),
    );
  },
};

export const bimAutoSectionCommand: CommandDef = {
  id: "bim.autoSection",
  title: "Associative Section Sync",
  aliases: ["autosection", "bimsectionsync"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const axisRes = await ctx.getString({
      prompt: t("bim.autoSection.prompt"),
      keywords: ["X", "Y"],
    });
    if (axisRes.kind === "cancelled") return;
    const raw = (axisRes.kind === "keyword" ? axisRes.keyword : axisRes.value).trim().toUpperCase();
    const axis: "X" | "Y" = raw === "Y" ? "Y" : "X";

    rememberAssociativeSection(ctx.drawing, axis);
    const res = generateAssociativeSection(state.model, ctx.drawing, { axis });
    ctx.echo(
      t("bim.autoSection.echo", {
        axis,
        walls: String(res.wallCuts),
        levels: String(res.levelLines),
        count: String(res.entityCount),
      }),
    );
  },
};

const ELEVATOR_PRESET_OPTIONS: readonly { value: ElevatorPreset; chip: string }[] = [
  { value: "passengerAda", chip: "ADA" },
  { value: "hospitalStretcher", chip: "Hospital" },
  { value: "freight", chip: "Freight" },
  { value: "residential", chip: "Res" },
];

export const bimElevatorCommand: CommandDef = {
  id: "bim.elevator",
  title: "Elevator & Hoistway Core",
  aliases: ["elevator", "liftcore", "hoistway"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.elevator.prompt"),
      keywords: ["PassengerADA", "HospitalStretcher", "Freight", "Residential"],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    let curPreset: ElevatorPreset = raw.includes("hosp")
      ? "hospitalStretcher"
      : raw.includes("freight")
        ? "freight"
        : raw.includes("res")
          ? "residential"
          : "passengerAda";

    // Default center near building footprint center or (4000, 4000)
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of state.model.elementsOfCategory("wall")) {
      if (w.location?.kind !== "line") continue;
      minX = Math.min(minX, w.location.start.x, w.location.end.x);
      maxX = Math.max(maxX, w.location.start.x, w.location.end.x);
      minY = Math.min(minY, w.location.start.y, w.location.end.y);
      maxY = Math.max(maxY, w.location.start.y, w.location.end.y);
    }
    const center = Number.isFinite(minX)
      ? { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 }
      : { x: 4000, y: 4000 };

    const coreTag = `elev-${Date.now().toString(36)}`;
    const applyCore = (preset: ElevatorPreset, label: string) => {
      const res = generateElevatorCore(state.model, {
        preset,
        center,
        replaceCoreTag: coreTag,
      });
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "elevator",
        drawingId: ctx.drawing.id,
        commandName: "ELEVATOR",
        summary: `${preset} · ${res.storiesServed}F`,
        presetValue: curPreset,
        presetOptions: ELEVATOR_PRESET_OPTIONS,
        onPreset: (next) => {
          curPreset = next as ElevatorPreset;
          applyCore(curPreset, "Adjust ELEVATOR");
        },
      });
      return res;
    };

    const res = applyCore(curPreset, t("cmd.bim.elevator.title"));
    ctx.echo(
      t("bim.elevator.echo", {
        preset: curPreset,
        stories: String(res.storiesServed),
        doors: String(res.doorIds.length),
      }),
    );
  },
};

const AUTO_FOOTING_OPTIONS: readonly { value: AutoFootingMode; chip: string }[] = [
  { value: "stripAndPad", chip: "Strip+Pad" },
  { value: "steppedTerrain", chip: "Stepped" },
  { value: "pileFoundation", chip: "Piles" },
  { value: "matSlab", chip: "Mat" },
];

export const bimAutoFootingCommand: CommandDef = {
  id: "bim.autoFooting",
  title: "Auto-Generate Foundations",
  aliases: ["autofooting", "genfoundation", "autostrip"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.autoFooting.prompt"),
      keywords: ["StripAndPad", "SteppedTerrain", "PileFoundation", "MatSlab"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    let curMode: AutoFootingMode = raw.includes("step")
      ? "steppedTerrain"
      : raw.includes("pile")
        ? "pileFoundation"
        : raw.includes("mat")
          ? "matSlab"
          : "stripAndPad";

    const sampler = buildTerrainElevationSampler(ctx.drawing.modelSpace().all());
    const applyFooting = (mode: AutoFootingMode, label: string) => {
      const res = generateAutoFoundations(state.model, {
        mode,
        sampleTerrainZ: sampler,
      });
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "autoFooting",
        drawingId: ctx.drawing.id,
        commandName: "AUTOFOOTING",
        summary: `${mode} · ${res.foundationsAdded}`,
        presetValue: curMode,
        presetOptions: AUTO_FOOTING_OPTIONS,
        onPreset: (next) => {
          curMode = next as AutoFootingMode;
          applyFooting(curMode, "Adjust AUTOFOOTING");
        },
      });
      return res;
    };

    const res = applyFooting(curMode, t("cmd.bim.autoFooting.title"));
    ctx.echo(
      t("bim.autoFooting.echo", {
        mode: curMode,
        count: String(res.foundationsAdded),
        strips: String(res.stripCount),
        piles: String(res.pileCapCount),
      }),
    );
  },
};

export const bimPenetrationAuditCommand: CommandDef = {
  id: "bim.penetrationAudit",
  title: "Firestop Penetration Audit & Schedule",
  aliases: ["penetrations", "firestop", "sleeveschedule"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const res = auditAndTagPenetrations(state.model, { autoCreateSleeves: true });
    finishBimSync(ctx, state, t("cmd.bim.penetrationAudit.title"));
    ctx.echo(
      t("bim.penetrationAudit.echo", {
        sleeves: String(res.sleevesCreated),
        tagged: String(res.penetrationsTagged),
        rated: String(res.fireRatedCount),
        dampers: String(res.damperRequiredCount),
      }),
    );
  },
};

const SKYLIGHT_OPTIONS: readonly { value: RoofOpeningPreset; chip: string }[] = [
  { value: "flatCurb", chip: "Flat" },
  { value: "ridgeLight", chip: "Ridge" },
  { value: "pyramidDome", chip: "Pyramid" },
  { value: "sunTunnel", chip: "Tunnel" },
  { value: "gableDormer", chip: "Gable" },
  { value: "shedDormer", chip: "Shed" },
  { value: "eyebrowDormer", chip: "Eyebrow" },
];

export const bimSkylightCommand: CommandDef = {
  id: "bim.skylight",
  title: "Skylight & Dormer Generator",
  aliases: ["skylight", "dormer", "roofopening"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.skylight.prompt"),
      keywords: [
        "FlatCurb",
        "RidgeLight",
        "PyramidDome",
        "SunTunnel",
        "GableDormer",
        "ShedDormer",
        "EyebrowDormer",
      ],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    let curPreset: RoofOpeningPreset = raw.includes("ridge")
      ? "ridgeLight"
      : raw.includes("pyr") || raw.includes("dome")
        ? "pyramidDome"
        : raw.includes("tunnel") || raw.includes("sun")
          ? "sunTunnel"
          : raw.includes("gable")
            ? "gableDormer"
            : raw.includes("shed")
              ? "shedDormer"
              : raw.includes("eyebrow") || raw.includes("brow")
                ? "eyebrowDormer"
                : "flatCurb";

    const applyOpening = (preset: RoofOpeningPreset, label: string) => {
      const res = generateRoofOpening(state.model, level.id, { preset });
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "skylight",
        drawingId: ctx.drawing.id,
        commandName: "SKYLIGHT",
        summary: `${preset} · ${res.areaM2} m²`,
        presetValue: curPreset,
        presetOptions: SKYLIGHT_OPTIONS,
        onPreset: (next) => {
          curPreset = next as RoofOpeningPreset;
          applyOpening(curPreset, "Adjust SKYLIGHT");
        },
      });
      return res;
    };

    const res = applyOpening(curPreset, t("cmd.bim.skylight.title"));
    ctx.echo(
      t("bim.skylight.echo", {
        preset: curPreset,
        count: String(res.elementCount),
        area: String(res.areaM2),
      }),
    );
  },
};

const ROOM_FITOUT_OPTIONS: readonly { value: RoomFitoutMode; chip: string }[] = [
  { value: "fullFitout", chip: "Full" },
  { value: "ceilingsAndLights", chip: "Ceilings+LED" },
  { value: "wetCoreAndMillwork", chip: "Wet+Millwork" },
];

export const bimRoomFitoutCommand: CommandDef = {
  id: "bim.roomFitout",
  title: "Automated Room Fit-Out",
  aliases: ["roomfitout", "autofurnish", "interiorfitout"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const modeRes = await ctx.getString({
      prompt: t("bim.roomFitout.prompt"),
      keywords: ["FullFitout", "CeilingsAndLights", "WetCoreAndMillwork"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    let curMode: RoomFitoutMode = raw.includes("ceil") || raw.includes("light")
      ? "ceilingsAndLights"
      : raw.includes("wet") || raw.includes("mill")
        ? "wetCoreAndMillwork"
        : "fullFitout";

    const applyFitout = (mode: RoomFitoutMode, label: string) => {
      const res = generateRoomFitouts(state.model, level.id, { mode });
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "roomFitout",
        drawingId: ctx.drawing.id,
        commandName: "ROOMFITOUT",
        summary: `${res.roomsProcessed} rooms · ${res.luminairesCreated} LED · ${res.fixturesCreated} fixtures`,
        presetValue: curMode,
        presetOptions: ROOM_FITOUT_OPTIONS,
        onPreset: (next) => {
          curMode = next as RoomFitoutMode;
          applyFitout(curMode, "Adjust ROOMFITOUT");
        },
      });
      return res;
    };

    const res = applyFitout(curMode, t("cmd.bim.roomFitout.title"));
    ctx.echo(
      t("bim.roomFitout.echo", {
        rooms: String(res.roomsProcessed),
        ceilings: String(res.ceilingsCreated),
        lights: String(res.luminairesCreated),
        fixtures: String(res.fixturesCreated),
      }),
    );
  },
};

const BALCONY_OPTIONS: readonly { value: BalconyPreset; chip: string }[] = [
  { value: "glassBalcony", chip: "Glass" },
  { value: "picketBalcony", chip: "Picket" },
  { value: "entryCanopy", chip: "Canopy" },
];

export const bimBalconyCommand: CommandDef = {
  id: "bim.balcony",
  title: "Balcony & Entry Canopy",
  aliases: ["balcony", "canopy", "terrace"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.balcony.prompt"),
      keywords: ["GlassBalcony", "PicketBalcony", "EntryCanopy"],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    let curPreset: BalconyPreset = raw.includes("picket")
      ? "picketBalcony"
      : raw.includes("canopy") || raw.includes("entry")
        ? "entryCanopy"
        : "glassBalcony";

    const applyBalcony = (preset: BalconyPreset, label: string) => {
      const res = generateBalconyOrCanopy(state.model, level.id, { preset });
      finishBimSync(ctx, state, label);
      setLastGenOp({
        kind: "balcony",
        drawingId: ctx.drawing.id,
        commandName: "BALCONY",
        summary: `${preset} · ${res.areaM2} m²`,
        presetValue: curPreset,
        presetOptions: BALCONY_OPTIONS,
        onPreset: (next) => {
          curPreset = next as BalconyPreset;
          applyBalcony(curPreset, "Adjust BALCONY");
        },
      });
      return res;
    };

    const res = applyBalcony(curPreset, t("cmd.bim.balcony.title"));
    ctx.echo(
      t("bim.balcony.echo", {
        preset: curPreset,
        count: String(res.elementCount),
        area: String(res.areaM2),
      }),
    );
  },
};

export const bimAutoDetailCommand: CommandDef = {
  id: "bim.autoDetail",
  title: "Auto-Generate 1:10 Details",
  aliases: ["autodetail", "detailset", "archdetails"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const presetRes = await ctx.getString({
      prompt: t("bim.autoDetail.prompt"),
      keywords: ["AllDetails", "WallToFoundation", "BoxedEave", "WindowSill", "ParapetCoping"],
    });
    if (presetRes.kind === "cancelled") return;
    const raw = (presetRes.kind === "keyword" ? presetRes.keyword : presetRes.value).trim().toLowerCase();
    const preset: DetailPreset = raw.includes("found") || raw.includes("wall")
      ? "wallToFoundation"
      : raw.includes("eave") || raw.includes("soffit")
        ? "boxedEave"
        : raw.includes("sill") || raw.includes("win")
          ? "windowSill"
          : raw.includes("parapet") || raw.includes("coping")
            ? "parapetCoping"
            : "allDetails";

    const res = generateArchitecturalDetails(state.model, { preset });
    finishBimSync(ctx, state, t("cmd.bim.autoDetail.title"));
    ctx.echo(
      t("bim.autoDetail.echo", {
        views: String(res.viewsCreated),
        notes: String(res.annotationsCreated),
        sheet: res.sheetNumber,
      }),
    );
  },
};
