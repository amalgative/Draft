import type { Drawing } from "../engine/scene/drawing";
import { makeLayer } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type SolidEntity,
} from "../engine/scene/entity";
import { bus } from "../ipc/bus";
import { pt, type Point } from "../engine/geometry/vec";
import { defaultSheetIn } from "../engine/scene/layout";
import { makePresetMaterial } from "../engine/render3d/pbrMaterials";
import { saveCameraBookmark } from "../engine/render3d/cameraBookmarks";
import { tiltAbout } from "../engine/scene/solid";
import { applyLightingPreset, updateLightingState } from "../engine/render3d/lightingRig";
import {
  buildClashMarkerEntities,
  runCoordinationClashCheck,
} from "../engine/workspaces/coordination";
import {
  buildCabinet3DEntities,
  buildCabinetElevationEntities,
  CABINET_PRESETS,
} from "../engine/workspaces/millwork";
import {
  buildGradingPadEntities,
  buildSetbackEntities,
  buildTopoEntities,
  buildTopoGrid,
  buildTopoSurfaceEntity,
  computeCutFill,
  extractContours,
  SAMPLE_TOPO_POINTS,
} from "../engine/workspaces/siteCivil";
import {
  buildMepRunEntities,
  checkMepStructuralClearances,
  type MepRun,
} from "../engine/workspaces/mepSystems";
import {
  updateCoordinationStudioState,
  updateMepStudioState,
  updateMillworkStudioState,
  updateSiteStudioState,
} from "../state/workspaceStudiosStore";
import type { DocumentKind, WorkspaceModeId } from "../engine/workspaceModes";
import { newDocument, setDocumentMode, setUnitsOf, unitsOf } from "../state/documents";
import { setCamSetup } from "../state/camSetupStore";
import { useSettingsStore } from "../state/settingsStore";
import type { StringKey } from "../i18n/catalog";
import { t } from "../i18n/t";
import { failureText } from "../failureText";

export type SampleProjectId =
  | "arch2d"
  | "bimStudio"
  | "pavilion3d"
  | "cncPlate"
  | "coordClash"
  | "millworkKitchen"
  | "siteGrading"
  | "mepRiser";

export interface SampleProjectDef {
  readonly id: SampleProjectId;
  readonly mode: WorkspaceModeId;
  readonly docKind: DocumentKind;
  readonly badge: string;
  readonly titleKey: StringKey;
  readonly descKey: StringKey;
}

export const SHOWCASE_SAMPLE_IDS: readonly SampleProjectId[] = [
  "bimStudio",
  "pavilion3d",
  "cncPlate",
];

export const SAMPLE_PROJECTS: readonly SampleProjectDef[] = [
  {
    id: "bimStudio",
    mode: "bim",
    docKind: "ambd",
    badge: ".ambd",
    titleKey: "start.sample.bimStudio.title",
    descKey: "start.sample.bimStudio.desc",
  },
  {
    id: "pavilion3d",
    mode: "render",
    docKind: "amdr",
    badge: "3D / PBR",
    titleKey: "start.sample.pavilion3d.title",
    descKey: "start.sample.pavilion3d.desc",
  },
  {
    id: "cncPlate",
    mode: "cam",
    docKind: "amdr",
    badge: "CAM",
    titleKey: "start.sample.cncPlate.title",
    descKey: "start.sample.cncPlate.desc",
  },
  {
    id: "coordClash",
    mode: "coordination",
    docKind: "amdr",
    badge: "BCF / 3D",
    titleKey: "start.sample.coordClash.title",
    descKey: "start.sample.coordClash.desc",
  },
  {
    id: "millworkKitchen",
    mode: "millwork",
    docKind: "amdr",
    badge: "Shop",
    titleKey: "start.sample.millworkKitchen.title",
    descKey: "start.sample.millworkKitchen.desc",
  },
  {
    id: "siteGrading",
    mode: "site",
    docKind: "amdr",
    badge: "Topo / 3D",
    titleKey: "start.sample.siteGrading.title",
    descKey: "start.sample.siteGrading.desc",
  },
  {
    id: "mepRiser",
    mode: "mep",
    docKind: "amdr",
    badge: "MEP / 3D",
    titleKey: "start.sample.mepRiser.title",
    descKey: "start.sample.mepRiser.desc",
  },
] as const;

function ensureSampleLayer(drawing: Drawing, name: string, color: string): string {
  const existing = drawing.layers().find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const layer = makeLayer(name, color);
  drawing.addLayer(layer);
  return layer.id;
}

function toPolyVerts(pts: readonly Point[]) {
  return pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
}

function populateArch2d(drawing: Drawing): void {
  const lWalls = ensureSampleLayer(drawing, "WALLS", "#cbd5e1");
  const lDoors = ensureSampleLayer(drawing, "DOORS", "#38bdf8");
  const lFurn = ensureSampleLayer(drawing, "FURN", "#a78bfa");
  const lText = ensureSampleLayer(drawing, "ANNO", "#fbbf24");

  let n = 0;
  const id = (p: string) => `smpl2d-${p}-${++n}`;

  // Outer perimeter & inner wall lines (9000 x 6000 unit plan with 200 wall thickness)
  const outer = [pt(0, 0), pt(9000, 0), pt(9000, 6000), pt(0, 6000)];
  const inner = [pt(200, 200), pt(8800, 200), pt(8800, 5800), pt(200, 5800)];
  drawing.add(makePolyline(id("outer"), toPolyVerts(outer), true, lWalls));
  drawing.add(makePolyline(id("inner"), toPolyVerts(inner), true, lWalls));

  // Center partition dividing Studio (west) and Gallery (east), leaving door gap 2500..3400
  drawing.add(makeLine(id("part"), pt(4400, 200), pt(4400, 2500), lWalls));
  drawing.add(makeLine(id("part"), pt(4540, 200), pt(4540, 2500), lWalls));
  drawing.add(makeLine(id("part"), pt(4400, 3400), pt(4400, 5800), lWalls));
  drawing.add(makeLine(id("part"), pt(4540, 3400), pt(4540, 5800), lWalls));

  // Partition door leaf & 90-degree swing arc
  drawing.add(makeLine(id("door"), pt(4540, 2500), pt(5440, 2500), lDoors));
  drawing.add(
    makeArc(
      id("swing"),
      { center: pt(4540, 2500), radius: 900, startAngle: 0, endAngle: Math.PI / 2 },
      lDoors,
    ),
  );

  // Studio drafting desk & stools
  drawing.add(
    makePolyline(
      id("desk"),
      toPolyVerts([pt(1100, 2400), pt(2900, 2400), pt(2900, 3400), pt(1100, 3400)]),
      true,
      lFurn,
    ),
  );
  drawing.add(makeCircle(id("stool"), pt(1600, 2050), 210, lFurn));
  drawing.add(makeCircle(id("stool"), pt(2400, 2050), 210, lFurn));

  // Gallery display plinth & table
  drawing.add(
    makePolyline(
      id("plinth"),
      toPolyVerts([pt(6200, 2300), pt(7400, 2300), pt(7400, 3700), pt(6200, 3700)]),
      true,
      lFurn,
    ),
  );

  // Clean 1-word labels
  drawing.add(makeText(id("lbl"), pt(1600, 4600), "Studio", 320, lText));
  drawing.add(makeText(id("lbl"), pt(6200, 4600), "Gallery", 320, lText));

  if (drawing.layouts().length === 0) {
    drawing.addLayout("Sheet 1", defaultSheetIn("millimeters"));
  }
}

function populatePavilion3d(drawing: Drawing): void {
  const lPlinth = ensureSampleLayer(drawing, "CONCRETE", "#94a3b8");
  const lSteel = ensureSampleLayer(drawing, "STEEL", "#475569");
  const lTimber = ensureSampleLayer(drawing, "INTERIOR", "#d97706");
  const lStone = ensureSampleLayer(drawing, "STONE", "#e2e8f0");
  const lGlass = ensureSampleLayer(drawing, "GLAZING", "#38bdf8");
  const lFoliage = ensureSampleLayer(drawing, "LANDSCAPE", "#4d7c0f");

  const makeCustomPbr = (
    baseName: Parameters<typeof makePresetMaterial>[0],
    id: string,
    name: string,
    col: { r: number; g: number; b: number; a: number },
    roughness: number,
    metallic = 0,
    opts?: { noTexture?: boolean; transparency?: number; emission?: { r: number; g: number; b: number; a: number } },
  ) => {
    const base = makePresetMaterial(baseName, id);
    return {
      ...base,
      name,
      diffuse: col,
      ambient: { r: col.r * 0.28, g: col.g * 0.28, b: col.b * 0.28, a: 1 },
      specular: metallic > 0.2 ? { r: 0.36, g: 0.38, b: 0.42, a: 1 } : { r: 0.14, g: 0.14, b: 0.14, a: 1 },
      reflectivity: metallic,
      ...(opts?.transparency !== undefined ? { transparency: opts.transparency } : {}),
      ...(opts?.noTexture ? { textures: [] } : {}),
      pbr: base.pbr
        ? {
            ...base.pbr,
            baseColor: col,
            metallic,
            roughness,
            opacity: opts?.transparency !== undefined ? 1 - opts.transparency : 1,
            ...(opts?.emission ? { emission: opts.emission } : {}),
          }
        : undefined,
    };
  };

  // Core architectural materials tuned so nothing blows out to white under Daylight
  const matConcrete = makeCustomPbr("Concrete", "mat-sample-concrete", "Concrete", { r: 0.72, g: 0.69, b: 0.64, a: 1 }, 0.80);
  const matPaver = makeCustomPbr("Concrete", "mat-sample-paver", "PromenadePaver", { r: 0.68, g: 0.64, b: 0.58, a: 1 }, 0.84);
  const matSteel = makeCustomPbr("BrushedSteel", "mat-sample-steel", "BrushedSteel", { r: 0.11, g: 0.12, b: 0.15, a: 1 }, 0.52, 0.34);
  const matBronze = makeCustomPbr("BrushedSteel", "mat-sample-bronze", "BronzeScreen", { r: 0.22, g: 0.16, b: 0.12, a: 1 }, 0.48, 0.42);
  const matOak = makePresetMaterial("OakWood", "mat-sample-oak");
  const matMarble = makePresetMaterial("Marble", "mat-sample-marble");
  const matGlass = makePresetMaterial("Glass", "mat-sample-glass");

  const waterBase = makePresetMaterial("Glass", "mat-sample-water");
  const waterColor = { r: 0.04, g: 0.24, b: 0.34, a: 1 };
  const matWater = {
    ...waterBase,
    name: "CanalWater",
    diffuse: waterColor,
    ambient: { r: 0.02, g: 0.07, b: 0.1, a: 1 },
    shine: 242,
    transparency: 0.2,
    pbr: waterBase.pbr
      ? { ...waterBase.pbr, baseColor: waterColor, roughness: 0.06, opacity: 0.8 }
      : undefined,
  };

  const matSlate = makeCustomPbr("Concrete", "mat-sample-slate", "BasinSlate", { r: 0.14, g: 0.18, b: 0.22, a: 1 }, 0.76, 0, { noTexture: true });
  const matGround = makeCustomPbr("Concrete", "mat-sample-ground", "SiteStone", { r: 0.46, g: 0.41, b: 0.34, a: 1 }, 0.94, 0, { noTexture: true });
  const matSoil = makeCustomPbr("Concrete", "mat-sample-soil", "PlanterSoil", { r: 0.22, g: 0.18, b: 0.14, a: 1 }, 0.96, 0, { noTexture: true });
  const matBark = makeCustomPbr("OakWood", "mat-sample-bark", "BarkWood", { r: 0.26, g: 0.2, b: 0.14, a: 1 }, 0.92, 0, { noTexture: true });
  const matCanopyOlive = makeCustomPbr("Concrete", "mat-sample-olive", "CanopyOlive", { r: 0.23, g: 0.33, b: 0.17, a: 1 }, 0.88, 0, { noTexture: true });
  const matCanopySage = makeCustomPbr("Concrete", "mat-sample-sage", "CanopySage", { r: 0.33, g: 0.42, b: 0.25, a: 1 }, 0.9, 0, { noTexture: true });
  const matLamp = makeCustomPbr(
    "Glass",
    "mat-sample-lamp",
    "LampGlow",
    { r: 0.98, g: 0.86, b: 0.62, a: 1 },
    0.25,
    0,
    { noTexture: true, emission: { r: 0.65, g: 0.52, b: 0.3, a: 1 } },
  );

  for (const m of [
    matConcrete,
    matPaver,
    matSteel,
    matBronze,
    matOak,
    matMarble,
    matGlass,
    matWater,
    matSlate,
    matGround,
    matSoil,
    matBark,
    matCanopyOlive,
    matCanopySage,
    matLamp,
  ]) {
    drawing.setMaterial(m);
  }

  const boxSolid = (
    id: string,
    layerId: string,
    material: string,
    at: { x: number; y: number },
    elevation: number,
    length: number,
    width: number,
    height: number,
    transparency?: number,
    rotation = 0,
  ): SolidEntity => ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    material,
    ...(transparency !== undefined ? { transparency } : {}),
    at,
    elevation,
    rotation,
    primitive: { kind: "box", length, width, height },
  });

  const coneSolid = (
    id: string,
    layerId: string,
    material: string,
    at: { x: number; y: number },
    elevation: number,
    radius: number,
    topRadius: number,
    height: number,
  ): SolidEntity => ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    material,
    at,
    elevation,
    rotation: 0,
    primitive: { kind: "cone", radius, topRadius, height },
  });

  const sphereSolid = (
    id: string,
    layerId: string,
    material: string,
    at: { x: number; y: number },
    elevation: number,
    radius: number,
  ): SolidEntity => ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    material,
    at,
    elevation,
    rotation: 0,
    primitive: { kind: "sphere", radius },
  });

  const slopedXSolid = (
    id: string,
    layerId: string,
    material: string,
    xStart: number,
    yCenter: number,
    width: number,
    going: number,
    rise: number,
    startTopZ: number,
    thickness: number,
  ): SolidEntity => {
    const rake = Math.atan2(rise, going);
    const slopeLen = Math.hypot(going, rise);
    const half = width / 2;
    const baseZ = startTopZ - thickness * Math.cos(rake);
    return {
      id,
      type: "solid",
      layerId,
      ...DEFAULT_APPEARANCE,
      material,
      at: { x: xStart + thickness * Math.sin(rake), y: yCenter },
      elevation: baseZ,
      rotation: 0,
      tilt: tiltAbout({ x: 0, y: 1, z: 0 }, -rake),
      primitive: {
        kind: "extrusion",
        profileId: `prof:${id}`,
        loop: [
          { x: 0, y: -half },
          { x: slopeLen, y: -half },
          { x: slopeLen, y: half },
          { x: 0, y: half },
          { x: 0, y: -half },
        ],
        height: thickness,
      },
    };
  };

  const addTree = (prefix: string, x: number, y: number, baseZ: number, scale = 1, alt = false) => {
    const s = scale;
    // Tapered architectural trunk + split upper limbs
    drawing.add(coneSolid(`${prefix}-tr0`, lFoliage, matBark.id, { x, y }, baseZ, 260 * s, 140 * s, 2700 * s));
    drawing.add(coneSolid(`${prefix}-tr1`, lFoliage, matBark.id, { x: x + 220 * s, y: y - 120 * s }, baseZ + 1700 * s, 120 * s, 70 * s, 1300 * s));
    drawing.add(coneSolid(`${prefix}-tr2`, lFoliage, matBark.id, { x: x - 200 * s, y: y + 140 * s }, baseZ + 1650 * s, 115 * s, 65 * s, 1250 * s));
    // Layered organic desert palo-verde / olive crown cluster
    const matA = alt ? matCanopySage.id : matCanopyOlive.id;
    const matB = alt ? matCanopyOlive.id : matCanopySage.id;
    drawing.add(sphereSolid(`${prefix}-c0`, lFoliage, matA, { x, y }, baseZ + 3800 * s, 1550 * s));
    drawing.add(sphereSolid(`${prefix}-c1`, lFoliage, matB, { x: x + 980 * s, y: y - 420 * s }, baseZ + 3450 * s, 1150 * s));
    drawing.add(sphereSolid(`${prefix}-c2`, lFoliage, matA, { x: x - 920 * s, y: y + 480 * s }, baseZ + 3500 * s, 1120 * s));
    drawing.add(sphereSolid(`${prefix}-c3`, lFoliage, matB, { x: x + 240 * s, y: y + 880 * s }, baseZ + 3350 * s, 1020 * s));
    drawing.add(sphereSolid(`${prefix}-c4`, lFoliage, matA, { x: x - 260 * s, y: y - 820 * s }, baseZ + 3300 * s, 980 * s));
  };

  const addShrub = (prefix: string, x: number, y: number, baseZ: number, r = 520, alt = false) => {
    const matA = alt ? matCanopySage.id : matCanopyOlive.id;
    const matB = alt ? matCanopyOlive.id : matCanopySage.id;
    drawing.add(sphereSolid(`${prefix}-s0`, lFoliage, matA, { x, y }, baseZ + r * 0.55, r));
    drawing.add(sphereSolid(`${prefix}-s1`, lFoliage, matB, { x: x + r * 0.65, y: y - r * 0.25 }, baseZ + r * 0.42, r * 0.72));
  };

  const addPlanterBox = (prefix: string, cx: number, cy: number, length: number, width: number, baseZ = 0, wallH = 420) => {
    const tWall = 200;
    drawing.add(boxSolid(`${prefix}-n`, lPlinth, matConcrete.id, { x: cx, y: cy + width / 2 - tWall / 2 }, baseZ, length, tWall, wallH));
    drawing.add(boxSolid(`${prefix}-s`, lPlinth, matConcrete.id, { x: cx, y: cy - width / 2 + tWall / 2 }, baseZ, length, tWall, wallH));
    drawing.add(boxSolid(`${prefix}-e`, lPlinth, matConcrete.id, { x: cx + length / 2 - tWall / 2, y: cy }, baseZ, tWall, width - tWall * 2, wallH));
    drawing.add(boxSolid(`${prefix}-w`, lPlinth, matConcrete.id, { x: cx - length / 2 + tWall / 2, y: cy }, baseZ, tWall, width - tWall * 2, wallH));
    drawing.add(boxSolid(`${prefix}-soil`, lFoliage, matSoil.id, { x: cx, y: cy }, baseZ, length - tWall * 2, width - tWall * 2, wallH - 90));
  };

  // 1. Decomposed Granite Site Ground, Canal Channel & Stepped Embankments
  drawing.add(boxSolid("cbl-site-ground", lStone, matGround.id, { x: 18500, y: 12000 }, -180, 92000, 68000, 200));
  drawing.add(boxSolid("cbl-canal-bed", lPlinth, matSlate.id, { x: 18500, y: -1400 }, -200, 92000, 8000, 260));
  drawing.add(boxSolid("cbl-canal-water", lGlass, matWater.id, { x: 18500, y: -1400 }, 70, 92000, 8000, 170, 0.2));
  drawing.add(boxSolid("cbl-canal-wall-n", lPlinth, matConcrete.id, { x: 18500, y: 2900 }, -200, 92000, 600, 560));
  drawing.add(boxSolid("cbl-canal-wall-s", lPlinth, matConcrete.id, { x: 18500, y: -5700 }, -200, 92000, 600, 560));
  drawing.add(boxSolid("cbl-south-bank-walk", lPlinth, matPaver.id, { x: 18500, y: -7900 }, 0, 92000, 3800, 220));

  // Modular Waterfront Promenade Paving, Contrasting Joint Bands & Canal Steel Guardrail
  drawing.add(boxSolid("cbl-promenade", lPlinth, matPaver.id, { x: 18500, y: 5700 }, 0, 68000, 5000, 240));
  for (let i = -2; i <= 10; i++) {
    drawing.add(boxSolid(`cbl-paver-joint-${i}`, lStone, matSlate.id, { x: i * 4500, y: 5700 }, 240, 120, 4960, 12));
  }
  drawing.add(boxSolid("cbl-canal-rail-top", lSteel, matSteel.id, { x: 18500, y: 3050 }, 1120, 64000, 55, 55));
  drawing.add(boxSolid("cbl-canal-rail-mid", lSteel, matSteel.id, { x: 18500, y: 3050 }, 740, 64000, 45, 45));
  for (let x = -12000; x <= 48000; x += 3000) {
    drawing.add(boxSolid(`cbl-canal-post-${x}`, lSteel, matSteel.id, { x, y: 3050 }, 360, 55, 55, 760));
  }

  // Promenade Concrete + Oak Benches & Illuminated Path Bollards
  for (let i = 0; i < 3; i++) {
    const bx = 4200 + i * 11200;
    drawing.add(boxSolid(`cbl-prom-bench-base-${i}`, lPlinth, matConcrete.id, { x: bx, y: 4200 }, 240, 2800, 580, 380));
    drawing.add(boxSolid(`cbl-prom-bench-top-${i}`, lTimber, matOak.id, { x: bx, y: 4200 }, 620, 2900, 640, 75));
  }
  for (let i = 0; i < 7; i++) {
    const lx = 1500 + i * 5800;
    drawing.add(boxSolid(`cbl-bollard-${i}`, lSteel, matSteel.id, { x: lx, y: 7400 }, 240, 130, 130, 820));
    drawing.add(boxSolid(`cbl-bollard-lamp-${i}`, lGlass, matLamp.id, { x: lx, y: 7400 }, 1060, 115, 115, 110));
  }

  // 2. Elevated Linear Reading Deck & Undercroft Concrete Plinth (X: 0..36000, Y: 13200..26800)
  drawing.add(boxSolid("cbl-plinth-base", lPlinth, matConcrete.id, { x: 18000, y: 20000 }, 0, 36400, 12800, 1200));
  drawing.add(boxSolid("cbl-reading-deck", lPlinth, matConcrete.id, { x: 18000, y: 20000 }, 1200, 37200, 13600, 350));

  // 3. 9 Structural Dark-Steel Portal Frames & Exposed Overhead Roof Girders
  for (let i = 0; i <= 8; i++) {
    const fx = i * 4500;
    drawing.add(boxSolid(`cbl-col-s-${i}`, lSteel, matSteel.id, { x: fx, y: 13500 }, 200, 240, 240, 8200));
    drawing.add(boxSolid(`cbl-col-n-${i}`, lSteel, matSteel.id, { x: fx, y: 26500 }, 200, 240, 240, 8200));
    drawing.add(boxSolid(`cbl-girder-ns-${i}`, lSteel, matSteel.id, { x: fx, y: 20000 }, 8350, 220, 14600, 600));
  }

  // Flat Cantilevered Concrete Roof Deck, Dark Steel Fascia & Full Overhanging Oak Slatted Soffit
  drawing.add(boxSolid("cbl-roof-main", lPlinth, matConcrete.id, { x: 18000, y: 20000 }, 8150, 37200, 14200, 270));
  drawing.add(boxSolid("cbl-fascia-s", lSteel, matSteel.id, { x: 18000, y: 12900 }, 8150, 37200, 160, 450));
  drawing.add(boxSolid("cbl-fascia-n", lSteel, matSteel.id, { x: 18000, y: 27100 }, 8150, 37200, 160, 450));
  drawing.add(boxSolid("cbl-soffit-oak", lTimber, matOak.id, { x: 18000, y: 20000 }, 7970, 36600, 13600, 180));

  // 4. 6 Precast Concrete Facade Fins + Weathered Bronze Brise-Soleil Screens
  for (let i = 0; i < 6; i++) {
    const bx = 2250 + i * 4500;
    drawing.add(boxSolid(`cbl-fin-s-${i}`, lPlinth, matConcrete.id, { x: bx, y: 13650 }, 1550, 1650, 300, 6600));
    drawing.add(boxSolid(`cbl-fin-tie-top-${i}`, lSteel, matSteel.id, { x: bx, y: 14000 }, 7850, 140, 620, 120));
    drawing.add(boxSolid(`cbl-fin-tie-mid-${i}`, lSteel, matSteel.id, { x: bx, y: 14000 }, 4800, 140, 620, 120));
    // Slender architectural bronze brise-soleil louvers flanking each concrete fin
    drawing.add(boxSolid(`cbl-bronze-scr-w-${i}`, lSteel, matBronze.id, { x: bx - 1020, y: 13780 }, 1550, 110, 260, 6420));
    drawing.add(boxSolid(`cbl-bronze-scr-e-${i}`, lSteel, matBronze.id, { x: bx + 1020, y: 13780 }, 1550, 110, 260, 6420));
  }

  // 5. Recessed Double-Height Curtain Wall Glazing & Dark Steel Mullions (Main Reading Hall X: 0..27000)
  drawing.add(boxSolid("cbl-cw-south", lGlass, matGlass.id, { x: 13500, y: 14300 }, 1550, 27000, 70, 6420, 0.54));
  drawing.add(boxSolid("cbl-cw-north", lGlass, matGlass.id, { x: 13500, y: 25700 }, 1550, 27000, 70, 6420, 0.54));
  for (let i = 0; i <= 18; i++) {
    drawing.add(boxSolid(`cbl-mull-s-${i}`, lSteel, matSteel.id, { x: i * 1500, y: 14300 }, 1550, 80, 160, 6420));
  }
  drawing.add(boxSolid("cbl-transom-s", lSteel, matSteel.id, { x: 13500, y: 14300 }, 4800, 27000, 180, 140));
  drawing.add(boxSolid("cbl-transom-n", lSteel, matSteel.id, { x: 13500, y: 25700 }, 4800, 27000, 180, 140));
  // Architectural entry portal canopy above main upper landing
  drawing.add(boxSolid("cbl-entry-canopy", lSteel, matBronze.id, { x: 18750, y: 13300 }, 4400, 3800, 1900, 140));

  // 6. West Architectural Concrete End Wall (with glazed reading slot) & East Archive Service Core
  drawing.add(boxSolid("cbl-wall-west-s", lPlinth, matConcrete.id, { x: 0, y: 16800 }, 1550, 320, 5000, 6420));
  drawing.add(boxSolid("cbl-wall-west-n", lPlinth, matConcrete.id, { x: 0, y: 23300 }, 1550, 320, 5000, 6420));
  drawing.add(boxSolid("cbl-wall-west-slot", lGlass, matGlass.id, { x: 0, y: 20050 }, 1550, 70, 1500, 6420, 0.54));

  drawing.add(boxSolid("cbl-core-e", lPlinth, matConcrete.id, { x: 36000, y: 20000 }, 1550, 340, 11400, 6420));
  drawing.add(boxSolid("cbl-core-s", lPlinth, matConcrete.id, { x: 31500, y: 14300 }, 1550, 9000, 320, 4850));
  drawing.add(boxSolid("cbl-core-n", lPlinth, matConcrete.id, { x: 31500, y: 25700 }, 1550, 9000, 320, 4850));
  drawing.add(boxSolid("cbl-core-clerestory-s", lGlass, matGlass.id, { x: 31500, y: 14300 }, 6400, 8800, 70, 1550, 0.54));
  drawing.add(boxSolid("cbl-elev-tower", lPlinth, matConcrete.id, { x: 32000, y: 21000 }, 8420, 3800, 3200, 1080));

  // 7. Interior Mezzanine Concrete Deck, Circulation Desk & Oak Reading Hall Furnishings
  drawing.add(boxSolid("cbl-mezz-slab", lPlinth, matConcrete.id, { x: 22500, y: 22800 }, 4800, 9000, 5400, 260));
  drawing.add(boxSolid("cbl-desk-circ", lStone, matMarble.id, { x: 6800, y: 18600 }, 1550, 3800, 950, 980));
  drawing.add(boxSolid("cbl-books-n", lTimber, matOak.id, { x: 13500, y: 24400 }, 1550, 18000, 650, 2200));
  for (let i = 0; i < 4; i++) {
    const tx = 10500 + i * 4200;
    drawing.add(boxSolid(`cbl-read-tbl-${i}`, lTimber, matOak.id, { x: tx, y: 18800 }, 2270, 2600, 1100, 80));
    drawing.add(boxSolid(`cbl-tbl-leg-${i}`, lSteel, matSteel.id, { x: tx, y: 18800 }, 1550, 120, 860, 720));
  }

  // 8. True Sloped Concrete Entry Ramp, Approach Pad, Sloped Cheek Walls & Steel Handrails
  drawing.add(boxSolid("cbl-ramp-foot-pad", lPlinth, matPaver.id, { x: 1600, y: 11600 }, 0, 2000, 2800, 245));
  drawing.add(boxSolid("cbl-entry-terrace", lPlinth, matConcrete.id, { x: 18750, y: 11800 }, 240, 4500, 2800, 1310));
  drawing.add(slopedXSolid("cbl-ramp-deck", lPlinth, matConcrete.id, 2500, 11600, 1800, 14000, 1310, 240, 280));
  drawing.add(slopedXSolid("cbl-ramp-wall-n", lPlinth, matConcrete.id, 2500, 12660, 320, 14000, 1310, 1240, 1240));
  drawing.add(slopedXSolid("cbl-ramp-wall-s", lPlinth, matConcrete.id, 2500, 10540, 320, 14000, 1310, 1240, 1240));
  // Sloped steel handrails & end-return piers framing the entry ramp
  drawing.add(slopedXSolid("cbl-ramp-rail-n", lSteel, matSteel.id, 2500, 12440, 55, 14000, 1310, 1160, 55));
  drawing.add(slopedXSolid("cbl-ramp-rail-s", lSteel, matSteel.id, 2500, 10760, 55, 14000, 1310, 1160, 55));
  drawing.add(boxSolid("cbl-ramp-pier-n", lPlinth, matConcrete.id, { x: 2420, y: 12660 }, 240, 320, 320, 1020));
  drawing.add(boxSolid("cbl-ramp-pier-s", lPlinth, matConcrete.id, { x: 2420, y: 10540 }, 240, 320, 320, 1020));
  for (let s = 0; s < 6; s++) {
    drawing.add(
      boxSolid(
        `cbl-entry-step-${s}`,
        lPlinth,
        matConcrete.id,
        { x: 21000 + s * 360, y: 11800 },
        240,
        360,
        2400,
        1310 - s * 185,
      ),
    );
  }

  // 9. Open-Air SE Architectural Concrete Courtyard & Rectilinear Reflecting Basin
  drawing.add(boxSolid("cbl-court-terrace", lPlinth, matPaver.id, { x: 30000, y: 9400 }, 0, 13200, 7600, 240));
  drawing.add(boxSolid("cbl-court-wall-e", lPlinth, matConcrete.id, { x: 36400, y: 9400 }, 240, 340, 7600, 2600));
  drawing.add(boxSolid("cbl-court-wall-s", lPlinth, matConcrete.id, { x: 30400, y: 5750 }, 240, 12000, 340, 2600));
  drawing.add(boxSolid("cbl-court-wall-w", lPlinth, matConcrete.id, { x: 23550, y: 7400 }, 240, 340, 3600, 2600));
  drawing.add(boxSolid("cbl-pool-bed", lPlinth, matSlate.id, { x: 20400, y: 8000 }, 0, 4800, 3600, 80));
  drawing.add(boxSolid("cbl-pool-water", lGlass, matWater.id, { x: 20400, y: 8000 }, 90, 4600, 3400, 130, 0.18));
  drawing.add(boxSolid("cbl-pool-coping-s", lPlinth, matConcrete.id, { x: 20400, y: 6150 }, 0, 5100, 240, 280));
  drawing.add(boxSolid("cbl-pool-coping-w", lPlinth, matConcrete.id, { x: 17950, y: 8000 }, 0, 240, 3900, 280));
  drawing.add(boxSolid("cbl-court-bench-1", lStone, matMarble.id, { x: 29400, y: 8200 }, 240, 3400, 750, 480));
  drawing.add(boxSolid("cbl-court-bench-2", lStone, matMarble.id, { x: 29400, y: 10800 }, 240, 3400, 750, 480));

  // 10. Architectural Planter Beds, Waterfront Bosque Trees & Desert Shrub Planting
  addPlanterBox("cbl-pl-west", -3800, 10600, 6200, 3800, 0, 440);
  addPlanterBox("cbl-pl-ramp", 9200, 9150, 12600, 1700, 0, 400);
  addPlanterBox("cbl-pl-court", 34200, 9400, 3200, 5800, 240, 380);
  addPlanterBox("cbl-pl-east", 39800, 19200, 4800, 13200, 0, 420);

  // Foreground promenade & West plaza specimen trees framing the building
  addTree("cbl-tree-w1", -4400, 10600, 320, 1.12, false);
  addTree("cbl-tree-w2", -2600, 15800, 20, 1.24, true);
  addTree("cbl-tree-w3", -3400, 23800, 20, 1.18, false);
  addTree("cbl-tree-pr1", 5600, 9150, 300, 0.96, true);
  addTree("cbl-tree-pr2", 12800, 9150, 300, 0.92, false);
  // Courtyard specimen olive tree rising gracefully over the SE concrete wall
  addTree("cbl-tree-ct1", 34200, 9600, 520, 1.16, true);
  // East terrace & North background grove + far canal bank trees for depth
  addTree("cbl-tree-e1", 39800, 15600, 320, 1.22, false);
  addTree("cbl-tree-e2", 40200, 23400, 320, 1.15, true);
  addTree("cbl-tree-n1", 8600, 30400, 20, 1.32, true);
  addTree("cbl-tree-n2", 22400, 30800, 20, 1.28, false);
  addTree("cbl-tree-sb1", -2200, -8400, 220, 1.16, false);
  addTree("cbl-tree-sb2", 33500, -8400, 220, 1.22, true);

  // Sculpted desert shrubs & low groundcover clusters inside the planters
  const rampShrubXs = [3600, 7400, 9600, 11400, 14600];
  rampShrubXs.forEach((sx, i) => addShrub(`cbl-sh-r-${i}`, sx, 9150, 300, 540, i % 2 === 1));
  addShrub("cbl-sh-w-0", -2200, 10200, 320, 620, true);
  addShrub("cbl-sh-w-1", -5600, 11200, 320, 560, false);
  addShrub("cbl-sh-ct-0", 34200, 7400, 520, 580, false);
  addShrub("cbl-sh-ct-1", 34200, 11600, 520, 540, true);
  addShrub("cbl-sh-e-0", 39800, 19400, 320, 620, true);

  // Camera bookmarks framed along the South Canal waterfront promenade
  saveCameraBookmark(drawing.id, {
    name: "Hero",
    orbit: {
      azimuth: -2.22,
      elevation: 0.17,
      roll: 0,
      halfHeight: 11800,
      target: { x: 18400, y: 12200, z: 3400 },
    },
    projection: "perspective",
    fov: 36,
  });
  saveCameraBookmark(drawing.id, {
    name: "Courtyard",
    orbit: {
      azimuth: -0.95,
      elevation: 0.22,
      roll: 0,
      halfHeight: 12800,
      target: { x: 24500, y: 13000, z: 3400 },
    },
    projection: "perspective",
    fov: 40,
  });
  saveCameraBookmark(drawing.id, {
    name: "Aerial",
    orbit: {
      azimuth: -1.92,
      elevation: 0.54,
      roll: 0,
      halfHeight: 19200,
      target: { x: 18500, y: 14500, z: 3000 },
    },
    projection: "perspective",
    fov: 36,
  });
}

function populateCncPlate(drawing: Drawing): void {
  const lContour = ensureSampleLayer(drawing, "CONTOUR", "#22d3ee");
  const lPockets = ensureSampleLayer(drawing, "POCKETS", "#a78bfa");
  const lHoles = ensureSampleLayer(drawing, "HOLES", "#fb923c");

  // 240 x 160 mm outer plate contour
  drawing.add(
    makePolyline(
      "cnc-outer",
      toPolyVerts([pt(0, 0), pt(240, 0), pt(240, 160), pt(0, 160)]),
      true,
      lContour,
    ),
  );

  // Inner pocket cutout (80..160 x 45..115)
  drawing.add(
    makePolyline(
      "cnc-pocket",
      toPolyVerts([pt(70, 45), pt(170, 45), pt(170, 115), pt(70, 115)]),
      true,
      lPockets,
    ),
  );

  // 4 mounting holes + center boss bore
  const holes: [number, number, number][] = [
    [18, 18, 4.5],
    [222, 18, 4.5],
    [222, 142, 4.5],
    [18, 142, 4.5],
    [120, 80, 16],
  ];
  holes.forEach(([x, y, r], i) => {
    drawing.add(makeCircle(`cnc-h${i + 1}`, pt(x, y), r, lHoles));
  });

  setCamSetup(drawing, {
    stock: { enabled: true, width: 240, height: 160, thickness: 12, origin: "bottomLeft" },
    material: "plywood",
    activeToolId: "em-6mm",
    operations: [
      { id: "op-1", kind: "drill", name: "Drill", enabled: true, cutDepth: 12, stepoverPct: 100, tabsCount: 0, toolId: "em-3mm" },
      { id: "op-2", kind: "pocket", name: "Pocket", enabled: true, cutDepth: 6, stepoverPct: 40, tabsCount: 0, toolId: "em-6mm" },
      { id: "op-3", kind: "profile", name: "Profile", enabled: true, cutDepth: 12, stepoverPct: 45, tabsCount: 4, toolId: "em-6mm" },
    ],
  });
}

function makeSampleSolidBox(
  id: string,
  layerId: string,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  color?: string,
): SolidEntity {
  const s: SolidEntity = {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    ...(color ? { color } : {}),
    at: { x, y },
    rotation: 0,
    ...(z !== 0 ? { elevation: z } : {}),
    primitive: {
      kind: "extrusion",
      profileId: id,
      loop: [
        { x: 0, y: 0 },
        { x: dx, y: 0 },
        { x: dx, y: dy },
        { x: 0, y: dy },
      ],
      height: dz,
    },
  };
  return s;
}

function populateCoordClash(drawing: Drawing): void {
  const lCols = ensureSampleLayer(drawing, "S-COLS", "#60a5fa");
  const lBeam = ensureSampleLayer(drawing, "S-BEAM", "#93c5fd");
  const lDuct = ensureSampleLayer(drawing, "M-DUCT", "#38bdf8");
  const lPipe = ensureSampleLayer(drawing, "M-PIPE", "#22c55e");
  const lWall = ensureSampleLayer(drawing, "A-WALL", "#cbd5e1");
  const lCoord = ensureSampleLayer(drawing, "COORD", "#ef4444");

  // 4 structural bay columns (6000 × 4500 mm)
  const colPts: [number, number][] = [
    [0, 0],
    [6000, 0],
    [0, 4500],
    [6000, 4500],
  ];
  colPts.forEach(([x, y], i) => {
    drawing.add(makeSampleSolidBox(`cc-col-${i + 1}`, lCols, x - 200, y - 200, 0, 400, 400, 3400));
  });
  // 2 overhead steel girders
  drawing.add(makeSampleSolidBox("cc-beam-1", lBeam, 0, -150, 2750, 6000, 300, 450));
  drawing.add(makeSampleSolidBox("cc-beam-2", lBeam, 0, 4350, 2750, 6000, 300, 450));
  // Architectural partition wall
  drawing.add(makeSampleSolidBox("cc-wall-1", lWall, 2900, 0, 0, 200, 4500, 3000));
  // Clashing HVAC duct & domestic water pipe
  drawing.add(makeSampleSolidBox("cc-duct-1", lDuct, -400, 1200, 2650, 6800, 500, 320));
  drawing.add(makeSampleSolidBox("cc-pipe-1", lPipe, 1800, -400, 2850, 120, 5300, 120));
  drawing.add(makeSampleSolidBox("cc-duct-2", lDuct, 5600, -300, 2500, 450, 5100, 350));

  const clashes = runCoordinationClashCheck(drawing, { clearanceMm: 50 });
  updateCoordinationStudioState(drawing, { clearanceRaw: "50", clashes });
  for (const m of buildClashMarkerEntities(clashes, lCoord, 280)) {
    drawing.add(m);
  }
}

function populateMillworkKitchen(drawing: Drawing): void {
  const lCab = ensureSampleLayer(drawing, "CABINET-3D", "#d97706");
  const lElev = ensureSampleLayer(drawing, "SHOP-ELEV", "#38bdf8");

  const base900 = CABINET_PRESETS.find((p) => p.id === "base-900") ?? CABINET_PRESETS[0]!;
  const drawer600 = CABINET_PRESETS.find((p) => p.id === "drawer-base-600") ?? CABINET_PRESETS[0]!;
  const upper750 = CABINET_PRESETS.find((p) => p.id === "wall-750") ?? CABINET_PRESETS[0]!;
  const vanity900 = CABINET_PRESETS.find((p) => p.id === "vanity-900") ?? CABINET_PRESETS[0]!;

  for (const s of buildCabinet3DEntities(base900, lCab, { x: 0, y: 0 })) {
    drawing.add(s);
  }
  for (const s of buildCabinet3DEntities(drawer600, lCab, { x: 920, y: 0 })) {
    drawing.add(s);
  }
  for (const s of buildCabinet3DEntities(upper750, lCab, { x: 0, y: 280 })) {
    drawing.add({ ...s, elevation: (s.elevation ?? 0) + 1400 });
  }
  for (const e of buildCabinetElevationEntities(vanity900, lElev, { x: 0, y: -1800 })) {
    drawing.add(e);
  }
  updateMillworkStudioState(drawing, {
    presetId: base900.id,
    widthRaw: String(base900.width),
    depthRaw: String(base900.depth),
    heightRaw: String(base900.height),
    shelvesRaw: String(base900.shelfCount),
    doorsRaw: String(base900.doorCount),
    drawersRaw: String(base900.drawerCount ?? 0),
  });
}

function populateSiteGrading(drawing: Drawing): void {
  const lTopo = ensureSampleLayer(drawing, "SITE-TOPO", "#22c55e");
  const lPad = ensureSampleLayer(drawing, "SITE-PAD", "#eab308");
  const lSetback = ensureSampleLayer(drawing, "SITE-SETBACK", "#f97316");

  const grid = buildTopoGrid(SAMPLE_TOPO_POINTS, 20);
  const contours = extractContours(grid, 0.5, 5);
  for (const e of buildTopoEntities(contours, lTopo)) {
    drawing.add(e);
  }
  drawing.add(buildTopoSurfaceEntity(grid, lTopo));

  const pad = {
    minX: 7500,
    minY: 5000,
    maxX: 22500,
    maxY: 15000,
    elevation: 101.8,
  };
  const cf = computeCutFill(grid, pad);
  for (const e of buildGradingPadEntities(pad, cf, lPad)) {
    drawing.add(e);
  }
  for (const e of buildSetbackEntities(
    { minX: grid.minX, minY: grid.minY, maxX: grid.maxX, maxY: grid.maxY },
    { front: 4000, back: 2500, left: 2000, right: 2000 },
    lSetback,
  )) {
    drawing.add(e);
  }
  updateSiteStudioState(drawing, {
    padElevRaw: "101.8",
    sbFront: "4000",
    sbBack: "2500",
    sbLeft: "2000",
    sbRight: "2000",
    showSlopeHeatmap: true,
  });
}

function populateMepRiser(drawing: Drawing): void {
  const lBeam = ensureSampleLayer(drawing, "S-BEAM", "#94a3b8");
  const lHvac = ensureSampleLayer(drawing, "M-HVAC", "#38bdf8");
  const lDom = ensureSampleLayer(drawing, "P-DOM", "#3b82f6");
  const lSan = ensureSampleLayer(drawing, "P-SAN", "#22c55e");

  drawing.add(makeSampleSolidBox("mep-bm-1", lBeam, 2200, -400, 2950, 350, 5800, 400));
  drawing.add(makeSampleSolidBox("mep-bm-2", lBeam, 5200, -400, 2950, 350, 5800, 400));

  const runs: { layer: string; run: MepRun }[] = [
    {
      layer: lHvac,
      run: {
        id: "sa-main",
        name: "Supply-Main",
        system: "supplyAir",
        profile: "rect",
        sizeMm: 400,
        heightMm: 250,
        flowLps: 420,
        points: [
          { x: 0, y: 800, z: 2650 },
          { x: 4200, y: 800, z: 2650 },
          { x: 4200, y: 3800, z: 2650 },
          { x: 6400, y: 3800, z: 2650 },
        ],
      },
    },
    {
      layer: lDom,
      run: {
        id: "cw-branch",
        name: "CW-Branch",
        system: "coldWater",
        profile: "round",
        sizeMm: 80,
        flowLps: 3.5,
        points: [
          { x: 0, y: 2000, z: 2750 },
          { x: 3400, y: 2000, z: 2750 },
          { x: 3400, y: 4600, z: 2750 },
        ],
      },
    },
    {
      layer: lSan,
      run: {
        id: "san-drain",
        name: "SAN-1",
        system: "sanitary",
        profile: "round",
        sizeMm: 100,
        slopePct: 2,
        points: [
          { x: 400, y: 3200, z: 2400 },
          { x: 6000, y: 3200, z: 2288 },
        ],
      },
    },
  ];
  for (const { layer, run } of runs) {
    for (const e of buildMepRunEntities(run, layer)) {
      drawing.add(e);
    }
  }
  const runList = runs.map((r) => r.run);
  updateMepStudioState(drawing, {
    system: "supplyAir",
    sizeRaw: "400",
    elevRaw: "2650",
    flowRaw: "420",
    runs: runList,
    clashes: checkMepStructuralClearances(drawing, runList),
  });
}

/** Populate an existing empty `Drawing` with one of the non-BIM built-in samples. */
export function populateSampleDrawing(
  drawing: Drawing,
  kind: Exclude<SampleProjectId, "bimStudio">,
): void {
  if (kind === "arch2d") {
    populateArch2d(drawing);
  } else if (kind === "pavilion3d") {
    populatePavilion3d(drawing);
  } else if (kind === "cncPlate") {
    populateCncPlate(drawing);
  } else if (kind === "coordClash") {
    populateCoordClash(drawing);
  } else if (kind === "millworkKitchen") {
    populateMillworkKitchen(drawing);
  } else if (kind === "siteGrading") {
    populateSiteGrading(drawing);
  } else {
    populateMepRiser(drawing);
  }
  drawing.markSaved();
}

/** Compute padded 2D model-space extents for clean initial viewport framing. */
function paddedModelBounds(drawing: Drawing): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of drawing.modelSpace().all()) {
    const b = entityBounds(e);
    if (!b) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) return null;
  const span = Math.max(maxX - minX, maxY - minY, 100);
  const pad = span * 0.08;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/**
 * Open a built-in sample project in a new document tab and switch to its workspace mode.
 * Lazily imports `../bim/loader` only for `bimStudio` so 2D CAD startup pays zero BIM weight.
 */
export async function openSampleProject(
  id: SampleProjectId,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sample = SAMPLE_PROJECTS.find((s) => s.id === id);
  if (!sample) return { ok: false, error: id };

  const doc = newDocument();
  if (!doc) return { ok: false, error: t("file.refuse.openNeedsWindow") };

  try {
    setUnitsOf(doc.drawing, {
      ...unitsOf(doc.drawing),
      baseUnit: "millimeters",
      lengthType: "decimal",
    });
    if (sample.id === "bimStudio") {
      const { initSampleBimDocument } = await import("../bim/loader");
      await initSampleBimDocument(doc.drawing);
      useSettingsStore.getState().setDrafting({
        visualStyle: "shadedEdges",
        lightingPreset: "showroom",
      });
      applyLightingPreset("showroom");
      updateLightingState({
        shadowsEnabled: true,
        groundPlane: true,
        environmentBackground: false,
      });
      setDocumentMode(doc.drawing, "bim");
    } else {
      populateSampleDrawing(doc.drawing, sample.id);
      if (sample.id === "pavilion3d") {
        useSettingsStore.getState().setDrafting({
          visualStyle: "shaded",
          lightingPreset: "daylight",
        });
        applyLightingPreset("daylight");
        updateLightingState({
          shadowsEnabled: true,
          groundPlane: false,
          environmentBackground: true,
          projection: "perspective",
          fov: 36,
          sunAzimuth: 138,
          sunElevation: 32,
          exposure: 0.92,
          iblIntensity: 0.85,
        });
      }
      setDocumentMode(doc.drawing, sample.mode);
    }
    if (typeof window !== "undefined" && sample.id !== "pavilion3d") {
      const frame = () => {
        const b = paddedModelBounds(doc.drawing);
        if (b) bus.emit("view:zoomWindow", b);
      };
      frame();
      window.setTimeout(frame, 80);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: failureText(err) };
  }
}
