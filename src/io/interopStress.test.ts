import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../engine/scene/entity";
import { makeLayer } from "../engine/scene/layer";
import { buildEntourageBlock, buildTerrainElevationSampler, collectScatterExclusionRegions, scatterEntourageInRegion } from "../engine/geometry/scatter3d";
import { partitionInstancedBlockRefs } from "../engine/render3d/batchMesh";
import { newBimModel } from "../bim/state/bimDocumentStore";
import { generateFloorPlanLayout } from "../bim/ops/spacePlanner";
import { generateSmartRoof } from "../bim/ops/roofGenerator";
import { generateBimTopoSite } from "../bim/ops/topoSite";
import { generateAssociativeSection } from "../bim/ops/associativeSection";
import { generateCdSheetSet } from "../bim/views/cdAutomation";
import { syncEmitted } from "../bim/element/sync";
import { auditDrawingScene } from "../assistant/sceneAudit";
import { exportModelToIfc4 } from "../bim/io/ifcExport";

describe("Heavy Scale & Real-World Interop Stress Suite", () => {
  it("packs 10,000 scattered BlockRefEntity instances into <= 4 GPU InstancedMesh groups in < 500ms", () => {
    const drawing = new Drawing("stress-1", "Stress Instancing");
    const assets = ["deciduous_tree", "conifer_tree", "bollard_light", "bench"] as const;
    let seq = 1;
    for (const a of assets) {
      const { blockName, definition } = buildEntourageBlock(a, () => `b-${seq++}`);
      drawing.setBlock(definition);
      for (let i = 0; i < 2500; i++) {
        const ref: BlockRefEntity = {
          id: `r-${seq++}`,
          type: "blockref",
          layerId: "ENTOURAGE_3D",
          ...DEFAULT_APPEARANCE,
          definitionId: blockName,
          at: { x: (i % 50) * 5000, y: Math.floor(i / 50) * 5000 },
          rotation: (i * 0.37) % (Math.PI * 2),
          scale: { x: 1, y: 1 },
          elevation: i % 10,
        };
        drawing.modelSpace().put(ref);
      }
    }

    const all = [...drawing.modelSpace().all()];
    const t0 = performance.now();
    const part = partitionInstancedBlockRefs(all, (id) => drawing.block(id), 4);
    const dt = performance.now() - t0;

    expect(part.instanced.length).toBeLessThanOrEqual(4);
    expect(part.remainder.length).toBe(0);
    expect(part.instanced.reduce((acc, g) => acc + g.instances.length, 0)).toBe(10_000);
    expect(dt).toBeLessThan(500);
  });

  it("runs full BIM + ROOFGEN + TOPOSITE + terrain-draped SCATTER3D + AUTOSECTION + SCENEAUDIT + IFC4 export cleanly", () => {
    const model = newBimModel();
    const lvId = model.levels()[0]!.id;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 14000, maxY: 10000 }, lvId, { preset: "officeSuite" });
    generateSmartRoof(model, lvId, { preset: "gable", attachWalls: true });

    const drawing = new Drawing("stress-1", "Stress Instancing");
    drawing.addLayer(makeLayer("ENTOURAGE_3D", "#16a34a"));
    syncEmitted(drawing, model, "StressSync");
    generateBimTopoSite(model, drawing, { profile: "hillside", maxRiseMm: 3000 });

    const region = [
      { x: -16000, y: -16000 },
      { x: 30000, y: -16000 },
      { x: 30000, y: 26000 },
      { x: -16000, y: 26000 },
    ];
    const excl = collectScatterExclusionRegions(drawing.modelSpace().all(), region, {
      ignoreLayerIds: new Set(["ENTOURAGE_3D", "SITE_TOPO"]),
    });
    const sampler = buildTerrainElevationSampler(drawing.modelSpace().all());
    const scattered = scatterEntourageInRegion(
      region,
      true,
      () => drawing.nextId(),
      {
        asset: "deciduous_tree",
        minSpacingMm: 5500,
        maxCount: 40,
        seed: 2026,
        sampleElevationMm: sampler,
        excludeRegions: excl,
      },
      "ENTOURAGE_3D",
    );
    drawing.setBlock(scattered.blockDefinition);
    for (const inst of scattered.instances) drawing.modelSpace().put(inst);

    const sec = generateAssociativeSection(model, drawing, { axis: "X" });
    expect(sec.wallCuts).toBeGreaterThan(0);

    const audit = auditDrawingScene(drawing);
    expect(audit.issues.some((i) => i.code === "ENTOURAGE_IN_BUILDING")).toBe(false);

    const ifc = exportModelToIfc4(model, { author: "StressTest" });
    expect(ifc.step).toContain("ISO-10303-21");
    expect(ifc.exportedCount).toBeGreaterThan(0);
    expect(scattered.placements.some((p) => p.z > 200)).toBe(true);

    const cd = generateCdSheetSet(model, { includeCoverAndSite: true });
    expect(cd.sheetNumbers).toContain("G000");
    expect(cd.sheetNumbers).toContain("A100");
    expect(cd.sheetNumbers).toContain("A101");
    expect(cd.sheetNumbers).toContain("A201");
    expect(cd.sheetNumbers).toContain("A301");
    expect(cd.sheetNumbers).toContain("A601");
  });
});
