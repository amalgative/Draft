import { Color, EquirectangularReflectionMapping, Scene, Texture, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLIP_PLANE,
  DEFAULT_SECTION_BOX,
  DEFAULT_SOLAR_STATE,
  LIGHTING_PRESETS,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import { createLightingController } from "./setupLighting";

function makeRig(patch: Partial<LightingRigState> = {}): LightingRigState {
  return {
    ...LIGHTING_PRESETS.daylight,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    solar: { ...DEFAULT_SOLAR_STATE },
    sectionBox: { ...DEFAULT_SECTION_BOX },
    sceneLights: [],
    ...patch,
  };
}

function makeController(bgHex = 0xf4f5f7) {
  const scene = new Scene();
  const renderer = { shadowMap: { enabled: false }, localClippingEnabled: false } as unknown as WebGLRenderer;
  const controller = createLightingController({
    scene,
    renderer,
    background: bgHex,
    getBackground: () => bgHex,
    getBasePbrMaterials: () => [],
    getClippedMaterials: () => [],
    getLineMaterials: () => [],
    getCustomPbrMaterials: () => [],
  });
  return { scene, controller };
}

describe("setupLighting — orthographic skybox cube guard", () => {
  it("keeps theme background Color in Daylight preset when backdropMode is 'theme' and projection is orthographic", () => {
    const { scene, controller } = makeController(0xf8fafc);
    controller.apply(makeRig({ preset: "daylight", skyMode: "physicalSky", backdropMode: "theme", projection: "orthographic" }));
    expect(scene.background).toBeInstanceOf(Color);
    expect((scene.background as Color).getHex()).toBe(0xf8fafc);
    controller.dispose();
  });

  it("does not assign an EquirectangularReflectionMapping texture in orthographic sky mode", () => {
    const { scene, controller } = makeController(0xf8fafc);
    controller.apply(makeRig({ preset: "daylight", skyMode: "physicalSky", backdropMode: "sky", projection: "orthographic" }));
    if (scene.background instanceof Texture) {
      expect(scene.background.mapping).not.toBe(EquirectangularReflectionMapping);
    } else {
      expect(scene.background).toBeInstanceOf(Color);
    }
    controller.dispose();
  });

  it("does not assign a cube/PMREM environment texture as background in orthographic mode", () => {
    const { scene, controller } = makeController(0x1e2228);
    controller.apply(makeRig({ preset: "studio", pbrEnabled: true, iblEnabled: true, environmentBackground: true, backdropMode: "theme", projection: "orthographic" }));
    if (scene.background instanceof Texture) {
      expect(scene.background.mapping).not.toBe(EquirectangularReflectionMapping);
    } else {
      expect(scene.background).toBeInstanceOf(Color);
    }
    controller.dispose();
  });

  it("supports solid and gradient backdrop modes directly", () => {
    const { scene, controller } = makeController(0x111111);
    controller.apply(makeRig({ backdropMode: "solid", backdropColor: 0x224466 }));
    expect(scene.background).toBeInstanceOf(Color);
    expect((scene.background as Color).getHex()).toBe(0x224466);

    controller.apply(makeRig({ backdropMode: "gradient", backdropTopColor: 0x112233, backdropColor: 0xddeeff }));
    expect(scene.background).toBeDefined();
    controller.dispose();
  });
});
