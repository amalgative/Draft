import { beforeAll, describe, expect, it } from "vitest";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { amdrJson, deserialize, serialize } from "./amdr";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { effectiveMaterial } from "../engine/scene/materialEdit";
import type { EntityId } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { tPlural } from "../i18n/t";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { makeLayer } from "../engine/scene/layer";
import { makeLine } from "../engine/scene/entity";
import { newMaterial } from "../engine/scene/materialEdit";
import type { Material } from "../engine/scene/material";
import { pt } from "../engine/geometry/vec";

/**
 * ⛔⛔ **A 3DM LAYER'S MATERIAL ARRIVES AS THE DRAFT LAYER'S MATERIAL** (fix/076,
 * 2026-10-20).
 *
 * Draft layers have held a material since 0.6.6 (`Layer.material`, the one an
 * object naming none of its own takes), and the DXF and DWG doors fill it. The
 * 3DM door still COUNTED every layer's `renderMaterialIndex` as a loss —
 * *"Draft layers do not carry one yet"* — and dropped it, so every by-layer
 * object of a model arrived without the material the model gave it.
 *
 * ## ⚠ THE FIXTURES
 *
 * Built with the 3DM library's raw binding and written to BYTES, as
 * `threeDmLayerProps.test.ts` and `threeDmMaterials.test.ts` build theirs — no
 * `.3dm` in the private corpus has a layer with a material (measured: all six
 * McNeel samples' layers are `-1`), so a generated model is the only witness.
 * Expected material ids are read off the SOURCE archive through the binding,
 * not off what Draft made of it.
 *
 * What a material HOLDS is not re-tested here: `threeDmMaterials.test.ts`
 * holds every field of every material against the source archive. This file
 * holds that the layer POINTS at the right one.
 */

let reader: ThreeDmLike;
let raw: RawThreeDm;

beforeAll(async () => {
  const { loadThreeDm } = await import("./threeDmLoader");
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
}, 120_000);

interface RawColor {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface RawMaterial {
  id: string;
  name: string;
  diffuseColor: RawColor;
  shine: number;
  toPhysicallyBased(): void;
  physicallyBased(): { metallic: number };
}
interface RawAttributes {
  layerIndex: number;
  materialIndex: number;
  materialSource: unknown;
}
interface RawFile {
  materials(): { count: number; get(i: number): RawMaterial | null; add(m: RawMaterial): void };
  layers(): { count: number; get(i: number): { renderMaterialIndex: number }; add(l: unknown): number };
  objects(): {
    addLine(a: number[], b: number[], at: RawAttributes): string;
    addPoint(p: number[], at: RawAttributes): string;
    addCircle(c: unknown, at: RawAttributes): string;
  };
  toByteArray(): Uint8Array | number[];
}
interface RawThreeDm {
  File3dm: { new (): RawFile; fromByteArray(bytes: Uint8Array): RawFile | null };
  Material: new () => RawMaterial;
  Layer: new () => { name: string; color: RawColor; renderMaterialIndex: number };
  ObjectAttributes: new () => RawAttributes;
  Circle: new (c: number[], r: number) => unknown;
  ObjectMaterialSource: { MaterialFromObject: unknown; MaterialFromLayer: unknown };
}

/**
 * Two materials and three layers — `Plain` with none, `Lit` naming Brass and
 * `Metal` naming Steel, each layer pointing at a DIFFERENT slot so a reader
 * that took the wrong index, or the first material for every layer, fails.
 *
 * Objects: a by-layer line on `Lit`, a by-layer circle on `Metal`, a point on
 * `Lit` that names Steel of its own, and two lines whose material is "from the
 * object" with no index — the authoring application's default material — one
 * on `Lit` and one on `Plain`.
 */
function model(): Uint8Array {
  const f = new raw.File3dm();
  const brass = new raw.Material();
  brass.name = "Brass";
  brass.diffuseColor = { r: 181, g: 166, b: 66, a: 255 };
  brass.shine = 123.37;
  f.materials().add(brass);
  const steel = new raw.Material();
  steel.name = "Steel";
  steel.toPhysicallyBased();
  steel.physicallyBased().metallic = 0.9;
  f.materials().add(steel);

  // ⚠ Layers AFTER the materials: `layers().add` resets an index naming a
  // material not yet in the table to -1 (`threeDmMaterials.test.ts`, measured).
  const layer = (name: string, material: number): void => {
    const l = new raw.Layer();
    l.name = name;
    l.color = { r: 10, g: 20, b: 30, a: 255 };
    l.renderMaterialIndex = material;
    f.layers().add(l);
  };
  layer("Plain", -1);
  layer("Lit", 0);
  layer("Metal", 1);

  const at = (layerIndex: number, own?: number): RawAttributes => {
    const a = new raw.ObjectAttributes();
    a.layerIndex = layerIndex;
    if (own !== undefined) {
      a.materialIndex = own;
      a.materialSource = raw.ObjectMaterialSource.MaterialFromObject; // the MEMBER
    }
    return a;
  };
  f.objects().addLine([0, 0, 0], [10, 0, 0], at(1));
  f.objects().addCircle(new raw.Circle([0, 0, 0], 3), at(2));
  f.objects().addPoint([5, 5, 0], at(1, 1));
  f.objects().addLine([0, 5, 0], [10, 5, 0], at(1, -1));
  // ⚠ The same default on `Plain`, which has NO material: Draft's "none" is what
  // the authoring application draws there, so this one is not a loss.
  f.objects().addLine([0, 9, 0], [10, 9, 0], at(0, -1));
  return new Uint8Array(f.toByteArray());
}

/** The source archive's own answer: each layer's material ID, or null. */
function sourceLayerMaterials(bytes: Uint8Array): (string | null)[] {
  const f = raw.File3dm.fromByteArray(bytes)!;
  const mats = f.materials();
  const ls = f.layers();
  return Array.from({ length: ls.count }, (_, i) => {
    const k = ls.get(i).renderMaterialIndex;
    return k >= 0 ? mats.get(k)!.id : null;
  });
}

function context(drawing: Drawing) {
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${++n}` as EntityId,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { ctx, said };
}

/** IMPORT's own merge, then SAVE and OPEN's door. */
function importedAndReopened(bytes: Uint8Array): { drawing: Drawing; said: string } {
  const d = new Drawing("d", "D");
  const { ctx, said } = context(d);
  expect(mergeThreeDm(ctx, importThreeDm(bytes, () => ctx.nextId(), reader, "", "unitless"))).toBe(true);
  const { drawing } = deserialize(JSON.parse(amdrJson(serialize(d))) as unknown, "reopened");
  const opened = createDrawing();
  opened.adoptFrom(drawing);
  return { drawing: opened, said: said.map((s) => s.text).join("\n") };
}

describe("⛔⛔ a 3DM layer's material arrives on the Draft layer", () => {
  it("each layer names THE SOURCE's material for its slot, and a layer with none has none", () => {
    const bytes = model();
    const want = sourceLayerMaterials(bytes);
    // ⚠ The fixture proves itself: two layers with two DIFFERENT materials.
    expect(want[0]).toBeNull();
    expect(want[1]).not.toBeNull();
    expect(want[2]).not.toBeNull();
    expect(want[1]).not.toBe(want[2]);

    const result = importThreeDm(bytes, () => "e" as EntityId, reader, "", "unitless");
    expect(result.layers.map((l) => l.material ?? null)).toEqual(want);
    // ⚠ Absent, not `undefined` written out: a layer with no material writes no field.
    expect("material" in result.layers[0]!).toBe(false);
  });

  it("…through IMPORT, SAVE and OPEN: a by-layer object takes its layer's material, an object's own still wins", () => {
    const bytes = model();
    const want = sourceLayerMaterials(bytes);
    const { drawing } = importedAndReopened(bytes);
    expect(["Plain", "Lit", "Metal"].map((id) => drawing.layer(id)?.material ?? null)).toEqual(want);

    const nameOf = (id: string | undefined) => (id ? drawing.material(id)?.name : undefined);
    const of = (type: string, y?: number) =>
      [...drawing.modelSpace().all()].find(
        (e) => e.type === type && (y === undefined || (e.type === "line" && e.a.y === y)),
      )!;
    const layerOf = (id: string) => drawing.layer(id);
    expect(nameOf(effectiveMaterial(of("line", 0), layerOf)), "by-layer line on Lit").toBe("Brass");
    expect(nameOf(effectiveMaterial(of("circle"), layerOf)), "by-layer circle on Metal").toBe("Steel");
    expect(nameOf(effectiveMaterial(of("point"), layerOf)), "a point naming its own, on Lit").toBe("Steel");
    // ⚠ The object's own material is still its OWN field, not resolved through the layer.
    expect(of("line", 0).material).toBeUndefined();
    expect(nameOf(of("point").material)).toBe("Steel");
  });

  it("the layer's material is the Draft material made from the 3DM one — the same record, not a second copy", () => {
    const bytes = model();
    const source = raw.File3dm.fromByteArray(bytes)!.materials();
    const { drawing } = importedAndReopened(bytes);
    expect(drawing.materials().map((m) => m.name)).toEqual(["Brass", "Steel"]);
    const brass = drawing.material(drawing.layer("Lit")!.material!)!;
    expect(brass.diffuse).toEqual({ r: 181 / 255, g: 166 / 255, b: 66 / 255, a: 1 });
    // ⚠ The ARCHIVE's value, exactly — it stores a float, so 123.37 is not it.
    expect(brass.shine).toBe(source.get(0)!.shine);
    expect(drawing.material(drawing.layer("Metal")!.material!)!.pbr?.metallic).toBe(
      source.get(1)!.physicallyBased().metallic,
    );
  });
});

describe("what is still lost is SAID — and a kept layer material is not", () => {
  it("no layer is reported as having lost its material; the object on the default material on `Lit` IS reported, the one on `Plain` is not", () => {
    const d = new Drawing("d", "D");
    const { ctx, said } = context(d);
    const result = importThreeDm(model(), () => ctx.nextId(), reader, "", "unitless");
    expect(Object.fromEntries(result.materialLosses)).toEqual({ objectDefaultMaterial: 1 });
    mergeThreeDm(ctx, result);
    const text = said.map((s) => s.text);
    expect(text).toContain(tPlural("fileImport.echo.threeDmObjectDefaultMaterial", 1));
    expect(text.join("\n")).not.toMatch(/layers? in the 3DM file (had|names?) a material/);
  });

  it("a layer naming a material the binding will not hand over arrives with NONE, and that is said", () => {
    // ⚠ A library-written file cannot hold a layer naming a slot that is not
    // there (`layers().add` resets it), so the TABLE is made to refuse slot 0
    // over real bytes — the one stubbed answer in this file.
    const real = reader.File3dm.fromByteArray(model())!;
    const refusing: ThreeDmLike = {
      ...reader,
      File3dm: {
        fromByteArray: () =>
          ({
            ...real,
            objects: () => real.objects(),
            layers: () => real.layers(),
            linetypes: () => real.linetypes?.(),
            settings: () => real.settings?.(),
            materials: () => {
              const t = real.materials();
              return { count: t.count, get: (i: number) => (i === 0 ? null : t.get(i)) };
            },
          }) as unknown as ReturnType<ThreeDmLike["File3dm"]["fromByteArray"]>,
      },
    };
    const d = new Drawing("d", "D");
    const { ctx, said } = context(d);
    const result = importThreeDm(new Uint8Array(0), () => ctx.nextId(), refusing, "", "unitless");
    expect(result.layers.find((l) => l.id === "Lit")!.material).toBeUndefined();
    expect(result.layers.find((l) => l.id === "Metal")!.material).toBeDefined();
    expect(result.materialLosses.get("layerMaterialMissing")).toBe(1);
    expect(result.skipped.get("material")).toBe(1);
    mergeThreeDm(ctx, result);
    expect(said.map((s) => s.text)).toContain(tPlural("fileImport.echo.threeDmLayerMaterialMissing", 1));
  });
});

/**
 * ⛔⛔ **DRAFT → 3DM → DRAFT: a layer's material goes OUT too** (fix/078,
 * 2026-10-20).
 *
 * The writer added the layer table before the material table, and the 3DM
 * library resets a layer's `renderMaterialIndex` naming a slot not yet there —
 * so a layer's material was not written at all, and counted as `layerMaterial`
 * on every save. Here a drawing made in Draft goes out through `3DMOUT`'s
 * writer and comes back through IMPORT's reader and merge: each layer must
 * name the SAME material (by id, which a 3DM keeps), and that material must
 * hold what it held — compared field by field with the one Draft wrote.
 */
describe("⛔⛔ Draft → 3DM → Draft: a layer's material survives the round trip", () => {
  let writer: ThreeDmWriteLike;
  beforeAll(async () => {
    writer = await (await import("./threeDmLoader")).loadThreeDmWriter();
  }, 120_000);

  /** Values chosen to be exact in the archive: 8-bit colours, float32-exact numbers. */
  function drawingWithLayerMaterials(): { d: Drawing; brass: Material; steel: Material } {
    const d = new Drawing("rt", "RT");
    const byte = (r: number, g: number, b: number) => ({ r: r / 255, g: g / 255, b: b / 255, a: 1 });
    const brass: Material = {
      ...newMaterial("6f1c2a5e-0b7d-4c1e-9a3f-1d2e3f405162", "Brass"),
      diffuse: byte(181, 166, 66),
      specular: byte(7, 8, 9),
      shine: 64,
      transparency: 0.25,
      reflectivity: 0.5,
    };
    const steel: Material = {
      ...newMaterial("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "Steel"),
      diffuse: byte(90, 95, 100),
      shine: 128,
    };
    d.setMaterial(brass);
    d.setMaterial(steel);
    d.addLayer({ ...makeLayer("Lit", "#0a141e"), material: brass.id });
    d.addLayer({ ...makeLayer("Metal", "#0a141e"), material: steel.id });
    d.addLayer(makeLayer("Plain", "#0a141e"));
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), "Lit"));
    d.add(makeLine(d.nextId(), pt(0, 5), pt(10, 5), "Metal"));
    d.add(makeLine(d.nextId(), pt(0, 9), pt(10, 9), "Plain"));
    return { d, brass, steel };
  }

  it("each layer comes back naming the same material, holding the same fields — and no loss is said", () => {
    const { d, brass, steel } = drawingWithLayerMaterials();
    const out = exportThreeDm(d, writer, "millimeters");
    expect(out.bytes, "the writer produced no archive").not.toBeNull();
    expect(out.approximated.get("layerMaterialMissing")).toBeUndefined();

    const back = new Drawing("back", "BACK");
    const { ctx } = context(back);
    expect(mergeThreeDm(ctx, importThreeDm(out.bytes!, () => ctx.nextId(), reader, "", "millimeters"))).toBe(true);
    expect(back.layer("Lit")?.material, "Lit's material").toBe(brass.id);
    expect(back.layer("Metal")?.material, "Metal's material").toBe(steel.id);
    expect(back.layer("Plain")?.material).toBeUndefined();
    // ⚠ The material the layer names holds what Draft wrote, field by field —
    // `source` aside, which says which door it came through.
    for (const m of [brass, steel]) {
      expect({ ...back.material(m.id)!, source: undefined }, m.name).toEqual({ ...m, source: undefined });
    }
  });

  it("a layer naming a material the drawing does not hold is written without one, and SAID — the one loss left", () => {
    const { d } = drawingWithLayerMaterials();
    d.updateLayer("Plain", { material: "not-in-the-table" });
    const out = exportThreeDm(d, writer, "millimeters");
    expect(out.approximated.get("layerMaterialMissing")).toBe(1);
    const f = raw.File3dm.fromByteArray(out.bytes!)!;
    const ls = f.layers();
    const indexes = Object.fromEntries(
      Array.from({ length: ls.count }, (_, i) => {
        const l = ls.get(i) as unknown as { name: string; renderMaterialIndex: number };
        return [l.name, l.renderMaterialIndex];
      }),
    );
    expect(indexes).toMatchObject({ Lit: 0, Metal: 1, Plain: -1 });
  });
});
