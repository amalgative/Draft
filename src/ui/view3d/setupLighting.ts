import {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  Box3,
  Box3Helper,
  BoxGeometry,
  type Camera,
  CanvasTexture,
  Color,
  CubeReflectionMapping,
  CubeUVReflectionMapping,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  FogExp2,
  FrontSide,
  Group,
  HemisphereLight,
  IncrementWrapStencilOp,
  DecrementWrapStencilOp,
  KeepStencilOp,
  LinearFilter,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoToneMapping,
  NotEqualStencilFunc,
  AlwaysStencilFunc,
  RGBAFormat,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  ReinhardToneMapping,
  Scene,
  ShadowMaterial,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { getCustomPathTraceHdr } from "../../engine/render3d/pathTracer/hdrDecode";

/**
 * True when `bg` is a texture mapping that causes Three.js `WebGLBackground`
 * to render its internal `BoxGeometry(1, 1, 1)` skybox mesh. Under an
 * `OrthographicCamera`, that unit cube has no perspective divide and draws as
 * a literal 1×1×1 box in the center of the viewport.
 */
export function isSkyboxBackgroundTexture(bg: unknown): boolean {
  if (!(bg instanceof Texture)) return false;
  const anyTex = bg as Texture & { isCubeTexture?: boolean };
  return (
    Boolean(anyTex.isCubeTexture) ||
    bg.mapping === EquirectangularReflectionMapping ||
    bg.mapping === CubeReflectionMapping ||
    bg.mapping === CubeUVReflectionMapping
  );
}

/**
 * Safety invariant called right before rendering: if the active camera is not
 * perspective and `scene.background` is still a cube/equirectangular skybox
 * texture (e.g. stale state from another pane or a projection transition),
 * replace it with a plain background `Color` so the 1×1×1 skybox cube never renders.
 */
/**
 * Compute orthographic shadow-camera extents from scene bounds so directional
 * shadows cover the whole model instead of Three.js's default [-5, 5] box.
 */
export function fitShadowCameraParams(bounds: BoxBounds3D | null): {
  readonly halfExtent: number;
  readonly near: number;
  readonly far: number;
  readonly center: readonly [number, number, number];
} {
  if (!bounds) {
    return { halfExtent: 25, near: 0.1, far: 500, center: [0, 0, 0] };
  }
  const sx = Math.max(0, bounds.maxX - bounds.minX);
  const sy = Math.max(0, bounds.maxY - bounds.minY);
  const sz = Math.max(0, bounds.maxZ - bounds.minZ);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const radius = Math.max(10, 0.5 * Math.hypot(sx, sy, sz) * 1.15);
  return {
    halfExtent: radius,
    near: 0.1,
    far: Math.max(500, radius * 8),
    center: [cx, cy, cz],
  };
}

const DEFAULT_SHADOW_MAP_SIZE = 1024;

function syncDirectionalShadowCamera(
  light: DirectionalLight,
  bounds: BoxBounds3D | null,
  mapSize = DEFAULT_SHADOW_MAP_SIZE,
): void {
  const shadow = light.shadow;
  if (!shadow) return;
  const params = fitShadowCameraParams(bounds);
  const cam = shadow.camera;
  if (cam) {
    cam.left = -params.halfExtent;
    cam.right = params.halfExtent;
    cam.top = params.halfExtent;
    cam.bottom = -params.halfExtent;
    cam.near = params.near;
    cam.far = params.far;
    if (typeof cam.updateProjectionMatrix === "function") {
      cam.updateProjectionMatrix();
    }
  }
  if (shadow.mapSize && (shadow.mapSize.x !== mapSize || shadow.mapSize.y !== mapSize)) {
    shadow.mapSize.set(mapSize, mapSize);
    if (shadow.map) {
      shadow.map.dispose();
      shadow.map = null;
    }
  }
}

export function guardOrthographicBackground(
  scene: Scene,
  camera: Camera,
  fallbackBgHex: number,
): boolean {
  if ((camera as Camera & { isPerspectiveCamera?: boolean }).isPerspectiveCamera) {
    return false;
  }
  if (!isSkyboxBackgroundTexture(scene.background)) {
    return false;
  }
  scene.background = new Color(fallbackBgHex);
  return true;
}
import {
  clipPlaneVector,
  effectiveSectionBoxForCamera,
  iblPaletteForPreset,
  sectionBoxPlanes,
  type BoxBounds3D,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import { solarPosition } from "../../engine/render3d/solarCalc";

export interface CreateLightingOptions {
  readonly scene: Scene;
  readonly renderer: WebGLRenderer;
  readonly background: number;
  readonly getBackground?: () => number;
  readonly getBasePbrMaterials: () => readonly MeshStandardMaterial[];
  readonly getClippedMaterials: () => readonly Material[];
  readonly getLineMaterials: () => readonly { clippingPlanes: Plane[] | null }[];
  readonly getCustomPbrMaterials: () => readonly MeshStandardMaterial[];
  readonly getSceneBounds?: () => BoxBounds3D | null;
  readonly getCameraDirection?: () => { readonly x: number; readonly y: number; readonly z: number } | null;
  readonly getSolidMeshes?: () => readonly Mesh[];
  readonly getAllowShadows?: () => boolean;
  readonly onAsyncEnvLoaded?: () => void;
}

export interface LightingController {
  readonly headlight: DirectionalLight;
  readonly fillLight: DirectionalLight;
  readonly getActiveClipPlanes: () => Plane[];
  readonly markShadowsDirty: () => void;
  readonly apply: (rig: LightingRigState) => void;
  readonly dispose: () => void;
}

/**
 * Create the 3D viewport's camera-rigged key/fill lights, procedural PMREM
 * environment generator, and section clipping plane state.
 */
export function createLightingController(opts: CreateLightingOptions): LightingController {
  const { scene, renderer, background, getBackground } = opts;
  const resolveBg = () => (getBackground ? getBackground() : background);

  // There are no user-placed scene lights in Draft (§16.17): these define "shaded".
  const ambient = new AmbientLight(0xffffff, 0.85);
  const headlight = new DirectionalLight(0xffffff, 1.9);
  const hemisphere = new HemisphereLight(0xffffff, 0x333740, 0);
  const fillLight = new DirectionalLight(0xdbeafe, 0);
  const groundGeo = new PlaneGeometry(200000, 200000);
  const groundMat = new ShadowMaterial({ opacity: 0.3, depthWrite: false });
  const solidGroundMats = new Map<string, MeshStandardMaterial>();
  const getSolidGroundMaterial = (style: string): MeshStandardMaterial => {
    const existing = solidGroundMats.get(style);
    if (existing) return existing;
    const spec: Record<string, { color: number; roughness: number; metalness: number }> = {
      grass: { color: 0x3f6b3c, roughness: 0.94, metalness: 0.0 },
      plaza: { color: 0x9ca3af, roughness: 0.86, metalness: 0.04 },
      gravel: { color: 0x78716c, roughness: 0.96, metalness: 0.0 },
      waterfront: { color: 0x1d4e68, roughness: 0.14, metalness: 0.32 },
      studio: { color: 0x334155, roughness: 0.82, metalness: 0.05 },
    };
    const s = spec[style] ?? spec.studio!;
    const mat = new MeshStandardMaterial({
      color: s.color,
      roughness: s.roughness,
      metalness: s.metalness,
      side: DoubleSide,
    });
    solidGroundMats.set(style, mat);
    return mat;
  };
  const groundMesh = new Mesh<PlaneGeometry, Material>(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.visible = false;
  groundMesh.renderOrder = -1;
  groundMesh.position.set(0, 0, -0.05);
  groundMesh.userData.noPathTrace = true;
  const sceneLightsGroup = new Group();
  scene.add(ambient, headlight, hemisphere, fillLight, groundMesh, sceneLightsGroup);

  const syncSceneLights = (rig: LightingRigState) => {
    while (sceneLightsGroup.children.length > 0) {
      const child = sceneLightsGroup.children.pop()!;
      if ("dispose" in child && typeof (child as { dispose?: () => void }).dispose === "function") {
        (child as { dispose: () => void }).dispose();
      }
    }
    for (const l of rig.sceneLights) {
      if (!l.enabled) continue;
      if (l.kind === "spot") {
        const sp = new SpotLight(
          l.color,
          l.intensity,
          l.distance,
          ((l.angleDeg ?? 35) * Math.PI) / 180,
          0.35,
          l.decay ?? 2,
        );
        sp.position.set(l.x, l.y, l.z);
        sp.target.position.set(l.targetX ?? l.x, l.targetY ?? l.y, l.targetZ ?? 0);
        sceneLightsGroup.add(sp, sp.target);
      } else if (l.kind === "area") {
        // Wide soft interior fill compatible with WebGL without RectAreaLightUniformsLib
        const al = new PointLight(l.color, l.intensity * 0.85, l.distance * 1.4, 1.4);
        al.position.set(l.x, l.y, l.z);
        sceneLightsGroup.add(al);
      } else {
        const pl = new PointLight(l.color, l.intensity, l.distance, l.decay ?? 2);
        pl.position.set(l.x, l.y, l.z);
        sceneLightsGroup.add(pl);
      }
    }
  };

  const sectionPlane = new Plane(new Vector3(0, 0, -1), 0);
  let lastShadowMapSize = DEFAULT_SHADOW_MAP_SIZE;
  const boxPlanes: Plane[] = [
    new Plane(),
    new Plane(),
    new Plane(),
    new Plane(),
    new Plane(),
    new Plane(),
  ];
  let activeClipPlanes: Plane[] = [];
  let pmrem: PMREMGenerator | null = null;
  let envRt: WebGLRenderTarget | null = null;
  let envPreset: string | null = null;
  let skyTex: CanvasTexture | null = null;
  let skyEnvRt: WebGLRenderTarget | null = null;
  let skyKey: string | null = null;
  let customEnvUrlLoaded: string | null = null;
  let customEnvRt: WebGLRenderTarget | null = null;
  let customEnvTex: { dispose: () => void } | null = null;
  let customEnvLoading = false;
  let gradientTex: CanvasTexture | null = null;
  let gradientKey: string | null = null;
  let sectionCage: Box3Helper | null = null;
  const capGroup = new Group();
  capGroup.renderOrder = 10;
  capGroup.visible = false;
  scene.add(capGroup);

  const clearCaps = (): void => {
    while (capGroup.children.length > 0) {
      const child = capGroup.children[0]!;
      capGroup.remove(child);
      if (child instanceof Mesh) {
        child.geometry?.dispose();
        const m = child.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      }
    }
  };

  const syncGradientBackdrop = (topHex: number, botHex: number): CanvasTexture | null => {
    const key = `${topHex}:${botHex}`;
    if (gradientKey === key && gradientTex) return gradientTex;
    gradientTex?.dispose();
    gradientTex = null;
    gradientKey = key;
    if (typeof document === "undefined") return null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 4;
      canvas.height = 128;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, hexCss(topHex));
      grad.addColorStop(1, hexCss(botHex));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 4, 128);
      const tex = new CanvasTexture(canvas);
      tex.colorSpace = SRGBColorSpace;
      tex.needsUpdate = true;
      gradientTex = tex;
      return tex;
    } catch {
      return null;
    }
  };

  const ensureCustomEnv = (url: string, name: string | null): void => {
    if (customEnvUrlLoaded === url || customEnvLoading) return;
    customEnvUrlLoaded = url;
    customEnvRt?.dispose();
    customEnvRt = null;
    customEnvTex?.dispose();
    customEnvTex = null;
    if (url.startsWith("proc:")) {
      const env = getCustomPathTraceHdr(url);
      if (env && env.width > 0 && env.height > 0 && env.data.length >= env.width * env.height * 4) {
        const u8 = new Uint8Array(env.width * env.height * 4);
        const toSrgb = (v: number) => {
          const t = Math.max(0, Math.min(1, v / (1 + v)));
          const s = t <= 0.0031308 ? t * 12.92 : 1.055 * Math.pow(t, 1 / 2.4) - 0.055;
          return Math.max(0, Math.min(255, Math.round(s * 255)));
        };
        for (let y = 0; y < env.height; y++) {
          const srcY = env.height - 1 - y;
          for (let x = 0; x < env.width; x++) {
            const si = (srcY * env.width + x) * 4;
            const di = (y * env.width + x) * 4;
            u8[di] = toSrgb(env.data[si] ?? 0);
            u8[di + 1] = toSrgb(env.data[si + 1] ?? 0);
            u8[di + 2] = toSrgb(env.data[si + 2] ?? 0);
            u8[di + 3] = 255;
          }
        }
        const tex = new DataTexture(u8, env.width, env.height, RGBAFormat);
        tex.mapping = EquirectangularReflectionMapping;
        tex.colorSpace = SRGBColorSpace;
        tex.magFilter = LinearFilter;
        tex.minFilter = LinearFilter;
        tex.needsUpdate = true;
        try {
          pmrem ??= new PMREMGenerator(renderer);
          customEnvRt = pmrem.fromEquirectangular(tex);
          customEnvTex = tex as unknown as CanvasTexture;
          opts.onAsyncEnvLoaded?.();
        } catch {
          tex.dispose();
          customEnvRt = null;
        }
      }
      return;
    }
    const isHdr = /\.hdr(\?|$)/i.test(name ?? url) || url.startsWith("data:application/octet-stream");
    customEnvLoading = true;
    const finish = (tex: unknown) => {
      customEnvLoading = false;
      if (customEnvUrlLoaded !== url || !tex) return;
      try {
        const castTex = tex as CanvasTexture;
        castTex.mapping = EquirectangularReflectionMapping;
        if (!isHdr) castTex.colorSpace = SRGBColorSpace;
        pmrem ??= new PMREMGenerator(renderer);
        customEnvRt = pmrem.fromEquirectangular(castTex);
        customEnvTex = castTex;
        opts.onAsyncEnvLoaded?.();
      } catch {
        customEnvRt = null;
      }
    };
    if (isHdr) {
      void import("three/examples/jsm/loaders/RGBELoader.js")
        .then(({ RGBELoader }) => {
          const loader = new RGBELoader();
          loader.load(url, finish, undefined, () => {
            customEnvLoading = false;
          });
        })
        .catch(() => {
          customEnvLoading = false;
        });
    } else {
      const loader = new TextureLoader();
      loader.load(url, finish, undefined, () => {
        customEnvLoading = false;
      });
    }
  };

  const syncSectionBoxVisuals = (rig: LightingRigState, bounds: BoxBounds3D | null): void => {
    if (!rig.sectionBox.enabled || !bounds) {
      if (sectionCage) {
        scene.remove(sectionCage);
        sectionCage.geometry.dispose();
        (sectionCage.material as Material).dispose();
        sectionCage = null;
      }
      clearCaps();
      capGroup.visible = false;
      return;
    }
    const sx = Math.max(1e-3, bounds.maxX - bounds.minX);
    const sy = Math.max(1e-3, bounds.maxY - bounds.minY);
    const sz = Math.max(1e-3, bounds.maxZ - bounds.minZ);
    const loX = Math.max(0, Math.min(0.98, rig.sectionBox.minX));
    const hiX = Math.max(loX + 0.02, Math.min(1, rig.sectionBox.maxX));
    const loY = Math.max(0, Math.min(0.98, rig.sectionBox.minY));
    const hiY = Math.max(loY + 0.02, Math.min(1, rig.sectionBox.maxY));
    const loZ = Math.max(0, Math.min(0.98, rig.sectionBox.minZ));
    const hiZ = Math.max(loZ + 0.02, Math.min(1, rig.sectionBox.maxZ));

    const x0 = bounds.minX + loX * sx;
    const x1 = bounds.minX + hiX * sx;
    const y0 = bounds.minY + loY * sy;
    const y1 = bounds.minY + hiY * sy;
    const z0 = bounds.minZ + loZ * sz;
    const z1 = bounds.minZ + hiZ * sz;
    const b3 = new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1));

    if (sectionCage) {
      scene.remove(sectionCage);
      sectionCage.geometry.dispose();
      (sectionCage.material as Material).dispose();
    }
    sectionCage = new Box3Helper(b3, 0x38bdf8);
    scene.add(sectionCage);

    clearCaps();
    if (!rig.sectionBox.showCaps) {
      capGroup.visible = false;
      return;
    }
    const solidMeshes = opts.getSolidMeshes?.() ?? [];
    const wx = Math.max(1e-2, x1 - x0);
    const wy = Math.max(1e-2, y1 - y0);
    const wz = Math.max(1e-2, z1 - z0);
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    const faces = [
      { planeIdx: 0, normal: new Vector3(1, 0, 0), pos: new Vector3(x0, cy, cz), size: [wy, wz] as const },
      { planeIdx: 1, normal: new Vector3(-1, 0, 0), pos: new Vector3(x1, cy, cz), size: [wy, wz] as const },
      { planeIdx: 2, normal: new Vector3(0, 1, 0), pos: new Vector3(cx, y0, cz), size: [wx, wz] as const },
      { planeIdx: 3, normal: new Vector3(0, -1, 0), pos: new Vector3(cx, y1, cz), size: [wx, wz] as const },
      { planeIdx: 4, normal: new Vector3(0, 0, 1), pos: new Vector3(cx, cy, z0), size: [wx, wy] as const },
      { planeIdx: 5, normal: new Vector3(0, 0, -1), pos: new Vector3(cx, cy, z1), size: [wx, wy] as const },
    ];

    for (const face of faces) {
      const plane = boxPlanes[face.planeIdx]!;
      const stencilRef = face.planeIdx + 1;
      for (const sm of solidMeshes) {
        if (!sm.visible || !sm.geometry) continue;
        const backMat = new MeshBasicMaterial({
          side: BackSide,
          colorWrite: false,
          depthWrite: false,
          depthTest: false,
          clippingPlanes: [plane],
          stencilWrite: true,
          stencilFunc: AlwaysStencilFunc,
          stencilFail: IncrementWrapStencilOp,
          stencilZFail: IncrementWrapStencilOp,
          stencilZPass: IncrementWrapStencilOp,
          stencilRef,
        });
        const frontMat = new MeshBasicMaterial({
          side: FrontSide,
          colorWrite: false,
          depthWrite: false,
          depthTest: false,
          clippingPlanes: [plane],
          stencilWrite: true,
          stencilFunc: AlwaysStencilFunc,
          stencilFail: DecrementWrapStencilOp,
          stencilZFail: DecrementWrapStencilOp,
          stencilZPass: DecrementWrapStencilOp,
          stencilRef,
        });
        const bm = new Mesh(sm.geometry, backMat);
        bm.position.copy(sm.position);
        bm.quaternion.copy(sm.quaternion);
        bm.scale.copy(sm.scale);
        bm.renderOrder = 2;
        const fm = new Mesh(sm.geometry, frontMat);
        fm.position.copy(sm.position);
        fm.quaternion.copy(sm.quaternion);
        fm.scale.copy(sm.scale);
        fm.renderOrder = 2;
        capGroup.add(bm, fm);
      }
      const capGeo = new PlaneGeometry(face.size[0], face.size[1]);
      const otherPlanes = boxPlanes.filter((_, idx) => idx !== face.planeIdx);
      const capMat = new MeshStandardMaterial({
        color: rig.sectionBox.capColor,
        roughness: 0.78,
        metalness: 0.05,
        side: DoubleSide,
        clippingPlanes: otherPlanes,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: NotEqualStencilFunc,
        stencilFail: KeepStencilOp,
        stencilZFail: KeepStencilOp,
        stencilZPass: KeepStencilOp,
      });
      const capMesh = new Mesh(capGeo, capMat);
      capMesh.position.copy(face.pos);
      capMesh.lookAt(face.pos.clone().add(face.normal));
      capMesh.renderOrder = 3;
      capGroup.add(capMesh);
    }
    capGroup.visible = capGroup.children.length > 0;
  };

  const hexCss = (hex: number): string => `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;

  const skyBackdropColors = (rig: LightingRigState): { readonly zenith: number; readonly horizon: number; readonly ground: number } => {
    const sol = rig.solar.enabled
      ? solarPosition(rig.solar)
      : solarPosition({
          latitudeDeg: 40,
          month: 6,
          day: 21,
          hour: 12,
          northOffsetDeg: 0,
        });
    const pal = iblPaletteForPreset(rig.preset);
    const zenith = rig.solar.enabled ? sol.skyZenithHex : rig.preset === "warm" ? 0x2b4570 : rig.preset === "night" ? 0x0b1020 : pal.ceiling;
    const horizon = rig.solar.enabled ? sol.skyHorizonHex : rig.preset === "warm" ? 0xf6b97a : rig.preset === "night" ? 0x1e293b : pal.horizon;
    return { zenith, horizon, ground: pal.floor };
  };

  const ensurePhysicalSky = (rig: LightingRigState): void => {
    const key = [
      rig.skyMode,
      Math.round(rig.sunAzimuth / 2),
      Math.round(rig.sunElevation / 2),
      rig.preset,
      rig.solar.enabled ? Math.round(rig.solar.hour * 4) : 0,
    ].join(":");
    if (skyKey === key && skyTex) return;
    skyTex?.dispose();
    skyTex = null;
    skyEnvRt?.dispose();
    skyEnvRt = null;
    skyKey = key;
    if (typeof document === "undefined") return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { zenith, horizon, ground } = skyBackdropColors(rig);

      const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      grad.addColorStop(0.0, hexCss(zenith));
      grad.addColorStop(0.49, hexCss(horizon));
      grad.addColorStop(0.51, hexCss(ground));
      grad.addColorStop(1.0, hexCss(ground));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Soft radial sun glow positioned on equirectangular dome
      const sunX = ((rig.sunAzimuth % 360) / 360) * canvas.width;
      const sunY = (0.5 - Math.max(-5, Math.min(89, rig.sunElevation)) / 180) * canvas.height;
      const glow = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, 26);
      glow.addColorStop(0, hexCss(rig.keyColor));
      glow.addColorStop(0.28, "rgba(255, 244, 214, 0.55)");
      glow.addColorStop(1, "rgba(255, 244, 214, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const tex = new CanvasTexture(canvas);
      tex.mapping = EquirectangularReflectionMapping;
      tex.colorSpace = SRGBColorSpace;
      tex.needsUpdate = true;
      skyTex = tex;

      if (rig.iblEnabled) {
        pmrem ??= new PMREMGenerator(renderer);
        skyEnvRt = pmrem.fromEquirectangular(tex);
      }
    } catch {
      skyTex = null;
      skyEnvRt = null;
    }
  };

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
    const shadowsAllowed = opts.getAllowShadows ? opts.getAllowShadows() : true;
    const effectiveShadows = rig.shadowsEnabled && shadowsAllowed;
    headlight.color.setHex(rig.keyColor);
    headlight.intensity = rig.keyIntensity;
    headlight.castShadow = effectiveShadows;
    headlight.shadow.radius = rig.shadowRadius;
    headlight.shadow.bias = rig.shadowBias;
    headlight.shadow.normalBias = rig.shadowNormalBias;
    const shadowBounds = opts.getSceneBounds?.() ?? null;
    const desiredMapSize = rig.shadowMapSize ?? DEFAULT_SHADOW_MAP_SIZE;
    lastShadowMapSize = desiredMapSize;
    syncDirectionalShadowCamera(headlight, shadowBounds, desiredMapSize);
    fillLight.color.setHex(rig.fillColor);
    fillLight.intensity = rig.fillIntensity;
    for (const m of opts.getBasePbrMaterials()) {
      m.roughness = rig.defaultRoughness;
      m.metalness = rig.defaultMetalness;
    }
    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = effectiveShadows;
      // Static world-space sun/moon (Daylight, Night, Studio): freeze shadow map
      // between geometry/lighting edits instead of re-rendering it on every orbit/walk frame.
      const worldFixedLight = rig.preset !== "draft";
      renderer.shadowMap.autoUpdate = !worldFixedLight;
      if (effectiveShadows && worldFixedLight) {
        renderer.shadowMap.needsUpdate = true;
      }
    }
    const gStyle = rig.groundStyle ?? "shadow";
    const groundZ =
      shadowBounds && Number.isFinite(shadowBounds.minZ) && shadowBounds.minZ < -0.05
        ? shadowBounds.minZ - 25
        : -0.05;
    groundMesh.position.set(0, 0, groundZ);
    if (gStyle === "shadow") {
      if (groundMesh.material !== groundMat) groundMesh.material = groundMat;
      groundMesh.userData.noPathTrace = true;
      groundMesh.visible = rig.pbrEnabled && effectiveShadows && rig.groundPlane;
    } else {
      const solidMat = getSolidGroundMaterial(gStyle);
      if (groundMesh.material !== solidMat) groundMesh.material = solidMat;
      groundMesh.userData.noPathTrace = false;
      groundMesh.visible = true;
    }
    if ("toneMapping" in renderer) {
      const tm =
        rig.toneMapping === "aces"
          ? ACESFilmicToneMapping
          : rig.toneMapping === "neutral"
            ? NeutralToneMapping
            : rig.toneMapping === "reinhard"
              ? ReinhardToneMapping
              : NoToneMapping;
      (renderer as unknown as { toneMapping: number }).toneMapping = tm;
    }
    if ("toneMappingExposure" in renderer) {
      (renderer as unknown as { toneMappingExposure: number }).toneMappingExposure = rig.exposure;
    }
    syncIbl(rig);
    if (rig.customEnvUrl) {
      ensureCustomEnv(rig.customEnvUrl, rig.customEnvName);
      if (rig.pbrEnabled && rig.iblEnabled && customEnvRt?.texture) {
        scene.environment = customEnvRt.texture;
      }
    } else if (customEnvUrlLoaded) {
      customEnvUrlLoaded = null;
      customEnvRt?.dispose();
      customEnvRt = null;
      customEnvTex?.dispose();
      customEnvTex = null;
    }
    if (rig.pbrEnabled && rig.skyMode === "physicalSky" && !rig.customEnvUrl) {
      ensurePhysicalSky(rig);
      if (rig.iblEnabled && skyEnvRt?.texture) {
        scene.environment = skyEnvRt.texture;
      }
    }
    const envRad = (rig.envRotationDeg * Math.PI) / 180;
    // Draft is Z-up while Three.js equirectangular/PMREM skyboxes are Y-up:
    // Rx(PI/2) * Ry(envRad) maps world +Z to skybox zenith +Y and spins azimuth horizontally.
    if ("environmentRotation" in scene && scene.environmentRotation) {
      scene.environmentRotation.set(Math.PI / 2, envRad, 0, "XYZ");
    }
    if ("backgroundRotation" in scene && scene.backgroundRotation) {
      scene.backgroundRotation.set(Math.PI / 2, envRad, 0, "XYZ");
    }
    const isPersp = rig.projection === "perspective";
    if (rig.backdropMode === "solid") {
      scene.background = new Color(rig.backdropColor);
    } else if (rig.backdropMode === "gradient") {
      scene.background = syncGradientBackdrop(rig.backdropTopColor, rig.backdropColor) ?? new Color(rig.backdropColor);
    } else if (rig.backdropMode === "sky") {
      if (isPersp) {
        if (customEnvTex && rig.customEnvUrl) {
          scene.background = customEnvTex as unknown as CanvasTexture;
        } else {
          ensurePhysicalSky(rig);
          scene.background = skyTex ?? new Color(resolveBg());
        }
      } else {
        const { zenith, horizon } = skyBackdropColors(rig);
        scene.background = syncGradientBackdrop(zenith, horizon) ?? new Color(horizon);
      }
    } else if (rig.pbrEnabled && rig.iblEnabled && rig.environmentBackground && (customEnvRt?.texture ?? envRt?.texture)) {
      if (isPersp) {
        scene.background = (customEnvRt?.texture ?? envRt?.texture)!;
      } else {
        const pal = iblPaletteForPreset(rig.preset);
        scene.background = syncGradientBackdrop(pal.ceiling, pal.horizon) ?? new Color(resolveBg());
      }
    } else {
      scene.background = new Color(resolveBg());
    }
    if (rig.fogEnabled && rig.fogDensity > 0) {
      const fogColor = rig.skyMode === "physicalSky" && rig.solar.enabled
        ? solarPosition(rig.solar).skyHorizonHex
        : iblPaletteForPreset(rig.preset).horizon;
      scene.fog = new FogExp2(fogColor, rig.fogDensity);
    } else {
      scene.fog = null;
    }
    const cv = clipPlaneVector(rig.clipPlane);
    const bounds = opts.getSceneBounds?.() ?? null;
    const effBox = effectiveSectionBoxForCamera(rig.sectionBox, opts.getCameraDirection?.() ?? null);
    const sbEqs = effBox.enabled && bounds ? sectionBoxPlanes(effBox, bounds) : [];
    const nextPlanes: Plane[] = [];
    if (cv) {
      sectionPlane.setComponents(cv.normal[0], cv.normal[1], cv.normal[2], cv.constant);
      nextPlanes.push(sectionPlane);
    }
    if (sbEqs.length === 6) {
      for (let i = 0; i < 6; i++) {
        const eq = sbEqs[i]!;
        boxPlanes[i]!.setComponents(eq.nx, eq.ny, eq.nz, eq.constant);
        nextPlanes.push(boxPlanes[i]!);
      }
    }
    renderer.localClippingEnabled = nextPlanes.length > 0;
    activeClipPlanes = nextPlanes;
    syncSceneLights(rig);
    syncSectionBoxVisuals(rig, bounds);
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
    clearCaps();
    scene.remove(capGroup);
    scene.remove(sceneLightsGroup);
    while (sceneLightsGroup.children.length > 0) {
      const child = sceneLightsGroup.children.pop()!;
      if ("dispose" in child && typeof (child as { dispose?: () => void }).dispose === "function") {
        (child as { dispose: () => void }).dispose();
      }
    }
    if (sectionCage) {
      scene.remove(sectionCage);
      sectionCage.geometry.dispose();
      (sectionCage.material as Material).dispose();
      sectionCage = null;
    }
    groundGeo.dispose();
    groundMat.dispose();
    for (const sm of solidGroundMats.values()) sm.dispose();
    solidGroundMats.clear();
    skyTex?.dispose();
    skyEnvRt?.dispose();
    customEnvTex?.dispose();
    customEnvRt?.dispose();
    gradientTex?.dispose();
    envRt?.dispose();
    pmrem?.dispose();
  };

  const markShadowsDirty = (): void => {
    syncDirectionalShadowCamera(
      headlight,
      opts.getSceneBounds?.() ?? null,
      lastShadowMapSize,
    );
    if (renderer.shadowMap && renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true;
    }
  };

  return {
    headlight,
    fillLight,
    getActiveClipPlanes: () => activeClipPlanes,
    markShadowsDirty,
    apply,
    dispose,
  };
}
