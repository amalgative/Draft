import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import {
  adaptiveTessellationTolerance,
  partitionInstancedSolids,
} from "./batchMesh";
import {
  addSceneLight,
  clearSceneLights,
  getLightingState,
  removeSceneLight,
  resetLightingStateForTests,
  updateSceneLight,
} from "./lightingRig";
import {
  applyRenderPreset,
  buildRenderPreset,
  parseRenderPreset,
  serializeRenderPreset,
} from "./renderPreset";

afterEach(() => {
  resetLightingStateForTests();
});

function makeBox(id: string, x: number, y: number, z = 0): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { x, y },
    rotation: 0,
    ...(z !== 0 ? { elevation: z } : {}),
    primitive: {
      kind: "extrusion",
      profileId: "shared-box",
      loop: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      height: 500,
    },
  };
}

describe("Phase 3 — 3D perf batching & Render 3.0 scene lights", () => {
  it("scales tessellation tolerance gently for large entity counts", () => {
    expect(adaptiveTessellationTolerance(500, 1)).toBe(1);
    expect(adaptiveTessellationTolerance(2500, 1)).toBe(2);
    expect(adaptiveTessellationTolerance(6000, 1)).toBe(4);
  });

  it("partitions 5,000 repeated identical solids into 1 instanced group with packed 4×4 matrices", () => {
    const solids: SolidEntity[] = [];
    for (let i = 0; i < 5000; i++) {
      solids.push(makeBox(`b${i}`, (i % 100) * 200, Math.floor(i / 100) * 200, i % 5));
    }
    const { instanced, remainder } = partitionInstancedSolids(solids, 4);
    expect(remainder).toHaveLength(0);
    expect(instanced).toHaveLength(1);
    const grp = instanced[0]!;
    expect(grp.instances).toHaveLength(5000);
    expect(grp.matrices.length).toBe(5000 * 16);
    // Translation of instance 1 is stored in columns 12,13,14
    expect(grp.matrices[16 + 12]).toBe(200);
    expect(grp.matrices[16 + 13]).toBe(0);
    expect(grp.matrices[16 + 14]).toBe(1);
  });

  it("manages interior point/spot/area scene lights and persists them in .amren presets", () => {
    const pt = addSceneLight("point", { x: 1000, y: 2000, z: 2800, intensity: 15 });
    const sp = addSceneLight("spot", { x: 3000, y: 1000, z: 3000, angleDeg: 40 });
    const ar = addSceneLight("area", { x: 2000, y: 2000, z: 2900 });
    expect(getLightingState().sceneLights).toHaveLength(3);

    updateSceneLight(pt.id, { intensity: 24, enabled: false });
    const afterUpdate = getLightingState().sceneLights.find((l) => l.id === pt.id)!;
    expect(afterUpdate.intensity).toBe(24);
    expect(afterUpdate.enabled).toBe(false);

    const preset = buildRenderPreset("int-1", "Interior", getLightingState());
    const parsed = parseRenderPreset(serializeRenderPreset(preset));
    expect(parsed.ok).toBe(true);
    clearSceneLights();
    expect(getLightingState().sceneLights).toHaveLength(0);
    if (parsed.ok) {
      applyRenderPreset(parsed.preset);
      expect(getLightingState().sceneLights).toHaveLength(3);
      expect(getLightingState().sceneLights.find((l) => l.id === sp.id)?.angleDeg).toBe(40);
      expect(getLightingState().sceneLights.find((l) => l.id === ar.id)?.kind).toBe("area");
    }

    removeSceneLight(sp.id);
    expect(getLightingState().sceneLights).toHaveLength(2);
  });
});
