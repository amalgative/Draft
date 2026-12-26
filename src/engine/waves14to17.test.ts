import { describe, expect, it } from "vitest";
import { Drawing } from "./scene/drawing";
import {
  createFpWalkState,
  createWalkRecorder,
  EMPTY_GAMEPAD_EDGE,
  fpStateToCameraBookmark,
  jumpToFloor,
  recordWalkSample,
  resolveFloorSupportZ,
  sampleGamepads,
  stepFpWalkthrough,
} from "./render3d/fpWalkthrough";
import { adaptiveTessellationTolerance, mergeFaceMeshes } from "./render3d/batchMesh";
import { importDxfAsync } from "./workers/computeClient";
import { handleComputeRequest } from "./workers/computeWorker";
import { buildDetailStampEntities, DETAIL_STAMP_KINDS } from "../bim/views/detailStamps";
import {
  getWorksetAssignments,
  hydrateWorkspaceStudios,
  serializeWorkspaceStudios,
  setWorksetAssignments,
} from "../state/workspaceStudiosStore";
import { parseGraph } from "./graph/graphText";
import type { EntityId } from "./scene/entity";

describe("Waves 14–17: Walkthrough 2.0, Batching, Worker IO, BIM Production & Graph Diagnostics", () => {
  it("Wave 14: stair step-up, level jump, PS Triangle bookmark, path recorder & face mesh merging", () => {
    const floors = [
      { minX: 0, minY: 0, maxX: 5000, maxY: 5000, topZ: 0 },
      { minX: 2000, minY: 0, maxX: 3000, maxY: 2000, topZ: 180 },
      { minX: 3000, minY: 0, maxX: 6000, maxY: 2000, topZ: 3600 },
    ];
    expect(resolveFloorSupportZ(2500, 1000, 0, floors, 528)).toBe(180);
    // 3600 mm floor is too high to step up from 0 mm directly, so viewer stays on ground floor 0
    expect(resolveFloorSupportZ(4000, 1000, 0, floors, 528)).toBe(0);
    // Outside all floors returns null
    expect(resolveFloorSupportZ(9000, 1000, 0, floors, 528)).toBe(null);

    let st = createFpWalkState({
      eye: { x: 2500, y: 1000, z: 1650 },
      target: { x: 2500, y: 4000, z: 1650 },
      unit: "millimeters",
      floorZ: 0,
      mode: "walk",
    });
    st = stepFpWalkthrough(
      st,
      { forward: 0.2, strafe: 0, vertical: 0, lookYawDelta: 0, lookPitchDelta: 0, lookYawRate: 0, lookPitchRate: 0, sprint: false },
      0.08,
      [],
      floors,
    );
    expect(st.floorZ).toBeGreaterThan(10);

    const jumped = jumpToFloor(st, 3600);
    expect(jumped.floorZ).toBe(3600);
    expect(jumped.position.z).toBeCloseTo(3600 + jumped.eyeHeight, 5);
    expect(jumped.mode).toBe("walk");

    // PS Triangle (buttons[3]) edge trigger
    const btns = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
    btns[3] = { pressed: true, touched: true, value: 1 };
    const pad = { id: "DualSense Wireless Controller (054c:0ce6)", connected: true, axes: [0, 0, 0, 0], buttons: btns } as unknown as Gamepad;
    const s1 = sampleGamepads([pad], EMPTY_GAMEPAD_EDGE);
    expect(s1.captureBookmarkPressed).toBe(true);
    const s2 = sampleGamepads([pad], s1.nextEdgeState);
    expect(s2.captureBookmarkPressed).toBe(false);

    // Path recorder deduplicates stationary samples
    const rec = createWalkRecorder("Demo");
    expect(recordWalkSample(rec, st, 55)).toBe(true);
    expect(recordWalkSample(rec, st, 55)).toBe(false);
    expect(recordWalkSample(rec, jumped, 55)).toBe(true);
    expect(rec.frames.length).toBe(2);
    expect(fpStateToCameraBookmark(jumped, "Shot1", 55).projection).toBe("perspective");

    // Low-power tessellation & face mesh merging
    expect(adaptiveTessellationTolerance(500, 1, true)).toBeGreaterThan(
      adaptiveTessellationTolerance(500, 1, false),
    );
    const merged = mergeFaceMeshes([
      { positions: new Float32Array(9), normals: new Float32Array(9), colors: new Float32Array(9), triangleCount: 1 },
      { positions: new Float32Array(18), normals: new Float32Array(18), colors: new Float32Array(18), triangleCount: 2 },
    ]);
    expect(merged?.triangleCount).toBe(3);
    expect(merged?.positions.length).toBe(27);
  });

  it("Wave 15: worker dispatcher & async DXF import remap IDs cleanly", async () => {
    const minDxf = [
      "0", "SECTION",
      "2", "ENTITIES",
      "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "100", "21", "0",
      "0", "ENDSEC",
      "0", "EOF",
    ].join("\n");
    const workerRes = await handleComputeRequest({ id: 9, kind: "importDxf", text: minDxf });
    expect(workerRes.ok).toBe(true);

    let seq = 100;
    const direct = await importDxfAsync(minDxf, () => ("m" + String(seq++)) as EntityId);
    expect(direct.entities.length).toBe(1);
    expect(direct.entities[0]!.id).toBe("m100");
  });

  it("Wave 16: detail stamps & Collab workset assignment persistence", () => {
    let id = 0;
    for (const kind of DETAIL_STAMP_KINDS) {
      const ents = buildDetailStampEntities(kind, { x: 0, y: 0 }, 400, 20, () => ("s" + String(id++)) as EntityId, "0");
      expect(ents.length).toBeGreaterThan(0);
    }

    const d = new Drawing("ws-test", "WS");
    setWorksetAssignments(d, [
      { id: "ws_1", area: "L1 Reading Floor", assignee: "Alex", status: "checkedOut" },
    ]);
    const snap = serializeWorkspaceStudios(d);
    const d2 = new Drawing("ws-test-2", "WS2");
    expect(hydrateWorkspaceStudios(d2, snap)).toBe(true);
    expect(getWorksetAssignments(d2)).toEqual([
      { id: "ws_1", area: "L1 Reading Floor", assignee: "Alex", status: "checkedOut" },
    ]);
  });

  it("Wave 17: Node Graph parse diagnostics expose node/wire counts and error lines", () => {
    const ok = parseGraph("");
    expect("problems" in ok).toBe(false);
    if (!("problems" in ok)) {
      expect(ok.graph.nodes.length).toBe(0);
      expect(ok.graph.wires.length).toBe(0);
    }
    const bad = parseGraph("not_a_real_node foo=bar");
    expect("problems" in bad).toBe(true);
    if ("problems" in bad) {
      expect(bad.problems[0]?.line).toBe(1);
      expect(bad.problems[0]?.key.length).toBeGreaterThan(0);
    }
  });
});
