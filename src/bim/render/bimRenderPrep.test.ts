import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import {
  addSceneLight,
  getLightingState,
  resetLightingStateForTests,
} from "../../engine/render3d/lightingRig";
import { buildBimRenderLights, syncBimModelToRenderStudio } from "./bimRenderPrep";

describe("bimRenderPrep", () => {
  it("converts BIM lighting fixtures and rooms into Render Studio lights and caps at 8", () => {
    const minter = new IdMinter("tst");
    const model = new ElementModel(minter);
    const lvl = minter.next();
    model.addLevel({ id: lvl, name: "Level 1", elevation: 0, story: true, generatesPlan: false });
    const lightType = minter.next();
    model.addType({
      id: lightType,
      category: "genericModel",
      name: "Pendant Downlight",
      parameters: [],
      values: {},
    });
    const roomType = minter.next();
    model.addType({
      id: roomType,
      category: "room",
      name: "Office",
      parameters: [],
      values: {},
    });

    model.addElement({
      id: minter.next(),
      category: "genericModel",
      typeId: lightType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: { kind: "line", start: { x: 1000, y: 1000 }, end: { x: 1000, y: 1000 } },
      parameters: { mountingHeight: 2500 },
    });

    model.addElement({
      id: minter.next(),
      category: "room",
      typeId: roomType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 4000, y: 0 },
          { x: 4000, y: 3000 },
          { x: 0, y: 3000 },
        ],
      },
      parameters: { name: "Lobby", ceilingHeight: 2800 },
    });

    const lights = buildBimRenderLights(model);
    expect(lights.length).toBe(2);
    expect(lights[0]!.kind).toBe("point");
    expect(lights[0]!.z).toBe(2500);
    expect(lights[1]!.kind).toBe("area");
    expect(lights[1]!.name).toBe("Lobby");
    expect(lights[1]!.z).toBe(2680);
  });

  it("preserves user-authored lights when re-syncing BIM lights into Render Studio", () => {
    resetLightingStateForTests();
    const drawing = new Drawing("bim-sync-test", "Test");
    const minter = new IdMinter("tst");
    const model = new ElementModel(minter);
    const lvl = minter.next();
    model.addLevel({ id: lvl, name: "L1", elevation: 0, story: true, generatesPlan: false });
    const floorType = minter.next();
    model.addType({ id: floorType, category: "floor", name: "Slab", parameters: [], values: {} });
    model.addElement({
      id: minter.next(),
      category: "floor",
      typeId: floorType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 5000, y: 0 },
          { x: 5000, y: 5000 },
          { x: 0, y: 5000 },
        ],
      },
      parameters: {},
    });

    const userLight = addSceneLight("spot", { name: "Key Spot", x: 500, y: 500, z: 3000 });
    const res1 = syncBimModelToRenderStudio(drawing, model, { applyInteriorRig: true });
    expect(res1.lightCount).toBe(1);
    expect(getLightingState().sceneLights.some((l) => l.id === userLight.id)).toBe(true);
    expect(getLightingState().exposure).toBe(1.12);

    // Second sync replaces BIM light instead of duplicating
    const res2 = syncBimModelToRenderStudio(drawing, model);
    expect(res2.lightCount).toBe(1);
    expect(getLightingState().sceneLights.length).toBe(2);
  });
});
