import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type SolidEntity } from "./entity";
import { pt } from "../geometry/vec";
import {
  MATERIAL_CARRIERS,
  assignMaterial,
  attachTexturePatch,
  attachTexturesPatch,
  canCarryMaterial,
  duplicateMaterial,
  duplicateName,
  hexToMaterialColor,
  materialColorHex,
  materialDeleteRefusal,
  materialNameRefusal,
  materialSourceKey,
  materialsNamed,
  newMaterial,
  newMaterialId,
  nextMaterialName,
  pbrPatch,
  rangeRefusal,
  removeTexturePatch,
  updateTexturePatch,
} from "./materialEdit";
import { MATERIAL_SOURCES, type Material } from "./material";
import { CATALOG } from "../../i18n/catalog";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * The Materials panel's RULES (`docs/internal/MATERIALS_SCOPE.md` §9) — one module that the
 * panel, the Properties row and MATERIALASSIGN all ask.
 */
afterEach(resetLanguageSource);

const box = (id: string, material?: string): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 6, height: 4 },
  ...(material !== undefined ? { material } : {}),
});

const named = (id: string, name: string): Material => newMaterial(id, name);

describe("a new material is the FORMAT's default, made here", () => {
  it("holds openNURBS's measured defaults and says it was made in Draft", () => {
    const m = newMaterial("id-1", "Brick");
    expect(m).toMatchObject({
      id: "id-1",
      name: "Brick",
      ambient: { r: 0, g: 0, b: 0, a: 1 },
      specular: { r: 1, g: 1, b: 1, a: 1 },
      shine: 0,
      indexOfRefraction: 1,
      fresnelIndexOfRefraction: 1.56,
      fresnelReflections: false,
      disableLighting: false,
      textures: [],
      source: "draft",
    });
    // 126/255 exactly — the byte a new material from the 3DM library reads.
    expect(materialColorHex(m.diffuse)).toBe("#7e7e7e");
    expect(m.pbr).toBeUndefined();
  });

  it("⚠ gets a UUID id, because 3DM export keeps only a UUID as the material's own", () => {
    const id = newMaterialId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(newMaterialId()).not.toBe(id);
  });
});

describe("names — refused when TYPED into a clash, kept when a FILE brought one", () => {
  const table = [named("a", "Red"), named("b", "White"), named("c", "White")];

  it("next name and duplicate name skip what is taken, case-insensitively", () => {
    expect(nextMaterialName([])).toBe("Material1");
    expect(nextMaterialName([named("x", "material1")])).toBe("Material2");
    expect(duplicateName(table, "Red")).toBe("Red (2)");
    expect(duplicateName([...table, named("d", "Red (2)")], "Red")).toBe("Red (3)");
    // Duplicating a duplicate counts from the base, not "Red (2) (2)".
    expect(duplicateName([...table, named("d", "Red (2)")], "Red (2)")).toBe("Red (3)");
  });

  it("an empty name and a clash with ANOTHER material are refused; its own name is not", () => {
    setLanguageSource(() => "en-US");
    expect(materialNameRefusal(table, "  ")).toBe(CATALOG["material.validate.needsName"]);
    expect(materialNameRefusal(table, "red")).toMatch(/"Red" already exists/);
    expect(materialNameRefusal(table, "RED", "a")).toBeNull();
    expect(materialNameRefusal(table, "Brick")).toBeNull();
  });

  it("⚠ a file's five same-named materials stay five — lookup returns them all", () => {
    expect(materialsNamed(table, " white ").map((m) => m.id)).toEqual(["b", "c"]);
  });
});

describe("⛔ delete is REFUSED while anything names the material — Layers' rule", () => {
  it("counts model objects AND geometry inside block definitions", () => {
    setLanguageSource(() => "en-US");
    const d = new Drawing("d", "D");
    d.setMaterial(named("m1", "Brick"));
    d.setMaterial(named("m2", "Glass"));
    expect(materialDeleteRefusal(d, "m1")).toBeNull();
    d.add(box("B1", "m1"));
    expect(materialDeleteRefusal(d, "m1")).toBe(
      '1 object still uses "Brick". Assign it another material first.',
    );
    // ⚠ Inside a definition too: there is no layer 0 for a material to fall to.
    d.setBlock({ id: "Door", name: "Door", basePoint: pt(0, 0), entities: [box("in", "m2")] });
    expect(d.materialUsage().get("m2")).toBe(1);
    expect(materialDeleteRefusal(d, "m2")).toMatch(/1 object still uses "Glass"/);
    expect(materialDeleteRefusal(d, "gone")).toBe(CATALOG["material.refuse.noSuch"]);
  });
});

describe("which objects can carry a material", () => {
  it("solids, surfaces and regions — a line cannot be GIVEN one", () => {
    expect([...MATERIAL_CARRIERS].sort()).toEqual(["region", "solid", "surface"]);
    expect(canCarryMaterial(box("b"))).toBe(true);
    expect(canCarryMaterial(makeLine("l", pt(0, 0), pt(1, 0), "0"))).toBe(false);
  });

  it("assign skips what cannot carry one and leaves what already has it out of the step", () => {
    const line = makeLine("l", pt(0, 0), pt(1, 0), "0");
    const r = assignMaterial([box("a"), box("b", "m1"), line], "m1");
    expect(r.skipped).toBe(1);
    expect(r.unchanged).toBe(1);
    expect(r.before.map((e) => e.id)).toEqual(["a"]);
    expect(r.after[0]).toMatchObject({ id: "a", material: "m1" });
  });

  it("⚠ CLEAR reaches an imported curve that names one — the way back is not narrower", () => {
    const curve = { ...makeLine("l", pt(0, 0), pt(1, 0), "0"), material: "m1" } as Entity;
    const r = assignMaterial([curve, box("b", "m1"), box("c")], undefined);
    expect(r.before.map((e) => e.id)).toEqual(["l", "b"]);
    // Absence is what "none" means — the key is REMOVED, not set to undefined.
    for (const e of r.after) expect("material" in e).toBe(false);
    expect(r.unchanged).toBe(1);
  });
});

describe("colours are a flat chip and a picked hex — the alpha survives", () => {
  it("hex round trip is exact on the 8-bit grid and keeps the old alpha", () => {
    const keep = { r: 0, g: 0, b: 0, a: 0.25 };
    const c = hexToMaterialColor("#ff8000", keep)!;
    expect(c).toEqual({ r: 1, g: 128 / 255, b: 0, a: 0.25 });
    expect(materialColorHex(c)).toBe("#ff8000");
    expect(hexToMaterialColor("red", keep)).toBeNull();
  });
});

describe("ranges", () => {
  it("each rule refuses outside its range and says so", () => {
    setLanguageSource(() => "en-US");
    expect(rangeRefusal("unit", 1)).toBeNull();
    expect(rangeRefusal("unit", 1.01)).toBe(CATALOG["material.validate.unit"]);
    expect(rangeRefusal("shine", 255)).toBeNull();
    expect(rangeRefusal("shine", 256)).toBe(CATALOG["material.validate.shine"]);
    expect(rangeRefusal("positive", 0)).toBe(CATALOG["material.validate.positive"]);
    expect(rangeRefusal("nonNegative", 0)).toBeNull();
    expect(rangeRefusal("finite", -40)).toBeNull();
    expect(rangeRefusal("finite", Number.NaN)).toBe(CATALOG["material.validate.number"]);
  });
});

describe("duplicate and PBR patches copy, never share", () => {
  it("a duplicate is deep, renamed, re-identified and marked as made here", () => {
    const m: Material = {
      ...named("a", "Red"),
      source: "3dm",
      textures: [
        { slot: "bump", path: "/b.png", enabled: true, repeat: { u: 1, v: 1 }, offset: { u: 0, v: 0 }, rotation: 0 },
      ],
    };
    const copy = duplicateMaterial(m, "b", "Red (2)");
    expect(copy).toMatchObject({ id: "b", name: "Red (2)", source: "draft" });
    expect(copy.textures).toEqual(m.textures);
    copy.diffuse.r = 0.5;
    copy.textures[0]!.repeat.u = 9;
    expect(m.diffuse.r).not.toBe(0.5);
    expect(m.textures[0]!.repeat.u).toBe(1);
  });

  it("pbrPatch is null for a legacy material — the panel never invents a PBR half", () => {
    expect(pbrPatch(named("a", "A"), { metallic: 1 })).toBeNull();
  });
});

describe("every source has a label in the catalogue", () => {
  it("⚠ written out per tag, and each resolves", () => {
    for (const s of [...MATERIAL_SOURCES, undefined]) {
      expect(CATALOG[materialSourceKey(s)], String(s)).toBeTruthy();
    }
  });
});

describe("texture attachment helpers", () => {
  const mkTex = (slot: "diffuse" | "bump", path: string) => ({
    slot,
    path,
    enabled: true,
    repeat: { u: 1, v: 1 },
    offset: { u: 0, v: 0 },
    rotation: 0,
    blend: 1,
  });

  it("attaches, replaces by slot, updates UV/toggle, and removes cleanly", () => {
    let m = named("m1", "Stone");
    const p1 = attachTexturesPatch(m, [mkTex("diffuse", "procedural:concrete"), mkTex("bump", "procedural:concrete")]);
    expect(p1.textures).toHaveLength(2);
    m = { ...m, ...p1 };

    const p2 = attachTexturePatch(m, mkTex("diffuse", "data:image/png;base64,AAA"));
    expect(p2.textures).toHaveLength(2);
    expect(p2.textures![0]!.path).toBe("data:image/png;base64,AAA");
    expect(p2.textures![1]!.slot).toBe("bump");
    m = { ...m, ...p2 };

    const p3 = updateTexturePatch(m, 0, { enabled: false, repeat: { u: 3, v: 2 }, blend: 0.5 });
    expect(p3).not.toBeNull();
    expect(p3!.textures![0]).toMatchObject({ enabled: false, repeat: { u: 3, v: 2 }, blend: 0.5 });
    expect(updateTexturePatch(m, 9, { enabled: false })).toBeNull();

    const p4 = removeTexturePatch(m, 0);
    expect(p4?.textures).toHaveLength(1);
    expect(p4?.textures![0]!.slot).toBe("bump");
    expect(removeTexturePatch(m, -1)).toBeNull();
  });
});
