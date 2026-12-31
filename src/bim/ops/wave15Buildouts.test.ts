import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  computeAssemblyThermalMetrics,
  createStarterTypeForCategory,
} from "../element/assemblyEditor";
import {
  applyBuildoutPackToModel,
  BUILTIN_BUILDOUT_PACKS,
  exportBuildoutPackJson,
  parseBuildoutPackJson,
} from "../element/buildoutPack";
import { CEILING_STYLE_PARAMETER } from "../element/ceiling";
import { createBimMepRun } from "../element/mepBim";
import {
  DOOR_GLAZING_PARAMETER,
  DOOR_OPERATION_PARAMETER,
  FRAME_MATERIAL_PARAMETER,
  MUNTIN_COLS_PARAMETER,
  MUNTIN_ROWS_PARAMETER,
  SIDELITE_WIDTH_PARAMETER,
  TRANSOM_HEIGHT_PARAMETER,
  WINDOW_OPERATION_PARAMETER,
} from "../element/openingBuildout";
import { shaftCuts } from "../element/opening";
import { emit, regenerate } from "../element/solve";
import { STAIR_CONSTRUCTION_PARAMETER, STAIR_SHAPE_PARAMETER } from "../element/stair";
import { BIM_MATERIAL_IDS } from "../element/materials";
import { generateAutoFoundations } from "./autoFooting";
import { generateElevatorCore } from "./elevatorCore";
import { auditAndTagPenetrations } from "./penetrationFirestop";
import { generateSmartRoof } from "./roofGenerator";
import { generateFloorPlanLayout } from "./spacePlanner";

describe("Wave v15: Architectural Build-Out & Custom Assembly Studio", () => {
  it("emits parametric Door operations & glazings and Window muntin/transom/sidelite 3D solids", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const wallType = createStarterTypeForCategory(model, "wall", "Test Wall 200");
    const doorType = createStarterTypeForCategory(model, "door", "Test Door");
    const winType = createStarterTypeForCategory(model, "window", "Test Window");

    const wid = model.mint();
    model.addElement({
      id: wid,
      category: "wall",
      typeId: wallType.id,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 10000, y: 0 } },
      parameters: { height: 3200 },
    });

    const doorId = model.mint();
    model.addElement({
      id: doorId,
      category: "door",
      typeId: doorType.id,
      host: { kind: "element", id: wid },
      level: lv.id,
      parameters: {
        distance: 2500,
        width: 1800,
        height: 2200,
        sillHeight: 0,
        [DOOR_OPERATION_PARAMETER]: "doubleSwing",
        [DOOR_GLAZING_PARAMETER]: "fullStorefront",
        [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
      },
    });

    const winId = model.mint();
    model.addElement({
      id: winId,
      category: "window",
      typeId: winType.id,
      host: { kind: "element", id: wid },
      level: lv.id,
      parameters: {
        distance: 6500,
        width: 2200,
        height: 1700,
        sillHeight: 850,
        [WINDOW_OPERATION_PARAMETER]: "doubleHung",
        [MUNTIN_ROWS_PARAMETER]: 2,
        [MUNTIN_COLS_PARAMETER]: 3,
        [TRANSOM_HEIGHT_PARAMETER]: 400,
        [SIDELITE_WIDTH_PARAMETER]: 300,
        [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
      },
    });

    const reg = regenerate(model);
    expect(reg.issues.length).toBe(0);
    // Double-swing door has 2 arcs + 2 storefront glazing panes
    expect(reg.entities.some((e) => e.id === `${doorId}:swingL`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${doorId}:swingR`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${doorId}:leafLGlass`)).toBe(true);
    // Custom double-hung window has sidelites, transom, meeting rail, and 3x2 muntins
    expect(reg.entities.some((e) => e.id === `${winId}:sideliteMullL`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${winId}:transomBar`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${winId}:meetingRail`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${winId}:muntinV1`)).toBe(true);
    expect(reg.entities.some((e) => e.id === `${winId}:muntinH1`)).toBe(true);
  });

  it("generates a multi-story ELEVATOR core with pit slab, rated walls, sliding doors, shaft cuts, and 3D cab/rails", () => {
    const model = newBimModel();
    const lv1 = model.levels()[0]!;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 16000, maxY: 12000 }, lv1.id, {
      preset: "officeSuite",
      stories: 3,
    });

    const core = generateElevatorCore(model, { preset: "passengerAda", center: { x: 8000, y: 6000 } });
    expect(core.storiesServed).toBe(3);
    expect(core.wallIds.length).toBe(12); // 4 walls x 3 stories
    expect(core.doorIds.length).toBe(3); // 1 sliding hoistway door per floor

    const shaftEl = model.element(core.shaftId)!;
    expect(shaftCuts(model, shaftEl).length).toBeGreaterThan(0);

    const cabEmit = emit(model, model.element(core.cabId)!);
    expect(cabEmit.entities.some((e) => e.id === `${core.cabId}:railL`)).toBe(true);
    expect(cabEmit.entities.some((e) => e.id === `${core.cabId}:cabFloor`)).toBe(true);
  });

  it("generates AUTOFOOTING across stripAndPad, steppedTerrain, pileFoundation (with 3D piles), and matSlab", () => {
    const model = newBimModel();
    const lv1 = model.levels()[0]!;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, lv1.id, {
      preset: "officeSuite",
    });

    const stripRes = generateAutoFoundations(model, { mode: "stripAndPad" });
    expect(stripRes.stripCount).toBeGreaterThan(0);

    const stepRes = generateAutoFoundations(model, {
      mode: "steppedTerrain",
      sampleTerrainZ: (x) => -x * 0.12,
    });
    expect(stepRes.stripCount).toBeGreaterThan(stripRes.stripCount);
    const hasSteppedOffset = stepRes.foundationIds.some(
      (id) => Number(model.element(id)?.parameters.baseOffset ?? 0) < 0,
    );
    expect(hasSteppedOffset).toBe(true);

    const pileRes = generateAutoFoundations(model, { mode: "pileFoundation" });
    expect(pileRes.pileCapCount).toBeGreaterThan(0);
    const firstCap = model.elementsOfCategory("foundation").find((f) => f.parameters.foundationKind === "pileCap")!;
    const capEmit = emit(model, firstCap);
    expect(capEmit.entities.filter((e) => e.id.includes(":pile-")).length).toBe(4);

    const matRes = generateAutoFoundations(model, { mode: "matSlab" });
    expect(matRes.matCount).toBe(1);
  });

  it("generates boxed eaves (fascia+soffit+gutter), parapet coping, tray/coffered ceilings, and UL firestop penetrations", () => {
    const model = newBimModel();
    const lv1 = model.levels()[0]!;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, lv1.id, {
      preset: "officeSuite",
    });

    const gable = generateSmartRoof(model, lv1.id, { preset: "gable", eaveAssembly: "boxedEave" });
    // 4 edges x 3 trims (fascia, soffit, gutter) = 12
    expect(gable.fasciaCount).toBe(12);

    const modelFlat = newBimModel();
    const flv = modelFlat.levels()[0]!;
    generateFloorPlanLayout(modelFlat, { minX: 0, minY: 0, maxX: 10000, maxY: 8000 }, flv.id, {
      preset: "clinic",
    });
    const flat = generateSmartRoof(modelFlat, flv.id, { preset: "flatParapet" });
    expect(flat.parapetWallIds.length).toBe(4);
    expect(String(modelFlat.element(flat.parapetWallIds[0]!)?.parameters.wallProfiles ?? "")).toContain("parapetCap");

    // Tray ceiling
    const ceilType = model.mint();
    model.addType({
      id: ceilType,
      category: "ceiling",
      name: "Tray Gypsum",
      parameters: [],
      values: { [CEILING_STYLE_PARAMETER]: "tray" },
    });
    const cid = model.mint();
    model.addElement({
      id: cid,
      category: "ceiling",
      typeId: ceilType,
      host: { kind: "level", id: lv1.id },
      level: lv1.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 6000, y: 0 },
          { x: 6000, y: 5000 },
          { x: 0, y: 5000 },
        ],
      },
      parameters: {},
    });
    const ceilEmit = emit(model, model.element(cid)!);
    expect(ceilEmit.entities.some((e) => e.id === `${cid}:trayS`)).toBe(true);

    // MEP duct crossing a fire-rated wall -> auto-sleeve + UL firestop + schedule view
    const wall = model.elementsOfCategory("wall")[0]!;
    wall.parameters.fireRatingHours = 2;
    if (wall.location?.kind === "line") {
      const mx = (wall.location.start.x + wall.location.end.x) / 2;
      const my = (wall.location.start.y + wall.location.end.y) / 2;
      createBimMepRun(model, {
        start: { x: mx - 1500, y: my - 1500 },
        end: { x: mx + 1500, y: my + 1500 },
        levelId: lv1.id,
        system: "supply_air",
        shape: "rect",
        widthMm: 400,
        heightMm: 250,
        elevationMm: 2200,
      });
    }
    const penAudit = auditAndTagPenetrations(model, { autoCreateSleeves: true });
    expect(penAudit.penetrationsTagged).toBeGreaterThan(0);
    expect(penAudit.fireRatedCount).toBeGreaterThan(0);
    expect(model.view(penAudit.scheduleViewId)?.name).toBe("Penetration & Firestop Schedule");
  });

  it("applies .ambuildout packs, computes STC ratings, and emits mono-stringer/monolithic/winder stairs + stairwell cuts", () => {
    const model = newBimModel();
    const lv1 = model.levels()[0]!;
    const pack = BUILTIN_BUILDOUT_PACKS[0]!;
    const applied = applyBuildoutPackToModel(model, pack);
    expect(applied.added).toBeGreaterThanOrEqual(5);

    const exported = exportBuildoutPackJson(model, "Roundtrip Pack");
    const parsed = parseBuildoutPackJson(exported);
    expect(parsed?.schema).toBe("amalgative-buildout-pack/v1");
    expect(parsed?.types.length).toBeGreaterThanOrEqual(5);

    const m = computeAssemblyThermalMetrics([
      { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
      { material: "insulation", thickness: 75, function: "thermal" },
      { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish" },
    ]);
    expect(m.stcRating).toBeGreaterThanOrEqual(50);

    // Multi-story FLOORPLAN picks up custom build-out types and auto-cuts stairwells
    const fp = generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 14000, maxY: 10000 }, lv1.id, {
      preset: "officeSuite",
      stories: 2,
    });
    expect(fp.stairsAdded).toBe(1);
    const stairwellCut = model.elementsOfCategory("opening").find((o) => Boolean(o.parameters.stairwellFor));
    expect(stairwellCut).toBeDefined();

    // Open steel mono-stringer + winder stair
    const stair = model.elementsOfCategory("stair")[0]!;
    stair.parameters[STAIR_CONSTRUCTION_PARAMETER] = "openSteelMonoStringer";
    stair.parameters[STAIR_SHAPE_PARAMETER] = "winder";
    const sEmit = emit(model, stair);
    expect(sEmit.entities.some((e) => e.id.includes("monoSpine"))).toBe(true);
    expect(sEmit.entities.some((e) => e.id.includes("riser3d"))).toBe(false);
    expect(sEmit.entities.some((e) => e.id.includes("land1:slab"))).toBe(true);
  });
});
