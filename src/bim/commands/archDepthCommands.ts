import { t } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { setLastGenOp } from "../../state/lastGenOpStore";
import { finishBimSync, requireBimLevel, requireBimState } from "./bimContext";
import { generateSmartRoof, type SmartRoofPreset } from "../ops/roofGenerator";
import { generateBimTopoSite, type TopoProfile } from "../ops/topoSite";
import { generateAssociativeSection } from "../ops/associativeSection";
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
