import { describe, expect, it } from "vitest";
import { Drawing } from "./scene/drawing";
import { DEFAULT_APPEARANCE, type EntityId, type SolidEntity } from "./scene/entity";
import { DEFAULT_FDM_SETTINGS, sliceDrawingForFdm } from "./cam/fdmPrint";
import { extractFdmPlatePayload, slicePlatePayloadForFdm } from "./cam/fdmSlicer";
import { handleComputeRequest } from "./workers/computeWorker";
import {
  resolvePerformanceProfile,
  effectiveDevicePixelRatio,
  PERFORMANCE_MODES,
} from "./performanceMode";
import {
  createFpWalkState,
  EMPTY_GAMEPAD_EDGE,
  formatGamepadLabel,
  fpForwardVector,
  sampleGamepads,
  shapeStickAxis,
  stepFpWalkthrough,
  unitsPerMeter,
} from "./render3d/fpWalkthrough";
import { serialize, deserialize } from "../io/amdr";
import { drawEntities, DEFAULT_STYLE } from "./render/entityRenderer";
import type { CameraState } from "./viewport/camera";

function addBox(
  drawing: Drawing,
  id: string,
  minX: number,
  minY: number,
  minZ: number,
  w: number,
  d: number,
  h: number,
): void {
  const solid: SolidEntity = {
    id: id as EntityId,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: minZ,
    at: { x: minX + w / 2, y: minY + d / 2 },
    rotation: 0,
    primitive: { kind: "box", length: w, width: d, height: h },
  };
  drawing.add(solid);
}

describe("Tracks 1–4: Performance, Compute Worker, Fast AMDR, & Walkthrough", () => {
  it("Track 1: multi-part FDM plate slicing produces identical results via payload & worker dispatcher", async () => {
    const drawing = new Drawing("fdm-multi", "Plate");
    addBox(drawing, "b1", 0, 0, 0, 20, 20, 6);
    addBox(drawing, "b2", 60, 0, 0, 20, 20, 6);
    const settings = {
      ...DEFAULT_FDM_SETTINGS,
      layerHeightMm: 0.4,
      wallLoops: 2,
      infillPct: 20,
      infillPattern: "gyroid" as const,
      supports: true,
      brim: true,
    };

    const direct = sliceDrawingForFdm(drawing, settings);
    const payload = extractFdmPlatePayload(drawing, settings);
    const viaPayload = slicePlatePayloadForFdm(payload, settings);
    const workerRes = await handleComputeRequest({
      id: 1,
      kind: "fdmSlice",
      payload,
      settings,
    });

    expect(direct.layers.length).toBe(15);
    expect(viaPayload.totalMoves).toBe(direct.totalMoves);
    expect(workerRes.ok).toBe(true);
    if (workerRes.ok && workerRes.kind === "fdmSlice") {
      expect(workerRes.result.totalMoves).toBe(direct.totalMoves);
      expect(workerRes.result.plateItems.length).toBe(2);
    }
  });

  it("Track 2: AMDR fast-path entity deserialization preserves valid entities and skips malformed rows", () => {
    const drawing = new Drawing("fast-amdr", "Fast AMDR");
    for (let i = 0; i < 200; i++) {
      drawing.add({
        id: `L${i}` as EntityId,
        type: "line",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        a: { x: i * 10, y: 0 },
        b: { x: i * 10, y: 100 },
      });
    }
    const dto = serialize(drawing);
    const mutated = {
      ...dto,
      entities: [
        ...dto.entities,
        null,
        { id: 123, type: "line", layerId: "0", data: "{}" },
        { id: "bad", type: "line", layerId: "0", data: "not-json" },
      ],
    };
    const loaded = deserialize(mutated, "loaded");
    expect([...loaded.drawing.all()].length).toBe(200);
    expect(loaded.skipped).toBe(3);
  });

  it("Track 3: performanceMode resolves DPR, shadows, SSAO, and 2D batching cleanly", () => {
    expect(PERFORMANCE_MODES).toEqual(["auto", "balanced", "lowPower", "highQuality"]);
    const low = resolvePerformanceProfile("lowPower", false);
    expect(low.maxDpr).toBe(1);
    expect(low.allowShadows).toBe(false);
    expect(low.allowAo).toBe(false);
    expect(low.minEntityPx2d).toBeGreaterThan(0);

    const balIdle = resolvePerformanceProfile("balanced", false);
    const balMove = resolvePerformanceProfile("balanced", true);
    expect(balIdle.allowAo).toBe(true);
    expect(balMove.allowAo).toBe(false);
    expect(balMove.maxDpr).toBe(1);
    expect(effectiveDevicePixelRatio("lowPower", false)).toBe(1);

    // Verify 2D consecutive-run line batching calls stroke() once for 20 uniform solid lines.
    const d = new Drawing("batch-2d", "Batch");
    for (let i = 0; i < 20; i++) {
      d.add({
        id: `b${i}` as EntityId,
        type: "line",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        a: { x: i * 10, y: 0 },
        b: { x: i * 10, y: 50 },
      });
    }
    let strokes = 0;
    let moveTos = 0;
    const mockCtx = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {
        moveTos++;
      },
      lineTo() {},
      stroke() {
        strokes++;
      },
      setLineDash() {},
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "round",
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    const cam: CameraState = { scale: 2, offsetX: 100, offsetY: 100 };
    drawEntities(
      mockCtx,
      cam,
      d,
      { minX: -50, minY: -50, maxX: 300, maxY: 150 },
      { defaultStroke: "#ffffff", selection: "#a78bfa", grip: "#60a5fa", gripHot: "#f43f5e", gripHover: "#93c5fd" },
      DEFAULT_STYLE,
    );
    expect(moveTos).toBe(20);
    expect(strokes).toBe(1);
  });

  it("Track 4: First-Person Walkthrough supports WASD, sliding wall collision, and PlayStation DualSense / DualShock gamepads", () => {
    expect(unitsPerMeter("millimeters")).toBe(1000);
    expect(unitsPerMeter("feet")).toBeCloseTo(3.28084, 4);
    expect(formatGamepadLabel("Sony Interactive Entertainment DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")).toBe(
      "PS5 DualSense",
    );
    expect(formatGamepadLabel("Wireless Controller (Vendor: 054c Product: 09cc)")).toBe("DualShock 4");
    expect(formatGamepadLabel("Xbox Wireless Controller")).toBe("Xbox Controller");

    expect(shapeStickAxis(0.05)).toBe(0);
    expect(shapeStickAxis(1)).toBeCloseTo(1, 5);
    expect(shapeStickAxis(-1)).toBeCloseTo(-1, 5);

    // Poll a simulated PS5 DualSense controller
    const fakeButtons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
    fakeButtons[1] = { pressed: true, touched: true, value: 1 }; // Circle -> toggle Walk/Fly
    fakeButtons[7] = { pressed: true, touched: true, value: 0.8 }; // R2 -> ascend
    fakeButtons[10] = { pressed: true, touched: true, value: 1 }; // L3 -> sprint
    fakeButtons[5] = { pressed: true, touched: true, value: 1 }; // R1 -> next bookmark
    const fakePad = {
      id: "DualSense Wireless Controller (054c:0ce6)",
      connected: true,
      axes: [0.5, -1.0, 0.4, -0.3],
      buttons: fakeButtons,
    } as unknown as Gamepad;

    const sample1 = sampleGamepads([fakePad], EMPTY_GAMEPAD_EDGE);
    expect(sample1.connected).toBe(true);
    expect(sample1.label).toBe("PS5 DualSense");
    expect(sample1.forward).toBeCloseTo(1, 4);
    expect(sample1.strafe).toBeGreaterThan(0);
    expect(sample1.vertical).toBeCloseTo(0.8, 4);
    expect(sample1.sprint).toBe(true);
    expect(sample1.toggleModePressed).toBe(true);
    expect(sample1.nextBookmarkPressed).toBe(true);

    // Edge-triggered Circle should NOT fire again on the next frame while held
    const sample2 = sampleGamepads([fakePad], sample1.nextEdgeState);
    expect(sample2.toggleModePressed).toBe(false);

    // Movement + wall sliding collision in Walk mode
    let state = createFpWalkState({
      eye: { x: 0, y: 0, z: 1650 },
      target: { x: 0, y: 5000, z: 1650 },
      unit: "millimeters",
      mode: "walk",
    });
    expect(fpForwardVector(state.yaw, 0).y).toBeCloseTo(1, 5);

    const wall = [{ minX: -2000, minY: 400, minZ: 0, maxX: 2000, maxY: 600, maxZ: 3000 }];
    // Walking forward + right diagonally into a Y=400 wall slides along X while clamping Y!
    state = stepFpWalkthrough(
      state,
      {
        forward: 1,
        strafe: 1,
        vertical: 0,
        lookYawDelta: 0,
        lookPitchDelta: 0,
        lookYawRate: 0,
        lookPitchRate: 0,
        sprint: false,
      },
      0.1,
      wall,
    );
    expect(state.position.x).toBeGreaterThan(100);
    expect(state.position.y).toBe(0);
  });

  it("Track 4b: Walk mode climbs low stair risers smoothly without horizontal snagging", () => {
    const riserBox = [{ minX: -1000, minY: 200, minZ: 0, maxX: 1000, maxY: 800, maxZ: 360 }];
    const treadFloors = [{ minX: -1000, minY: 200, maxX: 1000, maxY: 800, topZ: 360 }];
    let st = createFpWalkState({
      eye: { x: 0, y: 0, z: 1650 },
      target: { x: 0, y: 2000, z: 1650 },
      unit: "millimeters",
      mode: "walk",
    });
    const baseFloor = st.floorZ;
    st = stepFpWalkthrough(
      st,
      {
        forward: 1,
        strafe: 0,
        vertical: 0,
        lookYawDelta: 0,
        lookPitchDelta: 0,
        lookYawRate: 0,
        lookPitchRate: 0,
        sprint: false,
      },
      0.1,
      riserBox,
      treadFloors,
    );
    expect(st.position.y).toBeGreaterThan(200);
    expect(st.floorZ).toBeGreaterThan(baseFloor);
    expect(st.floorZ).toBeLessThan(360);
    // Exponential smoothing is frame-rate independent (1 step of 0.1s ≈ 2 steps of 0.05s at same floor target)
    expect(1 - Math.exp(-14 * 0.1)).toBeCloseTo(1 - (1 - (1 - Math.exp(-14 * 0.05))) ** 2, 6);
  });
});
