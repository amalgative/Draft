import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { BY_LAYER } from "../scene/entity";
import { ON_MATERIAL_DEFAULTS, type Material } from "../scene/material";
import {
  extractPbrProps,
  generateBoxUVs,
  generateProceduralTextureData,
  isProceduralTexturePath,
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  PROCEDURAL_TEXTURE_IDS,
  resolveEntityMaterial,
  uvScaleForBaseUnit,
} from "./pbrMaterials";

describe("pbrMaterials", () => {
  it("generates box-projection UVs orthogonal to dominant face normal axes", () => {
    const positions = new Float32Array([
      10, 20, 30, // +Z top face
      10, 20, 30, // +X side face
      10, 20, 30, // +Y front face
    ]);
    const normals = new Float32Array([
      0, 0, 1,
      1, 0, 0,
      0, 1, 0,
    ]);
    const uvs = generateBoxUVs(positions, normals, 0.1);
    expect(uvs[0]).toBeCloseTo(1.0); // x
    expect(uvs[1]).toBeCloseTo(2.0); // y
    expect(uvs[2]).toBeCloseTo(2.0); // y
    expect(uvs[3]).toBeCloseTo(3.0); // z
    expect(uvs[4]).toBeCloseTo(1.0); // x
    expect(uvs[5]).toBeCloseTo(3.0); // z
  });

  it("resolves entity material before layer material", () => {
    const d = new Drawing("d1", "d1");
    const steel = makePresetMaterial("BrushedSteel", "mat-steel");
    const wood = makePresetMaterial("OakWood", "mat-wood");
    d.setMaterial(steel);
    d.setMaterial(wood);
    d.addLayer({
      id: "WALLS",
      name: "WALLS",
      color: "#ffffff",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
      material: "mat-wood",
    });
    d.add({
      id: "e1",
      layerId: "WALLS",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 5, y: 0 },
    });
    d.add({
      id: "e2",
      layerId: "WALLS",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      material: "mat-steel",
      type: "line",
      a: { x: 0, y: 1 },
      b: { x: 5, y: 1 },
    });

    expect(resolveEntityMaterial(d.get("e1")!, d)?.name).toBe("OakWood");
    expect(resolveEntityMaterial(d.get("e2")!, d)?.name).toBe("BrushedSteel");
  });

  it("builds all 20 PBR presets and deterministic procedural RGBA textures", () => {
    expect(MATERIAL_PRESET_NAMES).toHaveLength(20);
    expect(PROCEDURAL_TEXTURE_IDS).toHaveLength(14);
    for (const name of MATERIAL_PRESET_NAMES) {
      const m = makePresetMaterial(name, `id-${name}`);
      const p = extractPbrProps({ ...ON_MATERIAL_DEFAULTS, ...m });
      expect(p.roughness).toBeGreaterThanOrEqual(0);
      expect(p.roughness).toBeLessThanOrEqual(1);
      expect(p.metalness).toBeGreaterThanOrEqual(0);
      expect(p.metalness).toBeLessThanOrEqual(1);
      if (name === "Glass") {
        expect(p.transparent).toBe(true);
        expect(p.opacity).toBeLessThan(0.5);
      }
      if (p.diffuseTex) {
        const procId = isProceduralTexturePath(p.diffuseTex.path);
        expect(procId).not.toBeNull();
        const tex = generateProceduralTextureData(procId!, 32);
        expect(tex.diffuse.length).toBe(32 * 32 * 4);
        expect(tex.bump.length).toBe(32 * 32 * 4);
        expect(tex.roughness.length).toBe(32 * 32 * 4);
      }
    }
    for (const id of PROCEDURAL_TEXTURE_IDS) {
      expect(isProceduralTexturePath(`procedural:${id}`)).toBe(id);
      const tex = generateProceduralTextureData(id, 16);
      expect(tex.diffuse.length).toBe(16 * 16 * 4);
      expect(tex.bump.length).toBe(16 * 16 * 4);
      expect(tex.roughness.length).toBe(16 * 16 * 4);
    }
  });

  it("extracts opacity, emissive, and AO maps from material textures", () => {
    const tex = (slot: "transparency" | "pbrEmission" | "pbrAmbientOcclusion", path: string) => ({
      slot,
      path,
      enabled: true,
      repeat: { u: 1, v: 1 },
      offset: { u: 0, v: 0 },
      rotation: 0,
    });
    const m: Material = {
      ...ON_MATERIAL_DEFAULTS,
      ...makePresetMaterial("Concrete", "m-multi"),
      name: "MultiMap",
      textures: [
        tex("transparency", "alpha.png"),
        tex("pbrEmission", "glow.png"),
        tex("pbrAmbientOcclusion", "ao.png"),
      ],
    };
    const p = extractPbrProps(m);
    expect(p.opacityTex?.path).toBe("alpha.png");
    expect(p.emissiveTex?.path).toBe("glow.png");
    expect(p.aoTex?.path).toBe("ao.png");
    expect(p.transparent).toBe(true);
  });

  it("derives appropriate world-space UV scale from base unit and BIM model flag", () => {
    expect(uvScaleForBaseUnit("inches", { isBim: true })).toBeCloseTo(1 / 1200);
    expect(uvScaleForBaseUnit("millimeters")).toBeCloseTo(1 / 1200);
    expect(uvScaleForBaseUnit("centimeters")).toBeCloseTo(1 / 120);
    expect(uvScaleForBaseUnit("meters")).toBeCloseTo(1 / 1.2);
    expect(uvScaleForBaseUnit("inches")).toBeCloseTo(1 / 48);
    expect(uvScaleForBaseUnit("feet")).toBeCloseTo(1 / 4);
    expect(uvScaleForBaseUnit("unitless", { extentDiagonal: 24000 })).toBeCloseTo(1 / 1200);
    expect(uvScaleForBaseUnit("unitless", { extentDiagonal: 120 })).toBeCloseTo(0.08);
  });
});
