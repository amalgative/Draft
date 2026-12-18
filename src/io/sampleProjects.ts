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
import { newDocument, setDocumentMode } from "../state/documents";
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
  const lPlinth = ensureSampleLayer(drawing, "PLINTH", "#94a3b8");
  const lSteel = ensureSampleLayer(drawing, "STEEL", "#cbd5e1");
  const lTimber = ensureSampleLayer(drawing, "TIMBER", "#d97706");
  const lMasonry = ensureSampleLayer(drawing, "MASONRY", "#ea580c");
  const lStone = ensureSampleLayer(drawing, "STONE", "#e2e8f0");
  const lGlass = ensureSampleLayer(drawing, "GLAZING", "#38bdf8");

  const matConcrete = makePresetMaterial("Concrete", "mat-sample-concrete");
  const matSteel = makePresetMaterial("BrushedSteel", "mat-sample-steel");
  const matOak = makePresetMaterial("OakWood", "mat-sample-oak");
  const matBrick = makePresetMaterial("Brick", "mat-sample-brick");
  const matMarble = makePresetMaterial("Marble", "mat-sample-marble");
  const matGlass = makePresetMaterial("Glass", "mat-sample-glass");
  drawing.setMaterial(matConcrete);
  drawing.setMaterial(matSteel);
  drawing.setMaterial(matOak);
  drawing.setMaterial(matBrick);
  drawing.setMaterial(matMarble);
  drawing.setMaterial(matGlass);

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
  ): SolidEntity => ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    material,
    ...(transparency !== undefined ? { transparency } : {}),
    at,
    elevation,
    rotation: 0,
    primitive: { kind: "box", length, width, height },
  });

  // Architectural courtyard concrete plinth + 3 stepped entrance treads
  drawing.add(boxSolid("pav-plinth", lPlinth, matConcrete.id, { x: 5500, y: 3800 }, 0, 11000, 7600, 320));
  drawing.add(boxSolid("pav-step-1", lPlinth, matConcrete.id, { x: 3800, y: -320 }, 0, 3400, 640, 110));
  drawing.add(boxSolid("pav-step-2", lPlinth, matConcrete.id, { x: 3800, y: -120 }, 110, 3400, 420, 110));

  // Reflective glass water basin along south-east terrace apron
  drawing.add(
    boxSolid("pav-basin-trim", lStone, matMarble.id, { x: 8600, y: 1200 }, 310, 3400, 1800, 90),
  );
  drawing.add(
    boxSolid("pav-basin-water", lGlass, matGlass.id, { x: 8600, y: 1200 }, 320, 3200, 1600, 70, 0.42),
  );

  // 8 BrushedSteel perimeter H-columns (L0 terrace 320 -> roof soffit 3520)
  const cols: [string, number, number][] = [
    ["pav-c1", 600, 600],
    ["pav-c2", 3860, 600],
    ["pav-c3", 7130, 600],
    ["pav-c4", 10400, 600],
    ["pav-c5", 600, 7000],
    ["pav-c6", 3860, 7000],
    ["pav-c7", 7130, 7000],
    ["pav-c8", 10400, 7000],
  ];
  for (const [cid, x, y] of cols) {
    drawing.add(boxSolid(cid, lSteel, matSteel.id, { x, y }, 320, 200, 200, 3200));
  }

  // Steel perimeter ring beams & fascia collar
  drawing.add(boxSolid("pav-bm-s", lSteel, matSteel.id, { x: 5500, y: 600 }, 3340, 10000, 180, 220));
  drawing.add(boxSolid("pav-bm-n", lSteel, matSteel.id, { x: 5500, y: 7000 }, 3340, 10000, 180, 220));
  drawing.add(boxSolid("pav-bm-w", lSteel, matSteel.id, { x: 600, y: 3800 }, 3340, 180, 6400, 220));
  drawing.add(boxSolid("pav-bm-e", lSteel, matSteel.id, { x: 10400, y: 3800 }, 3340, 180, 6400, 220));

  // Main overhanging OakWood enclosed pavilion roof + exposed pergola canopy rafters over east terrace
  drawing.add(boxSolid("pav-roof-main", lTimber, matOak.id, { x: 3850, y: 3800 }, 3560, 7300, 8200, 220));
  for (let i = 0; i < 8; i++) {
    const ry = 850 + i * 840;
    drawing.add(boxSolid(`pav-rafter-${i}`, lTimber, matOak.id, { x: 9050, y: ry }, 3560, 3300, 110, 200));
  }

  // Architectural Brick hearth spine wall + Marble gallery hearth bench
  drawing.add(boxSolid("pav-hearth-wall", lMasonry, matBrick.id, { x: 2200, y: 5850 }, 320, 3600, 340, 3240));
  drawing.add(boxSolid("pav-hearth-bench", lStone, matMarble.id, { x: 2200, y: 5350 }, 320, 3200, 560, 440));

  // Translucent mullioned Glass facade screens enclosing gallery core
  const glassSpans: [string, number, number, number, number][] = [
    ["pav-gl-s", 4000, 1400, 5200, 60],
    ["pav-gl-e", 6600, 3800, 60, 4800],
  ];
  for (const [gid, gx, gy, gl, gw] of glassSpans) {
    drawing.add(boxSolid(gid, lGlass, matGlass.id, { x: gx, y: gy }, 320, gl, gw, 3020, 0.62));
  }
  // Crisp vertical steel mullions across glass facade
  for (let i = 0; i < 4; i++) {
    drawing.add(boxSolid(`pav-mull-s-${i}`, lSteel, matSteel.id, { x: 1400 + i * 1730, y: 1400 }, 320, 70, 110, 3020));
  }
  for (let i = 0; i < 4; i++) {
    drawing.add(boxSolid(`pav-mull-e-${i}`, lSteel, matSteel.id, { x: 6600, y: 1400 + i * 1600 }, 320, 110, 70, 3020));
  }

  // Interior OakWood gallery table + twin low benches
  drawing.add(boxSolid("pav-table", lTimber, matOak.id, { x: 3800, y: 3400 }, 960, 2600, 1050, 90));
  drawing.add(boxSolid("pav-leg-a", lSteel, matSteel.id, { x: 2800, y: 3400 }, 320, 80, 820, 640));
  drawing.add(boxSolid("pav-leg-b", lSteel, matSteel.id, { x: 4800, y: 3400 }, 320, 80, 820, 640));
  drawing.add(boxSolid("pav-bench-s", lTimber, matOak.id, { x: 3800, y: 2550 }, 320, 2100, 380, 440));
  drawing.add(boxSolid("pav-bench-n", lTimber, matOak.id, { x: 3800, y: 4250 }, 320, 2100, 380, 440));

  // Architectural low-angle perspective camera bookmarks
  saveCameraBookmark(drawing.id, {
    name: "Hero",
    orbit: {
      azimuth: 0.72,
      elevation: 0.24,
      roll: 0,
      halfHeight: 5200,
      target: { x: 5200, y: 3800, z: 1650 },
    },
    projection: "perspective",
    fov: 38,
  });
  saveCameraBookmark(drawing.id, {
    name: "Courtyard",
    orbit: {
      azimuth: 1.05,
      elevation: 0.16,
      roll: 0,
      halfHeight: 4200,
      target: { x: 5600, y: 3400, z: 1500 },
    },
    projection: "perspective",
    fov: 40,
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
    if (sample.id === "bimStudio") {
      const { initSampleBimDocument } = await import("../bim/loader");
      await initSampleBimDocument(doc.drawing);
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
