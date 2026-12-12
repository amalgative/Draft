import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { amdrJson, deserialize, serialize } from "./amdr";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import type { Entity, EntityId } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ THE 3DM MATERIAL ROUND-TRIP GUARD — `docs/internal/MATERIALS_SCOPE.md` §6, ruling 2.
 *
 * Nothing READS a material until they are rendered post-1.0, so the only thing
 * that can fail on a lost field is a round trip. This one is the drafter's whole
 * journey, not a pair of functions:
 *
 *     .3dm → importThreeDm → mergeThreeDm (IMPORT's own merge) → serialize
 *          → amdrJson → deserialize → adoptFrom (OPEN's own door)
 *          → exportThreeDm → the 3DM library reads Draft's bytes
 *
 * ⚠⚠ **THE REFERENCE IS THE SOURCE ARCHIVE, NOT DRAFT.** Both ends are read by
 * `snapshot`, a second reading written here against the raw binding that never
 * goes through `readThreeDmMaterial`. A round trip compared to itself cannot see a
 * field the WRITER dropped — it vanishes from both sides — so the left side is
 * the file Draft was given, read before Draft touched it.
 *
 * ⚠ The 3DM library is on both sides of the PARSE, as in every 3DM test here:
 * this proves Draft keeps what openNURBS hands it, not that openNURBS reads the
 * 3DM authoring application's files.
 */

let writer: ThreeDmWriteLike;
let reader: ThreeDmLike;
let raw: RawThreeDm;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  writer = await loadThreeDmWriter();
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
}, 120_000);

/** The binding as this file drives it — wider than either of Draft's views. */
interface RawColor {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface RawTexture {
  fileName: string;
  textureType: { value: number } | number;
  enabled: boolean;
  repeat: number[];
  offset: number[];
  rotation: number;
}
interface RawPbr {
  supported: boolean;
  [k: string]: unknown;
}
interface RawMaterial {
  id: string;
  name: string;
  renderPlugInId: string;
  [k: string]: unknown;
  getTexture(type: unknown): RawTexture | null;
  setTexture(t: RawTexture): boolean;
  physicallyBased(): RawPbr;
  toPhysicallyBased(): void;
}
interface RawAttributes {
  layerIndex: number;
  materialIndex: number;
  materialSource: { value: number } | unknown;
}
interface RawFile {
  materials(): { count: number; get(i: number): RawMaterial; add(m: RawMaterial): void };
  layers(): { count: number; get(i: number): { renderMaterialIndex: number }; add(l: unknown): number };
  objects(): {
    count: number;
    get(i: number): { attributes(): RawAttributes };
    addLine(a: number[], b: number[], at: RawAttributes): string;
    addPoint(p: number[], at: RawAttributes): string;
    addCircle(c: unknown, at: RawAttributes): string;
    addBrep(b: unknown, at: RawAttributes): string;
  };
  toByteArray(): Uint8Array | number[];
}
interface RawThreeDm {
  File3dm: { new (): RawFile; fromByteArray(bytes: Uint8Array): RawFile | null };
  Material: new () => RawMaterial;
  Texture: new () => RawTexture;
  Layer: new () => { name: string; color: RawColor; renderMaterialIndex: number };
  ObjectAttributes: new () => RawAttributes;
  Circle: new (c: number[], r: number) => unknown;
  TextureType: Record<string, unknown>;
  ObjectMaterialSource: { MaterialFromObject: unknown };
  BoundingBox: new (min: number[], max: number[]) => unknown;
  Brep: { createFromBoundingBox(b: unknown): unknown };
}

/**
 * Every legacy getter the binding exposes on `Material`, by its own name —
 * except `renderPlugInId` and `renderMaterialInstanceId`, which Draft does not
 * carry and REPORTS (`renderContent`); the third test holds that report.
 * `previewColor` IS here although Draft does not store it: it is derived from the
 * diffuse colour, so it coming back equal is a second witness to that one.
 */
const LEGACY = [
  "name", "shine", "transparency", "reflectivity", "indexOfRefraction",
  "fresnelIndexOfRefraction", "fresnelReflections", "reflectionGlossiness",
  "refractionGlossiness", "disableLighting", "diffuseColor", "ambientColor",
  "emissionColor", "specularColor", "reflectionColor", "transparentColor",
  "previewColor",
] as const;

/** Every member of `PhysicallyBasedMaterial` the binding exposes. */
const PBR = [
  "baseColor", "metallic", "roughness", "specular", "specularTint", "reflectiveIOR",
  "subsurface", "subsurfaceScatteringColor", "subsurfaceScatteringRadius", "anisotropic",
  "anisotropicRotation", "sheen", "sheenTint", "clearcoat", "clearcoatRoughness",
  "opacity", "opacityIOR", "opacityRoughness", "emissionColor",
] as const;

/** Distinct texture-type members, None excluded — the codes Draft can name. */
const textureMembers = (): { name: string; value: number; member: unknown }[] => {
  const seen = new Set<number>();
  const out: { name: string; value: number; member: unknown }[] = [];
  for (const [name, m] of Object.entries(raw.TextureType)) {
    const v = (m as { value?: unknown } | null)?.value;
    if (typeof v !== "number" || v === 0 || seen.has(v)) continue;
    seen.add(v);
    out.push({ name, value: v, member: m });
  }
  return out;
};

/**
 * One material as the ARCHIVE holds it, read straight off the binding.
 *
 * ⚠ Independent of `readThreeDmMaterial` on purpose — no Draft code between the
 * archive and this record. `id` is included: identity surviving is part of the
 * contract, since a 3DM addresses materials by index and Draft by id.
 */
function snapshot(m: RawMaterial): Record<string, unknown> {
  const out: Record<string, unknown> = { id: m.id };
  for (const k of LEGACY) out[k] = JSON.parse(JSON.stringify(m[k]));
  const p = m.physicallyBased();
  out.pbr = p.supported ? Object.fromEntries(PBR.map((k) => [k, JSON.parse(JSON.stringify(p[k]))])) : null;
  const tex: Record<string, unknown> = {};
  for (const { value, member } of textureMembers()) {
    const t = m.getTexture(member);
    if (!t || (t.textureType as { value: number }).value !== value) continue;
    tex[value] = {
      fileName: t.fileName,
      enabled: t.enabled,
      repeat: [...t.repeat],
      offset: [...t.offset],
      rotation: t.rotation,
    };
  }
  out.textures = tex;
  return out;
}

const tableOf = (bytes: Uint8Array): Record<string, unknown>[] => {
  const f = raw.File3dm.fromByteArray(bytes);
  expect(f, "the 3DM library could not read the archive").not.toBeNull();
  const t = f!.materials();
  return Array.from({ length: t.count }, (_, i) => snapshot(t.get(i)));
};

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

/**
 * Save and REOPEN: the document through the string `amdrWrite` takes, back
 * through `deserialize`, and poured into a live drawing by `adoptFrom` — OPEN's
 * door, which has dropped whole tables before with `deserialize` perfect.
 */
function saveAndReopen(d: Drawing): Drawing {
  const text = amdrJson(serialize(d));
  const { drawing, dropped } = deserialize(JSON.parse(text) as unknown, "reopened");
  expect(dropped.materials, "rows dropped on load").toBe(0);
  expect(dropped.tables.materials, "the whole table dropped on load").toBe(false);
  const opened = createDrawing();
  opened.adoptFrom(drawing);
  return opened;
}

const exported = (d: Drawing): Uint8Array => {
  const r = exportThreeDm(d, writer, "millimeters");
  expect(r.bytes, "the writer produced no archive").not.toBeNull();
  return r.bytes!;
};

/**
 * A synthetic model built to make every field DIFFER from its default, so a
 * field dropped anywhere comes back as the default and fails. The corpus cannot
 * do this: its two distinct materials differ in six fields of twenty.
 */
function syntheticModel(): Uint8Array {
  const f = new raw.File3dm();

  const brass = new raw.Material();
  brass.name = "Brass";
  Object.assign(brass, {
    diffuseColor: { r: 181, g: 166, b: 66, a: 255 },
    ambientColor: { r: 1, g: 2, b: 3, a: 255 },
    emissionColor: { r: 4, g: 5, b: 6, a: 255 },
    specularColor: { r: 7, g: 8, b: 9, a: 255 },
    reflectionColor: { r: 11, g: 12, b: 13, a: 255 },
    transparentColor: { r: 14, g: 15, b: 16, a: 255 },
    // ⚠ Not a hundredth that survives `x / 255 * 255` — see `Material.shine`.
    shine: 123.37,
    transparency: 0.25,
    reflectivity: 0.4,
    indexOfRefraction: 1.33,
    fresnelIndexOfRefraction: 1.7,
    refractionGlossiness: 0.3,
    reflectionGlossiness: 0.6,
    fresnelReflections: true,
    disableLighting: true,
  });
  const tex = (fileName: string, code: number, over: Partial<RawTexture> = {}): void => {
    const t = new raw.Texture();
    t.fileName = fileName;
    t.textureType = code; // a NUMBER — see threeDmMaterial.ts trap 1
    t.enabled = over.enabled ?? true;
    t.repeat = over.repeat ?? [2, 3];
    t.offset = over.offset ?? [0.25, 0.1];
    t.rotation = over.rotation ?? 0;
    brass.setTexture(t);
  };
  tex("C:/maps/brass.png", 1);
  tex("bump.png", 2, { repeat: [4, 4] });
  tex("alpha.png", 3, { enabled: false });
  tex("env.hdr", 86);
  tex("rough.png", 16, { rotation: 30, offset: [0.5, 0.25] });
  f.materials().add(brass);

  const steel = new raw.Material();
  steel.name = "Steel";
  steel.toPhysicallyBased();
  const p = steel.physicallyBased();
  // ⚠ Colours are float32 in the archive; these are exact in float32 so the
  // source itself holds the value written.
  Object.assign(p, {
    baseColor: { r: 0.5, g: 0.25, b: 0.125, a: 1 },
    // ⚠ `specular` and NOT `reflectiveIOR`: one stored value — `MaterialPbr.specular`.
    metallic: 0.9, roughness: 0.2, specular: 0.45, specularTint: 0.1,
    subsurface: 0.05, subsurfaceScatteringColor: { r: 0.75, g: 0.5, b: 0.25, a: 1 },
    subsurfaceScatteringRadius: 0.3, anisotropic: 0.35, anisotropicRotation: 0.15,
    sheen: 0.55, sheenTint: 0.65, clearcoat: 0.3, clearcoatRoughness: 0.12,
    opacity: 0.8, opacityIOR: 1.45, opacityRoughness: 0.07,
    emissionColor: { r: 0.0625, g: 0.125, b: 0.25, a: 1 },
  });
  f.materials().add(steel);

  const unused = new raw.Material();
  unused.name = "Unused";
  unused.renderPlugInId = "11111111-2222-3333-4444-555555555555"; // → `renderContent`
  f.materials().add(unused);

  // ⚠ Layers AFTER the materials: a layer's `renderMaterialIndex` naming a
  // material not yet in the table is reset to -1 by `layers().add` — measured.
  const layer = new raw.Layer();
  layer.name = "Parts";
  layer.color = { r: 0, g: 0, b: 0, a: 255 };
  f.layers().add(layer);
  const lit = new raw.Layer();
  lit.name = "Lit";
  lit.color = { r: 0, g: 0, b: 0, a: 255 };
  lit.renderMaterialIndex = 0; // kept as the layer's material since fix/076 (it was a `layerMaterial` loss)
  f.layers().add(lit);

  const own = (index: number): RawAttributes => {
    const a = new raw.ObjectAttributes();
    a.layerIndex = 0;
    a.materialIndex = index;
    a.materialSource = raw.ObjectMaterialSource.MaterialFromObject; // the MEMBER
    return a;
  };
  const byLayer = new raw.ObjectAttributes();
  byLayer.layerIndex = 1;
  f.objects().addLine([0, 0, 0], [10, 0, 0], own(0));
  f.objects().addPoint([5, 5, 0], own(1));
  f.objects().addCircle(new raw.Circle([0, 0, 0], 3), byLayer);
  return new Uint8Array(f.toByteArray());
}

/**
 * ⚠⚠ **A ROTATED texture's placement drifts by a few ulps per trip, IN THE
 * BINDING** — its helpers decompose and recompose a matrix (measured:
 * 0.25 → 0.25000000000000017 at 30°). Everything else is compared EXACTLY; this
 * bound applies to the three placement numbers of a rotated texture only, and is
 * sized from the measurement: the worst seen was 3e-16 relative.
 */
function expectTableEqual(back: Record<string, unknown>[], source: Record<string, unknown>[]): void {
  expect(back.length, "material count").toBe(source.length);
  source.forEach((s, i) => {
    const b = structuredClone(back[i]!);
    const want = structuredClone(s);
    const bt = b.textures as Record<string, { repeat: number[]; offset: number[]; rotation: number }>;
    const wt = want.textures as typeof bt;
    for (const code of Object.keys(wt)) {
      if (!wt[code]!.rotation || !bt[code]) continue;
      for (const k of ["repeat", "offset"] as const) {
        wt[code]![k].forEach((v, j) =>
          expect(Math.abs(bt[code]![k][j]! - v), `${String(s.name)} ${code}.${k}[${j}]`)
            .toBeLessThanOrEqual(Math.abs(v) * 1e-15),
        );
        bt[code]![k] = wt[code]![k];
      }
      expect(Math.abs(bt[code]!.rotation - wt[code]!.rotation)).toBeLessThanOrEqual(
        Math.abs(wt[code]!.rotation) * 1e-15,
      );
      bt[code]!.rotation = wt[code]!.rotation;
    }
    expect(b, `material ${i} (${String(s.name)})`).toEqual(want);
  });
}

describe("⛔⛔ 3DM materials survive import → .amdr → reopen → 3DM export", () => {
  it("every field of every material, in order, with its id — against the SOURCE archive", () => {
    const source = syntheticModel();
    const reference = tableOf(source);
    // ⚠ The fixture proves itself before it is trusted: if the binding refused
    // any of this, the guard below would compare defaults with defaults.
    expect(reference.map((m) => m.name)).toEqual(["Brass", "Steel", "Unused"]);
    expect(Object.keys(reference[0]!.textures as object).sort()).toEqual(["1", "16", "2", "3", "86"]);
    expect(reference[1]!.pbr).not.toBeNull();
    expect(reference[0]!.pbr).toBeNull();

    const d = new Drawing("d", "D");
    const { ctx } = context(d);
    expect(mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"))).toBe(true);
    expect(d.materials().map((m) => m.name)).toEqual(["Brass", "Steel", "Unused"]);

    expectTableEqual(tableOf(exported(saveAndReopen(d))), reference);
  });

  it("each object keeps ITS OWN material, and a by-layer object stays by-layer", () => {
    const source = syntheticModel();
    const d = new Drawing("d", "D");
    const { ctx } = context(d);
    mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"));
    const reopened = saveAndReopen(d);

    const byType = (t: string): Entity => [...reopened.modelSpace().all()].find((e) => e.type === t)!;
    const [brass, steel] = reopened.materials();
    expect(byType("line").material).toBe(brass!.id);
    expect(byType("point").material).toBe(steel!.id);
    expect(byType("circle").material).toBeUndefined();

    // ⚠ And in the archive Draft writes: index AND source, since an index with
    // the default `MaterialFromLayer` source is an index the 3DM authoring
    // application ignores.
    const f = raw.File3dm.fromByteArray(exported(reopened))!;
    const objs = f.objects();
    const got = Array.from({ length: objs.count }, (_, i) => {
      const a = objs.get(i).attributes();
      return [(a.materialSource as { value: number }).value, a.materialIndex];
    });
    expect(got).toEqual([
      [1, 0],
      [1, 1],
      [0, -1],
    ]);
  });

  /**
   * ⛔⛔ **A BREP carrying its own material — the object this guard could not
   * reach until Breps arrived.** Every object in the corpus that names a
   * material is a Brep, and every Brep was refused, so the synthetic model
   * above had to prove the object half with a line and a point. This is the
   * object a real model actually puts a material on: through IMPORT's merge,
   * `.amdr`, OPEN's door, and out to 3DM, where the 3DM library reads Draft's
   * bytes.
   *
   * ⚠ The solid goes out as a MESH (`solidMesh`) — the geometry changes kind
   * and the material must not change with it.
   */
  it("⛔⛔ a Brep keeps ITS OWN material, import → .amdr → reopen → 3DM export", () => {
    const f = new raw.File3dm();
    const brass = new raw.Material();
    brass.name = "Brass";
    f.materials().add(brass);
    const steel = new raw.Material();
    steel.name = "Steel";
    f.materials().add(steel);
    const layer = new raw.Layer();
    layer.name = "Parts";
    layer.color = { r: 0, g: 0, b: 0, a: 255 };
    f.layers().add(layer);
    const a = new raw.ObjectAttributes();
    a.layerIndex = 0;
    a.materialIndex = 1; // Steel — NOT index 0, so a default cannot pass for it
    a.materialSource = raw.ObjectMaterialSource.MaterialFromObject;
    f.objects().addBrep(raw.Brep.createFromBoundingBox(new raw.BoundingBox([0, 0, 0], [10, 20, 30])), a);
    const source = new Uint8Array(f.toByteArray());
    const reference = tableOf(source);

    const d = new Drawing("d", "D");
    const { ctx } = context(d);
    expect(mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"))).toBe(true);
    const reopened = saveAndReopen(d);
    const solid = [...reopened.modelSpace().all()].find((e) => e.type === "solid");
    expect(solid, "the Brep arrived as a solid").toBeDefined();
    expect(solid!.material).toBe(reopened.materials()[1]!.id);

    const out = exported(reopened);
    const objs = raw.File3dm.fromByteArray(out)!.objects();
    expect(objs.count).toBe(1);
    const at = objs.get(0).attributes();
    expect([(at.materialSource as { value: number }).value, at.materialIndex]).toEqual([1, 1]);
    // ⚠ The material at that index is the SOURCE's own, by id — not merely a
    // material in the same slot.
    const back = tableOf(out);
    expect(back[at.materialIndex]!.id).toBe(reference[1]!.id);
    expectTableEqual(back, reference);
  });

  it("what the model carried and Draft does not hold is SAID, not dropped", () => {
    const d = new Drawing("d", "D");
    const { ctx, said } = context(d);
    const result = importThreeDm(syntheticModel(), () => ctx.nextId(), reader, "", "unitless");
    // ⚠ `Lit`'s material is no longer here: it is KEPT, as the layer's own,
    // since fix/076 (`threeDmLayerMaterials.test.ts`).
    expect(Object.fromEntries(result.materialLosses)).toEqual({
      renderContent: 1,
      textureMapping: 5,
    });
    mergeThreeDm(ctx, result);
    const text = said.map((s) => s.text).join("\n");
    expect(text).toMatch(/Kept 3 materials/);
    expect(text).toMatch(/1 material is linked to a renderer/);
    expect(text).not.toMatch(/layer in the 3DM file/);
    expect(text).toMatch(/5 textures were kept as file paths/);
  });

  it("an object naming a material the drawing does not hold is written without one, and SAID", () => {
    const source = syntheticModel();
    const d = new Drawing("d", "D");
    const { ctx } = context(d);
    mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"));
    const line = [...d.modelSpace().all()].find((e) => e.type === "line")!;
    d.replace({ ...line, material: "not-in-the-table" });
    const r = exportThreeDm(d, writer, "millimeters");
    expect(r.approximated.get("materialMissing")).toBe(1);
  });

  /**
   * ⛔ A LAYER's material IS written since fix/078 — it was counted as
   * `layerMaterial` and left out, because the writer added the layers before
   * the material table. Only a layer naming a material the table does not hold
   * is still left out, and SAID.
   */
  it("⛔ a LAYER's material is written to the 3DM — only one the table lacks is left out, and SAID", () => {
    const source = syntheticModel();
    const d = new Drawing("d", "D");
    const { ctx } = context(d);
    mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"));
    expect(d.layer("Lit")?.material).toBe(d.materials()[0]!.id);
    const r = exportThreeDm(d, writer, "millimeters");
    expect(r.approximated.get("layerMaterialMissing")).toBeUndefined();
    // ⚠ In the archive, by the SOURCE's material id: the layer's index names
    // the same material the model's `Lit` named.
    const f = raw.File3dm.fromByteArray(r.bytes!)!;
    const layers = f.layers();
    const lit = Array.from({ length: layers.count }, (_, i) => layers.get(i) as unknown as { name: string; renderMaterialIndex: number })
      .find((l) => l.name === "Lit")!;
    expect(lit.renderMaterialIndex).toBeGreaterThanOrEqual(0);
    expect(tableOf(r.bytes!)[lit.renderMaterialIndex]!.id).toBe(tableOf(source)[0]!.id);

    const layer = d.layers()[0]!;
    d.updateLayer(layer.id, { material: "not-in-the-table" });
    expect(exportThreeDm(d, writer, "millimeters").approximated.get("layerMaterialMissing")).toBe(1);
  });

  it("a drawing with no materials writes no `materials` field — its bytes are unchanged", () => {
    const dto = serialize(new Drawing("d", "D"));
    expect("materials" in dto).toBe(false);
  });
});

const LOGO = corpusPath("mcneel-samples/v6_rhino_logo.3dm");

/**
 * ⛔ **The 3DM authoring application's own logo sample — the only model in the
 * corpus with materials.**
 *
 * ⚠⚠ **Its six objects are all BREPS, and until 2026-09-23 this reader refused
 * every one** — so through the drafter's own IMPORT the model landed nothing,
 * and this block could only hold that the merge SAID it left six materials
 * behind. **Its Breps arrive now**, each naming its own material from the
 * object, so the block holds what that was waiting for: authored objects
 * keeping their authored materials, all the way back out to 3DM.
 */
withPrivate([LOGO]).describe("⛔ the logo sample's materials", () => {
  const bytes = (): Uint8Array => new Uint8Array(readFileSync(LOGO));

  it("⛔⛔ six Breps land as six solids, each keeping its material through .amdr and 3DM export", () => {
    const source = bytes();
    const reference = tableOf(source);
    const d = new Drawing("d", "D");
    const { ctx, said } = context(d);
    expect(mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"))).toBe(true);
    expect(said.map((s) => s.text).join("\n")).not.toContain("Not imported");
    expect(d.materials().length).toBe(6);

    const out = exported(saveAndReopen(d));
    const src = raw.File3dm.fromByteArray(source)!.objects();
    const dst = raw.File3dm.fromByteArray(out)!.objects();
    expect(dst.count).toBe(6);
    const back = tableOf(out);
    // ⚠ By material ID, object by object: the logo's five "White"s share a
    // name, so a name match would pass with every index scrambled among them.
    const want = Array.from({ length: 6 }, (_, i) => reference[src.get(i).attributes().materialIndex]!.id);
    const got = Array.from({ length: 6 }, (_, i) => {
      const a = dst.get(i).attributes();
      expect((a.materialSource as { value: number }).value, `object ${i}: from the object`).toBe(1);
      return back[a.materialIndex]!.id;
    });
    expect(got).toEqual(want);
    expectTableEqual(back, reference);
  }, 120_000);

  it("all six survive .amdr → reopen → 3DM export, field for field, against the file", () => {
    const reference = tableOf(bytes());
    // The corpus as `docs/internal/MATERIALS_SCOPE.md` §6.1 measured it — six, two distinct.
    expect(reference.map((m) => m.name)).toEqual(["Red", "White", "White", "White", "White", "White"]);

    const result = importThreeDm(bytes(), () => "x" as EntityId, reader, "", "unitless");
    expect(result.materialLosses.size, "the logo carries nothing Draft cannot hold").toBe(0);
    const d = new Drawing("d", "D");
    d.setMaterials(result.materials);
    // ⚠ Nothing names these materials and the table goes out anyway. (The SAVE
    // door lets a drawing holding ONLY materials through since 2026-10-03, Q4 —
    // `threeDmHasSomethingToWrite`, and `saveFormats.test.ts` drives it.)
    const back = tableOf(exported(saveAndReopen(d)));
    expectTableEqual(back, reference);
  });
});
