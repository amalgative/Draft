import {
  Color,
  CubeReflectionMapping,
  CubeTexture,
  CubeUVReflectionMapping,
  EquirectangularReflectionMapping,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Texture,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLIP_PLANE,
  DEFAULT_SECTION_BOX,
  DEFAULT_SOLAR_STATE,
  LIGHTING_PRESETS,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import {
  createLightingController,
  fitShadowCameraParams,
  guardOrthographicBackground,
  isSkyboxBackgroundTexture,
} from "./setupLighting";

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

  it("detects skybox background textures and guards orthographic cameras against stale cube/equirectangular backgrounds", () => {
    const equirect = new Texture();
    equirect.mapping = EquirectangularReflectionMapping;
    const cubeUv = new Texture();
    cubeUv.mapping = CubeUVReflectionMapping;
    const cubeRef = new Texture();
    cubeRef.mapping = CubeReflectionMapping;
    const cubeTex = new CubeTexture();
    const uvPlane = new Texture();

    expect(isSkyboxBackgroundTexture(equirect)).toBe(true);
    expect(isSkyboxBackgroundTexture(cubeUv)).toBe(true);
    expect(isSkyboxBackgroundTexture(cubeRef)).toBe(true);
    expect(isSkyboxBackgroundTexture(cubeTex)).toBe(true);
    expect(isSkyboxBackgroundTexture(uvPlane)).toBe(false);
    expect(isSkyboxBackgroundTexture(new Color(0xffffff))).toBe(false);

    const scene = new Scene();
    const ortho = new OrthographicCamera();
    const persp = new PerspectiveCamera();

    // Perspective camera keeps the skybox texture untouched.
    scene.background = equirect;
    expect(guardOrthographicBackground(scene, persp, 0xf8fafc)).toBe(false);
    expect(scene.background).toBe(equirect);

    // Orthographic camera strips stale skybox textures to a flat background Color.
    for (const tex of [equirect, cubeUv, cubeRef, cubeTex]) {
      scene.background = tex;
      expect(guardOrthographicBackground(scene, ortho, 0xf8fafc)).toBe(true);
      expect(scene.background).toBeInstanceOf(Color);
      expect((scene.background as unknown as Color).getHex()).toBe(0xf8fafc);
    }

    // Standard UV gradient textures are unaffected under orthographic projection.
    scene.background = uvPlane;
    expect(guardOrthographicBackground(scene, ortho, 0xf8fafc)).toBe(false);
    expect(scene.background).toBe(uvPlane);
  });

  it("fits directional shadow camera bounds to scene extents and sets Z-up skybox rotation", () => {
    const empty = fitShadowCameraParams(null);
    expect(empty.halfExtent).toBe(25);
    expect(empty.far).toBe(500);

    const large = fitShadowCameraParams({
      minX: 0,
      minY: 0,
      minZ: 0,
      maxX: 1000,
      maxY: 1000,
      maxZ: 400,
    });
    expect(large.halfExtent).toBeGreaterThan(800);
    expect(large.far).toBeGreaterThan(large.halfExtent * 4);
    expect(large.center).toEqual([500, 500, 200]);

    const { scene, controller } = makeController(0xf8fafc);
    controller.apply(makeRig({ envRotationDeg: 90 }));
    expect(scene.backgroundRotation.x).toBeCloseTo(Math.PI / 2, 5);
    expect(scene.backgroundRotation.y).toBeCloseTo(Math.PI / 2, 5);
    expect(scene.environmentRotation.x).toBeCloseTo(Math.PI / 2, 5);
    controller.dispose();
  });
});
