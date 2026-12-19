import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import {
  buildClashMarkerEntities,
  clashFocusBounds,
  classifyEntityDiscipline,
  exportClashesBcfJson,
  exportClashesCsv,
  filterClashes,
  groupClashesByDisciplinePair,
  importClashesBcfJson,
  runCoordinationClashCheck,
} from "./coordination";
import {
  buildCabinet3DEntities,
  buildCabinetElevationEntities,
  buildFlatCutListEntities,
  CABINET_PRESETS,
  computeMillworkHardwareBom,
  cutListToCsv,
  generateCabinetCutList,
} from "./millwork";
import {
  analyzeTopoSlope,
  buildGradingPadEntities,
  buildSetbackEntities,
  buildTopoEntities,
  buildTopoGrid,
  buildTopoSurfaceEntity,
  computeCutFill,
  computeSetbackEnvelope,
  extractContours,
  parseSurveyCsv,
  SAMPLE_TOPO_POINTS,
} from "./siteCivil";
import {
  analyzeMepRun,
  buildMepRunEntities,
  checkMepStructuralClearances,
  mepScheduleToCsv,
  sizeMepConduit,
  type MepRun,
} from "./mepSystems";

function box(id: string, layerId: string, x: number, y: number, z: number, dx: number, dy: number, dz: number): SolidEntity {
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: { x, y },
    rotation: 0,
    elevation: z,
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
}

describe("Phase D plug-in workspace engines", () => {
  it("detects cross-discipline clashes, builds markers, and exports BCF/CSV", () => {
    const d = new Drawing("coord", "Coord");
    d.add(box("s1", "S-COLS", 0, 0, 0, 400, 400, 3000));
    d.add(box("m1", "M-DUCT", 100, -500, 2200, 300, 1500, 250));
    d.add(box("m2", "M-PIPE", 2000, 0, 2200, 100, 100, 100));

    expect(classifyEntityDiscipline(d.get("s1")!, "S-COLS")).toBe("structure");
    expect(classifyEntityDiscipline(d.get("m1")!, "M-DUCT")).toBe("mep");

    const clashes = runCoordinationClashCheck(d, { clearanceMm: 50 });
    expect(clashes).toHaveLength(1);
    expect(clashes[0]?.severity).toBe("hard");
    expect(clashes[0]?.overlapVolume).toBeGreaterThan(0);

    const markers = buildClashMarkerEntities(clashes, "0");
    expect(markers).toHaveLength(3);

    const bcf = JSON.parse(exportClashesBcfJson(clashes, "Demo"));
    expect(bcf.topicCount).toBe(1);
    expect(exportClashesCsv(clashes)).toContain("clash-1,hard");
  });

  it("generates millwork cabinet 3D solids, nested flat cut list, and CSV", () => {
    const spec = CABINET_PRESETS[0]!;
    const parts = generateCabinetCutList(spec);
    expect(parts.length).toBeGreaterThanOrEqual(6);
    expect(cutListToCsv(parts)).toContain("Side Panel");

    const solids = buildCabinet3DEntities(spec, "0");
    expect(solids.length).toBeGreaterThanOrEqual(7);

    const flat = buildFlatCutListEntities(parts, "0", {
      sheetWidth: 2440,
      sheetHeight: 1220,
      cornerOvercut: "dogbone",
    });
    expect(flat.nest.sheetCount).toBeGreaterThanOrEqual(1);
    expect(flat.entities.length).toBeGreaterThan(parts.length);
  });

  it("parses survey CSV, extracts contours, computes cut/fill, and computes setbacks", () => {
    const csv = SAMPLE_TOPO_POINTS.map((p) => `${p.x},${p.y},${p.z}`).join("\n");
    const pts = parseSurveyCsv(csv);
    expect(pts).toHaveLength(SAMPLE_TOPO_POINTS.length);

    const grid = buildTopoGrid(pts, 16);
    const contours = extractContours(grid, 0.5);
    expect(contours.length).toBeGreaterThan(4);

    const topoEnts = buildTopoEntities(contours, "0");
    expect(topoEnts.length).toBeGreaterThan(contours.length);

    const pad = { minX: 5000, minY: 5000, maxX: 25000, maxY: 15000, elevation: 101.8 };
    const cf = computeCutFill(grid, pad);
    expect(cf.areaM2).toBeGreaterThan(0);
    expect(cf.cutVolumeM3 + cf.fillVolumeM3).toBeGreaterThan(0);
    expect(buildGradingPadEntities(pad, cf, "0")).toHaveLength(2);

    const env = computeSetbackEnvelope(
      { minX: 0, minY: 0, maxX: 20000, maxY: 30000 },
      { front: 6000, back: 3000, left: 2000, right: 2000 },
    );
    expect(env).toEqual({ minX: 2000, minY: 6000, maxX: 18000, maxY: 27000 });
  });

  it("builds MEP runs, checks structural clearances, and exports schedule CSV", () => {
    const d = new Drawing("mep", "MEP");
    d.add(box("beam1", "S-BEAM", 2000, -200, 2600, 400, 400, 400));

    const run: MepRun = {
      id: "sa-1",
      name: "Supply-1",
      system: "supplyAir",
      profile: "rect",
      sizeMm: 300,
      heightMm: 200,
      points: [
        { x: 0, y: 0, z: 2750 },
        { x: 4400, y: 0, z: 2750 },
      ],
    };
    const info = analyzeMepRun(run);
    expect(info.totalLengthM).toBeCloseTo(4.4);
    expect(info.segmentCount).toBe(1);

    const ents = buildMepRunEntities(run, "0");
    expect(ents.some((e) => e.type === "solid")).toBe(true);
    expect(ents.some((e) => e.type === "line")).toBe(true);

    const issues = checkMepStructuralClearances(d, [run], 100);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.solidId).toBe("beam1");
    expect(mepScheduleToCsv([run])).toContain("Supply-1");
  });

  it("supports Coordination status workflow, grouping, filtering, focus bounds, and BCF round-trip", () => {
    const d = new Drawing("coord2", "Coord2");
    d.add(box("s1", "S-COLS", 0, 0, 0, 400, 400, 3000));
    d.add(box("m1", "M-DUCT", 100, -500, 2200, 300, 1500, 250));
    d.add(box("a1", "A-WALL", 300, 0, 0, 200, 2000, 2800));

    const clashes = runCoordinationClashCheck(d, { clearanceMm: 50 });
    expect(clashes.length).toBeGreaterThanOrEqual(2);
    expect(clashes[0]?.status).toBe("open");

    const groups = groupClashesByDisciplinePair(clashes);
    expect(groups.length).toBeGreaterThanOrEqual(2);

    const updated = clashes.map((c, idx) =>
      idx === 0 ? { ...c, status: "resolved" as const, note: "Rerouted" } : c,
    );
    expect(filterClashes(updated, { status: "resolved" })).toHaveLength(1);
    expect(filterClashes(updated, { status: "open" })).toHaveLength(updated.length - 1);

    const focus = clashFocusBounds(updated[0]!, 500);
    expect(focus.maxX - focus.minX).toBe(1000);

    const bcfText = exportClashesBcfJson(updated, "Demo");
    const imported = importClashesBcfJson(bcfText);
    expect(imported.error).toBeUndefined();
    expect(imported.clashes).toHaveLength(updated.length);
    expect(imported.clashes[0]?.status).toBe("resolved");
    expect(imported.clashes[0]?.note).toBe("Rerouted");

    const bad = importClashesBcfJson("{not-json");
    expect(bad.error).toBe("invalid-bcf-json");
    expect(bad.clashes).toHaveLength(0);
  });

  it("supports Millwork drawer bank presets, hardware BOM, and 2D shop elevations", () => {
    const drawerSpec = CABINET_PRESETS.find((p) => p.id === "drawer-base-600")!;
    expect(drawerSpec).toBeDefined();
    const parts = generateCabinetCutList(drawerSpec);
    expect(parts.some((p) => p.id === "drawer-front" && p.quantity === 4)).toBe(true);
    expect(parts.some((p) => p.id === "drawer-side" && p.quantity === 8)).toBe(true);

    const solids = buildCabinet3DEntities(drawerSpec, "0");
    expect(solids.filter((s) => /:drawer\d+$/.test(s.id))).toHaveLength(4);

    const vanitySpec = CABINET_PRESETS.find((p) => p.id === "vanity-900")!;
    const bom = computeMillworkHardwareBom(vanitySpec);
    expect(bom.cupHinges).toBe(4);
    expect(bom.drawerSlidePairs).toBe(1);
    expect(bom.pulls).toBe(3);
    expect(bom.shelfPins).toBe(4);
    expect(bom.edgeBandingM).toBeGreaterThan(0);

    const elev = buildCabinetElevationEntities(vanitySpec, "0");
    expect(elev.some((e) => e.id.includes(":outer"))).toBe(true);
    expect(elev.some((e) => e.id.includes(":swing:0:a"))).toBe(true);
    expect(elev.some((e) => e.id.includes(":drawer:0"))).toBe(true);
    expect(elev.some((e) => e.type === "text")).toBe(true);
  });

  it("builds Site 3D topo SurfaceEntity, slope analysis, and setback envelopes", () => {
    const grid = buildTopoGrid(SAMPLE_TOPO_POINTS, 12);
    const slope = analyzeTopoSlope(grid);
    expect(slope.maxSlopePct).toBeGreaterThan(0);
    expect(slope.avgSlopePct).toBeGreaterThan(0);

    const surf = buildTopoSurfaceEntity(grid, "0");
    expect(surf.type).toBe("surface");
    expect(surf.faces).toHaveLength(1);
    expect(surf.faces[0]!.mesh.verts.length).toBe(12 * 12 * 3);
    expect(surf.faces[0]!.mesh.tris.length).toBe(11 * 11 * 6);
    expect(surf.faces[0]!.rings[0]!.length).toBe(12 * 4 - 4);

    const sbEnts = buildSetbackEntities(
      { minX: 0, minY: 0, maxX: 20000, maxY: 30000 },
      { front: 6000, back: 3000, left: 2000, right: 2000 },
      "0",
    );
    expect(sbEnts.some((e) => e.id === "site:lot:outline")).toBe(true);
    expect(sbEnts.some((e) => e.id === "site:setback:outline")).toBe(true);
    expect(sbEnts.some((e) => e.id === "site:setback:area")).toBe(true);
  });

  it("auto-sizes MEP conduits, emits 3D elbow fittings, and catches end-of-segment clearances", () => {
    const air = sizeMepConduit("supplyAir", 250);
    expect(air.profile).toBe("rect");
    expect(air.sizeMm).toBeGreaterThanOrEqual(200);
    expect(air.velocityMps).toBeGreaterThan(0);
    expect(air.pressureDropPaPerM).toBeGreaterThan(0);

    const water = sizeMepConduit("coldWater", 2.0);
    expect(water.profile).toBe("round");
    expect(water.sizeMm).toBeGreaterThanOrEqual(25);

    const elec = sizeMepConduit("electrical", 8);
    expect(elec.profile).toBe("round");
    expect(elec.sizeMm).toBeGreaterThanOrEqual(20);

    const lRun: MepRun = {
      id: "l-duct",
      name: "Supply-L",
      system: "supplyAir",
      profile: "rect",
      sizeMm: 300,
      heightMm: 200,
      flowLps: 250,
      points: [
        { x: 0, y: 0, z: 2750 },
        { x: 4000, y: 0, z: 2750 },
        { x: 4000, y: 3000, z: 2750 },
      ],
    };
    const info = analyzeMepRun(lRun);
    expect(info.fittingCount).toBe(1);
    expect(info.velocityMps).toBeGreaterThan(0);
    expect(mepScheduleToCsv([lRun])).toContain(",fittings");

    const ents = buildMepRunEntities(lRun, "0");
    expect(ents.some((e) => e.id === "mep:l-duct:fit:1" && e.type === "solid")).toBe(true);

    // Column right at the end of segment 0 (missed by old midpoint-only check)
    const d = new Drawing("mep-end", "MepEnd");
    d.add(box("col-end", "S-COLS", 4000, -100, 0, 250, 250, 3200));
    const issues = checkMepStructuralClearances(d, [lRun], 50);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.solidId).toBe("col-end");
  });
});
