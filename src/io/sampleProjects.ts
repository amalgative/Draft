import type { Drawing } from "../engine/scene/drawing";
import { makeLayer } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type SolidEntity,
} from "../engine/scene/entity";
import { pt, type Point } from "../engine/geometry/vec";
import { defaultSheetIn } from "../engine/scene/layout";
import { makePresetMaterial } from "../engine/render3d/pbrMaterials";
import { saveCameraBookmark } from "../engine/render3d/cameraBookmarks";
import { applyLightingPreset, updateLightingState } from "../engine/render3d/lightingRig";
import type { DocumentKind, WorkspaceModeId } from "../engine/workspaceModes";
import { newDocument, setDocumentMode, setUnitsOf, unitsOf } from "../state/documents";
import { setCamSetup } from "../state/camSetupStore";
import { useSettingsStore } from "../state/settingsStore";
import type { StringKey } from "../i18n/catalog";
import { t } from "../i18n/t";
import { failureText } from "../failureText";

export type SampleProjectId = "arch2d" | "bimStudio" | "pavilion3d" | "cncPlate";

export interface SampleProjectDef {
  readonly id: SampleProjectId;
  readonly mode: WorkspaceModeId;
  readonly docKind: DocumentKind;
  readonly badge: string;
  readonly titleKey: StringKey;
  readonly descKey: StringKey;
}

export const SAMPLE_PROJECTS: readonly SampleProjectDef[] = [
  {
    id: "arch2d",
    mode: "drafting",
    docKind: "amdr",
    badge: ".amdr",
    titleKey: "start.sample.arch2d.title",
    descKey: "start.sample.arch2d.desc",
  },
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
  const lSteel = ensureSampleLayer(drawing, "STEEL", "#cbd5e1");
  const lTimber = ensureSampleLayer(drawing, "INTERIOR", "#d97706");
  const lStone = ensureSampleLayer(drawing, "STONE", "#e2e8f0");
  const lGlass = ensureSampleLayer(drawing, "GLAZING", "#38bdf8");

  const matConcrete = makePresetMaterial("Concrete", "mat-sample-concrete");
  const matSteel = makePresetMaterial("BrushedSteel", "mat-sample-steel");
  const matOak = makePresetMaterial("OakWood", "mat-sample-oak");
  const matMarble = makePresetMaterial("Marble", "mat-sample-marble");
  const matGlass = makePresetMaterial("Glass", "mat-sample-glass");
  const waterBase = makePresetMaterial("Glass", "mat-sample-water");
  const waterColor = { r: 0.06, g: 0.31, b: 0.44, a: 1 };
  const matWater = {
    ...waterBase,
    name: "CanalWater",
    diffuse: waterColor,
    ambient: { r: 0.02, g: 0.08, b: 0.12, a: 1 },
    shine: 242,
    transparency: 0.16,
    pbr: waterBase.pbr
      ? { ...waterBase.pbr, baseColor: waterColor, roughness: 0.05, opacity: 0.84 }
      : undefined,
  };
  const slateBase = makePresetMaterial("Concrete", "mat-sample-slate");
  const slateColor = { r: 0.15, g: 0.2, b: 0.25, a: 1 };
  const matSlate = {
    ...slateBase,
    name: "BasinSlate",
    diffuse: slateColor,
    ambient: { r: 0.05, g: 0.06, b: 0.08, a: 1 },
    textures: [],
    pbr: slateBase.pbr ? { ...slateBase.pbr, baseColor: slateColor, roughness: 0.72 } : undefined,
  };
  drawing.setMaterial(matConcrete);
  drawing.setMaterial(matSteel);
  drawing.setMaterial(matOak);
  drawing.setMaterial(matMarble);
  drawing.setMaterial(matGlass);
  drawing.setMaterial(matWater);
  drawing.setMaterial(matSlate);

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

  // 1. L-shaped Concrete Site Plinth & Plaza (Main N Bar + SE Gallery Pavilion Court)
  drawing.add(boxSolid("cbl-plinth-n", lPlinth, matConcrete.id, { x: 18800, y: 21800 }, 0, 41200, 14400, 360));
  drawing.add(boxSolid("cbl-plinth-s", lPlinth, matConcrete.id, { x: 30500, y: 8800 }, 0, 16600, 13000, 360));

  // 2. 45-degree Diagonal Waterfront Canal & Angled Inlet Flanking the South Plaza
  const canalRot = -Math.PI / 4;
  drawing.add(boxSolid("cbl-canal-bed", lPlinth, matSlate.id, { x: 8600, y: 4200 }, 0, 34000, 6200, 100, undefined, canalRot));
  drawing.add(boxSolid("cbl-canal-water", lGlass, matWater.id, { x: 8600, y: 4200 }, 105, 34000, 6000, 95, 0.16, canalRot));
  drawing.add(boxSolid("cbl-canal-curb-ne", lPlinth, matConcrete.id, { x: 10940, y: 6540 }, 0, 34000, 460, 360, undefined, canalRot));
  drawing.add(boxSolid("cbl-canal-curb-sw", lPlinth, matConcrete.id, { x: 6260, y: 1860 }, 0, 34000, 460, 360, undefined, canalRot));

  drawing.add(boxSolid("cbl-inlet-bed", lPlinth, matSlate.id, { x: 19400, y: 7400 }, 0, 9800, 3800, 100, undefined, canalRot));
  drawing.add(boxSolid("cbl-inlet-water", lGlass, matWater.id, { x: 19400, y: 7400 }, 105, 9600, 3600, 95, 0.16, canalRot));
  drawing.add(boxSolid("cbl-inlet-curb-e", lPlinth, matConcrete.id, { x: 20850, y: 8850 }, 0, 9800, 380, 360, undefined, canalRot));

  // 3. Main North Bar (X: 0..38000, Y: 16000..27600) — Signature Floating Concrete Facade Baffles & Exposed Overhead Steel Girders
  const bayXs = [2800, 7800, 12800, 17800, 22800, 27800];
  bayXs.forEach((bx, i) => {
    // Floating parallel precast concrete facade baffles along South & North colonnades
    drawing.add(boxSolid(`cbl-baffle-s-${i}`, lPlinth, matConcrete.id, { x: bx, y: 16000 }, 2200, 2300, 320, 6160));
    drawing.add(boxSolid(`cbl-baffle-n-${i}`, lPlinth, matConcrete.id, { x: bx, y: 27400 }, 2200, 2300, 320, 6160));
  });

  // Structural Steel Portal Columns & Exposed Overhead N-S Roof Girders spanning the Main Bar
  const frameXs = [300, 5300, 10300, 15300, 20300, 25300, 30300];
  frameXs.forEach((fx, i) => {
    drawing.add(boxSolid(`cbl-col-s-${i}`, lSteel, matSteel.id, { x: fx, y: 15550 }, 360, 220, 220, 8860));
    drawing.add(boxSolid(`cbl-col-n-${i}`, lSteel, matSteel.id, { x: fx, y: 27850 }, 360, 220, 220, 8860));
    drawing.add(boxSolid(`cbl-girder-ns-${i}`, lSteel, matSteel.id, { x: fx, y: 21700 }, 8660, 240, 13100, 620));
  });

  // Flat Architectural Concrete Roof Deck + Steel Perimeter Fascia Channels
  drawing.add(boxSolid("cbl-roof-main", lPlinth, matConcrete.id, { x: 19000, y: 21800 }, 8360, 39000, 12000, 280));
  drawing.add(boxSolid("cbl-fascia-s", lSteel, matSteel.id, { x: 19000, y: 15750 }, 8160, 39200, 180, 480));
  drawing.add(boxSolid("cbl-fascia-n", lSteel, matSteel.id, { x: 19000, y: 27850 }, 8160, 39200, 180, 480));

  // Recessed Double-Height Curtain Wall Glazing & Steel Mullions behind the Concrete Baffles
  drawing.add(boxSolid("cbl-cw-south", lGlass, matGlass.id, { x: 15200, y: 16500 }, 360, 30400, 70, 8000, 0.58));
  drawing.add(boxSolid("cbl-cw-north", lGlass, matGlass.id, { x: 15200, y: 27100 }, 360, 30400, 70, 8000, 0.58));
  for (let i = 0; i <= 19; i++) {
    drawing.add(boxSolid(`cbl-mull-s-${i}`, lSteel, matSteel.id, { x: i * 1600, y: 16500 }, 360, 80, 140, 8000));
  }
  drawing.add(boxSolid("cbl-transom-s", lSteel, matSteel.id, { x: 15200, y: 16500 }, 4200, 30400, 160, 140));

  // East Concrete Service Core & Elevator Tower + West Architectural Concrete End Wall & Stepped Stair
  drawing.add(boxSolid("cbl-core-e", lPlinth, matConcrete.id, { x: 38200, y: 21800 }, 360, 340, 11600, 8000));
  drawing.add(boxSolid("cbl-core-n", lPlinth, matConcrete.id, { x: 34300, y: 27450 }, 360, 7800, 320, 8000));
  drawing.add(boxSolid("cbl-core-s", lPlinth, matConcrete.id, { x: 34300, y: 16150 }, 360, 7800, 320, 8000));
  drawing.add(boxSolid("cbl-elev-tower", lPlinth, matConcrete.id, { x: 34200, y: 21000 }, 360, 3600, 3000, 9800));
  drawing.add(boxSolid("cbl-wall-west", lPlinth, matConcrete.id, { x: -160, y: 21800 }, 360, 320, 11600, 8000));
  for (let s = 0; s < 8; s++) {
    drawing.add(boxSolid(`cbl-west-step-${s}`, lPlinth, matConcrete.id, { x: -1200, y: 18400 + s * 520 }, 360 + s * 420, 1600, 520, 420));
  }

  // Interior Mezzanine Concrete Deck, Steel Columns, Marble Desk & Subtle Oak Reading Tables
  drawing.add(boxSolid("cbl-mezz-slab", lPlinth, matConcrete.id, { x: 25600, y: 23400 }, 4200, 21200, 7000, 260));
  drawing.add(boxSolid("cbl-desk-circ", lStone, matMarble.id, { x: 7600, y: 20400 }, 360, 3600, 900, 960));
  for (let i = 0; i < 4; i++) {
    const tx = 13200 + i * 4400;
    drawing.add(boxSolid(`cbl-read-tbl-${i}`, lTimber, matOak.id, { x: tx, y: 20800 }, 1080, 2600, 1100, 80));
    drawing.add(boxSolid(`cbl-tbl-leg-${i}`, lSteel, matSteel.id, { x: tx, y: 20800 }, 360, 120, 860, 720));
  }

  // 4. South Forecourt Folded Concrete Ramp & Angled Canal Lookout Spur
  drawing.add(boxSolid("cbl-ramp-wall", lPlinth, matConcrete.id, { x: 11800, y: 14100 }, 360, 20400, 320, 1420));
  drawing.add(boxSolid("cbl-ramp-walk", lPlinth, matConcrete.id, { x: 11800, y: 13200 }, 360, 20400, 1600, 780));
  drawing.add(boxSolid("cbl-ramp-prow", lPlinth, matConcrete.id, { x: 13800, y: 11400 }, 360, 7400, 1400, 860, undefined, -0.44));

  // 5. South Gallery Wing & Sunken Courtyard (X: 24400..36600, Y: 2800..15800) — L-Shaped Plan
  drawing.add(boxSolid("cbl-gal-wall-e", lPlinth, matConcrete.id, { x: 36600, y: 9300 }, 360, 340, 13000, 4800));
  drawing.add(boxSolid("cbl-gal-wall-s", lPlinth, matConcrete.id, { x: 30500, y: 2800 }, 360, 12200, 340, 4800));
  drawing.add(boxSolid("cbl-gal-cw-w", lGlass, matGlass.id, { x: 24400, y: 9300 }, 360, 70, 13000, 4600, 0.58));
  for (let i = 0; i <= 6; i++) {
    drawing.add(boxSolid(`cbl-gal-mull-${i}`, lSteel, matSteel.id, { x: 24400, y: 3100 + i * 2000 }, 360, 140, 80, 4600));
  }
  drawing.add(boxSolid("cbl-gal-roof", lPlinth, matConcrete.id, { x: 30500, y: 9300 }, 4960, 12800, 13400, 260));
  for (let i = 0; i < 4; i++) {
    drawing.add(boxSolid(`cbl-gal-girder-${i}`, lSteel, matSteel.id, { x: 30500, y: 4200 + i * 3400 }, 5220, 13200, 220, 340));
  }
  drawing.add(boxSolid("cbl-court-bench-1", lStone, matMarble.id, { x: 29800, y: 7200 }, 360, 3200, 750, 480));
  drawing.add(boxSolid("cbl-court-bench-2", lStone, matMarble.id, { x: 29800, y: 11200 }, 360, 3200, 750, 480));
  for (let i = 0; i < 4; i++) {
    drawing.add(boxSolid(`cbl-bollard-${i}`, lSteel, matSteel.id, { x: 16200 + i * 2400, y: 8600 - i * 1600 }, 360, 110, 110, 960));
  }

  // Architectural perspective camera bookmarks framing the L-shaped Canal Branch Library from the South waterfront
  saveCameraBookmark(drawing.id, {
    name: "Hero",
    orbit: {
      azimuth: -2.26,
      elevation: 0.28,
      roll: 0,
      halfHeight: 15200,
      target: { x: 19500, y: 15200, z: 3600 },
    },
    projection: "perspective",
    fov: 38,
  });
  saveCameraBookmark(drawing.id, {
    name: "Courtyard",
    orbit: {
      azimuth: -0.92,
      elevation: 0.24,
      roll: 0,
      halfHeight: 13600,
      target: { x: 21500, y: 14500, z: 3400 },
    },
    projection: "perspective",
    fov: 40,
  });
  saveCameraBookmark(drawing.id, {
    name: "Aerial",
    orbit: {
      azimuth: -1.88,
      elevation: 0.56,
      roll: 0,
      halfHeight: 18400,
      target: { x: 19500, y: 15000, z: 3000 },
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
    activeToolId: "em-6mm",
    operations: [
      { id: "op-1", kind: "drill", name: "Drill", enabled: true, cutDepth: 12, stepoverPct: 100, tabsCount: 0, toolId: "em-3mm" },
      { id: "op-2", kind: "pocket", name: "Pocket", enabled: true, cutDepth: 6, stepoverPct: 40, tabsCount: 0, toolId: "em-6mm" },
      { id: "op-3", kind: "profile", name: "Profile", enabled: true, cutDepth: 12, stepoverPct: 45, tabsCount: 4, toolId: "em-6mm" },
    ],
  });
}

/** Populate an existing empty `Drawing` with one of the non-BIM built-in samples. */
export function populateSampleDrawing(
  drawing: Drawing,
  kind: "arch2d" | "pavilion3d" | "cncPlate",
): void {
  if (kind === "arch2d") {
    populateArch2d(drawing);
  } else if (kind === "pavilion3d") {
    populatePavilion3d(drawing);
  } else {
    populateCncPlate(drawing);
  }
  drawing.markSaved();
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
        visualStyle: "shaded",
        lightingPreset: "daylight",
      });
      applyLightingPreset("daylight");
      updateLightingState({
        shadowsEnabled: true,
        groundPlane: true,
        environmentBackground: true,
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
          groundPlane: true,
          environmentBackground: true,
          projection: "perspective",
          fov: 38,
        });
      }
      setDocumentMode(doc.drawing, sample.mode);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: failureText(err) };
  }
}
