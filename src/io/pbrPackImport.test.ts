import { describe, expect, it } from "vitest";
import { zipStore } from "./zipStore";
import {
  detectPbrTextureSlot,
  importPbrPackFromEntries,
  importPbrPackZip,
  inferPackMaterialName,
  parseMaterialX,
} from "./pbrPackImport";

const enc = new TextEncoder();
const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1,
  8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0,
  5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe("PBR Texture Pack & MaterialX importer", () => {
  it("detects PBR texture slots across Poly Haven, AmbientCG, Megascans, and Unreal naming", () => {
    expect(detectPbrTextureSlot("red_brick_2k_diff.jpg")).toBe("diffuse");
    expect(detectPbrTextureSlot("Concrete012_4K-JPG_Color.jpg")).toBe("diffuse");
    expect(detectPbrTextureSlot("oak_planks_Albedo.png")).toBe("diffuse");
    expect(detectPbrTextureSlot("wall_nor_gl.png")).toBe("bump");
    expect(detectPbrTextureSlot("metal_Normal.png")).toBe("bump");
    expect(detectPbrTextureSlot("stone_rough.png")).toBe("pbrRoughness");
    expect(detectPbrTextureSlot("steel_Metallic.png")).toBe("pbrMetallic");
    expect(detectPbrTextureSlot("floor_AO.png")).toBe("pbrAmbientOcclusion");
    expect(detectPbrTextureSlot("leaf_Opacity.png")).toBe("transparency");
    expect(detectPbrTextureSlot("panel_Emissive.png")).toBe("pbrEmission");
    expect(detectPbrTextureSlot("notes.txt")).toBeNull();
  });

  it("infers clean material names from texture filenames", () => {
    expect(inferPackMaterialName(["red_brick_wall_2k_diff.jpg"])).toBe("Red Brick Wall");
    expect(inferPackMaterialName(["Oak_Planks_Roughness.png"])).toBe("Oak Planks");
  });

  it("parses MaterialX standard_surface and UsdPreviewSurface with sibling textures", () => {
    const mtlx = `<?xml version="1.0"?>
<materialx version="1.38">
  <nodegraph name="NG_Brick">
    <tiledimage name="img_diff" type="color3">
      <input name="file" type="filename" value="brick_diff.png" />
    </tiledimage>
    <tiledimage name="img_rough" type="float">
      <input name="file" type="filename" value="brick_rough.png" />
    </tiledimage>
    <output name="out_diff" type="color3" nodename="img_diff" />
    <output name="out_rough" type="float" nodename="img_rough" />
  </nodegraph>
  <standard_surface name="SS_Brick" type="surfaceshader">
    <input name="base_color" type="color3" value="0.7, 0.3, 0.2" nodegraph="NG_Brick" output="out_diff" />
    <input name="specular_roughness" type="float" value="0.75" nodegraph="NG_Brick" output="out_rough" />
    <input name="metalness" type="float" value="0.05" />
    <input name="coat" type="float" value="0.2" />
  </standard_surface>
  <surfacematerial name="Architectural_Brick" type="material">
    <input name="surfaceshader" type="surfaceshader" nodename="SS_Brick" />
  </surfacematerial>
  <UsdPreviewSurface name="Brass_Plate" type="surfaceshader">
    <input name="diffuseColor" type="color3" value="0.85, 0.68, 0.3" />
    <input name="metallic" type="float" value="0.95" />
    <input name="roughness" type="float" value="0.22" />
  </UsdPreviewSurface>
</materialx>`;

    const siblings = new Map<string, Uint8Array>([
      ["textures/brick_diff.png", TINY_PNG],
      ["brick_rough.png", TINY_PNG],
    ]);

    const mats = parseMaterialX(mtlx, siblings);
    expect(mats).toHaveLength(2);
    const brick = mats[0]!;
    expect(brick.name).toBe("Architectural Brick");
    expect(brick.source).toBe("mtlx");
    expect(brick.pbr?.roughness).toBeCloseTo(0.75, 2);
    expect(brick.pbr?.clearcoat).toBeCloseTo(0.2, 2);
    expect(brick.textures.some((tx) => tx.slot === "diffuse" && tx.path.startsWith("data:image/png;base64,"))).toBe(true);
    expect(brick.textures.some((tx) => tx.slot === "pbrRoughness")).toBe(true);

    const brass = mats[1]!;
    expect(brass.name).toBe("Brass Plate");
    expect(brass.pbr?.metallic).toBeCloseTo(0.95, 2);
  });

  it("imports a .zip PBR texture pack via zipStore + importPbrPackZip", async () => {
    const zip = zipStore([
      { name: "concrete_2k_diff.png", bytes: TINY_PNG },
      { name: "concrete_2k_rough.png", bytes: TINY_PNG },
      { name: "concrete_2k_nor_gl.png", bytes: TINY_PNG },
      { name: "concrete_2k_ao.png", bytes: TINY_PNG },
      { name: "concrete_2k_disp.png", bytes: TINY_PNG },
    ]);
    const mats = await importPbrPackZip(zip, "concrete_pack.zip");
    expect(mats).toHaveLength(1);
    const mat = mats[0]!;
    expect(mat.name).toBe("Concrete");
    expect(mat.textures.some((tx) => tx.slot === "diffuse")).toBe(true);
    expect(mat.textures.some((tx) => tx.slot === "pbrRoughness")).toBe(true);
    expect(mat.textures.some((tx) => tx.slot === "bump")).toBe(true);
    expect(mat.textures.some((tx) => tx.slot === "pbrAmbientOcclusion")).toBe(true);

    // Direct entries with MaterialX take precedence over bare images
    const mtlxMats = importPbrPackFromEntries([
      { name: "mat.mtlx", bytes: enc.encode('<materialx><standard_surface name="M"><input name="metalness" value="0.9"/></standard_surface></materialx>') },
      { name: "m_diff.png", bytes: TINY_PNG },
    ]);
    expect(mtlxMats[0]?.source).toBe("mtlx");
  });
});
