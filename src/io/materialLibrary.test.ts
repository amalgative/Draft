import { describe, expect, it } from "vitest";
import { newMaterial } from "../engine/scene/materialEdit";
import { makePresetMaterial } from "../engine/render3d/pbrMaterials";
import {
  listMaterialLibrary,
  parseMaterialPreset,
  saveMaterialToLibrary,
  serializeMaterialPreset,
  type MaterialLibraryHost,
} from "./materialLibrary";

describe("materialLibrary", () => {
  it("round-trips a material preset including PBR fields and textures", () => {
    const src = makePresetMaterial("BrushedSteel", "m-src");
    src.textures.push({
      slot: "bump",
      path: "procedural:brushed-metal",
      enabled: true,
      repeat: { u: 2, v: 2 },
      offset: { u: 0, v: 0 },
      rotation: 0,
      blend: 0.75,
    });
    const text = serializeMaterialPreset(src);
    const loaded = parseMaterialPreset(text);
    expect(loaded).not.toBeNull();
    expect(loaded!.name).toBe("BrushedSteel");
    expect(loaded!.id).not.toBe("m-src");
    expect(loaded!.pbr?.metallic).toBeCloseTo(src.pbr!.metallic, 6);
    expect(loaded!.textures.length).toBe(src.textures.length);
    expect(loaded!.textures.some((tx) => tx.path === "procedural:brushed-metal")).toBe(true);
  });

  it("ignores malformed JSON and non-material objects without throwing", () => {
    expect(parseMaterialPreset("{broken json")).toBeNull();
    expect(parseMaterialPreset("[]")).toBeNull();
    expect(parseMaterialPreset('{"foo":"bar"}')).toBeNull();
  });

  it("lists and saves preset files via the host", async () => {
    const files = new Map<string, string>([
      ["/mats/notes.txt", "ignore"],
      ["/mats/broken.ammat.json", "{bad"],
    ]);
    const host: MaterialLibraryHost = {
      async listDir() {
        return [...files.keys()].map((p) => ({
          name: p.split("/").pop()!,
          path: p,
          isDir: false,
          size: 10,
          modified: 0,
          hidden: false,
        }));
      },
      async readTextFile(path) {
        const v = files.get(path);
        if (v === undefined) throw new Error("ENOENT");
        return v;
      },
      async writeTextFile(path, contents) {
        files.set(path, contents);
      },
    };

    const mat = newMaterial("m1", "Oak Satin");
    mat.diffuse = { r: 0.6, g: 0.4, b: 0.2, a: 1 };
    const savedPath = await saveMaterialToLibrary("/mats", mat, host);
    expect(savedPath).toBe("/mats/Oak Satin.ammat.json");

    const entries = await listMaterialLibrary("/mats", host);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toBe("Oak Satin");
    expect(entries[0]!.material.diffuse.r).toBeCloseTo(0.6, 5);
  });
});
