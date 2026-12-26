import { describe, expect, it } from "vitest";
import { Drawing } from "./scene/drawing";
import { makeLine } from "./scene/entity";
import { mergeFaceMeshes } from "./render3d/batchMesh";
import { exportDwgAsync, importDxfAsync } from "./workers/computeClient";
import {
  DEFAULT_WALK_SETTINGS,
  projectMinimapPose,
  projectMinimapRects,
  sampleWalkPath,
} from "./render3d/fpWalkthrough";
import type { CameraBookmark } from "./render3d/cameraBookmarks";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { bulkUpdateBimElements } from "../bim/element/bulkEdit";
import { computeSpecScheduleCoverage } from "../bim/element/specCrossCheck";
import { FLIP_FACING_PARAMETER, FLIP_HAND_PARAMETER } from "../bim/element/opening";
import { SPEC_ITEM_PARAMETER } from "../bim/element/specLink";
import type { EntityId } from "./scene/entity";

describe("Waves 18–20: Worker IO/Batching, Walkthrough 3.0, & Studio Polish", () => {
  it("Wave 18: mergeFaceMeshes merges solids+surfaces and async DWG/DXF wrappers preserve parity", async () => {
    const merged = mergeFaceMeshes([
      { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array(9), colors: new Float32Array(9), triangleCount: 1 },
      { positions: new Float32Array([2, 0, 0, 3, 0, 0, 2, 1, 0]), normals: new Float32Array(9), colors: new Float32Array(9), triangleCount: 1 },
    ]);
    expect(merged?.triangleCount).toBe(2);
    expect(merged?.positions.length).toBe(18);
    expect(merged?.positions[9]).toBe(2);

    const minDxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "50", "21", "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    let seq = 1;
    const imp = await importDxfAsync(minDxf, () => ("x" + String(seq++)) as EntityId);
    expect(imp.entities.length).toBe(1);

    const d = new Drawing("w18-dwg", "DwgAsync");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 100, y: 0 }, "0"));
    const exp = await exportDwgAsync(d, {});
    expect(exp.bytes?.length ?? 0).toBeGreaterThan(0);
    expect(exp.entities).toBe(1);
  });

  it("Wave 19: sampleWalkPath wraps azimuth cleanly & minimap projection clamps inside bounds", () => {
    expect(DEFAULT_WALK_SETTINGS.speedMultiplier).toBe(1);
    const frames: CameraBookmark[] = [
      {
        name: "A",
        orbit: { azimuth: Math.PI - 0.1, elevation: 0, roll: 0, halfHeight: 100, target: { x: 0, y: 0, z: 0 } },
        fov: 50,
        projection: "perspective",
      },
      {
        name: "B",
        orbit: { azimuth: -Math.PI + 0.1, elevation: 0.2, roll: 0, halfHeight: 200, target: { x: 100, y: 50, z: 10 } },
        fov: 60,
        projection: "perspective",
      },
    ];
    const mid = sampleWalkPath(frames, 1.1, 2.2)!;
    expect(mid.done).toBe(false);
    expect(mid.progress).toBeCloseTo(0.5, 4);
    expect(mid.fov).toBeCloseTo(55, 4);
    expect(mid.orbit.target.x).toBeCloseTo(50, 4);
    // Shortest path across ±PI stays near ±PI, never passes through 0
    expect(Math.abs(mid.orbit.azimuth)).toBeGreaterThan(2.9);

    const end = sampleWalkPath(frames, 10, 2.2)!;
    expect(end.done).toBe(true);
    expect(end.progress).toBe(1);

    const bounds = { minX: 0, minY: 0, minZ: 0, maxX: 1000, maxY: 500, maxZ: 300 };
    const pose = projectMinimapPose({ x: 500, y: 250, z: 165 }, Math.PI / 2, bounds);
    expect(pose.nx).toBeCloseTo(0.5, 4);
    expect(pose.ny).toBeCloseTo(0.5, 4);
    const outside = projectMinimapPose({ x: -999, y: 9999, z: 0 }, 0, bounds);
    expect(outside.nx).toBe(0.04);
    expect(outside.ny).toBe(0.04);

    const rects = projectMinimapRects([{ minX: 100, minY: 100, minZ: 0, maxX: 300, maxY: 200, maxZ: 300 }], bounds);
    expect(rects.length).toBe(1);
    expect(rects[0]!.x).toBeCloseTo(0.1, 4);
    expect(rects[0]!.w).toBeCloseTo(0.2, 4);
  });

  it("Wave 20: bulkUpdateBimElements & computeSpecScheduleCoverage work accurately", () => {
    const model = new ElementModel(new IdMinter("w20"));
    model.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    model.addLevel({ id: "L2", name: "Level 2", elevation: 3000, story: true, generatesPlan: true });
    model.addType({ id: "dt1", category: "door", name: "D1", parameters: [], values: {} });
    model.addType({ id: "dt2", category: "door", name: "D2", parameters: [], values: {} });
    model.addType({ id: "wt1", category: "wall", name: "W1", parameters: [], values: { [SPEC_ITEM_PARAMETER]: "09 29 00" } });

    expect(model.addElement({ id: "w1", category: "wall", typeId: "wt1", host: { kind: "level", id: "L1" }, level: "L1", parameters: {} })).toBeNull();
    expect(model.addElement({ id: "d1", category: "door", typeId: "dt1", host: { kind: "element", id: "w1" }, level: "L1", parameters: {} })).toBeNull();
    expect(model.addElement({ id: "d2", category: "door", typeId: "dt1", host: { kind: "element", id: "w1" }, level: "L1", parameters: {} })).toBeNull();

    const covBefore = computeSpecScheduleCoverage(model);
    const doorBefore = covBefore.find((c) => c.category === "door")!;
    const wallBefore = covBefore.find((c) => c.category === "wall")!;
    expect(doorBefore.missing).toBe(2);
    expect(wallBefore.missing).toBe(0);

    const changed = bulkUpdateBimElements(model, ["d1", "d2"], {
      typeId: "dt2",
      level: "L2",
      specItemId: "08 11 13",
      flipHand: true,
      flipFacing: true,
    });
    expect(changed).toBe(2);
    const d1 = model.element("d1")!;
    const d2 = model.element("d2")!;
    expect(d1.typeId).toBe("dt2");
    expect(d1.level).toBe("L2");
    expect(d1.parameters[FLIP_HAND_PARAMETER]).toBe(true);
    expect(d2.parameters[FLIP_FACING_PARAMETER]).toBe(true);

    const covAfter = computeSpecScheduleCoverage(model);
    expect(covAfter.find((c) => c.category === "door")!.missing).toBe(0);
  });
});
