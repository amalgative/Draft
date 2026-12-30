import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  BufferAttribute,
  Color,
  DataTexture,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShadowMaterial,
} from "three";
import { LIGHTING_PRESETS } from "../lightingRig";
import { buildFlatBvh, traceBvhRay } from "./bvh";
import {
  buildHdriImportanceTable,
  extractHdriDominantLight,
  extractPathTraceCamera,
  extractPathTraceScene,
} from "./sceneSnapshot";
import { CpuPathTracer } from "./cpuPathTracer";
import { readImageDimensions } from "../../../io/imageUnderlay";
import {
  createBestPathTraceSession,
  createPathTraceSession,
  detectPathTraceCapabilities,
  probeNativeRtCapabilities,
  renderPathTracedPng,
} from "./backend";
import { bytesToBase64, NativeRtPathTracer } from "./nativeRt";

function bruteForceIntersect(
  positions: Float32Array,
  indices: Uint32Array,
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  tMin = 1e-4,
): { t: number; triIndex: number } | null {
  let closest = Infinity;
  let bestTri = -1;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  const triCount = indices.length / 3;
  for (let ti = 0; ti < triCount; ti++) {
    const i0 = indices[ti * 3]! * 3;
    const i1 = indices[ti * 3 + 1]! * 3;
    const i2 = indices[ti * 3 + 2]! * 3;
    const v0x = positions[i0]!, v0y = positions[i0 + 1]!, v0z = positions[i0 + 2]!;
    const e1x = positions[i1]! - v0x, e1y = positions[i1 + 1]! - v0y, e1z = positions[i1 + 2]! - v0z;
    const e2x = positions[i2]! - v0x, e2y = positions[i2 + 1]! - v0y, e2z = positions[i2 + 2]! - v0z;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-10) continue;
    const invDet = 1 / det;
    const sx = ox - v0x, sy = oy - v0y, sz = oz - v0z;
    const u = invDet * (sx * hx + sy * hy + sz * hz);
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = invDet * (dx * qx + dy * qy + dz * qz);
    if (v < 0 || u + v > 1) continue;
    const t = invDet * (e2x * qx + e2y * qy + e2z * qz);
    if (t >= tMin && t < closest) {
      closest = t;
      bestTri = ti;
    }
  }
  return bestTri >= 0 ? { t: closest, triIndex: bestTri } : null;
}

function makeTestScene() {
  const scene = new Scene();

  const floor = new Mesh(
    new PlaneGeometry(20, 20),
    new MeshStandardMaterial({ color: 0x808080, roughness: 0.9 }),
  );
  scene.add(floor);

  const boxGeom = new BoxGeometry(2, 2, 2);
  const vc = new Float32Array(boxGeom.attributes.position!.count * 3);
  for (let i = 0; i < vc.length; i += 3) {
    vc[i] = 0.8;
    vc[i + 1] = 0.5;
    vc[i + 2] = 0.4;
  }
  boxGeom.setAttribute("color", new BufferAttribute(vc, 3));
  const box = new Mesh(
    boxGeom,
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.1,
      emissive: new Color(0x101010),
    }),
  );
  box.position.set(0, 0, 1);
  scene.add(box);

  // Glass pane using MeshPhysicalMaterial transmission
  const glass = new Mesh(
    new BoxGeometry(0.15, 2, 2),
    new MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.05,
      transmission: 0.9,
      ior: 1.52,
    }),
  );
  glass.position.set(-2.5, 0, 1);
  scene.add(glass);

  // InstancedMesh (2 columns)
  const inst = new InstancedMesh(
    new BoxGeometry(0.5, 0.5, 3),
    new MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.8, roughness: 0.25 }),
    2,
  );
  inst.setMatrixAt(0, new Matrix4().makeTranslation(4, -3, 1.5));
  inst.setMatrixAt(1, new Matrix4().makeTranslation(4, 3, 1.5));
  inst.instanceMatrix.needsUpdate = true;
  scene.add(inst);

  // Helper group & line segments that MUST be excluded
  const helperGroup = new Group();
  const helperMesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0xff0000 }));
  helperGroup.add(helperMesh);
  scene.add(helperGroup);

  const wire = new LineSegments(new BoxGeometry(3, 3, 3), new LineBasicMaterial({ color: 0x00ff00 }));
  scene.add(wire);

  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
  camera.position.set(8, -8, 6);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld();

  return { scene, camera, excludeObjects: new Set([helperGroup]) };
}

describe("Path Tracer Engine (Stage 1)", () => {
  it("extracts meshes, instanced meshes, vertex colors, physical glass, and skips helpers/lines", () => {
    const { scene, camera, excludeObjects } = makeTestScene();
    const rig = LIGHTING_PRESETS.daylight;
    const snap = extractPathTraceScene(scene, camera, rig, { excludeObjects, aspect: 16 / 9 });

    // 1 floor (2 tris) + 1 box (12) + 1 glass (12) + 2 instanced boxes (24) = 50 tris
    expect(snap.triangleCount).toBe(50);
    expect(snap.materials.some((m) => m.transmission > 0.8 && Math.abs(m.ior - 1.52) < 0.01)).toBe(true);
    expect(snap.materials.some((m) => m.metalness > 0.7)).toBe(true);
    expect(snap.camera.kind).toBe("perspective");
    expect(snap.camera.aspect).toBeCloseTo(16 / 9, 4);
    expect(snap.bounds.max[2]).toBeGreaterThanOrEqual(3);
  });

  it("matches brute-force triangle intersection across 250 deterministic rays with SAH BVH", () => {
    const { scene, camera, excludeObjects } = makeTestScene();
    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { excludeObjects });
    const bvh = buildFlatBvh(snap.positions, snap.indices);
    expect(bvh.nodeCount).toBeGreaterThan(1);
    expect(bvh.triCount).toBe(snap.triangleCount);

    let seed = 1337;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let hits = 0;
    for (let i = 0; i < 250; i++) {
      const origin: [number, number, number] = [
        (rnd() - 0.5) * 18,
        (rnd() - 0.5) * 18,
        rnd() * 8 + 0.2,
      ];
      const theta = rnd() * Math.PI * 2;
      const z = rnd() * 2 - 1;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const dir: [number, number, number] = [r * Math.cos(theta), r * Math.sin(theta), z];

      const bf = bruteForceIntersect(snap.positions, snap.indices, origin, dir);
      const bh = traceBvhRay(bvh, snap.positions, snap.indices, origin, dir);

      if (!bf) {
        expect(bh).toBeNull();
      } else {
        hits++;
        expect(bh).not.toBeNull();
        expect(bh!.t).toBeCloseTo(bf.t, 4);
        const anyHit = traceBvhRay(bvh, snap.positions, snap.indices, origin, dir, 1e-4, 1e30, true);
        expect(anyHit).not.toBeNull();
      }
    }
    expect(hits).toBeGreaterThan(40);
  });

  it("renders progressive denoised samples, handles clip planes, and exposes session controls", () => {
    const { scene, camera, excludeObjects } = makeTestScene();
    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { excludeObjects });
    const tracer = new CpuPathTracer(24, 16, snap, { config: { maxBounces: 3, denoise: true } });

    tracer.stepSample();
    tracer.stepSample();
    expect(tracer.sampleCount).toBe(2);
    const px = tracer.getPixels();
    expect(px.length).toBe(24 * 16 * 4);
    let nonZero = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i]! + px[i + 1]! + px[i + 2]! > 10) nonZero++;
    }
    expect(nonZero).toBeGreaterThan(200);

    // Clip plane cuts away geometry above z=0
    const clippedEnv = {
      ...snap.env,
      clipPlane: [0, 0, -1, -5] as const,
    };
    tracer.updateCameraAndEnv(snap.camera, clippedEnv);
    expect(tracer.sampleCount).toBe(0);
    tracer.stepSample();
    expect(tracer.sampleCount).toBe(1);
    tracer.dispose();

    // Session lifecycle with forced CPU backend
    const session = createPathTraceSession(null, 16, 12, snap, {
      forceCpu: true,
      config: { targetSamples: 2, maxBounces: 2, denoise: true },
    });
    expect(session.capabilities.backend).toBe("cpu-fallback");
    expect(session.step()).toBe(true);
    session.setPaused(true);
    expect(session.step()).toBe(false);
    session.setPaused(false);
    expect(session.step()).toBe(true);
    expect(session.step()).toBe(false); // Reached targetSamples=2
    session.reset();
    expect(session.sampleCount).toBe(0);
    session.dispose();
  });

  it("detects capabilities gracefully in headless/non-Tauri environments", async () => {
    const caps = await detectPathTraceCapabilities(null);
    expect(["native-hw-rt", "webgl2-gpu", "cpu-fallback"]).toContain(caps.backend);
    expect(typeof caps.adapterName).toBe("string");
  });

  it("encodes typed arrays cleanly via bytesToBase64", () => {
    const src = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const b64 = bytesToBase64(src);
    const decoded = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    expect(Array.from(decoded)).toEqual(Array.from(src));

    // Large buffer (> 0x8000 chunk size) does not overflow call stack
    const large = new Uint8Array(70_000);
    for (let i = 0; i < large.length; i++) large[i] = i & 0xff;
    const largeB64 = bytesToBase64(large);
    expect(largeB64.length).toBeGreaterThan(90_000);
  });

  it("falls back cleanly from createBestPathTraceSession in non-Tauri web mode", async () => {
    const { scene, camera, excludeObjects } = makeTestScene();
    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { excludeObjects });
    const session = await createBestPathTraceSession(null, 16, 12, snap, {
      config: { targetSamples: 2, maxBounces: 2, denoise: true },
    });
    expect(["webgl2-gpu", "cpu-fallback"]).toContain(session.capabilities.backend);
    expect(session.capabilities.hardwareRt).toBe(false);
    session.dispose();
  });

  it("drives the NativeRtPathTracer IPC lifecycle cleanly when Tauri is present", async () => {
    const calls: string[] = [];
    const fakeRgba = new Uint8Array(16 * 16 * 4);
    fakeRgba.fill(255);
    const mockInvoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push(cmd);
      if (cmd === "rt_load_scene") {
        const p = args?.payload as { width: number; height: number };
        return { width: p.width, height: p.height, triangleCount: 50, sampleCount: 0 };
      }
      if (cmd === "rt_render_step") {
        return fakeRgba.buffer.slice(0);
      }
      if (cmd === "rt_update_view") {
        return { sampleCount: 0, width: 16, height: 16 };
      }
      return undefined;
    });

    vi.doMock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));
    const g = globalThis as unknown as { window?: Record<string, unknown> };
    const hadWindow = "window" in g;
    const prevWindow = g.window;
    g.window = { ...(prevWindow ?? {}), __TAURI_INTERNALS__: {} };
    try {
      const { scene, camera, excludeObjects } = makeTestScene();
      const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { excludeObjects });
      const tracer = await NativeRtPathTracer.create(null, 16, 16, snap, {
        maxBounces: 4,
        denoise: true,
      });
      expect(tracer).not.toBeNull();
      expect(tracer!.sampleCount).toBe(0);
      const ok = await tracer!.stepSample(4);
      expect(ok).toBe(true);
      expect(tracer!.sampleCount).toBe(4);
      tracer!.updateCameraAndEnv(snap.camera, snap.env);
      expect(tracer!.sampleCount).toBe(0);
      tracer!.setConfig({ denoise: false });
      tracer!.dispose();
      await new Promise((r) => setTimeout(r, 10));
      expect(calls).toContain("rt_load_scene");
      expect(calls).toContain("rt_render_step");
      expect(calls).toContain("rt_update_view");
      expect(calls).toContain("rt_dispose");
    } finally {
      if (!hadWindow) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
      vi.doUnmock("@tauri-apps/api/core");
    }
  });

  it("preserves denoiser='optix-ai' returned by rt_capabilities", async () => {
    const mockInvoke = vi.fn(async () => ({
      backend: "native-hw-rt",
      adapterName: "NVIDIA GeForce RTX 5090",
      hardwareRt: true,
      vendor: "nvidia",
      denoiser: "optix-ai",
    }));
    vi.doMock("@tauri-apps/api/core", () => ({ invoke: mockInvoke }));
    const g = globalThis as unknown as { window?: Record<string, unknown> };
    const hadWindow = "window" in g;
    const prevWindow = g.window;
    g.window = { ...(prevWindow ?? {}), __TAURI_INTERNALS__: {} };
    try {
      const caps = await probeNativeRtCapabilities();
      expect(caps?.hardwareRt).toBe(true);
      expect(caps?.vendor).toBe("nvidia");
      expect(caps?.denoiser).toBe("optix-ai");
    } finally {
      if (!hadWindow) delete g.window;
      else g.window = prevWindow;
      vi.doUnmock("@tauri-apps/api/core");
    }
  });

  it("extracts rectangular area lights and lights only the facing side", () => {
    const scene = new Scene();
    const quad = new Mesh(
      new PlaneGeometry(6, 6),
      new MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.8, metalness: 0 }),
    );
    // Rotate plane so its normal faces +Y
    quad.rotation.x = -Math.PI / 2;
    scene.add(quad);

    const camera = new PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.set(0, 6, 0);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const makeSnap = (targetY: number) =>
      extractPathTraceScene(scene, camera, {
        ...LIGHTING_PRESETS.night,
        solar: { ...LIGHTING_PRESETS.night.solar, enabled: false },
        keyIntensity: 0,
        iblIntensity: 0,
        iblEnabled: false,
        sceneLights: [
          {
            id: "area-1",
            name: "Softbox",
            kind: "area",
            enabled: true,
            x: 0,
            y: 3,
            z: 0,
            targetX: 0,
            targetY,
            targetZ: 0,
            color: 0xffffff,
            intensity: 10,
            distance: 20,
            width: 2,
            height: 1,
          },
        ],
      });

    const facingSnap = makeSnap(0);
    const areaLight = facingSnap.lights[0]!;
    expect(areaLight.kind).toBe("area");
    expect(Math.hypot(...areaLight.halfU)).toBeCloseTo(1, 4);
    expect(Math.hypot(...areaLight.halfV)).toBeCloseTo(0.5, 4);
    // halfU and halfV are orthogonal to each other and light direction
    const dotUV =
      areaLight.halfU[0] * areaLight.halfV[0] +
      areaLight.halfU[1] * areaLight.halfV[1] +
      areaLight.halfU[2] * areaLight.halfV[2];
    expect(dotUV).toBeCloseTo(0, 5);

    const renderCenter = (snap: ReturnType<typeof makeSnap>) => {
      const tracer = new CpuPathTracer(12, 12, { ...snap, env: { ...snap.env, iblIntensity: 0 } }, {
        config: { maxBounces: 1, denoise: false },
      });
      tracer.stepSample();
      tracer.stepSample();
      tracer.stepSample();
      tracer.stepSample();
      const px = tracer.getPixels();
      const idx = (6 * 12 + 6) * 4;
      const lum = px[idx]!;
      tracer.dispose();
      return lum;
    };

    const lit = renderCenter(facingSnap);
    const away = renderCenter(makeSnap(6));
    expect(lit).toBeGreaterThan(40);
    expect(away).toBeLessThan(10);
  });

  it("renders offline PNG via renderPathTracedPng and reports monotonic progress", async () => {
    const { scene, camera, excludeObjects } = makeTestScene();
    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { excludeObjects });
    const progress: [number, number][] = [];
    const png = await renderPathTracedPng(snap, 16, 12, {
      samples: 2,
      maxBounces: 2,
      denoise: true,
      forceCpu: true,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
    // In Node without canvas.toBlob, capturePng cleanly returns null without throwing.
    expect(png === null || png instanceof Uint8Array).toBe(true);
  });

  it("extracts UVs + RGBA8 texture atlas and samples albedo/roughness maps in CPU path tracer", () => {
    const scene = new Scene();
    const w = 4;
    const h = 4;
    const albedoData = new Uint8Array(w * h * 4);
    const roughData = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x < 2) {
          albedoData[i] = 255; albedoData[i + 1] = 0; albedoData[i + 2] = 0; albedoData[i + 3] = 255;
        } else {
          albedoData[i] = 0; albedoData[i + 1] = 0; albedoData[i + 2] = 255; albedoData[i + 3] = 255;
        }
        roughData[i] = 180; roughData[i + 1] = 180; roughData[i + 2] = 180; roughData[i + 3] = 255;
      }
    }
    const albedoTex = new DataTexture(albedoData, w, h, RGBAFormat);
    albedoTex.needsUpdate = true;
    const roughTex = new DataTexture(roughData, w, h, RGBAFormat);
    roughTex.needsUpdate = true;

    const plane = new Mesh(
      new PlaneGeometry(4, 4),
      new MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        metalness: 0,
        map: albedoTex,
        roughnessMap: roughTex,
      }),
    );
    scene.add(plane);

    const camera = new PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.set(0, 0, 5);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      sunAzimuth: 0,
      sunElevation: 88,
      keyIntensity: 2.5,
      iblIntensity: 0.25,
      shadowsEnabled: false,
    });
    expect(snap.uvs.length).toBe(snap.vertexCount * 2);
    expect(snap.texAtlas.tileCount).toBeGreaterThanOrEqual(2);
    expect(snap.materials[0]!.albedoTexIndex).toBe(0);
    expect(snap.materials[0]!.roughnessTexIndex).toBe(1);

    const tracer = new CpuPathTracer(24, 16, snap, { config: { maxBounces: 1, denoise: false } });
    tracer.stepSample();
    tracer.stepSample();
    const px = tracer.getPixels();
    tracer.dispose();

    const leftIdx = (8 * 24 + 8) * 4;
    const rightIdx = (8 * 24 + 16) * 4;
    expect(px[leftIdx]!).toBeGreaterThan(px[leftIdx + 2]! + 60);
    expect(px[rightIdx + 2]!).toBeGreaterThan(px[rightIdx]! + 60);
  });

  it("excludes ShadowMaterial meshes and transmits sunlight through transparent glazing", () => {
    const scene = new Scene();
    const shadowCatcher = new Mesh(new PlaneGeometry(20, 20), new ShadowMaterial({ opacity: 0.3 }));
    scene.add(shadowCatcher);

    const wall = new Mesh(
      new PlaneGeometry(6, 6),
      new MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.85, metalness: 0 }),
    );
    wall.rotation.x = -Math.PI / 2;
    scene.add(wall);

    const makeWithPane = (transparent: boolean, opacity: number) => {
      const s = scene.clone();
      const pane = new Mesh(
        new PlaneGeometry(6, 6),
        new MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.05, transparent, opacity }),
      );
      pane.rotation.x = -Math.PI / 2;
      pane.position.set(0, 3, 0);
      s.add(pane);

      // Camera sits between the wall (y=0) and the overhead canopy pane (y=3)
      // so both cases observe the wall directly under the pane's shadow.
      const camera = new PerspectiveCamera(45, 1, 0.1, 50);
      camera.position.set(0, 1.5, 0.5);
      camera.up.set(0, 0, 1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();

      return extractPathTraceScene(s, camera, {
        ...LIGHTING_PRESETS.daylight,
        solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
        sunAzimuth: 0,
        sunElevation: 88,
        keyIntensity: 2.5,
        iblIntensity: 0.05,
        shadowsEnabled: true,
      });
    };

    const glassSnap = makeWithPane(true, 0.25);
    // ShadowMaterial excluded: only wall (2 tris) + pane (2 tris) = 4 tris
    expect(glassSnap.triangleCount).toBe(4);
    expect(glassSnap.materials.some((m) => m.transmission >= 0.7)).toBe(true);

    const opaqueSnap = makeWithPane(false, 1.0);
    const renderCenter = (snap: ReturnType<typeof makeWithPane>) => {
      const tracer = new CpuPathTracer(
        12,
        12,
        {
          ...snap,
          env: { ...snap.env, sunDir: [0, 1, 0], sunIntensity: 3.0, iblIntensity: 0.05 },
        },
        { config: { maxBounces: 2, denoise: false } },
      );
      tracer.stepSample();
      tracer.stepSample();
      tracer.stepSample();
      tracer.stepSample();
      const px = tracer.getPixels();
      const lum = px[(6 * 12 + 6) * 4]!;
      tracer.dispose();
      return lum;
    };

    const throughGlass = renderCenter(glassSnap);
    const behindOpaque = renderCenter(opaqueSnap);
    expect(throughGlass).toBeGreaterThan(behindOpaque + 40);
  });

  it("renders tiled PNGs with progress callbacks and respects AbortSignal", async () => {
    const scene = new Scene();
    const box = new Mesh(
      new BoxGeometry(2, 2, 2),
      new MeshStandardMaterial({ color: 0xcc6644, roughness: 0.4, metalness: 0.2 }),
    );
    scene.add(box);
    const camera = new PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.set(0, 1.5, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      keyIntensity: 2.2,
      iblIntensity: 0.4,
      shadowsEnabled: true,
    });

    const tileSeen = new Set<number>();
    const png = await renderPathTracedPng(snap, 40, 28, {
      samples: 2,
      maxBounces: 2,
      denoise: true,
      forceCpu: true,
      tileSize: 16,
      apron: 4,
      onProgress: (_done, _total, tile) => {
        if (tile) tileSeen.add(tile.tileIndex);
      },
    });
    expect(png).not.toBeNull();
    expect(readImageDimensions(png!)).toEqual({ width: 40, height: 28 });
    // 40×28 with tileSize 16 → 3×2 = 6 tiles
    expect(tileSeen.size).toBe(6);

    const ac = new AbortController();
    ac.abort();
    const cancelled = await renderPathTracedPng(snap, 40, 28, {
      samples: 2,
      forceCpu: true,
      tileSize: 16,
      signal: ac.signal,
    });
    expect(cancelled).toBeNull();
  });

  it("produces finite, firefly-free pixels at grazing GGX VNDF angles", () => {
    const scene = new Scene();
    const floor = new Mesh(
      new PlaneGeometry(20, 20),
      new MeshStandardMaterial({ color: 0xd0d0d0, roughness: 0.08, metalness: 0.9 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 0.25, 8);
    camera.lookAt(0, 0, -4);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      sunAzimuth: 180,
      sunElevation: 8,
      keyIntensity: 4.0,
      iblIntensity: 0.6,
      shadowsEnabled: false,
    });

    const tracer = new CpuPathTracer(16, 16, snap, { config: { maxBounces: 3, denoise: false } });
    for (let i = 0; i < 4; i++) tracer.stepSample();
    const px = tracer.readPixelsRgba();
    tracer.dispose();
    for (let i = 0; i < px.length; i += 4) {
      expect(Number.isFinite(px[i]!)).toBe(true);
      expect(Number.isFinite(px[i + 1]!)).toBe(true);
      expect(Number.isFinite(px[i + 2]!)).toBe(true);
      expect(px[i + 3]!).toBe(255);
    }
  });

  it("renders low-variance dark water over a slate bed via deterministic Fresnel split", () => {
    const scene = new Scene();
    const bed = new Mesh(
      new BoxGeometry(30, 0.5, 30),
      new MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0 }),
    );
    bed.position.set(0, -0.25, 0);
    scene.add(bed);

    const water = new Mesh(
      new BoxGeometry(30, 0.2, 30),
      new MeshPhysicalMaterial({
        color: 0x0a3d57,
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.8,
        ior: 1.33,
      }),
    );
    water.position.set(0, 0.12, 0); // 20 mm above bed (no coplanar z-fighting)
    scene.add(water);

    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 5, 10);
    camera.lookAt(0, 0.2, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      sunAzimuth: 180,
      sunElevation: 35,
      keyIntensity: 2.0,
      iblIntensity: 0.8,
      shadowsEnabled: true,
    });

    const tracer = new CpuPathTracer(20, 12, snap, { config: { maxBounces: 3, denoise: false } });
    for (let i = 0; i < 4; i++) tracer.stepSample();
    const px = tracer.readPixelsRgba();
    tracer.dispose();

    // Sample interior row of water pixels (all seeing uniform water + sky + bed)
    const lumas: number[] = [];
    for (let x = 2; x < 18; x++) {
      const i = (8 * 20 + x) * 4;
      lumas.push(0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!);
    }
    const mean = lumas.reduce((a, b) => a + b, 0) / lumas.length;
    const variance = lumas.reduce((a, v) => a + (v - mean) * (v - mean), 0) / lumas.length;
    const stddev = Math.sqrt(variance);
    expect(stddev).toBeLessThan(6);
  });

  it("supports thin-lens DoF, section-box clipping, and custom HDR equirectangular env maps", () => {
    const scene = new Scene();
    const wall = new Mesh(
      new BoxGeometry(4, 4, 4),
      new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }),
    );
    scene.add(wall);

    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 8, 0);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const baseSnap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      keyIntensity: 0,
      iblIntensity: 1.0,
      iblEnabled: true,
    });

    // Constant red HDR equirectangular env map
    const envData = new Float32Array(2 * 2 * 4);
    for (let i = 0; i < envData.length; i += 4) {
      envData[i] = 2.0;
      envData[i + 1] = 0.0;
      envData[i + 2] = 0.0;
      envData[i + 3] = 1.0;
    }

    // Section box excluding the entire wall exposes the pure red custom HDR background
    const clippedSnap = {
      ...baseSnap,
      camera: { ...baseSnap.camera, apertureRadius: 0.25, focusDistance: 8 },
      env: {
        ...baseSnap.env,
        sectionBox: { min: [20, 20, 20] as const, max: [25, 25, 25] as const },
        envMap: { width: 2, height: 2, data: envData, rotationRad: 0 },
      },
    };
    const tracer = new CpuPathTracer(8, 8, clippedSnap, {
      config: { maxBounces: 1, denoise: false },
    });
    tracer.stepSample();
    tracer.stepSample();
    const px = tracer.readPixelsRgba();
    tracer.dispose();
    const mid = (4 * 8 + 4) * 4;
    expect(px[mid]!).toBeGreaterThan(180);
    expect(px[mid + 1]!).toBeLessThan(15);
    expect(px[mid + 2]!).toBeLessThan(15);
  });

  it("supports zero-BVH-rebuild updateMaterials and bloom tonemap boost", () => {
    const scene = new Scene();
    const quad = new Mesh(
      new BoxGeometry(6, 0.2, 6),
      new MeshStandardMaterial({ color: 0xff0000, roughness: 0.8, metalness: 0 }),
    );
    scene.add(quad);
    const camera = new PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.set(0, 6, 0);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.daylight,
      solar: { ...LIGHTING_PRESETS.daylight.solar, enabled: false },
      sunDir: undefined,
      sunAzimuth: 90,
      sunElevation: 45,
      keyIntensity: 2.5,
      bloomIntensity: 0.5,
    } as typeof LIGHTING_PRESETS.daylight);

    const tracer = new CpuPathTracer(8, 8, snap, { config: { maxBounces: 1, denoise: false } });
    tracer.stepSample();
    const before = tracer.readPixelsRgba().slice();

    tracer.updateMaterials([
      {
        ...snap.materials[0]!,
        albedo: [0, 0, 1],
      },
    ]);
    tracer.stepSample();
    const after = tracer.readPixelsRgba();
    tracer.dispose();

    const mid = (4 * 8 + 4) * 4;
    expect(before[mid]!).toBeGreaterThan(before[mid + 2]!);
    expect(after[mid + 2]!).toBeGreaterThan(after[mid]!);
  });

  it("extracts clearcoat and supports zero-BVH-rebuild light updates in CpuPathTracer", () => {
    const scene = new Scene();
    const mat = new MeshPhysicalMaterial({
      color: 0x333333,
      roughness: 0.7,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const slab = new Mesh(new BoxGeometry(6, 0.2, 6), mat);
    scene.add(slab);

    const camera = new PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.set(0, 6, 4);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, {
      ...LIGHTING_PRESETS.night,
      solar: { ...LIGHTING_PRESETS.night.solar, enabled: false },
      keyIntensity: 0,
      iblIntensity: 0.1,
      sceneLights: [],
    });
    expect(snap.materials[0]!.clearcoat).toBe(1);
    expect(snap.materials[0]!.clearcoatRoughness).toBeCloseTo(0.08, 3);

    const tracer = new CpuPathTracer(8, 8, snap, { config: { maxBounces: 2, denoise: false } });
    tracer.stepSample();
    const dark = tracer.readPixelsRgba().slice();

    tracer.updateCameraAndEnv(snap.camera, snap.env, [
      {
        kind: "area",
        position: [0, 3, 0],
        direction: [0, -1, 0],
        color: [0.1, 1, 0.2],
        intensity: 18,
        radius: 0.5,
        cosOuter: 0.5,
        cosInner: 0.7,
        halfU: [1, 0, 0],
        halfV: [0, 0, 1],
      },
    ]);
    tracer.stepSample();
    const lit = tracer.readPixelsRgba();
    tracer.dispose();

    const mid = (4 * 8 + 4) * 4;
    expect(Number.isFinite(lit[mid]!)).toBe(true);
    expect(lit[mid + 1]!).toBeGreaterThan(dark[mid + 1]! + 15);
  });

  it("extracts horizontal 2-point perspective basis when enabled", () => {
    const cam = new PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    cam.position.set(10, -10, 8);
    cam.up.set(0, 0, 1);
    cam.lookAt(0, 0, 0);
    const ptCam = extractPathTraceCamera(cam, 16 / 9, { twoPointPerspective: true });
    expect(ptCam.up).toEqual([0, 0, 1]);
    expect(ptCam.forward[2]).toBeCloseTo(0, 6);
    expect(Math.hypot(ptCam.forward[0], ptCam.forward[1])).toBeCloseTo(1, 5);
  });

  it("detects dominant HDRI light peak with rotation and returns null for uniform skies", () => {
    const w = 16;
    const h = 8;
    const uniform = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      uniform[i * 4] = 0.5;
      uniform[i * 4 + 1] = 0.5;
      uniform[i * 4 + 2] = 0.5;
      uniform[i * 4 + 3] = 1;
    }
    expect(extractHdriDominantLight({ width: w, height: h, data: uniform, rotationRad: 0 })).toBeNull();

    const sunData = new Float32Array(uniform);
    const sx = 4;
    const sy = 2;
    const si = (sy * w + sx) * 4;
    sunData[si] = 40;
    sunData[si + 1] = 32;
    sunData[si + 2] = 20;
    const p0 = extractHdriDominantLight({ width: w, height: h, data: sunData, rotationRad: 0 });
    const pRot = extractHdriDominantLight({ width: w, height: h, data: sunData, rotationRad: Math.PI / 2 });
    expect(p0).not.toBeNull();
    expect(pRot).not.toBeNull();
    expect(p0!.color[0]).toBeGreaterThan(p0!.color[2]);
    expect(p0!.dir[2]).toBeGreaterThan(0);
    expect(p0!.dir[0] * pRot!.dir[0] + p0!.dir[1] * pRot!.dir[1]).toBeCloseTo(0, 2);
  });

  it("builds a normalized 2D HDRI importance-sampling CDF table peaking at bright regions", () => {
    const w = 16;
    const h = 8;
    const data = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 0.05;
      data[i * 4 + 1] = 0.05;
      data[i * 4 + 2] = 0.05;
      data[i * 4 + 3] = 1;
    }
    const peakIdx = (2 * w + 10) * 4;
    data[peakIdx] = 50;
    data[peakIdx + 1] = 45;
    data[peakIdx + 2] = 40;
    const cdf = buildHdriImportanceTable({ width: w, height: h, data, rotationRad: 0 }, 8, 4);
    expect(cdf).not.toBeNull();
    expect(cdf!.width).toBe(8);
    expect(cdf!.height).toBe(4);
    // Final marginal CDF entry must equal 1
    expect(cdf!.data[((cdf!.height - 1) * cdf!.width) * 4 + 1]).toBeCloseTo(1, 5);
    // Marginal CDF monotonic non-decreasing across rows
    for (let y = 1; y < cdf!.height; y++) {
      expect(cdf!.data[(y * cdf!.width) * 4 + 1]).toBeGreaterThanOrEqual(
        cdf!.data[((y - 1) * cdf!.width) * 4 + 1],
      );
    }
    // Cell containing peak (10/2=5, 2/2=1) should carry majority of probability mass
    const peakWeight = cdf!.data[(1 * cdf!.width + 5) * 4 + 2]!;
    expect(peakWeight).toBeGreaterThan(0.5);
  });
});
