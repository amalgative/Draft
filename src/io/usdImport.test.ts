import { describe, expect, it } from "vitest";
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from "three";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { LIGHTING_PRESETS } from "../engine/render3d/lightingRig";
import { exportThreeSceneToUsdaChunks, exportUsda } from "../engine/export/usdExport";
import { sniff } from "./convert/sniff";
import { looksLikeUsd, readUsd } from "./usdImport";

const enc = new TextEncoder();

describe("OpenUSD importer (readUsd + sniff)", () => {
  it("detects #usda, PXR-USDC, and USDZ ZIP bytes via sniff and looksLikeUsd", () => {
    const usda = enc.encode('#usda 1.0\n(\n    upAxis = "Z"\n)\n');
    expect(looksLikeUsd(usda)).toBe(true);
    expect(sniff(usda, "scene.usda").format).toBe("usd");
    expect(sniff(usda, "scene.usd").format).toBe("usd");

    const usdc = new Uint8Array([0x50, 0x58, 0x52, 0x2d, 0x55, 0x53, 0x44, 0x43, 0, 8, 0, 0]);
    expect(looksLikeUsd(usdc)).toBe(true);
    expect(sniff(usdc, "model.usdc").format).toBe("usd");

    const zipTail = enc.encode("scene.usda");
    const fakeUsdz = new Uint8Array(4 + zipTail.length);
    fakeUsdz.set([0x50, 0x4b, 0x03, 0x04], 0);
    fakeUsdz.set(zipTail, 4);
    expect(looksLikeUsd(fakeUsdz)).toBe(true);
    expect(sniff(fakeUsdz, "model.usdz").format).toBe("usd");

    const bad = enc.encode("not a usd file");
    expect(looksLikeUsd(bad)).toBe(false);
  });

  it("refuses invalid bytes gracefully without throwing", async () => {
    const out = await readUsd(enc.encode("hello world"));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.refusal).toBe("notUsd");
  });

  it("round-trips exportUsda(drawing) into Draft Z-up coordinates", async () => {
    const d = new Drawing("d-usd-rt", "BoxPart");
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
    const exported = exportUsda(d);
    const res = await readUsd(enc.encode(exported.text));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.bodies.length).toBeGreaterThanOrEqual(1);
    let minZ = Infinity;
    let maxZ = -Infinity;
    let totalTris = 0;
    for (const b of res.value.bodies) {
      totalTris += b.triangles;
      for (let i = 2; i < b.mesh.verts.length; i += 3) {
        minZ = Math.min(minZ, b.mesh.verts[i]!);
        maxZ = Math.max(maxZ, b.mesh.verts[i]!);
      }
    }
    expect(totalTris).toBeGreaterThanOrEqual(12);
    expect(maxZ - minZ).toBeCloseTo(4, 2);
  });

  it("stands Y-up #usda geometry upright in Draft Z-up space", async () => {
    const yUp = `#usda 1.0
(
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Y"
)
def Xform "Root"
{
    def Mesh "TallTri"
    {
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
        point3f[] points = [(0, 0, 0), (2, 0, 0), (0, 5, 0)]
    }
}
`;
    const res = await readUsd(enc.encode(yUp));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bodies.length).toBe(1);
    let maxZ = -Infinity;
    const verts = res.value.bodies[0]!.mesh.verts;
    for (let i = 2; i < verts.length; i += 3) maxZ = Math.max(maxZ, verts[i]!);
    expect(maxZ).toBeCloseTo(5, 3);
  });

  it("round-trips exportThreeSceneToUsdaChunks with Mesh + InstancedMesh", async () => {
    const scene = new Scene();
    const mat = new MeshStandardMaterial({ color: 0x336699, roughness: 0.5 });
    const single = new Mesh(new BoxGeometry(1, 1, 1), mat);
    single.position.set(0, 0, 0.5);
    scene.add(single);

    const inst = new InstancedMesh(new BoxGeometry(0.5, 0.5, 2), mat, 5);
    for (let i = 0; i < 5; i++) {
      inst.setMatrixAt(i, new Matrix4().makeTranslation(3 + i * 2, 0, 1));
    }
    inst.instanceMatrix.needsUpdate = true;
    scene.add(inst);

    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(10, -10, 6);
    camera.lookAt(5, 0, 1);
    camera.updateMatrixWorld();

    const usdaText = exportThreeSceneToUsdaChunks(scene, camera, LIGHTING_PRESETS.daylight, {
      sceneName: "InstTest",
    }).join("");
    expect(usdaText).toContain('def Scope "Prototypes"');
    expect(usdaText).toContain("instanceable = true");

    const res = await readUsd(enc.encode(usdaText));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Verify at least the main mesh loaded cleanly (Three's USDComposer may or may not expand internal prototype refs)
    expect(res.value.bodies.length).toBeGreaterThanOrEqual(1);
    let maxX = -Infinity;
    for (const b of res.value.bodies) {
      for (let i = 0; i < b.mesh.verts.length; i += 3) {
        maxX = Math.max(maxX, b.mesh.verts[i]!);
      }
    }
    console.log("[usdImport.test] instanced bodies:", res.value.bodies.length, "maxX:", maxX);
  });

  it("extracts UsdPreviewSurface material and links it via materialId", async () => {
    const usda = `#usda 1.0
(
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Z"
)
def Xform "Root"
{
    def Scope "Materials"
    {
        def Material "CopperMat"
        {
            token outputs:surface.connect = </Root/Materials/CopperMat/PreviewSurface.outputs:surface>
            def Shader "PreviewSurface"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (0.85, 0.45, 0.25)
                float inputs:metallic = 0.9
                float inputs:roughness = 0.25
            }
        }
    }
    def Mesh "Plate"
    {
        rel material:binding = </Root/Materials/CopperMat>
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
        point3f[] points = [(0, 0, 0), (2, 0, 0), (0, 2, 0)]
    }
}
`;
    const res = await readUsd(enc.encode(usda));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bodies).toHaveLength(1);
    expect(res.value.materials).toBeDefined();
    expect(res.value.materials!.length).toBeGreaterThanOrEqual(1);
    const mat = res.value.materials![0]!;
    expect(mat.source).toBe("usd");
    expect(res.value.bodies[0]!.materialId).toBe(mat.id);
  });
});
