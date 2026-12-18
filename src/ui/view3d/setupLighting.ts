import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import {
  clipPlaneVector,
  iblPaletteForPreset,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";

export interface CreateLightingOptions {
  readonly scene: Scene;
  readonly renderer: WebGLRenderer;
  readonly background: number;
  readonly getBasePbrMaterials: () => readonly MeshStandardMaterial[];
  readonly getClippedMaterials: () => readonly Material[];
  readonly getLineMaterials: () => readonly { clippingPlanes: Plane[] | null }[];
  readonly getCustomPbrMaterials: () => readonly MeshStandardMaterial[];
}

export interface LightingController {
  readonly headlight: DirectionalLight;
  readonly fillLight: DirectionalLight;
  readonly getActiveClipPlanes: () => Plane[];
  readonly apply: (rig: LightingRigState) => void;
  readonly dispose: () => void;
}

/**
 * Create the 3D viewport's camera-rigged key/fill lights, procedural PMREM
 * environment generator, and section clipping plane state.
 */
export function createLightingController(opts: CreateLightingOptions): LightingController {
  const { scene, renderer, background } = opts;

  // There are no user-placed scene lights in Draft (§16.17): these define "shaded".
  const ambient = new AmbientLight(0xffffff, 0.85);
  const headlight = new DirectionalLight(0xffffff, 1.9);
  const hemisphere = new HemisphereLight(0xffffff, 0x333740, 0);
  const fillLight = new DirectionalLight(0xdbeafe, 0);
  const groundGeo = new PlaneGeometry(200000, 200000);
  const groundMat = new ShadowMaterial({ opacity: 0.24, depthWrite: false });
  const groundMesh = new Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.visible = false;
  groundMesh.renderOrder = -1;
  groundMesh.position.set(0, 0, -0.05);
  scene.add(ambient, headlight, hemisphere, fillLight, groundMesh);

  const sectionPlane = new Plane(new Vector3(0, 0, -1), 0);
  let activeClipPlanes: Plane[] = [];
  let pmrem: PMREMGenerator | null = null;
  let envRt: WebGLRenderTarget | null = null;
  let envPreset: string | null = null;

  const syncIbl = (rig: LightingRigState): void => {
    const basePbr = opts.getBasePbrMaterials();
    if (!rig.pbrEnabled || !rig.iblEnabled) {
      scene.environment = null;
      for (const m of basePbr) m.envMapIntensity = 0;
      return;
    }
    if (envPreset !== rig.preset) {
      envRt?.dispose();
      envRt = null;
      try {
        pmrem ??= new PMREMGenerator(renderer);
        const pal = iblPaletteForPreset(rig.preset);
        const envScene = new Scene();
        const roomGeo = new BoxGeometry(10, 10, 10);
        const roomMat = new MeshBasicMaterial({ color: pal.wall, side: BackSide });
        const ceilingMat = new MeshBasicMaterial({ color: pal.ceiling, side: BackSide });
        const floorMat = new MeshBasicMaterial({ color: pal.floor, side: BackSide });
        const room = new Mesh(roomGeo, [roomMat, roomMat, ceilingMat, floorMat, roomMat, roomMat]);
        const panelGeo = new BoxGeometry(3.5, 0.2, 3.5);
        const stripGeo = new BoxGeometry(5.5, 0.25, 0.8);
        const keyMat = new MeshBasicMaterial({ color: pal.keyPanel });
        const fillMat = new MeshBasicMaterial({ color: pal.fillPanel });
        const rimMat = new MeshBasicMaterial({ color: pal.rimPanel });
        const horizonMat = new MeshBasicMaterial({ color: pal.horizon });
        const keyPanel = new Mesh(panelGeo, keyMat);
        keyPanel.position.set(2.5, 3.8, 2);
        const fillPanel = new Mesh(panelGeo, fillMat);
        fillPanel.position.set(-2.5, 2.5, -2.5);
        const rimPanel = new Mesh(stripGeo, rimMat);
        rimPanel.position.set(0, 3.2, -3.9);
        const horizonBand = new Mesh(stripGeo, horizonMat);
        horizonBand.position.set(-3.9, 0.2, 0);
        horizonBand.rotation.y = Math.PI / 2;
        envScene.add(room, keyPanel, fillPanel, rimPanel, horizonBand);
        envRt = pmrem.fromScene(envScene, 0.04);
        roomGeo.dispose();
        roomMat.dispose();
        ceilingMat.dispose();
        floorMat.dispose();
        panelGeo.dispose();
        stripGeo.dispose();
        keyMat.dispose();
        fillMat.dispose();
        rimMat.dispose();
        horizonMat.dispose();
        envPreset = rig.preset;
      } catch {
        envRt = null;
      }
    }
    scene.environment = envRt?.texture ?? null;
    for (const m of basePbr) m.envMapIntensity = rig.iblIntensity;
  };

  const apply = (rig: LightingRigState): void => {
    ambient.intensity = rig.ambientIntensity;
    hemisphere.color.setHex(rig.hemisphereSky);
    hemisphere.groundColor.setHex(rig.hemisphereGround);
    hemisphere.intensity = rig.hemisphereIntensity;
    headlight.color.setHex(rig.keyColor);
    headlight.intensity = rig.keyIntensity;
    headlight.castShadow = rig.shadowsEnabled;
    headlight.shadow.radius = rig.shadowRadius;
    headlight.shadow.bias = rig.shadowBias;
    headlight.shadow.normalBias = rig.shadowNormalBias;
    fillLight.color.setHex(rig.fillColor);
    fillLight.intensity = rig.fillIntensity;
    for (const m of opts.getBasePbrMaterials()) {
      m.roughness = rig.defaultRoughness;
      m.metalness = rig.defaultMetalness;
    }
    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = rig.shadowsEnabled;
    }
    groundMesh.visible = rig.pbrEnabled && rig.shadowsEnabled && rig.groundPlane;
    if ("toneMappingExposure" in renderer) {
      (renderer as unknown as { toneMappingExposure: number }).toneMappingExposure = rig.exposure;
    }
    syncIbl(rig);
    scene.background =
      rig.pbrEnabled && rig.iblEnabled && rig.environmentBackground && envRt?.texture
        ? envRt.texture
        : new Color(background);
    const cv = clipPlaneVector(rig.clipPlane);
    renderer.localClippingEnabled = cv !== null;
    if (cv) sectionPlane.setComponents(cv.normal[0], cv.normal[1], cv.normal[2], cv.constant);
    activeClipPlanes = cv ? [sectionPlane] : [];
    for (const m of opts.getClippedMaterials()) {
      m.clippingPlanes = activeClipPlanes;
      m.needsUpdate = true;
    }
    for (const mat of opts.getCustomPbrMaterials()) {
      mat.clippingPlanes = activeClipPlanes;
      mat.envMapIntensity = rig.pbrEnabled && rig.iblEnabled ? rig.iblIntensity : 0;
      mat.needsUpdate = true;
    }
    for (const lm of opts.getLineMaterials()) {
      lm.clippingPlanes = activeClipPlanes;
    }
  };

  const dispose = (): void => {
    groundGeo.dispose();
    groundMat.dispose();
    envRt?.dispose();
    pmrem?.dispose();
  };

  return {
    headlight,
    fillLight,
    getActiveClipPlanes: () => activeClipPlanes,
    apply,
    dispose,
  };
}
