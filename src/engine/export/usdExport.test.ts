import { describe, expect, it } from "vitest";
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, Scene } from "three";
import { LIGHTING_PRESETS } from "../render3d/lightingRig";
import { extractPathTraceScene } from "../render3d/pathTracer/sceneSnapshot";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import {
  exportSceneSnapshotToUsda,
  exportSceneSnapshotToUsdaChunks,
  exportThreeSceneToUsdaChunks,
  exportUsda,
} from "./usdExport";

describe("OpenUSD (.usda) Exporter (Stage 3)", () => {
  it("exports a full Render Studio scene snapshot with UsdPreviewSurface, lights, and camera", () => {
    const scene = new Scene();
    const box = new Mesh(
      new BoxGeometry(2, 2, 2),
      new MeshPhysicalMaterial({
        color: 0xcc6644,
        roughness: 0.35,
        metalness: 0.1,
        transmission: 0.5,
        ior: 1.52,
      }),
    );
    const floor = new Mesh(
      new BoxGeometry(10, 10, 0.2),
      new MeshStandardMaterial({ color: 0x808080, roughness: 0.9 }),
    );
    scene.add(box, floor);

    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(6, -6, 4);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const rig = {
      ...LIGHTING_PRESETS.daylight,
      sceneLights: [
        {
          id: "l1",
          name: "Key Spot",
          kind: "point" as const,
          enabled: true,
          x: 2,
          y: 2,
          z: 5,
          targetX: 0,
          targetY: 0,
          targetZ: 0,
          color: 0xffffff,
          intensity: 3.0,
          distance: 20,
          angleDeg: 35,
        },
      ],
    };

    const snap = extractPathTraceScene(scene, camera, rig, { aspect: 16 / 9 });
    const usda = exportSceneSnapshotToUsda(snap, "Canal Library");

    expect(usda.startsWith("#usda 1.0")).toBe(true);
    expect(usda).toContain('upAxis = "Z"');
    expect(usda).toContain('defaultPrim = "Root"');
    expect(usda).toContain('info:id = "UsdPreviewSurface"');
    expect(usda).toContain('def Mesh "Mesh_0"');
    expect(usda).toContain('def DistantLight "Sun"');
    expect(usda).toContain('def SphereLight "Light_0"');
    expect(usda).toContain('def Camera "MainCamera"');
    expect(usda).toContain("float inputs:ior = 1.52");
  });

  it("exports drawing solids cleanly and handles empty drawings", () => {
    const empty = new Drawing("d-empty", "Empty");
    const emptyOut = exportUsda(empty);
    expect(emptyOut.report.solids).toBe(0);
    expect(emptyOut.report.triangles).toBe(0);
    expect(emptyOut.text.startsWith("#usda 1.0")).toBe(true);

    const d = new Drawing("d-box", "Widget");
    const solid: SolidEntity = {
      id: "s1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 6, height: 4 },
    };
    d.add(solid);
    const out = exportUsda(d);
    expect(out.report.solids).toBe(1);
    expect(out.report.triangles).toBeGreaterThanOrEqual(12);
    expect(out.text).toContain('def Mesh "Solid_0"');
    expect(out.text).toContain("Widget");
  });

  it("streams bounded chunks matching exportSceneSnapshotToUsda for dense scenes", () => {
    const scene = new Scene();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x336699 }));
    for (let i = 0; i < 60; i++) {
      const m = box.clone();
      m.position.set(i, 0, 0);
      scene.add(m);
    }
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(10, -10, 8);
    camera.lookAt(10, 0, 0);
    camera.updateMatrixWorld();

    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { aspect: 16 / 9 });
    const chunks = exportSceneSnapshotToUsdaChunks(snap, "Dense");
    expect(chunks.length).toBeGreaterThan(1);
    const joined = chunks.join("");
    expect(joined).toBe(exportSceneSnapshotToUsda(snap, "Dense"));
    expect(joined.startsWith("#usda 1.0")).toBe(true);
    expect(joined).toContain('def Mesh "Mesh_0"');
  });

  it("emits welded USD prototypes with instanceable references for InstancedMesh", () => {
    const scene = new Scene();
    const mat = new MeshStandardMaterial({ color: 0x339966, roughness: 0.7 });
    const inst = new InstancedMesh(new BoxGeometry(1, 1, 3), mat, 25);
    for (let i = 0; i < 25; i++) {
      inst.setMatrixAt(i, new Matrix4().makeTranslation(i * 2, 0, 1.5));
    }
    inst.instanceMatrix.needsUpdate = true;
    scene.add(inst);

    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(10, -20, 8);
    camera.lookAt(10, 0, 1.5);
    camera.updateMatrixWorld();

    const instancedText = exportThreeSceneToUsdaChunks(scene, camera, LIGHTING_PRESETS.daylight, {
      sceneName: "Forest",
    }).join("");
    const snap = extractPathTraceScene(scene, camera, LIGHTING_PRESETS.daylight, { aspect: 16 / 9 });
    const flatText = exportSceneSnapshotToUsda(snap, "Forest");

    expect(instancedText).toContain('def Scope "Prototypes"');
    expect(instancedText).toContain('def Mesh "Proto_0"');
    expect(instancedText).toContain("instanceable = true");
    expect(instancedText.length).toBeLessThan(flatText.length);
  });
});
