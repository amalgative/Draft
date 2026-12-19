import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import {
  buildClashMarkerEntities,
  classifyEntityDiscipline,
  exportClashesBcfJson,
  exportClashesCsv,
  runCoordinationClashCheck,
} from "./coordination";
import {
  buildCabinet3DEntities,
  buildFlatCutListEntities,
  CABINET_PRESETS,
  cutListToCsv,
  generateCabinetCutList,
} from "./millwork";
import {
  buildGradingPadEntities,
  buildTopoEntities,
  buildTopoGrid,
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
});
